"""Keep exact observed periods in the research directory."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build.catalog import Catalog, coverage


class CatalogCoverage(unittest.TestCase):
    def test_report_frequency_and_actual_year_gaps(self):
        data = [{"p": p} for p in ("2020Q4","2022Q1","2022Q2")]
        result = coverage(data,"季度")
        self.assertEqual(result['observations'],3)
        self.assertEqual(result['years'],[2020,2022])
        self.assertEqual(result['gaps'], ['2021Q1','2021Q2','2021Q3','2021Q4'])
        self.assertEqual(result['latest'],'2022Q2')

    def test_native_half_years_no_imputed_q4(self):
        result = coverage([{'p':'2023-06-30'},{'p':'2025-06-30'}],'半年')
        self.assertEqual(result['gap_count'],1)
        self.assertEqual(result['gaps'],['2024H1'])
        self.assertEqual(result['years'],[2023,2025])

    def test_real_zero_and_unavailable_types(self):
        data = Catalog({'vaccines':'疫苗'})
        data.add('vaccines','x','A','月度','批',[{'p':'2026-11','v':0,'source':'https://example.org/'}],'披露')
        data.add('vaccines','y','B','月度','批',[{'p':'2026-11','v':None}],'尚未披露')
        rows = list(data.rows.values())
        self.assertEqual([r['kind'] for r in rows],['series','unavailable'])
        self.assertEqual([r['observations'] for r in rows],[1,0])
        self.assertIn('series=',rows[0]['target'])
        self.assertNotIn('series=',rows[1]['target'])
