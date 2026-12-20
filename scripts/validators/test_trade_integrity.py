import sys,unittest,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
from research.trade_integrity import inspect,compare

class Scope(unittest.TestCase):
    def test_full_archive(self):
        audit=inspect(ROOT)
        self.assertTrue(set('2934996000 2934997000 2936290000 2936901000 2937210000 2937221000 3002410011 3002410019 3002410090'.split())<=set(audit['codes']))
        held={r['id'] for r in audit['ledger']}
        self.assertFalse(held.intersection(audit['allowed']))
        self.assertGreaterEqual(len(held),528)
        self.assertGreaterEqual(len([r for r in audit['ledger'] if r['task']]),334)
        self.assertFalse(any(k.split('/')[1] in audit['codes'] for k in audit['allowed']))
    def test_duplicates_and_sparse(self):
        a={(f'2026-{m:02}',f):m+(100 if f=='X' else 0) for m in range(1,13) for f in 'XM'}
        def risky(b,child='12345679'):
            return any(x['hold'] for x in compare({'12345678':b,child:b}))
        self.assertTrue(risky(a))
        self.assertFalse(risky(a,'1234567800'))
        self.assertFalse(risky(dict.fromkeys(a,0)))
        self.assertFalse(risky({k:v for k,v in a.items() if k[1]=='M'}))
        b=dict(a);b['2026-01','X']=4000
        self.assertEqual(next(compare({'x':a,'y':b}))['kind'],'partial')

    def test_distinct_award_panels(self):
        from procurement.staging import hefei,BeautifulSoup
        def block(n):
            return f"""<input class="002002004infodate" value="2026-11-0{n} 15:00">
            <div class="ewb-info-main">第{n}包中标结果公告一、项目编号:TEST123二、项目名称:设备采购三、中标信息
            供应商名称:供货商{n}供应商地址:省内中标金额:{n}00元四、主要标的信息
            <table><tr><td>名称</td><td>品牌</td><td>规格型号</td><td>数量</td><td>单价</td></tr>
            <tr><td>CT</td><td>示例</td><td>X</td><td>1台</td><td>{n}00</td></tr></table>
            采购人信息名称:测试医院地址:省内</div>"""
        rows=list(hefei(BeautifulSoup('<div data-id="tab-002002004">'+block(1)+block(2)+'</div>','html.parser')))
        self.assertEqual([(r['lot'],r['date'],r['amount'])for r in rows],[('1','2026-11-01',100),('2','2026-11-02',200)])
