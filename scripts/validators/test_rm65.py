"""Reproduce balances and receipts independently of order or the web views."""
import json
import random
import sys
import unittest
from copy import deepcopy
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from build.disclosures import current,enrich,BALANCE
from build.operating_bridges import additions
from innovative.model import TABLES,read
from innovative.immunology import merged
from innovative.deal_review import apply,unique


def config(name):
    return json.loads((ROOT/'config'/f'{name}.json').read_bytes())


class Evidence(unittest.TestCase):
    def test_columns(self):
        reports=config('operating-rm65')['reports']
        self.assertEqual(len(reports),240)
        for key,d in reports.items():
            self.assertLess(key[9:],d['published'])
            self.assertEqual(current(d),d['value'])
        self.assertEqual(sum(current(d) is not None for d in reports.values()),238)
        a=reports['688575.SH2023-06-30']
        for change in [dict(header='母公司资产负债表 单位元'),dict(header='合并资产负债表 调整数 元'),
                       dict(value=526345867.05),dict(row='合同负债 38179,504,789.06')]:
            with self.assertRaises(ValueError):
                current({**a,**change})

    def test_periods(self):
        rows=json.loads((ROOT/'v2/update-center/operating-metrics.json').read_bytes())['records']
        for version in [62,63,64]:
            rows.extend(config('operating-rm'+str(version)))
        rows.extend(additions(rows))
        prior={r['id']:r['value'] for r in rows if r['metric']==BALANCE}
        enrich(rows)
        ix=unique(rows,'id')
        self.assertEqual(len(prior),206)
        self.assertEqual([k for k,v in prior.items() if ix[k]['value']!=v],['688575.SH/2023-06-30/'+BALANCE+'/point'])
        self.assertEqual(sum(r['ticker']=='300676.SZ' and r['metric']==BALANCE for r in rows),15)
        for r in rows:
            if r['metric']==BALANCE:
                self.assertTrue(r['point_in_time'])
                self.assertEqual(r['available_on'],r['published'])
            if r['metric']=='mr_gross':
                prefix=r['id'].split('mr_gross')[0]
                self.assertEqual(r['value'],sum(ix[x]['value'] for x in r['input_ids']))
                self.assertEqual(r['value']-ix[prefix+'mr_long/point']['value'],ix[prefix+BALANCE+'/point']['value'])
        for d,b in [('2025-12-31/ivd_segment_revenue/annual',13512829343),('2026-06-30/ivd_segment_revenue/half',6264343181)]:
            r=ix['300760.SZ/'+d]
            self.assertAlmostEqual(r['period_yoy'],100*(r['raw_cny']/b-1))
        for k,v in [('equipment',28.31),('service',5.3),('international',12.31)]:
            r=ix['688271.SH/2026-09-30/uih_'+k+'/quarter']
            self.assertEqual(r['value'],v)
            self.assertFalse(r['point_in_time'])

    def test_events(self):
        db={k:read(k) for k in TABLES}
        for name in ('hematology-rm62','evidence-rm63'):
            for k,items in config(name).items():
                db[k]=merged(db[k],items)
        a=apply(db)
        ref=deepcopy(db['licensing_deals']+a['deals'])
        for seed in range(5):
            b=apply(db,random.Random(seed).shuffle)
            self.assertEqual(ref,db['licensing_deals']+b['deals'])
        ix=unique(ref,'id')
        for k,v in [('ubt251/novo/2025-03-24',202.5),('izalontamab-brengitecan/bms',1300),
                    ('hengrui/bms/2026-05',600),('hengrui/braveheart/hrs1893',32.5),
                    ('innovent/pfizer/2026-05',650),('zelgen/abbvie/zg006',110)]:
            self.assertEqual(ix[k]['cash_received_million'],v)
        bms=ix['hengrui/bms/2026-05']
        brave=ix['hengrui/braveheart/hrs1893']
        self.assertEqual((bms['payer_paid_million'],brave['payer_paid_million']),(600,41.5))
        self.assertEqual((brave['equity_million'],brave['equity_fair_value_million']),(32.5,25.7))
        self.assertEqual([e['payer_iprd'] for e in bms['payment_events'] if e.get('payer_iprd')],[775])
        self.assertEqual([e['payer_accrued'] for e in brave['payment_events'] if e.get('payer_accrued')],[1])
        with self.assertRaises(ValueError):
            apply(db,lambda rows:rows.append(rows[0]))
        self.assertIsNone(next(x for x in a['license_analysis'] if x['cash']==4343)['adjusted_growth'])
