import json
from pathlib import Path
import sys
import unittest
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from audit.paired_awards import basket, frozen, continuous
from updaters.ivd_policy import policy_index, attachment_sha


class Review(unittest.TestCase):
    def test_window_and_dropout(self):
        def row(y,m,k,q,p,region):
            return dict(date=f'{y}-{m:02}-01',brandKey='甲',category='超声',modelKey=k,
                        qty=q,unitPrice=p,region=region,aspEligible='true')
        a=[row(2025,1,'X',1,10,'甲'),row(2026,2,'X',1,8,'甲'),
           row(2025,3,'Y',3,10,'乙'),row(2026,3,'Y',1,10,'乙')]
        original=basket(a,2026)
        self.assertEqual(frozen(original,original),(-5,-5))
        self.assertEqual(frozen(original,basket(a[:2],2026)),(None,-20))
        self.assertEqual(continuous(a,2026,11),{'甲','乙'})
        self.assertEqual(continuous(a,2026,11,True),{'乙'})
        self.assertEqual(continuous(a,2026,11,exact=True),{'甲','乙'})
        self.assertEqual(continuous(a,2026,1),set())

    def test_policy_index(self):
        html='<title>公示</title><record><![CDATA[<li><a href="/p.html">检验类</a>2026-12-15</li>]]></record>'
        self.assertEqual(policy_index(html.encode(),'https://ybj.jiangsu.gov.cn/')[1][0]['published'],'2026-12-15')
        for raw in (b'<html>Forbidden</html>',b'PK',b'%PDF-'):
            with self.assertRaises(ValueError):
                attachment_sha(raw)
        for host in ('ybj.jiangxi.gov.cn','example.org'):
            data=[dict(title='检验类',pubDate='2026-12-25 16:10',urls=json.dumps(dict(pc='https://'+host+'/jxsylbzj/col/col1/content/content_121.html')))]
            page='<title>通知</title>\narticleList: '+json.dumps(data)+',\n'
            self.assertEqual(len(policy_index(page.encode(),'https://ybj.jiangxi.gov.cn/')[1]),int(host.startswith('ybj.')))

    def test_jx_methods(self):
        folder=ROOT/'v2/ivd-icl/public-data'
        price=json.loads((folder/'service-prices.json').read_bytes())
        versions={r['id']:r for r in price['regions']+price['history']}
        r=versions['jx-202612']
        self.assertIn(r['supersedes'],versions)
        self.assertEqual(r['basis'],['在昌省直医院'])
        self.assertEqual(len(set(a['code'] for a in r['records'])),783)
        self.assertEqual(sum(a['prices']==[None] for a in r['records']),5)
        tsh=next(a for a in r['records'] if a['code']=='012205001740000')
        self.assertNotIn('prior',tsh)
        self.assertEqual([x['price'] for x in tsh['legacy']],[25,50])
        for key,n in [('mapping',1507),('retired',1180)]:
            self.assertEqual(len(json.loads((folder/r[key]['asset']).read_bytes())),n)

    def test_renewal_is_not_actual_volume(self):
        manifest=json.loads((ROOT/'config/ivd_policy.json').read_bytes())
        product=json.loads((ROOT/'v2/ivd-icl/public-data/reagent-vbp.json').read_bytes())
        self.assertEqual(manifest['vbp']['events'],product['events'])
        r,=[x for x in product['events'] if 'a1f04206e8fc4b5990593b6e98163942' in x['source']]
        self.assertEqual([r['effective'],r['end']],['2027-01-01','2027-12-31'])
        self.assertNotIn('quantity',r)
