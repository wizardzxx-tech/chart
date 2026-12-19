"""Replay the December 2026 IVD filings from hash-pinned official attachments."""
from pathlib import Path
from hashlib import sha256
import json
import re
from openpyxl import load_workbook
from ivd_policy import TARGET, ROOT, clean, label_group


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':'))+'\n')


def js_prices(path):
    import fitz
    with fitz.open(path) as book:
        for page in book:
            lines = sorted({round(d['rect'].y0, 1) for d in page.get_drawings()
                            if d['rect'].width > 400 and d['rect'].height < 2})
            words = page.get_text('words')
            for top, bottom in zip(lines, lines[1:]):
                fields = [[] for _ in range(8)]
                for left,y,right,end,text,*_ in words:
                    if top < (y+end)/2 < bottom:
                        col = sum((left+right)/2 > cut for cut in (78.6,140,212,329,484.4,526.4,564))
                        fields[col].append((round(y,1),left,text))
                cells = [''.join(v for _,_,v in sorted(f)) for f in fields]
                _,code,name,_,_,unit,amount,terms = cells
                if not re.fullmatch(r'\d{15}', code):
                    continue
                # Two wide price labels appear in the same PDF text run as the notes.
                if not amount and terms.startswith('自主定价'):
                    amount, terms = '自主定价', terms[4:]
                if amount.isdigit():
                    amount = int(amount)
                elif amount != '自主定价':
                    raise ValueError((page.number+1, code, amount))
                yield price_row(code, name, unit, [amount], page=page.number+1, terms=terms)


def price_row(code, item, unit, amounts, **extra):
    item = re.sub(r'\s+', '', item)
    if not re.fullmatch(r'\d{15}',code) or not item or not unit:
        raise ValueError((code,item,unit))
    kind = '主项目' if code.endswith('0000') else next(k for k in ['加收','减收','扩展'] if k in item)
    if not all(type(x) in (int,float) or x in ('自主定价','市场调节价') for x in amounts):
        raise ValueError((code,amounts))
    return dict(code=code,item=item,group=label_group(item,code),unit=clean(unit),kind=kind,
                prices=[None if isinstance(x,str) else x for x in amounts],
                price_text=[x if isinstance(x,str) else None for x in amounts], **extra)


def excel_prices(path, xj):
    sheet = load_workbook(path, data_only=True).worksheets[0]
    merged = {(c.row,c.column):sheet.cell(span.min_row,span.min_col).value
              for span in sheet.merged_cells.ranges for row in sheet[span.coord] for c in row}
    for i, row in enumerate(sheet.values, 1):
        if not re.fullmatch(r'\d{15}',clean(row[1])):
            continue
        def field(col):
            return merged.get((i,col),row[col-1])
        yield price_row(row[1],row[2],field(6 if xj else 8),
                        [field(c) for c in ((8,9,10) if xj else (10,11))],
                        row=i,payment=clean(field(12)),terms=clean(field(11 if xj else 9)),
                        **({} if xj else dict(surcharge=clean(row[5]),extension=clean(row[6]))))


def annexes(folder, info, region):
    main = [r for r in region['records'] if r['kind']=='主项目']
    for key,start,count,columns in [
        ('mapping',6,662,'序号 项目名称 加收项 扩展项 计价单位 计价说明 医保项目编码 医保项目名称 卫健委技术规范编码 卫健委技术规范名称'),
        ('retired',5,1124,'序号 原编码 项目名称 项目内涵 除外内容 计价单位 三级 二级 一级 说明 支付类别')]:
        tab = load_workbook(folder/info[key]['path'], data_only=True).worksheets[0]
        fields = columns.split()
        rows = []
        for line,cells in enumerate(tab.iter_rows(min_row=start,max_col=len(fields)),start):
            raw = {k:c.value for k,c in zip(fields,cells)}
            if int(raw['序号'])!=line-start+1:
                raise ValueError((key,line))
            if key=='mapping':
                current = main[line-start]
                if current['item'] != re.sub(r'\s+','',raw['项目名称']):
                    raise ValueError(('unmatched mapping',line))
                raw['指南主项编码'] = current['code']
                raw['原表红字列'] = '、'.join(k for k,c in zip(fields,cells) if c.value and
                    c.font.color and c.font.color.type=='rgb' and c.font.color.rgb.endswith('FF0000'))
            rows.append(dict(row=line,**raw))
        if len(rows)!=count:
            raise ValueError(key)
        filename='xj-202612-'+key+'.json'
        region[key].update(rows=count,asset=filename,sheet=tab.title)
        write(TARGET/filename,rows)


def apply(data, folder):
    manifest = json.loads((ROOT/'config/ivd_prices_202612.json').read_text())
    versions = {r['id']:r for r in data.get('history',[])+data['regions']}
    draft = versions['xj-202611']
    data['history'] = [r for r in data.get('history',[]) if r['id'] != draft['id']] + [draft]
    data['regions'] = [r for r in data['regions'] if r['id'] not in
                       ('xj-202611','xj-202612','js-202612','hn-202612')]
    for n,(key,province,date,basis,note) in enumerate([
        ('xj','新疆','2026-12-17',['三级','二级','一级'],'附件 1 使用说明第 8 条'),
        ('js','江苏','2026-12-15',['统一拟定价格'],'附件 2 第 1 页说明第 4 条'),
        ('hn','湖南','2026-12-10',['在长部省属医疗机构','价格基准'],'附件 1 第 789 行使用说明第 8 条')
    ],1):
        entry=manifest[key]
        files=entry['files']
        meta={}
        for kind,f in files.items():
            if sha256((folder/f['path']).read_bytes()).hexdigest()!=f['sha256']:
                raise ValueError(f['path'])
            meta[kind]=dict(file=f['file'],sha256=f['sha256'],source=entry['source'])
        path=folder/files['price']['path']
        records=list(js_prices(path) if key=='js' else excel_prices(path,key=='xj'))
        if len(records)!=783 or len(set(r['code'] for r in records))!=783 or set(r['code'] for r in records)!=set(r['code'] for r in draft['records']):
            raise ValueError(province+' coding mismatch')
        if key!='js':
            meta['price']['sheet']=load_workbook(path,read_only=True).sheetnames[0]
        region=dict(id=key+'-202612',province=province,tier=1,published=date,basis=basis,records=records,
                    status='正式公布' if key=='xj' else '公示稿',effective='2027-02-01' if key=='xj' else None,
                    multiplex=[[5,.8],[10,.7],[None,.6]],basket_citation=note+' · 同一份样本、一次操作，普通套餐不适用。',
                    mapping=meta.get('mapping'),retired=meta.get('retired'),**meta['price'])
        if key=='xj':
            region.update(document='新医保发〔2026〕37号',supersedes=draft['id'])
            annexes(folder,files,region)
        data['regions'].insert(n,region)
        cover=next(r for r in data['coverage'] if r['province']==province)
        cover.update({k:region[k] for k in ('id','source','status','published','effective','file','tier')},
                     prices=len(records),pairs=0,core_pairs=0,old=bool(region['retired']),
                     mapping=bool(region['mapping']),basket_rules=True)
    data['baseline_date']='2026-12-19'
    return data


if __name__=='__main__':
    import sys
    target=TARGET/'service-prices.json'
    write(target,apply(json.loads(target.read_text()),Path(sys.argv[1])))
