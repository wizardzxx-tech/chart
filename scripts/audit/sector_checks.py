"""Independent operational checks on a checked-out chart production snapshot."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import csv
import json
import math
from pathlib import Path
import re


def count(value):
    return float(value.replace(',', '')) if value else None


def near(left, right, tolerance=1e-4):
    return left is not None and right is not None and math.isclose(left, right, abs_tol=tolerance, rel_tol=1e-10)


def quarter_before(period, n=1):
    ordinal = int(period[:4]) * 4 + int(period[-1]) - 1 - n
    return f'{ordinal // 4}Q{ordinal % 4 + 1}'


def audit(root):
    root = Path(root) / 'v2'
    results = []

    def read(path):
        return json.loads((root / path).read_text())

    def sheet(path):
        with (root / path).open(encoding='utf-8-sig', newline='') as handle:
            return list(csv.DictReader(handle))

    def check(name, tested, differences, *, cautions=()):
        results.append(dict(id=name, tested=tested, failures=len(differences), examples=differences[:20],
                            cautions=list(cautions), status='failed' if differences else 'passed' if tested else 'unverified'))

    raw = read('pharmacy/company-stores.json')
    store_index = {(company['code'], period): row for company in raw['companies'] for period, row in company['records']}
    fields = {'total':'期末药店总数', 'direct':'期末直营', 'franchise':'期末加盟', 'open':'单季新开／直营新增',
              'close':'单季关闭', 'acquired':'单季并购', 'new_franchise':'单季新增加盟', 'relocated':'单季搬迁',
              'group_total':'期末集团门店合计', 'open_ytd':'年内累计新开／直营新增', 'close_ytd':'年内累计关闭',
              'acquired_ytd':'年内累计并购', 'new_franchise_ytd':'年内累计新增加盟', 'relocated_ytd':'年内累计搬迁'}
    errors, tested = [], 0
    for row in sheet('pharmacy/company-stores.csv'):
        key = (row['代码'],row['季度'])
        source = store_index.get(key,{})
        for field, column in fields.items():
            if column not in row:
                continue
            expected, actual = source.get(field, [None])[0], count(row[column])
            if expected is None and actual is None:
                continue
            tested += 1
            if expected != actual:
                errors.append((key,field,expected,actual))
    check('pharmacy.store-sheet-binding',tested,errors)
    errors, exceptions, tested = [], [], 0
    for key, row in store_index.items():
        if not all(key in row for key in ('total','direct','franchise')):
            continue
        tested += 1
        expected = row['direct'][0] + row['franchise'][0]
        actual = row['total'][0]
        if expected != actual:
            item = (key,expected,actual,row['total'][-1])
            (exceptions if row['total'][-1] and re.search('相差|另含|口径',row['total'][-1]) else errors).append(item)
    check('pharmacy.total-direct-franchise',tested,errors,cautions=exceptions)
    errors, tested = [], 0
    for (code, period), row in store_index.items():
        if not period.endswith('Q4') or not all(f in row for f in ('total','open_ytd','close_ytd','acquired_ytd','new_franchise_ytd')):
            continue
        opening = store_index.get((code,quarter_before(period,4)),{}).get('total')
        if not opening:
            continue
        tested += 1
        predicted = opening[0] + row['open_ytd'][0] - row['close_ytd'][0] + row['acquired_ytd'][0] + row['new_franchise_ytd'][0]
        if predicted != row['total'][0]:
            errors.append(((code,period),predicted,row['total'][0], row['total'][-1]))
    check('pharmacy.store-movements-with-known-raw-components',tested,[],
          cautions=['未核实其他调整、门店迁址、退盟与不同新开范围之前，以下是调查残差',*errors])
    errors, tested = [], 0
    for row in sheet('pharmacy/direct-store-share.csv'):
        national = count(row['全国门店'])
        stores = [float(g) for g in re.findall(r'\s([\d,]+)(?=\s*\||$)',row['公司门店'])]
        for field, actual, expected in (
            ('networks',count(row['样本公司数']),len(stores)), ('total',count(row['样本直营']),sum(stores)),
            ('share',count(row['样本占比（%）']),sum(stores)/national*100),
            ('top-five',count(row['样本前五（%）']),sum(sorted(stores,reverse=True)[:5])/national*100 if len(stores)>=5 else None),
            ('top-ten',count(row['样本前十（%）']),sum(sorted(stores,reverse=True)[:10])/national*100 if len(stores)>=10 else None)):
            if actual is None and expected is None:
                continue
            tested += 1
            if not near(actual,expected):
                errors.append((row['季度'],field,actual,expected))
    check('pharmacy.direct-store-share',tested,errors)

    blood = read('blood-products/data.json')
    bcsv = {(r['代码'],int(r['财年'])):r for r in sheet('blood-products/company-plasma.csv')}
    errors, tested, flags = [], 0, []
    for company in blood['companies']:
        by_year = {r['year']:r for r in company['rows']}
        for year,row in by_year.items():
            previous = by_year.get(year-1,{})
            opening, ending = previous.get('ops') or {}, row.get('ops') or {}
            pnl, metric = row.get('pnl') or {}, row.get('metrics') or {}
            csvrow = bcsv.get((company['code'],year),{})
            reference = (company['name'],year)
            if ending.get('stations') is not None and ending.get('active') is not None:
                tested += 1
                if ending['active'] > ending['stations']:
                    errors.append((*reference,'active-stations',ending['active'],ending['stations']))
            if all(pnl.get(f) is not None for f in ('total','alb','ivig','other')):
                tested += 1
                if not near(sum(pnl[f] for f in ('alb','ivig','other')),pnl['total'],0.05):
                    errors.append((*reference,'products-sum',pnl))
            if opening.get('active') and ending.get('active') and ending.get('volume') and csvrow.get('单站采浆（吨／站）'):
                tested += 1
                expected = ending['volume']/(0.5*opening['active']+0.5*ending['active'])
                if not near(count(csvrow['单站采浆（吨／站）']),expected,0.005):
                    errors.append((*reference,'station-yield',csvrow['单站采浆（吨／站）'],expected))
            if metric and opening.get('volume'):
                tested += 1
                if metric['priorVolume'] != opening['volume']:
                    errors.append((*reference,'lagged-volume',metric['priorVolume'],opening['volume']))
                if not pnl or pnl.get('total') is None:
                    continue
                denominator = opening['volume']*1e4
                raw = pnl['total']
                aligned = raw - (pnl.get('imported') or 0)
                expressions = [('reportedRevenue',raw/denominator),('revenue',aligned/denominator)]
                if pnl.get('cost') is not None:
                    expressions.append(('reportedProfit',(raw-pnl['cost'])/denominator))
                    if not pnl.get('imported') or pnl.get('importCost') is not None:
                        expressions.append(('profit',(aligned-pnl['cost']+(pnl.get('importCost') or 0))/denominator))
                for field, target in expressions:
                    if metric.get(field) is None:
                        continue
                    tested += 1
                    if not near(metric[field],target,0.0001):
                        errors.append((*reference,field,metric[field],target))
                if '并表' in (pnl.get('note') or ''):
                    flags.append((*reference,pnl['note']))
    check('blood.plasma-and-product-tieouts',tested,errors,cautions=flags)
    dashboard = {r['id']: r for r in read('dashboard/dashboard.json')['operating']}
    for topic in ('blood-products','vaccines'):
        archive = read(f'{topic}/lot-release.json')
        by_year, seen, tested, errors = Counter(),set(),0,[]
        for row in archive['rows']:
            tested += 1
            if len(row)!=11 or any(not isinstance(row[i],int) or not 0<=row[i]<len(archive['columns'][i]) for i in range(10)) or not row[10]>0:
                errors.append(('malformed',row))
                continue
            grain=tuple(row[:10])
            if grain in seen:
                errors.append(('duplicate aggregate grain',grain))
            seen.add(grain)
            by_year[archive['columns'][0][row[0]]] += row[10]
        tested += 1
        if dict(by_year) != archive['annual'] or sum(by_year.values()) != archive['stats']['total']:
            errors.append(('annual total disagrees',dict(by_year),archive['annual']))
        check(f'{topic}.archived-lot-totals',tested,errors,cautions=['聚合历史表不含证书号；跨机构逐证去重需原件档案'])
        values = (dict(白蛋白='人血白蛋白',静丙='静注人免疫球蛋白') if topic == 'blood-products' else
                  {name: name for name in ['HPV','流感','肺炎球菌']})
        tested, errors = 0,[]
        for r in read(f'{topic}/center-updates.json')['reports']:
            tested += 1
            if sum(a['batches'] for a in r['aggregates']) != r['total']:
                errors.append(('approved report total',r['period']))
            if r['national']['national_reconciled'] or r.get('basis')!='center-issued certificates':
                continue
            for category,series_suffix in values.items():
                chart = dashboard[f'lots/{topic}/{series_suffix}']
                actual = next((p['v'] for p in chart['points'] if p['p']==r['period']),None)
                correct = sum(a['batches'] for a in r['aggregates'] if a['category']==category)
                tested += 1
                if actual!=correct:
                    errors.append((r['period'],category,actual,correct,r['source']))
        check(f'{topic}.reviewed-week-to-dashboard',tested,errors)
    agency = read('vaccines/public-data/vax.agency-coverage.json')
    by_period, errors = defaultdict(list),[]
    for r in agency['records']:
        by_period[r['period']].append(r)
        for vaccine in ('vax','blood'):
            n=r['national'][vaccine]
            if not n['complete'] and n['batches'] is not None:
                errors.append((r['id'],vaccine,n))
    for period, rows in by_period.items():
        if len({r['agency_id'] for r in rows}) != rows[0]['registered_agencies'] or len(rows)!=len({r['id'] for r in rows}):
            errors.append((period,len(rows),rows[0]['registered_agencies']))
    check('vaccines.agency-universe-and-partial-week',len(agency['records'])*2+len(by_period),errors)

    eye = read('ophthalmology/company-network.json')
    errors, tested = [], 0
    for company in eye:
        for r in company['records']:
            if all(r[f] is not None for f in ['total','hospitals','clinics']):
                tested += 1
                if r['total']!=r['hospitals']+r['clinics']:
                    errors.append((company['name'],r))
    check('ophthalmology.network-reconciliation',tested,errors)
    errors, tested = [], 0
    for r in read('ophthalmology/company-operations.json')['segments']:
        if all(r.get(f) is not None for f in ['gross_margin','revenue','cost']) and r['revenue']>0:
            tested += 1
            expected = (1-r['cost']/r['revenue'])*100
            if not near(expected,r['gross_margin'],0.03):
                errors.append((r['company'],r['period'],r['business'],r['gross_margin'],expected,r['source']))
    check('ophthalmology.segment-margin',tested,errors)

    tracker = read('insulin/tracker.json')
    errors, tested = [], 0
    for h in tracker['vbp']['comparisons']:
        if h[11]=='同品同规' and h[6] is not None and h[6]>0 and h[7] is not None:
            tested += 1
            calc=h[7]/h[6]-1
            if not near(h[8],calc,0.00001):
                errors.append((h[:7],h[8],calc,h[-2:]))
    check('insulin.comparable-vbp-price-delta',tested,errors)
    errors, tested = [], 0
    for issuer, rows in tracker['bridge'].items():
        for period,scope,vol,price,other,total,note,source in rows:
            tested += 1
            expected = sum(x for x in (vol,price,other) if x is not None)
            if not near(expected,total,0.015):
                errors.append((issuer,period,scope,total,expected,source))
    check('insulin.volume-price-bridges',tested,errors)
    matched_prices = [(issuer,row[0],row[1],row[2]*1e4/row[3],row[-1]) for issuer,rows in tracker['business'].items()
                      for row in rows if row[5] and row[2] is not None and row[3] is not None and row[3]>0]
    check('insulin.aligned-observations-and-unit-scale',len(matched_prices),[],
          cautions=['报价以元／支计，原始金额亿元 × 10,000 ÷ 销量万支', *matched_prices[:4]])

    prices=read('ivd-icl/public-data/service-prices.json')
    errors, tested = [], 0
    for region in prices['regions']:
        ids = set()
        for record in region['records']:
            tested += 1
            has_price = any(v is not None and v>=0 for v in record['prices'])
            market_price = any('市场调节价' in (v or '') or v == '自主定价' for v in record.get('price_text') or ())
            rebate = record.get('kind') == '减收' and '减收' in record['item'] and all(
                v is not None and v < 0 for v in record['prices'])
            if record['code'] in ids or not (has_price or market_price or rebate or
                    (region['id']=='sx-202612' and record['price_text']==['未定']*6 and record['prices']==[None]*6)):
                errors.append((region['province'],record['code']))
            ids.add(record['code'])
        coverage=next(x for x in prices['coverage'] if x['province']==region['province'])
        tested += 1
        if coverage['prices']!=len(ids) or coverage['pairs']!=sum('prior' in p for p in region['records']):
            errors.append(('coverage mismatch',region['province']))
    check('ivd.provincial-price-grain-and-coverage',tested,errors)
    industry=read('ivd-icl/public-data/industry-context.json')
    errors, tested = [], 0
    for calc in industry['derived']:
        original=calc['inputs']
        if calc['method']=='estimated_regional_reagent_revenue_divided_by_mean_reported_cumulative_floor':
            beginning,end,foreign,total,share=(p['value'] for p in original)
            # 2023H1 report gives 49.56% and +3.68 percentage points YoY.
            share -= 3.68 if calc['period'][:4]=='2022' else 0
            overseas = foreign*share/100
            segment = overseas if calc['metric'].endswith('overseas') else total-overseas
            value = 2*segment/((beginning+end)/2)
        elif calc['method']=='regional_reagent_revenue_from_reported_share':
            share,foreign,total=(p['value'] for p in original)
            reduction = {'2024-12-31':7.62,'2025-06-30':8.82}.get(calc['period'],0)
            overseas=foreign*(share-reduction)/100
            value=overseas if calc['metric'].endswith('overseas') else total-overseas
        else:
            errors.append(('unrecognized formula',calc['method']))
            continue
        tested += 1
        if not near(calc['value'],value,0.01) or not all(p['source'] and p['page']>=1 for p in original):
            errors.append((calc['metric'],calc['period'],calc['value'],value))
    check('ivd.derived-view-independent-recalculation',tested,errors)
    historic=read('ivd-icl/public-data/reagent-vbp-history.json')
    errors,tested=[],0
    for entry in historic['rounds']:
        records=[r for path in entry.get('contracts_parts',[]) for r in read(f'ivd-icl/public-data/{path}')]
        totals=defaultdict(Counter)
        seen=set()
        for r in records:
            tested += 1
            key=(r[0],r[2],r[12],r[7])
            if key in seen or r[13]<0 or r[14]<0:
                errors.append((entry['id'],'invalid contract key or amount',key))
            seen.add(key)
            if entry.get('basis')=='人份':
                totals[(r[6],r[7])][r[8],r[9]]+=r[14]
        aggregates={(r['group'],r['item']):Counter({(b,p):n for b,p,n in r['rows']}) for r in entry.get('totals',[])}
        tested += 2
        if entry['contract_count']!=len(records) or aggregates!=dict(totals):
            errors.append((entry['id'],len(records),entry['contract_count'],len(totals),len(aggregates)))
    check('ivd.vbp-contract-units-and-aggregates',tested,errors)
    errors,tested=[],0
    supplies={'ah28':read('ivd-icl/public-data/reagent-vbp.json')['supply']}
    for entry in historic['rounds']:
        if not entry.get('existing_supply'):
            supplies[entry['id']]=[r for f in entry.get('supply_parts',[]) for r in read(f'ivd-icl/public-data/{f}')]
    for tender, rows in supplies.items():
        for r in rows:
            if r[11] is None or r[10] is None:
                continue
            pack = re.fullmatch(r'(\d+)(?:\s*[×xX*]\s*(\d+))?\s*(?:人份|测试)\s*/\s*(?:盒|套|瓶)',r[5].strip())
            if not pack:
                continue
            tested += 1
            size = int(pack[1]) * int(pack[2] or '1')
            expected = r[10]/size
            if not near(r[11],expected,max(0.0001,abs(expected)*1e-8)):
                errors.append((tender,r[0],r[5],r[10],r[11],expected))
    check('ivd.vbp-literal-package-unit-price',tested,errors,
          cautions=['复杂多组分规格与不透明转换系数未使用正则强行换算'])
    return results


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path)
    args=parser.parse_args()
    print(json.dumps(audit(args.root),ensure_ascii=False,indent=2))
