"""Check innovative-drug identities and primary evidence arithmetic."""
from datetime import date
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from innovative.model import TABLES, alias_index, read, validate
from innovative.publish import events, latest_sales
from innovative.registry import merge


class InnovativeDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db={name:read(name) for name in TABLES}
        cls.rows=validate(cls.db)

    def test_aliases_and_relations(self):
        aliases=alias_index(self.db["molecules"])
        self.assertEqual(aliases["ozempic"],aliases["wegovy"])
        self.assertEqual(aliases["ly3298176"],aliases["zepbound"])
        self.assertEqual(aliases["gzr18"],"bofanglutide")

    def test_cross_registration_dedupes_only_matching_scope(self):
        row={"id":"NCT00000001","registry_ids":["NCT00000001","CTR00000001"],
             "protocol":"EXAMPLE-P3","sponsor":"Sponsor","indication_ids":["obesity"],"molecule_ids":["semaglutide"]}
        peer={**row,"id":"NCT00000002","registry_ids":["NCT00000002","CTR00000001"]}
        different={**row,"id":"NCT00000003","registry_ids":["NCT00000003"],"indication_ids":["t2d"]}
        result=merge([row,peer,different])
        self.assertEqual(len(result),2)
        self.assertEqual(set(result[0]["registry_ids"]),{"NCT00000001","NCT00000002","CTR00000001"})

    def test_sales_and_currency_aggregation(self):
        sales=self.rows["product_sales"]
        for name,total in (("novo",60895),("lilly",17163)):
            quarter=[r for r in sales.values() if r["company_id"]==name and r["period"]=="2026Q3"
                     and r["region"]=="world" and r["window"]=="quarter" and r["basis"]=="reported"]
            self.assertEqual(sum(r["million"] for r in quarter),total)
        item=sales["lilly/mounjaro/world/2026Q3/quarter/reported"]
        us=sales["lilly/mounjaro/us/2026Q3/quarter/reported"]["million"]
        intl=sales["lilly/mounjaro/intl/2026Q3/quarter/reported"]["million"]
        self.assertEqual(item["million"],us+intl)
        snapshot=latest_sales({**self.rows,"product_sales":{k:r for k,r in sales.items() if r["period"]<="2026Q3"}})
        self.assertAlmostEqual(snapshot["combined"]["million"],26535.307342218475,places=5)
        self.assertLess(snapshot["combined"]["comparable_products"],snapshot["combined"]["product_count"])

    def test_published_and_digitized_estimands(self):
        eligible=[r for r in self.db["trial_results"] if r["metric"]=="placebo_adjusted_weight"]
        sem=next(r for r in eligible if r["arm_id"]=="NCT03548935/sema24" and r["estimand"]=="treatment policy")
        self.assertEqual((sem["value"],sem["low"],sem["high"],sem["week"]),(-12.4,-13.4,-11.5,68))
        digital=[r for r in eligible if r["origin"]=="digitized"]
        self.assertEqual(len(digital),23)
        self.assertTrue(all(r["estimand"]=="observed visit mean" and "low" not in r for r in digital))
        self.assertFalse(any(r["arm_id"].startswith("NCT05822830") for r in eligible))

    def test_estimated_catalysts_and_license_amounts(self):
        future=events(self.db["trials"],date(2026,12,1))
        self.assertTrue(future)
        self.assertTrue(all(r["period"]>="2026-12-01" and r["date_basis"]=="registry estimated primary completion" for r in future))
        deal=self.rows["licensing_deals"]["ubt251/novo/2025-03-24"]
        self.assertEqual(deal["potential_total_million"],deal["upfront_million"]+deal["combined_milestones_million"])
        self.assertIsNone(deal["cash_received_million"])
