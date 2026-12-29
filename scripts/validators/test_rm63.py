import json
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
def data(k):
    return json.loads((ROOT/'config'/f'{k}.json').read_bytes())

class RM63(unittest.TestCase):
    def test_cohorts(self):
        old=data('hematology-rm62')['trial_results']
        rows=old+data('evidence-rm63')['trial_results']
        self.assertEqual(len(rows),len({x['id'] for x in rows}))
        self.assertEqual({x['analysis_n']:x['value']for x in rows if x['metric']=='ORR'},{129:83,113:95})
        self.assertEqual([x['analysis_n'] for x in rows if x['metric']=='IEC-HS'],[124])
        self.assertEqual(sum(next(x['reasons']for x in rows if 'reasons'in x).values()),12)
        med=[x for x in rows if x['metric']=='中位 PFS']
        self.assertEqual([x['value']for x in med],[None,None,24])
        self.assertEqual([x['value_status']for x in med],['NE','NE',None])
        self.assertEqual(sum(x['analysis_n'] for x in med),864)
        self.assertEqual(len({x['arm_id'] for x in med}),3)
        self.assertEqual([x['value']for x in rows if x['metric']=='死亡人数'],[30,34,59])
        self.assertTrue(all('os_hr'!=x['metric']for x in rows))
    def test_operations(self):
        rows=data('operating-rm63')
        self.assertEqual([r['value']for r in rows if r.get('input_ids')],[18,10])
        self.assertTrue(all(r['period_kind']=='quarter' for r in rows if r.get('input_ids')))
        self.assertEqual([r['qualifier']for r in rows if r['metric'].endswith('_output')],['约','超过','可达'])
        d=data('evidence-rm63')['licensing_deals']
        self.assertEqual([x['upfront_million'] for x in d],[None,100])
        self.assertTrue(all(x['cash_received_million'] is None for x in d))
