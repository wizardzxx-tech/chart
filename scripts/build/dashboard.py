"""Generate the overview from accepted research artifacts and existing financial inputs."""
from build.disclosures import research_companies
from collections import defaultdict
from datetime import date
from hashlib import sha256
import json
from pathlib import Path

from build.dashboard_sources import (
    blood, csv_rows, eyes, growth, issuing, manufacture, medical_services, number,
    pharmacy, point, pooled, read, series, usa_markets,
)

SECTORS = {
    "pharmacy": ("零售药房", ["002727.SZ", "301017.SZ", "600833.SH", "603233.SH", "603883.SH", "603939.SH", "605266.SH"]),
    "blood-products": ("血制品", ["000403.SZ", "002252.SZ", "002880.SZ", "300294.SZ", "600161.SH"]),
    "vaccines": ("疫苗", ["300122.SZ", "300142.SZ", "300601.SZ", "300841.SZ", "301207.SZ", "688185.SH", "688276.SH", "688319.SH", "688670.SH", "688739.SH"]),
    "ophthalmology": ("眼科医院", ["300015.SZ", "301103.SZ", "301239.SZ", "301267.SZ"]),
    "api": ("原料药", ["300702.SZ", "301301.SZ", "603235.SH", "603538.SH", "603707.SH"]),
    "medical-devices": ("影像相关上市公司（集团）", ["300633.SZ", "300760.SZ", "688271.SH"]),
    "biosimilars": ("生物类似药", []),
    "insulin": ("胰岛素", ["600867.SH", "603087.SH"]),
    "ivd": ("IVD 上市样本（集团）", ["300832.SZ", "603658.SH", "688575.SH", "300463.SZ", "688468.SH"]),
    "icl": ("ICL 上市样本（集团）", ["603882.SH", "300244.SZ", "301060.SZ"]),
    "innovative-drugs": ("创新药", []),
}
METRICS = {
    "revenue": ("营业收入同比", "%"), "gross_profit": ("毛利润同比", "%"),
    "net_profit": ("归母净利润同比", "%"), "gross_margin": ("毛利率变动", "百分点"),
    "operating_cash_flow": ("经营现金流同比", "%"), "ccc": ("TTM CCC 变动", "天"),
}
CASH_FIELDS = ("dso", "dio", "dpo", "ccc")
FINANCE = "pharmacy/public-data/financials.standard.json"
END_DAYS = ("03-31", "06-30", "09-30", "12-31")
HS_LABELS = {"902212": "CT", "901813": "MRI 及相关装置", "901812": "超声扫描装置",
             "382219": "其他诊断或实验用试剂", "382213": "血型鉴定试剂", "902750": "光学分析仪器",
             "902789": "其他理化分析仪器", "300241": "人用疫苗"}


def quarter(period):
    return f"{period[:4]}Q{END_DAYS.index(period[5:]) + 1}"


def ratio(a, b):
    return a / b if a is not None and b is not None and b > 0 else None


def atom(row, metric, mode):
    if not row:
        return None
    values = row if mode == "ytd" else row.get(mode, {})
    revenue, cost = values.get("revenue"), values.get("cost")
    if metric in ("gross_margin", "gross_profit"):
        if revenue is None or cost is None:
            return None
        return [revenue, cost]
    if metric == "ccc":
        fields = [values.get(k) for k in ("revenue", "cost", "dso", "dio", "dpo")]
        return None if None in fields or min(fields[:2]) <= 0 else fields
    return values.get(metric)


def aggregate(values, metric):
    if metric in ("gross_margin", "gross_profit"):
        revenue, cost = (sum(items) for items in zip(*values))
        return ratio(revenue - cost, revenue) * 100 if metric == "gross_margin" and revenue > 0 else (
            revenue - cost if metric == "gross_profit" else None)
    if metric == "ccc":
        return (sum(r * dso for r, _, dso, _, _ in values) / sum(v[0] for v in values) +
                sum(c * (dio - dpo) for _, c, _, dio, dpo in values) / sum(v[1] for v in values))
    return sum(values)


def yoy(current, previous):
    if current is None or previous is None:
        return None, "无可比期"
    if previous < 0 < current:
        return None, "转盈"
    if current < 0 < previous:
        return None, "转亏"
    if previous <= 0:
        return None, "基期非正"
    if current < 0:
        return None, "转负"
    return growth(current, previous), "有效"


def momentum(rows):
    by_key = {(r["period"], r["ticker"]): r for r in rows if r["currency"] == "CNY"}
    periods = sorted({p for p, _ in by_key if p >= "2024-01-01"})
    output = []
    for sector, (_, cohort) in SECTORS.items():
        for period in periods:
            previous = str(int(period[:4]) - 1) + period[4:]
            values = {}
            for metric in METRICS:
                mode = "ttm" if metric == "ccc" else "quarter"
                members = [
                    [ticker, atom(by_key.get((period, ticker)), metric, mode), atom(by_key.get((previous, ticker)), metric, mode)]
                    for ticker in cohort
                ]
                comparable = [m for m in members if m[1] is not None and m[2] is not None]
                cell = {"n": len(comparable), "denominator": len(cohort), "state": "样本不足", "value": None}
                if len(cohort) >= 2 and len(comparable) == len(cohort):
                    now = aggregate([m[1] for m in members], metric)
                    then = aggregate([m[2] for m in members], metric)
                    if now is not None and then is not None and metric in ("gross_margin", "ccc"):
                        value, state = now - then, "有效"
                    else:
                        value, state = yoy(now, then)
                        if metric == "operating_cash_flow":
                            state = {"转盈": "转正", "转亏": "转负"}.get(state, state)
                    cell.update(value=value, state=state, current=now, previous=then)
                values[metric] = cell
            output.append({"sector": sector, "period": period, "quarter": quarter(period), "values": values})
    return output


def native_finance(root):
    """Reuse original semiannual/annual income values and precomputed cycle methodology."""
    results = {}
    for topic in SECTORS:
        folder = root / topic
        if not (folder / "overseas-inputs.csv").exists():
            continue
        cycles = defaultdict(dict)
        for row in (read(root, topic + "/overseas.json", {}) or {}).get("rows", []):
            flavor = "native" if row["mode"] in ("单半年", "全年") else "ttm" if row["mode"].startswith("TTM") else None
            if flavor:
                cycles[row["code"], row["period"]][flavor] = dict(zip(CASH_FIELDS, row["values"], strict=True))
        for row in csv_rows(root, topic + "/overseas-inputs.csv"):
            code, p = row["代码"], row["期末"]
            ticker = code + (".HK" if code.isnumeric() else ".US")
            # These files only represent native half-year and FY disclosures.
            if p[5:] not in ("06-30", "12-31"):
                continue
            evidence = cycles.get((code, p), {})
            values = {"revenue": number(row["当年累计收入"]), "cost": number(row["当年累计营业成本"])}
            values.update(evidence.get("native", {}))
            result = {"period": p, "ticker": ticker, "name": row["公司"], "currency": row["原币"],
                      "source": row["来源"].split(" | ")[0], "native": values, "ttm": evidence.get("ttm", {}),
                      "classification": "半年" if p[5:] == "06-30" else "年度"}
            results[ticker, p] = result
    return list(results.values())


def trade_exports(root, conflict, status):
    groups = {}
    for topic, prefix in (("medical-devices", "devices"), ("api", "api"), ("vaccines", "vax")):
        folder = f"{topic}/public-data"
        master = read(root, f"{topic}/customs-trade.json")
        if "parts" in master:
            products = [p for name in master["parts"] for p in read(root, f"{topic}/{name}")]
        else:
            products = master["products"]
        names = {r["code"]: r["label"] for r in products}
        for suffix, origin, confidence in [
            ("trade-summary", "国贸通公开月报", 3),
            ("trade-monthly", "UN Comtrade 原申报码", 2),
            ("trade-hs6", "UN Comtrade 标准 HS6", 2),
            ("trade-reference-history", "HS归类通历史金额", 3),
        ]:
            dataset = f"{prefix}.{suffix}"
            payload = read(root, f"{folder}/{dataset}.json", {})
            for r in payload.get("records", []):
                if r["flow"] != "X":
                    continue
                unit = r.get("unit")
                quantity = number(r.get("qty"))
                flags = [r.get("quality") or "", str((r.get("world") or [None, None, ""])[2])]
                # Unlabeled or estimated quantities are not observations for our ASP calculation.
                if str(r["code"]) in {"901812","90181210","90181291"} or not unit or any("估算" in f or "待核" in f for f in flags):
                    quantity = None
                asp = number(r.get("asp")) if quantity is not None else None
                code = r["code"]
                key = f"{dataset}/{r['product']}/{code}/{unit or '-'}"
                label = r.get("product_label") or names.get(r["product"]) or HS_LABELS.get(code, code)
                group = groups.setdefault(key, {"id": key, "label": label,
                                                "topic": topic, "origin": origin, "code": code, "tier": confidence,
                                                "unit": unit, "updated": payload.get("updated_at"),
                                                "status": status.get(dataset, {}).get("status"), "rows": [], "excluded": []})
                if (dataset, r["id"]) in conflict:
                    group["excluded"].append(r["period"][:7])
                    continue
                group["rows"].append({"p": r["period"][:7], "amount": number(r.get("amount")), "qty": quantity,
                                      "asp": asp, "source": r["source"]})
        # Legacy third-party 2026 manual series is preserved separately. The
        # known conflicting color-ultrasound series is intentionally omitted.
        for old in master.get("recent", {}).get("monthly", []):
            if old["flow"] != "X" or old["code"] == "90181291":
                continue
            code, provider = old["code"], old["source"]
            ref = master["recent"].get("sources", {}).get(provider, {})
            if not ref.get("url"):
                continue
            key = f"manual/{topic}/{provider}/{code}"
            groups[key] = {"id": key, "label": names.get(code, code), "topic": topic, "origin": ref["label"],
                           "code": code, "tier": 1 if provider == "gacc" else 3, "unit": None,
                           "updated": master["recent"].get("reviewed"), "status": None, "excluded": [],
                           "rows": [{"p": f"{str(period)[:4]}-{str(period)[4:]}", "amount": number(amount),
                                     "qty": None, "asp": None, "source": ref["url"]}
                                    for period, amount, *_ in old["points"]]}
    return [g for g in groups.values() if g["rows"]]


def trade_operating(trade):
    result = []
    picks = {"90221200", "90181310", "90181210", "90181291", "38221900", "90275010",
             "29349970", "29362800", "30019010", "29372210", "30024100"}
    for g in trade:
        if g["code"] not in picks or "trade-summary" not in g["id"]:
            continue
        for field, label, unit in (("amount", "出口金额", "美元"), ("qty", "出口数量", g["unit"]),
                                   ("asp", "单位出口金额", f"美元／{g['unit']}")):
            values = [point(r["p"], r[field], r["source"], confidence=g["tier"], updated=g["updated"]) for r in g["rows"]]
            if any(r["v"] is not None for r in values):
                result.append(series(f"trade/{g['code']}/{field}", f"{g['label']} · {label}", unit, "单月",
                                     f"全国 HS {g['code']} · {g['origin']}", g["topic"], values, comparable=True))
    return result


def new_topic_indicators(root, destination=None):
    groups = defaultdict(list)
    records = read(destination / "v2" if destination else root, "update-center/operating-metrics.json", {}).get("records", [])
    for r in records:
        topic_path = "ivd-icl" if r["topic"] in ("ivd", "icl") else r["topic"]
        if (r.get("extraction") in ("rm62-disclosure","rm63-disclosure","rm63-calculated","rm64-disclosure","rm64-calculated","rm65-disclosure","rm65-calculated","rm66-disclosure","rm66-calculated") or r["topic"] not in SECTORS or r["topic"] in ("ivd", "icl")) and (root / topic_path / "index.html").exists():
            identity = (r["topic"], r["ticker"], r["metric"], r["label"], r["unit"], r["period_kind"], r["scope"])
            suffix = {"half": "H1", "annual": "FY"}.get(r["period_kind"])
            period = r["period"][:4] + suffix if suffix else r["period"]
            qualifier = "下限 " if r["metric"] in ("ivd_total_domestic_lower", "ivd_total_overseas_sales") else r.get("qualifier")
            reported = r["value"] if r["metric"].endswith("_yoy") and not qualifier else None
            groups[identity].append(point(period, r["value"], r["source"], updated=r.get("published"),
                                          qualifier=qualifier, yoy=reported, yoy_kind="公司公布同比" if reported is not None else None))
            if r.get('comparable_prior') is not None:
                groups[identity][-1].update(yoy=r['period_yoy'],yoy_kind=r['baseline_kind'])
            if 'available_on' in r:
                groups[identity][-1]['evidence']={k:r.get(k) for k in (
                    'id','origin','published','available_on','date_basis','filing_url','indexed_date','point_in_time',
                    'page','reviewed_at','revised_at','revision','prior_value','input_ids','formula','baseline_source',
                    'baseline_page','raw_cny','comparable_prior','baseline_kind','alternate_id','alternate_source','alternate_page','classification','comparison','pdf_sha256') if k in r}
    names = {r["ticker"]: r["name"] for r in research_companies(read(root.parent, "config/company_registry.json")["companies"])}
    return [series(f"operating/{topic}/{ticker}/{metric}/{period}/{sha256((label+scope).encode()).hexdigest()[:8]}", f"{names.get(ticker, ticker)} · {label}", unit,
                   {"half": "上半年", "annual": "年度", "point": "期末", "9m": "前三季度累计", "quarter": "季度"}.get(period, period),
                   scope, topic, points, comparable=not any(p.get("qualifier") for p in points), change_type="percent" if metric.endswith("_yoy") else None,
                   cadence=("期末" if any(pt["p"].endswith("-09-30") for pt in points) else "半年度") if period == "point" else None)
            for (topic, ticker, metric, label, unit, period, scope), points in groups.items()]


def innovative_indicators(site):
    from innovative.immunology import evidence, merged
    from innovative.publish import rows as table
    base = site / "v2/innovative-drugs/data"
    products = {r["id"]:r for r in table(base/"products.json")}
    selected = defaultdict(list)
    sources = {r["id"]:r["url"] for r in merged(table(base/"sources.json"), evidence(base).get("sources", ()))}
    for r in table(base/"product_sales.json"):
        if ((r["product_id"] in ("wegovy","mounjaro","zepbound") or r.get("topic") in {"oncology","immunology"}) and r["region"]=="world"
                and r["window"]=="quarter" and r["basis"]=="reported" and r.get("income_type","product")=="product"):
            selected[(r["product_id"],r["currency"])].append(point(r["period"],r["million"],r.get("source") or sources[r["source_id"]],confidence=1,
                yoy=r.get("reported_yoy"),yoy_kind="公司公布同比" if r.get("reported_yoy") is not None else None))
    return [series(({"oncology":"oncology-sales/","immunology":"immunology-sales/"}.get(products[pid].get("topic"),"drug-sales/"))+pid,products[pid]["name"]+" · 全球产品收入",currency+" 百万","季度",
                   "公司财报报告口径 · 已核实披露", "innovative-drugs", points,comparable=True)
            for (pid,currency),points in sorted(selected.items())]


def build(repo, destination):
    root = repo / "v2"
    statuses = read(root, "update-center/status.json", {}).get("datasets", [])
    status = {s["dataset_id"]: s for s in statuses}
    tasks = read(repo, "logs/review.json", {}).get("tasks", {})
    conflicts = {(t.get("dataset_id"), t.get("row_id")) for t in tasks.values()
                 if t.get("status") == "open" and t.get("revision")}
    from research.trade_integrity import inspect
    conflicts.update((x['dataset'],x['id']) for x in inspect(repo)['ledger'])
    trade = trade_exports(root, conflicts, status)
    retail = pharmacy(root)
    fin = read(root, FINANCE)
    companies = read(repo, "config/company_registry.json")["companies"]
    metrics = (retail + blood(root) + issuing(root, "blood-products") + issuing(root, "vaccines") +
               eyes(root) + usa_markets(root) + trade_operating(trade) + new_topic_indicators(root, destination) + innovative_indicators(destination))
    output = {
        "sectors": [{"id": k, "label": label, "cohort": cohort} for k, (label, cohort) in SECTORS.items()],
        "macro": pooled(root) + medical_services(root) + [r for r in retail if r["id"].startswith("retail/")] + manufacture(root),
        "operating": metrics,
        "trade": trade,
        "momentum": momentum(fin["records"]),
        "metrics": METRICS,
        "companies": [{k: c[k] for k in ("ticker", "name", "topics", "market")} for c in companies],
        "finance_updated": fin.get("updated_at"),
        "native": native_finance(root),
        "nbs_updated": status.get("nbs.pharma-manufacturing", {}).get("last_success"),
    }
    file = destination / "v2/dashboard/dashboard.json"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n")
