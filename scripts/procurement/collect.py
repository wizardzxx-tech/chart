"""Manual public notice discovery. Cache and manifests must stay outside the repository."""
import argparse,hashlib,json,re,time
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import urljoin,urlsplit
from urllib.robotparser import RobotFileParser
import requests
from bs4 import BeautifulSoup

ROOT=Path(__file__).resolve().parents[2]
NP='https://ggzy.np.gov.cn/'
HH='https://ggzy.huaihua.gov.cn/ggzyjyzx/c116113/'
PATTERN=re.compile('医院|卫生院|医疗|诊断|卫生健康|彩超|超声|磁共振|内镜|放射|监护|CT|麻醉|呼吸机|卫生服务|加速器|妇幼保健|血管造影|检测仪|生化分析|化学发光|急救',re.I)

def catalogs():
    for p in ['npztb','gz','pc','sx','sc','jo','wys','yp','zh']:
        for code in (['007003'] if p=='sc' else ['009003','009004']):
            yield [NP+f'{p}/zfjzcg/{code}/'+('moreinfo.html'if n==1 else f'{n}.html')for n in range(1,7)]
    yield [HH+('list.shtml' if n==1 else f'list_{n}.shtml')for n in range(1,35)]

def links(doc,url):
    items={}
    for a in doc.select('a[href]'):
        target=urljoin(url,a['href'])
        if urlsplit(target).netloc!=urlsplit(url).netloc:continue
        if not re.search(r'/20\d{4,6}/[^/]+\.s?html$',target):continue
        items[target]=' '.join(a.stripped_strings)
    return items

def crawl(folder,pages,refresh):
    folder=Path(folder).resolve()
    if folder.is_relative_to(ROOT):raise ValueError('Choose a local working directory outside Git')
    folder.mkdir(exist_ok=True,parents=True)
    raw=folder/'pages'
    raw.mkdir(exist_ok=True)
    manifest=folder/'notices.json'
    ledger=json.loads(manifest.read_text())if manifest.exists()else {}
    session=requests.Session()
    session.headers['User-Agent']='HealthcareDataLibrary/1.0 (+https://github.com/wizardzxx-tech/chart)'
    rules={};blocked=set()
    def get(url,kind):
        parsed=urlsplit(url)
        host=parsed.netloc
        if parsed.scheme!='https' or host not in ('ggzy.np.gov.cn','ggzy.huaihua.gov.cn') or host in blocked:return
        log=ledger.setdefault(url,dict(kind=kind,versions=[]))
        try:
            if host not in rules:
                r=session.get('https://'+host+'/robots.txt',timeout=15,allow_redirects=False)
                if r.status_code!=404 and not (r.status_code==200 and '404 Not Found' not in r.text):
                    blocked.add(host);raise ValueError('robots unavailable')
                robot=RobotFileParser()
                robot.parse(r.text.splitlines() if r.status_code==200 else [])
                rules[host]=robot
            if not rules[host].can_fetch(session.headers['User-Agent'],url):raise ValueError('robots excluded')
            if not refresh and log['versions'] and kind=='detail':
                return BeautifulSoup((raw/log['versions'][-1]['sha256']).read_bytes(),'html.parser')
            time.sleep(1)
            log['checked']=datetime.now(timezone.utc).isoformat()
            r=session.get(url,timeout=18,allow_redirects=False)
            if r.status_code in [401,403,412,429]:blocked.add(host)
            if r.status_code!=200:raise ValueError(f'HTTP {r.status_code}')
            doc=BeautifulSoup(r.content,'html.parser')
            if '验证码' in doc.get_text() or '访问受限' in doc.get_text():blocked.add(host);raise ValueError('access restricted')
            sha=hashlib.sha256(r.content).hexdigest()
            if kind=='detail' and not (doc.select_one('table') or '项目编号' in doc.get_text()):raise ValueError('unrecognized format')
            if not log['versions']or sha!=log['versions'][-1]['sha256']:
                (raw/sha).write_bytes(r.content)
                log['versions'].append(dict(sha256=sha,at=log['checked']))
            log['status']='received'
            return doc
        except (requests.RequestException,ValueError,OSError) as e:
            log['status']=str(e)[:140]
    def save():
        tmp=manifest.with_suffix('.tmp')
        tmp.write_text(json.dumps(ledger,indent=1,ensure_ascii=False))
        tmp.replace(manifest)
    targets={}
    for catalog in catalogs():
        seen=set()
        for url in catalog[:pages]:
            doc=get(url,'index')
            if not doc:break
            items=links(doc,url)
            if not items or set(items)<=seen:
                ledger[url]['status']='missing links or repeated page';break
            ledger[url]['links']=len(items)
            seen.update(items)
            for u,t in items.items():
                if PATTERN.search(t):targets[u]=t
            save()
        print(catalog[0],len(seen),len(targets),flush=True)
    for u,t in targets.items():
        get(u,'detail')
        if u in ledger:ledger[u]['title']=t
        save()
    save()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder')
    parser.add_argument('--pages',type=int,default=1)
    parser.add_argument('--refresh',action='store_true')
    a=parser.parse_args()
    crawl(a.folder,a.pages,a.refresh)
