import json, unittest, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from research.governance import review, fda_guard, action_id
from validators.data import material


class Controls(unittest.TestCase):
    def test_replay(self):
        tasks=json.loads((ROOT/'logs/review.json').read_text())['tasks']
        evidence=json.loads((ROOT/'config/replay62.json').read_text())
        keys=[k for e in evidence.values() for k in e.get('tasks',[])]
        self.assertEqual(len(keys),202)
        k=keys[0]
        tasks[k].update(status='open',candidate_sha256='different')
        review(ROOT,tasks,'test')
        self.assertEqual(tasks[k]['status'],'open')
        self.assertTrue(all(tasks[j]['status']=='resolved' for j in keys[1:]))
        prior=json.dumps(tasks)
        review(ROOT,tasks,'again')
        self.assertEqual(prior,json.dumps(tasks))

    def test_actions(self):
        r=dict(id='BLA761034/SUPPL/013/2019-05-07',item={'indication_id':None},provenance={'sha256':'1'})
        spec={'dataset_id':'innovative.fda-actions'}
        self.assertEqual(material(r,spec),material(dict(r,provenance={'sha256':'2'}),spec))
        self.assertNotEqual(material(r,spec),material(dict(r,item={'indication_id':'changed'}),spec))
        k=action_id(r['id'])
        for rec in (r,dict(r,id='BLA761034/SUPPL/13/2019-05-08')):
            self.assertIn(rec['id'],fda_guard(ROOT,[r],dict(records=[rec],labels={k:[['new']]}))[1])

    def test_shared_signal(self):
        from build.pipeline import inspect
        now='2026-12-12T00:00:00+00:00'
        row=dict(last_checked=now,check_frequency='weekly',subtasks=[
            dict(id='A',status='no_new',attempted=True),dict(id='B',status='failed',attempted=True)])
        self.assertEqual(inspect(row,{'A','B'},now),('partial',1,2))
        self.assertEqual(inspect(row,{'B'},now)[0],'failed')
        self.assertEqual(inspect(row,{'A'},'2027-01-01T00:00:00+00:00')[0],'stale')

    def test_feed_suppresses_container_drift(self):
        from build.feed import additions
        prior={'id':'NCT1/v1','item':{'id':'NCT1'},'period':'2026-10-01'}
        changed=dict(prior,id='NCT1/v2',version='different',period='2026-10-02')
        self.assertEqual(additions('innovative.trial-versions',[prior],[changed]),[])
        self.assertEqual(additions('innovative.trial-versions',[],[prior,changed]),['NCT1/v2'])
