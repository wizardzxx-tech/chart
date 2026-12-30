"""Check innovative-drug identities and primary evidence arithmetic."""
from datetime import date
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from innovative.model import TABLES, alias_index, read, validate
from innovative.publish import events, glp_topic, latest_sales
from innovative.registry import merge, normalize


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
        self.assertEqual(aliases["vct220"],aliases["cx11"])

    def test_cross_registration_dedupes_only_matching_scope(self):
        row={"id":"NCT00000001","registry_ids":["NCT00000001","CTR00000001"],
             "protocol":"EXAMPLE-P3","sponsor":"Sponsor","indication_ids":["obesity"],"molecule_ids":["semaglutide"]}
        peer={**row,"id":"NCT00000002","registry_ids":["NCT00000002","CTR00000001"]}
        different={**row,"id":"NCT00000003","registry_ids":["NCT00000003"],"indication_ids":["t2d"]}
        result=merge([row,peer,different])
        self.assertEqual(len(result),2)
        self.assertEqual(set(result[0]["registry_ids"]),{"NCT00000001","NCT00000002","CTR00000001"})

    def test_ibi3042_experimental_role_and_t2d_in_registry_projection(self):
        nct = "NCT07975344"
        protocol = {
            "identificationModule": {"nctId": nct, "briefTitle": "IBI3042 Study in Type 2 Diabetes Mellitus Participants"},
            "designModule": {"studyType": "INTERVENTIONAL", "phases": ["PHASE1"]},
            "conditionsModule": {"conditions": ["Diabetes Mellitus (Type 2)"]},
            "statusModule": {"lastUpdatePostDateStruct": {"date": "2026-12-04"}},
            "armsInterventionsModule": {
                "armGroups": [
                    {"label": "Semaglutide", "type": "ACTIVE_COMPARATOR"},
                    {"label": "Investigational Drug: IBI3042", "type": "EXPERIMENTAL"},
                ],
                "interventions": [
                    {"name": "Semaglutide", "armGroupLabels": ["Semaglutide"]},
                    {"name": "IBI3042", "armGroupLabels": ["Investigational Drug: IBI3042"]},
                ],
            },
        }
        normalized, _ = normalize({"protocolSection": protocol}, alias_index(self.db["molecules"]))
        seed = self.rows["trials"][nct]
        for field, expected in (("molecule_ids", ["ibi3042"]), ("active_comparator_molecule_ids", ["semaglutide"]),
                                ("indication_ids", ["t2d"]), ("phases", ["PHASE1"])):
            self.assertEqual((normalized[field], seed[field]), (expected, expected))
        comparator = self.rows["trial_arms"][f"{nct}/active-comparator"]
        self.assertEqual((comparator["molecule_id"], comparator["role"], comparator["route"]),
                         ("semaglutide", "comparator", "oral"))

    def test_sales_and_currency_aggregation(self):
        sales=self.rows["product_sales"]
        for name,total in (("novo",60895),("lilly",17163)):
            quarter=[r for r in sales.values() if r["company_id"]==name and r["period"]=="2026Q3"
                     and r["region"]=="world" and r["window"]=="quarter" and r["basis"]=="reported"
                     and glp_topic(self.rows["products"][r["product_id"]])]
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
        self.assertEqual(sum(r["series_role"]=="benchmark" for r in digital),23)
        self.assertTrue(all(r["estimand"]=="observed visit mean" and "low" not in r for r in digital))
        self.assertFalse(any(r["arm_id"].startswith("NCT05822830") for r in eligible))

    def test_report_data_preserves_estimands_and_source_differences(self):
        results=self.db["trial_results"]
        contrasts=lambda arm:{r["estimand"]:r["value"] for r in results
                              if r["arm_id"]==arm and r["metric"]=="placebo_adjusted_weight"}
        self.assertEqual(contrasts("NCT05869903/o36"),{"efficacy":-11.5,"treatment regimen":-9.1})
        self.assertEqual(contrasts("NCT05564117/oral-25"),{"trial product":-13.9,"treatment policy":-11.4})
        self.assertEqual(contrasts("NCT06841445/main-dose3"),{"efficacy":-9.8,"treatment policy":-9.3})
        old=next(r for r in results if r["arm_id"]=="NCT05869903/o6" and r.get("previous_versions"))
        self.assertEqual((old["value"],old["previous_versions"][0]["value"]),(-5.5,-5.4))
        xw014=[r for r in results if r["arm_id"].startswith("NCT05579314")]
        self.assertEqual({r["metric"] for r in xw014},{"weight"})
        self.assertIn(-5.57,{r["value"] for r in xw014})
        vct=[r for r in results if r["arm_id"]=="NCT06569355/main-dose4" and r["metric"]=="placebo_adjusted_weight"]
        self.assertEqual(next(r["value"] for r in vct if r["origin"]=="published"),-8.11)
        self.assertEqual([r["week"] for r in sorted(vct,key=lambda r:r["week"]) if r["series_role"]=="visit-curve"],[0,2,4,6,8,12,16])

    def test_estimated_catalysts_and_license_amounts(self):
        future=events(self.db["trials"],date(2026,12,1))
        self.assertTrue(future)
        self.assertTrue(all(r["period"]>="2026-12-01" and r["date_basis"]=="registry estimated primary completion" for r in future))
        deal=self.rows["licensing_deals"]["ubt251/novo/2025-03-24"]
        self.assertEqual(deal["potential_total_million"],deal["upfront_million"]+deal["combined_milestones_million"])
        if deal.get("payment_events"):
            self.assertEqual(deal["cash_received_million"],202.5)
            self.assertEqual(sum(e["net_cash_received"] or 0 for e in deal["payment_events"]),202.5)
        else:
            self.assertIsNone(deal["cash_received_million"])

    def test_report_selection_evidence_matches_published_rows(self):
        results=self.db["trial_results"]
        arms=self.rows["trial_arms"]
        rules=read("clinical_report_selection")
        self.assertEqual(len(rules),len({r["id"] for r in rules}))
        for rule in rules:
            with self.subTest(rule=rule["id"]):
                self.assertTrue(rule["source"]["url"].startswith("https://"))
                self.assertTrue(rule["source"]["locator"])
                scoped={r["arm_id"] for r in results if r["group"]==rule["group"] and r["week"]==rule["week"]
                        and r["metric"] in ("weight","placebo_adjusted_weight") and r.get("series_role")!="benchmark"
                        and arms[r["arm_id"]]["molecule_id"] and arms[r["arm_id"]]["trial_id"]==rule["trial_id"]}
                self.assertTrue(scoped)
                self.assertTrue(set(rule["arms"])<=scoped)
        for arm,end in (("NCT03548935/sema24",68),("NCT04184622/tirz15",72)):
            for metric in ("weight","placebo_adjusted_weight"):
                curve=[r for r in results if r["arm_id"]==arm and r.get("series_role")=="benchmark" and r["metric"]==metric]
                weeks=[r["week"] for r in curve]
                self.assertEqual(len(weeks),len(set(weeks)))
                self.assertEqual((min(weeks),max(weeks)),(0,end))
                self.assertTrue(all(r["origin"]=="digitized" and r["error_pp"]>0 for r in curve))
