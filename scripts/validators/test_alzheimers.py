"""Independently reconcile published arms, visits, source scales and diagnostic counts."""
from datetime import date
from pathlib import Path
import sys
import json
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from innovative.alzheimers import evidence, slowing, view
from innovative.model import DATA, TABLES, read, validate


class AlzheimerContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ids = validate({name: read(name) for name in TABLES})
        cls.report = view(cls.ids, evidence(DATA)["research"], date(2026,12,11))

    def test_endpoint_profile_sources_and_scale_directions(self):
        guide = json.loads((DATA.parent / "endpoints/library.json").read_text())
        definitions = guide["endpoint_definitions"]
        self.assertEqual((definitions["cdr-sb"]["range"], definitions["cdr-sb"]["direction"]), ([0,18], "越低越好"))
        self.assertEqual((definitions["iadrs"]["range"], definitions["iadrs"]["direction"]), ([0,144], "越高越好"))
        self.assertEqual(definitions["mgadl"]["threshold"]["type"], "individual_change")
        self.assertEqual(definitions["easi75"]["threshold"]["type"], "responder")
        for profile in guide["disease_endpoint_profiles"].values():
            self.assertTrue(set(profile["core"]) <= set(profile["metrics"]) <= definitions.keys())
            self.assertTrue(guide["sources"][profile["source"]]["url"].startswith("https://"))
            self.assertEqual(set(profile["groups"]), {"primary", "supportive", "safety", "biomarkers"})
            self.assertCountEqual([key for group in profile["groups"].values() for key in group], profile["metrics"])
        for definition in definitions.values():
            self.assertTrue(guide["sources"][definition["source"]]["url"].startswith("https://"))
            self.assertTrue(guide["sources"][definition["case"]["source"]]["url"].startswith("https://"))

    def test_slowness_and_failed_pet_pairs_are_distinct(self):
        readouts = self.ids["alzheimer_comparisons"]
        clarity = readouts["NCT03887455/main"]
        cdr, amyloid = clarity["observations"][:2]
        self.assertEqual((cdr["values"], cdr["estimate"], cdr["ci"]), ([1.21,1.66], -.45, [-.67,-.23]))
        self.assertAlmostEqual(slowing(*cdr["values"], cdr["estimate"]), 27.1084337349)
        self.assertIsNone(slowing(0,0))
        self.assertFalse(amyloid["match_population"])
        self.assertEqual(amyloid["n"], [354,344])
        for nct, expected in (("NCT03444870",-66.44),("NCT03443973",-56.46)):
            comp = readouts[nct+"/main"]
            self.assertEqual(comp["status"],"failed")
            self.assertEqual(next(r["estimate"] for r in comp["observations"] if r["key"]=="amyloid"),expected)

    def test_donanemab_pet_population_and_progression_risk_sets(self):
        comparisons = self.ids["alzheimer_comparisons"]
        for key, expected, n in (("main", -86.33, [614, 690]), ("low-tau", -88.2, [433, 470])):
            row = comparisons[f"NCT04437511/{key}"]
            amyloid = next(result for result in row["observations"] if result["key"] == "amyloid")
            self.assertEqual((amyloid["estimate"], amyloid["n"], amyloid["match_population"]), (expected, n, False))
            self.assertAlmostEqual(amyloid["values"][0] - amyloid["values"][1], expected)
            for i, role in enumerate(("active", "placebo")):
                normalized = self.ids["trial_results"][f"NCT04437511/{key}/amyloid/{role}"]
                self.assertEqual((normalized["value"], normalized["analysis_n"]), (amyloid["values"][i], n[i]))
        main, low = self.report["progression_curves"]
        self.assertEqual(main["risk_days"], [60, 120, 180, 240, 360, 480])
        self.assertEqual([arm["number_at_risk"][-1] for arm in main["arms"]], [474, 462])
        self.assertEqual([arm["number_at_risk"][-1] for arm in low["arms"]], [335, 345])
        self.assertEqual([arm["points"][-1] for arm in main["arms"]], [[540, 25.6], [540, 36.4]])
        self.assertIn("/figure/", self.report["sources"][main["source_id"]]["url"])

    def test_donanemab_primary_models_and_visit_denominators(self):
        for key, cdr, baseline, visit in (("main", 28.9, [794, 838], [598, 672]),
                                           ("low-tau", 36.0, [546, 569], [424, 459])):
            row = self.ids["alzheimer_comparisons"][f"NCT04437511/{key}"]
            by_key = {item["key"]: item for item in row["observations"]}
            self.assertEqual(row["primary"], "iadrs")
            self.assertEqual(by_key["cdr-sb"]["relative_slowing"], cdr)
            self.assertEqual((by_key["cdr-sb"]["n"], by_key["cdr-sb"]["visit_n"]), (baseline, visit))
            self.assertIn("MMRM", by_key["cdr-sb"]["locator"])
            self.assertIn("NCS2", by_key["iadrs"]["locator"])

    def test_graduate_mri_safety_uses_trial_specific_denominators(self):
        for trial, n, e, h, symptomatic in (
            ("NCT03444870", [497, 476], [119, 8], [118, 59], [26, 0]),
            ("NCT03443973", [496, 470], [128, 18], [109, 57], [24, 2]),
        ):
            by_key = {item["key"]: item for item in self.ids["alzheimer_comparisons"][trial+"/main"]["observations"]}
            for key, events in (("aria-e", e), ("aria-h", h), ("symptomatic-aria-e", symptomatic)):
                row = by_key[key]
                self.assertEqual((row["events"], row["n"]), (events, n))
                self.assertEqual(row["values"], [round(100*count/total, 1) for count, total in zip(events,n)])

    def test_actual_visits_and_original_checksum(self):
        for curve in self.report["curves"]:
            periods = [p["time"] for p in curve["points"]]
            self.assertEqual(periods, [0,3,6,9,12,15,18] if curve["time_unit"]=="月" else [0,12,24,36,52,64,76])
            self.assertTrue(self.report["sources"][curve["source_id"]]["sha256"])

    def test_diagnostic_and_sales_denominators(self):
        diag, = self.report["diagnostics"]
        (tp,fp),(i1,i2),(fn,tn) = diag["counts"]
        self.assertEqual(tp+fp+i1+i2+fn+tn, diag["n"])
        expected = [100*tp/(tp+fp),100*tn/(tn+fn),100*tp/(tp+fn),100*tn/(tn+fp)]
        self.assertEqual([round(r,1) for r in expected],
                         [diag[k] for k in ("ppv","npv","sensitivity_definite","specificity_definite")])
        keys = [(r["product_id"],r["period"],r["region"],r["window"],r["income_type"]) for r in self.report["sales"]]
        self.assertEqual(len(keys),len(set(keys)))
        sales = {r["id"]: r for r in self.report["sales"]}
        for row in sales.values():
            if row.get("input_ids"):
                inputs = [sales[key] for key in row["input_ids"]]
                self.assertEqual([x["period"] for x in inputs],[f"{row['period']}Q{i}" for i in range(1,5)])
                for x in inputs:
                    self.assertEqual([x[k] for k in ("product_id","region","currency","income_type")],
                                     [row[k] for k in ("product_id","region","currency","income_type")])
                self.assertEqual(sum(x["million"] for x in inputs), row["million"])
        leq = [r for r in self.report["sales"] if (r["product_id"],r["period"],r["region"])==("leqembi","2026Q3","world")]
        self.assertEqual([(r["million"],r["company_id"],r["income_type"]) for r in leq], [(202,"eisai","product")])
