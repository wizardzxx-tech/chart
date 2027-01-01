"""Checks against sourced NSCLC and PD-(L)1 commercialization records."""
from copy import deepcopy
from collections import Counter
from datetime import date
import unittest

from build.dashboard import innovative_indicators
from innovative.model import ROOT, TABLES, read, validate
from innovative.oncology import market_allocations
from innovative.oncology_publish import commercial_snapshot, oncology_view


class OncologyContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tables = {name: read(name) for name in TABLES}
        cls.db = validate(cls.tables)
        cls.view = oncology_view(cls.db, date(2026, 12, 2))

    def test_cn_adc_timeline(self):
        from innovative.cn_access import integrate
        for name, rows in self.tables.items():
            self.assertEqual(rows, integrate(name, rows))
        reg = list(self.db['regulatory_events'].values())
        cn = [r for r in reg if r['region']=='CN' and r.get('product_id') in ('datroway','sac-tmt-cn')]
        self.assertEqual(len(cn), 8)
        approved = {(r['product_id'], r['period']) for r in cn
                    if r['action_kind'] in ('initial','indication_expansion')}
        self.assertEqual(approved, {('datroway','2025-08-19'), ('datroway','2026-09-29'),
                                   ('sac-tmt-cn','2024-11-22'), ('sac-tmt-cn','2025-03-04'),
                                   ('sac-tmt-cn','2025-09-30'), ('sac-tmt-cn','2026-02-02')})
        self.assertEqual(self.db['commercial_events']['CN/datroway/first-arrival/2026-04-22']['period'],'2026-04-22')
        self.assertTrue(any(r.get('product_id')=='datroway' and r['region']=='US' and r['period']=='2026-05-22' for r in reg))
        first = [r for r in self.view['regulatory_events'] if r.get('setting_id')=='tnbc-io-ineligible' and r['region']=='CN']
        self.assertEqual({(r['trial_id'],r['action_kind']) for r in first},
                         {('NCT05374512','indication_expansion'),('NCT06279364','priority_review'),
                          ('NCT06279364','application_accepted')})
        self.assertFalse(any(r.get('scope_id')=='hr-endocrine-chemo' for r in self.view['regulatory_events']))
        bad=deepcopy(self.tables)
        bad['regulatory_events'].append(dict(cn[0],id='duplicate'))
        with self.assertRaisesRegex(ValueError,'Duplicate CN event'):
            validate(bad)

    def test_cn_directory_versions(self):
        rows=list(self.db['reimbursement'].values())
        current=[r for r in rows if r['version']==2026]
        self.assertEqual(Counter(r['item_number'] for r in rows),{284:4,288:1,252:2})
        self.assertTrue(all(r['payment_standard'] is None and r['standard_marker']=='*' for r in rows))
        self.assertTrue(all(r['effective_from']=='2027-01-01' and r['agreement_end']==
                        ('2027-12-31' if r['product_id']=='sac-tmt-cn' else '2028-12-31') for r in current))
        self.assertEqual({r['scope_id'] for r in rows if r['indication_id']=='tnbc'},{'tnbc-pretreated'})
        hr=[r['original_text'].removeprefix('本品用于治疗').rstrip('。') for r in current if r['scope_id']=='hr-endocrine-chemo']
        self.assertEqual(len(hr),2)
        self.assertEqual(hr[0],hr[1])
        bad=deepcopy(self.tables)
        bad['reimbursement'][0]['payment_standard']=0
        with self.assertRaisesRegex(ValueError,'Invalid reimbursement'):
            validate(bad)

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

    def test_optitrop_design_and_decision_status(self):
        analyses = self.db["survival_analyses"]
        for nct, mechanism, populations, effect in (
            ("NCT06448312", "add_adc", (208, 205), (.35, .26, .47)),
            ("NCT06711900", "keep_pd1_replace_chemo", (229, 226), (.49, .36, .65)),
        ):
            c = self.db["trial_comparisons"][f"{nct}/main"]
            self.assertEqual(c["displacement"], mechanism)
            self.assertEqual(tuple(self.db["trial_arms"][c[f"{r}_arm_id"]]["n"] for r in ("experimental", "control")), populations)
            pfs = analyses[f"{c['id']}/PFS/ia"]
            os = analyses[f"{c['id']}/OS/ia"]
            self.assertEqual((pfs["hr"], pfs["ci_low"], pfs["ci_high"]), effect)
            self.assertEqual((pfs["result_status"], os["result_status"], os["formal_test"]), ("met", "immature", False))
        pfs = analyses["NCT06711900/main/PFS/ia"]
        self.assertEqual((pfs["cutoff"], pfs["median_exp"], pfs["median_ctl"], pfs["event_count"]),
                         ("2026-06-09", 15, 5.7, [79, 126]))
        t = self.db["trials"]["NCT05609968"]
        self.assertEqual(t["disposition"], "TERMINATED")
        self.assertIn(t["status_source_id"], self.db["sources"])
        self.assertIsNone(analyses["NCT05609968/main/PFS/final"]["hr"])
        self.assertEqual(analyses["NCT05609968/main/PFS/final"]["result_status"], "failed")

    def test_digitized_medians_and_reported_landmarks_are_reproducible(self):
        rows = [r for r in self.db["survival_curves"].values() if r.get("validation")]
        self.assertGreaterEqual(len(rows), 42)
        arms = Counter(r["analysis_id"] for r in self.db["survival_curves"].values() if r["origin"] == "digitized")
        self.assertTrue(all(n == 2 for n in arms.values()))
        risks = {r["curve_id"]:r["points"] for r in self.db["risk_tables"].values()}
        for curve in rows:
            with self.subTest(curve=curve["id"]):
                self.assertEqual(curve["points"][0], [0, 100])
                self.assertTrue(self.db["sources"][curve["source_id"]]["sha256"])
                if "/us-label/" not in curve["id"] and not curve["id"].startswith("NCT06448312/main/OS/"):
                    self.assertEqual(risks[curve["id"]][0]["month"], 0)
                expectation = curve["validation"]
                crossed = next((t for t,y in curve["points"] if y <= 50), None)
                self.assertEqual(crossed, expectation["figure_median_month"])
                if expectation["reported_median_month"] is not None:
                    self.assertAlmostEqual(crossed, expectation["reported_median_month"], delta=expectation["median_tolerance_month"])
                for obs in curve["landmarks"]:
                    self.assertGreaterEqual(curve["points"][-1][0], obs["month"])
                    self.assertAlmostEqual(next(y for t,y in reversed(curve["points"]) if t <= obs["month"]),
                                           obs["survival"], delta=curve["error_pp"])
        self.assertEqual([r["events"] for r in risks["NCT05499390/main/PFS/ia/control/digitized"]][0:4], [0, 9, 52, 69])
        os = self.db["survival_curves"]["NCT05499390/main/OS/wclc2026/control/digitized"]
        self.assertEqual(os["landmarks"], [{"month": 24, "survival": 48.0}, {"month": 36, "survival": 33.1}])
        self.assertEqual(risks[os["id"]][-1]["at_risk"], 1)
        self.assertEqual(risks["NCT05840016/main/OS/ia/experimental/digitized"][-1]["censored"], 182)

    def test_sales_grain_and_partner_revenue(self):
        rows = self.view["product_sales"]
        keys = {(r["company_id"], r["product_id"], r["region"], r["period"], r["currency"], r["window"],
                 r.get("income_type", "product"), r["geo_scope"]) for r in rows}
        self.assertEqual(len(rows), len(keys))
        items = self.db["product_sales"]
        observed = items["gilead/trodelvy/world/2026Q3/quarter/reported/USD"]
        self.assertEqual(observed["million"], 506)
        self.assertTrue(all(r["income_type"] != "product" for r in rows
                            if r["product_id"]=="padcev" and r["region"]=="us" and r["company_id"]=="astellas"))
        self.assertEqual(items["daiichi/enhertu/us/2026Q3/quarter/derived/JPY"]["million"], 145900)
        with self.assertRaisesRegex(ValueError, "Overlapping worldwide product sales"):
            commercial_snapshot([observed, {**observed, "id": "different-issuer", "company_id": "partner"}])
        dashboard = {r["id"] for r in innovative_indicators(ROOT)}
        self.assertIn("oncology-sales/trodelvy", dashboard)
        self.assertNotIn("oncology-sales/padcev", dashboard)
        self.assertIn("oncology-sales/datroway", dashboard)
        self.assertTrue(all(r["geo_scope"].startswith("Global combined") for r in rows
                            if r["product_id"] in {"enhertu", "datroway"} and r["region"] == "world"
                            and r["income_type"] == "product"))

    def test_multitumor_settings_and_source_bound_effects(self):
        self.assertEqual(set(self.view["tumors"]), {"nsclc", "tnbc", "urothelial", "sclc"})
        by_setting = self.db["treatment_settings"]
        by_trial = self.db["trials"]
        for comparison in self.view["trial_comparisons"]:
            disease=by_setting[comparison["setting_id"]]["indication_id"]
            if disease != "nsclc":
                self.assertIn(disease, by_trial[comparison["trial_id"]]["indication_ids"])
        data = self.db["survival_analyses"]
        self.assertEqual(data["NCT02819518/main/OS/final"]["population"], "PD-L1 CPS ≥10")
        self.assertEqual(data["NCT04223856/main/OS/ia"]["event_count"], [133,226])
        self.assertEqual(data["NCT02763579/main/OS/primary"]["hr"], .70)
        immature=data["NCT05382299/main/OS/ia"]
        self.assertEqual((immature["cutoff"],immature["hr"],immature["formal_test"],immature["information_fraction"]),
                         ("2025-04-02",.98,False,.37))
        self.assertEqual(data["NCT05382286/main/PFS/primary"]["cutoff"], "2025-03-03")
        first, last = (data[f"NCT06396065/main/OS/{i}"] for i in ("primary", "june26"))
        self.assertEqual((first["cutoff"],first["formal_test"],first["result_status"]),("2025-04-12",True,"failed"))
        self.assertEqual((last["cutoff"], last["hr"], last["event_count"], last["formal_test"]),
                         ("2026-06-30", .76, [149,175], False))

    def test_independent_audit_and_fit_gates(self):
        audit = {r["curve_id"]:r for r in self.view["curve_audit"]}
        self.assertEqual(set(audit),{r["id"] for r in self.view["survival_curves"] if r["origin"]=="digitized"})
        for key, expected, old in [("NCT02578680/main/PFS/5y/experimental",9.111,9.818),
                                  ("NCT02578680/main/OS/5y/experimental",21.854,21.366),
                                  ("NCT02775435/main/OS/us-label/control",11.662,12.3)]:
            row=audit[key+"/digitized"]
            self.assertAlmostEqual(row["curve_median"],expected,places=3)
            self.assertAlmostEqual(row["previous_digitization"]["median"],old,places=3)
            self.assertEqual(row["median_status"],"within_tolerance")
        self.assertTrue(all(r["median_status"] != "review" for r in audit.values()))
        self.assertTrue(all(p["status"] == "within_tolerance" for r in audit.values() for p in r["landmarks"]))
        modeled={r["analysis_id"]:r for r in self.view["survival_lab"]}
        self.assertNotIn("NCT06396065/main/OS/june26",modeled)
        self.assertNotIn("NCT06448312/main/OS/ia",modeled)
        result=modeled["NCT05499390/main/PFS/ia"]
        self.assertEqual([r["events"] for r in result["arms"]],[72,112])
        self.assertAlmostEqual(result["model_hr"],.530654,places=5)

    def test_iv_sc_and_attributable_us_sales(self):
        sales=self.db["product_sales"]
        for product, expected in [("opdivo",2693),("opdivo-qvantig",133),("yervoy",810)]:
            self.assertEqual(sales[f"bms/{product}/world/2025Q4/quarter/reported/USD"]["million"],expected)
        self.assertEqual(sales["pfizer/padcev/us/2026Q3/quarter/reported/USD"]["million"],696)
        self.assertTrue(all(r["region"]!="world" for r in self.view["product_sales"]
                            if r["company_id"]=="pfizer" and r["product_id"]=="padcev"))
