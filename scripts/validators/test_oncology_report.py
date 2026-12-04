"""The editorial queue remains source-backed and separate from published readouts."""
from datetime import date
from unittest import TestCase

from innovative.model import read
from innovative.oncology_report import report_review


class OncologyEditorialQueue(TestCase):
    def test_only_randomized_phase_three_evidence_reaches_candidates(self):
        comparison = next(r for r in read("trial_comparisons") if r["trial_id"] == "NCT05870319")
        analysis = next(r for r in read("survival_analyses")
                        if r["comparison_id"] == comparison["id"] and r["endpoint"] == "PFS" and r["chart_default"])
        trial_ids = {comparison["trial_id"], "NCT05280470"}
        trials = {r["id"]: r for r in read("trials") if r["id"] in trial_ids}
        sources = {r["id"]: r for r in read("sources") if r["id"] == analysis["source_id"]}
        tables = {"trial_comparisons": [comparison], "survival_analyses": [analysis],
                  "treatment_settings": read("treatment_settings")}
        notice = {"dataset_id": "innovative.oncology-discovery", "status": "open", "published": "2026-12-04",
                  "indicators": "肿瘤组间结果", "title": "Latest published results",
                  "url": "https://clinicaltrials.gov/api/v2/studies/NCT05870319"}
        queue = report_review(tables, trials, sources, {"3": notice, "2": {**notice,
            "url": "https://clinicaltrials.gov/api/v2/studies/NCT05280470"}}, date(2026, 12, 4))
        pending = [r for r in queue["candidates"] if r["status"] == "pending_evidence_review"]
        self.assertEqual([r["trial_id"] for r in pending], ["NCT05870319"])
        self.assertNotIn("hr", pending[0])
        self.assertIn("NCT05609968/main", queue["selection"]["nsclc"])
        self.assertNotIn(comparison["id"], queue["selection"]["nsclc"])
        self.assertFalse(queue["due"])
        self.assertTrue(report_review(tables, trials, sources, {}, date(2027, 3, 4))["due"])
