"""Rebuild original procurement dimensions and same-test agreement totals."""
from argparse import ArgumentParser
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

from ivd_policy import clean, load_workbook, price

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / 'v2/ivd-icl/public-data/reagent-vbp-history.json'
BRANDS = (
    ('迈瑞', '迈瑞|mindray'), ('新产业', '新产业|snibe'), ('安图', '安图|autobio'),
    ('亚辉龙', '亚辉龙|yhl[o]?'), ('迈克', '迈克生物|maccura'), ('普门', '普门'),
    ('罗氏', '罗氏|roche'), ('雅培', '雅培|abbott'), ('贝克曼', '贝克曼|beckman'),
    ('西门子', '西门子|siemens'), ('赛默飞', '赛默飞|thermo fisher'), ('希森美康', '希森美康|sysmex'),
)


def manufacturer_group(name):
    extra = {'上海科华生物工程股份有限公司':'科华生物', '基蛋生物科技股份有限公司':'基蛋生物',
             '北京万泰生物药业股份有限公司':'万泰生物', '圣湘生物科技股份有限公司':'圣湘生物',
             '北京热景生物技术股份有限公司':'热景生物', '上海之江生物科技股份有限公司':'之江生物'}
    return next((brand for brand, pat in BRANDS if re.search(pat, name, re.I)),
                extra.get(name, '其他已识别生产企业' if name.strip() else '未映射企业'))


def origin(cert):
    return '进口注册' if '械注进' in cert else '境内注册' if '械注准' in cert else '注册属性待核'


def pack_tests(pack):
    match = re.fullmatch(r'\s*(\d+)\s*(?:人份|测试)\s*/\s*(?:盒|套|瓶)\s*', pack)
    return int(match[1]) if match and int(match[1]) > 0 else None


def evidence(source, url, path):
    return {'source':source, 'file':url, 'sha256':sha256(path.read_bytes()).hexdigest()}


def collection(candidates, *, quantity_basis=None):
    seen = set()
    result = []
    totals = defaultdict(lambda: defaultdict(float))
    for sample in candidates:
        key = (sample[0], sample[2], sample[12], sample[7])
        if key in seen:
            raise ValueError(f'Duplicate institution/product key: {key}')
        seen.add(key)
        demand, planned = sample[13:15]
        if demand is None or planned is None or min(demand, planned) < 0:
            raise ValueError(sample)
        sample.append('协议量高于机构原申报量（官方原值）' if planned > demand else '')
        if quantity_basis:
            totals[(sample[6],sample[7])][(sample[8],sample[9])] += planned
        result.append(sample)
    groups = [{'group':key[0],'item':key[1],'rows':[[brand,reg,value] for (brand,reg),value in sorted(by.items())]}
              for key, by in sorted(totals.items())]
    return result, groups


def read_25(path):
    b = load_workbook(path, read_only=True, data_only=True)
    supply, lookup, blocks = [], {}, defaultdict(list)
    for line, r in enumerate(b.worksheets[0].iter_rows(min_row=4, max_col=12, values_only=True),4):
        if r[0]:
            blocks[clean(r[0])].append((line,r))
    for flow, entries in blocks.items():
        primary = [r for _,r in entries if r[3] and price(r[11]) is not None]
        if len(primary) != 1:
            raise ValueError(f'Cannot identify merged supply row {flow}')
        anchor = primary[0]
        lookup[flow] = ('|'.join(clean(r[1]) for _,r in entries),clean(anchor[3]))
        for line,r in entries:
            _, code, item, cert, pack, unit, group, test, maker, applicant, tender = map(clean,anchor[:11])
            amount, count = price(anchor[11]), pack_tests(pack)
            supply.append([flow,group,test,cert,item,pack,unit,maker,applicant,tender,amount,
                           amount/count if count and not re.search('质控|校准|清洗',item) else None,line,clean(r[1])])
    def contracts():
        for line,r in enumerate(b.worksheets[1].iter_rows(min_row=4,max_row=1785,max_col=23,values_only=True),4):
            if not r[0]:
                continue
            flow, cert, item, pack, unit, applicant, maker, group, test = map(clean,r[:9])
            if flow not in lookup or lookup[flow][1]!=cert:
                raise ValueError(f'Unlinked 25-province contract row {line}')
            yield [flow,cert,lookup[flow][0],item,pack,maker,group,test,manufacturer_group(maker),origin(cert),
                   clean(r[13]),clean(r[19]),clean(r[20]),price(r[21]),price(r[22]),line,applicant,
                   unit,price(r[9]),clean(r[10]),clean(r[11]),clean(r[12]),clean(r[15]),clean(r[17])]
    if list(b.worksheets[1].iter_rows(min_row=3,max_row=3,max_col=23,values_only=True))[0][21:23]!=('需求量（人份）','协议量（人份）'):
        raise ValueError('25-province quantity unit changed')
    raw, totals = collection(contracts(),quantity_basis='人份')
    b.close()
    if len(raw) != 1777 or len(supply) < 3200 or set(x[10] for x in raw) != {'青海省'}:
        raise ValueError('25-province file coverage unexpectedly changed')
    return supply,raw,totals


def read_28(path):
    b = load_workbook(path, read_only=True,data_only=True)
    def contracts():
        for line,r in enumerate(b.active.iter_rows(min_row=4,max_col=23,values_only=True),4):
            if not r[0]:
                continue
            flow,code,cert,item,pack,q,applicant,maker,group,test = map(clean,r[:10])
            yield [flow,cert,code,item,pack,maker,group,test,manufacturer_group(maker),origin(cert),
                   clean(r[13]),clean(r[19]),clean(r[20]),price(r[21]),price(r[22]),line,applicant,q,
                   None,clean(r[10]),clean(r[11]),clean(r[12]),clean(r[15]),clean(r[17])]
    headers=list(b.active.iter_rows(min_row=3,max_row=3,max_col=23,values_only=True))[0]
    basis='人份' if '人份' in clean(headers[21]) and '人份' in clean(headers[22]) else None
    raw, totals = collection(contracts(),quantity_basis=basis)
    b.close()
    return raw,totals,basis


def read_biochem(path):
    import fitz

    supply = {}
    with fitz.open(path) as doc:
        for index,page in enumerate(doc,1):
            for t in page.find_tables().tables:
                if t.col_count != 15:
                    continue
                for row in t.extract():
                    row = [clean(x) for x in row]
                    if not row[0].isdigit() or not row[1] or price(row[13]) is None:
                        continue
                    code, category, item, _, cert, _, pack, maker, applicant, unit, _, count, val = row[1:14]
                    group, _, test = category.partition('|')
                    volume = price(count)
                    normalized = price(val)/volume if volume and re.search(r'^测试|^人份',unit) else None
                    current = [code,group.strip(),test.strip(),cert,item,pack,unit,maker,applicant,'',price(val),normalized,index]
                    if code in supply and supply[code][:-1] != current[:-1]:
                        raise ValueError(f'Conflicting SHAANXI tender ID {code}')
                    supply.setdefault(code,current)
    if len(supply) < 1000:
        raise ValueError('Incomplete Jiangxi biochemical price list')
    return list(supply.values())


def build(evidence_dir, qh28, output):
    registry=json.loads((ROOT/'v2/ivd-icl/public-data/reagent-vbp.json').read_text())
    metadata=json.loads((evidence_dir/'vbp-files.json').read_text())
    old=metadata['qh25']
    price_25=old['files'][0]
    path=evidence_dir/price_25['file']
    supply, raw, totals=read_25(path)
    raw28,totals28,basis=read_28(qh28)
    if len(raw28)!=registry['quantity_rows']:
        raise ValueError('Qinghai institution-level rows must reconcile to existing validated counts')
    jr=metadata['sx_biochem']
    biochem=jr['files'][0]
    jp=evidence_dir/biochem['file']
    rounds=[
        {'id':'ah28','name':'安徽 28 省联盟 2024 轮次','scope':'青海执行 · 当地医疗机构','period':registry['effective'],
         'file':registry['quantity_source'],'supply_source':registry['supply_source'],'contract_source':registry['quantity_source'],
         'contracts':raw28,'totals':totals28,'basis':basis,'existing_supply':True},
        {'id':'ah25','name':'安徽 25 省联盟 2023 轮次','scope':'青海执行 · 当地医疗机构','period':'2025-02-14',
         'file':evidence(old['u'],price_25['url'],path),
         'supply_source':{**evidence(old['u'],price_25['url'],path),'sheet':'中选产品供应清单'},
         'contract_source':{**evidence(old['u'],price_25['url'],path),'sheet':'协议采购量明细'},
         'supply':supply,'contracts':raw,'totals':totals,'basis':'人份'},
        {'id':'jxbiochem','name':'江西糖代谢等生化试剂联盟','scope':'陕西公布的联盟中选供应清单','period':'2026-01-08',
         'file':evidence(jr['u'],biochem['url'],jp),'supply_source':evidence(jr['u'],biochem['url'],jp),
         'supply':read_biochem(jp),'locator':'页'},
    ]
    biochem_rows=rounds[-1].pop('supply')
    rounds[-1]['supply_parts']=[]
    for r in rounds:
        r['contract_count']=len(r.get('contracts',[]))
        if r['contract_count']:
            r['contract_groups']=sorted({row[6] for row in r['contracts']})
    for r in rounds[:2]:
        for field in ('supply','contracts'):
            if field in r:
                name=f'vbp-{field}-{r["id"]}.json'
                r[field+'_parts']=[name]
                (output.parent/name).write_text(json.dumps(r.pop(field),ensure_ascii=False,separators=(',',':'))+'\n')
    for start in range(0,len(biochem_rows),3000):
        name=f'vbp-biochemistry-{start//3000+1}.json'
        rounds[-1]['supply_parts'].append(name)
        (output.parent/name).write_text(json.dumps(biochem_rows[start:start+3000],ensure_ascii=False,separators=(',',':'))+'\n')
    output.write_text(json.dumps({'rounds':rounds,'contract_fields':[
        '流水号','注册证','医保编码','原产品名','原包装','原生产企业','大项','小项','已识别企业集团',
        '注册属性','省份','机构名称','机构编码','需求量','协议量','原附件行','申报企业','包装单位或转换系数',
        '包装中选价','含校准品','专机专用','专机型号','市','县区','原表勾稽标记'
    ]},ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')
    print('ah28',len(registry['supply']),len(raw28),'ah25',len(supply),len(raw),'jxbiochem',len(biochem_rows))


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('evidence',type=Path)
    parser.add_argument('qh28',type=Path)
    parser.add_argument('--out',type=Path,default=TARGET)
    a=parser.parse_args()
    build(a.evidence,a.qh28,a.out)
