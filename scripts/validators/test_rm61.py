import unittest,sys,json,tempfile,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from build.tariff_views import build
from build.reliability import classify
from procurement.regional import classify as equipment

class Audit(unittest.TestCase):
    def test_limits(self):
        self.assertIsNone(equipment('便携式彩色多普勒超声诊断仪（不含主机）'))
        self.assertEqual(equipment('非便携式彩色多普勒超声诊断仪（不含维保、软件）'),'超声')

    def test_release(self):
        for state,expected in [('Source unavailable','source_failed'),('Validation failed','extraction_failed'),('No new data','not_released')]:
            row=dict(status=state,frontend_binding='bound',subtasks=[dict(status='unpublished')])
            self.assertEqual(classify(row,'2026-12-27')[0],expected)

    def test_tariff(self):
        src=ROOT/'v2/ivd-icl/public-data'
        with tempfile.TemporaryDirectory() as d:
            d=Path(d)
            for f in [src/'service-prices.json',*src.glob('jx-202612-*.json')]:
                shutil.copy(f,d)
            build(d)
            load=lambda name:json.loads((d/name).read_bytes())
            data=load('tariff-index.json')
            jx=next(x for x in data['regions'] if x['id']=='jx-202612')
            self.assertEqual(jx['thyroid_reference']['sum'],230)
            self.assertNotIn('250310015-2',jx['thyroid_reference']['codes'])
            rows=load(jx['asset'])
            ft4=next(x for x in rows if x['code']=='012205001950000')
            self.assertNotIn('prior',ft4)
            for key,num in [('mapping',938),('retired',575)]:
                r=next(x for x in load(jx[key]['asset']) if x['row']==num)
                self.assertIn('方法冲突',r['review'])
                self.assertFalse(r['comparable'])
            self.assertEqual(len(rows),783)
            self.assertEqual(len(data['baskets']),11)
