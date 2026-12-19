"""Versioned public-source receipts. No implicit right to mirror documents."""
import json
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlsplit
import os


def archive(url, body, stamp):
    external = os.getenv('CHART_EVIDENCE_ROOT')
    if not external or urlsplit(url).hostname!='api.fda.gov' or urlsplit(url).path!='/drug/drugsfda.json':
        return False
    dest=Path(external).resolve()
    if dest.is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError('Evidence archive must be outside the checkout')
    if len(body)>12_000_000 or not json.loads(body).get('results'):
        return False
    path=dest/stamp[:2]/stamp
    path.parent.mkdir(parents=True,exist_ok=True)
    try:
        with path.open('xb') as f:
            f.write(body)
    except FileExistsError:
        pass
    if sha256(path.read_bytes()).hexdigest()!=stamp:
        raise ValueError('Evidence digest mismatch')
    return True


def policy_review(root,tasks,now):
    receipts=json.loads((root/'config/sources62.json').read_text())
    r=next(x for x in receipts['policies'] if x['province']=='湖南')
    url=r['document']['url']
    files=sorted([dict(url=f['url'],sha256=f['sha256']) for f in r['files']],key=lambda f:f['url'])
    checksum=sha256(json.dumps(files,sort_keys=True).encode()).hexdigest()
    ds='ivd.policy-provinces'
    key=sha256((ds+'/'+url+'/'+checksum).encode()).hexdigest()[:24]
    day=r['document']['published']
    tasks.setdefault(key,dict(dataset_id=ds,topic='ivd-icl',first_seen=now,status='open',
        title='湖南 · 关于规范检验类医疗服务价格项目的公示',url=url,period=day,published=day,
        dataset_checksum=checksum,attachments=files,revision=False,indicators='公示稿，待核价格基准、层级、映射和正式文件'))


def publish(root,site,state):
    data=json.loads((root/'config/sources62.json').read_text())
    rows=data['policies']
    prices=json.loads((root/'v2/ivd-icl/public-data/service-prices.json').read_text())
    latest={r['province']:r for r in prices['regions'] if r['id'].endswith('-202612')}
    for r in rows:
        region=latest.get(r['province'])
        if region and region.get('sha256'):
            r['prior_snapshot']=r.copy()
            docs=[region,region.get('mapping'),region.get('retired')]
            r.update(policy=region['status'],effective=region.get('effective'),attachment='原表哈希一致',
                rows=len(region['records']),document=dict(url=region['source'],http=200,published=region['published']),
                files=[dict(url=d['file'],sha256=d['sha256']) for d in docs if d and d.get('sha256')])
        elif r['province']=='广东' and not r.get('policy'):
            r.update(policy='征求意见公示',attachment='附件待核',document=dict(
                url='https://hsa.gd.gov.cn/hdjlpt/yjzj/answer/54681',http=200,published='2026-12-10'))
    assert len({r['province'] for r in rows})==len(rows)==31
    for r in rows:
        if r.get('effective') and r['policy']!='正式公布':
            raise ValueError('Draft with effective date')
    item=next(x for x in state['datasets'] if x['dataset_id']=='ivd.policy-provinces')
    evidence={r['province']:r for r in rows}
    for p in item['province_coverage']:
        r=evidence[p['province']]
        if r['policy']:
            p.update(policy=r['policy']+' · '+r['attachment']+' · '+str(r['rows'])+' 行'+
                (' · '+r['effective']+' 执行' if r['effective'] else ''),
                document=r['document']['url'] if r['document']['http']==200 else None)
    item['policy_summary']=dict(discovered=sum(bool(r['policy']) for r in rows),
        stored=sum(bool(r['rows']) for r in rows),official=sum(r['policy']=='正式公布' for r in rows),
        verified=sum(r['attachment']=='原表哈希一致' for r in rows))
    (site/'v2/update-center/evidence.json').write_text(json.dumps(data,ensure_ascii=False)+'\n')
