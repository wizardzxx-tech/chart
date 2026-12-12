import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from build.reliability import classify, release
from validators.data import material
from research.review_status import reconcile
from updaters.innovative_review import lilly_notices

class Reliability(unittest.TestCase):
    def test_release_never_infers_unpublished(self):
        r=dict(data_frequency='monthly',latest_data_period='2024-01',frontend_binding='topic_resource')
        r['expected_release_date']=release(r)
        self.assertEqual(r['expected_release_date'],'2024-04-14')
        self.assertEqual(classify(r,'2025-03-02')[0],'overdue_check')
        r.update(subtasks=[dict(status='unpublished')])
        self.assertEqual(classify(r,'2025-03-02')[0],'not_released')
        r.update(status='Source unavailable')
        self.assertEqual(classify(r,'2025-03-02')[0],'source_failed')
        self.assertIsNone(release(dict(r,latest_data_period='2028（目标）')))
    def test_currency_metadata(self):
        from build.catalog import currency
        for code in ('USD','GBP','EUR','CHF','DKK'):
            self.assertEqual(currency(code+' 百万'),code)
        self.assertEqual(currency('万元／吨'),'CNY')
        self.assertEqual(currency('美元／kg'),'USD')
        self.assertEqual(currency('万吨'),'')
    def test_materiality(self):
        spec={'dataset_id':'innovative.oncology-sales'}
        r={'item':{'million':17},'provenance':{'sha256':'a','url':'abc'}}
        b=dict(r,provenance={'sha256':'b','url':'abc'})
        self.assertEqual(material(r,spec),material(b,spec))
        self.assertNotEqual(material(r,{}),material(b,{}))
        self.assertNotEqual(material(r,spec),material(dict(b,item={'million':22}),spec))
        self.assertNotEqual(material(r,spec),material(dict(b,provenance={'url':'xyz'}),spec))
    def test_review_is_not_transport_failure(self):
        task=dict(status='open',dataset_id='x',revision=True,unit_id='a')
        for ok,expected in [('today','Pending review'),('last','Source unavailable')]:
            state=dict(dataset_id='x',last_checked='today',status='Source unavailable',
                       subtasks=[dict(id='a',status='pending_revision',last_ok=ok,attempted=True)])
            reconcile([state],{'a':task})
            self.assertEqual(state['status'],expected)
    def test_alternate_is_discovery_only(self):
        class Public:
            def get(self,url):
                if 'news-releases' in url:
                    return b'<meta name="date" content="2026-10-29"><h1>Lilly reports third-quarter 2026</h1><article>Eli Lilly and Company NYSE LLY</article>'
                return b'<a href="/news-releases/lilly-reports-third-quarter-2026-financial-results-x.html"></a>'
        result=lilly_notices(Public(),'2026-01-01','2026-12-01','403')
        self.assertEqual(result['notices'][0]['period'],'2026-09-30')
        self.assertNotIn('records',result)
