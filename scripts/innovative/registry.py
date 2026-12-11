"""Normalize public trial registration without treating planned dates as readouts."""
from hashlib import sha256
import json
import re

from innovative.model import key, source

CT_API = "https://clinicaltrials.gov/api/v2"
ACTIVE = {"RECRUITING", "ACTIVE_NOT_RECRUITING", "NOT_YET_RECRUITING", "ENROLLING_BY_INVITATION"}
ONCOLOGY_CONDITIONS = {"nsclc": "NSCLC", "tnbc": '"Triple Negative Breast Cancer"',
                      "urothelial": '"Urothelial Carcinoma"', "sclc": '"Small Cell Lung Cancer"'}
ALZHEIMER_CONDITIONS = {"alzheimers": "\"Alzheimer Disease\" OR \"Alzheimer's Disease\""}
IMMUNOLOGY_CONDITIONS = {
    "ad": '"Atopic Dermatitis"', "pso": '"Plaque Psoriasis" OR "Psoriasis"',
    "uc": '"Ulcerative Colitis"', "crohns": '"Crohn Disease"',
    "asthma": 'Asthma', "copd": '"Chronic Obstructive Pulmonary Disease" OR COPD',
    "gmg": '"Myasthenia Gravis"', "igan": '"IgA Nephropathy" OR "Glomerulonephritis IgA"',
    "sle": '"Systemic Lupus Erythematosus"', "ln": '"Lupus Nephritis"',
    "cidp": '"Chronic Inflammatory Demyelinating Polyneuropathy" OR CIDP',
    "itp": '"Immune Thrombocytopenia" OR "Idiopathic Thrombocytopenic Purpura"',
    "iim": '"Inflammatory Myopathy" OR "Dermatomyositis" OR "Polymyositis"',
    "ssc": '"Systemic Sclerosis" OR "Scleroderma"', "ra": '"Rheumatoid Arthritis"',
}
FIELDS = ("NCTId,BriefTitle,OverallStatus,Phase,LeadSponsorName,OrgStudyId,SecondaryId,Condition,"
          "InterventionName,InterventionOtherName,InterventionArmGroupLabel,ArmGroupLabel,ArmGroupType,"
          "StartDate,PrimaryCompletionDate,PrimaryCompletionDateType,"
          "StudyFirstPostDate,LastUpdatePostDate,LocationCountry,StudyType")

# Preserve legacy associations elsewhere until their experimental and control arms are reviewed.
ROLE_AWARE_TRIALS = {"NCT07975344"}


def terms(molecule):
    return " OR ".join([molecule["name"], *[a for a in molecule["aliases"] if a.isascii()]])


def params(term):
    return {"query.intr": term, "pageSize": 80, "countTotal": "true", "fields": FIELDS,
            "query.term": "AREA[StudyType]INTERVENTIONAL"}


def watch_conditions(molecule):
    return set(molecule.get("watch_indications", [])) | ({"nsclc"} if molecule.get("watch_nsclc") else set())


def alzheimer_watch(molecule):
    return {"alzheimers"} if molecule.get("watch_alzheimers") or molecule["id"] == "semaglutide" else set()


def pages(http, query):
    p = dict(query)
    seen = set()
    count = None
    while True:
        payload = json.loads(http.get(f"{CT_API}/studies", params=p))
        if payload.get("totalCount") is not None:
            if count is not None and payload["totalCount"] != count:
                raise ValueError("ClinicalTrials.gov total changed during pagination")
            count = payload["totalCount"]
        for row in payload["studies"]:
            nct = row["protocolSection"]["identificationModule"]["nctId"]
            if nct in seen:
                raise ValueError(f"Duplicate ClinicalTrials.gov page: {nct}")
            seen.add(nct)
        yield payload
        if not (token := payload.get("nextPageToken")):
            break
        if token == p.get("pageToken") or len(seen) > 3000:
            raise ValueError("ClinicalTrials.gov pagination bound exceeded")
        p["pageToken"] = token
    if count is not None and len(seen) != count:
        raise ValueError("ClinicalTrials.gov pagination incomplete")


def indication(conditions):
    text = " ".join(conditions).lower()
    names = []
    for identifier, pattern in (
        ("alzheimers", r"\balzheimer"),
        ("ad", r"atopic dermatitis|atopic eczema"),
        ("pso", r"\bpsoriasis\b"),
        ("uc", r"ulcerative colitis"),
        ("crohns", r"crohn(?:[’']?s)? disease"),
        ("asthma", r"\basthma\b"),
        ("copd", r"chronic obstructive pulmonary disease|\bcopd\b"),
        ("gmg", r"myasthenia gravis"),
        ("igan", r"(?:iga|immunoglobulin a) nephropathy|glomerulonephritis,? iga|\bigan\b"),
        ("sle", r"systemic lupus|\bsle\b"),
        ("ln", r"lupus nephritis"),
        ("cidp", r"chronic inflammatory demyelinating poly(?:radiculo)?neuropathy|\bcidp\b"),
        ("itp", r"(?:immune|primary|idiopathic) thrombocytopeni[ac]|\bitp\b"),
        ("iim", r"inflammatory myopath|dermatomyositis|polymyositis"),
        ("ssc", r"systemic sclerosis|systemic scleroderma|diffuse cutaneous scleroderma"),
        ("ra", r"rheumatoid arthritis"),
        ("obesity", r"obes|overweight|weight management"),
        ("t2d", r"type\s*(?:2|ii)\s+diabetes|diabetes mellitus[, (]+type 2|t2d"),
        ("cvd", r"cardiovascular|heart failure|coronary|atheroscler"),
        ("ckd", r"kidney disease|ckd|renal impairment"),
        ("mash", r"steatohepatitis|steatotic liver|nafld|nash|mash"),
        ("osa", r"obstructive sleep apn|\bosa\b"),
        ("nsclc", r"non[ -]small[ -]cell lung|\bnsclc\b"),
        ("tnbc", r"triple[ -]negative breast|\btnbc\b"),
        ("urothelial", r"urothelial|transitional cell carcinoma|bladder cancer"),
        ("sclc", r"(?<!non )(?<!non-)(?<!non)\bsmall[ -]cell lung|\b(?:es-|ls-)?sclc\b"),
    ):
        if re.search(pattern, text):
            names.append(identifier)
    return names or ["other"]


def normalize(item, aliases):
    p = item["protocolSection"]
    identification = p["identificationModule"]
    if p.get("designModule", {}).get("studyType") != "INTERVENTIONAL":
        return None, None
    nct = identification["nctId"]
    mapped, comparators = set(), set()
    arms = p.get("armsInterventionsModule", {})
    arm_types = {arm["label"]: arm["type"] for arm in arms.get("armGroups", []) if arm.get("type")}
    role_aware = nct in ROLE_AWARE_TRIALS
    if role_aware and not arm_types:
        raise ValueError(f"Missing intervention arm roles for {nct}")
    for intervention in arms.get("interventions", []):
        destination = mapped
        if role_aware:
            roles = {arm_types.get(label) for label in intervention.get("armGroupLabels", [])}
            if "EXPERIMENTAL" not in roles:
                if "ACTIVE_COMPARATOR" not in roles:
                    continue
                destination = comparators
        names = [intervention["name"], *intervention.get("otherNames", [])]
        for name in names:
            normalized = key(name)
            if normalized in aliases:
                destination.add(aliases[normalized])
                continue
            # Strip the dose only from an exact name followed by its numeric strength.
            prefix = re.split(r"\s+\d+(?:\.\d+)?\s*(?:mg|mcg|µg|mg/ml)\b", name, maxsplit=1, flags=re.I)
            if len(prefix) > 1 and not prefix[1].strip() and key(prefix[0]) in aliases:
                destination.add(aliases[key(prefix[0])])
    if not mapped:
        return None, None
    if {"cagrilintide", "semaglutide"} <= mapped and any("cagrisema" in key(x["name"]) for x in arms["interventions"]):
        mapped.add("cagrisema")
    control = {"active_comparator_molecule_ids": sorted(comparators - mapped)} if role_aware else {}
    status = p["statusModule"]
    secondary = [a["id"] for a in identification.get("secondaryIdInfos", []) if a.get("id")]
    protocol = identification.get("orgStudyIdInfo", {}).get("id")
    registry_ids = sorted({nct, *[n.upper() for n in [protocol or "", *secondary] if re.fullmatch(r"CTR\d{8,}",n,re.I)]})
    updated = status.get("lastUpdatePostDateStruct", {}).get("date")
    raw = json.dumps(item,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()
    src = source(f"https://clinicaltrials.gov/study/{nct}", f"ClinicalTrials.gov {nct}",
                 raw=raw, published=updated, kind="registry", locator="protocolSection (selected fields)")
    return {"id":nct, "registry_ids":registry_ids, "protocol":protocol,"secondary_ids":secondary,
            "title":identification["briefTitle"], "molecule_ids":sorted(mapped), **control,
            "sponsor":p.get("sponsorCollaboratorsModule", {}).get("leadSponsor",{}).get("name"),
            "indication_ids":indication(p.get("conditionsModule",{}).get("conditions", [])),
            "conditions":p.get("conditionsModule",{}).get("conditions",[]), "phases":p["designModule"].get("phases",[]),
            "countries":sorted({a["country"] for a in p.get("contactsLocationsModule",{}).get("locations",[]) if a.get("country")}),
            "status":status.get("overallStatus"), "first_posted":status.get("studyFirstPostDateStruct",{}).get("date"),
            "start":status.get("startDateStruct",{}).get("date"),
            "primary_completion":status.get("primaryCompletionDateStruct",{}).get("date"),
            "completion_basis":status.get("primaryCompletionDateStruct",{}).get("type"),
            "updated":updated, "source_id":src["id"], "version":sha256(raw).hexdigest()},src


def merge(rows):
    """Collapse only explicit cross-registration or the same sponsor protocol and disease scope."""
    grouped = {}
    seen = {}
    for row in sorted(rows,key=lambda r:r["id"]):
        identity = ((key(row["sponsor"]), key(row["protocol"]), tuple(row["indication_ids"]))
                    if row.get("sponsor") and row.get("protocol") else None)
        matches={seen[token] for token in [*row["registry_ids"], identity] if token in seen}
        if len(matches) > 1:
            raise ValueError(f"Ambiguous cross-registration for {row['id']}")
        canonical=matches.pop() if matches else row["id"]
        previous=grouped.get(canonical)
        if previous:
            grouped[canonical]={**previous,"registry_ids":sorted(set(previous["registry_ids"]+row["registry_ids"])),
                                "molecule_ids":sorted(set(previous["molecule_ids"]+row["molecule_ids"]))}
        else:
            grouped[canonical]=row
        for token in [*row["registry_ids"], identity]:
            if token is not None:
                seen[token]=canonical
    return list(grouped.values())
