"""Pair Hunan's historical fee references, never infer a change across methods."""
from pathlib import Path
import hashlib,json,sys
from openpyxl import load_workbook
from ivd_policy import TARGET

def build(old,mapping):
    path=TARGET/'service-prices.json'
    data=json.loads(path.read_text())
    hn=next(x for x in data['regions'] if x['id']=='hn-202612')
    def read(name,p):
        assert hashlib.sha256(Path(p).read_bytes()).hexdigest()==hn[name]['sha256']
        sheet=load_workbook(p,read_only=True,data_only=True).worksheets[0]
        return enumerate(sheet.iter_rows(max_col=18,values_only=True),1)
    fees={}
    for i,row in read('retired',old):
        if i>3 and row[4] and isinstance(row[10],(int,float)):
            fees.setdefault(row[4:11],[]).append((i,row[11]))
    by={x['code']:x for x in hn['records']}
    codes={code for basket in data['baskets'] for code,n in basket['lines']}
    for x in by.values():
        x.pop('legacy',None)
    code=None
    for i,row in read('mapping',mapping):
        if row[1]:
            code=row[1]
        matches=fees.get(row[11:18],[])
        if code not in codes or len(matches)!=1:
            continue
        j,doc=matches[0]
        by[code].setdefault('legacy',[]).append(dict(code=str(row[11]),item=row[12],scope=row[13],excluded=row[14],
            unit=row[15],terms=row[16],price=row[17],document=doc,mapping_row=i,retired_row=j))
    assert any(k['code']=='250310001' and k['price']==15 for k in by['012205001740000']['legacy'])
    print(len(codes),sum('legacy'in r for r in by.values()),sum(len(r.get('legacy',[]))for r in by.values()))
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')

if __name__=='__main__':
    build(*sys.argv[1:])
