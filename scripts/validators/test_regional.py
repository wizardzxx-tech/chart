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
