"""Local staging only. Review source, lot, later corrections and brand before import."""
import hashlib, re, unicodedata, json, sys
from pathlib import Path
from urllib.parse import urlparse
from bs4 import BeautifulSoup

def compact(s):
    return ''.join(unicodedata.normalize('NFKC',s).split())

def field(p,s):
    m=re.search(p,s)
    return m[1] if m else ''

def yuan(s):
    m=re.fullmatch(r'[￥¥]?([\d.]+)(万|亿)?元?',compact(s).replace(',',''))
    if m:
        return round(float(m[1])*{None:1,'万':10000,'亿':100000000}[m[2]],2)

def purpose(item,model='',context=''):
    t=compact(item+' '+(model or '')+' '+context)
    for pattern,label in [('兽用|动物疫|兽医','兽用设备'),('模拟教学|教学|实训','教学与模拟设备'),
                          ('药品检验|生物制品批签发|药品质量','药品及生物制品质量控制设备'),
                          ('工业检测|工业用','工业检测设备'),('QUICKPLEX|科研|多因子|仅供研究','科研检测设备')]:
        if re.search(pattern,t,re.I):return label
    if re.search('医院|卫生院|临床|卫生健康|血站|保健院|社区卫生',context):return '临床诊断设备'
    return '用途待核'

def equipment_scope(s):
    # Keep negated accessories from triggering a service classification.
    if re.search('(?:不含|不包括|不包含)(?:主机|设备)|仅(?:含|采购)?(?:配件|附件|探头)',s):
        return ''
    return re.sub('(?:不含|不包括|不包含|不带)(?:探头|附件|配件|维保|工作站|软件|维修|耗材)(?:[、和及](?:探头|附件|配件|维保|工作站|软件|维修|耗材))*','',s)


def category(s):
    s=equipment_scope(s)
    if not s:return
    if re.search('QUICKPLEX|多因子.*(?:分析|检测)|科研.*工作站',s,re.I):return '科研检测设备'
    if re.search('发光.*分析|生化分析',s):
        use=purpose(s)
        if use not in ('临床诊断设备','用途待核'):return use
        if '发光'in s and '免疫'not in s:return '用途待核'

    if re.search('DRG|数据库|内镜高频|内镜治疗平台|波谱仪|顺磁共振|光学相干|配件|维修|维保|保养|探头|导管|耗材|租赁|改造|升级|工作站|手柄|内镜清洗|动物|关节镜器械',s):return
    for name,pat in [
        ('PET/CT','PET[-/]?CT'),('PET/MR','PET[-/]?MR'),('CBCT','口腔.*CT|锥形束|CBCT'),
        ('LINAC','直线加速器'),('DSA','DSA|血管造影|血管减影'),('MRI','磁共振|MRI?系统|MRI'),
        ('CT','断层扫描|断层摄影|螺旋CT|^CT|排CT|层CT|X射线计算机'),
        ('DR','数字化?X[线射]|DR系统|^DR(?![A-Za-z])|移动DR'),('内窥镜','内[窥视]?镜|胃镜|肠镜|腹腔镜|支气管镜|膀胱镜|宫腔镜|输尿管镜'),
        ('超声','超声诊断|彩超|超声成像|多普勒超声|超声显像|彩色超声|超声系统'),
        ('麻醉机','麻醉机|麻醉系统|麻醉呼吸机'),('监护仪','监护仪|监护系统'),('呼吸机','呼吸机'),
        ('生化分析仪','生化分析'),('化学发光免疫分析仪','发光(?:免疫)?分析')]:
        if re.search(pat,s,re.I):return name

def stage(url,body,checked):
    doc=BeautifulSoup(body,'html.parser')
    s=compact(' '.join(doc.stripped_strings))
    region={'www.ccgp-shaanxi.gov.cn':'陕西','ggzy.np.gov.cn':'福建','ggzyjy.quanzhou.gov.cn':'福建','ggzyjyzx.tl.gov.cn':'安徽','ggzy.huaihua.gov.cn':'湖南'}.get(urlparse(url).hostname)
    date=field(r'(?:信息时间|发布时间|发布日期):(\d{4}-\d\d-\d\d)',s)
    buyer=field(r'采购(?:单位|人)信息[:、]?(?:1[.、])?名称:([^:]{2,50}?)地址',s)
    project=field(r'一、项目编号:([^:]{2,60}?)二、',s) or field(r'政府采购编号:(.{3,45}?)\d、',s)
    title=field('二、项目名称:(.{2,110}?)(?:开标时间|三、)',s)
    if not all([region,date,buyer,project,title]) or '更正公告【信息' in s or '合同编号:' in s:return
    def make(lot,name,brand,model,q,unit,price,total,supplier,loc):
        cat=category(compact(name))
        if not cat or not price or not total or not brand or not model or not q or float(q)%1:return
        return dict(date=date,region=region,buyer=buyer,grade=None,project=project,lot=lot,
                    category=cat,brand=brand,model=model,qty=int(float(q)),unitPrice=price,amount=total,
                    stage='中标',mode='更新' if '设备更新' in title else '未披露',url=url,sha256=hashlib.sha256(body).hexdigest(),
                    checked=checked,locator=loc,sourceType='政府网站原文',projectName=title,item=name,unit=unit,
                    supplier=supplier,revision=1,firstSeen=checked)
    if region in ('福建','陕西'):
        packages={}
        for a in doc.select('table'):
            rows=[[b.get_text(' ',strip=True) for b in r.find_all(['th','td'],recursive=False)] for r in a.select('tr') if r.find_parent('table')==a]
            if len(rows)<2:continue
            h=[compact(i) for i in rows[0]]
            if h[0:2]==['供应商名称','供应商地址'] and len(rows)==2:
                context=compact(''.join(list(a.find_all_previous(string=True,limit=16))[::-1]))
                lot=field(r'(?:采购包|合同包)(\d+)[^包]{0,105}$',context)
                if lot:packages[lot]=(rows[1][0],yuan(rows[1][next((i for i,v in enumerate(h) if '金额'in v),2)]))
            if not ('品牌' in h and '规格型号'in h and '采购标的'in h):continue
            for row in rows[1:]:
                if len(row)!=len(h):continue
                d=dict(zip(h,row))
                lot=field(r'^(\d+)-',row[0])
                if lot not in packages:continue
                supplier,amount=packages[lot]
                q=compact(d.get('数量',d.get('数量(单位)','')))
                qty=field(r'^([\d.]+)',q)
                unit=d.get('单位',field(r'\((.+)\)',q))
                price=yuan(row[-2])
                if unit in ('批','项') or len(d['规格型号'])>120 or not price or not qty or abs(float(qty)*price-(yuan(row[-1]) or 0))>.001:continue
                r=make(lot,d['采购标的'],d['品牌'],d['规格型号'],qty,unit,price,amount,supplier,'三、采购结果及四、主要标的 '+row[0])
                if r:
                    r['lineId']=row[0]
                    r['reportedLineAmount']=yuan(row[-1])
                    r['bundle']=len(rows)>2
                    yield r
    else:
        supplier=field(r'供应商名称:(.{3,50}?)(?:(?:中标)?(?:\(成交\))?供应商(?:联系)?地址|地址):',s)
        amounts=re.findall(r'(?:中标|成交)(?:\(成交\))?金额:([¥\d,.]+[万亿]?元?)',s)
        if len(amounts)!=1:return
        part=field(r'[四五]、主要标的信息(.{1,1400}?)[五六]、',s)
        items=re.findall(r'名称:([^:]{1,80}?)品牌(?:\(如有\))?:([^:]{1,50}?)(?:规格型号|型号规格|型号):([^:]{1,90}?)数量:(\d+)(?:\()?([台套根条部个]?)\)?单价:([¥\d,.]+[万亿]?元?)',part)
        for j,(name,brand,model,q,unit,price) in enumerate(items):
            r=make(str('一二三四五六七八九'.index(mark)+1) if (mark:=field('([一二三四五六七八九])标段',title)) else '未列包号',name,brand,model,q,unit,yuan(price),yuan(amounts[0]),supplier,'中标信息及主要标的信息 · '+name)
            if r:
                r.update(lineId=str(j+1),bundle=part.count('单价:')>1)
                yield r

if __name__=='__main__':
    root=Path(sys.argv[1])
    for url,r in json.loads((root/'notices.json').read_text()).items():
        if r['kind']!='detail' or r['status']!='received':continue
        if re.search('更正|废标|终止|变更',r.get('title','')):
            print('Review separately:',url,file=sys.stderr)
            continue
        for x in stage(url,(root/'pages'/r['versions'][-1]['sha256']).read_bytes(),r['checked']):
            print(json.dumps(x,ensure_ascii=False))
