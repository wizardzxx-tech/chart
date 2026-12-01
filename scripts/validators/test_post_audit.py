from pathlib import Path
import tempfile
import unittest
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from research.review_status import reconcile
from research.trade_review import revision_batches
from updaters.notices import notices_from_html, reporting_end


class NoticeDates(unittest.TestCase):
    def test_registry_id_is_not_publication_date(self):
        body = '''<li><span>2026-02-00014</span><span><a href="/art/2026/5/19/a.html">药店</a></span>
        <span>2026-05-31</span></li>
        <li><span>2025-02-29</span><a href="/art/2025/12/31/b.html">药店</a></li>
        <li><span>2025-02-30</span><a href="/art/2025/2/30/c.html">药店</a></li>'''.encode()
        self.assertEqual([r['published'] for r in notices_from_html(body,'https://example.org/index.html','药店')],
                         ['2026-05-31','2025-12-31'])

    def test_month_end_leap_and_year_boundary(self):
        pub = '2025-03-01'
        self.assertEqual(reporting_end('2024年1—2月医疗保障','2024-03-24'), '2024-02-29')
        self.assertEqual(reporting_end('2025年1—2月医疗保障',pub), '2025-02-28')
        self.assertEqual(reporting_end('2025年1—12月医疗保障','2026-01-20'), '2025-12-31')
        self.assertEqual(reporting_end('2025年13月医疗保障',pub), pub)
        self.assertEqual(reporting_end('签发日期2025年12月29日至1月4日', '2026-01-05'),'2026-01-04')


class ReviewStatus(unittest.TestCase):
    def test_manual_and_bulk_closure_preserve_source_failure(self):
        checks = [{'id':k,'attempted':True,'kind':'company','status':s,'latest_period':'2026-09-30','period':'2026-09-30'}
                  for k,s in [('A','pending_revision'),('B','pending_revision'),('C','failed')]]
        state = {'dataset_id':'financials.standard','status':'Partial success','detail':'修订待审 2','subtasks':checks}
        tasks = {'a':{'dataset_id':'financials.standard','status':'resolved','unit_id':'A','revision':True},
                 'b':{'dataset_id':'financials.standard','status':'open','unit_id':'B','revision':True}}
        reconcile([state], tasks)
        self.assertEqual((state['pending_revision_tasks'], state['coverage']['pending_revision'], state['coverage']['successful']), (1,1,1))
        tasks['b']['status'] = 'resolved'
        reconcile([state], tasks)
        self.assertEqual((state['status'],state['pending_revision_tasks'], state['coverage']['failed']), ('Partial success',0,1))
        self.assertNotIn('修订待审 2',state['detail'])

    def test_trade_groups_use_exact_event_hash(self):
        import json
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'logs').mkdir()
            ds, url = 'api.trade-reference-history', 'https://example.org/hs/123'
            events = [{'dataset_id':ds,'time':day,'source_files':[{'url':url,'sha256':value}]} for day,value in [('2026-11-29','a'*64),('2026-11-30','b'*64)]]
            (root/'logs/checks-2026-11.jsonl').write_text('\n'.join(map(json.dumps,events)))
            rows = {str(i):{'dataset_id':ds,'status':'open','first_seen':events[i//2]['time'],'url':url,'revision':True,
                            'row_id':str(i),'period':'2026-10-01','candidate_sha256':'c'*64} for i in range(4)}
            groups = revision_batches(root,rows)
            self.assertEqual([(b['original_sha256'], len(b['tasks'])) for b in groups],[('a'*64,2),('b'*64,2)])
