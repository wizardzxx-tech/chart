"""Parse result sections only. Emit candidates for source and lot review, never budget proxies."""
import re,hashlib
from bs4 import BeautifulSoup
from procurement.awards import category,field,compact,yuan,equipment_scope

def amount(s):
    s=compact(s).replace('人民币','').replace('￥','').replace('¥','').strip()
    value=re.fullmatch(r'([0-9,]+(?:\.\d{1,2})?)(万)?元?(?:/[台套条支个部])?',s)
    return yuan(s.split('/')[0]) if value else None

def classify(item):
    x=equipment_scope(compact(item).strip('▲★*'))
    if re.search('配套耗材|维修|升级|改造|服务|投放|试剂|租赁|以旧换新|维保|附件|配件|专用|清洗|工作站|软件|刀头|辅助|造影剂|导管|招标代理|治疗仪|治疗系统|理疗|超声刀|经颅|血管内|内镜用|骨密度|多普勒血流|碎石|眼科|兽用|教育|教学|消毒|心电图机|内窥镜用|超声炮|高频电刀|模块|光源|手术导航|推车$|磁共振.*线圈|模拟|功能监护|电生理|胎心|实验动物|试验|乳腺|冲击波|注射|高压氧|耗材|^项目|家具|办公|器械包|CT定位|彩超探|无影灯|防护|摄像头|穿刺|训练',x):return
    if re.search('球管|加速管|光学断层|光相干|OCT|SPECT|单光子|放射性核素|配套设备|模体|冷刀|洗消|储存柜|治疗车|转运车|镜头|刨削|灌注泵|手术动力|加压器|磁共振用|复合介入|Angio-CT',x,re.I):return
    if re.search('除颤',x):return '除颤仪'
    if re.search('血细胞分析|血球分析',x):return '血球分析仪'
    if re.search('凝血分析|血凝分析',x):return '凝血分析仪'
    if re.search('检验流水线|生化免疫流水线',x):return '检验流水线'
    if re.search('电子计算机.*断层|计算机体层摄影|X射线.*断层|多排.*CT|螺旋计算机|^CT机',x) and not re.search('口腔|锥形|PET|SPECT',x,re.I):return 'CT'
    if re.search('多普勒.*(超声|诊断)|彩色.*超声|便携.*超声|超声医学影像|超声.*诊断仪',x) and '内镜' not in x:return '超声'
    return category(x)

def cells(t):
    for tr in t.select('tr'):
        if tr.find_parent('table')==t:
            yield [c.get_text(' ',strip=True) for c in tr.find_all(['th','td'],recursive=False)]

def prior(t):
    return compact(''.join(reversed(list(t.find_all_previous(string=True,limit=22)))))[-215:]

def lotid(s,pattern):
    matches=re.findall(pattern,s)
    if not matches:return ''
    n=matches[-1]
    return str('一二三四五六七八九十'.index(n)+1) if n in '一二三四五六七八九十' else n

def items(src,doc,s):
    winners={}
    matches=[]
    for t in doc.select('table'):
        rows=list(cells(t))
        if len(rows)<2:continue
        h=[compact(i)for i in rows[0]]
        if '供应商名称'in h:
            if src in ('ny','xy') and h[0]=='包号':
                for tr in t.find_all('tr'):
                    if tr.find_parent('table')!=t:continue
                    line=tr.find_all('td',recursive=False)
                    if len(line)>=6 and line[5].get_text(strip=True)=='元':
                        lot=line[0].get_text(strip=True)
                        winners[lot]=(line[2].get_text(strip=True),amount(line[4].get_text(strip=True)))
                    elif len(line)==1 and line[0].select_one('table') and winners:
                        sub=list(cells(line[0].select_one('table')))
                        for i,r in enumerate(sub[1:],1):
                            if len(r)==6:matches.append((lot,str(i),*r[1:],None))
                continue
            if len(rows)!=2 or len(rows[1])!=len(h):continue
            total=next((j for j,l in enumerate(h)if re.fullmatch(r'(?:中标|成交)(?:/成交|\(成交\))?金额(?:\(元\))?',l)),None)
            if total is None:continue
            unit=lotid(prior(t),r'(?:采购包|合同包)(\d+)') if src!='yz' else lotid(prior(t),r'第([一二三四五六七八九十0-9]+)包')
            if not unit:unit='未列包号'
            if unit in winners:return
            winners[unit]=(rows[1][h.index('供应商名称')],amount(rows[1][total]))
        if src in ['sc','yz'] and '品牌'in h and '规格型号'in h:
            lot=lotid(prior(t),r'合同包(\d+)') if src=='sc' else lotid(prior(t),r'第([一二三四五六七八九十0-9]+)包')
            lot=lot or '未列包号'
            for i,row in enumerate(rows[1:],1):
                if len(row)!=len(h):continue
                v=dict(zip(h,row))
                def get(p):return next((v[k] for k in h if re.fullmatch(p,k)), '')
                matches.append((lot,str(i),get('采购标的|货物名称|名称'),v['品牌'],v['规格型号'],get('数量(\\(单位\\))?'),get('单价(\\(元\\))?'),get('总价(\\(元\\))?|金额(\\(元\\))?')))
    if src in ('sz','lyg','ha'):
        main=field(r'四、主要标的信息(.+?)五、',s)
        parts=re.split(r'采购包(\d+)[:、]?',main)
        blocks=list(zip(parts[1::2],parts[2::2])) if len(parts)>1 else [(next(iter(winners)),main)] if len(winners)==1 else []
        for lot,info in blocks:
            for i,m in enumerate(re.finditer(r'名称:([^:]{1,95}?)品牌(?:\(如有\))?:([^:]{1,70}?)规格型号:([^:]{1,70}?)数量:([^:]{1,12}?)单价(?:\(元\))?:([¥\d.,]+万?元?)(?:/[台套条个支])?(?=$|名称|备注|采购包|货物类|[;。])',info),1):
                matches.append((lot,str(i),*m.groups(),None))
    for lot,num,name,brand,model,q,price,cost in matches:
        if lot not in winners or '详见附件' in model:continue
        supplier,total=winners[lot]
        qty=re.fullmatch(r'(\d+)(?:\.0+)?(?:\(?([台套条个部支根]|台/套)\)?)?',compact(q))
        if not qty or not int(qty[1]) or not total:continue
        unit_price=amount(price);line=amount(cost or '')
        cat=classify(name)
        if not cat or not unit_price:continue
        yield dict(lot=lot,lineId=lot+'-'+num,item=name,brand=brand,model=model,qty=int(qty[1]),unit=qty[2],unitPrice=unit_price,amount=total,supplier=supplier,category=cat,reportedLineAmount=line,locator='中标结果及主要标的 · 包 '+lot+' 货物行 '+num)

def regional(src,body):
    doc=BeautifulSoup(body,'html.parser')
    s=compact(doc.get_text(' ',strip=True))
    date=field(r'(?:信息时间|发布时间|发布日期):([0-9]{4}-\d\d-\d\d)',s)
    if src=='xy':date=field(r'发稿时间:(20\d\d-\d\d-\d\d)',s)
    buyer=field(r'采购人信息.{0,125}?(?:单位)?名称:(.{2,85}?)(?:单位)?地址:',s)
    project=field(r'一、项目编号:([^:]{3,60}?)二、',s)
    title=field(r'二、项目名称:?(?::)?(.{2,150}?)三、',s)
    if src=='yz':project=field(r'项目编号:(.{3,55}?)委托代理编号',s)
    if src in ('ny','xy'):
        project=field(r'1、采购项目编号:(.{3,60}?)2、',s)
        title=field(r'2、采购项目名称:(.{3,150}?)3、',s)
    if not all([date,buyer,project,title]) or not re.search('中标|成交',s[:420]):return
    if re.search('更正|废标|撤销|结果变更|终止|作废',s[:170]):return
    for x in items(src,doc,s):
        notes=s.split('其他补充事宜')[-1].split('凡对本次')[0] if '其他补充事宜'in s else ''
        if re.search('数量|固化|单价|分项|以附件|为准|实际采购',notes):
            x['reviewNote']='补充说明优先，须人工核对数量、配置及分项，不自动计价'
            x['holdForReview']=True
        yield dict(**x,date=date,buyer=buyer,project=project,projectName=title)
