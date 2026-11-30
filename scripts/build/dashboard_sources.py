"""Bind published sector records to dashboard series without changing their grain."""
from collections import defaultdict
from datetime import date
import csv
import json
import math
from urllib.parse import urlsplit


def read(root, path, default=None):
    file = root / path
    return json.loads(file.read_text()) if file.exists() else default


def csv_rows(root, path):
    with (root / path).open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def number(raw):
    if raw is None or isinstance(raw, bool):
        return None
    try:
        n = float(str(raw).replace(",", ""))
    except ValueError:
        return None
    return n if math.isfinite(n) else None


def growth(value, previous):
    return 100 * (value / previous - 1) if value is not None and previous is not None and previous > 0 else None


def tier(url):
    host = urlsplit(url or "").hostname or ""
    if host.endswith(".gov.cn") or host.endswith(".gov") or host in {"bio.nidc.org.cn", "www.nidc.org.cn", "static.cninfo.com.cn", "www.hkexnews.hk"}:
        return 1
    if host.endswith(".un.org") or host.endswith(".gov.hk") or host in {"pdf.dfcfw.com", "epaper.cs.com.cn", "m.gdmede.com.cn", "chyyyygl.com"}:
        return 2
    return 3 if host else 4


def point(period, value, source, *, confidence=None, updated=None, yoy=None, yoy_kind=None, qualifier=None, note=None):
    return {"p": str(period), "v": number(value), "source": source,
            "tier": confidence if confidence is not None else tier(source), "updated": updated,
            "yoy": number(yoy), "yoy_kind": yoy_kind, "qualifier": qualifier, "note": note}


def previous_year(period):
    return str(int(period[:4]) - 1) + period[4:]


def series(identifier, title, unit, period_type, scope, topic, points, *, comparable=False, latest_status=None,
           change_type=None, signed_flow=False, cadence=None):
    change_type = change_type or {"%": "points", "天": "days"}.get(unit, "percent")
    clean = sorted((p for p in points if p["tier"] < 4 and p["v"] is not None), key=lambda p: p["p"])
    known = {p["p"]: p for p in clean}
    for p in clean:
        if change_type == "published":
            continue
        baseline = known.get(previous_year(p["p"]))
        if signed_flow and baseline:
            before, after = baseline["v"], p["v"]
            if before <= 0 or after < 0:
                p["yoy_status"] = "转盈" if before < 0 < after else "转亏" if after < 0 < before else "基期非正"
                p["yoy"] = None
                continue
        if p["yoy"] is not None:
            continue
        if comparable and baseline and not (p["qualifier"] or baseline["qualifier"]):
            if change_type in ("points", "days", "amount"):
                p["yoy"] = p["v"] - baseline["v"]
                p["yoy_kind"] = "可比同期差值"
            else:
                p["yoy"] = growth(p["v"], baseline["v"])
                p["yoy_kind"] = "同比" if p["yoy"] is not None else None
        if p["yoy"] is None:
            p["yoy_status"] = ("估计值或下限" if p["qualifier"] or (baseline and baseline["qualifier"]) else
                               "基期非正" if comparable and baseline and baseline["v"] <= 0 else "缺少可比同比")
    return {"id": identifier, "title": title, "unit": unit, "period_type": period_type,
            "scope": scope, "topic": topic, "points": clean, "latest_status": latest_status,
            "change_type": change_type, "cadence": cadence}


def pooled(root):
    data = read(root, "medical-insurance/trends.json", {})
    rows = sorted(data.get("pooled", []), key=lambda row: row["period"])
    by_month = {r["period"]: r for r in rows}
    scope = "全国基本医保统筹基金及生育保险，剔除职工个人账户。2026年部分省份居民缴费确认方式调整。"
    fields = {"total_income": "统筹基金收入", "total_spending": "统筹基金支出", "balance": "统筹基金收支差额",
              "employee_income": "职工统筹收入", "employee_spending": "职工统筹支出",
              "resident_income": "居民统筹收入", "resident_spending": "居民统筹支出"}
    cumulative, monthly = defaultdict(list), defaultdict(list)
    for row in rows:
        year, month = map(int, row["period"].split("-"))
        before_month = by_month.get(f"{year}-{month-1:02d}")
        for key in fields:
            if key == "balance":
                income, spend = number(row.get("total_income")), number(row.get("total_spending"))
                value = income - spend if income is not None and spend is not None else None
            else:
                value = number(row.get(key))
            info = {"updated": row.get("published"), "confidence": 1}
            cumulative[key].append(point(row["period"], value, row["source"], **info))
            prior = number(before_month.get(key)) if before_month else None
            if key != "balance" and value is not None and (month == 1 or prior is not None):
                # One adjacent YTD observation is required within the same year.
                delta = value if month == 1 else value - prior
                if delta >= 0:
                    monthly[key].append(point(row["period"], round(delta, 2), row["source"], **info,
                                              note="由同口径累计值相减，非官方单月公布值"))
    result = []
    for kind, group in (("累计", cumulative), ("单月", monthly)):
        for key, title in fields.items():
            if kind == "单月" and key == "balance":
                continue
            result.append(series(f"fund/{kind}/{key}", title, "亿元", kind, scope, "medical-insurance",
                                 group[key], comparable=True, change_type="amount" if key == "balance" else "percent",
                                 latest_status="相邻累计期未核准" if not group[key] else None))
    return result


def medical_services(root):
    input_data = read(root, "medical-services/activity.json")
    result = []
    for kind, name in (("monthly", "单月"), ("cumulative", "累计"), ("annual", "年度")):
        for metric, label, unit, group in (
            ("visits", "全国医疗卫生机构诊疗人次", "亿人次", "all"),
            ("admissions" if kind == "annual" else "discharges",
             "全国入院人数" if kind == "annual" else "全国出院人数", "万人次", "all"),
            ("beds", "医院病床使用率", "%", "hospital"),
        ):
            if metric == "beds" and kind == "monthly":
                continue
            points = []
            for row in input_data[kind]:
                g = row["data"].get(group, {})
                points.append(point(row["period"], g.get(metric), row["source"], updated=row.get("published"),
                                    yoy=g.get(metric + "Yoy"), yoy_kind="同比百分点" if metric == "beds" else "官方同比"))
            result.append(series(f"services/{kind}/{metric}", label, unit, name,
                                 "全国医疗卫生机构或医院，按原表范围。不同统计期分别展示。", "medical-services", points))
    return result


def pharmacy(root):
    retail = defaultdict(list)
    for row in csv_rows(root, "pharmacy/industry-retail-sales.csv"):
        name = row["口径"]
        if "中康 CMH" not in name and "商务部" not in name:
            continue
        retail[name].append(point(row["年度"], row["销售额（亿元）"], row["来源链接"],
                                  confidence=2 if "商务部" in name else 3))
    sales = [series(f"retail/{i}", "零售药品销售额", "亿元", "年度", name, "pharmacy", values, comparable=True)
             for i, (name, values) in enumerate(retail.items())]
    national = []
    store_rows = csv_rows(root, "pharmacy/china-pharmacy-stores.csv")
    for row in store_rows:
        if any(tag in row["数据性质"] for tag in ("反推", "估算")):
            continue
        value = number(row["门店总数（家）"])
        national.append(point(row["期末日期"], value, row["来源链接"], confidence=3,
                              note=row["数据性质"]))
    last_row = store_rows[-1]
    pending = last_row["季度"] + " 暂缺可比披露" if not last_row["门店总数（家）"] else None
    sales.append(series("stores/cn", "全国药店数", "家", "期末", "中康 CMH 及核验转引，排除反推值",
                        "pharmacy", national, comparable=True, latest_status=pending, cadence="季度"))
    roster = read(root, "pharmacy/company-stores.json")
    wanted = {"603939", "603233", "603883", "002727", "301017", "605266"}
    for company in roster["companies"]:
        if company["code"] not in wanted:
            continue
        points = []
        for period, data in company["records"]:
            entry = data.get("total")
            derived = (entry and entry[2] == "计算" and data.get("direct", [None])[-2:-1] == ["披露"]
                       and data.get("franchise", [None])[-2:-1] == ["披露"]
                       and entry[0] == data["direct"][0] + data["franchise"][0])
            if entry and entry[1] and (entry[2] == "披露" or derived):
                ref = roster["sources"][entry[1][0]]
                points.append(point(period, entry[0], ref[1], updated=ref[3] if len(ref) > 3 else None,
                                    note="已披露直营与加盟加总" if derived else None))
        sales.append(series("stores/" + company["code"], company["name"] + "期末门店",
                            "家", "季度末", "公司披露的合并门店网络，含直营及加盟（适用时）", "pharmacy", points, comparable=True))
    return sales


def manufacture(root):
    data = read(root, "dashboard/public-data/nbs.pharma-manufacturing.json", {})
    records = data.get("records", [])
    population = "全国规模以上医药制造业，年主营业务收入 2,000 万元及以上。"
    groups = (("revenue", "医药制造业营业收入", "亿元", "累计", "revenue_yoy"),
              ("profit", "医药制造业利润总额", "亿元", "累计", "profit_yoy"),
              ("profit_margin", "医药制造业利润率", "%", "累计", None),
              ("value_added_yoy", "医药制造业工业增加值同比", "%", "单月", None),
              ("value_added_ytd_yoy", "医药制造业工业增加值同比", "%", "累计", None))
    result = []
    for field, title, unit, kind, yoy in groups:
        points = [point(row["period"][:7], row[field], row["source"], updated=row["published"],
                        confidence=1 if urlsplit(row["source"]).hostname == "www.stats.gov.cn" else 2,
                        yoy=row.get(yoy) if yoy else None, yoy_kind="官方同比" if yoy else None,
                        note="1–2月合并" if row["period"][5:7] == "02" else
                             "利润总额÷营业收入" if field == "profit_margin" else None)
                  for row in records if row.get(field) is not None]
        rule = {"change_type": "published" if "value_added" in field else "points" if field == "profit_margin" else "percent",
                "comparable": field == "profit_margin", "signed_flow": field == "profit"}
        result.append(series("nbs/" + field, title, unit, kind, population, "dashboard", points, **rule))
        if kind == "累计":
            annual = [{**p, "p": p["p"][:4]} for p in points if p["p"].endswith("-12")]
            result.append(series("nbs/annual/" + field, title, unit, "年度", population, "dashboard", annual, **rule))
    return result


def blood(root):
    data = read(root, "blood-products/data.json")
    result = []
    for field, title, unit in (("volume", "全国采浆量", "吨"), ("active", "全国在营／在采浆站", "家")):
        points = [point(row["year"], row[field], row["sources"][0]["url"], confidence=2,
                        qualifier=row.get(field + "Mark"), note=row.get("note")) for row in data["national"]
                  if row.get(field) is not None and row.get("sources")]
        result.append(series("blood/" + field, title, unit, "年度", "定期报告转引行业协会及监管统计",
                             "blood-products", points, comparable=True))
    return result


def issuing(root, topic):
    reports = read(root, topic + "/center-updates.json", {}).get("reports", [])
    if topic == "blood-products":
        categories = [("人血白蛋白", "白蛋白"), ("静注人免疫球蛋白", "静丙")]
    else:
        categories = [("HPV", "HPV 疫苗"), ("流感", "流感疫苗"), ("肺炎球菌", "肺炎球菌疫苗")]
    result = []
    for category, label in categories:
        rows = []
        for r in reports:
            if topic == "blood-products":
                found = [p["batches"] for p in r["aggregates"] if category in p["product"]]
            else:
                found = [p["batches"] for p in r["aggregates"] if p["category"] == category]
            if found or r.get("basis") == "center-issued certificates":
                rows.append(point(r["period"], sum(found), r["source"], note=r["start"] + "至" + r["period"]))
        result.append(series(f"lots/{topic}/{category}", label + "批签发（中检院）", "批", "公告周",
                             "中检院自身签发，机构覆盖不等同全国", topic, rows, latest_status="全国完整周待核"))
    archive = read(root, topic + "/lot-release.json")
    totals = defaultdict(int)
    years, names = archive["columns"][0], archive["columns"][6]
    for row in archive["rows"]:
        totals[years[row[0]], names[row[6]]] += row[10]
    selected = [("白蛋白", "白蛋白"), ("静丙", "静丙")] if topic == "blood-products" else categories
    for key, label in selected:
        values = [point(year, count, "https://bio.nidc.org.cn/pqf/search.do?formAction=pqfGs",
                        updated=archive["end"], note="公开目录可识别证书，覆盖范围可能随年变化")
                  for (year, name), count in totals.items()
                  if name == key and archive["start"][:4] < year < archive["end"][:4]]
        if values:
            result.append(series(f"lots/history/{topic}/{key}", label + "批签发（公开记录）", "批", "年度",
                                 "已识别的多机构历史证书，未核验各年全国覆盖的一致性", topic, values))
    return result


def eyes(root):
    net = read(root, "ophthalmology/company-network.json")
    population = "爱尔眼科合并医疗服务量，按原文各期范围"
    result = []
    for field, label in (("outpatients", "爱尔眼科门诊量"), ("surgeries", "爱尔眼科手术量")):
        # Historical operating tables may use ten-thousands. The accompanying
        # CSV is expressed in absolute cases and sets a common unit explicitly.
        values = [point(r["period"], number(r.get(field + "_value")), r.get(field + "_source"),
                        yoy=r.get(field + "_yoy"), yoy_kind="公司披露同比", note=r.get("volume_scope"))
                  for r in csv_rows(root, "ophthalmology/company-activity.csv")
                  if r["code"] == "300015" and r.get(field + "_unit") in ("人次", "例", "台")]
        result.append(series("eyes/" + field, label, "人次" if field == "outpatients" else "例", "财报披露期",
                             population, "ophthalmology", values))
    values = [point(r["end"], r["hospitals"], r["url"], note=r["detail"]) for c in net if c["code"] == "300015"
              for r in c["records"] if "中国内地" in r["detail"]]
    result.append(series("eyes/hospitals", "爱尔眼科境内眼科医院", "家", "期末", "中国内地上市公司网络，剔除并购基金",
                         "ophthalmology", values, comparable=True, cadence="半年度"))
    return result


def usa_markets(root):
    result = []
    cms = read(root, "biosimilars/public-data/cms.partb-values.json", {})
    code = "Q5118"
    for kind, title, unit, mode, field in (("annual", "Zirabev · CMS Part B 计费量", "HCPCS 计费单位", "年度", "units"),
                                         ("asp", "Zirabev · CMS Part B 支付限额", "美元／计费单位", "季度", "price")):
        selected = [r for r in cms.get("records", []) if r["kind"].split("-")[0] == kind and r["item"]["code"] == code]
        result.append(series("cms/" + kind, title, unit, mode, "美国 Medicare FFS，HCPCS Q5118（贝伐珠单抗 10 mg）",
                             "biosimilars", [point(r["item"]["period"], r["item"].get(field), r["source"],
                                                    confidence=2, updated=cms.get("updated_at")) for r in selected], comparable=True))
    fda = read(root, "biosimilars/public-data/fda.research-actions.json", {})
    applications = {}
    for r in sorted(fda.get("records", []), key=lambda row: row["period"]):
        if r["action_kind"] == "initial" and r["category"] == "biosimilar":
            applications.setdefault(r["application"], r)
    groups = defaultdict(list)
    for r in applications.values():
        groups[r["period"][:4]].append(r)
    latest = (fda.get("updated_at") or str(date.today()))[:10]
    rows = [point(year, len(items), "https://www.fda.gov/drugs/biosimilars/biosimilar-product-information",
                  updated=latest, note="数据库覆盖的分子，初次批准，按 BLA 去重")
            for year, items in groups.items() if year < latest[:4]]
    result.append(series("fda/biosimilar", "FDA 生物类似药首次获批", "项", "年度", "看板覆盖分子，已结束自然年度",
                         "biosimilars", rows, comparable=True))
    current = groups.get(latest[:4], [])
    if current:
        result.append(series("fda/biosimilar-ytd", "FDA 生物类似药首次获批", "项", "本年截至更新日",
                             "数据库覆盖的分子，初次批准，按 BLA 去重", "biosimilars",
                             [point(latest, len(current), "https://www.fda.gov/drugs/biosimilars/biosimilar-product-information", updated=latest)]))
    partd = read(root, "insulin/public-data/cms.partd-values.json", {})
    doses = [point(r["year"], r["doses"], r["source"], confidence=2, updated=partd.get("updated_at"))
             for r in partd.get("records", []) if r["brand"] == "Tresiba Flextouch U-200"]
    result.append(series("cms/insulin", "Tresiba U-200 · CMS Part D 剂量单位", "CMS 剂量单位", "年度",
                         "美国 Medicare Part D，单一品牌规格，计量单位沿用 CMS 表", "insulin", doses, comparable=True))
    vbp = read(root, "insulin/tracker.json")["vbp"]
    for row in vbp["comparisons"]:
        if row[0] == "甘李药业" and row[2] == "甘精胰岛素注射液" and row[11] == "同品同规":
            result.append(series("vbp/glargine", "甘李甘精胰岛素集采中选价", "元／支", "采购轮次",
                                 row[3], "insulin", [point("2021", row[6], row[13]), point("2024", row[7], row[14])]))
            break
    quantities = [point(row[0][:4], row[3], row[5], note=row[4]) for row in vbp["contracts"]
                  if row[1] == "甘李药业" and "首年" in row[0] and row[2] == "协议采购量"]
    result.append(series("vbp/contracts", "甘李胰岛素首年协议采购量", "万支", "采购轮次", "企业披露口径",
                         "insulin", quantities))
    return result
