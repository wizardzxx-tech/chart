import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build.icl_outsourcing import SOURCE, build, penetration


class Outsourcing(unittest.TestCase):
    def setUp(self):
        self.raw = json.loads(SOURCE.read_text())
        self.rows = {r['id']: r for r in build(self.raw)['records']}

    def test_termination_and_reprint(self):
        awards = [r for r in self.rows.values() if r['project_id'] and r['stage']=='中标']
        self.assertEqual([r['lot'] for r in awards if r['active_award']], [1])
        self.assertEqual([r['payment_pct'] for r in awards], [17,20])
        self.assertEqual([r['current_payment_pct'] for r in awards], [17,None])
        self.assertEqual(awards[1]['terminated_on'],'2026-12-23')
        doc = self.raw['documents']['xs26a']
        self.raw['documents']['duplicate'] = dict(doc,source_url=doc['reprints'][0]['url'],notice_date='2026-12-18')
        self.raw['events'].append(dict(next(x for x in self.raw['events'] if x['id']=='xs26a-1'),
                                       id='reposted', document='duplicate',previous=None))
        with self.assertRaises(ValueError):
            build(self.raw)

    def test_cross_package(self):
        next(r for r in self.raw['events'] if r['document']=='xs26z')['previous']='xs26a-1'
        with self.assertRaises(ValueError):
            build(self.raw)

    def test_rates(self):
        for k,values in [('xs25-all',(83,17,83,None)),('dt24-all',(76,24,76,None)),
                         ('dt26-1',(82,None,None,18)),('dt26-2',(67,None,None,33))]:
            r=self.rows[k]
            self.assertEqual(tuple(r[f] for f in ('raw_pct','payment_pct','reduction_pct','inferred_pct')),values)
        self.assertNotEqual(self.rows['xs25-all']['tariff'], self.rows['xs26a-1']['tariff'])
        self.assertEqual(self.rows['xs26a-1']['previous'],'xs26t-1')
        self.assertEqual([self.rows['xs26t-'+str(i)]['budget_yuan'] for i in [1,2]],[960000,560000])
        self.assertTrue(all(r['award_yuan'] is r['settlement_yuan'] is r['penetration_pct'] is None
                            for r in self.rows.values()))
        self.raw['events'][-1]['payment_pct']=33
        with self.assertRaises(ValueError):
            build(self.raw)

    def test_matched_volume(self):
        sent=dict(hospital='a',start='2025-12-01',end='2025-12-31',scope='检验',unit='项',quantity=10)
        total=dict(sent,quantity=40)
        self.assertEqual(penetration(sent,total),25)
        for k in ('hospital','start','end','scope','unit'):
            self.assertIsNone(penetration(sent,dict(total,**{k:'other'})))
        self.assertIsNone(penetration(sent,dict(total,quantity=0)))
        self.assertIsNone(penetration(None,total))
