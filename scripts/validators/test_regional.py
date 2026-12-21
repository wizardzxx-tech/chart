import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from procurement.regional import classify,amount,regional

class AwardTable(unittest.TestCase):
    def test_not_scanners(self):
        for name in ('CT球管','DSA球管','磁共振用转运呼吸机','SPECT/CT','内镜治疗车','化学发光试剂租赁','彩超维保'):
            self.assertIsNone(classify(name))
        self.assertEqual(amount('12.34万元'),123400)
        for value in ('USD 100','预算20万元','10万美元'):
            self.assertIsNone(amount(value))

    def test_rank_and_override(self):
        body="""中标公告 发布时间:2026-05-01 一、项目编号:ABC二、项目名称:超声三、采购包1
        <table><tr><th>供应商名称</th><th>中标金额</th><th>评审金额</th></tr><tr><td>甲</td><td>600,000.00</td><td>480000</td></tr></table>
        四、主要标的信息 合同包1
        <table><tr><th>采购标的</th><th>品牌</th><th>规格型号</th><th>数量(单位)</th><th>单价(元)</th></tr>
        <tr><td>超声诊断仪</td><td>A</td><td>B</td><td>1(套)</td><td>600000</td></tr></table>
        八、其他补充事宜 实际采购数量为3套 九、采购人信息 名称:某医院 地址:某地"""
        row,=regional('sc',body)
        self.assertEqual(row['amount'],600000)
        self.assertTrue(row['holdForReview'])

class UseAndCoverage(unittest.TestCase):
    def test_evidence_boundaries(self):
        from procurement.awards import category,purpose
        self.assertEqual(category('超敏多因子电化学发光分析仪'),'科研检测设备')
        self.assertEqual(category('化学发光分析仪'),'用途待核')
        self.assertEqual(purpose('免疫分析仪','MESO QuickPlex SQ 120MM','生物制品批签发'),'药品及生物制品质量控制设备')
        for item,label in [('兽用','兽用设备'),('模拟教学','教学与模拟设备'),('工业检测','工业检测设备')]:
            self.assertEqual(purpose(item+'化学发光免疫分析仪'),label)
        self.assertEqual(purpose('化学发光免疫分析仪','CL-2000i','人民医院'),'临床诊断设备')
    def test_public_routes(self):
        from procurement.backfill import listing,catalog
        for src,code in [('xy','002002003'),('xy-amend','002002002'),('xy-accept','002002005')]:
            url=next(catalog(src,2))[1]
            fragment=f'<a href="/jyxx/002002/{code}/20260506/s.html">Title</a>'
            self.assertEqual(len(listing(src,url,fragment.encode())),1)
        self.assertFalse(list(catalog('wf',7)))
