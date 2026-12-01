"""Generate a search index whose coverage comes from the displayed data."""
from collections import defaultdict
import json


FREQUENCY = {'half': '半年', 'annual': '年度', 'quarter': '季度', 'point': '期末',
             'semiannual': '半年', 'monthly': '月度', 'weekly': '周度', 'yearly': '年度', 'irregular': '不定期',
             'month': '月度', 'year': '年度'}


def build(site):
    v2 = site / 'v2'

    def read(path):
        return json.loads((v2 / path).read_text())

    if not (v2 / 'catalog').is_dir():
        return
    index = []
    status = read('update-center/status.json')['datasets']
    topics = {r['topic']:r['topic_label'] for r in status}

    def push(topic, title, frequency, periods, source, target, company='', **extra):
        periods = sorted(set(p for p in periods if p and p[:4].isdigit()))
        index.append(dict(topic=topic, sector=topics.get(topic, topic), title=title, company=company,
                          frequency=FREQUENCY.get(frequency, frequency or '未知'), first=periods[0] if periods else None,
                          last=periods[-1] if periods else None, observations=len(periods), source=source, target=target, **extra))

    topic_alias = {'ivd':'ivd-icl','icl':'ivd-icl'}
    dashboards = read('dashboard/dashboard.json')
    names = {r['ticker']:r['name'] for r in dashboards['companies']}
    for row in status:
        local = row.get('data_url')
        records = read(local.removeprefix('../')).get('records', []) if local else []
        known = [r.get('period') for r in records]
        push(row['topic'],row['label'],row['data_frequency'],known,row.get('source') or row['source_url'],
             f"../{row['topic']}/#{row['section']}", latest=row.get('latest_data_period'), method=row['status'],
             download=local.removeprefix('../') if local else None)
    for row in dashboards['macro'] + dashboards['operating']:
        points = [p for p in row['points'] if p.get('v') is not None]
        if points:
            topic = topic_alias.get(row['topic'], row['topic'])
            push(topic,row['title'],row.get('cadence') or row['period_type'],[p['p'] for p in points],
                 points[-1].get('source') or points[-1].get('s'),f"../{topic}/",scope=row['scope'])
    measured = defaultdict(list)
    for record in read('update-center/operating-metrics.json')['records']:
        if record.get('value') is not None:
            measured[record['topic'],record['ticker'],record['metric'],record['period_kind'],record['scope']].append(record)
    for (topic,ticker,_,kind,scope), rows in measured.items():
        canonical = topic_alias.get(topic,topic)
        last = max(rows, key=lambda r:r['period'])
        anchor = '#' + topic if topic in topic_alias else ''
        push(canonical,last['label'],kind,[r['period'] for r in rows],last['source'],f'../{canonical}/{anchor}',
             names.get(ticker,ticker), ticker=ticker, scope=scope)
    finance = read('update-center/financial-coverage.json')
    ledger = defaultdict(list)
    for record in read('pharmacy/public-data/financials.standard.json')['records']:
        ledger[record['ticker']].append(record)
    companies = {c['ticker']:c for c in dashboards['companies']}
    for ticker, records in ledger.items():
        issuer = companies.get(ticker, {})
        for field, label in finance['fields'].items():
            valid = [r for r in records if r.get(field) is not None]
            if not valid:
                continue
            latest = max(valid, key=lambda r:r['period'])
            for topic in issuer.get('topics', []):
                canonical = topic_alias.get(topic,topic)
                push(canonical,label,'quarter',[r['period'] for r in valid],latest.get('filing',{}).get('document_url') or latest['source'],
                     '../dashboard/#fundamentals',issuer.get('name',ticker),ticker=ticker,scope='集团合并报表 · 字段实际覆盖')
    unique = {json.dumps(row,ensure_ascii=False,sort_keys=True):row for row in index}
    (v2 / 'catalog/data.json').write_text(json.dumps(list(unique.values()),ensure_ascii=False,separators=(',',':'))+'\n')
