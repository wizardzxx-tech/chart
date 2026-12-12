"""Read the NBS release tables for above-designated-size pharmaceutical manufacturing."""
from datetime import date, timedelta
from hashlib import sha256
import re
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup
from research.checks import unit
from updaters.http import SourceUnavailable

INDEX = "https://www.stats.gov.cn/sj/zxfb/"
MIRROR = "https://gxt.ln.gov.cn/gxt/zhzx/xyxx/"
BASIS = "NBS industrial enterprises above designated size / pharmaceutical manufacturing"
RELEASE = re.compile(r"^(20\d{2})年(?:(?:(1)[—–-])?(\d{1,2})月份)?(?:全国)?规模以上工业(企业利润|增加值)")
ARTICLE = re.compile(r"^/sj/zxfb/20\d{4}/t(20\d{2})(\d{2})(\d{2})_\d+\.html$")
REPOST = re.compile(r"^/gxt/zhzx/xyxx/(20\d{2})(\d{2})(\d{2})\d+/index\.shtml$")
NUMERIC = re.compile(r"[+-]?\d+(?:\.\d+)?$")


def discover(body, lower, end, base=INDEX):
    publications = {}
    index_dates = []
    for a in BeautifulSoup(body, "html.parser").find_all("a", href=True):
        url = urljoin(base, a["href"])
        parts = urlsplit(url)
        pattern = {"www.stats.gov.cn": ARTICLE, "gxt.ln.gov.cn": REPOST}.get(parts.hostname)
        published = pattern.fullmatch(parts.path) if pattern else None
        if not published:
            continue
        issued = date(*map(int, published.groups())).isoformat()
        index_dates.append(issued)
        title = "".join((a.get("title") or a.get_text()).split())
        # Some June bulletins use 上半年 instead of 6月份.
        title = re.sub(r"^(20\d{2})年上半年(?=规模以上工业增加值)", r"\1年6月份", title)
        match = RELEASE.match(title)
        if not match or not lower <= issued <= end:
            continue
        year, combined, month, raw_kind = match.groups()
        kind = "finance" if raw_kind == "企业利润" else "activity"
        if (month is None and kind != "finance") or (month and kind == "finance" and combined != "1"):
            continue
        month = int(month or 12)
        if not 2 <= month <= 12:
            continue
        period = date(int(year), month, 1).isoformat()
        if period <= end:
            publications[url] = (kind, period, issued, bool(combined))
    return publications, index_dates


def value(text):
    text = text.replace(",", "").replace("−", "-")
    if text in ("", "-", "—", "…", "...", "由亏转盈", "由盈转亏"):
        return None
    if not NUMERIC.fullmatch(text):
        raise ValueError(f"无法识别统计值 {text}")
    return float(text)


def extract(raw, source, kind, period, published, combined):
    soup = BeautifulSoup(raw, "html.parser")
    choices = set()
    for row in soup.find_all("tr"):
        cells = ["".join(cell.get_text().split()) for cell in row.find_all(("td", "th"), recursive=False)]
        if not cells or cells[0] != "医药制造业":
            continue
        headers = " ".join(r.get_text(" ", strip=True) for r in row.find_parent("table").find_all("tr")[:3])
        comparison = "同比" in headers or (period[5:7] == "12" and "比上年增长" in headers)
        if (kind == "finance" and len(cells) == 7 and comparison
                and all(k in headers for k in ("营业收入", "营业成本", "利润总额", "亿元"))):
            revenue, revenue_yoy, _, _, profit, profit_yoy = map(value, cells[1:])
            if revenue is None or revenue <= 0 or profit is None:
                raise ValueError("收入或利润总额缺失")
            choices.add((revenue, revenue_yoy, profit, profit_yoy, 100 * profit / revenue, None, None))
        elif kind == "activity" and len(cells) in (3, 5) and "同比" in headers:
            if len(cells) == 3 and int(period[5:7]) != 2:
                raise ValueError("非1–2月发布缺少单月或累计栏")
            if len(cells) == 5 and int(period[5:7]) != 2:
                last, ytd = value(cells[2]), value(cells[4])
            else:
                last, ytd = None, value(cells[-1])
            if ytd is None:
                raise ValueError("累计工业增加值同比缺失")
            choices.add((None, None, None, None, None, last, ytd))
    if len(choices) != 1:
        raise ValueError("医药制造业原表缺失或同稿数值冲突")
    fields = ("revenue", "revenue_yoy", "profit", "profit_yoy", "profit_margin", "value_added_yoy", "value_added_ytd_yoy")
    return {"id": f"{kind}/{period}", "period": period, "published": published, "source": source,
            "kind": kind, "basis": BASIS, "version": sha256(raw).hexdigest(),
            "cumulative_window": f"1–{int(period[5:7])}月",
            **dict(zip(fields, choices.pop(), strict=True))}


def collect(spec, http, start, end):
    cutoff = start if spec.get("backfill") else max(start, (date.fromisoformat(end) - timedelta(days=125)).isoformat())
    links, checks, records = {}, [], []
    exhausted = False
    for page in range(40 if spec.get("backfill") else 10):
        url = INDEX if not page else f"{INDEX}index_{page}.html"
        try:
            items, dates = discover(http.get(url), cutoff, end)
            if not dates:
                raise ValueError("统计发布目录结构变更")
            links.update(items)
            if min(dates) < cutoff:
                exhausted = True
                break
        except (SourceUnavailable, ValueError) as error:
            checks.append(unit("directory", "NBS releases", end, "failed", detail=error))
            break
    if exhausted:
        checks.append(unit("directory", "NBS releases", end, "records" if links else "no_new", count=len(links)))
    elif not checks:
        checks.append(unit("directory", "NBS releases", end, "failed", detail="发布时间窗超出分页上限"))
    by_period = {}
    try:
        secondary, mirror_dates = discover(http.get(MIRROR), cutoff, end, MIRROR)
        if not mirror_dates:
            raise ValueError("工信厅转载目录结构变更")
        links.update(secondary)
    except (SourceUnavailable, ValueError) as error:
        checks.append(unit("liaoning-index", "NBS authority reposts", end, "failed", detail=error))
    for url, reference in sorted(links.items(), key=lambda item: item[1][2]):
        kind, period, published, combined = reference
        identifier = f"{kind}/{period}"
        if spec.get("review_unit") not in (None, identifier):
            continue
        options = by_period.setdefault(identifier, [])
        options.append((url, kind, period, published, combined))
        if url.startswith(INDEX):
            for prefix in ("https://www.stats.gov.cn/zwfwck/sjfb/", "https://www.stats.gov.cn/sj/zxfbhjd/"):
                options.append((prefix + url.removeprefix(INDEX), kind, period, published, combined))
    for identifier, options in by_period.items():
        errors = []
        for url, kind, period, published, combined in sorted(options, key=lambda item: "gxt.ln.gov.cn" in item[0]):
            try:
                records.append(extract(http.get(url), url, kind, period, published, combined))
                checks.append(unit(identifier, "NBS release table", period, "records", latest=period, count=1))
                break
            except (SourceUnavailable, ValueError, TypeError) as error:
                errors.append(str(error))
        else:
            checks.append(unit(identifier, "NBS release table", period, "failed", detail=errors[0]))
    return {"records": records, "checks": checks, "record_units": {r["id"]:r["id"] for r in records}}
