"""Exercise publication twice against the retained seed and event ledger."""
import json
from pathlib import Path
import sys
import unittest

repo=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(repo/'scripts'))
from innovative.model import TABLES,read
from innovative.immunology import merged
from innovative.deal_review import apply,unique
from build.operating_bridges import additions


class Maintenance(unittest.TestCase):
    def test_licensing(self):
        db={k:read(k) for k in TABLES}
        for name in ('hematology-rm62','evidence-rm63'):
            for k,items in json.loads((repo/'config'/f'{name}.json').read_bytes()).items():
                db[k]=merged(db[k],items)
        def snapshot():
            extra=apply(db)
            return unique(db['licensing_deals']+extra['deals'],'id')
        rows=snapshot()
        before=json.dumps(rows,sort_keys=True)
        self.assertEqual(before,json.dumps(snapshot(),sort_keys=True))
        self.assertTrue(all(d.get('program_label') or d.get('title') for d in rows.values()))
        u=rows['ubt251/novo/2025-03-24']
        self.assertEqual((u['upfront_million'],u['cash_received_million']),(200,202.5))
        ev=u['payment_events']
        self.assertEqual([e['net_cash_received'] for e in ev if e['net_cash_received'] is not None],[180,13.5,9])
        self.assertEqual([(e['accounting_period'],e['revenue_recognized']) for e in ev if e['revenue_recognized']],[('2026H1',15)])
        self.assertAlmostEqual(u['ex_license_growth_pct'],-.34,2)
        self.assertAlmostEqual(u['license_decline_share_pct'],98.5,1)
        self.assertEqual(rows['izalontamab-brengitecan/bms']['cash_received_million'],1300)
        self.assertEqual(rows['zelgen/abbvie/zg006']['cash_received_million'],110)
        sobi=[v for k,v in rows.items() if 'ribo-sobi' in k]
        self.assertEqual(len(sobi),1)
        self.assertIsNone(sobi[0].get('cash_received_million'))
        self.assertEqual(sobi[0]['exercise_per_program_million'],20)
        self.assertEqual(sobi[0]['option_continuation_per_program_million'],15)
        self.assertIsNone(rows['ribo-bayer-2026-12-16'].get('upfront_million'))
        with self.assertRaises(ValueError):
            unique(ev+ev[:1],'event_id')

    def test_bridges(self):
        base=json.loads((repo/'v2/update-center/operating-metrics.json').read_bytes())['records']
        for v in (62,63,64):
            base.extend(json.loads((repo/'config'/f'operating-rm{v}.json').read_bytes()))
        r=additions(base)
        self.assertEqual(r,additions(base+r))
        def at(ticker,date,metric):
            return next(x for x in r if x['ticker'].startswith(ticker) and x['period']==date and
                        x['period_kind']=='quarter' and x['metric']==metric)['value']
        for key,value in [('ivd_new_domestic',496),('ivd_new_overseas',272),('clia_stock_change',474),
                          ('clia_unexplained',294),('line_unexplained',1)]:
            self.assertEqual(at('688575','2026-09-30',key),value)
        for key,change in [('ivd_new_domestic',-7.84),('ivd_sales_overseas',27.12)]:
            self.assertAlmostEqual(100*(at('300832','2026-09-30',key)/at('300832','2025-09-30',key)-1),change,2)
        self.assertEqual(at('300463','2026-06-30','mac_lab_delivered_net'),8)
        for qualifier in ['超','至少','近','约','不超过']:
            row=next(v for v in base if v['id']=='688575.SH/2026-06-30/ivd_total_global/point')
            row['qualifier']=qualifier
            with self.assertRaises(ValueError):
                additions(base)
