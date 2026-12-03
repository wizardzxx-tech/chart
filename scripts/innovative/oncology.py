"""Relational oncology evidence and publication checks shared across indications."""
from collections import defaultdict
from datetime import date
from math import isfinite

ONCOLOGY_TABLES = {
    "regimens": {},
    "regimen_components": {"regimen_id": "regimens", "molecule_id": "molecules"},
    "treatment_settings": {"indication_id": "indications"},
    "trial_comparisons": {"trial_id": "trials", "experimental_arm_id": "trial_arms", "control_arm_id": "trial_arms",
                          "setting_id": "treatment_settings"},
    "survival_analyses": {"comparison_id": "trial_comparisons", "subgroup_id": "biomarker_subgroups"},
    "survival_curves": {"analysis_id": "survival_analyses", "arm_id": "trial_arms"},
    "risk_tables": {"curve_id": "survival_curves"},
    "biomarker_subgroups": {"comparison_id": "trial_comparisons", "target_id": "targets"},
    "adc_properties": {"molecule_id": "molecules", "target_id": "targets"},
    "standard_of_care": {"setting_id": "treatment_settings", "regimen_id": "regimens"},
    "market_segments": {"setting_id": "treatment_settings"},
    "treatment_displacement": {"segment_id": "market_segments", "comparison_id": "trial_comparisons"},
}

ENDPOINTS = {"PFS", "OS", "EFS", "DFS", "DOR"}
OUTCOMES = {"met", "failed", "descriptive", "immature", "undisclosed"}
CURVE_ORIGINS = {"digitized", "reported_landmark", "reported_km", "reconstructed_pseudo_ipd"}


def regimen_signature(parts):
    return tuple(sorted((row["stage"], row["molecule_id"] or "", row.get("material") or "",
                         row.get("choice") or "", row.get("dose") or "", row.get("schedule") or "") for row in parts))


def validate_oncology(ids):
    """Validate grain, statistical roles and publication eligibility."""
    if "regimens" not in ids:
        return
    parts = defaultdict(list)
    for row in ids["regimen_components"].values():
        if bool(row.get("molecule_id")) == bool(row.get("material")):
            raise ValueError(f"Regimen component must identify one drug or a stated class: {row['id']}")
        parts[row["regimen_id"]].append(row)
    signatures = set()
    for regimen in ids["regimens"].values():
        signature = regimen_signature(parts[regimen["id"]])
        if not signature or signature in signatures or len(set(signature)) != len(signature):
            raise ValueError(f"Empty regimen, duplicate regimen or repeated component: {regimen['id']}")
        signatures.add(signature)

    arms = ids["trial_arms"]
    comparisons = ids["trial_comparisons"]
    for arm in arms.values():
        if arm.get("topic") == "oncology" and arm.get("regimen_id") not in ids["regimens"]:
            raise ValueError(f"Oncology arm missing regimen: {arm['id']}")
    for comparison in comparisons.values():
        active = arms[comparison["experimental_arm_id"]]
        control = arms.get(comparison.get("control_arm_id"))
        if active["trial_id"] != comparison["trial_id"] or not active.get("regimen_id"):
            raise ValueError(f"Experimental arm belongs to another trial: {comparison['id']}")
        if control and (control["trial_id"] != active["trial_id"] or
                        control["id"] == active["id"] or not control.get("regimen_id")):
            raise ValueError(f"Invalid oncology control: {comparison['id']}")
        if comparison.get("randomized") and not control:
            raise ValueError(f"Randomized comparison lacks its control: {comparison['id']}")
        indication = ids["treatment_settings"][comparison["setting_id"]]["indication_id"]
        if indication not in ids["trials"][comparison["trial_id"]]["indication_ids"]:
            raise ValueError(f"Treatment setting and trial refer to different tumors: {comparison['id']}")

    analyses = ids["survival_analyses"]
    for row in analyses.values():
        if row.get("cutoff"):
            date.fromisoformat(row["cutoff"] + "-01" if len(row["cutoff"]) == 7 else row["cutoff"])
        if not row.get("source_id") or not row.get("population") or not row.get("analysis_stage"):
            raise ValueError(f"Missing oncology analysis provenance or analysis population: {row['id']}")
        hr, lo, hi = (row.get(k) for k in ("hr", "ci_low", "ci_high"))
        study = comparisons[row["comparison_id"]]
        if row["endpoint"] not in ENDPOINTS or row["result_status"] not in OUTCOMES:
            raise ValueError(f"Unknown oncology result status or endpoint: {row['id']}")
        if hr is not None and (not study.get("control_arm_id") or not isfinite(hr) or hr <= 0):
            raise ValueError(f"HR requires a valid experiment and control: {row['id']}")
        if (lo is not None or hi is not None) and (hr is None or lo is None or hi is None or not 0 < lo <= hr <= hi):
            raise ValueError(f"Malformed HR interval: {row['id']}")
        if row["result_status"] in {"met", "failed"} and not row.get("formal_test"):
            raise ValueError(f"Formal result status missing prespecified test: {row['id']}")
        if row["result_status"] in {"immature", "undisclosed"} and row.get("formal_test"):
            raise ValueError(f"Immature or undisclosed threshold marked as tested: {row['id']}")
        if row.get("planned_events") is not None and (not isinstance(row["planned_events"], int) or row["planned_events"] <= 0):
            raise ValueError(f"Invalid planned events: {row['id']}")
        if row.get("subgroup_id") and ids["biomarker_subgroups"][row["subgroup_id"]]["comparison_id"] != row["comparison_id"]:
            raise ValueError(f"Subgroup belongs to another comparison: {row['id']}")

    curves = ids["survival_curves"]
    for row in curves.values():
        study = comparisons[analyses[row["analysis_id"]]["comparison_id"]]
        if row["arm_id"] not in (study["experimental_arm_id"], study.get("control_arm_id")):
            raise ValueError(f"Curve references a different arm: {row['id']}")
        if row["origin"] not in CURVE_ORIGINS or not row.get("locator"):
            raise ValueError(f"Curve is missing its evidence type or original location: {row['id']}")
        if row["origin"] == "digitized" and (not row.get("error_pp") or not row.get("method")):
            raise ValueError(f"Digitized curve is missing error or method: {row['id']}")
        if row["origin"] == "reconstructed_pseudo_ipd" and (row.get("validation_error") is None or not row.get("method")):
            raise ValueError(f"Reconstructed data is missing its method or validation error: {row['id']}")
        prior_t, prior_p = -1, 100
        if not row.get("points") or not row.get("source_id"):
            raise ValueError(f"Empty or unsourced curve: {row['id']}")
        for t, p in row["points"]:
            if not isfinite(t) or not isfinite(p) or t < 0 or not prior_t < t or not 0 <= p <= prior_p:
                raise ValueError(f"Invalid KM time or increasing survival: {row['id']}")
            prior_t, prior_p = t, p
    for row in ids["risk_tables"].values():
        prior_t, prior_n = -1, float("inf")
        prior_totals = {"events": 0, "censored": 0}
        initial_n = row["points"][0]["at_risk"] if row["points"] else 0
        for point in row["points"]:
            t,n = point["month"],point["at_risk"]
            if not isfinite(t) or t < 0 or not prior_t < t or not isinstance(n,int) or not 0 <= n <= prior_n:
                raise ValueError(f"Invalid number-at-risk row: {row['id']}")
            for field, previous in prior_totals.items():
                count = point.get(field)
                if count is None:
                    continue
                if not isinstance(count, int) or not previous <= count <= initial_n:
                    raise ValueError(f"Invalid cumulative {field} in risk table: {row['id']}")
                prior_totals[field] = count
            prior_t, prior_n = t,n
    market_allocations(ids["market_segments"].values(), ids["treatment_displacement"].values())


def market_allocations(segments, assumptions):
    """Calculate scenario allocations once per population and exclusivity group."""
    segment_by_id = {r["id"]: r for r in segments}
    populations = set()
    for row in segment_by_id.values():
        identity = (row["region"], row["period"], row["patient_pool_id"])
        n = row.get("eligible_patients")
        if n is not None and (not isfinite(n) or n < 0):
            raise ValueError(f"Invalid eligible patient count: {row['id']}")
        if identity in populations:
            raise ValueError(f"Repeated market patient pool: {row['id']}")
        populations.add(identity)

    used = defaultdict(float)
    modeled = []
    ids = set()
    for row in assumptions:
        segment = segment_by_id[row["segment_id"]]
        identity = row["segment_id"], row.get("scenario_id"), row["path"]
        if identity in ids:
            raise ValueError(f"Duplicate market path: {row['id']}")
        ids.add(identity)
        penetration = row.get("share")
        n = segment.get("eligible_patients")
        if penetration is not None:
            if not 0 <= penetration <= 1:
                raise ValueError(f"Invalid market share: {row['id']}")
            if row.get("exclusive",True):
                group = identity[:2]
                used[group] += penetration
                if used[group] > 1 + 1e-10:
                    raise ValueError(f"Scenario allocates a population more than once: {row['id']}")
        patients = n * penetration if n is not None and penetration is not None else None
        price,cycles = row.get("net_price_per_cycle"),row.get("cycles")
        if any(v is not None and (not isfinite(v) or v < 0) for v in (price,cycles)):
            raise ValueError(f"Invalid market price or treatment cycles: {row['id']}")
        revenue = patients * price * cycles if None not in (patients,price,cycles) else None
        modeled.append({**row,"modeled_patients":patients,"modeled_revenue":revenue})
    return modeled
