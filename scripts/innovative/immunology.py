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
    "antibody_comparisons": {"trial_id": "trials", "molecule_id": "molecules", "indication_id": "indications"},
    "antibody_curves": {"trial_id": "trials", "molecule_id": "molecules", "indication_id": "indications"},
    "antibody_pd_landmarks": {"trial_id": "trials", "molecule_id": "molecules", "indication_id": "indications"},
    "immune_reset_cohorts": {"trial_id": "trials", "molecule_id": "molecules"},
    "immune_reset_patient_tracks": {"cohort_id": "immune_reset_cohorts", "indication_id": "indications"},
    "china_immunology_programs": {"molecule_id": "molecules"},
    "ibd_safety": {"trial_id": "trials", "molecule_id": "molecules", "indication_id": "indications"},
    "respiratory_comparisons": {"trial_id": "trials", "molecule_id": "molecules", "indication_id": "indications",
                                "active_arm_id": "trial_arms", "control_arm_id": "trial_arms"},
    "respiratory_subgroups": {"comparison_id": "respiratory_comparisons", "indication_id": "indications"},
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
            if not row.get("source_id") or not (row.get("locator") or row.get("source_locator") or table == "respiratory_subgroups"):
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
        if ibd := row.get("ibd"):
            if (ibd["report_phase"] not in {"induction", "maintenance"} or not ibd["design"] or not ibd["cohort"]
                    or (ibd["n_active"], ibd["n_control"]) != (a["n"], c["n"])
                    or any(result.get("denominator") != arm["n"] or arm["n"] <= 0
                           for result, arm in ((active, a), (control, c)))):
                raise ValueError(f"Invalid IBD analysis cohort {row['id']}")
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

    sales = ids.get("product_sales", {})
    for row in sales.values():
        if row.get("topic") != "immunology" or row.get("basis") != "derived_same_scope":
            continue
        evidence = row["derivation"]
        rows = [sales[k] for k in evidence["operand_ids"]]
        year = row["period"][:4]
        compare = ("product_id", "company_id", "currency", "region", "value_basis", "scope")
        if (row["period"] != year + "Q4"
                or [r["period"] for r in rows] != [year, *(year + f"Q{i}" for i in range(1, 4))]
                or any(any(r.get(k) != row.get(k) for k in compare) for r in rows)
                or set(row["source_ids"]) != {r["source_id"] for r in rows}
                or evidence["operands_million"] != [r["million"] for r in rows]
                or abs(row["million"] - rows[0]["million"] + sum(r["million"] for r in rows[1:])) > 0.0001):
            raise ValueError(f"Invalid immunology Q4 derivation {row['id']}")
    for row in ids.get("licensing_deals", {}).values():
        if row.get("topic") != "immunology":
            continue
        asset = row.get("molecule_id")
        assets = row.get("asset_ids", [asset] if asset else [])
        identified = (asset in assets if asset else row.get("program_label") and row.get("target_id") in ids["targets"])
        if (not identified or len(set(assets)) != len(assets) or not all(a in ids["molecules"] for a in assets)
                or (row.get("upfront_million") is not None and row.get("acquisition_million") is not None)):
            raise ValueError(f"Invalid immunology deal grain {row['id']}")
    for row in ids.get("catalysts", {}).values():
        if row.get("topic") == "immunology" and (not row.get("published") or
                any(row["molecule_id"] not in ids["trials"][trial]["molecule_ids"] for trial in row["trial_ids"])):
            raise ValueError(f"Invalid immunology company guidance {row['id']}")
        if row.get("event_type") == "fda_target_action" and (
            row.get("indication_id") not in ids["trials"][row["trial_id"]]["indication_ids"]
            or row.get("precision") != "day" or row.get("date_relation") not in {"on", "no_later_than"}
            or row.get("region") != "US" or row["id"] in ids["regulatory_events"]
        ):
            raise ValueError(f"Invalid FDA review date {row['id']}")


    validate_respiratory(ids)
    validate_antibody(ids)


def validate_antibody(ids):
    def source_exists(obs):
        return obs.get("source_id") in ids["sources"]

    comparisons = ids.get("antibody_comparisons", {})
    for row in comparisons.values():
        d = row["indication_id"]
        if d not in ids["trials"][row["trial_id"]]["indication_ids"]:
            raise ValueError(f"Incorrect antibody disease cohort {row['id']}")
        single = row["design"] == "single_arm"
        placebo = row["design"] == "randomized_placebo"
        if (single and row["control"]) or (placebo and row["control"] != "安慰剂"):
            raise ValueError(f"Invalid antibody comparator {row['id']}")
        evaluations = set()
        for obs in row["metrics"]:
            key = obs["key"], obs["window"], obs.get("analysis_type"), obs.get("label")
            if key in evaluations:
                raise ValueError(f"Duplicate antibody endpoint at the same visit {row['id']}/{obs['key']}")
            evaluations.add(key)
            values, sizes, ci = obs["values"], obs.get("n"), obs.get("ci")
            if (not source_exists(obs) or not obs["window"] or len(values) != 2
                    or (single and values[1] is not None) or (sizes and len(sizes) != 2)
                    or (ci and (obs["estimate"] is None or not ci[0] <= obs["estimate"] <= ci[1] or not obs["ci_level"]))):
                raise ValueError(f"Invalid antibody outcome {row['id']}/{obs['key']}")
            if obs.get("analysis_status") == "pending" and (
                values != [None, None] or any(obs.get(k) is not None for k in ("n", "estimate", "ci", "ci_level", "p"))
            ):
                raise ValueError(f"Pending endpoint contains results {row['id']}/{obs['key']}")
            if obs.get("effect_type") == "adjusted_percent_difference" and (
                not placebo or obs["key"] != "upcr_pct" or obs["estimate"] is None
                or not ci or not all(v is not None for v in values)
            ):
                raise ValueError(f"Unscoped adjusted UPCR effect {row['id']}/{obs['key']}")
            if obs["statistic"] and "geometric" in obs["statistic"].lower() and obs["estimate"] <= 0:
                raise ValueError(f"Invalid geometric ratio {row['id']}")
            if any(src not in ids["sources"] for src in obs.get("supporting_source_ids", ())):
                raise ValueError(f"Missing endpoint evidence {row['id']}/{obs['key']}")
            if obs.get("visit_day") is not None and obs["week"] != (obs["visit_day"] - obs["day_origin"]) / 7:
                raise ValueError(f"Incorrect fixed visit conversion {row['id']}")
            if obs.get("number_kind") == "events" and (
                not obs["definition"] or not sizes or any(
                    type(event) is not int or not 0 <= event <= size for event, size in zip(values, sizes))
                or (obs["estimate"] is not None and (obs["estimate"] <= 0 or obs["statistic"] not in {"HR", "RR"}))
            ):
                raise ValueError(f"Invalid kidney event counts {row['id']}/{obs['key']}")
            if obs["key"] in {"egfr_prespecified_slope", "egfr_post_hoc_slope"} and (
                obs.get("end_week") <= obs.get("start_week") or not obs.get("analysis_layer")
                or (obs["key"] == "egfr_post_hoc_slope") != (obs.get("analysis_type") == "post_hoc")
                or (obs.get("role") == "descriptive" and obs["p"] is not None)
            ):
                raise ValueError(f"Invalid slope analysis window {row['id']}/{obs['key']}")
        for obs in row["safety"]:
            if (not source_exists(obs) or not obs["window"] or not obs["population"]
                    or len(obs["values"]) != 2 or len(obs["n"]) != 2
                    or any(n <= 0 or not 0 <= k <= n for k, n in zip(obs["values"], obs["n"]))):
                raise ValueError(f"Invalid antibody safety observation {row['id']}")
    for curve in ids.get("antibody_curves", {}).values():
        weeks = [p["week"] for p in curve["points"]]
        if (weeks != sorted(set(weeks)) or len(weeks) < 2 or not curve["population"]
                or curve["origin"] not in {"registry_observed", "published_observed", "digitized"}):
            raise ValueError(f"Invalid antibody visit curve {curve['id']}")
    for row in (*ids.get("antibody_curves", {}).values(), *ids.get("antibody_pd_landmarks", {}).values()):
        if row.get("population_type", "patient") not in {"patient", "healthy"}:
            raise ValueError(f"Invalid pharmacodynamics population {row['id']}")
        if comparison_id := row.get("comparison_id"):
            match = comparisons[comparison_id]
            if (row["trial_id"], row["molecule_id"], row["indication_id"]) != (
                match["trial_id"], match["molecule_id"], match["indication_id"]
            ):
                raise ValueError(f"Different trial in pharmacodynamics evidence {row['id']}")
    cohorts = ids.get("immune_reset_cohorts", {})
    for row in cohorts.values():
        if ((row["design"] == "registry_only") != (row["treated_n"] is None)
                or any(d not in ids["indications"] for d in row["indication_ids"])
                or any(p["day"] < 0 for p in row["timeline"])):
            raise ValueError(f"Invalid immune reset evidence {row['id']}")
        for cohort in row.get("readouts", ()):
            n = cohort["n"]
            if (not 0 < n <= row["treated_n"] or not cohort["definition"] or not cohort["window"]
                    or any(value is not None and (type(value) is not int or not 0 <= value <= n)
                           for value in (cohort["clinical_n"], cohort["free_n"], cohort["off_n"]))
                    or (cohort["free_n"] is not None and
                        (cohort["clinical_n"] is None or cohort["off_n"] is None
                         or cohort["free_n"] > min(cohort["clinical_n"], cohort["off_n"])))):
                raise ValueError(f"Unverified drug-free remission {row['id']}")
        for field in ("relapse_n", "retreatment_n"):
            if row.get(field) is not None and not 0 <= row[field] <= row["treated_n"]:
                raise ValueError(f"Invalid immune reset follow-up denominator {row['id']}/{field}")
    seen = set()
    for track in ids.get("immune_reset_patient_tracks", {}).values():
        cohort = cohorts[track["cohort_id"]]
        key = track["cohort_id"], track["patient_label"]
        visits = {p["day"]: p["cells_per_ul"] for p in track["measurements"]}
        if (key in seen or track["indication_id"] not in cohort["indication_ids"] or len(visits) != len(track["measurements"])
                or track["last_measured_day"] != max(visits)
                or any(e["day"] not in visits for e in track["events"] if e["event_type"] in {"first_zero", "redetection", "last_measurement"})
                or any(e.get("value") != visits[e["day"]] for e in track["events"] if e["event_type"] in {"first_zero", "redetection"})):
            raise ValueError(f"Invalid patient-level timeline evidence {track['id']}")
        seen.add(key)
    for row in ids.get("china_immunology_programs", {}).values():
        if not row["stage"] or any(ind not in ids["indications"] for ind in row["indication_ids"]) or any(
            company not in ids["companies"] for company in row["partner_ids"]
        ):
            raise ValueError(f"Invalid China immunology program {row['id']}")



def validate_respiratory(ids):
    """Validate endpoint units and the analysis denominator before publication."""
    comparisons = ids.get("respiratory_comparisons", {})
    for row in comparisons.values():
        trial = ids["trials"][row["trial_id"]]
        a, b = (ids["trial_arms"][row[f"{key}_arm_id"]] for key in ("active", "control"))
        if (row["indication_id"] not in {"asthma", "copd"} or row["indication_id"] not in trial["indication_ids"]
                or a["trial_id"] != row["trial_id"] or b["trial_id"] != row["trial_id"]
                or a.get("molecule_id") != row["molecule_id"] or b.get("role") != "placebo"):
            raise ValueError(f"Mismatched respiratory trial {row['id']}")
        for item in row["exacerbations"]:
            n = item.get("odds_ratio") if item.get("odds_ratio") is not None else item.get("estimate")
            ci = item.get("ci")
            rates = item.get("arm_values")
            if (item["source_id"] not in ids["sources"] or (ci and (ci[0] <= 0 or n is None or not ci[0] <= n <= ci[1]
                    or item.get("ci_level") not in (90, 95)))
                    or (rates and (len(rates) != 2 or min(rates) < 0))
                    or (rates and item["kind"].endswith("_pct") and max(rates) > 100)
                    or (item["kind"].endswith("_pct") and item.get("estimate") is not None)
                    or (item["kind"] == "first_exac_hr" and rates)):
                raise ValueError(f"Invalid event measure {row['id']}")
        for reading in row["fev1"]:
            if (reading["measure"] not in {"pre_BD", "post_BD", "pre_BD_trough"}
                    or not 0 < reading["week"] <= 104
                    or reading["source_id"] not in ids["sources"]
                    or (reading["analysis_population"] == row["analysis_population"] and reading["n"] != [a["n"],b["n"]])):
                raise ValueError(f"Invalid respiratory FEV1 match {row['id']}")
        for item in row["safety"]:
            source_id = item.get("source_id", row["source_id"])
            limit = [100, 100] if item["unit"] == "%" else item["n"]
            if (source_id not in ids["sources"] or not item["window"]
                    or len(item["values"]) != 2 or len(item["n"]) != 2
                    or item["unit"] not in {"%", "人"} or min(item["n"]) <= 0
                    or any(not 0 <= v <= n for v, n in zip(item["values"], limit))):
                raise ValueError(f"Invalid respiratory safety measure {row['id']}")
    for row in ids.get("respiratory_subgroups", {}).values():
        low, high = row["low_inclusive"], row["high_exclusive"]
        parent = comparisons[row["comparison_id"]]
        if (row["indication_id"] != parent["indication_id"] or row["marker"] not in {"eos", "feno"}
                or (low is not None and high is not None and low >= high)
                or row["rate_ratio"] <= 0 or (row.get("ci") and not 0 < row["ci"][0] <= row["rate_ratio"] <= row["ci"][1])):
            raise ValueError(f"Invalid biomarker cut-off or estimate {row['id']}")
    for row in ids.get("ibd_safety", {}).values():
        for arm in (row["active"], row["control"]):
            if arm["a"] is not None and (not arm["n"] or not 0 <= arm["a"] <= arm["n"]):
                raise ValueError(f"Invalid IBD safety denominator {row['id']}")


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
        evidence_extension = layout.get("ibd_pairing_overrides", {}).get(row["id"])
        record = {**row, "ibd": {**row.get("ibd", {}), **evidence_extension}} if evidence_extension else row
        comparisons[row["id"]] = {
            **record, "trial": trial.get("short_name", trial["title"]), "registry_ids": trial["registry_ids"],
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
    drugs = {k: r for k, r in ids["molecules"].items() if r.get("topic") == "immunology"}
    deals = [r for r in ids["licensing_deals"].values() if r.get("topic") == "immunology"]
    catalysts = []
    registry_events = {}
    for row in ids["catalysts"].values():
        if row.get("topic") == "immunology":
            catalysts.append(row)
        elif row["molecule_id"] in drugs and set(ids["trials"][row["trial_id"]]["indication_ids"]) & {"uc", "crohns"}:
            key = row["trial_id"], row["period"]
            event = registry_events.get(key)
            if event:
                event["asset_ids"].append(row["molecule_id"])
            else:
                registry_events[key] = {**row, "asset_ids": [row["molecule_id"]]}
    catalysts = sorted([*catalysts, *registry_events.values()], key=lambda r: r["period"])
    respiratory = [{**r,
        "active_n": ids["trial_arms"][r["active_arm_id"]]["n"], "control_n": ids["trial_arms"][r["control_arm_id"]]["n"],
        "drug": drugs[r["molecule_id"]]["name"], "mechanism": drugs[r["molecule_id"]]["mechanism"],
        "company": ids["companies"][drugs[r["molecule_id"]]["company_id"]]["name"],
        } for r in ids["respiratory_comparisons"].values()]
    output = {key: list(ids[key].values()) for key in (
        "pathway_nodes", "pathway_edges", "pathway_context", "drug_target_actions", "target_disease_evidence",
        "immunology_endpoints", "responder_curves", "treatment_withdrawal", "ibd_safety", "respiratory_subgroups")}
    output.update({k: list(ids[k].values()) for k in (
        "antibody_comparisons", "antibody_curves", "antibody_pd_landmarks", "immune_reset_cohorts",
        "immune_reset_patient_tracks", "china_immunology_programs")})
    output["china_immunology_programs"] = [
        {**row, "partners": [ids["companies"][k]["name"] for k in row["partner_ids"]]}
        for row in output["china_immunology_programs"]]
    for row in output["antibody_comparisons"]:
        for obs in (*row["metrics"], *row["safety"]):
            required_sources.add(obs["source_id"])
            required_sources.update(obs.get("supporting_source_ids", ()))
    for association in layout.get("antibody_igg_associations", ()):
        comparison = ids["antibody_comparisons"][association["comparison_id"]]
        if (association["trial_id"] != comparison["trial_id"] or association["molecule_id"] != comparison["molecule_id"]
                or " / ".join(association["regimens"]) != comparison["dose"]
                or not any(p["label"] == association["population"] and p["n"][0] == association["n"]
                           and p["window"] == association["window"] for p in comparison["metrics"])):
            raise ValueError(f"Mismatched IgG-clinical analysis {association['trial_id']}")
    extra = [*comparisons.values(), *sales, *respiratory, *approvals, *trials, *(x for group in output.values() for x in group)]
    required_sources.update(x["source_id"] for x in extra if x.get("source_id"))
    if followup := layout.get("reset_followup_figure"):
        required_sources.add(followup)
    required_sources.update(r["source_id"] for r in layout["signals"])
    if fx_source := layout.get("commercial", {}).get("fx_source_id"):
        required_sources.add(fx_source)
    required_sources.update(row["source_id"] for row in layout.get("commercial", {}).get("biosimilar", {}).values())
    required_sources.update(row["source_id"] for row in (
        *layout.get("ibd_single_arm", ()), *layout.get("ibd_development", ()),
        *layout.get("commercial", {}).get("launch_events", ()), *deals, *catalysts))
    required_sources.update(source for row in sales for source in row.get("source_ids", ()))
    required_sources.update(record["source_id"] for row in sales for record in row.get("previous_versions", ()))
    required_sources.update(obs["source_id"] for row in respiratory
                            for obs in (*row["exacerbations"], *row["fev1"], *row["safety"], *row["quality"])
                            if obs.get("source_id"))
    required_sources.update(r["source_id"] for tag in ("respiratory_development", "respiratory_regimens", "respiratory_biomarkers", "antibody_igg_associations")
                            for r in layout.get(tag, ()))
    return {**output, **layout, "as_of": now.isoformat(), "diseases": diseases, "comparisons": list(comparisons.values()),
            "molecules": {k: {**r, "company": ids["companies"][r["company_id"]]["name"]}
                          for k, r in drugs.items()},
            "targets": {a["target_id"]: ids["targets"][a["target_id"]] for a in actions},
            "sales": sales, "respiratory_comparisons": respiratory, "approvals": approvals, "trials": trials, "deals": deals, "immunology_catalysts": catalysts,
            "sources": {k: ids["sources"][k] for k in required_sources}}
