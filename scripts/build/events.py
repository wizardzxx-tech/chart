"""Enrich accepted feed rows using the exact catalog business key and source."""
from datetime import date
from hashlib import sha256
from urllib.parse import urlsplit
from build.entities import read,write


def build(v):
    names={s:c['ticker'] for c in read(v/'search/companies.json') for s in [c['name'],*c['aliases']]}
    ids={r['id']:r['target'] for r in read(v/'catalog/data.json') if r['kind']=='series'}
    links={}
    for r in read(v/'dashboard/dashboard.json')['operating']:
        if not r['id'].startswith('operating/'):
            continue
        topic={'ivd':'ivd-icl','icl':'ivd-icl'}.get(r['topic'],r['topic'])
        key=sha256((topic+'/'+r['id']).encode()).hexdigest()[:20]
        if key not in ids:
            continue
        _,_,ticker,metric,kind,*_=r['id'].split('/')
        for pt in r['points']:
            if pt.get('source'):
                k=(ticker,metric,kind,pt['source'].split('#')[0],pt['p'][:4])
                links.setdefault(k,set()).add(ids[key])
    feed=read(v/'whats-new/feed.json')
    for r in feed:
        cat=r['category']
        source=r['url'].split('#')[0]
        ticker=names.get(r.get('company'))
        day=r['event']
        period=day
        if r['id'].startswith('ops/'):
            _,ticker,period,metric,kind=r['id'].split('/',4)
            charts=links.get((ticker,metric,kind,source,period[:4]),set())
            if len(charts)==1:
                r['chart']=next(iter(charts))
        if cat=='商业化' and not r['id'].startswith('distribution/'):
            period=r['id'].split('/')[-1]
        if cat=='历史修订':
            period=r['id'].split('/')[2]
        if ticker:
            r['ticker']=ticker
        lag=(date.fromisoformat(r['ingested'])-date.fromisoformat(day)).days
        r['timing']='历史修订' if r['kind']=='修订' else '历史补录' if lag>30 or r['basis']=='统计季末' else '近期事件'
        r['important']=cat in ('政策','监管审批','临床结果','历史修订') or (cat=='公司财报' and r['timing']=='近期事件')
        r['report_period']=period
        r['group']=sha256(str((source,ticker or r.get('company'),period,r['kind'])).encode()).hexdigest()[:20]
    write(v/'whats-new/feed.json',feed)
