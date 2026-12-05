from copy import deepcopy
import unittest

from innovative.immunology import gap, validate_immunology
from innovative.model import TABLES, read, validate


class ImmunologyEvidenceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ids = validate({name: read(name) for name in TABLES})

    def test_receptor_composition_and_independent_il17(self):
        edges = self.ids["pathway_edges"]
        for edge in ("il12p40--il12complex", "il12p40--il23-complex", "il4ra--il4-type1", "il4ra--il4-type2"):
            self.assertEqual(edges[edge]["relation"], "shared")
        self.assertNotIn("il13--il4-type1", edges)
        self.assertEqual(edges["innate17--il17af"]["relation"], "context")
        self.assertEqual(edges["il17af--act1"]["relation"], "activation")
        self.assertNotIn("il17af--tyk2", edges)

    def test_agonism_failures_and_regulatory_evidence(self):
        self.assertEqual(self.ids["drug_target_actions"]["aldesleukin/il2r"]["action"], "agonism")
        self.assertEqual(self.ids["drug_target_actions"]["efgartigimod/fcrn"]["action"], "igg_reduction")
        self.assertEqual(self.ids["drug_target_actions"]["rituximab/b-cells"]["action"], "depletion")
        items = self.ids["target_disease_evidence"]
        self.assertEqual(items["il23/axspa/failure"]["status"], "failed")
        self.assertTrue(any(r["indication_id"] == "crohns" and r["status"] in {"failed", "safety_limit"}
                            and r["target_id"] == "il17af" for r in items.values()))
        self.assertTrue(any(r["indication_id"] == "ad" and r.get("region") == "CN" and r.get("regulatory_event_id")
                            for r in items.values()))

    def test_numeric_evidence_and_digitized_visits(self):
        results = self.ids["trial_results"]
        self.assertEqual(gap(results["NCT02277743/drug-vs-pbo/easi75/16/a"]["value"],
                             results["NCT02277743/drug-vs-pbo/easi75/16/c"]["value"]), 36.6)
        self.assertEqual(results["NCT02277743/drug-vs-pbo/easi75/8/a"]["origin"], "digitized")
        self.assertEqual(results["NCT02277743/drug-vs-pbo/easi75/16/a"]["origin"], "published")
        self.assertEqual(results["NCT03624127/drug-vs-pbo/pasi90/16/a"]["value"], 35.5)
        self.assertEqual(results["NCT03090100/drug-vs-sec/pasi90/48/a"]["value"], 84.5)
        self.assertEqual(results["NCT03090100/drug-vs-sec/pasi90/48/c"]["value"], 70.0)

    def test_comparison_rejects_mismatched_visit(self):
        ids = deepcopy(self.ids)
        ids["trial_results"]["NCT02277743/drug-vs-pbo/easi75/16/c"]["week"] = 12
        with self.assertRaisesRegex(ValueError, "Mismatched clinical comparison"):
            validate_immunology(ids)

    def test_formal_noninferiority_and_superiority(self):
        h2h = self.ids["head_to_head_comparisons"]
        week16 = h2h["NCT03478787/drug-vs-sec/pasi90/16"]
        week52 = h2h["NCT03478787/drug-vs-sec/pasi90/52"]
        self.assertEqual((week16["test"], week16["margin_pp"], week16["ci_level"]), ("noninferiority", -12, 96.25))
        self.assertEqual((week52["test"], week52["effect_pp"], week52["ci"]), ("superiority", 29.8, [20.8, 38.8]))
    def test_heads_up_corrected_primary_analysis(self):
        identifier = "NCT03738397/drug-vs-dup/easi75/16"
        comparison = self.ids["immunology_comparisons"][identifier]
        formal = self.ids["head_to_head_comparisons"][identifier]
        active_result = self.ids["trial_results"][comparison["active_result_id"]]
        control_result = self.ids["trial_results"][comparison["control_result_id"]]
        active, control = (self.ids["trial_arms"][r["arm_id"]] for r in (active_result, control_result))
        self.assertEqual((active["n"], control["n"], control["role"]), (342, 331, "active_control"))
        self.assertEqual((active_result["value"], control_result["value"]), (72.4, 62.6))
        self.assertEqual((formal["effect_pp"], formal["ci"], formal["p"], formal["test"]),
                         (9.7, [2.6, 16.7], "0.007", "superiority"))
        self.assertEqual((formal["revision"]["analysis_n"], formal["revision"]["excluded_n"]), (673, 19))
        old, = formal["previous_versions"]
        self.assertEqual((old["analysis_n"], old["p"], old["status"]), (692, "0.006", "superseded"))
        self.assertTrue(self.ids["sources"][formal["revision"]["source_id"]]["url"].endswith("/38353964/"))
        self.assertEqual(sum(r["trial_id"] == "NCT03738397" and r["endpoint_id"] == "easi75"
                             and self.ids["trial_results"][r["active_result_id"]]["week"] == 16
                             for r in self.ids["immunology_comparisons"].values()), 1)


    def test_issuer_sales_scope_and_regions(self):
        rows = [r for r in self.ids["product_sales"].values() if r.get("topic") == "immunology"]
        self.assertEqual(len(rows), len({(r["product_id"], r["period"], r["window"], r["region"]) for r in rows}))
        dup = [r for r in rows if r["product_id"] == "dupixent" and r["period"] == "2026Q3"]
        self.assertEqual({r["company_id"] for r in dup}, {"sanofi"})
        self.assertEqual(sum(r["million"] for r in dup if r["region"] != "world"), 5687)
        self.assertEqual(next(r for r in dup if r["region"] == "world")["reported_yoy"], 36.8)

    def test_dual_arm_eclipse_visits_and_immerge_landmarks(self):
        curves = self.ids["responder_curves"]
        visits = curves["eclipse-pasi90"]["comparison_ids"]
        self.assertEqual(len(visits), 15)
        comparison = self.ids["immunology_comparisons"][next(v for v in visits if v.endswith("/32"))]
        results = self.ids["trial_results"]
        self.assertTrue(all(results[comparison[f"{group}_result_id"]]["week"] == 32
                            for group in ("active", "control")))
        self.assertEqual(curves["immerge-pasi90"]["observation_type"], "landmarks")
        self.assertEqual([int(v.rsplit("/", 1)[1]) for v in curves["immerge-pasi90"]["comparison_ids"]], [16, 52])

    def test_pharma_sales_consecutive_and_partner_scope(self):
        rows = [r for r in self.ids["product_sales"].values() if r.get("topic") == "immunology"]
        global_quarters = {}
        for row in rows:
            if row["value_basis"] == "net_product_sales" and row["window"] == "quarter" and row["region"] == "world":
                global_quarters.setdefault(row["product_id"], set()).add(row["period"])
        for product in ("humira", "rinvoq", "skyrizi", "dupixent", "cosentyx"):
            periods = sorted(p for p in global_quarters[product] if product != "humira" or p >= "2014Q4")
            ordinals = [int(p[:4]) * 4 + int(p[-1]) for p in periods]
            self.assertEqual(ordinals, list(range(ordinals[0], ordinals[-1] + 1)))
        vk = {r["region"]: r for r in rows if r["product_id"] == "vyvgart" and r["period"] == "2026Q3"}
        self.assertEqual((vk["world"]["million"], vk["Greater_China"]["million"]), (1721, 24.1))
        self.assertNotEqual(vk["world"]["company_id"], vk["Greater_China"]["company_id"])

    def test_early_abbvie_percent_columns(self):
        sales = self.ids["product_sales"]
        self.assertEqual(sales["immunology/humira/world/2010"]["million"], 6508)
        for period, yoy, cer in (("2014Q4", 10.6, 14.4), ("2019Q4", 0, 0.5), ("2020Q1", 5.8, 6.4)):
            r = sales[f"immunology/humira/world/{period}"]
            self.assertEqual((r["reported_yoy"], r["cer_yoy"]), (yoy, cer))

    def test_ibd_design_and_arm_denominators(self):
        from innovative.immunology import arms_and_results

        def readings(trial, metric):
            return [(r, arms_and_results(self.ids, r))
                    for r in self.ids["immunology_comparisons"].values()
                    if r["trial_id"] == trial and r["endpoint_id"] == metric and r.get("ibd")]

        fortify, (active, control, a, c) = next(
            (row, evidence) for row, evidence in readings("NCT03105102", "crohns-cda")
            if evidence[2]["n"] == 141)
        self.assertEqual((active["week"], active["value"], control["value"], a["n"], c["n"]),
                         (52, 52, 41, 141, 164))
        self.assertEqual(fortify["ibd"]["design"], "诱导应答者再随机")
        sequence, (active, control, a, c) = readings("NCT04524611", "crohns-cda")[0]
        self.assertEqual((active["value"], control["value"], c["role"], a["n"], c["n"]),
                         (58.6, 39.5, "active_control", 128, 137))
        malformed = deepcopy(self.ids)
        malformed["trial_results"][sequence["active_result_id"]]["denominator"] = 255
        with self.assertRaisesRegex(ValueError, "Invalid IBD analysis cohort"):
            validate_immunology(malformed)

    def test_derived_sales_and_fx_evidence(self):
        sales = self.ids["product_sales"]
        q4 = sales["immunology/taltz/world/2025Q4"]
        derivation = q4["derivation"]
        self.assertEqual(q4["million"], 1052.0)
        self.assertEqual(derivation["operands_million"], [3563, 761.9, 847.6, 901.5])
        self.assertEqual(len({*q4["source_ids"]}), 4)
        bad = deepcopy(self.ids)
        bad["product_sales"][derivation["operand_ids"][1]]["currency"] = "EUR"
        with self.assertRaisesRegex(ValueError, "Invalid immunology Q4 derivation"):
            validate_immunology(bad)

    def test_antibody_pathway_receptor_specificity(self):
        edges = self.ids["pathway_edges"]
        self.assertIn("ab-baff--ab-baffr", edges)
        self.assertIn("ab-april--ab-taci", edges)
        self.assertIn("ab-april--ab-bcma", edges)
        self.assertNotIn("ab-april--ab-baffr", edges)
        self.assertNotIn("ab-fcrn--ab-bcell", edges)
        self.assertNotIn("ab-fcrn--ab-iga1", edges)
        self.assertEqual(edges["ab-fcrn--ab-igg"]["context_id"], "ab-igg")
        self.assertIn("CD20⁻", self.ids["pathway_nodes"]["ab-llpc"]["label"])

    def test_antibody_fixed_visit_and_renal_estimands(self):
        readings = self.ids["antibody_comparisons"]
        seron = readings["NCT06298552/gmg/primary"]
        self.assertEqual((seron["metrics"][0]["week"], seron["metrics"][0]["estimate"]), (4, -1.46))
        self.assertIn("三阴性", seron["population"])
        regain = readings["NCT01997229/gmg/primary"]
        self.assertEqual((regain["status"], regain["metrics"][0]["key"]), ("failed", "mg_adl_rank"))
        origin = readings["NCT04716231/igan/primary"]
        self.assertAlmostEqual(1 - origin["metrics"][0]["estimate"], .418)
        self.assertEqual(origin["metrics"][1]["values"], [-.6, -5.6])
        protect = readings["NCT03762850/igan/primary"]
        self.assertEqual(protect["control"], "Irbesartan 300 mg")
        self.assertEqual([p["key"] for p in protect["metrics"] if p["key"].endswith("_slope")], ["egfr_total_slope", "egfr_chronic_slope"])
        self.assertNotEqual(protect["metrics"][1]["ci"], protect["metrics"][2]["ci"])

    def test_antibody_prespecified_and_post_hoc_renal_evidence(self):
        rows = self.ids["antibody_comparisons"]
        visionary = {p["key"]: p for p in rows["NCT05248646/igan/primary"]["metrics"]}
        original = visionary["egfr_prespecified_slope"]
        post_hoc = visionary["egfr_post_hoc_slope"]
        self.assertEqual((original["start_week"], original["end_week"], original["estimate"], original["ci"]),
                         (4, 104, 4.5, [3.6, 5.4]))
        self.assertEqual((post_hoc["start_week"], post_hoc["end_week"], post_hoc["estimate"], post_hoc["ci"], post_hoc["p"]),
                         (0, 104, 4.7, [3.8, 5.6], None))
        origin = next(p for p in rows["NCT04716231/igan/primary"]["metrics"] if p["key"] == "kidney_composite")
        self.assertEqual((origin["values"], origin["n"], origin["statistic"], origin["estimate"], origin["ci"]),
                         ([11, 38], [214, 214], "HR", .24, [.12, .48]))
        protect = next(p for p in rows["NCT03762850/igan/primary"]["metrics"] if p["key"] == "kidney_composite")
        self.assertEqual((protect["values"], protect["statistic"]), ([18, 26], "RR"))
        tampered = deepcopy(self.ids)
        target = tampered["antibody_comparisons"]["NCT03762850/igan/primary"]["metrics"]
        target.append(deepcopy(target[-1]))
        with self.assertRaisesRegex(ValueError, "Duplicate antibody endpoint"):
            validate_immunology(tampered)

    def test_individual_immune_reset_and_exact_visit(self):
        tracks = self.ids["immune_reset_patient_tracks"]
        self.assertEqual(len(tracks), 24)
        events = tracks["castle/1-SLE"]["events"]
        self.assertEqual({x["event_type"]:x["day"] for x in events},
                         {"infusion":0,"first_zero":7,"redetection":168,"last_measurement":168})
        for row in tracks.values():
            self.assertEqual(row["last_measured_day"], max(x["day"] for x in row["measurements"]))
        castle = self.ids["immune_reset_cohorts"]["castle"]
        self.assertEqual((castle["readouts"][0]["clinical_n"], castle["readouts"][0]["free_n"]), (9,9))
        self.assertIsNone(castle["readouts"][1]["free_n"])
        self.assertEqual(castle["overlap_group"], self.ids["immune_reset_cohorts"]["nejm-case-series-2024"]["overlap_group"])
        mg = self.ids["antibody_comparisons"]["NCT03971422/gmg/sc-7"]["metrics"][0]
        self.assertEqual((mg["visit_day"], mg["day_origin"], mg["week"]), (43,1,6))

    def test_immunology_watchlist_conditions_and_trade_grain(self):
        from innovative.registry import IMMUNOLOGY_CONDITIONS, indication
        self.assertIn("igan", IMMUNOLOGY_CONDITIONS)
        self.assertEqual(indication(["IgA Nephropathy", "Lupus Nephritis", "Generalized Myasthenia Gravis"]),
                         ["gmg", "igan", "ln"])
        self.assertEqual(self.ids["molecules"]["gb20"]["company_id"], "kexing-pharma")
        cn = self.ids["product_sales"]["immunology/telitacicept/CN/2025"]
        self.assertEqual((cn["million"], cn["currency"], cn["value_basis"]), (1420, "CNY", "issuer_product_revenue"))
        self.assertEqual(self.ids["product_sales"]["immunology/trutakna/US/2026Q3"]["million"], 10.3)

    def test_antibody_separates_trial_design_safety_and_recovery(self):
        readings = self.ids["antibody_comparisons"]
        adapt = readings["NCT03669588/gmg/primary"]
        self.assertEqual(adapt["metrics"][0]["n"], [65, 64])
        self.assertEqual(adapt["safety"][0]["n"], [84, 83])
        self.assertIn("非首周期", adapt["safety"][0]["population"])
        a, b = (readings[f"NCT04281472/cidp/{i}"] for i in ("primary", "withdrawal"))
        self.assertEqual((a["design"], a["metrics"][0]["n"]), ("single_arm", [322, None]))
        self.assertEqual((b["design"], b["metrics"][0]["n"]), ("randomized_withdrawal", [111, 110]))
        flow = self.ids["antibody_curves"]["NCT04735432/igg/0"]
        self.assertEqual([(p["week"], p["value"]) for p in flow["points"] if p["week"] in (4,10)], [(4,-64.7),(10,7.8)])
        self.assertEqual(self.ids["immune_reset_cohorts"]["castle"]["treated_n"], 24)
        self.assertIsNone(self.ids["immune_reset_cohorts"]["NCT05846347"]["treated_n"])
        bd = self.ids["licensing_deals"]["remegen-vor-telitacicept"]
        self.assertEqual((bd["cash_received_million"], bd["equity_announced_million"], bd["combined_milestones_million"]), (45,80,4105))

    def test_respiratory_effect_grains_and_negative_trials(self):
        rows = self.ids["respiratory_comparisons"]
        boreas = next(r for r in rows.values() if r["label"] == "BOREAS")
        rate, first_event = boreas["exacerbations"]
        self.assertEqual((rate["kind"], rate["arm_values"], rate["estimate"], rate["ci"]),
                         ("annual_rate", [0.78, 1.10], 0.71, [0.58, 0.86]))
        self.assertEqual((first_event["kind"], first_event["estimate"]), ("first_exac_hr", 0.80))
        course = next(r for r in rows.values() if r["label"] == "COURSE")
        self.assertEqual((course["status"], course["exacerbations"][0]["ci_level"]), ("failed", 90))
        source = next(r for r in rows.values() if r["label"] == "SOURCE")
        self.assertEqual(source["status"], "failed")
        self.assertEqual(source["exacerbations"], [])
        self.assertIn("1.28", source["ocs"]["statistic"])
        bad = deepcopy(self.ids)
        bad["respiratory_comparisons"][boreas["id"]]["exacerbations"][1]["arm_values"] = [0.78, 1.10]
        with self.assertRaisesRegex(ValueError, "Invalid event measure"):
            validate_immunology(bad)

    def test_respiratory_safety_keeps_registry_denominators_and_dropout_type(self):
        rows = self.ids["respiratory_comparisons"]
        boreas = next(r for r in rows.values() if r["label"] == "BOREAS")
        safety = {item["metric"]: item for item in boreas["safety"]}
        self.assertEqual((safety["至少一次 SAE"]["values"], safety["至少一次 SAE"]["n"]),
                         ([65, 74], [469, 470]))
        self.assertEqual((safety["因 AE 退出研究"]["values"], safety["因 AE 退出研究"]["n"]),
                         ([7, 9], [468, 471]))
        self.assertIn("NCT03930732?tab=results", self.ids["sources"][safety["至少一次 SAE"]["source_id"]]["url"])
        self.assertGreaterEqual(len({r["trial_id"] for r in rows.values() if r["safety"]}), 29)
        two_week = next(r for r in rows.values() if r["label"] == "AERIFY-2" and "Q2W" in r["dose"])
        self.assertEqual(two_week["exacerbations"][0]["estimate"], 0.984)
        self.assertEqual(two_week["status"], "failed")
        self.assertEqual([self.ids["trial_arms"][two_week[k]]["n"] for k in ("active_arm_id", "control_arm_id")],
                         [326, 324])
        comparison = next(r for r in rows.values() if r["label"] == "AERIFY-2 · 当前吸烟")
        self.assertEqual(comparison["exacerbations"][0]["arm_values"], [0.654, 0.704])
        self.assertIsNone(comparison["exacerbations"][0]["estimate"])
        self.assertEqual(comparison["status"], "secondary")

    def test_respiratory_fev1_and_subgroup_cohorts(self):
        rows = self.ids["respiratory_comparisons"]
        notus = next(r for r in rows.values() if r["label"] == "NOTUS")
        w12, w52 = notus["fev1"]
        self.assertEqual((w12["week"], w12["measure"], w12["delta_ml"]), (12, "post_BD", 68))
        self.assertEqual((w52["week"], w52["n"], w52["analysis_population"]), (52, [362, 359], "endpoint_specific"))
        course = sorted((r for r in self.ids["respiratory_subgroups"].values()
                         if r["comparison_id"].startswith("NCT04039113")),
                        key=lambda r: r["low_inclusive"] or 0)
        self.assertEqual([(r["low_inclusive"], r["high_exclusive"], r["rate_ratio"]) for r in course],
                         [(None, 150, 1.19), (150, 300, 0.66), (300, None, 0.54)])
