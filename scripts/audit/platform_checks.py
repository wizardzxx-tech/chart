"""Independently reconcile published macro, trade and dashboard observations."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path
import json
import math

import yaml

ACTIONS = {'valid': '通过', 'diff': '有差异', 'unknown': '证据不足'}


def get(root, name):
    return json.loads((root / 'v2' / name).read_text())


class Audit:
    def __init__(self):
        self.checks = defaultdict(lambda: {'pass': 0, 'fail': 0, 'unknown': 0, 'examples': []})

    def observe(self, rule, identity, current, expected, tolerance=.005):
        x = self.checks[rule]
        if current is None or expected is None:
            outcome = 'unknown'
        elif isinstance(current, (int, float)) and isinstance(expected, (int, float)):
            outcome = 'pass' if math.isclose(current, expected, rel_tol=1e-11, abs_tol=tolerance) else 'fail'
        else:
            outcome = 'pass' if current == expected else 'fail'
        x[outcome] += 1
        if outcome == 'fail' and len(x['examples']) < 15:
            x['examples'].append([identity, current, expected])

    def book(self, root):
        for item in yaml.safe_load((root/'config/dataset_registry.yaml').read_text())['datasets']:
            for file in [item['local_data_path'],*item.get('related_paths',[])]:
                if file:
                    self.observe('registry.file',item['dataset_id']+'/'+file,(root/file).is_file(),True)
        state=get(root,'update-center/status.json')
        self.observe('registry.unique', 'dataset IDs', len({s['dataset_id'] for s in state['datasets']}), len(state['datasets']))
        for dataset in state['datasets']:
            key=dataset['dataset_id']
            if dataset.get('coverage',{}).get('failed') and dataset.get('status') in ('Updated','No new data'):
                self.observe('status.failed_subcheck',key,dataset['status'],'Partial success')
            elif dataset.get('coverage'):
                self.observe('status.failed_subcheck',key,True,True)

    def macro(self, root):
        d=get(root,'dashboard/dashboard.json')['macro']
        view={row['id']:{r['p']:r for r in row['points']} for row in d}
        data=get(root,'medical-insurance/trends.json')['pooled']
        lookup={row['period']:row for row in data}
        fields=('total_income','employee_income','resident_income','total_spending','employee_spending','resident_spending')
        for row in data:
            period=row['period']
            year,month=map(int,period.split('-'))
            values={k:Decimal(row[k]) for k in fields}
            for suffix in ('income','spending'):
                self.observe('fund.total_split',f'{period}/{suffix}',float(values[f'total_{suffix}']),
                             float(values[f'employee_{suffix}']+values[f'resident_{suffix}']),.021)
            expected=values['total_income']-values['total_spending']
            p=view['fund/累计/balance'].get(period,{})
            self.observe('fund.pooled_balance',period,p.get('v'),float(expected))
            prior=lookup.get(f'{year}-{month-1:02d}')
            for field in fields:
                selected=view[f'fund/单月/{field}'].get(period)
                if prior or month == 1:
                    difference=values[field]-(Decimal(prior[field]) if prior else Decimal(0))
                    if difference >= 0:
                        self.observe('fund.month_from_adjacent',f'{period}/{field}',selected.get('v') if selected else 'missing',float(difference))
                    else:
                        self.observe('fund.adjustment_skipped',f'{period}/{field}',selected is None,True)
                else:
                    self.observe('fund.no_combined_period_split',f'{period}/{field}',selected is None,True)
            yago=view['fund/累计/balance'].get(f'{year-1}-{month:02d}')
            if yago:
                self.observe('fund.balance_yoy_amount',period,p.get('yoy'),float(expected)-yago['v'])
        data=get(root,'medical-services/activity.json')
        for frequency in ('annual','cumulative','monthly'):
            records=data[frequency]
            self.observe('medical_services.period_unique',frequency,len({r['period'] for r in records}),len(records))
            for row in records:
                value=row['data']
                month=row['period']
                for m in ('visits','admissions','discharges'):
                    comp=[value.get(k,{}).get(m) for k in ('hospital','public','private')]
                    if all(v is not None for v in comp):
                        self.observe('medical_services.hospital_mix',f'{frequency}/{month}/{m}',comp[0],comp[1]+comp[2],1.01 if m in ('admissions','discharges') and all(float(v).is_integer() for v in comp) else .16)
                for group, entry in value.items():
                    beds=entry.get('beds')
                    if beds is not None:
                        self.observe('medical_services.beds_domain',f'{frequency}/{month}/{group}',0<=beds<=100,True)
        stat=get(root,'dashboard/public-data/nbs.pharma-manufacturing.json')['records']
        for row in stat:
            p=row['period'][:7]
            if row.get('revenue') and row.get('profit') is not None:
                self.observe('nbs.pharma_margin',p,row['profit_margin'],100*row['profit']/row['revenue'],.015)
                for col in ('revenue','profit'):
                    view_row=view['nbs/'+col].get(p,{})
                    self.observe('nbs.official_yoy',f'{p}/{col}',view_row.get('yoy'),row.get(col+'_yoy'))
            if row.get('value_added_yoy') is not None:
                view_row=view['nbs/value_added_yoy'].get(p,{})
                self.observe('nbs.no_second_yoy',p,[view_row.get('v'),view_row.get('yoy')],[row['value_added_yoy'],None])

    def trade(self, root):
        for topic in ('api','medical-devices','vaccines'):
            folder=root/'v2'/topic
            for file in (folder/'public-data').glob('*trade*.json'):
                rows=json.loads(file.read_text())['records']
                period_counts=Counter(r['id'] for r in rows)
                self.observe('trade.provider_unique',file.name,len(period_counts),len(rows))
                for r in rows:
                    identifier=file.name+'/'+r['id']
                    a,q,p=r.get('amount'),r.get('qty'),r.get('asp')
                    if p is not None:
                        self.observe('trade.asp',identifier,p,a/q if a is not None and q and q>0 else 'invalid amount/quantity',1e-7)
                        self.observe('trade.asp_quantity_unit',identifier,bool(r.get('unit')),True)
                    self.observe('trade.direction',identifier,r['flow'] in ('X','M'),True)
                    if 'reference-history' in file.name:
                        self.observe('trade.reference_quantities_unknown',identifier,[q,p],[None,None])
                    if r.get('world'):
                        self.observe('trade.fact/world_dollars',identifier,a,r['world'][0])
                        self.observe('trade.fact/world_quantity',identifier,q,r['world'][1])
            for file in folder.glob('customs-trade-*.json'):
                legacy=json.loads(file.read_text())
                for item in legacy if isinstance(legacy,list) else []:
                    if not isinstance(item,dict):
                        continue
                    original=item.get('history',{})
                    for r in item.get('series',[]):
                        period, world=r['year'],r['world']
                        k=file.name+'/'+item['code']+'/'+str(period)+'/'+r['flow']
                        expected=original.get(str(period),item['code'])
                        scoped_fallback=(r['code']==item.get('hs6') and r['code']!=expected and len(str(r['code']))==6)
                        if scoped_fallback:
                            self.observe('trade.legacy_explicit_hs6_fallback',k,'/preview/' in (r.get('url') or ''),True)
                        else:
                            self.observe('trade.legacy_hs_version',k,r['code'],expected)
                        if r.get('partners') and world[0] and '中断' not in str(world):
                            children=sum(row[1] for row in r['partners'])
                            self.observe('trade.legacy_world_partner_balance',k,children,world[0],abs(world[0])*.0101)

    def dashboard(self, root):
        dash=get(root,'dashboard/dashboard.json')
        known={}
        for area in ('macro','operating','trade'):
            for series in dash[area]:
                assert series['id'] not in known or known[series['id']] == series, f"Series id changes meaning: {series['id']}"
                self.observe('dashboard.unique_ids_or_identical_reuse',f"{area}/{series['id']}",True,True)
                known[series['id']]=series
                rows=series.get('points',series.get('rows',[]))
                days=[r['p'] for r in rows]
                self.observe('dashboard.unique_sorted_periods',series['id'],days,sorted(set(days)))
                for row in rows:
                    self.observe('dashboard.exclude_tier4',series['id']+'/'+row['p'],(row.get('tier') or series.get('tier') or 4)<4,True)
                    if row.get('asp') is not None:
                        self.observe('dashboard.trade_asp',series['id']+'/'+row['p'],row['asp'],
                                     row['amount']/row['qty'] if row.get('qty') else 'missing denominator',1e-7)
                if area=='trade':
                    continue
                lookup={row['p']:row for row in rows}
                for row in rows:
                    period=row['p']
                    baseline=lookup.get(str(int(period[:4])-1)+period[4:]) if period[:4].isdigit() else None
                    change=row.get('yoy')
                    if change is None or not baseline or row.get('yoy_kind') not in ('同比','可比同期差值'):
                        continue
                    denominator=baseline['v']
                    if series['change_type'] in ('days','points','amount'):
                        expected=row['v']-denominator
                    else:
                        expected=100*(row['v']/denominator-1) if denominator>0 else None
                    self.observe('dashboard.comparable_growth',series['id']+'/'+period,change,expected)


def run(root):
    audit=Audit()
    audit.book(root)
    audit.macro(root)
    audit.trade(root)
    audit.dashboard(root)
    return dict(audit.checks)


if __name__=='__main__':
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[2])
    cli.add_argument('--output',type=Path)
    args=cli.parse_args()
    result=run(args.root)
    rendered=json.dumps(result,ensure_ascii=False,indent=2)+'\n'
    if args.output:
        args.output.write_text(rendered)
    else:
        print(rendered)
