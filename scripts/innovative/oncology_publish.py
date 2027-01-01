"""Build the oncology research view from the validated shared innovation tables."""
from collections import defaultdict

from innovative.oncology import ONCOLOGY_TABLES, market_allocations
from innovative.registry import ACTIVE
from innovative.oncology_report import report_review
from innovative.survival_analytics import build_survival_checks

COMMERCIAL = {"pd1", "pdl1", "ctla4"}
TUMORS = {"nsclc": "NSCLC", "tnbc": "三阴性乳腺癌", "urothelial": "尿路上皮癌", "sclc": "小细胞肺癌"}


def oncology_view(ids, now, review_tasks=None):
    def select(name, condition):
        return [r for r in ids[name].values() if condition(r)]

    tables = {name: list(ids[name].values()) for name in ONCOLOGY_TABLES}
    molecules = select("molecules", lambda r: r.get("topic") == "oncology")
    molecule_ids = {r["id"] for r in molecules if r["mechanism"] != "chemotherapy"}
    products = select("products", lambda r: r.get("topic") == "oncology")
    prod_ids = {r["id"] for r in products}
    commercial_ids = {r["id"] for r in products if ids["molecules"][r["molecule_id"]]["mechanism"] in COMMERCIAL}
    linked_trials = {r["trial_id"] for r in tables["trial_comparisons"]}
    trials = select("trials", lambda r: r["id"] in linked_trials or
                    (bool(molecule_ids & set(r["molecule_ids"])) and bool(set(TUMORS) & set(r["indication_ids"]))))
    trial_ids = {r["id"] for r in trials}
    tables.update({
        "molecules": molecules, "products": products, "trials": trials,
        "trial_arms": select("trial_arms", lambda r: r.get("topic") == "oncology"),
        "trial_results": select("trial_results", lambda r: r.get("topic") == "oncology"),
        "product_sales": select("product_sales", lambda r: r["product_id"] in prod_ids),
        "reimbursement": select("reimbursement", lambda r: r["product_id"] in prod_ids and r["indication_id"] in TUMORS),
        "regulatory_events": select("regulatory_events", lambda r: (r.get("product_id") in prod_ids or
                                   bool(molecule_ids & set(r.get("molecule_ids", [])))) and
                                   (not r.get("indication_id") or r["indication_id"] in TUMORS)),
        "patent_exclusivity": select("patent_exclusivity", lambda r: r["product_id"] in prod_ids),
        "catalysts": select("catalysts", lambda r: r["trial_id"] in trial_ids and r["molecule_id"] in molecule_ids),
    })
    for values in tables.values():
        values.sort(key=lambda r:r["id"])
    used = {r[field] for rows in tables.values() for r in rows
            for field in ("source_id", "status_source_id", "baseline_source_id", "landmark_source_id") if r.get(field)}
    used.update(r["notice_source_id"] for r in tables["reimbursement"])
    used.update(s for r in tables["regulatory_events"] for s in r.get("support_ids", []))
    used.update(s for r in tables["trial_comparisons"] for s in r.get("context_source_ids", ()))
    tables["sources"] = [ids["sources"][i] for i in sorted(used)]
    tables["companies"] = [ids["companies"][i] for i in sorted(
        {m["company_id"] for m in molecules if m.get("company_id")} |
        {r["company_id"] for r in tables["product_sales"]})]
    audits, lab = build_survival_checks(tables["survival_analyses"], tables["survival_curves"], tables["risk_tables"])
    return {
        "as_of": now.isoformat(), **tables,
        "tumors": TUMORS, "curve_audit": audits, "survival_lab": lab,
        "report_review": report_review(tables, ids["trials"], ids["sources"], review_tasks or {}, now),
        "sales_snapshot": commercial_snapshot(r for r in tables["product_sales"] if r["product_id"] in commercial_ids),
        "market_model": market_allocations(tables["market_segments"], tables["treatment_displacement"]),
        "active_trial_count": sum((r.get("disposition") or r["status"]) in ACTIVE for r in trials),
    }


def commercial_snapshot(rows):
    """Same-currency worldwide quarterly products, with a separately defined YoY set."""
    batches = defaultdict(dict)
    for r in rows:
        if (r["region"] == "world" and r["window"] == "quarter" and r["basis"] == "reported"
                and r.get("income_type", "product") == "product"):
            bucket = batches[r["currency"], r["period"]]
            if r["product_id"] in bucket:
                raise ValueError(f"Overlapping worldwide product sales: {r['id']}")
            bucket[r["product_id"]] = r
    snapshot = {}
    for currency in sorted({c for c, _ in batches}):
        period = max(p for c, p in batches if c == currency)
        now = batches[currency, period]
        old = batches.get((currency, f"{int(period[:4])-1}{period[4:]}"), {})
        same = sorted(now.keys() & old.keys())
        base = sum(old[k]["million"] for k in same)
        snapshot[currency] = {
            "period": period, "currency": currency, "million": sum(r["million"] for r in now.values()),
            "product_ids": sorted(now), "comparable_products": same,
            "yoy": (sum(now[k]["million"] for k in same)/base-1)*100 if base>0 and sum(now[k]["million"] for k in same)>=0 else None,
            "source_ids": sorted({r["source_id"] for r in now.values()}),
        }
    return snapshot
