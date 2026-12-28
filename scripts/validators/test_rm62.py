import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]


class Maintenance(unittest.TestCase):
    def test_periods_and_limits(self):
        rows=json.loads((ROOT/'config/operating-rm62.json').read_text())
        self.assertEqual(len({r['id'] for r in rows}),len(rows))
        for r in rows:
            self.assertTrue(r['excerpt'] and r['page'] and len(r['pdf_sha256'])==64)
        by_metric={r['metric']:r for r in rows}
        self.assertEqual(by_metric['mr_immuno_int']['qualifier'],'超过')
        self.assertEqual(by_metric['mr_cn_qoq']['period_kind'],'quarter')
        self.assertEqual([(x['value'],x['qualifier'],x['unaudited']) for x in rows if x['metric']=='zf_hz_gp'],[(-3,'约',False),(6,'约',True)])
        self.assertAlmostEqual(sum(by_metric['mr_'+k+'_sales']['value'] for k in ('cn','int')),270.97)
        self.assertAlmostEqual(sum(by_metric['mr_'+k+'_sales']['value'] for k in ('new','ivd','imaging','monitor')),269.47)

    def test_clinical_sets(self):
        db=json.loads((ROOT/'config/hematology-rm62.json').read_text())
        arms={a['id']:a for a in db['trial_arms']}
        rows=db['trial_results']
        self.assertEqual(len(set(x['id'] for x in rows)),len(rows))
        for r in rows:
            self.assertIn(r['source_id'],[s['id'] for s in db['sources']])
            if arms[r['arm_id']]['trial_id']=='NCT05396885':
                self.assertIsNone(r['comparator_arm_id'])
                self.assertIn('单臂',r['design'])
        by_endpoint={r['metric']:r for r in rows}
        self.assertEqual([by_endpoint[k]['analysis_n'] for k in ['ORR','中位 DOR（CI 上限 NE）','CRS']],[113,107,124])
        hr=[r for r in rows if r['metric']=='pfs_hr']
        self.assertEqual([x['value'] for x in hr],[0.28,0.33])
        self.assertEqual(len({x['arm_id'] for x in hr}),2)
        self.assertEqual(len({arms[x['comparator_arm_id']]['id'] for x in hr}),1)
