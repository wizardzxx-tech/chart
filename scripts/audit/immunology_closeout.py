"""Independently reconcile the published immunology view and export its coverage."""
from argparse import ArgumentParser
from collections import Counter
from csv import DictWriter
from decimal import Decimal
import json
from pathlib import Path
from urllib.parse import urlsplit


def csv_write(path, rows):
    rows = list(rows)
    columns = list(dict.fromkeys(key for row in rows for key in row))
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = DictWriter(stream, columns)
        writer.writeheader()
        writer.writerows(rows)


def audit(path, destination):
    db = json.loads(path.read_text())
    sources = db["sources"]
    errors = []
    inventory = []
    observed = set()
    references = Counter()

    def check(condition, detail):
        if not condition:
            errors.append(detail)

    def original(src):
        references[src] += 1
        check(src in sources, f"Missing source: {src}")
        return sources.get(src, {}).get("url", "")

    for key, rows in (
        ("AD/PsO/IBD", db["comparisons"]), ("Asthma/COPD", db["respiratory_comparisons"]),
        ("Antibody", db["antibody_comparisons"]),
    ):
        for row in rows:
            source = original(row["source_id"])
            trial, disease = row["trial_id"], row["indication_id"]
            if key == "AD/PsO/IBD":
                diff = Decimal(str(row["value"])) - Decimal(str(row["control_value"]))
                check(abs(diff - Decimal(str(row["difference_pp"]))) < Decimal(".000001"), f"{row['id']} pair difference")
                observations = [{"key": row["endpoint_id"], "window": row["window"], "source_id": row["source_id"]}]
            elif key == "Asthma/COPD":
                observations = [{**event, "key": event["kind"]} for event in row["exacerbations"]]
            else:
                observations = row["metrics"]
            if not observations:
                inventory.append(dict(section=key, disease=disease, trial=trial, comparison=row["id"],
                                      evidence=row.get("status"), source=source))
            for obs in observations:
                grain = row["id"], obs["key"], obs.get("window"), obs.get("label")
                check(grain not in observed, f"Duplicate observation: {grain}")
                observed.add(grain)
                values = obs.get("values", obs.get("arm_values"))
                n = obs.get("n")
                ci = obs.get("ci")
                if ci and obs.get("estimate") is not None:
                    check(ci[0] <= obs["estimate"] <= ci[1], f"Confidence interval: {grain}")
                if obs.get("number_kind") == "events":
                    check(all(0 <= k <= q for k, q in zip(values, n)) and bool(obs["definition"]), f"Kidney event counts: {grain}")
                inventory.append(dict(section=key, disease=disease, trial=trial, comparison=row["id"], evidence=row.get("status"),
                    endpoint=obs["key"], visit=obs.get("window"), values=values, analysis_n=n, statistic=obs.get("statistic"),
                    effect=obs.get("estimate"), ci=ci, source=original(obs.get("source_id") or row["source_id"])))
            for safety in row.get("safety", ()):
                if safety.get("source_id"):
                    original(safety["source_id"])

    for edge in db["pathway_edges"]:
        original(edge["source_id"])
    for cohort in db["immune_reset_cohorts"]:
        original(cohort["source_id"])
        for reading in cohort.get("readouts", ()):
            defined = reading["free_n"]
            if defined is not None:
                check(reading["clinical_n"] >= defined <= reading["off_n"] and bool(reading["definition"]), cohort["id"])
    for track in db["immune_reset_patient_tracks"]:
        original(track["source_id"])
        sample = {p["day"]: p["cells_per_ul"] for p in track["measurements"]}
        check(max(sample) == track["last_measured_day"], track["id"])
        for event in track["events"]:
            if event["event_type"] == "first_zero":
                check(event["day"] == min(d for d, v in sample.items() if d > 0 and v == 0), track["id"])
    sales = {}
    for sale in db["sales"]:
        key = tuple(sale[field] for field in ("product_id", "company_id", "region", "period", "currency", "value_basis"))
        check(key not in sales and sale["million"] >= 0, f"Sales grain: {key}")
        sales[key] = sale
        original(sale["source_id"])
    for deal in db["deals"]:
        check(deal.get("cash_received_million") is None or deal["cash_received_million"] >= 0, deal["id"])
        original(deal["source_id"])
    for sid, entry in sources.items():
        url = urlsplit(entry["url"])
        check(url.scheme == "https" and bool(url.hostname), f"Source address: {sid}")
    destination.mkdir(parents=True, exist_ok=True)
    csv_write(destination / "clinical-coverage.csv", inventory)
    csv_write(destination / "original-sources.csv",
              (dict(id=id, url=s["url"], title=s["title"], kind=s.get("kind"), locator=s.get("locator"),
                    sha256=s.get("sha256"), cited_in_checked_rows=references[id]) for id, s in sorted(sources.items())))
    csv_write(destination / "commercial-coverage.csv", (dict(**r, source=sources[r["source_id"]]["url"]) for r in sales.values()))
    counts = {k: len(db[k]) for k in ("pathway_nodes", "pathway_edges", "antibody_comparisons", "antibody_curves",
              "antibody_pd_landmarks", "immune_reset_cohorts", "immune_reset_patient_tracks", "china_immunology_programs", "sales", "sources")}
    report = dict(as_of=db["as_of"], metrics_in_checked_views=dict(Counter(r["section"] for r in inventory)),
                  data_counts=counts, errors=errors)
    (destination / "audit.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    if errors:
        raise SystemExit("\n".join(errors))
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("research", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    audit(args.research, args.destination)
