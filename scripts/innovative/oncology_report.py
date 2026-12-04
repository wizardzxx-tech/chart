"""Editorial selection and source-backed candidate queue for the oncology report."""
from datetime import date, timedelta
import json
from pathlib import Path
import re

CONFIG = Path(__file__).resolve().parents[2] / "config/oncology_report.json"
DISCOVERY = "innovative.oncology-discovery"


def report_review(tables, trials, sources, tasks, now):
    config = json.loads(CONFIG.read_text())
    reviewed = date.fromisoformat(config["reviewed_on"])
    next_review = reviewed + timedelta(days=config["review_interval_days"])
    window = (now - timedelta(days=180)).isoformat()
    as_of = now.isoformat()
    comparisons = {c["id"]: c for c in tables["trial_comparisons"]}
    settings = {s["id"]: s["indication_id"] for s in tables["treatment_settings"]}
    selected = {key for keys in config["selection"].values() for key in keys}
    candidates = {}

    for result in tables["survival_analyses"]:
        comparison = comparisons[result["comparison_id"]]
        trial = trials[comparison["trial_id"]]
        publication = sources[result["source_id"]]
        stamp = publication.get("published") or result.get("cutoff")
        if (comparison["id"] in selected or not comparison["randomized"] or "PHASE3" not in trial["phases"]
                or result.get("subgroup_id") or result["endpoint"] not in {"PFS", "OS", "EFS"}
                or not result.get("formal_test") or not result["chart_default"] or not stamp or not window <= stamp <= as_of):
            continue
        key = comparison["id"]
        if key not in candidates or stamp > candidates[key]["date"]:
            candidates[key] = {"trial_id": trial["id"], "title": trial.get("oncology_name") or trial["title"],
                               "tumors": [settings[comparison["setting_id"]]], "date": stamp, "url": publication["url"],
                               "status": "published_result", "comparison_id": key}

    trial_by_registry = {nct: t for t in trials.values() for nct in t["registry_ids"]}
    for task in tasks.values():
        if task.get("dataset_id") != DISCOVERY or task.get("status") != "open":
            continue
        if not task.get("featured_review_candidate") and "组间结果" not in task.get("indicators", ""):
            continue
        nct = re.fullmatch(r"https://clinicaltrials\.gov/api/v2/studies/(NCT\d+)", task.get("url", ""))
        if not nct:
            continue
        registry_id = nct[1]
        trial = trial_by_registry.get(registry_id)
        if not task.get("featured_review_candidate") and (
                not trial or "PHASE3" not in trial["phases"] or trial.get("allocation") != "RANDOMIZED"):
            continue
        stamp = task.get("published") or task.get("period")
        if not stamp or stamp > as_of:
            continue
        key = f"pending/{registry_id}"
        if key not in candidates or stamp > candidates[key]["date"]:
            candidates[key] = {"trial_id": registry_id, "title": (trial or {}).get("oncology_name") or task["title"],
                               "tumors": task.get("oncology_indications") or (trial or {}).get("indication_ids", []),
                               "date": stamp, "url": f"https://clinicaltrials.gov/study/{registry_id}",
                               "status": "pending_evidence_review"}

    return {**config, "next_review_due": next_review.isoformat(), "due": now >= next_review,
            "candidates": sorted(candidates.values(), key=lambda r: (r["date"], r["trial_id"]), reverse=True)}
