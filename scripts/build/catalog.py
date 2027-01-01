"""Expose research views using the published data, with exact period coverage."""
from collections import defaultdict
from datetime import date, timedelta
from hashlib import sha256
import json
from math import isfinite
import re
from urllib.parse import quote


FREQUENCIES = {'half': '半年', '上半年': '半年', '公告周':'周度', '季度末':'季度', 'annual': '年度', 'quarter': '季度', 'point': '期末',
               'semiannual': '半年', '半年度':'半年', 'quarterly':'季度', 'monthly': '月度', 'weekly': '周度', 'yearly': '年度', 'irregular': '不定期',
               'month': '月度', 'year': '年度', '单月': '月度', '累计': '累计'}
TOPIC_ALIASES = {'ivd': 'ivd-icl', 'icl': 'ivd-icl'}
CHANGE_UNITS = {'percent': '%', 'points': '百分点', 'days': '天', 'amount': None, 'published': '%'}
MAIN_ANCHORS = {'pharmacy': 'company-stores', 'blood-products': 'blood-company-trend', 'vaccines': 'lot-release',
                'ophthalmology': 'company-activity', 'medical-insurance': 'pooled', 'medical-services': 'trend',
                'api': 'customs-trade', 'medical-devices': 'customs-trade', 'biosimilars': 'view-market',
                'insulin': 'vbp-tracker', 'ivd-icl': 'ivd'}
CAMPAIGN = {
    'pharmacy': ['stores/603939', 'stores/603233', 'stores/cn', 'fin/603939.SH/ttm/ccc'],
    'blood-products': ['blood/volume', 'blood/active', 'lots/blood-products/人血白蛋白', 'fin/600161.SH/quarter/gross_margin'],
    'vaccines': ['lots/vaccines/流感', 'trade/30024100/amount', 'fin/300122.SZ/quarter/gross_margin'],
    'ophthalmology': ['eyes/outpatients', 'eyes/surgeries', 'eyes/hospitals', 'fin/300015.SZ/quarter/gross_margin'],
    'medical-insurance': ['fund/单月/total_income', 'fund/单月/total_spending', 'fund/累计/balance'],
    'medical-services': ['services/monthly/visits', 'services/monthly/discharges', 'services/cumulative/beds'],
    'api': ['trade/29349970/asp', 'trade/29362800/qty', 'trade/30019010/amount'],
    'medical-devices': ['trade/90221200/amount', 'trade/90181310/qty', 'trade/38221900/asp'],
    'biosimilars': ['cms/asp', 'cms/annual', 'fda/biosimilar'],
    'insulin': ['cms/insulin', 'vbp/glargine', 'fin/603087.SH/quarter/gross_margin'],
    'ivd-icl': [],
}
# This describes the data shown by the dashboard, without changing its builders.
MAIN_CHART_PRIORITY = {
    'blood-products': ['fin/600161.SH/quarter/gross_margin'],
    'vaccines': ['trade-detail/vax.trade-hs6/300241/300241/kg/amount'],
    'api': ['trade-detail/api.trade-hs6/293628/293628/kg/amount', 'fin/600521.SH/quarter/gross_margin'],
    'medical-devices': ['trade-detail/devices.trade-hs6/902212/902212/number/amount'],
}


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value)


def period_date(period):
    if re.fullmatch(r'\d{4}(?:FY)?', period):
        return date(int(period[:4]), 12, 31)
    if m := re.fullmatch(r'(\d{4})(?:-?Q([1-4])|H([12]))', period):
        month = int(m[2])*3 if m[2] else int(m[3])*6
        year = int(m[1])
        return date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1)
    if len(period) == 7:
        return date.fromisoformat(period + '-01')
    return date.fromisoformat(period)


def ordinal(period, frequency):
    day = period_date(period)
    if frequency in ('月度', '累计'):
        return day.year * 12 + day.month - 1
    if frequency == '季度':
        return day.year * 4 + (day.month-1)//3
    if frequency == '半年':
        return day.year * 2 + (day.month-1)//6
    if frequency == '年度':
        return day.year
    if frequency == '周度':
        return day.toordinal() // 7
    return None


def label_period(index, frequency, sample):
    if frequency in ('月度', '累计'):
        year, month = divmod(index, 12)
        return f'{year}-{month+1:02}'
    if frequency == '季度':
        year, quarter = divmod(index, 4)
        return f'{year}Q{quarter+1}'
    if frequency == '半年':
        year, half = divmod(index, 2)
        return f'{year}H{half+1}'
    if frequency == '年度':
        return str(index)
    if frequency == '周度':
        day = period_date(sample)
        return (day + timedelta(weeks=index - day.toordinal()//7)).isoformat()
    return str(index)


def coverage(points, frequency):
    dates = [p['p'] for p in points]
    if not dates:
        return {'observations': 0, 'latest': None, 'first': None, 'years': [], 'gaps': [], 'gap_count': None}
    ordinals = [ordinal(p, frequency) for p in dates]
    if frequency == '半年' and all(period_date(p).month == 6 for p in dates):
        ordinals = [period_date(p).year for p in dates]
        normalized = '年度'
    else:
        normalized = frequency
    gaps = None if None in ordinals else sorted(set(range(min(ordinals), max(ordinals)+1))-set(ordinals))
    return {'observations': len(points), 'first': dates[0], 'latest': dates[-1],
            'years': sorted({int(p[:4]) for p in dates}),
            'gaps': [] if gaps is None else [label_period(i, normalized, dates[0]) + ('H1' if normalized != frequency else '') for i in gaps],
            'gap_count': None if gaps is None else len(gaps)}


def delta(current, previous, unit):
    if not finite(current) or not finite(previous):
        return None, '缺少同口径上年同期'
    if unit in ('百分点','天'):
        return current-previous, None
    if previous <= 0:
        return None, '上年基期非正'
    return (current/previous-1)*100, None


def sector(topic):
    return TOPIC_ALIASES.get(topic, topic)


def stable_key(topic, key):
    return sha256(f'{topic}/{key}'.encode()).hexdigest()[:20]


def currency(unit):
    if re.fullmatch(r'(?:USD|CNY|GBP|CHF|DKK|EUR|JPY|HKD) (?:百万|原币)',unit):
        return unit.split()[0]
    if unit in ('元','亿元','万元') or unit.startswith(('元／','亿元／','万元／')):
        return 'CNY'
    if unit.startswith('美元'):
        return 'USD'
    return ''


class Catalog:
    def __init__(self, topics):
        self.topics = topics
        self.rows = {}
        self.series = defaultdict(dict)
        self.metrics = defaultdict(dict)

    def add(self, topic, key, title, frequency, unit, points, scope, *, company='', ticker='', anchor='', change_unit='%', coin=None):
        original = topic
        topic = sector(topic)
        ident = stable_key(topic, key)
        entries = {p['p']:p for p in points if finite(p.get('v'))}
        points = sorted(entries.values(), key=lambda p:period_date(p['p']))
        kind = 'series' if points else 'unavailable'
        mount = '#research-analytics' if topic in MAIN_ANCHORS else '#macro'
        href = f'../{topic}/?series={ident}{mount}' if topic in MAIN_ANCHORS and points else f'../{topic}/{mount}'
        if topic == 'innovative-drugs' and points and key.startswith('drug-sales/'):
            href = f"../innovative-drugs/glp1/?product={quote(key.split('/')[-1])}#sales"
        if topic == "innovative-drugs" and points and key.startswith("oncology-sales/"):
            href = f"../innovative-drugs/beyond-pd1/?product={quote(key.split('/')[-1])}#sales"
        if topic == "innovative-drugs" and points and key.startswith("immunology-sales/"):
            href = f"../innovative-drugs/immunology/?product={quote(key.split('/')[-1])}#sales"
        if topic == 'innovative-drugs' and points and key.startswith('alzheimers-sales/'):
            href = '../innovative-drugs/alzheimers/#sales'
        if topic == 'dashboard' and points:
            href = f'../dashboard/?macro={quote(key,safe="")}#macro-selection'
            title += f' · {frequency}'
        row = {'id': ident, 'topic': topic, 'sector': self.topics.get(topic, '创新药' if topic=='innovative-drugs' else topic), 'title': title, 'company': company, 'ticker': ticker,
               'frequency': frequency, 'unit': unit, 'currency': currency(unit) if coin is None else coin, 'change_unit': change_unit,
               'scope': scope, 'kind': kind, **coverage(points, frequency), 'target': href,
               'source': points[-1].get('source') if points else None,
               'original': href if topic=='innovative-drugs' else f'../{topic}/#{anchor or (original if original in TOPIC_ALIASES else MAIN_ANCHORS.get(topic,""))}'}
        if points:
            row['updated'] = max((p['updated'] for p in points if p.get('updated')),default=None)
            self.series[topic][ident] = points
            self.metrics[topic][key] = ident
        self.rows[ident] = row

    def dataset(self, row):
        target = row.get('data_url')
        topic = row['topic']
        ident = stable_key(topic, row['dataset_id'])
        href = f'../{topic}/#{row["section"]}'
        if row["dataset_id"].startswith("innovative.alzheimer"):
            href = "../innovative-drugs/alzheimers/"
        elif row["dataset_id"] == "innovative.endpoint-library":
            href = "../innovative-drugs/endpoints/"
        self.rows[ident] = {'id': ident, 'topic': topic, 'sector': self.topics.get(topic, topic), 'title': row['label'],
                            'company': '', 'frequency': FREQUENCIES.get(row['data_frequency'], row['data_frequency']),
                            'kind': 'dataset', 'latest': row.get('latest_data_period'), 'years': [],
                            'source': row.get('source') or row['source_url'], 'scope': row['source_name'],
                            'target': href, 'asset': target}


def display_frequency(row):
    period_type = row['period_type']
    if period_type == '半年度':
        return '半年'
    labels = {'执行轮次': '采购轮次', '年度累计': '不定期'}
    cadence = row.get('cadence')
    return cadence or labels.get(period_type, FREQUENCIES.get(period_type, period_type))


def dashboard_series(catalog, dashboard):
    names = {r['ticker']:r['name'] for r in dashboard['companies']}
    from build.disclosures import research_companies
    names.update({r['ticker']:r['name'] for r in research_companies(dashboard['companies'])})
    tickers = {ticker.split('.')[0]:ticker for ticker in names}
    for row in dashboard['macro'] + dashboard['operating']:
        key, topic = row['id'], row['topic']
        issuer = key.split('/')[2] if key.startswith('operating/') else ''
        if key.startswith('eyes/'):
            issuer = '300015.SZ'
        if key.startswith('stores/'):
            issuer = tickers.get(key.split('/')[-1], '')
        unit = row['unit']
        title = row['title']
        if key.startswith('fund/'):
            title += ' · ' + row['period_type']
        points = [{'p':p['p'],'v':p['v'],'change':p['v'] if row.get('change_type') == 'published' else p.get('yoy'),'source':p.get('source'),'tier':p.get('tier'),
                   'updated':p.get('updated'),'qualifier':p.get('qualifier'),'quality': p.get('note'),
                   'change_state':p.get('yoy_status'),'change_basis':p.get('yoy_kind'),**({'evidence':p['evidence']} if 'evidence' in p else {})}
                  for p in row['points'] if p.get('p') and (p.get('tier') or 4) < 4]
        change_unit = CHANGE_UNITS.get(row.get('change_type'), '%') or unit
        catalog.add(topic, key, title, display_frequency(row), unit, points,row['scope'],
                    company=names.get(issuer,''),ticker=issuer,change_unit=change_unit)


def trade_series(catalog, dashboard):
    for row in dashboard['trade']:
        lookup = {p['p']:p for p in row['rows']}
        product_unit = row['unit']
        for field, label, unit in [('amount','出口金额','美元'), ('qty','出口数量',product_unit),
                                   ('asp','单位出口金额',f'美元／{product_unit}' if product_unit else None)]:
            if unit is None:
                continue
            points = []
            for p in row['rows']:
                prior = str(int(p['p'][:4])-1) + p['p'][4:]
                change, reason = delta(p[field], lookup.get(prior, {}).get(field), '%')
                points.append({'p':p['p'],'v':p[field],'change':change,'source':p['source'],'tier':row['tier'],
                               'updated':row['updated'],'quality':row['origin'],'change_state':reason,'change_basis':'同来源同税号上年同月'})
            scope = f'{row["origin"]} · HS{len(row["code"])} {row["code"]} · 中国大陆出口 · 单月 · 同来源同比'
            if row['excluded']:
                scope += f' · {len(set(row["excluded"]))} 期待审冲突排除'
            catalog.add(row['topic'],'trade-detail/'+row['id']+'/'+field,f'{row["label"]} · {label} · {row["origin"]}',
                        '月度',unit,points,scope,anchor='customs-trade')


def financial_series(catalog, dashboard, ledger, fields):
    companies = {c['ticker']:c for c in dashboard['companies']}
    raw = defaultdict(list)
    native = defaultdict(list)
    for row in ledger:
        raw[row['ticker']].append(row)
    for row in dashboard['native']:
        native[row['ticker'],row['classification']].append(row)
    lookup = list(raw.items()) + [(issuer, rows) for (issuer, _), rows in native.items()]
    for ticker, rows in lookup:
        issuer = companies.get(ticker,{})
        topics = set(map(sector,issuer.get('topics',[]))) & MAIN_ANCHORS.keys()
        if not topics:
            continue
        coin = rows[0]['currency']
        native_reporting = 'native' in rows[0]
        basis = rows[0].get('classification') if native_reporting else '季度'
        variants = [('native',basis,{'revenue','cost','gross_margin','ccc','dso','dio','dpo'})] if native_reporting else [
            ('reported','累计',set(fields)),('quarter','季度',{'revenue','net_profit','operating_cash_flow','gross_margin'}),
            ('ttm','季度',{'ccc','dso','dio','dpo','gross_margin'})]
        labels = {'gross_margin':'毛利率','ccc':'CCC','dso':'DSO','dio':'DIO','dpo':'DPO'}
        modes = {'native':'原披露周期','reported':'财年累计／时点','quarter':'单季度','ttm':'TTM 方法 C'}
        for mode, frequency, metrics in variants:
            for metric in sorted(metrics):
                def value(row):
                    r = row if mode == 'reported' else row.get(mode,{})
                    if metric == 'gross_margin' and native_reporting:
                        revenue,cost = r.get('revenue'),r.get('cost')
                        return (revenue-cost)/revenue*100 if finite(revenue) and revenue > 0 and finite(cost) else None
                    result = r.get(metric)
                    return result*100 if metric == 'gross_margin' and finite(result) else result
                values = {r['period']:value(r) for r in rows}
                points = []
                days = metric in {'ccc','dso','dio','dpo'}
                unit = '天' if days else '%' if metric == 'gross_margin' else f'{coin} 原币'
                change_unit = '天' if days else '百分点' if metric == 'gross_margin' else '%'
                monthly_fields = {'ar','ap','inventory'}
                scope = f'公司合并报表 · {"期末余额" if metric in monthly_fields else modes[mode]}'
                for row in rows:
                    p = row['period']
                    v = values[p]
                    if not finite(v):
                        continue
                    previous = str(int(p[:4])-1)+p[4:]
                    prior = values.get(previous)
                    change, note = delta(v,prior,change_unit)
                    if metric in ('net_profit','operating_cash_flow') and finite(prior) and (prior <= 0 or v < 0):
                        flip = ('转盈' if metric == 'net_profit' else '转正') if prior < 0 < v else (
                            ('转亏' if metric == 'net_profit' else '转负') if prior > 0 > v else '上年基期非正')
                        change, note = None, flip
                    filing = row.get('filing',{})
                    approval = row.get('approved_revision') or {}
                    source = filing.get('document_url') or row['source']
                    points.append({'p':p,'v':v,'change':change,'source':source,'updated':filing.get('announced'),
                                   'tier':1 if filing.get('document_url') or native_reporting or 'sec.gov/' in source else 3,
                                   'quality':'原始报告链接' if filing.get('document_url') or native_reporting else '交易所申报或财报数据索引',
                                   'revision': approval.get('receipt_sha256'), 'change_state':note,'change_basis':'上年同期同财报窗口'})
                catalog_frequency = '季度' if frequency == '累计' else frequency
                for topic in sorted(topics):
                    # Keep half-year and FY series separate for native reporters.
                    key = f'fin/{ticker}/{mode}/{metric}' + (f'/{basis}' if native_reporting else '')
                    catalog.add(topic,key,f'{labels.get(metric,fields.get(metric,metric))} · {modes[mode]}',
                                catalog_frequency,unit,points,scope,company=issuer['name'],ticker=ticker,anchor='working-capital' if days and topic in ('pharmacy','blood-products','vaccines','ophthalmology','insulin') else '',
                                change_unit=change_unit,coin='' if unit in ('天','%') else coin)


def store_mix(row):
    """Validate an exact, reconciled split within the dashboard's comparable chain cohort."""
    fields = ('total', 'direct', 'franchise')
    allowed_notes = {'', '直营数按门店总数减加盟数', '总数按直营及加盟加总', '加盟按同报告的总门店减直营计算'}
    if not all(k in row for k in fields):
        return False
    for k in fields:
        value, sources, status, note = row[k]
        if not sources or status not in ('披露', '计算') or note not in allowed_notes or not finite(value) or value < 0:
            return False
    return (sum(row[k][2] == '披露' for k in fields) >= 2
            and row['total'][0] == row['direct'][0] + row['franchise'][0])


def sector_history(catalog, read, dashboard):
    """Index the observations in the existing network and plasma charts."""
    listed = {r['ticker'].split('.')[0]:r for r in dashboard['companies']}
    # The dashboard already validates which year-on-year store values are suitable.
    comparables = {s['id']:{p['p']:p for p in s['points']} for s in dashboard['operating'] if s['id'].startswith('stores/')}
    stores = read('pharmacy/company-stores.json')
    for company in stores['companies']:
        code, name = company['code'],company['name']
        network = comparables.get('stores/'+code, {})
        history = dict(company['records'])
        for field, label in [('total','期末门店'),('direct','直营门店'),('franchise','加盟门店')]:
            key = 'stores/'+code if field == 'total' else 'stores/'+code+'/'+field
            validated = comparables.get(key,{})
            points = []
            for period, row in company['records']:
                if field not in row:
                    continue
                value, sources, status, note = row[field]
                evidence = stores['sources'][sources[0]] if sources else [None,None,None,None]
                previous = validated.get(period,{})
                prior = str(int(period[:4])-1)+period[4:]
                if (field != 'total' and finite(network.get(period, {}).get('yoy')) and prior in network
                        and store_mix(row) and store_mix(history.get(prior, {}))):
                    change, reason = delta(value, history[prior][field][0], '%')
                    previous = {'yoy':change, 'yoy_status':reason, 'yoy_kind':'上年同季末同类门店，两期直营与加盟之和均与总数一致'}
                points.append({'p':period,'v':value,'change':previous.get('yoy'),'source':evidence[1],'updated':evidence[3],
                               'tier':1,'quality':note,'change_basis':previous.get('yoy_kind'),'qualifier':'≥' if status=='披露下限' else '',
                               'change_state':previous.get('yoy_status') or ('披露口径尚未逐期对照' if not previous else None)})
            ticker = listed.get(code,{}).get('ticker','')
            catalog.add('pharmacy',key,name+label,'季度','家',points,'各公司披露范围 · 实际披露及下限 · 与趋势图的插值点分列',
                        company=name,ticker=ticker,anchor='company-stores')
    plasma = read('blood-products/data.json')
    for company in plasma['companies']:
        for group, field, label, unit in [
            ('ops','volume','采浆量','吨'),('ops','stations','披露浆站数','家'),('ops','active','在营浆站数','家'),
            ('pnl','alb','白蛋白收入','元'),('pnl','ivig','静丙收入','元'),('pnl','other','其他血制品收入','元'),
            ('metrics','revenue','吨浆收入（扣除可识别进口）','万元／吨'),('metrics','profit','吨浆毛利（扣除可识别进口）','万元／吨'),
        ]:
            points = []
            for r in company['rows']:
                block = r.get(group) or {}
                flags = r.get('metrics') or {}
                value = block.get(field)
                if not finite(value):
                    continue
                evidence = [x['url'] for x in block.get('sources',[]) if x.get('url')]
                if group == 'metrics':
                    evidence = [x['url'] for x in (r.get('pnl') or {}).get('sources',[]) if x.get('url')] + evidence
                mark = block.get('volumeMark') if field=='volume' else f'按采浆{flags["priorMark"]}估算' if group=='metrics' and flags.get('priorMark') else None
                points.append({'p':str(r['year']),'v':value,'source':next(iter(evidence),None),'tier':1,
                               'qualifier':mark,'quality':block.get('note') or ((r.get('pnl') or {}).get('note') if group=='metrics' else None),
                               'change_state':'缺少已核实的同范围上年同期'})
            scope = '前一年采浆量为分母；收入及毛利分子沿用专题披露及进口调整范围' if group=='metrics' else '公司披露业务及合并范围'
            catalog.add('blood-products',f'plasma/{company["code"]}/{field}',label,'年度',unit,points,scope,company=company['name'],
                        ticker=listed.get(company['code'],{}).get('ticker',''),anchor='blood-company-trend')
    for company in read('ophthalmology/company-network.json'):
        rows = company['records']
        for field,label in [('hospitals','眼科医院数'),('clinics','门诊部或诊所数'),('total','医院及其他机构合计')]:
            for half, frequency in [('06-30','半年'),('12-31','年度')]:
                points = []
                for row in rows:
                    if not row['end'].endswith(half) or not finite(row.get(field)):
                        continue
                    before = str(int(row['end'][:4])-1)+row['end'][4:]
                    prior = next((p for p in rows if p['end']==before),None)
                    change,note = delta(row[field],prior.get(field) if prior else None,'%')
                    if prior and (row.get('comparisonBasis') != prior.get('comparisonBasis') or row['detail']!=prior['detail']):
                        change,note = None,'机构覆盖范围或披露说明不同'
                    points.append({'p':row['end'],'v':row[field],'source':row['url'],'tier':1,'change':change,
                                   'quality':row['detail'],'change_state':note})
                catalog.add('ophthalmology',f'network/{company["code"]}/{field}/{half}',label,frequency,'家',points,
                            '按公司原始披露；包含医院、门诊或诊所的范围见原文',company=company['name'],
                            ticker=listed.get(company['code'],{}).get('ticker',''),anchor='company-network')


def compact(series):
    sources = list(dict.fromkeys(p.get('source') for rows in series.values() for p in rows if p.get('source')))
    ids = {s: i for i, s in enumerate(sources)}
    return {'sources':sources,'series':{ident:[[
        p['p'], p['v'], p.get('change'), ids.get(p.get('source')), p.get('tier'), p.get('updated'), p.get('qualifier'),
        p.get('quality'), p.get('revision'), p.get('change_state'), p.get('change_basis'), *([p['evidence']] if 'evidence' in p else []),
    ] for p in rows] for ident,rows in series.items()}}


def build(site):
    v2 = site / 'v2'
    if not (v2/'catalog').is_dir():
        return

    def read(path):
        return json.loads((v2/path).read_text())

    def write(path,value):
        output = v2/path
        output.parent.mkdir(exist_ok=True, parents=True)
        output.write_text(json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')

    status = read('update-center/status.json')['datasets']
    catalog = Catalog({r['topic']:r['topic_label'] for r in status})
    for row in status:
        catalog.dataset(row)
    # A document collection, not a numerical time series or scheduled feed.
    asset = 'ivd-icl/public-data/outsourcing.json'
    if (v2/asset).exists():
        events = read(asset)['records']
        key = 'icl.outsourcing'
        topic = 'ivd-icl'
        dates = [e['notice_date'] or e['contract_start'] for e in events]
        catalog.dataset(dict(dataset_id=key, topic=topic, section='outsourcing',
                             label='医院检验外送合同与结算机制', data_frequency='不定期',
                             latest_data_period=max(dates), data_url='../'+asset,
                             source_url=max(events, key=lambda e:e['notice_date'] or '')['source_url'],
                             source_name='ICL · 普通检验、病理 · 仅公告和历史合同 · ' +
                             '、'.join(sorted({e[k] for e in events for k in ('hospital','supplier','project_id') if e[k]}))))
        catalog.rows[stable_key(topic,key)]['years'] = sorted({int(d[:4]) for d in dates})
    dashboard = read('dashboard/dashboard.json')
    dashboard_series(catalog,dashboard)
    trade_series(catalog,dashboard)
    sector_history(catalog,read,dashboard)
    if (v2/'innovative-drugs/alzheimers/research.json').exists():
        alzheimer = read('innovative-drugs/alzheimers/research.json')
        by_product = defaultdict(list)
        for row in alzheimer['sales']:
            if row['region'] == 'world' and row['window'] == 'quarter' and row['income_type'] == 'product':
                by_product[row['product_id'], row['currency']].append(row)
        for (product, currency), series in by_product.items():
            values = {r['period']:r['million'] for r in series}
            points = []
            for r in series:
                period = r['period']
                prior = str(int(period[:4])-1) + period[4:]
                change, reason = delta(r['million'], values.get(prior), '%')
                points.append({'p':period,'v':r['million'],'change':change,'source':alzheimer['sources'][r['source_id']]['url'],
                               'tier':1,'updated':alzheimer['as_of'],'change_state':reason,'change_basis':'同品牌同地区上年同季'})
            catalog.add('innovative-drugs','alzheimers-sales/'+product,alzheimer['products'][product]['name']+' · 全球产品收入',
                        '季度',currency+' 百万',points,series[0]['geo_scope'])
    financial_series(catalog,dashboard,read('pharmacy/public-data/financials.standard.json')['records'],
                     read('update-center/financial-coverage.json')['fields'])
    from build.drivers import extend
    extend(catalog,v2,dashboard)
    snapshots = {}
    for topic, keys in CAMPAIGN.items():
        tracked = catalog.metrics[topic]
        selected = [tracked[key] for key in keys if key in tracked]
        if topic == 'ivd-icl':
            selected = [ident for key,ident in tracked.items() if any(k in key for k in (
                '/300832.SZ/ivd_new_domestic/half/', '/603882.SH/icl_services_revenue/half/', '/300244.SZ/icl_services_margin/half/'))][:4]
        candidates = [tracked[k] for k in MAIN_CHART_PRIORITY.get(topic,[]) if k in tracked] + selected
        preferred = next((ident for ident in candidates if any(finite(p.get('change')) for p in catalog.series[topic][ident])),None)
        snapshots[topic] = {'default':preferred or next(iter(selected),None),
                            'entries':[{**catalog.rows[ident], 'point':catalog.series[topic][ident][-1]} for ident in selected]}
    aliases=read('update-center/operating-metrics.json').get('series_aliases',{})
    for old,canonical in aliases.items():
        if old in catalog.rows:
            raise ValueError('Alias still indexed '+old)
        catalog.rows[canonical].setdefault('aliases',[]).append(old)
    write('catalog/aliases.json',aliases)
    for topic,series in catalog.series.items():
        write(f'catalog/series/{topic}.json',compact(series))
        write(f'catalog/series/{topic}-index.json',[row for row in catalog.rows.values() if row['topic']==topic and row['kind']=='series'])
    write('catalog/data.json',list(catalog.rows.values()))
    write('catalog/snapshots.json',snapshots)
