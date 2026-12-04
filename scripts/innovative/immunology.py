"""Shared immunology records and the evidence-backed disease view."""
from collections import defaultdict
from decimal import Decimal
import json

IMMUNOLOGY_TABLES = {
    "pathway_nodes": {"target_id": "targets"},
    "pathway_context": {"indication_id": "indications"},
    "pathway_edges": {"from_id": "pathway_nodes", "to_id": "pathway_nodes", "context_id": "pathway_context"},
    "target_disease_evidence": {"target_id": "targets", "indication_id": "indications", "trial_id": "trials",
                                "regulatory_event_id": "regulatory_events", "molecule_id": "molecules"},
    "drug_target_actions": {"target_id": "targets", "molecule_id": "molecules", "node_id": "pathway_nodes"},
    "immunology_endpoints": {"indication_id": "indications"},
    "dosing_regimens": {"molecule_id": "molecules", "indication_id": "indications"},
    "immunology_comparisons": {"trial_id": "trials", "indication_id": "indications", "endpoint_id": "immunology_endpoints",
                               "active_result_id": "trial_results", "control_result_id": "trial_results",
                               "dosing_id": "dosing_regimens"},
    "responder_curves": {"indication_id": "indications", "endpoint_id": "immunology_endpoints"},
    "treatment_withdrawal": {"trial_id": "trials", "active_result_id": "trial_results", "control_result_id": "trial_results"},
    "safety_analyses": {"trial_id": "trials", "active_arm_id": "trial_arms", "control_arm_id": "trial_arms"},
    "head_to_head_comparisons": {"comparison_id": "immunology_comparisons"},
}

RELATIONS = {
    "activation", "suppression", "differentiation", "secretion", "binding", "shared",
    "synergy", "feedback", "context", "association",
}
ACTIONS = {"blockade", "agonism", "depletion", "igg_reduction", "cell_therapy", "inhibition"}


def evidence(data):
    path = data.parent / "evidence/immunology.json"
    return json.loads(path.read_text()) if path.is_file() else {}


def merged(records, seeds):
    # Canonical versions approved through the shared review process take precedence.
    return list({r["id"]: r for r in (*seeds, *records)}.values())


def validate_immunology(ids):
    for table in IMMUNOLOGY_TABLES:
        for row in ids.get(table, {}).values():
            if not row.get("source_id") or not row.get("locator"):
                raise ValueError(f"Missing immunology evidence locator for {row['id']}")
    for row in ids.get("pathway_edges", {}).values():
        if (row["relation"] not in RELATIONS or row["from_id"] == row["to_id"]
                or row["direction"] != "directed" or not row["evidence"] or not row["status"]):
            raise ValueError(f"Invalid immunology relation {row['id']}")
    for row in ids.get("drug_target_actions", {}).values():
        if row["action"] not in ACTIONS:
            raise ValueError(f"Invalid therapeutic mechanism {row['id']}")
    for row in ids.get("target_disease_evidence", {}).values():
        if row["status"] == "approved" and not row.get("regulatory_event_id"):
            raise ValueError(f"Approval evidence has no regulatory action: {row['id']}")
        if row["status"] in {"phase3_success", "failed"} and not row.get("trial_id"):
            raise ValueError(f"Clinical evidence has no registered trial: {row['id']}")
    for row in ids.get("immunology_comparisons", {}).values():
        active, control, a, c = arms_and_results(ids, row)
        comparable = ("week", "metric", "population", "analysis", "window")
        endpoint = ids["immunology_endpoints"][row["endpoint_id"]]
        if (a["trial_id"] != c["trial_id"] or a["trial_id"] != row["trial_id"]
                or active["metric"] != endpoint["id"] or row["indication_id"] != endpoint["indication_id"]
                or any(active[field] != control[field] for field in comparable)):
            raise ValueError(f"Mismatched clinical comparison {row['id']}")
        if any(r["unit"] != "%" or not 0 <= r["value"] <= 100 for r in (active, control)):
            raise ValueError(f"Invalid response rate {row['id']}")
    for row in ids.get("responder_curves", {}).values():
        points = [ids["immunology_comparisons"][p] for p in row["comparison_ids"]]
        signatures = set()
        weeks = []
        for point in points:
            active, _, arm, control = arms_and_results(ids, point)
            signatures.add((arm["id"], control["id"], active["population"], active["analysis"], point["endpoint_id"]))
            weeks.append(active["week"])
        if len(weeks) < 2 or weeks != sorted(set(weeks)) or len(signatures) != 1 or points[0]["endpoint_id"] != row["endpoint_id"]:
            raise ValueError(f"Mixed visit or regimen curve {row['id']}")
    for row in ids.get("head_to_head_comparisons", {}).values():
        comparison = ids["immunology_comparisons"][row["comparison_id"]]
        _, _, active, control = arms_and_results(ids, comparison)
        if control["role"] != "active_control" or not row.get("test") or (
            row["test"] == "noninferiority" and row.get("margin_pp") is None
        ):
            raise ValueError(f"Invalid formal active comparison {row['id']}")
        if revision := row.get("revision"):
            history = row.get("previous_versions", ())
            if (revision["status"] != "current" or revision["analysis_n"] != active["n"] + control["n"]
                    or any(a.get("n_basis") != "corrected_analysis" for a in (active, control))
                    or not history or history[-1]["analysis_n"] - revision["excluded_n"] != revision["analysis_n"]
                    or any(r["status"] != "superseded" for r in history)
                    or any(r["source_id"] not in ids["sources"] for r in (revision, *history))):
                raise ValueError(f"Invalid corrected clinical analysis {row['id']}")


def arms_and_results(ids, row):
    active, control = (ids["trial_results"][row[f"{arm}_result_id"]] for arm in ("active", "control"))
    return active, control, ids["trial_arms"][active["arm_id"]], ids["trial_arms"][control["arm_id"]]


def gap(a, c):
    return float(Decimal(str(a)) - Decimal(str(c)))


def view(ids, now, layout):
    diseases = {k: v["name"] for k, v in ids["indications"].items() if v.get("topic") == "immunology"}
    required_sources = set()
    comparisons = {}
    tests = {row["comparison_id"]: row for row in ids["head_to_head_comparisons"].values()}
    safety = defaultdict(list)
    for row in ids["safety_analyses"].values():
        safety[row["trial_id"]].append(row)
    for row in ids["immunology_comparisons"].values():
        active, control, a, c = arms_and_results(ids, row)
        trial = ids["trials"][row["trial_id"]]
        mol = ids["molecules"][a["molecule_id"]]
        test = tests.get(row["id"])
        dose = ids["dosing_regimens"].get(row.get("dosing_id"))
        safety_rows = [s for s in safety[row["trial_id"]] if s["active_arm_id"] == a["id"] and s["control_arm_id"] == c["id"]]
        required_sources.update(r["source_id"] for r in (a, c, active, control, trial, dose, test, *safety_rows)
                                if r and r.get("source_id"))
        if test and test.get("revision"):
            required_sources.update(v["source_id"] for v in (test["revision"], *test["previous_versions"]))
        comparisons[row["id"]] = {
            **row, "trial": trial.get("short_name", trial["title"]), "registry_ids": trial["registry_ids"],
            "phase": trial["phases"], "molecule": mol["name"], "molecule_id": mol["id"], "route": mol["route"],
            "company": ids["companies"][mol["company_id"]]["name"], "mechanism": mol["mechanism"],
            "active": a, "control": c, "value": active["value"], "control_value": control["value"],
            "difference_pp": gap(active["value"], control["value"]), "week": active["week"],
            "population": active["population"], "analysis": active["analysis"], "window": active["window"],
            "origin": active["origin"], "error_pp": (active.get("error_pp", 0) + control.get("error_pp", 0)) or None,
            "dosing": dose, "formal_test": test, "safety": safety_rows,
        }
    actions = list(ids["drug_target_actions"].values())
    sales = []
    for row in ids["product_sales"].values():
        product = ids["products"][row["product_id"]]
        if product.get("topic") == "immunology":
            sales.append({**row, "brand": product["name"], "molecule_id": product["molecule_id"]})
    approvals = [r for r in ids["regulatory_events"].values()
                 if ids["products"].get(r.get("product_id"), {}).get("topic") == "immunology"]
    trials = [r for r in ids["trials"].values() if r.get("topic") == "immunology"]
    output = {key: list(ids[key].values()) for key in (
        "pathway_nodes", "pathway_edges", "pathway_context", "drug_target_actions", "target_disease_evidence",
        "immunology_endpoints", "responder_curves", "treatment_withdrawal")}
    extra = [*comparisons.values(), *sales, *approvals, *trials, *(x for group in output.values() for x in group)]
    required_sources.update(x["source_id"] for x in extra if x.get("source_id"))
    required_sources.update(r["source_id"] for r in layout["signals"])
    if fx_source := layout.get("commercial", {}).get("fx_source_id"):
        required_sources.add(fx_source)
    required_sources.update(row["source_id"] for row in layout.get("commercial", {}).get("biosimilar", {}).values())
    return {**output, **layout, "as_of": now.isoformat(), "diseases": diseases, "comparisons": list(comparisons.values()),
            "molecules": {k: {**r, "company": ids["companies"][r["company_id"]]["name"]}
                          for k, r in ids["molecules"].items() if r.get("topic") == "immunology"},
            "targets": {a["target_id"]: ids["targets"][a["target_id"]] for a in actions},
            "sales": sales, "approvals": approvals, "trials": trials,
            "sources": {k: ids["sources"][k] for k in required_sources}}
