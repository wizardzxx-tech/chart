"""Derived search projection. Domain IDs stay in the source tables."""
from build.disclosures import research_companies
import json
from collections import defaultdict,Counter
from urllib.parse import quote


def read(path):
    return json.loads(path.read_bytes())


def write(path, data):
    path.parent.mkdir(exist_ok=True,parents=True)
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')


def build(root,site,tasks):
    v=site/'v2'
    data=v/'innovative-drugs/data'
    def records(name):
        doc=read(data/(name+'.json'))
        return doc['records'] if 'records' in doc else [r for part in doc['parts'] for r in read(data/part)['records']]
    assets=v/'search'
    companies=research_companies(read(root/'config/company_registry.json')['companies'])
    aliases=read(root/'config/search-aliases.json')
    company_ids={}
    rows=[]
    def add(kind,key,name,url,words=(),status='已核实',info='',**attrs):
        rows.append(dict(type=kind,id=key,name=name,url=url,tags=list(dict.fromkeys(x for x in words if x and x!=name)),
                         status=status,info=info,**attrs))
    catalog=read(v/'catalog/data.json')
    topics={x['topic']:x['sector'] for x in catalog}
    for topic,name in topics.items():
        add('专题',topic,name,'../'+topic+'/',[topic])
    drugs=records('molecules')
    names={m['id']:m['name'] for m in drugs}
    byname={x['name']:x['ticker'] for x in companies}
    byname.update({s:byname[k] for k,values in aliases.items() if k in byname for s in values})
    extra={}
    for x in records('companies'):
        k=byname.setdefault(x['name'],x['id'])
        company_ids[x['id']]=k
        if k==x['id']:
            extra[k]=x['name']
    for c in companies:
        c['aliases']=aliases.get(c['name'],[])
        t=c['ticker']
        add('公司',t,c['name'],'../catalog/?q='+quote(c['name']),[t,t.split('.')[0],*c['aliases']],
            '名录',' / '.join(c['topics']))
    for k,name in extra.items():
        add('公司',k,name,'?entity=公司:'+k,[k],'研究名录','创新药研究关联')
    write(assets/'companies.json',[{k:c[k] for k in ['ticker','name','topics','aliases','disclosure_url']} for c in companies])
    brands=defaultdict(list)
    for b in records('products'):
        brands[b['molecule_id']].append(b['name'])
    targets={x['id']:x['name'] for x in records('targets')}
    edges=defaultdict(set)
    for e in records('molecule_targets'):
        edges[e['molecule_id']].add(e['target_id'])
    for m in drugs:
        mid=m['id']
        ts=sorted(edges[mid].union(m.get('target_ids',[])))
        cid=company_ids.get(m.get('company_id'))
        add('药物',mid,m['name'],'?entity=药物:'+mid,[mid,*m.get('aliases',[]),*brands[mid],*aliases.get(mid,[])],
            '研究名录',' · '.join(targets.get(i,i) for i in ts),targets=ts,company=cid)
    for k,n in targets.items():
        add('靶点',k,n,'?entity=靶点:'+k,[k,*aliases.get(k,[])],'研究名录')
    diseases={}
    for r in records('indications'):
        k=r['disease_id']
        diseases[r['id']]=k
        ab={'ad':'AD','alzheimers':'AD','urothelial':'UC','uc':'UC'}.get(r['id'])
        add('疾病',k,r['name'],'?entity=疾病:'+k,[k,r['id'],ab], '研究名录',k)
    for k,e in read(v/'innovative-drugs/endpoints/library.json')['endpoint_definitions'].items():
        add('指标','endpoint/'+k,e['abbreviation']+' · '+e['chinese'],'../innovative-drugs/endpoints/#'+k,
            [e['english'],k,e['abbreviation']],info='临床指标知识库')
    for r in catalog:
        unavailable=r['kind']=='unavailable'
        add('指标',r['id'],r['title'],r.get('target') or '../catalog/?q='+quote(r['title']),
            [r.get('ticker'),r.get('company'),r['sector']], '暂无数据' if unavailable else '已核实' if r['kind']=='series' else '数据集',
            ' · '.join(filter(None,[r['sector'],r.get('frequency'),r.get('unit'),r.get('latest')])),ticker=r.get('ticker'))
    for r in records('trials'):
        key=r['id']
        mids=r.get('molecule_ids',[])
        add('临床试验',key,r['title'],'?entity=临床试验:'+quote(key,safe=''),[key,r.get('protocol'),*r.get('registry_ids',[]),*r.get('secondary_ids',[])],
            '已登记',key+' · '+' / '.join(names.get(i,i) for i in mids),drugs=mids,
            diseases=[diseases[i] for i in r.get('indication_ids',[]) if i in diseases])
    for r in read(v/'update-center/evidence.json')['policies']:
        if r['policy']:
            add('政策',r['document']['url'],r['province']+' · 检验收费 · '+r['policy'],'../ivd-icl/#pricing',
                ['检验价格','检验类医疗服务价格项目'], '已核实' if r['effective'] else '待审核', r['attachment'],source=r['document']['url'])
    for key,t in tasks.items():
        if t['status']=='open' and ('policy' in t['dataset_id'] or 'filings.exchange' in t['dataset_id']):
            if not any(r['id']==t['url'] for r in rows):
                add('政策' if 'policy' in t['dataset_id'] else '公告',key,t['title'],t['url'],status='待审核')
    for x in read(v/'whats-new/feed.json'):
        add('研究动态',x['id'],x['title'],'../whats-new/?record='+quote(x['id'],safe=''),[x.get('company'),*x.get('drugs',[])],
            '待审核' if x['category']=='政策' else '已核实',x['event']+' · '+x['category'])
    assert len(rows)==len({(x['type'],x['id']) for x in rows})
    write(assets/'entities.json',rows)
    write(assets/'coverage.json',dict(types=Counter(r['type'] for r in rows),companies=company_ids,
        diseases=diseases,alias_count=sum(bool(c['aliases'])for c in companies)))
