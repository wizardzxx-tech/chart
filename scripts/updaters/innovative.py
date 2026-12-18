"""Public registry, label approvals, issuer workbooks and Medicare for the shared drug database."""
from datetime import date, datetime, timedelta
import json
import re

from innovative.model import alias_index, key, read, source
from innovative.registry import (ALZHEIMER_CONDITIONS, IMMUNOLOGY_CONDITIONS,
                                 ONCOLOGY_CONDITIONS, alzheimer_watch, normalize, pages, params, terms, watch_conditions)
from innovative.oncology_sales import merck_reports, parse_merck
from innovative.sales import FRED, NOVO, fx_quarters, novo_links, novo_report, period_end, product
from research.checks import unit
from updaters.cms_values import editions_for, part_d
from updaters.http import SourceUnavailable


def packed(item, provenance, basis, period, identifier=None):
    return {"id":identifier or item["id"],"period":period,"source":provenance["url"],"basis":basis,
            "item":item,"provenance":provenance}


def trial_versions(spec,http,start,end):
    alias=alias_index(read("molecules"))
    alias[key("Semagludtide")] = "semaglutide"  # EVOKE register spelling
    since=start if spec.get("backfill") else max(start,(date.fromisoformat(end)-timedelta(days=28)).isoformat())
    found={}
    checked=[]
    record_units={}
    scope=spec.get("scope")
    conditions={"oncology": ONCOLOGY_CONDITIONS, "immunology": IMMUNOLOGY_CONDITIONS, "alzheimers": ALZHEIMER_CONDITIONS}.get(scope)
    for molecule in read("molecules"):
        watched=set(molecule.get("watch_immunology", ())) if scope=="immunology" else watch_conditions(molecule)
        if scope=="alzheimers":
            watched=alzheimer_watch(molecule)
        if ((conditions and not watched) or (not conditions and molecule.get("topic") in {"oncology","immunology","alzheimers"})):
            continue
        identity=molecule["id"]
        try:
            query=params(terms(molecule))
            if conditions:
                query["query.cond"]=" OR ".join(conditions[k] for k in sorted(watched))
            query["query.term"]+=f" AND AREA[LastUpdatePostDate]RANGE[{since},{end}]"
            batch={}
            for pg in pages(http,query):
                for trial in pg["studies"]:
                    row, src=normalize(trial,alias)
                    if row and row.get("updated") and since<=row["updated"]<=end:
                        if not conditions and "alzheimers" in row["indication_ids"]:
                            continue
                        if conditions:
                            if not watched.intersection(row["indication_ids"]):
                                continue
                            row["topic"]=scope
                        version=f'{row["id"]}/{row["updated"]}/{row["version"][:16]}'
                        batch[version]=packed(row,src,"ClinicalTrials.gov version",row["updated"],version)
            record_units.update({k:identity for k in batch if k not in found})
            found.update(batch)
            checked.append(unit(identity,"molecule",end,"records" if batch else "unchanged",
                                latest=max((r["period"] for r in batch.values()),default=None),count=len(batch)))
        except (SourceUnavailable,ValueError,KeyError,TypeError) as error:
            checked.append(unit(identity,"molecule",end,"failed",detail=error))
    return {"records":list(found.values()),"checks":checked,"record_units":record_units}


def fda_actions(spec,http,start,end):
    known=alias_index(read("molecules"))
    by_id={p["id"]:p for p in read("products")}
    records={}
    checked=[]
    record_units={}
    from research.governance import label_index
    labels={}
    compounds=("semaglutide","tirzepatide","liraglutide","dulaglutide","orforglipron","orforglipron calcium",
               "exenatide","lixisenatide","insulin degludec","pramlintide")
    if spec.get("scope")=="oncology":
        compounds=("pembrolizumab","nivolumab","atezolizumab","durvalumab","cemiplimab-rwlc",
                   "ipilimumab","tislelizumab-jsgr","toripalimab-tpzi","datopotamab deruxtecan-dlnk",
                   "sacituzumab govitecan-hziy","trastuzumab deruxtecan-nxki","relatlimab-rmbw")
    if spec.get("scope")=="immunology":
        medicines={p["molecule_id"] for p in by_id.values() if p.get("topic")=="immunology"}
        compounds=tuple(next((a for a in m["aliases"] if re.search(r"-[a-z]{4}$",a)),m["name"])
                        for m in read("molecules") if m["id"] in medicines and m.get("watch_immunology"))
    for compound in sorted(set(compounds)):
        try:
            name=compound.upper()
            query=f'products.active_ingredients.name.exact:"{name}"'
            batch={}
            skip=0
            seen=set()
            expect=None
            while expect is None or skip<expect:
                raw=http.get(spec["source_url"],params={"search":query,"limit":100,"skip":skip},missing=404)
                if raw is None and skip==0:
                    break
                if raw is None:
                    raise ValueError("FDA pages ended before declared total")
                response=json.loads(raw)
                got=response["meta"]["results"]["total"]
                if expect is not None and got!=expect:
                    raise ValueError("FDA total changed during pagination")
                expect=got
                if not response["results"] or expect>2000:
                    raise ValueError("FDA total or page unavailable")
                for app in response["results"]:
                    application=app["application_number"]
                    if not re.fullmatch(r"(NDA|BLA|ANDA)\d{6}",application) or application in seen:
                        raise ValueError("Duplicate or invalid FDA application")
                    seen.add(application)
                    for k,v in label_index(app).items():
                        if labels.setdefault(k,v)!=v:
                            raise ValueError("FDA label conflict")
                    for row,src in fda_application(app,by_id,known):
                        if start<=row["period"]<=end:
                            prior=batch.get(row["id"]) or records.get(row["id"])
                            if prior and prior['item']!=row:
                                raise ValueError("FDA submission conflict")
                            batch[row["id"]]=packed(row,src,"FDA approval decision",row["period"])
                skip+=len(response["results"])
                if skip>expect:
                    raise ValueError("FDA pagination exceeds declared total")
            record_units.update({k:compound for k in batch if k not in records})
            records.update(batch)
            checked.append(unit(compound,"molecule",end,"records" if batch else "unchanged",
                                latest=max((r["period"] for r in batch.values()),default=None),count=len(batch)))
        except (SourceUnavailable,ValueError,KeyError) as error:
            checked.append(unit(compound,"molecule",end,"failed",detail=error))
    return {"records":list(records.values()),"checks":checked,"record_units":record_units,"labels":labels}


def fda_application(app,known_products,aliases):
    application=app["application_number"]
    brands=sorted({p["brand_name"] for p in app.get("products",[]) if p.get("brand_name")})
    active={aliases[key(i["name"])] for p in app.get("products",[]) for i in p.get("active_ingredients",[])
            if key(i["name"]) in aliases}
    products_by_name={key(r["name"]):r["id"] for r in known_products.values() if r.get("topic") in {"oncology","immunology"}}
    mapped={product(b) or products_by_name.get(key(b)) or (key(b) if key(b) in known_products else None) for b in brands}
    mapped.discard(None)
    if not active and not mapped:
        return
    if "wegovy" in mapped and any("TABLET" in p.get("dosage_form","").upper() for p in app["products"]):
        mapped={"wegovy-pill"} if all("TABLET" in p.get("dosage_form","").upper() for p in app["products"]) else set()
    url="https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo="+application[-6:]
    provenance=source(url,f"Drugs@FDA {application}",raw=json.dumps(app,sort_keys=True).encode(),
                      kind="fda_registry",locator="Drugs@FDA application submission metadata")
    approvals=[x for x in app.get("submissions",[]) if x.get("submission_status")=="AP"
               and re.fullmatch(r"\d{8}",x.get("submission_status_date") or "")]
    first=min((r["submission_status_date"] for r in approvals if r["submission_type"]=="ORIG"),default=None)
    for s in approvals:
        form=s["submission_type"]
        day=datetime.strptime(s["submission_status_date"],"%Y%m%d").date().isoformat()
        category="generic" if application.startswith("ANDA") else "labelled brand" if mapped else "unverified"
        if category=="generic" and not mapped:
            continue
        action="initial" if form=="ORIG" and s["submission_status_date"]==first else "supplement" if form=="SUPPL" else "other"
        identity=f'{application}/{form}/{s["submission_number"]}/{day}'
        yield {"id":identity,"application":application,"submission":s["submission_number"],"period":day,
               "source_id":provenance["id"],"brand":" / ".join(brands),"product_id":next(iter(mapped)) if len(mapped)==1 else None,
               "molecule_ids":sorted(active),"region":"US","action_kind":action,"category":category,
               "scope":s.get("submission_class_code_description"),"indication_id":None},provenance


def novo(spec,http,start,end):
    inputs=novo_links(http.get(NOVO))
    if not inputs:
        raise ValueError("Novo workbook links unavailable")
    candidates=[]
    checks=[]
    from innovative.sales_checks import validate_sales
    history={r['id']:r for r in read('product_sales') if r['company_id']=='novo'}
    cached_fx={r["period"]:r["fx_rate"] for r in history.values() if r.get("fx_rate")}
    try:
        fx=fx_quarters(http.get(FRED,params={"cosd":start,"coed":end}))
        checks.append(unit("dkk-usd","fx",end,"records" if fx else "unchanged",count=len(fx)))
    except (SourceUnavailable,ValueError) as error:
        checks.append(unit("dkk-usd","fx",end,"failed",detail=error))
        fx={}
    fx={**cached_fx,**fx}
    mapping={}
    periods=sorted(p for p in inputs if start<=period_end(p)<=end)
    for period in (periods if spec.get("backfill") else periods[-3:]):
        try:
            raw=http.get(inputs[period])
            provenance,rows=novo_report(raw,period,inputs[period])
            current={r['id']:r for r in rows if r['period']==period}
            # Check the new filing against earlier snapshots before emitting any rows.
            prior={k:r for k,r in history.items() if r['period'] < period}
            review=validate_sales([*prior.values(),*current.values()])
            alerts=[a[1] for a in review['alerts'] if a[1] in current]
            history.update(current)
            for row in rows:
                if row["period"]!=period:
                    continue
                if row["window"]=="quarter" and period in fx:
                    row["fx_rate"]=round(fx[period],8)
                candidates.append(packed(row,provenance,"product revenue in issuer currency",
                                         period_end(period)))
                mapping[row["id"]]=period
            checks.append(unit(period,"filing",end,"records",latest=period_end(period),count=len(current),
                               detail=('复核同比倍率 ≥10 或 ≤0.1：'+', '.join(alerts)) if alerts else None))
        except (SourceUnavailable,ValueError,IndexError,TypeError,KeyError) as error:
            checks.append(unit(period,"filing",end,"failed",detail=error))
    if not periods:
        checks.append(unit("novo","filing",end,"unpublished",detail="未发现该窗口内发布的财报工作簿"))
    return {"records":candidates,"checks":checks,"record_units":mapping}


def cms(spec,http,start,end):
    editions,checked=editions_for(http,("partd",),start,end)
    results=[]
    record_units={}
    aliases=alias_index(read("molecules"))
    for e in editions:
        try:
            raw=http.get(e["file"],limit=32_000_000)
            s=source(e["file"],"CMS Medicare Part D Spending by Drug",raw=raw,period=e["period"],kind="cms")
            for row in part_d(raw,classifier=lambda name: aliases.get(key(name))):
                drug=product(row["brand"])
                if not drug or row["year"]<start[:4] or row["year"]>end[:4]:
                    continue
                actual={**row,"id":f'cms-partd/{row["year"]}/{drug}',"period":row["year"],"product_id":drug,
                        "source_id":s["id"],"scope":"Medicare Part D · 按品牌与通用名汇总","currency":"USD"}
                result=packed(actual,s,"annual Medicare Part D drug gross spending",row["year"]+"-12-31")
                results.append(result)
                record_units[result["id"]]="partd"
            checked.append(unit("partd","file",end,"records" if results else "unchanged",
                                latest=e["period"] if results else None,count=len(results)))
        except (SourceUnavailable,ValueError,KeyError) as error:
            checked.append(unit("partd","file",end,"failed",detail=error))
    return {"records":results,"checks":checked,"record_units":record_units}


def merck_sales(spec,http,start,end):
    found=merck_reports(http)
    candidates={}
    checks=[]
    record_units={}
    periods=sorted(p for p in found if p[:4]>=start[:4] and p[:4]<=end[:4])
    for period in (periods if spec.get("backfill") else periods[-3:]):
        try:
            url=found[period]
            p,result=parse_merck(http.get(url),url)
            current=[r for r in result if r["period"]==period and start<=period_end(r["period"])<=end]
            if not current:
                raise ValueError("Declared current quarter not present in report")
            for row in current:
                candidates[row["id"]]=packed(row,p,"Reported worldwide product sales USD million",period_end(period))
                record_units[row["id"]]=period
            checks.append(unit(period,"file",end,"records",latest=period,count=len(current)))
        except (SourceUnavailable,ValueError,KeyError,TypeError) as error:
            checks.append(unit(period,"file",end,"failed",detail=error))
    return {"records":list(candidates.values()),"checks":checks,"record_units":record_units}


def collect(spec,http,start,end):
    return {"trials":trial_versions,"fda":fda_actions,"novo":novo,"cms":cms,"merck":merck_sales}[spec["feed"]](spec,http,start,end)
