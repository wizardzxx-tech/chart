"""Public awards, immutable receipts and references, and shared SEC request spacing."""
import json,subprocess,sys,unittest
from unittest.mock import patch
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from procurement.awards import category,yuan
from research.trade_check import identical_series
from updaters import http

class Maintenance(unittest.TestCase):
    def test_equipment(self):
        self.assertEqual([yuan('1.23亿元'),yuan('3.4万元'),yuan('1,234.00元')],[123000000,34000,1234])
        self.assertIsNone(category('台式电子顺磁共振波谱仪'))
        self.assertIsNone(category('CT维保'))
        self.assertEqual(category('口腔CT'),'CBCT')
        subprocess.run(['node','scripts/validators/awards.mjs'],cwd=ROOT,check=True)

    def test_receipts(self):
        table=json.loads((ROOT/'config/hs-review.json').read_text())
        self.assertEqual(sum(len(x['lines']) for x in table.values()),334)
        self.assertEqual(sum(v[2]for x in table.values()for v in x['lines'].values()),262)
        self.assertTrue(all(set(x['rolling'])=={'M','X'} for x in table.values()))
        a={(f'2025-{m:02}-01',f):m+offset for m in range(1,13)for f,offset in [('X',10),('M',20)]}
        self.assertTrue(identical_series(a,a))
        self.assertFalse(identical_series(a,dict.fromkeys(a,0)))
        a.popitem()
        self.assertFalse(identical_series(a,a))

    def test_reference_terms(self):
        folder=ROOT/'v2/ivd-icl/public-data'
        data=json.loads((folder/'service-prices.json').read_text())
        methods=json.loads((folder/'method-references.json').read_text())
        code='012205001740000'
        self.assertEqual([(x['price'],x['terms'],x['page']) for x in methods['ln-202610']['rows'][code]],
                         [(11,'放免法、酶免法',59),(51,'发光法',59)])
        for r in data['regions']:
            if r['id']not in methods:continue
            rows={x['code']:x for x in r['records']}
            for k,values in methods[r['id']]['rows'].items():
                self.assertNotIn('prior',rows[k])
                self.assertTrue(all(v['price']>0 and v['unit'] for v in values))

    def test_sec_workers(self):
        with patch.object(http,'_sec_next',0),patch.object(http.time,'monotonic',return_value=5),patch.object(http.time,'sleep') as pause:
            for url in ['https://data.sec.gov/a','https://www.sec.gov/b','https://other.example/']:http.pace_sec(url)
            pause.assert_called_once_with(0.25)
