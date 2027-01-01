"""Published tables remain authoritative. Build lookup keys, never rewrite observations."""
import json, re, unicodedata
from pathlib import Path
from collections import defaultdict
from hashlib import sha256

CORE='molecules targets molecule_targets products companies commercial_rights indications trials trial_arms trial_results regulatory_events product_sales utilization_pricing licensing_deals patent_exclusivity catalysts sources'.split()

def read(p):
    return json.loads(p.read_bytes())

def norm(s):
    return re.sub(r'[\W_]+','',unicodedata.normalize('NFKC',s).casefold())

def build(v):
    folder=v/'drugs'
    folder.mkdir(exist_ok=True)
    home=v/'innovative-drugs'
    def write(k,x):
        (folder/(k+'.json')).write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')))
    def load(k):
        d=read(home/'data'/(k+'.json'))
        if 'parts' in d:
            parts=[read(home/'data'/p)['records'] for p in d['parts']]
            write(k+'-lookup',{x['id']:n for n,part in enumerate(parts) for x in part})
            return sum(parts,[])
        return d['records']
    data={p.stem:load(p.stem) for p in sorted((home/'data').glob('*.json')) if '-' not in p.stem}
    from innovative.deal_review import apply as review_deals
    extra=review_deals(data)
    extra['cn_access_products']=sorted({r['product_id'] for k in ('commercial_events','reimbursement')
                                        for r in data.get(k, []) if r['region']=='CN'})
    write('links',extra)
    companies=read(v/'search/companies.json')
    co={}
    for c in data['companies']:
        hit=[x for x in companies if norm(c['name']) in {norm(i) for i in [x['name']]+x['aliases']}]
        if len(hit)==1:co[c['id']]=hit[0]['ticker']
    bio=read(v/'biosimilars/data/market-research.json')['indexes']
    idx={m['id']:dict(targets=[],brands=[],trials=[],companies=[m['company_id']],diseases=[],aliases=extra['aliases'].get(m['id'],[]),bio=m['id'] in bio) for m in data['molecules']}
    missing=[];conflicts=[];aliases=defaultdict(set);registries=defaultdict(set)
    def edge(m,key,value):
        if not m:return
        if m not in idx:missing.append([key,m,value])
        elif value and value not in idx[m][key]:idx[m][key].append(value)
    for m in data['molecules']:
        key=m['id']
        for a in [key,m['name']]+m.get('aliases',[])+idx[key]['aliases']:aliases[norm(a)].add(key)
    for x in data['molecule_targets']:edge(x['molecule_id'],'targets',x['target_id'])
    for x in data['products']:
        m=x['molecule_id'];edge(m,'brands',x['id'])
        if m:aliases[norm(x['name'])].add(m)
        else:missing.append(['product',x['id'],'未指定单一分子'])
    for x in data['trials']:
        for a in x['registry_ids']:registries[a.upper()].add(x['id'])
        for m in x['molecule_ids']:
            edge(m,'trials',x['id'])
            for i in x['indication_ids']:edge(m,'diseases',i)
    # A registry intervention list can omit combinations. Preserve arm roles and choices.
    studies={t['id']:t for t in data['trials']}
    components=defaultdict(list)
    for c in data['regimen_components']:components[c['regimen_id']].append(c)
    arm_edges=[]
    for arm in data['trial_arms']:
        trial=studies[arm['trial_id']]
        parts=components[arm.get('regimen_id')] or [arm]
        for part in parts:
            m=part.get('molecule_id')
            if not m:continue
            edge(m,'trials',trial['id'])
            for i in trial['indication_ids']:edge(m,'diseases',i)
            arm_edges.append(dict(m=m,trial=trial['id'],arm=arm['id'],role=arm['role'],regimen=arm.get('regimen_id'),component=part['id'],
                choice=part.get('choice'),additional=m not in trial['molecule_ids'],source=arm.get('source_id') or trial['source_id']))
    write('arm-links',arm_edges)
    for x in data['regulatory_events']:
        for m in x.get('molecule_ids',[]) or [x.get('molecule_id')]:edge(m,'diseases',x['indication_id'])
    for x in data['commercial_rights']+extra['rights']+data['licensing_deals']+extra['deals']:
        for m in x.get('asset_ids') or [x.get('molecule_id')]:
            for k in ('company_id','licensor_id','licensee_id'):edge(m,'companies',x.get(k))
    for kind,group in [('alias',aliases),('registry',registries)]:
        for val,ids in group.items():
            if len(ids)>1:conflicts.append([kind,val,sorted(ids)])
    for code in sorted(set(co.values())):
        keys=sorted(k for k in co if co[k]==code)
        if len(keys)>1:conflicts.append(['shared-listing',code,keys])
    for m in bio:
        if m not in idx:missing.append(['biosimilars',m,'分子表无同 ID'])
    for c in data['companies']:
        if c['id'] not in co:missing.append(['ticker',c['id'],c['name']])
    for key,x in idx.items():
        if not x['targets']:missing.append(['target',key,'未关联靶点'])
    assert all(len(set(r['id'] for r in data[k]))==len(data[k]) for k in CORE)
    assert len(set(i['disease_id'] for i in data['indications']))==len(data['indications'])
    for entry in idx.values():
        entry['companies']=[c for c in entry['companies'] if c]
    assert all(k in idx['ivonescimab']['trials'] for k in ['NCT05499390','NCT05840016','NCT05899608'])
    write('registry',dict(tables={k:len(x) for k,x in data.items()},core=CORE,missing=missing,conflicts=conflicts,
        registry={k:next(iter(ids))for k,ids in registries.items()if len(ids)==1},
        multi=sum(len(x['registry_ids'])>1 for x in data['trials']),asof=read(home/'summary.json')['as_of']))
    def ids(k):return {x['id']:x for x in data[k]}
    origins=ids('sources')
    for key in ('trial_results','survival_analyses','alzheimer_comparisons','product_sales','regulatory_events'):
        for x in data[key]:
            if x.get('source_id') not in origins:raise ValueError((key,x['id']))
    from build.depth import coverage
    coverage(home,data,idx,extra,write)
    write('index',dict(drugs=idx,tickers=co,combinations={'cagrisema':['cagrilintide','semaglutide']}))
