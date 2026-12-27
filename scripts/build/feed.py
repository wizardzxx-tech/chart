"""Project approved changes and original policy notices, never check outcomes."""
from datetime import datetime
from zoneinfo import ZoneInfo
import json
import re


def local_day(stamp):
    return datetime.fromisoformat(stamp.replace('Z','+00:00')).astimezone(ZoneInfo('Asia/Shanghai')).date().isoformat()


def additions(ds, old, new):
    if not ds.endswith(('trial-versions','fda-actions')) and ds!='nbs.pharma-manufacturing':
        return []
    def key(r):
        if ds.endswith('trial-versions'):
            return r['item']['id']
        if ds.endswith('fda-actions'):
            from research.governance import action_id
            return action_id(r['id'])
        return r['id']
    seen={key(r) for r in old}
    result=[]
    for r in sorted(new,key=lambda r:r['period'],reverse=True):
        if key(r) not in seen:
            seen.add(key(r))
            result.append(r['id'])
    return result


def build(root,site,tasks):
    def read(p):
        return json.loads(p.read_bytes())
    base=site/'v2/innovative-drugs/data'
    def index(name):
        doc=read(base/(name+'.json'))
        return {x['id']:x for part in doc.get('parts',[name+'.json']) for x in read(base/part)['records']}
    indications=index('indications')
    molecules=index('molecules')
    sources=index('sources')
    groups=read(root/'config/feed-replay.json')
    items={}
    def emit(key,at,day,cat,topic,title,detail,url,kind='新增',basis='披露',**extra):
        if not day or not url.startswith(('https://','http://')):
            return
        datetime.strptime(day,'%Y-%m-%d')
        items.setdefault(key,dict(id=key,ingested=local_day(at),event=day,basis=basis,category=cat,
            kind=kind,topic=topic,title=title,detail=detail,url=url,**extra))
    doc=read(root/'config/zhifei-20261221.json')
    emit('distribution/'+doc['ticker']+'/'+doc['document'],doc['ingested'],doc['day'],'商业化','vaccines',
         doc['title'],doc['detail'],doc['source'],company=doc['company'],basis='公告日',
         proof=doc['document'],source_sha256=doc['sha256'],pages=doc['pages'],event_type='经销协议终止')
    for key,t in tasks.items():
        if t['dataset_id']=='ivd.policy-provinces' and t.get('attachments') and '检验' in t['title'] and not t.get('revision'):
            emit('policy/'+t['url'],t['first_seen'],t['published'],'政策','ivd-icl',t['title'],
                 f"发现 {len(t['attachments'])} 份附件。仅记录公告，执行日期和价格以正式文件为准。",
                 t['url'],proof=key)
    for p in sorted((root/'logs').glob('checks-*.jsonl')):
        with p.open() as stream:
            for line in stream:
                if '"feed_additions"' not in line and '"revisions"' not in line:
                    continue
                log=json.loads(line)
                ds=log['dataset_id']
                if log.get('feed_additions'):
                    groups.append(dict(dataset=ds,at=log['time'],ids=log['feed_additions'],commit=p.name))
                if ds!='cms.partb-values':
                    continue
                for r in log.get('revisions',[]):
                    if not r.get('evidence'):
                        continue
                    before,after=r['before']['item'],r['after']['item']
                    changes=[f'{label} {before[k]:,} → {after[k]:,}' for k,label in
                        [('spending','支出（美元）'),('claims','申报次数'),('beneficiaries','受益人数')]
                        if before.get(k)!=after.get(k) and None not in (before.get(k),after.get(k))]
                    if changes:
                        emit(ds+'/'+r['after']['id']+'/'+log['time'],log['time'],local_day(log['time']),
                             '历史修订','biosimilars',f"CMS Part B · {after['code']} · {after['period']}",
                             '，'.join(changes),r['after']['source'],'修订','修订核准',
                             previous=r['before']['source'],proof=r['evidence'].get('task_id'))
    companies={r['ticker']:r['name'] for r in read(root/'config/company_registry.json')['companies']}
    metrics={r['id']:r for r in read(site/'v2/update-center/operating-metrics.json')['records']}
    for p in sorted((root/'logs/reviewed').glob('*.json')):
        rr=read(p)
        if rr.get('dataset_id')!='operating.metrics':
            continue
        ids=rr.get('added',[])+[k for k,v in rr.get('diff',{}).items() if v.get('before') is None]
        for k in ids:
            r=metrics.get(k)
            if not r or not r.get('published'):
                continue
            company=companies.get(r['ticker'],r['ticker'])
            emit('ops/'+k,rr['reviewed_at'],r['published'],'公司财报',
                 'ivd-icl' if r['topic'] in ('ivd','icl') else r['topic'],
                 company+' · '+r['label'],f"{r['period']} · {r.get('qualifier') or ''}{r['value']:,} {r['unit']} · {r['scope']}",
                 r['source']+'#page='+str(r['page']),company=company,proof=p.name)
    data={'product_sales':index('product_sales'),'trial_results':index('trial_results')}
    for g in groups:
        ds=g['dataset']
        if ds not in data:
            if not re.fullmatch(r'[a-z0-9.-]+',ds):
                raise ValueError(ds)
            f=next((site/'v2').glob('*/public-data/'+ds+'.json'))
            data[ds]={r['id']:r for r in read(f)['records']}
        for k in g['ids']:
            r=data[ds].get(k)
            if not r:
                continue
            x=r.get('item',r)
            def add(day,cat,topic,title,detail,url=None,**extra):
                emit(ds+'/'+k,g['at'],day,cat,topic,title,detail,url or r['source'],proof=g['commit'],**extra)
            if ds=='nbs.pharma-manufacturing':
                period=r['period'][:4]+' 年 '+r['cumulative_window']
                text=(f"营收 {r['revenue']:,} 亿元，利润 {r['profit']:,} 亿元" if r['kind']=='finance'
                      else f"工业增加值累计同比 {r['value_added_ytd_yoy']}%")
                if 'None' not in text:
                    add(r['published'],'行业数据','dashboard','规上医药制造业 · '+period,text)
            elif ds=='product_sales':
                src=sources[x['source_id']]
                q=x['period']
                end=q[:4]+'-'+['03-31','06-30','09-30','12-31'][int(q[-1])-1]
                brand=x['product_id'].title()
                if x['region']=='world' and x['window']=='quarter' and x['company_id']=='johnson-johnson':
                    add(end,'商业化','innovative-drugs/immunology','强生 · '+brand,
                        f"补录 {q} 全球单季销售额 {x['million']:,} 百万 {x['currency']} · Exhibit 99.2",src['url'],
                        company='强生',drugs=[brand],basis='统计季末')
            elif ds=='trial_results' and k.startswith('NCT04437511/low-tau/amyloid/'):
                src=sources[x['source_id']]
                arm='治疗组' if k.endswith('/active') else '安慰剂组'
                add(src['published'],'临床结果','innovative-drugs/alzheimers','TRAILBLAZER-ALZ 2 · '+arm,
                    f"{x['group']}（n={x['analysis_n']}）· 第 {x['week']} 周 {x['estimand']} {x['value']} {x['unit']}，见图 3A。",
                    src['url'],company='礼来',drugs=['Donanemab'],diseases={'alzheimer-disease':'阿尔茨海默病'})
            elif ds.endswith('trial-versions'):
                drugs=sorted({molecules.get(m,{}).get('name',m) for m in x['molecule_ids']})
                diseases={indications[i]['disease_id']:indications[i]['name'] for i in x['indication_ids'] if i in indications}
                sub='immunology' if 'immunology' in ds else 'beyond-pd1' if 'oncology' in ds else 'alzheimers' if 'alzheimers' in ds else 'glp1'
                add(x['updated'],'临床登记','innovative-drugs/'+sub,x['id']+' · '+(' / '.join(drugs) or x['sponsor']),
                    '首次收录登记 · '+(' / '.join(x['phases']) or '分期未列')+' · '+x['status']+' · '+x['title'],
                    company=x['sponsor'],drugs=drugs,diseases=diseases,basis='登记更新')
            elif ds.endswith('fda-actions'):
                add(r['period'],'监管审批','innovative-drugs',x['brand']+' · '+x['application'],
                    f"FDA 批准 {k.split('/')[1]} {x['submission']} · {x.get('scope') or '未列类别'}。不据此推断适应症扩展。",
                    drugs=[x['brand']],basis='审批')
    curated=read(root/'config/december-readouts.json')
    for s in curated['sources'][:2]:
        glp='TRIUMPH' in s['title']
        emit('readout/'+s['id'],'2026-12-19T23:11:00+08:00',s['published'],'临床结果',
             'innovative-drugs/'+('glp1' if glp else 'alzheimers'),s['title'],
             '80 周头对头，新增总体与有无 T2D 亚组体重变化及安全性。' if glp else '新增开放延长期相对外部自然史队列的 CDR-SB 差值与安全性。',
             s['url'],proof=s['id'],company='礼来' if glp else '卫材',drugs=['Retatrutide','Tirzepatide'] if glp else ['Lecanemab'])
    for r in curated['regulatory_events']:
        s=sources[r['source_id']]
        emit('regulatory/'+r['id'],'2026-12-19T23:11:00+08:00',r['period'],'监管审批','innovative-drugs/glp1',
             r['product_id'].title()+' · '+r['region'],r['scope'],s['url'],proof=s['id'],basis='审批',drugs=[r['product_id'].title()])
    for row in read(root/'config/research-rm61.json'):
        key=row.pop('id')
        if key.startswith('regulatory/') and any('125864' in k for k in items):
            continue
        emit(key,'2026-12-27T10:52:00Z',row.pop('day'),row.pop('category'),**row)
    events=sorted(items.values(),key=lambda r:(r['ingested'],r['event'],r['id']),reverse=True)
    (site/'v2/whats-new/feed.json').write_text(json.dumps(events,ensure_ascii=False,separators=(',',':'))+'\n')
