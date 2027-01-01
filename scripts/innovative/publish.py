"""Build the shared research tables and compact screen-level summaries."""
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import json

from innovative.model import TABLES, evidence, validate, source
from innovative.immunology import merged, view as immunology_view
from innovative.registry import ACTIVE, merge
from innovative.oncology_publish import oncology_view
from innovative.alzheimers import view as alzheimer_view

SECTOR = "innovative-drugs"
OUT = f"v2/{SECTOR}"
APPROVALS="innovative.fda-actions"
TRIALS="innovative.trial-versions"
ONC_TRIALS="innovative.oncology-trial-versions"
ONC_SALES="innovative.oncology-sales"
ONC_FDA="innovative.oncology-fda-actions"
II_TRIALS="innovative.immunology-trial-versions"
II_FDA="innovative.immunology-fda-actions"


def glp_topic(record):
    return record.get("topic") not in {"oncology", "immunology", "alzheimers", "hematology"}
CMS="innovative.cms-partd"
NOVO="innovative.novo-sales"
LILLY="innovative.lilly-sales"


def load(path):
    return json.loads(path.read_text()) if path.exists() else {"records":[]}


def rows(path):
    data=load(path)
    if "parts" in data:
        return [row for name in data["parts"] for row in load(path.with_name(name))["records"]]
    return data["records"]


def put(path, value):
    path.write_text(json.dumps(value,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n")


def write_table(path,records):
    sorted_rows=sorted(records,key=lambda r:r["id"])
    if len(sorted_rows)<=700 or path.stem not in ("trials","sources","product_sales"):
        put(path,{"schema_version":1,"records":sorted_rows})
        return
    names=[]
    for i in range(0,len(sorted_rows),650):
        name=f"{path.stem}-{i//650+1}.json"
        put(path.with_name(name),{"schema_version":1,"records":sorted_rows[i:i+650]})
        names.append(name)
    put(path,{"schema_version":1,"parts":names,"count":len(sorted_rows)})


def previous(period):
    return str(int(period[:4])-1)+period[4:]


def latest_sales(by_id):
    # Compare only replicated product groups and the same quarter; latest launch is not assumed to be zero.
    global_sales=[r for r in by_id["product_sales"].values()
                  if r["region"]=="world" and r["window"]=="quarter" and r["basis"]=="reported"
                  and glp_topic(by_id["products"][r["product_id"]])]
    groups=defaultdict(dict)
    for r in global_sales:
        groups[(r["company_id"],r["period"])][r["product_id"]]=r
    snapshot={}
    company_rows=[]
    for company in ("novo","lilly"):
        available=[period for c,period in groups if c==company]
        if not available:
            snapshot[company]=None
            continue
        latest=max(available)
        chosen=list(groups[(company,latest)].values())
        company_rows.append(chosen)
        old=groups.get((company,previous(latest)),{})
        same=[r for r in chosen if r["product_id"] in old]
        base=sum(old[r["product_id"]]["million"] for r in same)
        # All products in the comparable subset have paired same-brand figures.
        yoy=(sum(r["million"] for r in same)/base-1)*100 if same and base>0 and sum(r["million"] for r in same)>=0 else None
        snapshot[company]={"period":latest,"currency":chosen[0]["currency"],"million":sum(r["million"] for r in chosen),
                           "yoy":yoy,"product_count":len(chosen),"comparable_products":len(same)}
    snapshot["combined"]=None
    if len(company_rows)!=2 or snapshot["novo"]["period"]!=snapshot["lilly"]["period"]:
        return snapshot
    chosen=[r for c in company_rows for r in c]
    latest=chosen[0]["period"]
    if all(r["currency"]=="USD" or r.get("fx_rate") for r in chosen):
        match=[(r, groups.get((r["company_id"],previous(latest)),{}).get(r["product_id"])) for r in chosen]
        def usd(r):
            return r["million"]/(r["fx_rate"] if r["currency"]!="USD" else 1)
        comparable=[(r,old) for r,old in match if old and (old["currency"]=="USD" or old.get("fx_rate"))]
        base=sum(usd(old) for _,old in comparable)
        snapshot["combined"]={"period":latest,"currency":"USD","million":sum(usd(r) for r in chosen),
                              "yoy":(sum(usd(r) for r,_ in comparable)/base-1)*100 if base>0 and sum(usd(r) for r,_ in comparable)>=0 else None,
                              "product_count":len(chosen),"comparable_products":len(comparable)}
    return snapshot


def events(trials,today):
    end=today.replace(year=today.year+2,day=min(today.day,28) if today.month==2 else today.day).isoformat()
    today=today.isoformat()
    result=[]
    for t in trials:
        stamp=t.get("primary_completion")
        if (t.get("completion_basis")=="ESTIMATED" and stamp and today<=stamp<=end
                and t.get("status") in ACTIVE and "PHASE3" in t["phases"]):
            for m in t["molecule_ids"]:
                result.append({"id":f"{t['id']}/{m}/estimated-primary-completion","trial_id":t["id"],"molecule_id":m,
                               "period":stamp,"date_basis":"registry estimated primary completion","source_id":t["source_id"]})
    return sorted(result,key=lambda x:(x["period"],x["id"]))


def build(site,today=None,review_tasks=None):
    now=today or datetime.now(ZoneInfo("Asia/Shanghai")).date()
    folder=site/OUT
    data=folder/"data"
    seeds=evidence(data)
    db={name:merged(rows(data/f"{name}.json"),seeds.get(name,())) for name in TABLES}
    from innovative.cn_access import integrate
    db = {name: integrate(name, records) for name, records in db.items()}
    from innovative.readouts import add_readouts
    add_readouts(db)
    updates=folder/"public-data"
    src=index(db["sources"])
    future_trial={}
    for r in (r for feed in (TRIALS, ONC_TRIALS, II_TRIALS, "innovative.alzheimers-trial-versions") for r in rows(updates/f"{feed}.json")):
        item=r["item"]
        previous_row=future_trial.get(item["id"])
        if not previous_row or (item.get("updated") or "")>(previous_row.get("updated") or ""):
            future_trial[item["id"]]=item
            src[r["provenance"]["id"]]=r["provenance"]
    trial_rows=index(db["trials"])
    for k,item in future_trial.items():
        old=trial_rows.get(k)
        if old is None or (item.get("updated") or "")>(old.get("updated") or ""):
            trial_rows[k]={**(old or {}),**item}
            if old:
                trial_rows[k]["registry_ids"] = sorted(set(old["registry_ids"]) | set(item["registry_ids"]))
            if old and old.get("topic") in {"oncology", "immunology", "alzheimers", "hematology"}:
                trial_rows[k]["indication_ids"]=sorted(set(old.get("indication_ids", ())) | set(item.get("indication_ids", ())))
            if old and old.get("short_name"):
                trial_rows[k]["short_name"]=old["short_name"]
    db["trials"]=merge(trial_rows.values())
    # Preserve accepted curated trial IDs used by evidence blocks even when a registry duplicate was added.
    aliases={rid:r["id"] for r in db["trials"] for rid in r["registry_ids"]}
    for arm in db["trial_arms"]:
        arm["trial_id"]=aliases.get(arm["trial_id"],arm["trial_id"])
    for comparison in db["trial_comparisons"]:
        comparison["trial_id"]=aliases.get(comparison["trial_id"],comparison["trial_id"])
    for name,feeds in (("product_sales",(NOVO,LILLY,ONC_SALES)),("regulatory_events",(APPROVALS,ONC_FDA,II_FDA)),("utilization_pricing",(CMS,))):
        combined=index(db[name])
        for feed in feeds:
            for r in rows(updates/f"{feed}.json"):
                item=r["item"]
                old=combined.get(item["id"])
                if old and name=="product_sales" and old["million"]!=item["million"] and not r.get("approved_revision"):
                    continue
                if old and name=="regulatory_events" and old.get("indication_id") and not item.get("indication_id"):
                    continue
                combined[item["id"]]=item
                src[r["provenance"]["id"]]=r["provenance"]
        db[name]=list(combined.values())
    db["sources"]=list(src.values())
    guidance = [r for r in seeds.get("catalysts", ()) if int(r["period"][:4]) in range(now.year, now.year+3)]
    db["catalysts"]=sorted((*events(db["trials"],now), *guidance), key=lambda r:(r["period"],r["id"]))
    # Reviewed regulatory cohorts are not registry denominators or GLP-1 arms.
    overlay=Path(__file__).resolve().parents[2]/"config/hematology-rm62.json"
    for name,items in json.loads(overlay.read_bytes()).items():
        db[name]=merged(db[name],items)
    for name,items in json.loads(overlay.with_name("evidence-rm63.json").read_bytes()).items():
        db[name]=merged(db[name],items)
    src=index(db["sources"])
    from innovative.deal_review import apply as review_deals
    review_deals(db)
    src=index(db['sources'])
    # Preserve legacy foreign keys. Public cross-topic joins use the canonical key.
    disease_keys={'ad':'atopic-dermatitis','alzheimers':'alzheimer-disease',
                  'uc':'ulcerative-colitis','urothelial':'urothelial-carcinoma'}
    for row in db['indications']:
        row['disease_id']=disease_keys.get(row['id'],row['id'])
    if len({r['disease_id'] for r in db['indications']})!=len(db['indications']):
        raise ValueError('Ambiguous cross-topic disease key')
    from innovative.sales_checks import validate_sales
    sales_review = validate_sales(db["product_sales"])
    if sales_review["alerts"]:
        print("Sales YoY review (10x or 0.1x, no automatic edits):",
              ", ".join(a[1] for a in sales_review["alerts"]))
    ids=validate(db)
    for name,records in db.items():
        write_table(data/f"{name}.json",records)
    active=[r for r in db["trials"] if r.get("status") in ACTIVE]
    first_approvals={r["application"]:r for r in db["regulatory_events"] if r["action_kind"]=="initial" and r["region"]=="US" and not r["application"].startswith("ANDA")}
    years=[]
    for year in reversed(range(2015,now.year+1)):
        studies=[t for t in db["trials"] if (t.get("first_posted") or "").startswith(str(year))]
        years.append({"year":year,"trials":len(studies) if studies else None,
                      "china":sum(china_site(t) for t in studies) if studies else None,
                      "fda":sum(t["period"].startswith(str(year)) for t in first_approvals.values()) if first_approvals else None})
    development={m:"registered" for t in db["trials"] if china_site(t) and "obesity" in t.get("indication_ids",[]) for m in t["molecule_ids"]}
    for r in db["regulatory_events"]:
        if r["region"] != "CN" or r.get("indication_id") != "obesity":
            continue
        molecule = ids["products"][r["product_id"]]["molecule_id"]
        if r["action_kind"] in ("initial", "indication_expansion"):
            development[molecule] = "approved"
        elif r["action_kind"] == "application_accepted" and development.get(molecule) != "approved":
            development[molecule] = "application_accepted"
    clinical_sources={r["source_id"] for r in db["trial_results"]}
    clinical_sources.update(r["development_source_id"] for r in db["trial_results"] if r.get("development_source_id"))
    sales_sources={r["source_id"] for r in db["product_sales"]}
    target_ids={r["trial_id"] for r in db["trial_arms"]}
    clinical_trials=[{**r,"short":short_title(r,db["trial_arms"],db["trial_results"],src)} for r in db["trials"] if r["id"] in target_ids and r.get("topic") not in {"immunology", "alzheimers", "hematology"}]
    summary={"as_of":now.isoformat(),"tracked_molecules":len(db["molecules"]),"trial_count":len(db["trials"]),
             "active_molecules":len({m for t in active for m in t["molecule_ids"]}),"active_trials":len(active),
             "active_china":sum(china_site(t) for t in active),"fda_initial":len(first_approvals),
             "sales_snapshot":latest_sales(ids),"years":years,"china_development":development,
             "next_catalyst":next(iter(db["catalysts"]),None),"clinical_trials":clinical_trials,
             "sources":{s:src[s] for s in clinical_sources},"sales_sources":{s:src[s] for s in sales_sources},
             "table_counts":{name:len(records) for name,records in db.items()},
             **{k:db[k] for k in ("molecules","products","companies","indications")}}
    glp_active=[r for r in active if glp_topic(r) and any(glp_topic(ids["molecules"][m]) for m in r["molecule_ids"])]
    summary["glp1"]={
        "active_molecules":len({m for r in glp_active for m in r["molecule_ids"] if glp_topic(ids["molecules"][m])}),
        "active_trials":len(glp_active), "active_china":sum(china_site(t) for t in glp_active),
        "next_catalyst":next((r for r in db["catalysts"] if glp_topic(ids["molecules"][r["molecule_id"]]) and glp_topic(ids["trials"][r["trial_id"]])),None),
    }
    oncology=folder/"beyond-pd1"
    if oncology.is_dir():
        put(oncology/"research.json",oncology_view(ids,now,review_tasks))
    if seeds.get("pathway_nodes"):
        put(folder/"immunology/research.json",immunology_view(ids,now,seeds["layout"]))
    if seeds.get("alzheimer_research"):
        put(folder/"alzheimers/research.json", alzheimer_view(ids, seeds["alzheimer_research"], now))
    put(folder/"summary.json",summary)
    return summary


def index(records):
    return {r["id"]:r for r in records}


def china_site(trial):
    return "China" in trial.get("countries",[]) or any(r.startswith("CTR") for r in trial["registry_ids"])


def short_title(trial,arms,results,sources):
    active={a["id"] for a in arms if a["trial_id"]==trial["id"]}
    paper=next((sources[r["source_id"]]["title"] for r in results if r["arm_id"] in active and
                sources[r["source_id"]]["kind"] in ("publication","topline","conference_abstract") and sources[r["source_id"]]["title"].endswith(" 原始结果")),None)
    return paper.removesuffix(" 原始结果") if paper else None
