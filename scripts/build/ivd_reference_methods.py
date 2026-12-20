"""Optional manual replay. Historical methods are context, never automatic pairs."""
import hashlib,json,re,sys
from pathlib import Path
from openpyxl import load_workbook

TARGET=Path(__file__).resolve().parents[2]/'v2/ivd-icl/public-data'
LN='https://ybj.ln.gov.cn/ybj/zfxxgk/fdzdgknr/lzyj/bbmgfxwj/D082B4EA21D54C1BAA897F109012DE50/P020201201538535843706.pdf'
HASH='5f3f74ef82f1e99be9c56f2a0b2c96cc38ad831036c935e83062f9c2ea820e5f'
# Analyst-level analyte links, not a government crosswalk. Never pool methods.
GROUPS={
 250310:{1:174,2:168,4:173,5:172,10:193,11:194,13:195,14:196,30:214,36:209,37:212},
 250306:{8:94,9:94,10:95},250309:{1:49,2:49},
 250403:{4:131,5:130,6:131,7:130,9:130,14:132,19:143,53:165},
 250404:{1:177,2:178,5:181,6:181,11:186}}
CODES={f'{g}{old:03}':('012205' if g<250400 else '012206')+f'{new:05}0000' for g,m in GROUPS.items() for old,new in m.items()}

def build(retired,mapping,pdf):
    import fitz
    data=json.loads((TARGET/'service-prices.json').read_text())
    hn,ln=[next(x for x in data['regions']if x['id']==k)for k in ('hn-202612','ln-202610')]
    def records(f,key):
        assert hashlib.sha256(Path(f).read_bytes()).hexdigest()==hn[key]['sha256']
        return enumerate(load_workbook(f,read_only=True,data_only=True).worksheets[0].iter_rows(max_col=18,values_only=True),1)
    fees={}
    for i,r in records(retired,'retired'):
        if i>3 and r[4] and isinstance(r[10],(int,float)):fees.setdefault(r[4:11],[]).append((i,r[11]))
    targets={x['code'] for x in hn['records'] if not x.get('legacy') and x['kind']=='主项目' and
             re.search('维生素|肌钙|肌红蛋白|钠尿肽|降钙素|白介素|铁蛋白|胰岛素|C肽|皮质醇|抗甲状腺|甲状腺球蛋白|绒毛膜|生长激素|风湿因子|反应蛋白|同型半胱氨酸|肌酸激酶',x['item'])}
    extra={}
    code=None
    for i,r in records(mapping,'mapping'):
        if r[1]:code=r[1]
        match=fees.get(r[11:18],[])
        if code not in targets or len(match)!=1:continue
        j,doc=match[0]
        extra.setdefault(code,[]).append(dict(code=str(r[11]),item=r[12],scope=r[13],excluded=r[14],unit=r[15],terms=r[16],price=r[17],document=doc,mapping_row=i,retired_row=j))
    assert hashlib.sha256(Path(pdf).read_bytes()).hexdigest()==HASH
    doc=fitz.open(pdf)
    lnrows={}
    for i in range(45,84):
        page=doc[i]
        for table in page.find_tables().tables:
            for row in table.extract():
                v=[''.join(str(c or '').split())for c in row]
                if len(v)!=11 or v[0] not in CODES or not re.fullmatch(r'\d+(\.\d+)?',v[6]) or '*' in v[1]:continue
                code=CODES[v[0]]
                assert any(x['code']==code for x in ln['records'])
                lnrows.setdefault(code,[]).append(dict(code=v[0],suffix=v[1],item=v[2],scope=v[3],excluded=v[4],unit=v[5],price=float(v[6]),terms=v[7],page=i+1))
    for group in [extra,lnrows]:print(len(group),sum(map(len,group.values())))
    output={hn['id']:dict(source=hn['retired']['file'],sha256=hn['retired']['sha256'],mapping_sha256=hn['mapping']['sha256'],rows=extra),
            ln['id']:dict(source=LN,sha256=HASH,rows=lnrows)}
    (TARGET/'method-references.json').write_text(json.dumps(output,ensure_ascii=False,indent=1,allow_nan=False)+'\n')

if __name__=='__main__':build(*sys.argv[1:])
