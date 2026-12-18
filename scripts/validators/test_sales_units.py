"""Regression checks for Novo's switch to raw DKK with scaled Excel display."""
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import patch
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from innovative.sales import dkk_millions, novo_report
from innovative.sales_checks import audit_sales, validate_sales

FMT = r'* #,##0,,;* \(#,##0,,\);* "—";_(@_)'


def cell(amount, fmt=FMT):
    return NS(value=amount, number_format=fmt, coordinate='E17')


def row(region, period, amount, window='quarter', basis='reported'):
    return dict(id='/'.join((region,period,window,basis)), product_id='ozempic', company_id='novo',
                period=period, region=region, window=window, currency='DKK', basis=basis, million=amount)


class SalesUnits(unittest.TestCase):
    def test_formats(self):
        self.assertEqual(dkk_millions(cell(19205, '#,##0')),19205)
        self.assertEqual(dkk_millions(cell(19205000000)),19205)
        self.assertEqual(dkk_millions(cell(-1000000)),-1)
        self.assertEqual(dkk_millions(cell(0)),0)
        self.assertIsNone(dkk_millions(cell(None)))
        for fmt in ('0%', '0,,,'):
            with self.assertRaises(ValueError):
                dkk_millions(cell(1,fmt))

    def test_mixed_units_and_moved_totals(self):
        def grid(*rows):
            return [[cell(v,'General') if not hasattr(v,'number_format') else v for v in r] for r in rows]
        area = NS(title='Adjusted sales - Q',rows=grid(
            ['Q3 2026 adjusted sales split per area'],
            ['DKK million',None,None,'Total','US Operations','International Operations'],
            [None,None,'Ozempic®',cell(29706000000),cell(19205000000),cell(10501000000)],
            ['Total adjusted sales',None,None,cell(79195000000)]))
        reconciliation = NS(title='Sales IFRS reconciliation - Q',rows=grid(
            [None,'Ozempic®',29706,0,29706,None,-.03,-.05,None,-.03,-.05]))
        with patch('innovative.sales.load_workbook') as load:
            load.return_value.__iter__.return_value = [area,reconciliation]
            _, values = novo_report(b'test','2026Q3','https://example.org/test.xlsx')
            self.assertEqual(len(values),6)
            self.assertEqual({x['region']:x['million'] for x in values},
                             {'world':29706,'us':19205,'intl':10501})
            self.assertEqual(next(x['cer_yoy'] for x in values if x['region']=='world'),-5)
            area.rows[2][4] = cell(19205000000,'#,##0')
            with self.assertRaises(ValueError):
                novo_report(b'test','2026Q3','https://example.org/test.xlsx')

    def test_partitions_and_missing_data(self):
        good=[row(k,'2026Q3',v) for k,v in [('world',29706),('us',19205),('intl',10501),
              ('eucan',7103),('emerging',1260),('apac',869),('china-region',1269)]]
        validate_sales(good)
        self.assertNotIn('global',validate_sales(good[:2])['counts'])
        validate_sales([*good, row('us','2026Q3',300,'quarter','adjusted')])
        for k in (1,4):
            with self.assertRaises(ValueError):
                validate_sales([*good[:k],dict(good[k],million=300),*good[k+1:]])
        with self.assertRaises(ValueError):
            validate_sales([row('china-region','2026Q3',-1000000)])

    def test_period_and_growth_checks(self):
        qs = [row('world','2026Q'+str(i+1),v) for i,v in enumerate((40480,31375,29706))]
        qs += [row('world','2026Q2',71855,'ytd'),row('world','2026Q3',101561,'ytd')]
        self.assertEqual(validate_sales(qs)['counts']['rollforward'],1)
        with self.assertRaises(ValueError):
            validate_sales([*qs[:-1],dict(qs[-1],million=88906)])
        prev=row('us','2025Q3',1)
        self.assertTrue(audit_sales([prev,row('us','2026Q3',40)])['alerts'])
        with self.assertRaises(ValueError):
            validate_sales([prev,row('us','2026Q3',50000)])
