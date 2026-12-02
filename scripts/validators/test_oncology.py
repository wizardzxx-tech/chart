"""Checks against sourced NSCLC and PD-(L)1 commercialization records."""
from copy import deepcopy
from datetime import date
import unittest

from innovative.model import TABLES, read, validate
from innovative.oncology import market_allocations
from innovative.oncology_publish import oncology_view


class OncologyContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tables = {name: read(name) for name in TABLES}
        cls.db = validate(cls.tables)
        cls.view = oncology_view(cls.db, date(2026, 12, 2))

    def test_result_and_regimen_grain(self):
        analysis = self.db["survival_analyses"]
        g = next(r for r in self.view["trial_comparisons"] if r["trial_id"] == "NCT06396065")
        outcomes = [r for r in analysis.values() if r["comparison_id"] == g["id"]]
        self.assertTrue(any(r["endpoint"] == "PFS" and r["analysis_n"] == 345 for r in outcomes))
        self.assertTrue(any(r["endpoint"] == "OS" and r["analysis_n"] == 438 and r["result_status"] == "failed" for r in outcomes))
        bad = deepcopy(self.tables)
        row = next(r for r in bad["trial_comparisons"] if r["trial_id"] == "NCT05499390")
        row["control_arm_id"] = g["control_arm_id"]
        with self.assertRaisesRegex(ValueError, "Invalid oncology control"):
            validate(bad)

    def test_cutoff_updates_and_failed_evoke(self):
        items = self.db["survival_analyses"]
        a = items["NCT05499390/main/PFS/ia"]
        b = items["NCT05499390/main/OS/wclc2026"]
        self.assertEqual((a["hr"], b["hr"], a["cutoff"], b["cutoff"]), (.51, .73, "2024-01-29", "2026-08-20"))
        self.assertEqual(items["NCT05089734/main/OS/primary"]["result_status"], "failed")

    def test_shared_sales_with_formulations_kept_separate(self):
        items = self.db["product_sales"]
        self.assertEqual(items["merck/keytruda/world/2014Q3/quarter/reported/USD"]["million"], 4)
        self.assertEqual(items["merck/keytruda/world/2026Q3/quarter/reported/USD"]["million"], 7771)
        self.assertEqual(items["merck/keytruda-qlex/world/2026Q3/quarter/reported/USD"]["million"], 830)
        self.assertNotIn("merck/keytruda-qlex/world/2025Q1/quarter/reported/USD", items)
        self.assertEqual(self.view["sales_snapshot"]["CHF"]["million"], 911)
        self.assertTrue(all(r["company_id"] not in {"novo", "lilly"} for r in self.view["product_sales"]))

    def test_registered_comparisons_and_curve_evidence(self):
        ids = {r["id"] for r in self.view["trials"]}
        self.assertTrue(all(r["trial_id"] in ids for r in self.view["trial_comparisons"]))
        rows = self.db["survival_curves"]
        label = rows["NCT02578680/main/OS/us-label/experimental/digitized"]
        self.assertEqual(label["origin"], "digitized")
        self.assertIn("figure 5", label["locator"])
        self.assertTrue(self.db["sources"][label["source_id"]]["sha256"])
        ha = rows["NCT05184712/main/OS/final/experimental/digitized"]
        self.assertEqual(ha["landmarks"][1], {"month": 24, "survival": 35.3})
        bad = deepcopy(self.tables)
        next(r for r in bad["survival_curves"] if r["id"] == label["id"])["points"] = [[0, 100], [1, 80], [2, 81]]
        with self.assertRaisesRegex(ValueError, "increasing survival"):
            validate(bad)

    def test_market_structure_does_not_present_unknown_totals(self):
        self.assertTrue(all(r["modeled_patients"] is None and r["modeled_revenue"] is None for r in self.view["market_model"]))
        segments = self.view["market_segments"][:1]
        sid = segments[0]["id"]
        routes = [r for r in self.view["treatment_displacement"] if r["segment_id"] == sid][:2]
        with self.assertRaisesRegex(ValueError, "more than once"):
            market_allocations(segments, [{**r, "share": .6} for r in routes])
