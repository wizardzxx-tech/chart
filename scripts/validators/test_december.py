"""Protect reviewed head-to-head, extension and recalculated financial evidence."""
from pathlib import Path
from unittest.mock import patch
import subprocess,sys,unittest

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from innovative.model import TABLES
from innovative.readouts import add_readouts
from updaters.operating_metrics import extract

class December(unittest.TestCase):
    def test_arms_and_extensions(self):
        db={k:[] for k in TABLES}
        add_readouts(db)
        add_readouts(db)
        head=[r for r in db['trial_results'] if r['arm_id'].startswith('NCT06662383/')]
        self.assertEqual(len(head),28)
        self.assertTrue(all(r['week']==80 and r['arm_id']!=r['comparator_arm_id'] for r in head))
        self.assertFalse(any('placebo' in r['metric'] for r in head))
        for group,values in [('obesity-t2d',[-22.8,-17.3]),('obesity-no-t2d',[-28.9,-23.5])]:
            self.assertEqual([r['value'] for r in head if r['group']==group and r['metric']=='weight' and r['estimand']=='efficacy'],values)
        self.assertEqual([r['value'] for r in head if r['metric']=='ae_discontinuation'],[7.9,3.9])
        lte=[r for r in db['trial_results'] if r['arm_id']=='NCT03887455/lte5']
        self.assertEqual(len(lte),19)
        self.assertTrue(any(r.get('external')=='ADNI' and r['value']==-2.05 and r['window']=='5 年' for r in lte))
        self.assertTrue(all('开放' in r['design'] for r in lte))

    def test_period(self):
        with patch('updaters.operating_metrics.pages',return_value=['2026年前三季度，公司自产化学发光仪器新增装机1787台，其中国内新增装机1197台，海外新增装机590台。']):
            rows=extract('688575.SH','2026年第三季度报告','2026-10-29','https://example.org',b'')
        self.assertEqual(sorted((r['value'],r['period_kind'])for r in rows if r['metric'].startswith('ivd_new_')),[(590,'9m'),(1197,'9m')])

    def test_sales(self):
        subprocess.run(['node','scripts/validators/novo.mjs'],cwd=ROOT,check=True)

    def test_queue_retains_failures(self):
        from research.review_status import reconcile
        row=dict(dataset_id='operating.metrics',status='Partial success',detail='19 份来源文件待审核。 成功 9/14，失败 5。')
        reconcile([row],{'k':dict(dataset_id='operating.metrics',status='open')})
        self.assertEqual(row['detail'],'1 份来源文件待审核。 成功 9/14，失败 5。')
        self.assertEqual(row['status'],'Partial success')
