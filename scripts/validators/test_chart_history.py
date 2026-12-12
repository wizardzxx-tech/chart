import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build.catalog import store_mix
from updaters.nbs_pharma import discover, extract


class ChartHistory(unittest.TestCase):
    def test_year_end_and_half_year_headings(self):
        source = 'https://www.stats.gov.cn/sj/zxfb/202501/t20250127_1958485.html'
        table = ('<table><tr><th>营业收入 营业成本 利润总额 比上年增长 亿元</th></tr>'
                 '<tr><td>医药制造业</td><td>25298.5</td><td>0.0</td><td>14729.6</td>'
                 '<td>2.0</td><td>3420.7</td><td>-1.1</td></tr></table>').encode()
        row = extract(table, source, 'finance', '2024-12-01', '2025-01-27', False)
        self.assertEqual((row['revenue_yoy'], row['profit_yoy']), (0, -1.1))
        with self.assertRaises(ValueError):
            extract(table, source, 'finance', '2024-11-01', '2025-01-27', False)
        link = '<a href="./202307/t20230715_1941268.html">2023年上半年规模以上工业增加值增长3.8%</a>'
        entries, _ = discover(link, '2023-07-01', '2023-08-01')
        self.assertEqual(list(entries.values())[0][:2], ('activity', '2023-06-01'))

    def test_store_mix_rejects_inconsistent_or_qualified_counts(self):
        row = dict(total=[10,[1],'披露',''], direct=[8,[1],'披露',''], franchise=[2,[1],'披露',''])
        self.assertTrue(store_mix(row))
        self.assertFalse(store_mix(dict(row,total=[9,[1],'披露',''])))
        self.assertFalse(store_mix(dict(row,direct=[8,[1],'披露下限',''])))
        self.assertFalse(store_mix(dict(row,franchise=[2,[1],'披露','含托管门店'])))
