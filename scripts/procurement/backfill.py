"""Manual checkpointed public notice discovery. No credentials or background publishing."""
import argparse, hashlib, json, re, time
from datetime import date,datetime,timezone
from pathlib import Path
from urllib.parse import urljoin,urlsplit
from urllib.robotparser import RobotFileParser
import requests
from bs4 import BeautifulSoup

ROOT=Path(__file__).resolve().parents[2]
FORM={'sc-amend':('002002002','titlenew'),'ny':('002002003','title'),'zj':('002002002','titlenew'),'sc':('002002003','titlenew'),'yt':('003002004','searchtitle')}
REGIONAL={
 'xy-amend':('河南','ggzyjy.xinyang.gov.cn','/jyxx/002002/002002002/','moreinfo.html'),
 'xy-accept':('河南','ggzyjy.xinyang.gov.cn','/jyxx/002002/002002005/','moreinfo.html'),
 'xy':('河南','ggzyjy.xinyang.gov.cn','/jyxx/002002/002002003/','moreinfo.html'),
 'zb':('山东','ggzyjy.zibo.gov.cn','/jyxx/002002/002002004/','gonggongziyuan2.html'),
 'wf':('山东','ggzy.weifang.gov.cn','/wfggzy/jyxx/007002/007002006/','trade.html'),
}
SITES={**{k:v[:2] for k,v in REGIONAL.items()},
 'zj':('浙江','ggzy.zj.gov.cn'),
 'sc-amend':('四川','ggzyjy.sc.gov.cn'),
 'sc':('四川','ggzyjy.sc.gov.cn'),
 'yt':('山东','ggzyjy.yantai.gov.cn'),
 'hb':('安徽','ggzy.huaibei.gov.cn'),
 'jz':('河南','ggzy.jiaozuo.gov.cn'),
 'ny':('河南','ggzyjy.nanyang.gov.cn'),
 'sz':('江苏','ggzy.suzhou.gov.cn'),
 'lyg':('江苏','ggzy.lyg.gov.cn'),
 'yz':('湖南','ggzy.yzcity.gov.cn'),
 'hf':('安徽','ggzy.hefei.gov.cn'),
 'yy':('湖南','ggzy.yueyang.gov.cn'),
 'ha':('江苏','ggzy.huaian.gov.cn'),
 'tl':('安徽','ggzyjyzx.tl.gov.cn'),
 'np':('福建','ggzy.np.gov.cn'),
 'hh':('湖南','ggzy.huaihua.gov.cn'),
 'bx':('辽宁','ggzyjy.benxi.gov.cn'),
 'jl':('吉林','was.jl.gov.cn')}
KEY=re.compile('超声|多普勒|彩超|医疗设备|检验设备|医用设备|设备更新|医疗器械|能力提升|仪器设备|医疗装备|医学影像|放射|诊疗设备|[内胃肠腔]镜|影像设备|监护|急救设备|体层|断层|核磁|磁共振|重症|呼吸机|麻醉|加速器|造影|化学发光|生化分析|核医学|[Dd][Rr]机|血管机|(?<![A-Z])(?:CT|DR|MRI?|DSA|PET|LINAC)(?![A-Z])',re.I)
EXCLUDE=re.compile('维保|保养|保洁|装修|信息系统|教学|试剂采购|耗材采购|空调|运输|硬件|物业|家具|维修服务|网络安全|供电|土建|智慧校园')
def params(n,k):
 return dict(token='',pn=(n-1)*10,rn=10,sdt='',edt='',wd=k,inc_wd='',exc_wd='',fields='title',cnum='001',sort='{"ordernum":"0","webdate":"0","pubinwebdate":"0"}',ssort='title',cl=200,terminal='',condition=[dict(fieldName="categorynum",equal='003002004',isLike=True,likeType=2)],time=None,highlights='',statistics=None,unionCondition=None,accuracy='',noParticiple='0',isBusiness='1')

def catalog(source,n):
    if source in REGIONAL:
        if n>{'zb':10,'wf':6}.get(source,100):return
        _,host,path,start=REGIONAL[source]
        page=n
        yield source,'https://'+host+path+(start if page==1 else f'{page}.html')
    if source in ('lyg','yz'):
        section,first={'lyg':('/lygweb/jyxx/001004/001004002/','tradeInfo.html'),'yz':('/jyxx/003002/003002003/','about-trade.html')}[source]
        yield source,'https://'+SITES[source][1]+section+(first if n==1 else str(n)+'.html')
    if source in ('jz','hb'):
        sec={'jz':'006002/006002004','hb':'002002/002002002'}[source]
        yield source,'https://'+SITES[source][1]+'/jyxx/'+sec+'/'+str(n+1)+'.html'
    if source=='sz':
        yield 'sz','https://ggzy.suzhou.gov.cn/jyxx/003004/003004006/'+f'{n+1}.html'
    if source in FORM:
        for q in (['医用直线加速器','彩色多普勒超声诊断仪','麻醉机采购项目','便携式彩超'] if source=='sc-amend' else ['超声','磁共振','CT','彩超','多普勒','DSA','加速器','内窥镜','麻醉机','呼吸机','监护仪','医疗设备','除颤','生化分析','化学发光','断层','造影','DR','医疗器械','设备更新']):
            yield q,'https://'+SITES[source][1]+'/inteligentsearch/rest/esinteligentsearch/getFullTextDataNew#'+q+':'+str(n)
    if source=='yy':
        for path in ['56143/56146','56131/56134/56242','56131/56134']:
            yield path,'https://ggzy.yueyang.gov.cn/56114/'+path+'/'+('index.htm' if n==1 else f'index_{n-1}.htm')
    if source=='hf':
        yield 'hf','https://ggzy.hefei.gov.cn/jyxx/002002/002002004/'+('moreinfo_jyxxzfcggs.html' if n==1 else f'{n}.html')
    if source in ('tl','ha'):
        for word in ['医院','超声','卫生院','设备更新','医疗设备','医疗器械','监护仪','磁共振','卫生健康','体层','生化分析','直线加速器','CT','内镜']:
            yield word,'https://'+SITES[source][1]+'/inteligentsearch/rest/esinteligentsearch/getFullTextDataNew#'+word+':'+str(n)
    if source=='np':
        for area in ['npztb','gz','pc','sx','sc','jo','wys','yp','zh']:
            for code in (['007003']if area=='sc'else['009003','009004']):
                yield area+code,'https://ggzy.np.gov.cn/'+area+'/zfjzcg/'+code+'/'+('moreinfo.html'if n==1 else f'{n}.html')
    if source=='hh':
        yield 'hh','https://ggzy.huaihua.gov.cn/ggzyjyzx/c116113/'+('list.shtml'if n==1 else f'list_{n}.shtml')
    if source=='bx':
        yield 'bx','https://ggzyjy.benxi.gov.cn/jyxx/003006/003006001/'+('moreinfo.html'if n==1 else f'{n}.html')
    if source=='jl':
        yield 'jl',f"https://was.jl.gov.cn/was5/web/search?channelid=237687&page={n}&prepage=10&searchword=modal<>3 and gtitle<>'' and gtitle<>'null' and tType='政府采购'  and iType='中标公告'  &callback=result"

def listing(src,url,raw):
    if src in ('ha','tl') or src in FORM:
        data=json.loads(raw)
        if src=='yt':data=json.loads(data['content'])
        data=data['result']
        return {urljoin(url,x['linkurl']):x.get('customtitle') or x['title'] for x in data['records'] if x.get('linkurl')}
    if src=='jl':
        text=raw.decode('utf-8')
        feed=json.loads(text[text.index('{'):text.rindex('}')+1])
        return {x['docpuburl'].replace('http://www.jl.gov.cn','https://www.jl.gov.cn'):x['title']for x in feed['datas']}
    doc=BeautifulSoup(raw.decode('gb18030','replace') if src=='yy' else raw,'html.parser')
    d={}
    if src=='zb':
        for cell in doc.select('td.ggtitle[onclick]'):
            m=re.search(r"(/jyxx/002002/002002004/20[0-9]{6}/[a-fA-F0-9-]+[.]html)",cell['onclick'])
            if m:d[urljoin(url,m[1])]=cell.get_text(strip=True)
        return d
    for a in doc.select('a[href]'):
        link=urljoin(url,a['href'])
        if urlsplit(link).netloc!=urlsplit(url).netloc:continue
        if src in REGIONAL and not urlsplit(link).path.startswith(REGIONAL[src][2]):continue
        if src=='yy' and re.search(r'/content_\d+\.html$',link):
            d[link]=a.get('title') or a.get_text(strip=True);continue
        if not re.search(r'/20\d{4,6}/[^/]+\.s?html$',urlsplit(link).path):continue
        d[link]=a.get('title')or' '.join(a.stripped_strings)
    return d

class Store:
    def __init__(self,folder,src):
        self.src=src
        self.folder=folder.resolve()
        if self.folder.is_relative_to(ROOT):raise ValueError('Cache outside repository required')
        self.folder.mkdir(parents=True,exist_ok=True)
        self.db=self.folder/'events.jsonl'
        self.cache={}
        if self.db.exists():
            for line in self.db.read_text().splitlines():
                if line:
                    r=json.loads(line)
                    self.cache[r['url']]=r
        self.session=requests.Session()
        self.session.headers['User-Agent']='HealthcareDataLibrary/1.0 (+https://github.com/wizardzxx-tech/chart)'
        self.rules={};self.failed=set()
        self.hosts={SITES[src][1]}|({'www.jl.gov.cn'}if src=='jl'else set())
    def request(self,u):
        host=urlsplit(u).netloc
        if not u.startswith('https://')or host not in self.hosts:raise ValueError('unapproved domain')
        if host in self.failed:raise ValueError('paused')
        if host not in self.rules:
            r=self.session.get('https://'+host+'/robots.txt',timeout=12,allow_redirects=False)
            if r.status_code not in (200,404):
                self.failed.add(host);raise ValueError('robots unavailable')
            rule=RobotFileParser();rule.parse(r.text.splitlines()if r.status_code==200 else [])
            self.rules[host]=rule
        rule=self.rules[host]
        if not rule.can_fetch(self.session.headers['User-Agent'],u):raise ValueError('robots exclusion')
        for i in range(2):
            time.sleep(max(1,rule.crawl_delay('*')or 0)*(1+i))
            try:
                if (self.src in FORM or self.src in ('tl','ha')) and '#' in u:
                    # Site's public form POST. Fragment only namespaces the local cache.
                    q,n=urlsplit(u).fragment.split(':')
                    data=params(int(n),q)
                    if self.src in FORM:
                        code,field=FORM[self.src]
                        data.update(wd='',pn=(int(n)-1)*12,rn=12,sort='{"webdate":"0"}',condition=[
                            dict(fieldName='categorynum',equal=code,isLike=True,likeType=2),
                            dict(fieldName=field,equal=q,isLike=True,likeType=0)])
                    if self.src=='ny':data.update(wd=q,fields='title;categorynum',condition=data['condition'][:1])
                    if host==SITES['ha'][1]:data['condition'][0]['equal']='001004005'
                    response=self.session.post(u.split('#')[0],json=data,timeout=20,allow_redirects=False,stream=True)
                else:response=self.session.get(u,timeout=(6,18),allow_redirects=False,stream=True)
                with response as r:
                    if r.status_code in [401,403,412,429]:self.failed.add(host)
                    if r.status_code>=500 and not i:continue
                    if r.status_code!=200:raise ValueError('HTTP '+str(r.status_code))
                    b=bytearray()
                    for chunk in r.iter_content(65536):
                        b.extend(chunk)
                        if len(b)>18000000:raise ValueError('size limit')
                    raw=bytes(b)
                    if any(k.encode()in raw for k in ['请输入验证码','请完成验证','访问受限','安全验证后','访问频率过高']):
                        self.failed.add(host);raise ValueError('access restricted')
                    return raw
            except requests.RequestException:
                if i:raise
    def get(self,url,kind,refresh=False,**keys):
        prior=self.cache.get(url,{})
        if not refresh and prior.get('sha')and prior.get('ok'):
            return (self.folder/prior['sha']).read_bytes()
        event=dict(url=url,kind=kind,at=datetime.now(timezone.utc).isoformat(),ok=False,**keys)
        raw=None
        try:
            raw=self.request(url)
            sha=hashlib.sha256(raw).hexdigest()
            (self.folder/sha).write_bytes(raw)
            event.update(sha=sha,ok=True)
            if prior.get('sha') and prior['sha']!=sha:event['changed']=prior['sha']
        except (requests.RequestException,ValueError) as e:event['error']=str(e)[:110]
        with self.db.open('a') as f:f.write(json.dumps(event,ensure_ascii=False)+'\n')
        self.cache[url]=event
        return raw

def run(src,store,start,end,pages,refresh,interval):
    ended=set();seen=set();previous={}
    for n in range(1,pages+1):
        for section,url in catalog(src,n):
            if section in ended:continue
            if SITES[src][1]in store.failed:return
            raw=store.get(url,'index',refresh or n<=interval,section=section,page=n)
            if not raw:ended.add(section);continue
            try:items=listing(src,url,raw)
            except (KeyError,ValueError,IndexError) as e:print(src,section,n,'parse',str(e)[:70]);ended.add(section);continue
            if not items or not set(items)-previous.get(section,set()):
                print(src,section,n,'empty/duplicate');ended.add(section);continue
            previous.setdefault(section,set()).update(items)
            seen.update(items)
            dates=[]
            for u,title in items.items():
                m=re.search(r'/(20\d{4})(\d\d)?/',u)
                dt=m[1]+(m[2]or'01')if m else ''
                if dt:dates.append(dt)
                if dt and (dt[:6]<start[:6] or dt[:6]>end[:6]):continue
                if not (KEY.search(title) or re.search('除颤|血球|凝血分析|血液分析|血细胞|全自动流水线|医疗器具|诊断仪|医共体|医疗卫生|医院.*设备|卫生院.*设备|血管.*X|彩色多谱勒',title)) or EXCLUDE.search(title):continue
                store.get(u,'notice',refresh,section=section,title=title,page=n)
            if dates and max(dates)[:6]<start[:6]:ended.add(section)
            print(src,section,n,len(items),len(seen),min(dates,default=''),len(store.cache),flush=True)
        if len(ended)==len(list(catalog(src,n))):break

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',choices=SITES)
    p.add_argument('folder',type=Path)
    p.add_argument('--start',default='2025-01-01')
    p.add_argument('--end',default=date.today().isoformat())
    p.add_argument('--pages',type=int,default=10)
    p.add_argument('--refresh',action='store_true')
    p.add_argument('--recent',type=int,default=1)
    a=p.parse_args()
    run(a.source,Store(a.folder/a.source,a.source),a.start.replace('-',''),a.end.replace('-',''),a.pages,a.refresh,a.recent)
