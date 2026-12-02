"""Read product revenue columns in Merck's original quarterly filings."""
import json
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from innovative.model import source

MERCK = "https://www.merck.com/"
NEWS = MERCK + "wp-json/wp/v2/search"
BRANDS = {"Keytruda": "keytruda", "Keytruda Qlex": "keytruda-qlex"}


def merck_reports(http):
    """Find current official releases without maintaining hard-coded links."""
    matches = {}
    raw = http.get(NEWS, params={"search": "financial results", "per_page": 60})
    for item in json.loads(raw):
        if item.get("subtype") != "news_item":
            continue
        title = item["title"]
        match = re.search(r"(First|Second|Third|Fourth).{0,12}Quarter.*?(20\d{2})", title, re.I)
        if not match:
            match = re.search(r"Full.Year.{0,20}?(20\d{2})", title, re.I)
            if not match:
                continue
            q, y = 4, match[1]
        else:
            q = ["first", "second", "third", "fourth"].index(match[1].lower()) + 1
            y = match[2]
        if int(y) >= 2014 and item["url"].startswith(MERCK):
            matches[f"{y}Q{q}"] = urljoin(MERCK, item["url"])
    if not matches:
        raise ValueError("Merck release directory returned no identifiable financial reports")
    return matches


def spans(tr):
    position = 0
    cells = []
    for td in tr.find_all(("td","th"), recursive=False):
        length = int(td.get("colspan", 1))
        cells.append((position, position + length, " ".join(td.stripped_strings)))
        position += length
    return cells


def amount(raw):
    if re.fullmatch(r"[\d,]+", raw):
        return int(raw.replace(",", ""))
    return None


def sale(issuer, product, region, period, window, currency, value, provenance, locator, *, cer=None, reported=None):
    scope = "Company product sales"
    return {"id": "/".join((issuer, product, region, period, window, "reported", currency)),
            "company_id": issuer, "product_id": product, "region": region, "period": period,
            "window": window, "basis": "reported", "currency": currency, "million": value,
            "source_id": provenance["id"], "source": provenance["url"], "locator": locator,
            "geo_scope": scope, "topic": "oncology", "cer_yoy": cer, "reported_yoy": reported}


def parse_merck(raw, url):
    doc = BeautifulSoup(raw, "html.parser")
    stamp = doc.select_one("meta[property='article:published_time']")
    day = stamp.get("content","")[:10] if stamp else None
    p = source(url, "Merck quarterly and annual product sales", raw=raw,
               kind="company_filing", locator="Franchise / Key Product Sales", published=day or None)
    for tab in doc.find_all("table"):
        grid = [spans(tr) for tr in tab.find_all("tr")]
        if not grid or not any(re.search("FRANCHISE / KEY PRODUCT SALES", " ".join(c[2] for c in row),re.I)
                               for row in grid[:8]):
            continue
        groups = next((row for row in grid if any(re.fullmatch(r"20\d\d", s) for _,_,s in row)), [])
        cols = next((row for row in grid if {'1Q', '2Q'} <= {s for _,_,s in row}), [])
        data = []
        for values in grid:
            if not values or values[0][2] not in BRANDS:
                continue
            name = values[0][2]
            for a,b,year in groups:
                if not re.fullmatch(r"20\d\d",year):
                    continue
                for left,right,period in cols:
                    if not a <= left < b:
                        continue
                    if re.fullmatch("[1-4]Q",period):
                        q,w=period[0],"quarter"
                    elif period in ("Full Year","Year","Sep YTD","Jun YTD","Mar YTD"):
                        q = {"Sep YTD":"3","Jun YTD":"2","Mar YTD":"1"}.get(period,"4")
                        w = "ytd"
                    else:
                        continue
                    values_at = [amount(s) for start,_,s in values if left<=start<right and amount(s) is not None]
                    if not values_at:
                        continue
                    if len(values_at)!=1:
                        raise ValueError(f"Merck ambiguous numeric cell {year} {period} {name}")
                    data.append(sale("merck",BRANDS[name],"world",f"{year}Q{q}",w,"USD",
                                     values_at[0],p,f"Franchise / Key Product Sales · {name} · {year} {period}"))
        if data:
            check_merck(data)
            return p,data
    raise ValueError("Merck franchise table quarterly headings not recognized")


def check_merck(rows):
    by_id={(r["product_id"],r["period"],r["window"]):r["million"] for r in rows}
    if len(by_id)!=len(rows):
        raise ValueError("Merck table has duplicate amount columns")
    for r in rows:
        if r["window"]!="ytd":
            continue
        q=int(r["period"][-1])
        values=[by_id.get((r["product_id"],r["period"][:4]+f"Q{n}","quarter")) for n in range(1,q+1)]
        if all(v is not None for v in values) and abs(sum(values)-r["million"])>2:
            raise ValueError(f"Merck cumulative amount failed quarter reconciliation: {r['id']}")
