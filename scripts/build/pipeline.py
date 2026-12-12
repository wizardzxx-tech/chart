"""Map shared disclosure signals to research owners without copying review tasks."""
from collections import Counter
from build.reliability import LAG
from hashlib import sha256
from datetime import datetime
import json
import yaml

ISSUERS = set("""
pharmacy.stores pharmacy.efficiency pharmacy.segments pharmacy.ccc pharmacy.equity
blood.national blood.company blood.events blood.recombinant blood.ccc blood.equity
vax.doses vax.ccc vax.overseas-ccc vax.equity
eye.network eye.operations eye.ccc eye.overseas-ccc eye.equity
api.focus biosimilars.market biosimilars.cxo insulin.operating insulin.equity ivd.company-scope
""".split())
SHARED = {
    **{'insurance.'+k:'insurance.fund' for k in ('channels','inpatient','drg','procurement')},
    'blood.albumin':'blood.lot-release', 'ivd.service-prices':'ivd.policy-provinces',
    'ivd.reagent-vbp':'ivd.policy-qinghai', 'biosimilars.uptake':'cms.partb-values',
    'insulin.partd':'cms.partd-values', 'innovative.immunology-evidence':'innovative.immunology-trial-versions',
    'innovative.alzheimers-evidence':'innovative.alzheimers-trial-versions',
    'innovative.public-research':'innovative.trial-versions'
}
SUCCESS={'no_new','unchanged','records','pending_revision','unpublished'}


def pool(ds,topic,companies):
    if ds not in ISSUERS:
        return None
    topics={topic} if topic!='ivd-icl' else {'ivd','icl'}
    markets={'HK','US'} if ds.endswith('overseas-ccc') else {'BJ','SH','SZ'} if ds.endswith('.ccc') else None
    return {c['ticker'] for c in companies if topics.intersection(c['topics'])
            and (not markets or c['market'] in markets)}


def inspect(source, tickers, now):
    checks=source.get('subtasks',[])
    attempted={c['id'] for c in checks if c.get('attempted') and c['status'] in SUCCESS}
    scope=tickers if tickers is not None else {c['id'] for c in checks}
    n=len(scope & attempted) if scope else int(tickers is None and not checks and
        source.get('last_source_success')==source.get('last_checked') and source.get('status') in
        ('No new data','Pending review','Updated'))
    total=len(scope) or 1
    date=source.get('last_checked')
    if not date or not 0 <= (datetime.fromisoformat(now)-datetime.fromisoformat(date)).days <= {
            'daily':3,'weekly':10,'monthly':40}.get(source['check_frequency'],0):
        return 'stale',0,total
    return ('full' if n==total else 'partial' if n else 'failed'),n,total


def build(root,dest,state,tasks):
    specs={r['dataset_id']:r for r in yaml.safe_load((root/'config/dataset_registry.yaml').read_text())['datasets']}
    states={r['dataset_id']:r for r in state['datasets']}
    companies=json.loads((root/'config/company_registry.json').read_text())['companies']
    assert set(states)==set(specs) and (ISSUERS|set(SHARED))<=set(states)
    receipts={}
    for p in (root/'logs/reviewed').glob('*.json'):
        ds=json.loads(p.read_bytes()).get('dataset_id')
        receipts.setdefault(ds,[]).append(str(p.relative_to(root)))
    events={}
    for logfile in sorted((root/'logs').glob('checks-*.jsonl')):
        for line in logfile.open(encoding='utf-8'):
            event=json.loads(line)
            if event['dataset_id'] in states and event['time']==states[event['dataset_id']].get('last_checked'):
                files=event.get('source_files',[])
                events[event['dataset_id']]=dict(log=str(logfile.relative_to(root)),time=event['time'],
                    sha256=sha256(line.encode()).hexdigest(),files=len(files))
    rows=[]
    for ds,s in states.items():
        sp=specs[ds]
        direct=s['monitoring_enabled']
        target=ds if direct else 'filings.exchange-notices' if ds in ISSUERS else SHARED.get(ds)
        tickers=pool(ds,s['topic'],companies)
        source=states.get(target)
        status,ok,total=inspect(source,tickers,state['generated_at']) if source else ('manual',0,0)
        related=[k for k,t in tasks.items() if t['dataset_id']==target and t['status']=='open'
                 and (tickers is None or t['title'].split(' ')[0] in tickers)]
        kind='direct' if direct else 'shared' if target else 'manual'
        watch=dict(mode=kind,source=target,status=status,ok=ok,total=total,candidates=len(related),
                   checked=source.get('last_checked') if source else None)
        s['watch']=watch
        path=sp.get('local_data_path')
        stored=bool(path and (dest/path).is_file() and (dest/path).stat().st_size>0)
        trace=dict(check_receipt=events.get(target),dataset_id=ds,label=s['label'],topic=s['topic'],section=s['section'],
            source_url=source['source_url'] if source else sp['source_url'],frequency=source['check_frequency'] if source else None,
            signal=watch,issuers=sorted(tickers or []),tasks=related,review_receipts=receipts.get(ds,[]),
            review='manual' if sp['review_required'] else 'validator',validation=sp['validation_rules'],
            extraction=s.get('last_extracted') if ds!='cms.catalog' else None,
            accepted_update=s.get('last_success'),file=path,sha256=sha256((dest/path).read_bytes()).hexdigest() if stored else None,
            binding=s['frontend_binding'],applied=s.get('chart_applied_at'),period=s['latest_data_period'],
            expected=s.get('expected_release_date'),basis=s.get('release_date_basis'),official_release=None,
            historical_estimate=None,grace_days=LAG.get(s['data_frequency']) if s.get('expected_release_date') else None,
            reason=s.get('blocker_reason'),next_action='核对来源与定义后手工更新' if not target else
            '共享披露线索，人工核对字段与范围' if not direct else '核对公告和原表' if sp['review_required'] else '字段校验，修订隔离')
        rows.append(trace)
    counts=Counter()
    for r in rows:
        w=r['signal']
        for label,flag in dict(direct=w['mode']=='direct',shared=w['mode']=='shared',full=w['status']=='full',
                partial=w['status']=='partial',extraction=r['extraction'],receipted=r['review_receipts'],
                stored=r['sha256'],updated=r['accepted_update'],chart=r['binding']=='chart_applied',
                validator=r['review']=='validator',editorial=r['review']=='manual').items():
            counts[label]+=int(bool(flag))
    payload=dict(as_of=state['generated_at'],counts=counts,datasets=rows)
    (dest/'v2/update-center/pipeline.json').write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':'))+'\n')
