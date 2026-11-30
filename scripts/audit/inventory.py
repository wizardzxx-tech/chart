"""Inventory public routes and normalize real-browser audit rows without assuming a pass."""
from argparse import ArgumentParser
from collections import Counter
import csv
import json
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

from bs4 import BeautifulSoup
import yaml

ORIGIN='https://wizardzxx-tech.github.io/chart/'


def document_inventory(root):
    html={}
    for path in sorted(root.glob('**/index.html')):
        if '__pycache__' in path.parts or not (path.parent == root or path.relative_to(root).parts[0]=='v2'):
            continue
        name=path.parent.relative_to(root).as_posix().strip('.')
        route=(name+'/' if name else '')
        html[route]=BeautifulSoup(path.read_text(),'html.parser')
    return html


def inventory(root, observations, output):
    html=document_inventory(root)
    tests={p['route']:p for p in observations}
    links=set()
    included=set()
    rows=[]
    counts=Counter()
    def put(*args):
        rows.append(args)
        counts[args[1]]+=1
    def internal(route, href):
        endpoint=urlsplit(urljoin(ORIGIN+route,href))
        if endpoint.hostname!='wizardzxx-tech.github.io' or not endpoint.path.startswith('/chart/'):
            return None,None
        dest=unquote(endpoint.path[len('/chart/'):])
        if dest.endswith('/index.html'):
            dest=dest.removesuffix('index.html')
        if dest and '/' not in dest.rsplit('/',1)[-1] and (root/dest).is_dir() and not dest.endswith('/'):
            dest+='/'
        return dest,unquote(endpoint.fragment)
    for route,soup in html.items():
        b=tests.get(route.removeprefix('v2/'),{}) if route.startswith('v2/') else {}
        if b.get('status')==200:
            rendered='Chromium · 已加载'
        elif b:
            rendered='Chromium · 本次访问失败'
        else:
            rendered='静态路由检查'
        px=' / '.join(f'{s["width"]}→{s["actual"]}' for s in b.get('viewports',[]))
        put(route,'页面',route or '根目录跳转',soup.title.get_text(strip=True) if soup.title else '',rendered,px)
        for plot in b.get('plots',[]):
            literal=' / '.join(f'{r["name"] or ""}({r["x"]},{r["y"]})' for r in plot['traces'])
            put(route,'图表',plot['id'] or str(plot['n']),plot['section'],'实测读取轨迹' if literal else '已盘点可视元素',literal[:420] or plot['type'])
        for table in b.get('tables',[]):
            put(route,'表格',table['n'],table['section'],'Chromium · 检查行和表头',f'{table["rows"]} 行 · {table["head"]}')
        review={r['i']:r for r in b.get('operation',[])}
        for item in b.get('controls',[]):
            state=review.get(item['i'],{}).get('outcome','仅盘点')
            put(route,'交互',item['id'] or item['i'],item['section'],state,f'{item["type"]} · {item["label"]}')
        combined=[(a['href'],a.get_text(' ',strip=True)) for a in soup.select('a[href]')]+[(x[0],x[1]) for x in b.get('anchors',[])]
        for href,caption in combined:
            dest,anchor=internal(route,href)
            if not href or href=='#':
                continue
            if dest is None:
                endpoint=urlsplit(href)
                if endpoint.scheme in ('http','https'):
                    ident=(route,href)
                    if ident not in links:
                        put(route,'外部来源',href,caption,'已登记 · 是否逐项复核见报告','')
                        links.add(ident)
                continue
            ident=(route,dest,anchor)
            if ident in links:
                continue
            links.add(ident)
            exists=dest in html or (root/dest).is_file()
            state='可解析' if exists else '目标缺失'
            if dest in html:
                included.add(dest)
                if anchor and html[dest].find(id=anchor) is None:
                    state='静态锚点未见 · 检查动态组件'
            put(route,'导航',dest+(('#'+anchor) if anchor else ''),caption,state,'')
    for spec in yaml.safe_load((root/'config/dataset_registry.yaml').read_text())['datasets']:
        files=[p for p in (spec['local_data_path'],*spec.get('related_paths',[])) if p]
        state='文件存在' if files and all((root/p).exists() for p in files) else '发现型 · 无入库目标' if not files else '文件缺失'
        put(f"v2/{spec['topic']}/",'数据集',spec['dataset_id'],spec.get('label'),state,' / '.join(files) or spec['source_url'])
    if output:
        with output.open('w',encoding='utf-8-sig',newline='') as f:
            writer=csv.writer(f)
            writer.writerow(['路径','对象类型','对象或URL','位置','检查状态','证据或限制'])
            writer.writerows(rows)
    return {'objects':dict(counts),'orphans':[r for r in html if r not in included and r not in ('','v2/')],
            'missing_links':[[r[0],r[2]] for r in rows if r[1]=='导航' and r[4]=='目标缺失'],
            'anchor_candidates':[[r[0],r[2]] for r in rows if r[1]=='导航' and r[4].startswith('静态锚点')],
            'controls':dict(Counter(r[4] for r in rows if r[1]=='交互'))}


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('observations',type=Path)
    parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[2])
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    print(json.dumps(inventory(args.root,json.loads(args.observations.read_text()),args.output),ensure_ascii=False,indent=2))
