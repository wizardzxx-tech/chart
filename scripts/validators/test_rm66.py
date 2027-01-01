import json
import sys
import unittest
from pathlib import Path
from random import Random

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from build.disclosures import column_value,current,geometry
from build.operating_quality import implied
from innovative.deal_review import apply
from innovative.model import TABLES,read
from innovative.immunology import merged


def cfg(name):
    return json.loads((ROOT/'config'/(name+'.json')).read_bytes())


class Quality(unittest.TestCase):
    def test_columns(self):
        def parse(cells,cols=((300,'期末余额'),(450,'年初余额')),**kw):
            return column_value('2026-06-30',cols,cells,**kw)
        prior=(430,460,'9,000.00')
        self.assertIsNone(parse([prior]))
        for s,v in [('0',0),('0.01',.01),('-922.76',-922.76),('(1,236.10)',-1236.1),('1234567',1234567)]:
            self.assertEqual(parse([prior,(140,153,'38'),(289,321,s)]),v)
        self.assertEqual(parse([prior],[(300,'期初余额'),(450,'2026年06月30日')]),9000)
        for bad in [[(150,315,'38123,000.00')],[(360,402,'21')],[(290,310,'-')],[(280,310,'1,99')],[prior,prior]]:
            with self.assertRaises(ValueError):
                parse(bad)
        for kw in [dict(label='其他非流动合同负债'),dict(section='年初调整'),dict(cols=[(300,'2025年6月30日'),(450,'期初余额')])]:
            with self.assertRaises(ValueError):
                parse([prior],**kw)
        for k,d in cfg('operating-rm65')['reports'].items():
            self.assertEqual(geometry()[d['pdf_sha256']][0],k[9:])
            self.assertEqual(current(d),d['value'])

    def test_aliases(self):
        cfg66=cfg('operating-rm66')
        mapping=cfg66['aliases']
        self.assertFalse(set(mapping)&set(mapping.values()))
        rows={r['id']:r for r in cfg('operating-rm63')+cfg('operating-rm65')['metrics']}
        pairs=[(rows[i],rows[j])for i,j in mapping.items()if '/mr_region_'in i]
        self.assertEqual(len(pairs),24)
        for a,b in pairs:
            for field in ('period','value','unit','page','label'):
                self.assertEqual(a[field],b[field])
            self.assertEqual(a['metric'].replace('_region',''),b['metric'])

    def test_growth(self):
        rows={r['id']:r for r in cfg('operating-rm66')['metrics']}
        for r in rows.values():
            if r['metric'].endswith('_revenue_growth'):
                t=rows[r['id'].replace('_revenue_growth','_tests')]
                if r['comparison']=='同比':
                    self.assertAlmostEqual(implied(r,t),100*((100+r['value'])/(100+t['value'])-1),5)
                else:
                    self.assertIsNone(implied(r,t))
                self.assertIsNone(implied(r,dict(t,period='2025-06-30')))

    def test_bridge(self):
        db={k:read(k) for k in TABLES}
        for name in ('hematology-rm62','evidence-rm63'):
            for k,items in cfg(name).items():
                db[k]=merged(db[k],items)
        for seed in range(3):
            a=apply(db,Random(seed).shuffle)
            d=next(x for x in db['licensing_deals'] if x['id']=='hengrui/ideaya/shr4849')
            self.assertEqual((d['cash_received_million'],d['payer_paid_million']),(75,2))
            z={x['ticker']:x for x in a['license_analysis']}
            rc=z['688331.SH']
            self.assertAlmostEqual(rc['adjusted_margin'],100*(1-(250932961.89-1358721)/(5853293736.77-4462185000)))
            ib=z['01801.HK']
            self.assertIsNone(ib['adjusted_margin'])
            self.assertAlmostEqual(ib['adjusted'],ib['services']+ib['goods'])
