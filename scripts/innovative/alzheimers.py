"""Join Alzheimer readouts to the shared trial catalog and enforce comparison grain."""
from pathlib import Path
import json
from math import isfinite

TABLES = {"alzheimer_comparisons": {"trial_id": "trials"}}


def evidence(data):
    path = data.parent / "evidence/alzheimers.json"
    return json.loads(path.read_text()) if path.exists() else {}


def slowing(active, control, difference=None):
    """Descriptive slowing is meaningful only when both groups worsened on CDR-SB."""
    if active is None or control is None or active < 0 or control <= 0:
        return None
    return -100 * (difference if difference is not None else active - control) / control


def validate(ids, research):
    comparisons = ids.get("alzheimer_comparisons", {})
    trials, arms, sources = (ids[name] for name in ("trials", "trial_arms", "sources"))
    for c in comparisons.values():
        t = trials[c["trial_id"]]
        if t.get("topic") != "alzheimers" or c["stage"] != t["ad_stage"]:
            raise ValueError(f"Incorrect Alzheimer's trial population: {c['id']}")
        pair = [arms[id] for id in c["arm_ids"]]
        if [(a["trial_id"], a["role"]) for a in pair] != [(t["id"], "active"), (t["id"], "placebo")]:
            raise ValueError(f"Invalid arms: {c['id']}")
        observations = {r["key"]: r for r in c["observations"]}
        if len(observations) != len(c["observations"]) or c["primary"] not in observations:
            raise ValueError(f"Duplicate or missing study endpoint: {c['id']}")
        for result in observations.values():
            estimate, ci = result.get("estimate"), result.get("ci")
            if ci and not ci[0] <= estimate <= ci[1]:
                raise ValueError(f"Incorrect interval: {c['id']}")
            if result["key"] == "amyloid":
                if result["unit"] != "Centiloid" or not result.get("population") or "match_population" not in result:
                    raise ValueError(f"Unscoped PET result: {c['id']}")
                if result["match_population"] and result["population"] != c["population"]:
                    raise ValueError(f"PET population mismatch: {c['id']}")
            if "events" in result:
                if any(not 0 <= count <= n or abs(100 * count/n - value) > .051
                       for count, n, value in zip(result["events"], result["n"], result["values"])):
                    raise ValueError(f"ARIA denominator mismatch: {c['id']}")

    nodes = {n["id"] for n in research["pathway"]["nodes"]}
    for edge in research["pathway"]["edges"]:
        if not {edge["from_id"], edge["to_id"]} <= nodes or edge["source_id"] not in sources:
            raise ValueError(f"Unsourced Alzheimer pathway edge: {edge['id']}")
    for curve in research["curves"]:
        points = curve["points"]
        comparison = comparisons[curve["comparison_id"]]
        final = next(r for r in comparison["observations"] if r["key"] == curve["key"])
        if points[-1]["value"] != final["values"][curve["arm"]] or curve["source_id"] not in sources:
            raise ValueError(f"Curve endpoint differs from the published table: {curve['id']}")
        periods = [r["time"] for r in points]
        if periods != sorted(set(periods)) or len(periods) < 3:
            raise ValueError(f"Missing ordered visits: {curve['id']}")
        for point in points:
            if not isfinite(point["value"]) or (point["origin"] == "digitized" and point["error_points"] is None):
                raise ValueError(f"Invalid digital observation: {curve['id']}")
    for item in research["diagnostics"]:
        if item["n"] <= 0 or not item.get("comparator") or item["source_id"] not in sources:
            raise ValueError("Diagnostic study missing sample, reference standard or source")


def view(ids, research, now):
    validate(ids, research)
    trials = [r for r in ids["trials"].values() if r.get("topic") == "alzheimers"]
    comparisons = list(ids["alzheimer_comparisons"].values())
    molecules = {m for t in trials for m in t["molecule_ids"]} | {m for node in research["pathway"]["nodes"] for m in node["drugs"]}
    products = {p["id"]: p for p in ids["products"].values() if p.get("topic") == "alzheimers"}
    events = [r for r in ids["regulatory_events"].values() if r["product_id"] in products]
    sales = [r for r in ids["product_sales"].values() if r["product_id"] in products]
    deals = [r for r in ids["licensing_deals"].values() if r.get("molecule_id") in molecules and r.get("topic") == "alzheimers"]
    trial_ids = {t["id"] for t in trials}
    catalysts = [r for r in ids["catalysts"].values() if r["trial_id"] in trial_ids]
    sources = {r["source_id"] for r in (*trials, *comparisons, *events, *sales, *deals, *catalysts,
               *research["curves"], *research["pathway"]["edges"], *research["diagnostics"], *research["labels"])}
    sources |= {r["source_id"] for r in (*research.get("apoe_safety", ()), *research.get("next_mechanisms", ()))}
    sources |= {t["result_source_id"] for t in trials if t.get("result_source_id")}
    sources |= {r["followup_source_id"] for r in research["diagnostics"] if r.get("followup_source_id")}
    return {**research, "as_of": now.isoformat(), "trials": trials, "comparisons": comparisons,
            "molecules": {m: ids["molecules"][m] for m in molecules},
            "companies": {ids["molecules"][m]["company_id"]: ids["companies"][ids["molecules"][m]["company_id"]] for m in molecules},
            "products": products, "sales": sales, "events": events, "deals": deals, "catalysts": catalysts,
            "sources": {s: ids["sources"][s] for s in sources}}
