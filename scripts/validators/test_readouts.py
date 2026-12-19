"""Regression checks for the two COMPASSION populations and separate disclosure windows."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from innovative.model import TABLES
from innovative.readouts import add_readouts
from build.snibe import snibe_records


class ReadoutTests(unittest.TestCase):
    def test_separate_comparisons(self):
        db = {k: [] for k in TABLES}
        add_readouts(db)
        add_readouts(db)
        analyses = db['survival_analyses']
        by_trial = {(a['comparison_id'],a['endpoint']):a for a in analyses}
        self.assertEqual(len(analyses), 3)
        self.assertEqual([(a['hr'], a['ci_low'], a['ci_high']) for a in analyses],
                         [(0.62,0.49,0.8),(0.64,0.48,0.86),(0.66,0.54,0.81)])
        self.assertIsNone(by_trial['NCT04982237/main','OS']['median_exp'])
        self.assertEqual(by_trial['NCT05008783/main','OS']['analysis_stage'], 'interim')
        self.assertEqual({r['setting_id'] for r in db['trial_comparisons']},
                         {'cervical-cancer-1l','gastric-gej-1l'})
        celia, = db['alzheimer_comparisons']
        self.assertEqual(celia['status'], 'failed')
        self.assertEqual([o['p'] for o in celia['observations']], ['0.21','0.12（名义）'])
        self.assertEqual(celia['observations'][1]['estimate'], -0.54)
        celia_rows = [r for r in db['trial_results'] if r['arm_id'].startswith('NCT05399888/')]
        self.assertEqual({r['week'] for r in celia_rows}, {76})
        self.assertEqual(celia['extension_design'], 'open-label')

    def test_snibe_quarter(self):
        items = snibe_records()
        raw = {r['metric']: r['value'] for r in items if r['origin']=='Reported'}
        estimates = {r['metric']: r for r in items if r['origin']=='Estimated'}
        self.assertEqual((raw['ivd_new_domestic'],raw['ivd_sales_overseas']), (1013,2537))
        self.assertEqual(raw['ivd_overseas_reagent_yoy'], 23.58)
        for metric, amount, growth in [('ivd_mainland_sales',701000000,-3.6),
                                        ('ivd_overseas_reagent_revenue',403000000,10.2)]:
            r = estimates[metric]
            self.assertEqual((r['value'],r['period_yoy']), (amount,growth))
            self.assertNotEqual(r['source'],r['baseline_source'])
