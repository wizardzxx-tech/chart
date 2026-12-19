"""Rebuild only the 16 December Shanxi consultation. Inputs are the two official files."""
from pathlib import Path
import json,sys,hashlib
from openpyxl import load_workbook
from ivd_policy import TARGET, label_group, clean

def build(new,old):
    source='https://ybj.shanxi.gov.cn/xxfb/fdzdgknr/tzgg/202612/t20261216_10308446.html'
    def check(file,code,sha):
        if hashlib.sha256(Path(file).read_bytes()).hexdigest()!=sha:
            raise ValueError('Attachment revision requires review')
        return dict(source=source,file=source.rsplit('/',1)[0]+'/P'+code+'.xlsx',sha256=sha)
    price=check(new,'020261218386438720366','af00544e030db9053dfe59cdb5f238a7307f44dd6638c0837a7fb8c8ebaa79c7')
    retired=check(old,'020261217536766387784','a18f38c8e53f2de886c52c4994ed9f202f309b3b7af5add3c6dae8a45e5a5611')
    path=TARGET/'service-prices.json'
    data=json.loads(path.read_text())
    sheet=load_workbook(new,data_only=True).worksheets[0]
    rows=[]
    for i,row in enumerate(sheet.iter_rows(min_row=6,max_row=788,values_only=True),6):
        code,item=row[2],clean(row[4])
        prices=row[8:14]
        assert all(isinstance(v,(float,int)) or v=='未定' for v in prices)
        kind='主项目' if code.endswith('0000') else next((k for k in ['加收','减收','扩展'] if k in item),'另列收费')
        rows.append(dict(code=code,item=item,group=label_group(item,code),unit=clean(row[7]),row=i,
                         kind=kind,prices=[round(v,6) if v!='未定' else None for v in prices],
                         price_text=[v if v=='未定' else None for v in prices],terms=clean(row[14]),payment=clean(row[15])))
    assert len(set(r['code']for r in rows))==783 and sum(r['kind']=='主项目' for r in rows)==662
    info=dict(id='sx-202612',province='山西',published='2026-12-16',effective=None,status='征求意见稿',tier=1,**price)
    region=dict(**info,records=rows,retired=retired,mapping=None,sheet=sheet.title,
        basis=['一类省级','一类市级','二类省市级','二类县级','三类市级','三类县级'],
        multiplex=[[5,.8],[10,.7],[None,.6]],basket_citation='附件1 第789行第8条 · 同一份样本一次操作，普通套餐不适用')
    data['regions']=[r for r in data['regions'] if r['id']!=region['id']]+[region]
    cover={r['province']:r for r in data['coverage']}
    cover['山西'].update(**info,prices=783,pairs=0,core_pairs=0,old=True,mapping=False,basket_rules=True)
    if not cover['山东'].get('file'):
        cover['山东'].update(portal='https://ybj.shandong.gov.cn/',lead=True,source='https://www.iivd.net/article-49237-1.html',
            status='征求意见线索待核 · 转载称 662 主项，反馈截至 12 月 16 日',published='2026-12-08',effective=None)
    if not cover['广东'].get('file'):
        cover['广东'].update(lead=True,source='https://hsa.gd.gov.cn/hdjlpt/yjzj/answer/54681',
            status='征求意见公示 · 正文附件待核',published='2026-12-10',effective=None)
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')

if __name__=='__main__':
    build(*sys.argv[1:])
