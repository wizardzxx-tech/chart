"""Cross-code screen. Never substitute a parent or infer the actual statistical level."""
from collections import defaultdict
from itertools import combinations
import hashlib,json
from pathlib import Path

def read(p):
    return json.loads(p.read_text())

def series(rows):
    out=defaultdict(dict)
    for r in rows:
        if r.get('amount') is not None:
            out[str(r['code'])][r['period'][:7],r['flow']]=r['amount']
    return out

def compare(groups):
    """Common windows only. Count exact nonzero pairs, never use rounded similarity alone."""
    for (x,a),(y,b) in combinations(sorted(groups.items()),2):
        if x==y: continue
        same=a.keys() & b.keys()
        if len(same)<6: continue
        valid=[k for k in same if a[k] or b[k]]
        exact=[k for k in valid if a[k]==b[k]]
        if len(exact)<6 or len(exact)<.8*len(valid):continue
        months=sorted({m for m,f in same})
        matched=[m for m in months if all((m,f) in same and a[m,f]==b[m,f] for f in 'XM')]
        parent=x.startswith(y) or y.startswith(x)
        diverse=len({a[k] for k in exact})>=6
        both=all(sum(f==j for m,f in exact)>=3 for j in 'XM')
        yield dict(codes=[x,y],months=len(months),start=months[0],end=months[-1],
                   overlap=len(same),nonzero=len(valid),exact=len(exact),both=len(matched),
                   relation='parent-child' if parent else 'distinct',
                   kind='exact' if len(exact)==len(valid) else 'partial',
                   hold=not parent and diverse and (both or len(matched)>=12 and len(exact)>=12) and len(matched)>=6)

def inspect(root,observed=None):
    counts={};groups=defaultdict(list);history=[];lineage=[];issues=[]
    for file in sorted((root/'v2').glob('*/public-data/*.trade-*.json')):
        rows=read(file)['records']; ds=file.stem; kind=ds.split('.trade-')[1]
        counts[ds]=len(rows)
        seen=set()
        for r in rows:
            if r['id'] in seen:raise ValueError('duplicate row '+r['id'])
            seen.add(r['id'])
            if kind!='values' and r.get('period_kind','single_month')!='single_month':
                issues.append([ds,r['id'],'period'])
            if kind=='reference-history':
                if not r['source'].endswith('/'+r['code']) or r.get('qty') is not None or 'USD' not in r['basis']:
                    issues.append([ds,r['id'],'scope'])
                history.append((ds,r))
        groups[kind].extend(rows)
    for path in sorted((root/'v2').glob('*/customs-trade.json')):
        master=read(path)
        for p in master.get('products',[]) + [p for part in master.get('parts',[]) for p in read(path.parent/part)]:
            if p.get('history'):lineage.append([p['code'],p['history']])
            for r in p['series']:
                if r.get('world'):groups['annual'].append(dict(code=r['code'],period=str(r['year']),flow=r['flow'],amount=r['world'][0]))
        for s in master.get('recent',{}).get('monthly',[]):
            for m,v,*_ in s['points']:
                groups['manual'].append(dict(code=s['code'],period=str(m)[:4]+'-'+str(m)[4:],flow=s['flow'],amount=v))
    tasks=read(root/'logs/review.json')['tasks']
    pending={(t.get('dataset_id'),t.get('row_id')):k for k,t in tasks.items() if t['status']=='open' and t.get('revision')}
    replay=series(groups['reference-history'])
    versions={};evidence={}
    for batch in read(root/'config/hs-review.json').values():
        for k,(old,new,match) in batch['lines'].items():
            t=tasks[k];rid=t['row_id'];versions[k]=[old,new,match,batch['original'],batch['observed']]
            if new is not None:replay[batch['code']][t['period'][:7],rid.split('/')[-1]]=new
    sets={k:series(rows) for k,rows in groups.items()}
    sets['review-replay']=replay
    if observed:
        from updaters.trade_monthly_sources import archive_rows
        rows=[]
        for code,vals in sets['reference-history'].items():
            b=(observed/code).read_bytes()
            values=archive_rows(b,code,'https://hsguilei.com/hs/'+code)
            rows.extend(values)
            evidence[code]=dict(sha256=hashlib.sha256(b).hexdigest(),n=len(values),
                differs=sum(vals.get((r['period'][:7],r['flow']))!=r['amount'] for r in values))
        sets['rechecked']=series(rows)
        for x,a in sets['reference-history'].items():
            for y,b in sets['rechecked'].items():
                if x!=y and a==b and len(a)>=24 and len(set(a.values()))>=10:
                    evidence[x].setdefault('same_as_new',[]).append(y)
    combined={}
    for k in ['hs6','monthly','reference-history']:
        combined.update(sets[k])
    checks=[dict(dataset=k,**r) for k,rows in sets.items() for r in compare(rows)]
    checks.extend(dict(dataset='hierarchy',**r) for r in compare(combined) if r['relation']=='parent-child')
    # Persist unresolved holds across rolling windows. A later dissimilar month cannot clear prior risk.
    prior=root/'config/hs-holds.json'
    controls=read(prior) if prior.exists() else {}
    risk=set(controls.get('collisions',[]))
    for r in checks:
        if r['hold'] and r['dataset'] in ('reference-history','review-replay','rechecked'):
            risk.update(r['codes'])
    for code,item in evidence.items():
        if item.get('same_as_new'):
            risk.add(code)
            risk.update(item['same_as_new'])
    collisions=sorted(risk)
    risk.update(controls.get('codes',[]))
    ledger=[]
    for ds,r in history:
        k=pending.get((ds,r['id']))
        reason=[]
        if k:reason.append('历史修订未决')
        if r['code'] in controls.get('changed',[]):reason.append('来源复取金额变化，暂缓采用')
        if r['code'] in collisions:reason.append('跨税号重合，真实层级未核')
        if any(i[1]==r['id'] for i in issues):reason.append('单位或期间未核')
        if reason:ledger.append(dict(dataset=ds,id=r['id'],code=r['code'],task=k,reason=reason,
           original=r['amount'],source=r['source'],sha256=r['version'],candidate=versions.get(k),recheck=controls.get('fresh',{}).get(r['code'])))
    return dict(counts=counts,series={k:len(v) for k,v in sets.items()},annual=len(groups['annual']),
                manual=len(groups['manual']),changes=lineage,findings=checks,codes=sorted(risk),collisions=collisions,issues=issues,
                ledger=ledger,allowed=[r['id'] for ds,r in history if r['code'] not in risk and (ds,r['id']) not in pending and not any(i[1]==r['id'] for i in issues)],evidence=evidence)

if __name__=='__main__':
    import sys
    print(json.dumps(inspect(Path(__file__).resolve().parents[2],Path(sys.argv[1]) if len(sys.argv)>1 else None),ensure_ascii=False))

def protect(destination,audit):
    """Shape only the public feed. Original source files remain in Git and never copy back."""
    if destination.resolve()==Path(__file__).resolve().parents[2]:raise ValueError('staging directory required')
    allowed=set(audit['allowed'])
    for path in (destination/'v2').glob('*/public-data/*.trade-reference-history.json'):
        dataset=read(path)
        records=dataset['records']
        dataset['records']=[r for r in records if r['id'] in allowed]
        dataset['screening']={'original':len(records),'excluded':len(records)-len(dataset['records']),
                              'ledger':'../../update-center/trade-integrity.json'}
        path.write_text(json.dumps(dataset,ensure_ascii=False,indent=2)+'\n')
