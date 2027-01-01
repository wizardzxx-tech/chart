"""Generate expected online JSON digests and browser anchors from the published commit."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

site=Path(sys.argv[1])
output=Path(sys.argv[2])
files=["procurement/model.js","drugs/sales-calcs.js","ivd-icl/public-data/method-references.json","recovery/input.json","explorer/compare.js","templates/index.html","templates/templates.js","recovery/index.html","recovery/recovery.js","models/index.html","models/models.js","medical-devices/purchases.json","procurement/index.html","procurement/procurement.js","metrics/index.html","metrics/metrics.js","metrics/map.json","metrics/periods.json","explorer/index.html","explorer/explorer.js","explorer/book.js","assets/basket.js","assets/chart.js","assets/personal.js","companies/index.html","companies/companies.js","companies/coverage.json","companies/data/300760.SZ.json","search/entities.json","search/index.html","search/search.js","assets/workspace.css","whats-new/index.html","whats-new/feed.json","whats-new/feed.js","whats-new/feed.css","update-center/pipeline.json","update-center/evidence.json","update-center/status.json","update-center/index.html","assets/data-updates.js","assets/data-updates.css",
       "assets/research-updates.js","assets/customs-trade.js","api/research.js","medical-insurance/medical-insurance.js",
       "ophthalmology/company-operations.js","ophthalmology/ophthalmology.js","innovative-drugs/data/indications.json","biosimilars/data/medicare.json","medical-insurance/trends.json",
       "vaccines/center-updates.json","blood-products/center-updates.json",
       "update-center/financial-coverage.json","update-center/operating-review.json","update-center/operating-metrics.json",
       "dashboard/dashboard.json", "index.html", "dashboard/index.html", "dashboard/dashboard.js", "dashboard/dashboard.css", "assets/chart-reading.js",
       "medical-services/activity.json", "medical-services/index.html", "medical-services/service-activity.csv",
       "innovative-drugs/components.js",
       "ivd-icl/public-data/outsourcing.json", "ivd-icl/index.html", "ivd-icl/research.js", "ivd-icl/research.css", "ivd-icl/comparability.js",
       "assets/research-export.js", "catalog/index.html", "catalog/data.json", "catalog/catalog.js", "update-center/trade-review.json","update-center/trade-integrity.json"]
files.extend(str(x.relative_to(site/"v2")) for x in (site/"v2").glob("*/public-data/*.json"))
if (site/"v2/catalog/snapshots.json").exists():
    files.extend(["catalog/snapshots.json","assets/research-topic.js","assets/research-series.js","assets/research-section.css"])
    files.extend(str(x.relative_to(site/"v2")) for x in sorted((site/"v2/catalog/series").glob("*.json")))
innovative=(site/"v2/innovative-drugs/summary.json").exists()
if innovative:
    files.extend("innovative-drugs/"+p for p in ("summary.json","index.html","glp1/index.html","glp1/tracker.js",
                                                "clinical-benchmark.js","clinical-report-layout.js","clinical-research.js","clinical-gap.js",
                                                "data/clinical_china_evidence.json","data/clinical_report_selection.json",
                                                "data/product_sales.json","data/trial_results.json","data/regulatory_events.json",
                                                "data/commercial_events.json","data/reimbursement.json"))
    files.extend(str(p.relative_to(site/"v2")) for p in (site/"v2/innovative-drugs/data").glob("*-[0-9].json"))
oncology=(site/"v2/innovative-drugs/beyond-pd1/research.json").exists()
if oncology:
    files.extend(str(p.relative_to(site/"v2")) for p in
                 sorted((site/"v2/innovative-drugs/beyond-pd1").glob("*")) if p.is_file())
immunology=(site/"v2/innovative-drugs/immunology/research.json").exists()
if immunology:
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
    from innovative.immunology import IMMUNOLOGY_TABLES
    files.extend(str(p.relative_to(site/"v2")) for p in
                 sorted((site/"v2/innovative-drugs/immunology").glob("*")) if p.is_file())
    files.extend(f"innovative-drugs/data/{name}.json" for name in IMMUNOLOGY_TABLES)
if (site/"v2/innovative-drugs/alzheimers/research.json").exists():
    for folder in ("alzheimers", "endpoints"):
        files.extend(str(p.relative_to(site/"v2")) for p in sorted((site/"v2/innovative-drugs"/folder).glob("*")) if p.is_file())
    files.extend(["innovative-drugs/endpoint-guide.js", "innovative-drugs/evidence/alzheimers.json"])
files.extend('drugs/'+x.name for x in sorted((site/'v2/drugs').glob('*')) if x.is_file())
hashes={f"v2/{x}":sha256((site/"v2"/x).read_bytes()).hexdigest() for x in files if (site/"v2"/x).exists()}

def rows(path):
    file=site/"v2"/path
    return json.loads(file.read_text())["records"] if file.exists() else []

finance=[r for r in rows("pharmacy/public-data/financials.standard.json") if r["ticker"]=="603939.SH"]
cms=[r["item"]["period"] for r in rows("biosimilars/public-data/cms.partb-values.json")
     if r.get("period_meta",{}).get("kind")=="cumulative"]
monthly={}
fresh_trade={}
reference_trade={}
allowed=set(json.loads((site/'v2/update-center/trade-integrity.json').read_text())['allowed'])
priority={"api":"30019010","medical-devices":"90221200","vaccines":"30024100"}
reference={"api":"3001901000","medical-devices":"3822190090","vaccines":"3002410090"}
for topic,feed in {"api":"api","medical-devices":"devices","vaccines":"vax"}.items():
    values=rows(f"{topic}/public-data/{feed}.trade-monthly.json")
    if values:
        latest=values[-1]
        series={r["period"]:r for r in values if r["product"]==latest["product"] and r["flow"]==latest["flow"]}
        y,m=map(int,latest["period"][:7].split("-"))
        def month(i):
            return f"{i//12:04d}-{i%12+1:02d}-01"
        n=y*12+m-1
        trail=[series.get(month(i)) for i in range(n-2,n+1)]
        prior=series.get(month(n-12))
        same=lambda r: r and r["code"]==latest["code"] and r["unit"]==latest["unit"]
        monthly[topic]={k:latest[k] for k in ("period","product","flow","amount","qty","asp")}
        monthly[topic]["rolling"]=sum(r["amount"] for r in trail) if all(same(r) for r in trail) else None
        monthly[topic]["growth"]=(latest["amount"]/prior["amount"]-1)*100 if same(prior) and prior["amount"]>0 else None
    picked=[r for r in rows(f"{topic}/public-data/{feed}.trade-summary.json")
            if r["product"]==priority[topic] and r["flow"]=="X"]
    if picked:
        fresh_trade[topic]={k:picked[-1][k] for k in ("period","product","flow","amount","qty","unit","asp")}
    series=[r for r in rows(f"{topic}/public-data/{feed}.trade-reference-history.json")
            if r['id'] in allowed and r['flow']=='X']
    series.sort(key=lambda r:(r["product"]==reference[topic],r['period']))
    reference_trade[topic]={"isolated":True}
    if series:
        reference_trade[topic]={k:series[-1][k] for k in ("period","product","amount")}
agency=rows("vaccines/public-data/vax.agency-coverage.json")
known=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
item=next((r["item"] for r in rows("biosimilars/public-data/cms.partb-values.json")
           if r["item"]["period"]==max(cms,default=None) and r["item"]["code"]=="J0178"),None)
cms_full=next((r["item"] for r in rows("biosimilars/public-data/cms.partb-values.json")
               if r["item"]["period"]=="2025FY" and r["item"]["code"]=="J0178" and r.get("approved_revision")),None)
approved_op=rows("update-center/operating-metrics.json")
dash = json.loads((site/"v2/dashboard/dashboard.json").read_text()) if (site/"v2/dashboard/dashboard.json").exists() else None
data={"commit":known,"hashes":hashes,
      "finance":{**{k:finance[-1][k] for k in ("ticker","period")},
                 "quarter_revenue":finance[-1]["quarter"]["revenue"]} if finance else None,
      "cms":max(cms,default=None),"cms_value":item,"cms_full_year":cms_full,"monthly":monthly,
      "fresh_trade":fresh_trade,"reference_trade":reference_trade,
      "operating":next((r for r in reversed(approved_op) if r["metric"]=="plasma_collection"),None),
      "agency":{"period":agency[-1]["period"],"total":agency[-1]["registered_agencies"]} if agency else None,
      "dashboard": bool(dash), "innovative": innovative, "oncology": oncology, "immunology": immunology, "ivd": (site/"v2/ivd-icl/index.html").exists(),
      "research_standard": (site/"v2/catalog/snapshots.json").exists(),
      "post_audit": (site/"v2/catalog/data.json").exists(),
      "audit": 'id="site-audit"' in (site/"v2/update-center/index.html").read_text()}
output.write_text(json.dumps(data,indent=2)+"\n")
