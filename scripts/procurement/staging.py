"""Offline extraction and review queue. Never publishes from discovery alone."""
from pathlib import Path
import json,hashlib,re,sys,collections
from bs4 import BeautifulSoup
from procurement.awards import stage,category,purpose,compact,field,yuan
from procurement.backfill import listing,SITES,KEY,EXCLUDE,Store

def table_rows(t):
    return [[compact(c.get_text(strip=True)) for c in tr.find_all(['td','th'],recursive=False)]
            for tr in t.select('tr') if tr.find_parent('table')==t]

def hefei(doc):
    for block in doc.select('[data-id="tab-002002004"] .ewb-info-main'):
        stamp=block.find_previous_sibling('input',class_='002002004infodate')
        if not stamp:continue
        date=stamp['value'][:10]
        s=compact(block.get_text(strip=True))
        project=field('一、项目编号:([^:]{4,50}?)二、',s)
        title=field('二、项目名称:(.{2,150}?)三、',s)
        buyer=field('采购人信息[.:、]?名称:(.{2,65}?)地址:',s)
        if not all([project,title,buyer]) or re.search('更正公告|结果变更|重新评审|取消中标',s):continue
        segment=field('三、(.+?)四、主要标的',s)
        default=field('第(\\d+)包',s.split('一、项目编号')[0]) or '未列包号'
        parts=re.split(r'第(\d+)包:?供应商名称:',segment)
        pairs=list(zip(parts[1::2],parts[2::2])) if len(parts)>1 else [(default,segment.partition('供应商名称:')[2])]
        winners={}
        for lot,part in pairs:
            supplier=field(r'^(.{2,60}?)供应商地址',part)
            amount=field(r'金额:[^\d]{0,45}([\d,.]+万?)元',part)
            if supplier and amount:winners[lot]=(supplier,yuan(amount))
        for table in block.select('table'):
            records=table_rows(table)
            if len(records)<2:continue
            h=records[0]
            if not {'名称','品牌','规格型号','数量'}.issubset(h) or not any(i.startswith('单价') for i in h):continue
            prev=''.join(reversed([compact(i) for i in table.find_all_previous(string=True,limit=25)]))
            lot=field(r'第(\d+)包:?$',prev) or default
            if lot not in winners:continue
            supplier,total=winners[lot]
            for j,row in enumerate(records[1:],1):
                if len(row)!=len(h):continue
                data=dict(zip(h,row)); item=data['名称']
                q=re.fullmatch(r'(\d+)(?:\.0+)?(台|套|个|根|支|条|部)?',data['数量'])
                price=yuan(row[next(i for i,k in enumerate(h) if k.startswith('单价'))])
                if not q or not price or not total:continue
                yield dict(date=date,project=project,projectName=title,buyer=buyer,lot=lot,
                     lineId=data.get('序号') or str(j),item=item,brand=data['品牌'],model=data['规格型号'],
                     qty=int(q[1]),unit=q[2],unitPrice=price,amount=total,supplier=supplier,
                     bundle=len(records)>2 or price*int(q[1])!=total,
                     locator='中标结果页签 · 三、四 · '+lot+' / '+str(j))

def huaian(doc):
    s=compact(doc.get_text(strip=True))
    date=field(r'信息时间:(20\d\d-\d\d-\d\d)',s)
    project=field('一、项目编号:([^:]{4,55}?)二、',s)
    title=field('二、项目名称:(.{2,120}?)三、',s)
    buyer=field('采购人信息.{0,70}?单位名称:(.{2,65}?)单位地址:',s)
    if not all([date,project,title,buyer]):return
    winners={}
    for table in doc.select('table'):
        rows=table_rows(table)
        context=compact(''.join(reversed(list(table.find_all_previous(string=True,limit=25)))))
        lot=field(r'采购包(\d+)[^包]{0,35}$',context)
        if not lot or len(rows)<2:continue
        if '供应商名称' in rows[0] and '中标/成交金额' in rows[0] and len(rows)==2:
            d=dict(zip(*rows));winners[lot]=(d['供应商名称'],yuan(d.get('中标/成交金额','')))
        if lot not in winners:continue
        supplier,total=winners[lot]
        h=next((x for x in rows if '分项单价'in x and '分项总价'in x and '产品名称'in x),None)
        if not h or not total:continue
        for row in rows:
            if len(h)!=len(row):continue
            d=dict(zip(h,row))
            q=re.fullmatch(r'(\d+)(台|套|条|支)',d['数量'])
            price=yuan(d['分项单价']);line=yuan(d['分项总价'])
            if not q or not price or not line or line!=int(q[1])*price:continue
            yield dict(date=date,project=project,projectName=title,buyer=buyer,lot=lot,
               lineId=row[0],item=d['产品名称'],brand=d['品牌'],model=d['规格型号'],qty=int(q[1]),
               unit=q[2],unitPrice=price,amount=total,supplier=supplier,reportedLineAmount=line,
               manufacturer=d.get('制造商名称'),manufacturePlace=d.get('产地'),bundle=line!=total,locator='四、投标分项报价表 '+lot+' / '+row[0])

def yueyang(doc):
    s=compact(doc.get_text(strip=True))
    date=field(r'信息时间:(20\d\d-\d\d-\d\d)',s)
    buyer=field('采购人信息名称:(.{2,65}?)地址:',s)
    project=field('采购项目编号:(.{4,60}?)2、',s)
    title=field('采购项目名称:(.{2,125}?)3、',s)
    if not all([project,title,date,buyer]):return
    if s.count('中标供应商名称:')!=1:return
    supplier=field('中标供应商名称:(.{2,60}?)供应商地址',s)
    total=yuan(field(r'中标\(成交金额\):([0-9,.]+)元',s)) or yuan(field('(?:成交|中标)(?:\\(成交\\))?金额(?:\\(元\\))?:([0-9,.]+)元',s))
    lot=field('包(\\d+)',s.split('当前位置')[0])or field('包名称:包(\\d+)',s) or '未列包号'
    if not supplier or not total:return
    for t in doc.select('table'):
        rows=table_rows(t)
        if not rows or rows[0]!=['名称','品牌','规格型号','数量','单价']:continue
        for n,row in enumerate(rows[1:],1):
            if len(row)!=5:continue
            name,brand,model,q,p=row
            m=re.fullmatch(r'(\d+)(台|套|条|支)?',q)
            if m and yuan(p):
                yield dict(date=date,project=project,projectName=title,buyer=buyer,lot=lot,lineId=str(n),
                    item=name,brand=brand,model=model,qty=int(m[1]),unit=m[2],unitPrice=yuan(p),amount=total,supplier=supplier,
                    bundle=len(rows)>2 or int(m[1])*yuan(p)!=total,locator='四、主要标的信息 · 货物类 '+str(n))

def candidates(src,e,body):
    if hashlib.sha256(body).hexdigest()!=e['sha']:raise ValueError('cache digest mismatch')
    if src in ('xy-amend','xy-accept','sc-amend','zb','wf'):return  # evidence only
    if src in ('sc','lyg','yz','sz','ny','xy'):
        from procurement.regional import regional
        rows=regional(src,body)
    elif src=='yy':rows=yueyang(BeautifulSoup(body.decode('gb18030','replace'),'html.parser'))
    elif src in ('ha','hf'):
        parser=hefei if src=='hf' else huaian
        rows=parser(BeautifulSoup(body,'html.parser'))
    else:rows=stage(e['url'],body,e['at'])
    for r in rows:
        cat=r.get('category') or category(compact(r['item']).strip('▲★'))
        if not cat:continue
        x=dict(region=SITES[src][0],city=dict(hf='合肥',yy='岳阳',tl='铜陵',np='南平',ha='淮安',hh='怀化').get(src),
               grade=None,category=cat,stage='中标',revision=1,sourceType='政府网站原文',url=e['url'],sha256=e['sha'],
               firstSeen=e['at'],checked=e['at'],mode='更新' if '设备更新' in r['projectName'] else '未披露')
        x.update(r)
        if re.search('发光|生化|检验流水|血球|凝血|多因子|科研|QUICKPLEX',r['item']+str(r.get('model')),re.I):
            use=purpose(r['item'],r.get('model'),r['buyer']+' '+r['projectName'])
            x.update(purpose=use,rawCategory=cat)
            if use!='临床诊断设备':
                x['category']='科研检测设备' if use.startswith(('药品','科研')) else use
                if use=='用途待核':x['holdForReview']=True
        if src=='tl' and x['lot']=='未列包号':
            mark=field(r'第([一二三四五六七八九]|[0-9]+)包',x['projectName'])
            if mark:x['lot']=mark if mark.isdigit() else str('一二三四五六七八九'.index(mark)+1)
        key='|'.join(str(x[i])for i in ('sha256','project','lot','lineId','model'))
        x['recordId']='award-'+hashlib.sha256(key.encode()).hexdigest()[:20]
        yield x

def review(cache):
    results={};data={};queue=[]
    for folder in sorted(cache.iterdir()):
        src=folder.name
        if src not in SITES:continue
        entries=Store(folder,src).cache.values();memo={}
        all_urls={};pages=[];notices=[];parsed=set();lots=set();cats=collections.Counter()
        for e in entries:
            if not e['ok']:
                queue.append([src,e['url'],e['error']]);continue
            body=(folder/e['sha']).read_bytes()
            if e['kind']=='index':
                try:items=listing(src,e['url'],body)
                except (IndexError,ValueError,KeyError):
                    queue.append([src,e['url'],'目录结构不匹配或无记录字段']);continue
                if items:pages.append(e['url'])
                all_urls.update(items);continue
            if e['kind']!='notice':continue
            notices.append(e['url'])
            if re.search('更正|废标|终止|变更|合同公告',e.get('title')or'') or e.get('changed'):
                queue.append([src,e['url'],'状态或版本变动']);continue
            try:
                if e['sha'] not in memo:memo[e['sha']]=list(candidates(src,e,body))
                rows=memo[e['sha']]
            except (IndexError,KeyError,ValueError,TypeError) as exc:
                queue.append([src,e['url'],'无法解析 '+str(exc)[:80]]);continue
            if not rows:queue.append([src,e['url'],'无可解析目标分项'])
            for r in rows:
                parsed.add(e['url']);lots.add((r['project'],r['lot']));cats[r['category']]+=1
                data.setdefault(r['recordId'],r)
        results[src]=dict(region=SITES[src][0],pages=len(pages),found=len(all_urls),
            hits=sum(bool(KEY.search(t) and not EXCLUDE.search(t)) for t in all_urls.values()),retrieved=len(notices),
            parsed=len(parsed),lots=len(lots),lines=sum(cats.values()),categories=cats)
    for name,obj in [('funnel',results),('queue',queue),('staged',data)]:
        (cache.parent/(name+'.json')).write_text(json.dumps(obj,ensure_ascii=False,indent=1))
    print(results)

if __name__=='__main__':review(Path(sys.argv[1]))
