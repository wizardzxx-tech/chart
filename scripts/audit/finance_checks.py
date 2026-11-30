"""Independently reconcile published quarterly finances, turnover and aggregate series."""
import argparse
import csv
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
from pathlib import Path

FLOWS = ('revenue', 'cost', 'net_profit', 'operating_cash_flow', 'capex', 'selling', 'admin', 'rd', 'finance', 'sga')
BALANCES = {'dso': ('ar', 'revenue'), 'dio': ('inventory', 'cost'), 'dpo': ('ap', 'cost')}
QUARTERS = ('03-31', '06-30', '09-30', '12-31')
A_MARKETS = {'SH', 'SZ', 'BJ'}
CENT = Decimal('.03')
RATIO = Decimal('.000002')


def num(value):
    if value is None or isinstance(value, bool) or value == '':
        return None
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return None


def show(value):
    return str(value) if isinstance(value, Decimal) else value


def csum(values):
    items = tuple(values)
    return sum(items) if items and None not in items else None


def delta(a, b):
    return a - b if a is not None and b is not None else None


def divide(a, b, multiplier=1):
    return a * multiplier / b if a is not None and b is not None and b > 0 else None


def load(root, path):
    return json.loads((root / path).read_text())


def raw_csv(file):
    with file.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def serial(stamp):
    return int(stamp[:4]) * 4 + QUARTERS.index(stamp[5:])


def serial_legacy(stamp):
    return int(stamp[:4]) * 4 + int(stamp[-1]) - 1


def calendar_end(k):
    y, q = divmod(k, 4)
    return date.fromisoformat(f'{y}-{QUARTERS[q]}')


def quarter_width(k):
    return (calendar_end(k) - calendar_end(k - 1)).days


class Results:
    def __init__(self):
        self.rules = defaultdict(Counter)
        self.examples = defaultdict(list)
        self.metadata = {}

    def check(self, rule, key, got, want, tol=RATIO, *, known=True):
        if not known:
            state = 'not_replayable'
        else:
            a, b = num(got), num(want)
            state = 'pass' if (got == want or (a is not None and b is not None and abs(a-b) <= tol)) else 'fail'
        self.rules[rule][state] += 1
        if state == 'fail' and len(self.examples[rule]) < 8:
            self.examples[rule].append({'key': key, 'published': show(got), 'recomputed': show(want)})

    def result(self):
        return {'rules': dict(self.rules), 'examples': dict(self.examples), 'metadata': self.metadata}


def row_map(rows):
    return {(r['ticker'], serial(r['period'])): r for r in rows}


def ledger(root, audit):
    data = load(root, 'v2/pharmacy/public-data/financials.standard.json')['records']
    proof = load(root, 'v2/update-center/financial-coverage.json')['companies']
    by_period = row_map(data)
    audit.metadata['standard_rows'] = len(data)
    audit.metadata['standard_issuers'] = len({r['ticker'] for r in data})
    audit.metadata['standard_original_document_refs'] = sum(bool(p.get('source')) for v in proof.values()
        for p in v['records'] if p['mode'] in ('quarterly_us', 'quarterly_cn'))
    audit.check('standard.unique_issuer_quarter', 'ledger', len(by_period), len(data), 0)
    parsed_receipts={}
    for r in data:
        title, key = r['id'], r['ticker']
        approval=r.get('approved_revision',{})
        holds=set()
        if key=='300760.SZ' and approval.get('receipt_path','').startswith('logs/reviewed/financial-mindray-2024-'):
            loc=approval['receipt_path']
            if loc not in parsed_receipts:
                blob=(root/loc).read_bytes()
                if sha256(blob).hexdigest()!=approval['receipt_sha256']:
                    raise ValueError('Mindray audit receipt checksum differs')
                parsed_receipts[loc]=json.loads(blob)
            proof=parsed_receipts[loc]['accepted'][approval['task_id']]
            holds.update(proof.get('withheld_mixed_basis_fields',[]))
            if proof.get('allow_withhold_mixed_basis'):
                holds.update(k for k, values in proof['values_before_and_after'].items() if values[-1] is None)
        for path in holds:
            value=r
            for component in path.split('.'):
                value=value[component]
            audit.check('standard.approved_mixed_basis_withholding',(title,path),value,None)
        k = serial(r['period'])
        audit.check('standard.no_hk_imputed_quarters', title, r['market'] == 'HK', False, 0)
        audit.check('standard.currency', title, r['currency'], 'CNY' if r['market'] in A_MARKETS else 'USD', 0)
        lagged = {j: by_period.get((key, j), {}) for j in range(k-4, k+1)}
        for basis, records, days in [('quarter', range(k-1, k+1), quarter_width(k)), ('ttm', range(k-4,k+1), 365)]:
            live = r[basis]
            audit.check('standard.days.'+basis, title, live['days'], days, 0)
            for flow in FLOWS:
                if flow not in live:
                    continue
                current = num(r.get(flow))
                if basis == 'quarter':
                    sufficient = k % 4 == 0 or bool(lagged[k-1])
                    expected = current if k % 4 == 0 else delta(current, num(lagged[k-1].get(flow)))
                else:
                    # Compute direct fiscal bridging: latest YTD plus previous FY less comparable previous YTD.
                    anchor = by_period.get((key, k-k%4-1), {})
                    # A contiguous source window is needed for this publication contract.
                    # Direct FY is calculable algebraically, but is withheld where individual quarters are missing.
                    contiguous = all(lagged[j] for j in range(k-3, k+1))
                    first_needed = k-4 if (k-3)%4 else k-3
                    sufficient = contiguous and bool(lagged[first_needed]) and (k%4==3 or bool(anchor and lagged[k-4]))
                    expected = current if k % 4 == 3 else csum([current, num(anchor.get(flow)),
                        -a if (a := num(lagged[k-4].get(flow))) is not None else None])
                audit.check('standard.flow.'+basis+'.'+flow, title, live.get(flow), expected, CENT, known=sufficient and basis+'.'+flow not in holds)
            revenue, cost = num(live.get('revenue')), num(live.get('cost'))
            audit.check('standard.gross_margin', (title, basis), live.get('gross_margin'),
                        divide(delta(revenue,cost), revenue))
            for expense, value in live.get('expenses', {}).items():
                audit.check('standard.expense_ratio.'+expense, (title, basis), value, divide(num(live.get(expense)), revenue))
            if None not in (num(live.get('operating_cash_flow')), num(live.get('capex'))):
                audit.metadata['standard_fcf_derivable'] = audit.metadata.get('standard_fcf_derivable', 0) + 1
            for metric, (balance, denom) in BALANCES.items():
                raw = [num(lagged[step].get(balance)) for step in records]
                weights = [1,1] if basis == 'quarter' else [1,2,2,2,1]
                avg = None if None in raw else sum(x*w for x,w in zip(raw,weights))/sum(weights)
                known = all(lagged[j] for j in records)
                audit.check('standard.balance_window.'+basis+'.'+metric, title, live.get(metric),
                            divide(avg,num(live.get(denom)),days), known=known and basis+'.'+metric not in holds)
            dso, dio, dpo = map(num,(live.get('dso'), live.get('dio'), live.get('dpo')))
            audit.check('standard.ccc_identity', (title,basis), live.get('ccc'),
                        csum([dso,dio,-dpo if dpo is not None else None]))
    return data


def legacy(root, audit):
    count = Counter()
    for topic in ('pharmacy','blood-products','vaccines','ophthalmology'):
        folder = root / 'v2' / topic
        raw = raw_csv(folder / 'working-capital-inputs.csv')
        values = raw_csv(folder / 'working-capital.csv')
        lookup = {(r['代码'],serial_legacy(r['季度'])):r for r in raw}
        chart = {(c['code'],r[0],mode):r[n][0] for c in load(root, f'v2/{topic}/working-capital.json')['companies']
                 for r in c['records'] for n,mode in enumerate(('TTM','单季'),1)}
        audit.check('legacy.raw_unique', topic, len(lookup), len(raw), 0)
        audit.check('legacy.rendered_grain', topic, len(chart), len(values), 0)
        for r in raw:
            for t, receivable in [('AR','应收'),('AP','应付')]:
                combined = num(r.get(receivable+'票据及'+receivable+'账款合计（元）'))
                leaf = csum([num(r.get(receivable+part+'（元）')) for part in ('账款','票据')])
                correction = num(r.get('应收款项融资（元）')) if t=='AR' else None
                eligible = combined if combined is not None else leaf
                expected = eligible+(correction or 0) if eligible is not None else None
                audit.check(f'legacy.extended_{t}', (topic,r['代码'],r['季度']), num(r['扩展'+t+'（元）']), expected, CENT)
                if combined is not None and leaf is not None:
                    audit.check('legacy.combined_bills', (topic,r['代码'],r['季度'],t), combined, leaf, CENT)
        for r in values:
            code, period, mode = r['代码'],r['季度'],r['计算口径']
            k = serial_legacy(period)
            q = mode == '单季'
            width = 1 if q else 4
            title = topic, code, period, mode
            declared = int(r['天数'])
            aud_days = quarter_width(k) if q else 365
            audit.check('legacy.days', title, declared, aud_days, 0)
            snapshots = [lookup.get((code,i), {}) for i in range(k-width,k+1)]
            weights = [1,1] if q else [1,2,2,2,1]
            rates = []
            for idx,(name,bal,flow) in enumerate([('AR days','扩展AR','营业收入'),
                        ('AP days','扩展AP','营业成本'),('Inventory days','存货','营业成本')]):
                balances = [num(s.get(bal+'（元）')) if not s.get('余额口径缺项说明') else None for s in snapshots]
                b = sum(x*w for x,w in zip(balances,weights))/sum(weights) if None not in balances else None
                flows = csum(num(s.get('单季度'+flow+'（元）')) for s in snapshots[1:])
                expected = divide(b,flows,aud_days)
                rates.append(expected)
                audit.check('legacy.window.'+name,title,num(r.get(name)),expected,Decimal('.000001'))
                audit.check('legacy.binding.'+name,title,chart[(code,period,mode)][idx],num(r.get(name)),0)
            ccc = rates[0]+rates[2]-rates[1] if None not in rates else None
            audit.check('legacy.ccc',title,num(r['CCC days']),ccc,Decimal('.000001'))
            audit.check('legacy.binding.CCC days',title,chart[(code,period,mode)][3],num(r['CCC days']),0)
        count['quarterly_input_rows'] += len(raw)
        count['quarter_ttm_output_rows'] += len(values)
    for topic in ('vaccines','ophthalmology'):
        folder = root/'v2'/topic
        rows = raw_csv(folder/'overseas-inputs.csv')
        actual = raw_csv(folder/'overseas-working-capital.csv')
        has = {(r['代码'],r['期末']):r for r in rows}
        native = load(root,f'v2/{topic}/overseas.json')['rows']
        plot = {(r['code'],r['period'],r['mode']):r['values'] for r in native}
        audit.check('native.rendered_grain',topic,len(plot),len(actual),0)
        for item in actual:
            code, stamp, mode = item['代码'],item['期末'],item['口径']
            year = int(stamp[:4])
            half = stamp.endswith('06-30')
            ttm = mode.startswith('TTM')
            fy = mode.startswith('全年')
            prev = f'{year-1}-12-31' if half or fy else f'{year}-06-30'
            sameday = str(year-1)+stamp[4:]
            intermediate = f'{year-1}-12-31' if half else f'{year}-06-30'
            path = [sameday, intermediate, stamp] if ttm else [prev, stamp]
            snapshots = [has.get((code,p),{}) for p in path]
            title = topic,code,stamp,mode
            audit.check('native.no_quarter_interpolated',title,stamp[5:] in ('06-30','12-31'),True,0)
            currency = {x.get('原币') for x in snapshots}
            audit.check('native.same_currency',title,len(currency),1,0)
            days = 365 if ttm else (date.fromisoformat(stamp)-date.fromisoformat(prev)).days
            audit.check('native.days',title,int(item['天数']),days,0)
            values = []
            for j,(label,asset,income) in enumerate([('AR days','贸易应收','当年累计收入'),('AP days','贸易应付','当年累计营业成本'),
                    ('Inventory days','存货','当年累计营业成本')]):
                b = [num(x.get(asset)) for x in snapshots]
                average = (b[0]+2*b[1]+b[2])/4 if ttm and None not in b else csum(b)/2 if not ttm and None not in b else None
                f = [num(s.get(income)) for s in snapshots]
                flow = csum([f[-1],f[1],-f[0] if f[0] is not None else None]) if ttm and half else (
                    delta(f[-1],f[0]) if not ttm and not half and not fy else f[-1])
                expected = divide(average,flow,days)
                values.append(expected)
                audit.check('native.ratio.'+label,title,num(item[label]), expected,Decimal('.000001'))
                audit.check('native.binding.'+label,title,plot[code,stamp,mode][j],num(item[label]),0)
            expected = values[0]+values[2]-values[1] if None not in values else None
            audit.check('native.ccc',title,num(item['CCC days']),expected,Decimal('.000001'))
            audit.check('native.binding.CCC days',title,plot[code,stamp,mode][3],num(item['CCC days']),0)
        count['half_yearly_input_rows'] += len(rows)
        count['half_yearly_output_rows'] += len(actual)
    audit.metadata.update(count)


def matrix(root, audit, rows):
    data = load(root,'v2/dashboard/dashboard.json')
    by = {(r['ticker'],r['period']):r for r in rows}
    cohorts = {r['id']:r['cohort'] for r in data['sectors']}
    audit.metadata['momentum_cells'] = sum(len(item['values']) for item in data['momentum'])
    def value_of(period, identities, metric):
        stats = [by.get((c,period),{}) for c in identities]
        if metric == 'ccc':
            d = [r.get('ttm',{}) for r in stats]
            v = [(num(x.get('revenue')),num(x.get('cost')),num(x.get('dso')),num(x.get('dio')),num(x.get('dpo'))) for x in d]
            if any(None in x or min(x[:2])<=0 for x in v):
                return None
            # Recover relative numerators from the company ratios and pool trade balances before computing the sector cycle.
            revenue_total, cost_total = (sum(x[i] for x in v) for i in (0,1))
            return sum(a*c for a,_,c,_,_ in v)/revenue_total + sum(b*d for _,b,_,d,_ in v)/cost_total - sum(b*e for _,b,_,_,e in v)/cost_total
        d = [r.get('quarter',{}) for r in stats]
        if metric in ('gross_margin','gross_profit'):
            sales = csum(num(x.get('revenue')) for x in d)
            costs = csum(num(x.get('cost')) for x in d)
            profit = delta(sales,costs)
            return divide(profit,sales,100) if metric=='gross_margin' else profit
        return csum(num(x.get(metric)) for x in d)
    for item in data['momentum']:
        sector,period = item['sector'],item['period']
        bases = cohorts[sector]
        old = str(int(period[:4])-1)+period[4:]
        for metric,cell in item['values'].items():
            def issuer_ready(c,p):
                if metric in ('gross_margin','gross_profit'):
                    side=by.get((c,p),{}).get('quarter',{})
                    # A reported negative individual revenue is still included in the pooled denominator.
                    return all(side.get(k) is not None for k in ('revenue','cost'))
                return value_of(p,[c],metric) is not None
            eligible = sum(issuer_ready(c,period) and issuer_ready(c,old) for c in bases)
            key = sector,period,metric
            audit.check('dashboard.fixed_cohort_size',key,cell['denominator'],len(bases),0)
            audit.check('dashboard.comparable_company_count',key,cell['n'],eligible,0)
            if len(bases)<2 or eligible!=len(bases):
                audit.check('dashboard.no_partial_pool',key,cell['value'],None)
                continue
            current, previous = value_of(period,bases,metric), value_of(old,bases,metric)
            audit.check('dashboard.pooled_current',key,cell.get('current'),current,CENT)
            audit.check('dashboard.pooled_previous',key,cell.get('previous'),previous,CENT)
            if metric in ('gross_margin','ccc'):
                expected = delta(current,previous)
            else:
                expected = divide(delta(current,previous),previous,100) if current is not None and current>=0 else None
            audit.check('dashboard.metric_yoy',key,cell.get('value'),expected)


def specialty(root,audit):
    rows = load(root,'v2/update-center/operating-metrics.json')['records']
    grouped = defaultdict(dict)
    for r in rows:
        if r['topic']=='icl':
            grouped[r['ticker'],r['period']][r['metric']] = r
    for group, vals in grouped.items():
        def val(metric):
            row = vals.get(metric,{})
            return num(row.get('value'))
        qty = val('icl_ar_gross')
        net, reserve = val('icl_ar_net'),val('icl_ar_allowance')
        if None not in (qty,net,reserve):
            audit.check('icl.ar_gross_less_reserve',group,net,qty-reserve,Decimal(150))
        long, share = val('icl_ar_gt3'), val('icl_ar_share_gt3')
        if None not in (qty,long,share):
            audit.check('icl.three_years_plus_share',group,share,divide(long,qty,100),Decimal('.0001'))
        cfo,capex,fcf = (val('icl_filing_'+f) for f in ('cfo','capex','fcf'))
        if None not in (cfo,capex,fcf):
            audit.check('icl.free_cash_flow',group,fcf,cfo-capex,CENT)


def run(root):
    audit = Results()
    rows = ledger(root,audit)
    legacy(root,audit)
    matrix(root,audit,rows)
    specialty(root,audit)
    return audit.result()


if __name__ == '__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('repo',type=Path)
    cli.add_argument('--output',type=Path)
    opts=cli.parse_args()
    payload=run(opts.repo)
    result=json.dumps(payload,ensure_ascii=False,indent=2)+'\n'
    if opts.output:
        opts.output.write_text(result)
    else:
        print(result,end='')
