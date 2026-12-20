"""Evidence-only replay of historical monthly amounts. Does not authorize restatement."""
from collections import defaultdict
from decimal import Decimal
import hashlib,json,re
from pathlib import Path
from bs4 import BeautifulSoup

def identical_series(a,b):
    # No sparse, zero-only or one-way matches. Require a complete annual cycle.
    if a!=b or len(set(a.values()))<12:return False
    periods=sorted({p for p,f in a})
    if len(periods)!=12 or any((p,f)not in a for p in periods for f in ('X','M')):return False
    index=lambda p:int(p[:4])*12+int(p[5:7])
    return index(periods[-1])-index(periods[0])==11

def rolling_checks(body,series):
    soup=BeautifulSoup(body,'html.parser')
    text=''.join(soup.stripped_strings).split('近 12 个月进出口趋势')[-1]
    values={}
    for flow,name in [('X','出口'),('M','进口')]:
        m=re.search(name+r'总额\s*([\d.,]+)(万|亿)?\s*美元',text)
        rows=[v for (p,f),v in series.items() if f==flow]
        if not m or len(rows)!=12:continue
        amount=Decimal(m[1].replace(',',''))
        factor={None:1,'万':10000,'亿':100000000}[m[2]]
        values[flow]={'month_sum_usd':sum(rows),'display_total_usd':float(amount*factor),
                      'gap_usd':sum(rows)-float(amount*factor)}
    return values

def audit(root,folder,batches,specs):
    from updaters.trade_monthly_sources import archive_rows
    from validators.data import material
    from data_update import dump_json
    result={}
    snapshots={}
    for batch in batches:
        spec=specs[batch['dataset_id']]
        code=batch['source'].split('/')[-1]
        body=(folder/batch['id']).read_bytes()
        digest=hashlib.sha256(body).hexdigest()
        old={r['id']:r for r in json.loads((root/spec['local_data_path']).read_text())['records'] if r['code']==code}
        fresh={r['id']:r for r in archive_rows(body,code,batch['source'])}
        assert all(r['qty'] is None and r['unit'] is None and r['asp'] is None for r in [*old.values(),*fresh.values()])
        assert all(r['period_kind']=='single_month' for r in fresh.values())
        for label,records in [('published',old),('observed',fresh)]:
            snapshots[code,label]={(r['period'],r['flow']):r['amount']for r in records.values()}
        lines={}
        for task in batch['tasks']:
            k=task['row_id']
            r=fresh.get(k)
            same=bool(digest==batch['original_sha256'] and r and
                      hashlib.sha256(dump_json(material(dict(r,version=digest),spec))).hexdigest()==task['candidate_sha256'])
            lines[task['id']]=[old[k]['amount'],r['amount'] if r else None,same]
        result[batch['id']]=dict(code=code,source=batch['source'],original=batch['original_sha256'],observed=digest,
              rolling=rolling_checks(body,snapshots[code,'observed']),lines=lines)
    for entry in result.values():
        code=entry['code']
        entry['collisions']=[c+' / '+kind for (c,kind),series in snapshots.items()
                             if c!=code and identical_series(snapshots[code,'observed'],series)]
        replay=sum(r[2] for r in entry['lines'].values())
        entry['finding']=('同版重现 '+str(replay)+' 条' if replay else '来源已变版，原候选未重现')
        if entry['collisions']:entry['finding']+='。进出口连续12月金额与 '+', '.join(entry['collisions'])+' 重合，禁止合计'
        entry['finding']+='。仅有舍入美元额，缺同口径官方月表'
    return result

def summarize(root,batches):
    path=root/'config/hs-review.json'
    receipts=json.loads(path.read_text()) if path.exists() else {}
    for b in batches:
        e=receipts.get(b['id'])
        if not e or e['original']!=b['original_sha256'] or e['source']!=b['source']:continue
        if set(e['lines'])!={t['id'] for t in b['tasks']}:continue
        b['review_note']=e['finding']
        b['rolling_check']=e['rolling']
        b['checked_sha256']=e['observed']

if __name__=='__main__':
    import sys,yaml
    root=Path(__file__).resolve().parents[2]
    folder=Path(sys.argv[1])
    specs={r['dataset_id']:r for r in yaml.safe_load((root/'config/dataset_registry.yaml').read_text())['datasets']}
    result=audit(root,folder,json.loads((folder/'batches.json').read_text()),specs)
    print(json.dumps(result,ensure_ascii=False,indent=1))
