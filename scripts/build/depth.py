"""Evidence references over immutable v6.5 records, counted once per trial."""
import json
from pathlib import Path
from collections import defaultdict

def coverage(home,data,idx,extra,write):
    config=Path(__file__).resolve().parents[2]/'config'
    def read(p):return json.loads(p.read_bytes())
    core=read(config/'core66.json')
    assert len(set(core))==40 and set(core)<=idx.keys()
    posted=read(config/'nct-posted.json')
    write('nct-posted',posted)
    studies={r['id']:r for r in data['trials']}
    byreg={k:t for t,r in studies.items()for k in r['registry_ids']}
    # Bind only reviewed versions. Never infer a match from a shared NCT or a rounded estimate.
    review=read(config/'review-links.json')
    ledger={}
    assets=defaultdict(list)
    for path in sorted((config/'clinical66').glob('*.json')):
        c=read(path);key=c['nct'];t=byreg.get(key,key)
        assert c['m'] in core and key==path.stem
        for measure in c['measures']:
            groups={g['id']for g in measure['groups']}
            for a in measure.get('analyses',[]):assert set(a['groupIds'])<=groups
            for b in measure['classes']:
                for z in b['categories']:assert all(x['groupId'] in groups for x in z['measurements'])
        assets[c['m']].append(dict(t=t,id=key,version=c['version'],n=len(c['measures'])+len((c['paper']or{}).get('results',[]))))
        if key in review:
            meta=review[key]
            assert meta['sha256']==c['sha256'] and key==t, key
            ind=meta['ind']
            if ind:
                assert ind in studies[t]['indication_ids'], key
            topic={'ad':'immunology','copd':'immunology','asthma':'immunology',
                   'nsclc':'beyond-pd1','tnbc':'beyond-pd1','obesity':'glp1','alzheimers':'alzheimers'}.get(ind)
            ledger[key]=dict(**meta,nct=key,m=c['m'],version=c['version'],topic=topic,protocol=c['protocol'])
        write(key,c)
    arms={a['id']:a['trial_id']for a in data['trial_arms']}
    comp={a['id']:a['trial_id']for a in data['trial_comparisons']}
    values=defaultdict(list)
    for r in data['trial_results']:
        if r['origin']!='digitized' and r.get('value') is not None:values[arms[r['arm_id']]].append(r)
    for r in data['survival_analyses']:
        if r.get('hr') is not None:values[comp[r['comparison_id']]].append(r)
    assert ledger.keys()==review.keys()
    for t,item in ledger.items():
        original={r['id']:r for r in values.get(t,[])}
        for ids in item['links'].values():
            assert all(k in original for k in ids), (t,ids)
        if 'os' in item['links']:
            os=original[item['links']['os'][0]]
            paper=read(config/'clinical66'/(t+'.json'))['paper']
            assert os['id']==paper['existing'] and os['cutoff']==paper['cutoff']
    write('review-index',ledger)
    lib=read(home/'endpoints/library.json')
    defs=lib['endpoint_definitions'];profiles=lib['disease_endpoint_profiles']
    cross={}
    for r in data['indications']:
        k=r['id'];p={'cervical-cancer':'oncology','gastric-gej':'oncology','nsclc':'oncology','obesity':'glp1','t2d':'glp1'}.get(k,k)
        cross[r['disease_id']]=dict(legacy=k,profile=p if p in profiles else None)
    reverse={k:[]for k in defs}
    for p,r in profiles.items():
        for k in dict.fromkeys(r['core']+r['metrics']):reverse[k].append(p)
    assert len(reverse)>=101
    for k,i in zip(['ad','alzheimers','uc','urothelial'],['atopic-dermatitis','alzheimer-disease','ulcerative-colitis','urothelial-carcinoma']):assert cross[i]['legacy']==k
    write('crosswalk',dict(diseases=cross,endpoints=reverse))
    def count(rows,m,brands):
        return sum(m in (r.get('asset_ids')or r.get('molecule_ids')or[r.get('molecule_id')]) or r.get('product_id')in brands for r in rows)
    rows=[]
    for m,x in idx.items():
        ts=set(x['trials']);cards=assets[m]
        if cards:
            x['versions']=[r['id'] for r in cards]
            x['supplement']=[r['id'] for r in cards if r['t'] not in ts]
        reg={t for t in ts if studies[t]['registry_ids']}
        new={c['t']for c in cards}
        online={t for t in ts if any(posted.get(k)for k in studies[t]['registry_ids'])}
        old=ts&values.keys()
        known=online|new|old
        fields={k:sum(any(r.get(k)!=None for r in values[t])for t in old)for k in ['cutoff','followup_months','estimand','imputation','discontinuation','formal_test','p_value','analysis_n','denominator','version']}
        pending=sorted(k for t in online-(old|new) for k in studies[t]['registry_ids'] if posted.get(k))
        row=dict(id=m,pending=pending,core=m in core,registeredBefore=len(reg),registered=len(reg|new),posted=len(online),resultBefore=len(old),result=len(known),structured=len(old|new),gap=len(known-(old|new)),cards=cards,fields=fields,
                 terminated=sum(studies[t].get('status')in ['TERMINATED','WITHDRAWN','SUSPENDED'] for t in ts))
        for k in 'regulatory_events product_sales commercial_rights licensing_deals patent_exclusivity utilization_pricing catalysts'.split():
            row[k]=count(data[k]+extra.get({'commercial_rights':'rights','licensing_deals':'deals'}.get(k,''),[]),m,x['brands'])
        rows.append(row)
    write('depth',dict(rows=rows,checked='2026-12-14',lookups=len(posted),posted=sum(map(bool,posted.values())),old=len(values),after=len(values.keys()|{c['t'] for cards in assets.values() for c in cards})))
