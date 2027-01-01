"""Shared public innovative-drug entities, provenance and identity checks."""
from hashlib import sha256
import json
from pathlib import Path
import re
import unicodedata
from innovative.immunology import IMMUNOLOGY_TABLES, evidence as immunology_evidence, merged, validate_immunology
from innovative.alzheimers import TABLES as ALZHEIMER_TABLES, evidence as alzheimer_evidence
from innovative.cn_access import integrate, validate_access
from innovative.oncology import ONCOLOGY_TABLES, validate_oncology

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "v2/innovative-drugs/data"
TABLES = {
    "molecules": {"company_id": "companies"},
    "targets": {},
    "molecule_targets": {"molecule_id": "molecules", "target_id": "targets"},
    "products": {"molecule_id": "molecules"},
    "companies": {"parent_id": "companies"},
    "commercial_rights": {"molecule_id": "molecules", "product_id": "products", "company_id": "companies", "indication_id": "indications"},
    "indications": {},
    "trials": {"indication_id": "indications"},
    "trial_arms": {"trial_id": "trials", "molecule_id": "molecules"},
    "trial_results": {"arm_id": "trial_arms", "comparator_arm_id": "trial_arms"},
    "regulatory_events": {"product_id": "products", "indication_id": "indications"},
    "commercial_events": {"product_id": "products", "indication_id": "indications"},
    "reimbursement": {"product_id": "products", "indication_id": "indications", "notice_source_id": "sources"},
    "product_sales": {"product_id": "products", "company_id": "companies"},
    "utilization_pricing": {"product_id": "products"},
    "licensing_deals": {"molecule_id": "molecules", "licensor_id": "companies", "licensee_id": "companies"},
    "patent_exclusivity": {"product_id": "products"},
    "catalysts": {"trial_id": "trials", "molecule_id": "molecules"},
    "sources": {},
    **ONCOLOGY_TABLES,
    **IMMUNOLOGY_TABLES,
    **ALZHEIMER_TABLES,
}


def key(value):
    normalized = unicodedata.normalize("NFKC", str(value)).casefold()
    return re.sub(r"[^\w]+", "", normalized)


def digest(raw):
    return sha256(raw).hexdigest()


def source(url, title, *, raw=None, published=None, period=None, kind="primary", locator=None):
    return {k: v for k, v in {"id": digest(url.encode())[:20], "url": url, "title": title,
                             "sha256": digest(raw) if raw else None, "published": published,
                             "period": period, "kind": kind, "locator": locator}.items() if v is not None}


def evidence(data):
    immunology = immunology_evidence(data)
    alzheimers = alzheimer_evidence(data)
    joined = {name: merged(immunology.get(name, ()), alzheimers.get(name, ())) for name in TABLES}
    sclc = json.loads((ROOT / "config/sclc-taishan.json").read_text())
    for table, records in sclc.items():
        joined[table] = merged(joined[table], records)
    return {**immunology, **joined, **({"alzheimer_research": alzheimers["research"]} if alzheimers else {})}


def read(name):
    path = DATA / f"{name}.json"
    payload = json.loads(path.read_text()) if path.is_file() else {"records": []}
    records = ([r for part in payload["parts"] for r in json.loads(path.with_name(part).read_text())["records"]]
               if "parts" in payload else payload["records"])
    return integrate(name, merged(records, evidence(DATA).get(name, ())))


def write(name, rows):
    (DATA / f"{name}.json").write_text(json.dumps(
        {"schema_version": 1, "records": sorted(rows, key=lambda row: row["id"])},
        ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")


def alias_index(molecules):
    aliases = {}
    for row in molecules:
        for alias in (row["name"], *row.get("aliases", [])):
            normalized = key(alias)
            if normalized in aliases and aliases[normalized] != row["id"]:
                raise ValueError(f"Ambiguous molecule alias {alias}")
            aliases[normalized] = row["id"]
    return aliases


def validate(db):
    by_id = {}
    for name, records in db.items():
        identifiers = {row["id"]: row for row in records}
        if len(identifiers) != len(records):
            raise ValueError(f"{name} has duplicate IDs")
        by_id[name] = identifiers
    alias_index(db["molecules"])
    registry_ids = set()
    for name, links in TABLES.items():
        for row in db.get(name, ()):
            for field, table in {**links, "source_id": "sources", "fx_source_id": "sources",
                                 "status_source_id": "sources", "baseline_source_id": "sources",
                                 "development_source_id": "sources"}.items():
                val = row.get(field)
                if val is not None and val not in by_id[table]:
                    raise ValueError(f"Broken {name}.{field} for {row['id']}")
            if name in {"trials", "trial_results", "product_sales", "regulatory_events", "licensing_deals",
                        "commercial_events", "reimbursement", "patent_exclusivity", "utilization_pricing", "catalysts", "commercial_rights"} and not row.get("source_id"):
                raise ValueError(f"Missing source for {row['id']}")
            if name == "trials":
                refs = set(row["registry_ids"])
                if refs & registry_ids:
                    raise ValueError(f"Duplicate registered trial {row['id']}")
                registry_ids |= refs
                candidates = set(row["molecule_ids"])
                active_controls = set(row.get("active_comparator_molecule_ids", ()))
                if (candidates | active_controls) - by_id["molecules"].keys():
                    raise ValueError(f"Unknown molecule for {row['id']}")
                if candidates & active_controls:
                    raise ValueError(f"Comparator-only molecule counted as investigational for {row['id']}")
            if name == "trial_results":
                arm = by_id["trial_arms"][row["arm_id"]]
                comparator = by_id["trial_arms"].get(row.get("comparator_arm_id"))
                if comparator and comparator["trial_id"] != arm["trial_id"]:
                    raise ValueError(f"Comparator is from a different trial for {row['id']}")
                if row["metric"] == "placebo_adjusted_weight" and (not comparator or comparator["role"] != "placebo"):
                    raise ValueError(f"Invalid placebo comparator for {row['id']}")
                if row.get("low") is not None and not row["low"] <= row["value"] <= row["high"]:
                    raise ValueError(f"Invalid confidence interval for {row['id']}")
                if row["origin"] == "digitized" and (not row.get("locator") or row.get("error_pp") is None):
                    raise ValueError(f"Digitized point is missing figure coordinates or error for {row['id']}")
    validate_access(by_id)
    validate_oncology(by_id)
    validate_immunology(by_id)
    return by_id
