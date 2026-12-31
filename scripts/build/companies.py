"""Per-company build projections, no independent master or financial edits."""
from collections import Counter,defaultdict
from build.entities import read,write
from pathlib import Path


def build(site):
    v=site/'v2'
    companies=read(v/'search/companies.json')
    listed={c['ticker'] for c in companies}
    index=read(v/'search/entities.json')
    for x in index:
        if x['type']=='公司' and x['id'] in listed:
            x['url']='../companies/?ticker='+x['id']
    write(v/'search/entities.json',index)
    finance=defaultdict(list)
    for x in read(v/'pharmacy/public-data/financials.standard.json')['records']:
        finance[x['ticker']].append(x)
    catalog=read(v/'catalog/data.json')
    feed=read(v/'whats-new/feed.json')
    names={a:c['ticker'] for c in companies for a in [c['name'],*c['aliases']]}
    coverage={}
    analysis=read(v/'drugs/links.json')['license_analysis']
    for c in companies:
        key=c['ticker']
        history=sorted(finance[key],key=lambda x:x['period'])
        series=[x for x in catalog if x.get('ticker')==key or
                (not x.get('ticker') and names.get(x['company'])==key)]
        news=[r for r in feed if names.get(r.get('company'))==key or r.get('company')==key]
        notices=[x for x in index if x['type']=='公告' and x['name'].startswith(key+' ')]
        write(v/'companies/data'/(key+'.json'),dict(history=history,series=series,news=news,notices=notices,**({'analysis':a} if (a:=[x for x in analysis if x['ticker']==key]) else {})))
        coverage[key]=dict(history=len(history),series=sum(x['kind']=='series' for x in series),news=len(news),notices=len(notices))
    assert set(finance)<=listed
    write(v/'companies/coverage.json',coverage)
