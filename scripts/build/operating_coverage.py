"""Build the read-only review surface from existing publication receipts."""
import json

from research.operating_review import compare
from updaters.operating_metrics import TARGET,schema


def build(repo,site):
    snapshot=json.loads((repo/TARGET).read_text())
    old=snapshot["records"]
    additions=json.loads((repo/"config/operating-rm62.json").read_text())
    additions+=json.loads((repo/"config/operating-rm63.json").read_text())
    from build.operating_bridges import additions as bridges
    additions+=json.loads((repo/"config/operating-rm64.json").read_text())
    additions+=bridges(old+additions)
    known={r["id"]:r for r in old}
    for row in additions:
        if row["id"] in known:
            if row!=known[row["id"]]:
                raise ValueError("Operating disclosure conflict: "+row["id"])
            continue
        known[row["id"]]=row
        old.append(row)
    for row in additions:
        if row.get("extraction")=="rm63-calculated":
            current,previous=[known[k] for k in row["input_ids"]]
            if (current["metric"]!=previous["metric"] or current["unit"]!=previous["unit"] or
                current["value"]-previous["value"]!=row["value"]):
                raise ValueError("Recheck quarterly bridge "+row["id"])
    from build.disclosures import enrich
    enrich(old)
    from build.operating_quality import project
    project(snapshot)
    (site/TARGET).write_text(json.dumps(snapshot,ensure_ascii=False,separators=(",",":"))+"\n")
    ledger=json.loads((repo/"logs/review.json").read_text())["tasks"]
    config=schema()
    docs=[]
    for identifier,task in ledger.items():
        if task.get("review_type")!="operating":
            continue
        candidates=[{**value,**compare(value,old)} for value in task["candidates"]]
        docs.append({k:task[k] for k in ("ticker","title","period","status","url")} |
                    {"id":identifier,"candidates":candidates})
    output=site/"v2/update-center/operating-review.json"
    output.write_text(json.dumps({"definitions":config["metrics"],"documents":docs},ensure_ascii=False,
                       separators=(",",":"))+"\n")
