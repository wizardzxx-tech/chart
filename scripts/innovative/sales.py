"""Normalize values from issuer product tables without mixing measures or regions."""
from collections import defaultdict
from datetime import date
from io import BytesIO
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from openpyxl import load_workbook

from innovative.model import key, source
from innovative.sales_checks import validate_sales

NOVO = "https://www.novonordisk.com/investors/financial-results.html"
LILLY = "https://investor.lilly.com/financial-information/quarterly-results"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXDNUS"
PRODUCTS = {"ozempic": "ozempic", "rybelsus": "rybelsus", "ozempicpillrybelsus": "rybelsus",
            "victoza": "victoza", "saxenda": "saxenda", "wegovy": "wegovy",
            "wegovyinjectable": "wegovy", "wegovypill": "wegovy-pill", "xultophy": "xultophy",
            "mounjaro": "mounjaro", "zepbound": "zepbound", "trulicity": "trulicity", "foundayo": "foundayo",
            "obesitycaresaxenda": "saxenda", "obesitycaresaxendaandwegovytm": "novo-obesity-combined",
            "obesitycaresaxendaandwegovy": "novo-obesity-combined"}
AREAS = {"total": "world", "theus": "us", "usoperations": "us", "internationaloperations": "intl",
         "regionchina": "china-region", "emea": "emea", "eucan": "eucan", "restofworld": "rest-of-world",
         "northamericaoperations": "north-america", "emergingmarkets": "emerging", "apac": "apac"}


def product(label):
    clean = key(str(label or "").replace("®", "").replace("™", ""))
    return PRODUCTS.get(clean)


def value(cell):
    if isinstance(cell, (int, float)) and not isinstance(cell, bool):
        return cell
    if isinstance(cell, str):
        cell = cell.strip().replace(",", "").replace("$", "").strip()
        if re.fullmatch(r"\(?-?\d+(\.\d+)?\)?", cell):
            return -float(cell[1:-1]) if cell.startswith("(") else float(cell)
    return None


def period_end(period):
    return f'{period[:4]}-{("03-31", "06-30", "09-30", "12-31")[int(period[-1])-1]}'


def sales_row(company, product_id, region, period, window, basis, amount, provenance, locator, **details):
    return {"id": "/".join((company, product_id, region, period, window, basis)), "company_id": company,
            "product_id": product_id, "region": region, "period": period, "window": window, "basis": basis,
            "currency": "DKK" if company == "novo" else "USD", "million": amount,
            "source_id": provenance["id"], "source": provenance["url"], "locator": locator, **details}


def novo_links(raw):
    doc = BeautifulSoup(raw, "html.parser")
    found = {}
    for a in doc.select("a[href]"):
        url = urljoin(NOVO, a["href"])
        match = re.search(r"q([1-4])(?:[-_%20 ]+)(20\d\d)", url, re.I)
        if url.endswith(".xlsx") and match:
            quarter, year = match.groups()
            found[f"{year}Q{quarter}"] = url
    return found


def dkk_millions(cell):
    """Only call for monetary columns under a DKK million header (not growth)."""
    amount = value(cell.value)
    if amount is None or amount == 0:
        return amount
    # Accounting formats may have different positive, negative and zero sections.
    # Remove quoted literals, alignment escapes and colors before counting scale
    # commas after the final digit placeholder. A grouping comma is not a scale.
    fmt = cell.number_format or 'General'
    parts = re.sub(r'"[^"]*"|[\\_*].|\[[A-Za-z]+\]', '', fmt).split(';')
    section = parts[1] if amount < 0 and len(parts) > 1 else parts[0]
    pattern = section.strip().strip('()-+ ').strip()
    if pattern.lower() == 'general':
        return amount
    match = re.fullmatch(r'[0#]+(?:,[0#]+)*(?:\.[0#]+)?(,{0,2})', pattern)
    if not match:
        raise ValueError(f"Unsupported DKK sales format at {cell.coordinate}: {fmt}")
    return amount / (1000 ** len(match[1]))


def novo_report(raw, period, url):
    workbook = load_workbook(BytesIO(raw), data_only=True, read_only=True)
    provenance = source(url, f"Novo Nordisk {period} Financial Workbook", period=period, raw=raw, kind="company_filing")
    records = {}
    area_totals = {}
    for sheet in workbook:
        if not re.match(r"^(sales (q[1-4]|- q\b|- ytd\b|ifrs reconciliation)|adjusted sales -)", sheet.title, re.I):
            continue
        cells = list(sheet.rows)
        grid = [[cell.value for cell in row] for row in cells]
        if "reconciliation" in sheet.title.lower():
            window = "ytd" if sheet.title.endswith("YTD") else "quarter"
            for n, row in enumerate(grid, 1):
                brand = next((p for label in row[:2] if (p:=product(label))), None)
                if not brand:
                    continue
                for basis, amount_idx, yoy_idx in (("reported", 2, 6), ("adjusted", 4, 9)):
                    amount = dkk_millions(cells[n-1][amount_idx])
                    if amount is None:
                        continue
                    growth, cer = value(row[yoy_idx]), value(row[yoy_idx+1])
                    reversal = dkk_millions(cells[n-1][3])
                    result = sales_row("novo", brand, "world", period, window, basis, amount,
                                       provenance, f"{sheet.title}!行{n}",
                                       reported_yoy=growth*100 if growth is not None else None,
                                       cer_yoy=cer*100 if cer is not None else None,
                                       provision_reversal_million=reversal)
                    records[result["id"]] = result
            continue
        by_region = {}
        context = None
        adjusted = sheet.title.lower().startswith("adjusted")
        for n, row in enumerate(grid, 1):
            title = str(row[0] or "")
            if "sales split per area" in title.lower():
                match = re.match(r"(?:(Q[1-4]|H1|9M)\s+)?(20\d\d)", title)
                if not match:
                    context = None
                else:
                    label, year = match.groups()
                    context = (year+(label if label and label.startswith("Q") else
                                     {"H1":"Q2", "9M":"Q3", None:"Q4"}[label]),
                               "quarter" if label and label.startswith("Q") else "ytd")
                by_region = {}
            if key(title) == "dkkmillion":
                by_region = {i: AREAS[key(cell)] for i,cell in enumerate(row[3:10], 3) if key(cell) in AREAS}
            if context is None:
                continue
            if context[0] == period and any(product(label) for label in row[1:3]):
                if not {'world', 'intl'} <= set(by_region.values()) or not {'north-america', 'us'} & set(by_region.values()):
                    raise ValueError(f"Novo {period}: unrecognized area headings or units in {sheet.title}")
            if not by_region:
                continue
            target_period, window = context
            brand = next((p for label in row[1:3] if (p:=product(label))), None)
            if not brand:
                continue
            for i, region in by_region.items():
                amount = dkk_millions(cells[n-1][i])
                if amount is None:
                    continue
                basis = "adjusted" if adjusted else "reported"
                result = sales_row("novo", brand, region, target_period, window, basis, amount, provenance,
                                   f"{sheet.title}!行{n}/列{i+1}",
                                   geo_scope="North America and International" if "north-america" in by_region.values()
                                   else "US and International")
                if region == 'world':
                    area_totals[result['id']] = amount
                if result["id"] not in records:
                    records[result["id"]] = result
    workbook.close()
    if not any('/'+period+'/' in k for k in area_totals):
        raise ValueError(f"Novo {period}: no matching DKK million area table")
    for row_id, amount in area_totals.items():
        if abs(records[row_id]['million'] - amount) > 1:
            raise ValueError(f"Novo IFRS vs area total mismatch: {row_id}")
    # For windows where the company separately reports a zero adjustment, adjusted values equal reported.
    for record in list(records.values()):
        if record["basis"] != "adjusted":
            continue
        parent = records.get("/".join(("novo",record["product_id"],"world",record["period"],record["window"],"reported")))
        if parent and parent.get("provision_reversal_million")==0:
            reported = {**record,"basis":"reported","id":record["id"].removesuffix("adjusted")+"reported"}
            records.setdefault(reported["id"], reported)
    if not any(r["period"] == period and r["window"] == "quarter" and r["region"] == "world" for r in records.values()):
        raise ValueError(f"Novo {period}: no recognizable product table for reported quarter")
    validate_sales([r for r in records.values() if r['period'] == period])
    return provenance, list(records.values())


def lilly_release(raw, period, url, *, published=None):
    doc = BeautifulSoup(raw,"html.parser")
    provenance = source(url, f"Eli Lilly {period} results", raw=raw, period=period, published=published, kind="company_filing")
    results={}
    for table in doc.find_all("table"):
        rows = [[c.get_text(" ",strip=True) for c in row.find_all(["td","th"],recursive=False)] for row in table.select("tr")]
        clean = [" ".join(row) for row in rows[:8]]
        heading = " ".join(clean).lower().replace("–","-")
        if not any(h in heading for h in ("year-to-date","fourth quarter","full year","third-quarter","second-quarter","first-quarter","third quarter","second quarter","first quarter")):
            continue
        if "202" not in heading and "201" not in heading:
            continue
        for n, cells in enumerate(rows,1):
            cells = [s for s in cells if s and s!="$"]
            if not cells:
                continue
            brand = product(re.sub(r"\s*\(?\d+\)?$","",cells[0]))
            if brand not in ("trulicity","mounjaro","zepbound","foundayo"):
                continue
            fields = [c for c in cells[1:] if c!="%"]
            if len(fields) not in (3,6):
                continue
            for offset,window in ((0,"quarter"),(3,"ytd")):
                for col,yr in ((offset,0),(offset+1,1)):
                    if col>=len(fields) or (amount:=value(fields[col])) is None:
                        continue
                    entry=sales_row("lilly",brand,"world",str(int(period[:4])-yr)+period[4:],window,
                                    "reported",amount,provenance,f"Selected product revenue, row {n}")
                    results.setdefault(entry["id"],entry)
    if not results:
        raise ValueError(f"Lilly {period}: no recognized product revenue")
    return provenance,list(results.values())


def quarter_index(period):
    return 4*int(period[:4])+int(period[-1])-1


def quarter_period(index):
    year,q=divmod(index,4)
    return f"{year}Q{q+1}"


def fx_quarters(raw):
    import csv
    observations=defaultdict(list)
    for row in csv.reader(raw.decode("utf-8-sig").splitlines()[1:]):
        if len(row)!=2 or (n:=value(row[1])) is None or n<=0:
            continue
        stamp=date.fromisoformat(row[0])
        observations[f"{stamp.year}Q{(stamp.month-1)//3+1}"].append(n)
    return {period:sum(values)/len(values) for period,values in observations.items() if len(values)>=53}
