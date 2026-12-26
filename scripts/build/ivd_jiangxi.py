"""Rebuild the Jiangxi final schedule from three pinned official XLSX files."""
import hashlib
import json
from pathlib import Path
import re
import sys
from openpyxl import load_workbook
from ivd_policy import TARGET, clean, label_group, price

SOURCE = 'https://ybj.jiangxi.gov.cn/jxsylbzj/col/col27600/content/content_2136374784635928576.html'
BASE = 'https://ybj.jiangxi.gov.cn/jxsylbzj/col27600/2136374784635928576/'
FILES = {
    'price': ('E927EAh6.xlsx', '48b62a9808ec58f5f8faf94b7682a2d95937c570bc3d0f9d9c1e3b9396b69da2'),
    'retired': ('KCDbXq91.xlsx', '1213659aa5f653fb91cb01485fb414c59e34f4e1baeec3cb79cd7da733872e56'),
    'mapping': ('1tUS1YsO.xlsx', '7572066e96559c194e78095324652eb7c3253aeaef44695e5ce84624d4831f8b'),
}


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)+'\n')


def build(folder):
    meta, sheets = {}, {}
    for name, (file, digest) in FILES.items():
        path = Path(folder)/file
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('Jiangxi source revision requires review')
        book = load_workbook(path, read_only=True, data_only=True)
        sheet = book.worksheets[0]
        meta[name] = dict(file=BASE+file, source=SOURCE, sha256=digest, sheet=sheet.title)
        sheets[name] = list(sheet.values)
        book.close()
    records = []
    for i, r in enumerate(sheets['price'][4:], 5):
        code, item = r[2], clean(r[3])
        value = price(r[7])
        assert value is not None or r[7] == '市场调节价'
        kind = '主项目' if code.endswith('0000') else next((k for k in ['加收','减收','扩展'] if k in item),'另列收费')
        records.append(dict(code=code, item=item, group=label_group(item,code), unit=clean(r[6]),
                            row=i, kind=kind, prices=[value], price_text=[r[7] if value is None else None],
                            terms=clean(r[8]), payment=clean(r[9])))
    mains = {r['item']:r for r in records if r['kind']=='主项目'}
    assert len(mains)==662 and len(records)==len({r['code'] for r in records})==783
    retired = [dict(row=i,code=clean(r[1]),item=clean(r[2]),scope=clean(r[3]),excluded=clean(r[4]),
                    unit=clean(r[5]),price=price(r[6]),raw_price=clean(r[6]),terms=clean(r[7]))
               for i,r in enumerate(sheets['retired'][3:],4)]
    old = {r['code']:r for r in retired}
    assert len(old)==len(retired)==1180
    mapping = []
    # Merged cells indicate a parent service. Do not carry an old code forward.
    for i,r in enumerate(sheets['mapping'][5:],6):
        if r[1]:
            new = mains[clean(r[1])]
        key = clean(r[10])
        before = old.get(key)
        mapping.append(dict(row=i,code=new['code'],item=new['item'],national_code=clean(r[8]),
                            national_item=clean(r[9]),old_code=key,old_item=clean(r[11]),scope=clean(r[12]),
                            excluded=clean(r[13]),unit=clean(r[14]),terms=clean(r[15]),
                            retired_row=before['row'] if before else None, basis='在昌省直医院 · 参考映射，未认定可比'))
        if (before and before['item']==clean(r[11]) and before['unit']==clean(r[14])
                and before['price'] is not None and re.search(
                    '甲状腺|甲状腺素|三碘|孕酮|泌乳素|睾酮|雌二醇|黄体|卵泡|肝炎|梅毒|艾滋|免疫缺陷|特异性抗原|甲胎蛋白|癌胚|糖类抗原|肌钙|肌红|反应蛋白|降钙素原|血常规|凝血|糖化血红|血糖|肌酐|尿酸|核酸|病理',new['item'])):
            refs = new.setdefault('legacy',[])
            if not any(x['code']==key for x in refs):
                refs.append(dict(**before, mapping_row=i, retired_row=before['row']))
    assert len(mapping)==1507 and len({x['code'] for x in mapping})==662
    target = TARGET/'service-prices.json'
    data = json.loads(target.read_text())
    versions = {r['id']:r for r in data['regions']+data.get('history',[])}
    draft = versions['jx-202610']
    region = dict(id='jx-202612',province='江西',published='2026-12-25',signed='2026-12-17',
                  effective='2027-02-01',transition_end='2027-02-28',status='正式公布',tier=1,**meta['price'],
                  supersedes=draft['id'],document='江西省医保局关于规范整合检验类医疗服务价格项目的通知',
                  basis=['在昌省直医院'],multiplex=[[5,.8],[10,.7],[None,.6]],
                  basket_citation='附件1 第3行第8条 · 同份样本一次操作，普通套餐不适用',records=records)
    if any(r['province']=='江西' and r['id'] not in (draft['id'],region['id']) for r in data['regions']):
        raise ValueError('Unexpected revision')
    for key,rows in [('retired',retired),('mapping',mapping)]:
        asset = 'jx-202612-'+key+'.json'
        region[key] = dict(**meta[key],asset=asset,rows=len(rows))
        write(TARGET/asset,rows)
    data['history'] = [r for r in data['history'] if r['id']!=draft['id']]+[draft]
    data['regions'] = [region if r['province']=='江西' else r for r in data['regions']]
    cover = next(r for r in data['coverage'] if r['province']=='江西')
    cover.update({k:region[k] for k in ('id','source','status','published','effective','file','tier')},
                 prices=783,pairs=0,core_pairs=0,old=True,mapping=True,basket_rules=True)
    write(target,data)


if __name__ == '__main__':
    build(sys.argv[1])
