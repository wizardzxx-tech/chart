"""Extract and replay selected disclosed IVD and ICL fields with page-level evidence."""
from argparse import ArgumentParser
from collections import defaultdict
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
NUM = r'\d[\d,]*\.\d{1,4}'
INT = r'\d[\d,]*'
CASH = r'[-−]?' + NUM
AR_SCOPE = '合并报表附注，应收账款原始账龄。'
INSTR = '化学发光仪器，公司报告期披露。'
REVENUE = '财报产品或业务分类，沿用公告披露的业务范围。'


def number(s):
    return float(s.replace(',', '').replace('−', '-'))


def unique(found):
    return found[0] if found and len(set(x[0] for x in found)) == 1 else None


def match(pages, expression, *, limit=None):
    hits = []
    for page, text in enumerate(pages[:limit], 1):
        for hit in re.finditer(expression, text, re.M):
            hits.append((number(hit[1]), page, ' '.join(hit[0].split())))
    return unique(hits)


def value_table(pages, name, *, before=50, cost_only=False):
    expression = re.compile(r'^\s*(?:(?:增加|减少)\s*\d{1,3}(?:\.\d+)?\s*)?(' + name + r')\s+(' + NUM + r')\s+(' + NUM + r')' +
                            (r'\s*$' if cost_only else r'\s+(-?\d{1,3}(?:\.\d+)?)\s*%?(?=\s|$)'), re.M)
    matches = []
    for i, page in enumerate(pages[:before], 1):
        for row in expression.finditer(page):
            revenue, cogs = map(number, row.groups()[1:3])
            if revenue <= 10_000 or not 0 <= cogs <= revenue * 2:
                continue
            margin = (revenue-cogs)/revenue*100
            if cost_only or abs(margin - float(row[4])) <= 0.04:
                matches.append(((revenue, round(margin, 2) if cost_only else float(row[4])), i, ' '.join(row[0].split())))
    return unique(matches)


class Report:
    def __init__(self, name, metadata, evidence):
        self.ticker, self.published, self.url, self.title = metadata
        year = 2000 + int(re.search(r'\d{2}', name)[0])
        suffix = '06-30' if name.endswith('h') else '09-30' if name.endswith('q3') else '12-31'
        self.period = f'{year}-{suffix}'
        self.kind = {'06-30':'half','09-30':'quarter','12-31':'annual'}[suffix]
        self.pages = (evidence / (name + '.txt')).read_text().split('\f')
        self.digest = sha256((evidence / (name + '.pdf')).read_bytes()).hexdigest()
        self.topic = 'icl' if name.startswith(('king','dian','lanwei')) else 'ivd'
        self.name = name
        self.records = []

    def add(self, metric, label, unit, scope, result, multiplier=1, qualifier='', *, kind=None, period=None):
        if result is None:
            return
        value, page, quote = result
        kind = kind or self.kind
        period = period or self.period
        self.records.append({'id':f'{self.ticker}/{period}/{metric}/{kind}', 'topic':self.topic,
                             'ticker':self.ticker, 'period':period, 'period_kind':kind, 'metric':metric,
                             'label':label, 'unit':unit, 'scope':scope, 'value':round(value * multiplier, 5),
                             'qualifier':qualifier, 'source':self.url, 'page':page,
                             'excerpt':quote[:1200], 'published':self.published,
                             'pdf_sha256':self.digest, 'tier':1 if 'cninfo.com.cn' in self.url or 'sse.com.cn' in self.url else 2,
                             'document_title':self.title, 'extraction':'historical_rule_replay'})

    def scan(self, metric, label, unit, scope, expression, multiplier=1, *, before=36, qualifier='', kind=None):
        self.add(metric,label,unit,scope,match(self.pages, expression, limit=before),multiplier,qualifier,kind=kind)

    def products(self, metric, label, scope, pattern, **kwargs):
        result = value_table(self.pages, pattern, **kwargs)
        if result:
            (sales, margin), page, proof = result
            self.add(metric+'_revenue', label+'收入','元',scope,(sales,page,proof))
            self.add(metric+'_margin', label+'毛利率','%',scope,(margin,page,proof))

    def aging(self):
        # First consolidated receivables aging note. Ignore subtotals and other receivables.
        doc = '\f'.join(self.pages)
        header = re.search(r'(?:\d+[、.]\s*)应收账款\s+.{0,100}按账龄披露\s+.{0,150}账龄\s+期末账面余额\s+期初账面余额',doc,re.S)
        found = {}
        if not header:
            return
        body = doc[header.end():header.end()+1750]
        end = re.search(r'^\s*合\s*计\s+(' + NUM + r')',body,re.M)
        if not end:
            return
        body = body[:end.start()]
        for ident, phrase in {'lt1':r'1\s*年以内(?:[（(]含\s*1\s*年[)）])?',
                              '1_2':r'1\s*(?:至|[-–—])\s*2\s*年(?:[（(]含\s*2\s*年[)）])?',
                              '2_3':r'2\s*(?:至|[-–—])\s*3\s*年(?:[（(]含\s*3\s*年[)）])?',
                              'gt3':r'3\s*年以上'}.items():
            v = re.search(r'^\s*'+phrase+r'\s+('+NUM+r')',body,re.M)
            if v:
                found[ident] = number(v[1])
        gross = number(end[1])
        if len(found) < 4 or gross <= 0 or abs(sum(found.values()) - gross) > 0.15:
            return
        page = doc[:header.end()].count('\f')+1
        proof = ' '.join((body+end[0]).split())
        labels = {'lt1':'一年以内','1_2':'一至两年','2_3':'两至三年','gt3':'三年以上'}
        for ident,val in found.items():
            self.add('icl_ar_'+ident,'应收账款'+labels[ident]+'原值','元',AR_SCOPE,(val,page,proof))
        self.add('icl_ar_gross','应收账款原值','元',AR_SCOPE,(gross,page,proof))
        older = sum(v for k,v in found.items() if k!='lt1')
        self.add('icl_ar_gt1','应收账款一年以上原值','元',AR_SCOPE,(older,page,proof))
        for code, label, v in [('gt1','一年以上',older),('gt3','三年以上',found['gt3'])]:
            self.add('icl_ar_share_'+code,'应收账款'+label+'占比','%',AR_SCOPE,(v/gross*100,page,proof))
        # Net balance from consolidated balance sheet, checked against the note's gross amount.
        section = re.search(r'合并资产负债表\s+.{0,1100}?流动资产[：:]\s+(.{0,4700}?)流动资产合计', doc, re.S)
        if section:
            line = re.search(r'^\s*应收账款\s+(?:(?:七|六|五|附注)[、.\s（(\d)）]{1,15}\s+)?('+NUM+')', section[1], re.M)
            if line and 0 < number(line[1]) <= gross:
                net, page2 = number(line[1]), doc[:section.start(1)+line.start()].count('\f')+1
                self.add('icl_ar_net','应收账款净值','元','合并资产负债表应收账款净额。',(net,page2,' '.join(line[0].split())))
                self.add('icl_ar_allowance','应收账款坏账准备','元','附注原值减合并资产负债表净值。',(gross-net,page,proof+f'；净值见第{page2}页 {net:.2f}。'))

    def icl(self):
        self.products('icl_services','医学诊断服务','财报分产品诊断服务收入，报告原始口径，历史可含新冠',
                      r'医学诊断服务|诊断服务|医学检验服务|医疗诊断服务')
        if self.name.startswith('king') and self.kind=='half':
            for page,text in enumerate(self.pages,1):
                if not re.search('营业收入分解|收入分解|合同产生的收入',text):
                    continue
                line=re.search(r'^\s*医学诊断服务\s+('+NUM+r')(?:\s+('+NUM+r'))?\s{15,}('+NUM+r')',text,re.M)
                if line and number(line[1])==number(line[3]) and number(line[1])>=1e8:
                    proof=' '.join(line[0].split())
                    self.add('icl_services_revenue','医学诊断服务收入','元','合并报表附注中按商品和服务分类的医学诊断服务。',(number(line[1]),page,proof))
                    if line[2] and number(line[2])<number(line[1]):
                        self.add('icl_services_margin','医学诊断服务毛利率','%','同一报表附注诊断服务收入和营业成本计算。',
                                 (round(100*(1-number(line[2])/number(line[1])),2),page,proof))
        self.products('icl_diagnostic_products' ,'诊断产品','公司产品销售口径，保留同表经营范围。',
                      r'诊断产品|医学诊断产品|医学诊断产品销售|诊断产品销售|诊断产品经销')
        for field,label,regex in [
            ('specialty_revenue','特检收入',r'特检(?:业务|项目|检测)?收入\s*(?:为|达|实现)?\s*(' + NUM + ')\s*亿元'),
            ('routine_revenue','普检收入',r'普检(?:业务|项目|检测)?收入\s*(?:为|达|实现)?\s*(' + NUM + ')\s*亿元'),
            ('core_revenue','独立实验室业务收入',r'(?:独立医学实验室|ICL)(?:业务)?(?:实现)?收入\s*(?:为|达|实现)?\s*(' + NUM + ')\s*亿元'),
        ]:
            self.scan('icl_'+field,label,'元','公司经营叙述原口径；业务范围同原文。',regex,1e8,before=34)
        self.scan('icl_lab_count','医学实验室网络','家','公司原文标准化／连锁实验室数量，合作共建另计。',
                  r'(?:建立|拥有|建成|设有)\s*(' + INT + r')\s*家(?:连锁|标准化|医学检验|独立医学)(?:化)?(?:医学)?(?:检验)?实验室',kind='point')
        self.scan('icl_joint_labs','共建实验室数量','家','公司披露的共建实验室网络。',
                  r'(?:与(?:全国|国内)?医疗机构)?共建(?:实验室)?(?:超|超过|达|约)?\s*(' + INT + r')\s*家(?:医学检验实验室|实验室)',kind='point')
        self.aging()
        doc = '\f'.join(self.pages)
        statement = re.search(r'合并利润表\s+.{0,1800}?(?:营业总收入|营业收入)(.{0,8000}?)母公司利润表',doc,re.S)
        if statement:
            hit = re.search(r'^\s*信用减值损失[^\d\n]{0,50}(?:(?:七|六|五)[、.]\s*\d+\s+)?(' + CASH + r')',statement[1],re.M)
            if hit:
                page = doc[:statement.start(1)+hit.start()].count('\f')+1
                self.add('icl_credit_impairment','信用减值损失（财报列示符号）','元','合并利润表；损失以负号列示。',
                         (number(hit[1]),page,' '.join(hit[0].split())))
        for code,label in [('cfo','经营现金流'),('capex','购建长期资产支付的现金')]:
            expr = r'经营活动产生的现金流量净额' if code=='cfo' else r'购建固定资产、无形资产和其他长期资产支付的现金'
            statement = re.search(r'合并现金流量表\s+.{0,2700}?经营活动产生的现金流量(.{0,7300}?)母公司现金流量表',doc,re.S)
            if statement:
                hit=re.search(r'\s*'.join(map(re.escape,expr))+r'\s*(?:(?:七|六|五)[、.]\s*\d+\s+)?('+CASH+r')',statement[1],re.M)
                if hit:
                    value, offset, proof=number(hit[1]),hit.start(),' '.join(hit[0].split())
                elif code=='capex':
                    # PDF layout may put the current/prior amounts before the second half of the wrapped row label.
                    wrapped=re.search(r'购建固定资产[、，,]无形资产和(?:其他(?:长)?)?[^\f]{0,230}?期资产支付的现金',statement[1],re.S)
                    amounts=re.findall(CASH,wrapped[0]) if wrapped else []
                    if len(amounts)!=2 or any(number(s)<0 for s in amounts):
                        continue
                    value, offset, proof=number(amounts[0]),wrapped.start(),' '.join(wrapped[0].split())
                else:
                    continue
                page=doc[:statement.start(1)+offset].count('\f')+1
                self.add('icl_filing_'+code,'集团'+label,'元','报告期合并现金流量表原值，时期为半年或全年。',
                         (value,page,proof))

    def ivd(self):
        text = ' '.join(' '.join(p.split()) for p in self.pages[:60])
        if self.name.startswith(('mindray','pumen')):
            label = ('体外诊断类产品（迈瑞新分类排除动物医疗）' if self.period[:4]>='2025' else '迈瑞原披露体外诊断产品分类，2025年调整。') if self.name.startswith('mindray') else '体外诊断产品（普门）'
            self.products('ivd_segment', '体外诊断分部', label if not self.name.startswith('mindray') or self.period[:4]>='2025' else '迈瑞原披露体外诊断产品分类，2025年调整。',
                          r'体外诊断(?:类(?:产品)?|产品)', before=65)
            self.scan('ivd_segment_revenue','体外诊断分部收入','元',label,
                      r'体外诊断(?:业务|产品)(?:实现|营业|的|销售){0,6}收入\s*(?:为|达|约)?\s*('+NUM+r')\s*万元',1e4,before=62)
            if self.name.startswith('pumen'):
                self.products('ivd_segment','体外诊断分部',label,r'体外诊断类',before=len(self.pages)-20,cost_only=True)
        else:
            self.products('ivd_segment','体外诊断分部',REVENUE,r'体外诊断(?:行业|类|类产品)?')
        if self.name.startswith(('snibe','autobio')):
            self.products('ivd_reagent','试剂类', '财报试剂类产品，包括公司其他体外诊断平台。',r'试剂类')
            self.scan('ivd_reagent_revenue','试剂收入','元','财报试剂类产品，包括公司其他体外诊断平台。',
                      r'^\s*试剂类\s+('+NUM+r')\s+\d{1,3}\.\d{1,2}%\s+'+NUM, before=43)
        if self.name.startswith('snibe') and self.kind=='annual':
            for page,body in enumerate(self.pages[:75],1):
                if not re.search(r'注[:：]上表中列示的为全自动化学发光免疫分析仪器与(?:化学发光免疫诊断)?试剂',
                                 body+' '+self.pages[page][:425]):
                    continue
                for metric,label,unit in [('ivd_clia_sales_global','全球化学发光当期仪器销量','台'),
                                          ('ivd_clia_reagent_volume_global','全球化学发光试剂销量','盒')]:
                    line=re.search(r'销售量\s+'+unit+r'\s+('+INT+r')\s+'+INT,body)
                    if line:
                        self.add(metric,label,unit,'新产业年报产销表，化学发光平台，当期全球销量。',
                                 (number(line[1]),page,' '.join(line[0].split())+'；产销量附注限定化学发光。'))
        if self.name.startswith(('snibe','yhlo')):
            self.scan('ivd_new_domestic','境内化学发光新增装机','台',INSTR,
                      r'(?:国内市场完成化学发光免疫分析仪装机|其中国内新增装机)\s*(' + INT+r')\s*台')
            if self.name.startswith('snibe'):
                self.scan('ivd_sales_overseas','境外化学发光仪器销量','台',INSTR,
                          r'海外市场(?:共计|累计)?销售化学发光免疫分析仪\s*('+INT+r')\s*台')
                for code,label,pattern in [
                    ('ivd_snibe_domestic_large_share','境内大型机装机占比',r'大型机装机占比(?:达到|为)?\s*('+NUM+r')\s*%'),
                    ('ivd_snibe_foreign_large_share','境外中大型机销售占比',r'中大型机型占比(?:达到|为)?\s*('+NUM+r')\s*%'),
                ]:
                    self.scan(code,label,'%',INSTR,pattern)
                for code,area in [('ivd_mainland_sales','国内'),('ivd_foreign_sales','海外')]:
                    self.scan(code,area+'主营收入','元','新产业主营业务地域分类公开金额。',
                              area+r'(?:市场)?(?:实现|市场实现)主营业务收入\s*('+NUM+r')\s*亿元',1e8)
            else:
                self.scan('ivd_new_overseas','境外化学发光新增装机','台',INSTR,
                          r'海外新增装机\s*('+INT+r')\s*台')
                raw = match(self.pages,r'(?:自产)?化学发光仪器(?:全球)?累计装机\s*('+INT+r')\s*台',limit=38)
                lower = match(self.pages,r'(?:自产)?化学发光仪器(?:全球)?累计装机(?:超|超过|达超)\s*('+INT+r')\s*台',limit=38)
                self.add('ivd_total_global','全球化学发光累计装机','台','全球自产化学发光累计装机，保留下限。',raw or lower,
                         qualifier='超 ' if not raw and lower else '',kind='point')
        if self.name.startswith(('yhlo','maccura')):
            if self.name.startswith('yhlo'):
                pattern = r'流水线\s*新增装机\s*('+INT+r')\s*条'
                total = r'流水线\s*累计装机\s*('+INT+r')\s*条'
            else:
                pattern = r'(?:各类|公司)?流水线(?:新增\s*装机|安装)\s*('+INT+r')\s*条'
                total = r'流水线[^。]{0,40}累计(?:安装|装机)(?:达)?\s*('+INT+r')\s*条'
            self.scan('ivd_auto_new','实验室流水线新增装机','条','公司实验室流水线当期新增。',pattern)
            self.scan('ivd_auto_total','实验室流水线累计装机','条','公司实验室流水线期末累计。',total,kind='point')
        if self.name.startswith('mindray'):
            self.scan('ivd_mindray_mt8000_international','海外 MT8000 当期装机（明确台数）','套','迈瑞海外 MT8000 流水线，仅该平台。',
                      r'国际市场[^。]{0,175}?MT\s*8000[^。]{0,55}?流水线装机\s*('+INT+r')\s*套')
        if self.name.startswith('yhlo'):
            for field,label,geography in [('domestic','境内','国内'),('overseas','境外','海外')]:
                self.scan('ivd_yhlo_clia_'+field,label+'自产化学发光收入','元','亚辉龙自产化学发光，包含仪器和试剂；区域按报告。',
                          geography+r'主营业务收入[^。]{0,170}?化学发光业务实现营业收入\s*('+NUM+r')\s*万元',1e4)
            self.products('ivd_own_reagent','自产试剂','亚辉龙自产试剂全平台；与单纯化学发光试剂区分。',r'自产试剂')
        if self.name.startswith('maccura'):
            self.scan('ivd_maccura_immune_dispatch','免疫平台仪器出库','台','迈克免疫平台出库，地域未拆分。',
                      r'(?:其中[，,]?|其中)\s*免疫(?:平台)?\s*('+INT+r')\s*台')
        if self.name.startswith('pumen') and '电化学发光' in text:
            self.scan('ivd_pumen_menu','全球配套化学发光试剂菜单','项','普门全球化学发光配套项目。',
                      r'面向全球销售[^。]{0,130}?及\s*('+INT+r')\s*项\s*配套试剂')
        if self.name.startswith('autobio'):
            self.products('ivd_autobio_domestic','境内主营业务','安图财报主营业务地区分类。',r'境内|国内')
            self.products('ivd_autobio_foreign','境外主营业务','安图财报主营业务地区分类。',r'境外|国外|海外')
            self.scan('ivd_auto_clia_sales','磁微粒化学发光仪器当期销量','台','安图证券披露的磁微粒化学发光分析仪销售量。',
                      r'(?:全自动)?磁微粒化学发光(?:免疫)?分析仪(?:器)?(?:的)?销(?:售|量)\s*('+INT+r')\s*台')


ISSUER_FILES = {'300832.SZ':'snibe','603658.SH':'autobio','688575.SH':'yhlo','300760.SZ':'mindray',
                '300463.SZ':'maccura','688389.SH':'pumen','603882.SH':'king','300244.SZ':'dian','301060.SZ':'lanwei'}


def extract_report(ticker, title, published, url, digest, period, kind, pages):
    prefix = ISSUER_FILES.get(ticker)
    if prefix is None:
        return []
    report = Report.__new__(Report)
    report.ticker,report.title,report.published,report.url=ticker,title,published,url
    report.digest,report.period,report.kind,report.pages=digest,period,kind,pages
    report.topic,report.name,report.records=('icl' if prefix in ('king','dian','lanwei') else 'ivd'),prefix,[]
    run(report)
    return [r for r in report.records if kind != 'quarter' or r['period_kind'] == 'point']


def run(report):
    (report.icl if report.topic == 'icl' else report.ivd)()
    observations={r['metric']:r for r in report.records}
    if 'icl_filing_cfo' in observations and 'icl_filing_capex' in observations:
        ocf, capex=(observations['icl_filing_'+key] for key in ('cfo','capex'))
        report.add('icl_filing_fcf','集团自由现金流（披露期）','元','合并现金流净额减购建长期资产支付的现金；半年和全年分别取原值。',
                   (ocf['value']-capex['value'],ocf['page'],f"{ocf['excerpt']}；第{capex['page']}页 {capex['excerpt']}"))


def lanwei_prospectus(doc, evidence):
    report = Report.__new__(Report)
    report.ticker,report.published,report.url,report.title=doc
    report.topic,report.kind,report.period,report.records='icl','annual','2020-12-31',[]
    report.digest=sha256((evidence/'lanweiIPO.pdf').read_bytes()).hexdigest()
    pages=(evidence/'lanweiIPO.txt').read_text().split('\f')
    for label,regex,unit,scale in [
        ('revenue',r'医学诊断服务\s+46,888\.14\s+38\.08%\s+29,133\.64\s+25\.38%\s+25,631\.84\s+24\.52%','元',1e4),
        ('margin',r'医学诊断服务\s+43\.66%\s+38\.08%\s+32\.60%\s+25\.38%\s+30\.79%\s+24\.52%','%',1),
    ]:
        hit=next(((i, r[0]) for i,p in enumerate(pages,1) if (r:=re.search(regex,p))),None)
        if hit:
            i, proof=hit
            for year,value in zip((2020,2019,2018),re.findall(NUM,proof)[::2]):
                report.add('icl_services_'+label,'医学诊断服务'+('收入' if label=='revenue' else '毛利率'),unit,
                           '招股书医学诊断服务分部，2020/2019/2018报告列按顺序读取。',
                           (number(value),i,' '.join(proof.split())),scale,period=f'{year}-12-31')
    covid=next(((i,r[0]) for i,p in enumerate(pages,1)
               if (r:=re.search(r'新冠检验业务(?:实现营业收入|收入)\s*19,655\.72\s*万元',p))),None)
    if covid:
        report.add('icl_covid_revenue','新冠核酸检测收入','元','招股书2020年新冠检验业务。',
                   (19655.72,covid[0],covid[1]),1e4)
        rev=next((r for r in report.records if r['metric']=='icl_services_revenue' and r['period']==report.period),None)
        if rev:
            report.add('icl_non_covid_revenue','剔除新冠核酸的诊断服务收入','元',
                       '招股书分部收入减已披露的同口径新冠检验收入；计算值。',
                       (rev['value']-19655.72*1e4,covid[0],f"{covid[1]}；诊断服务总收入见第{rev['page']}页 {rev['excerpt']}。"))
    return report.records


def augment_verified(report):
    # These markers include both the original field definition and printed value.
    amd={
        'maccura24':(346,891),'maccura25h':(204,1095),'maccura25':(379,1270),'maccura26h':(110,1380),
    }
    if report.name in amd:
        values=amd[report.name]
        regex=r'流水线(?:新增\s*装机|安装)\s*('+INT+r')\s*条[，,]\s*累计(?:装机|安装)(?:达)?\s*('+INT+r')\s*条'
        hit=next(((i,m[0]) for i,page in enumerate(report.pages[:40],1) for m in re.finditer(regex,page)
                  if tuple(int(number(m[j])) for j in (1,2))==values),None)
        if hit:
            for label,metric,basis,value in [('实验室流水线新增装机','ivd_auto_new',report.kind,values[0]),
                         ('实验室流水线累计装机','ivd_auto_total','point',values[1])]:
                report.add(metric,label,'条','迈克报告披露全部实验室流水线。',(value,hit[0],hit[1]),kind=basis)
    if report.name == 'yhlo26h':
        for field,area,amount in [('domestic','境内','55,577.22'),('overseas','境外','12,430.64')]:
            for page,raw in enumerate(report.pages[:50],1):
                m=re.search(r'化学发光业务实现营业收入\s*('+re.escape(amount)+r')\s*万元',raw)
                if m:
                    report.add('ivd_yhlo_clia_'+field,area+'自产化学发光收入','元','亚辉龙自产化学发光，包含仪器和试剂；区域按报告。',
                               (number(m[1]),page,' '.join(raw[max(0,m.start()-105):m.end()].split())),1e4)
                    break


KING_PROSPECTUS = 'https://static.cninfo.com.cn/finalpage/2017-08-28/1203881909.PDF'


def king_prospectus(evidence):
    path=evidence/'ipo-1203881909.pdf'
    if not path.exists():
        return []
    report=Report.__new__(Report)
    report.ticker,report.published,report.url='603882.SH','2017-08-28',KING_PROSPECTUS
    report.title='广州金域医学检验集团股份有限公司招股说明书'
    report.digest=sha256(path.read_bytes()).hexdigest()
    report.topic,report.kind,report.period,report.records='icl','annual','2016-12-31',[]
    pages=path.with_suffix('.txt').read_text().split('\f')
    if not all(text in ' '.join(pages[0].split()) for text in ('广州金域医学检验集团股份有限公司','招股说明书')):
        raise ValueError('KingMed prospectus identity changed')
    periods=('2017-06-30','2016-12-31','2015-12-31','2014-12-31')
    def values(page, pattern, percentage_layout=False):
        m=re.search(pattern,pages[page-1],re.M)
        if not m:
            raise ValueError(f'KingMed IPO table changed at PDF page {page}')
        a=re.findall(NUM,m[1])
        a=a[::2] if percentage_layout else a
        if len(a)!=4:
            raise ValueError(f'KingMed IPO period columns changed at PDF page {page}')
        return [number(x) for x in a], ' '.join(m[0].split())
    def append(metric,label,unit,scope,page,result,scale=1):
        amounts, proof=result
        for stamp,val in zip(periods,amounts):
            report.add(metric,label,unit,scope,(val,page,proof),scale,
                       period=stamp,kind='half' if stamp.endswith('06-30') else 'annual')
    revenue=values(203,r'^医学诊断服务\s+([^\n]+)',True)
    append('icl_services_revenue','医学诊断服务收入','元','金域招股书分业务表，医学诊断服务。',203,revenue,1e4)
    append('icl_king_ipo_main_margin','主营业务毛利率','%','金域招股书主营业务口径。',432,
           values(432,r'^主营业务毛利率\s+([^\n]+)'))
    for metric,label,pattern in [('gross','原值','账面余额'),('allowance','坏账准备','坏账准备'),('net','净值','账面净额')]:
        data=values(395,r'^'+pattern+r'\s+([^\n]+)')
        append('icl_ar_'+metric,'应收账款'+label,'元','金域招股书合并应收余额，原表单位万元。',395,data,1e4)
    for metric,label,pattern in [('1_2','一至两年',r'1\s*年\s*2\s*年'),('2_3','两至三年',r'2\s*至\s*3\s*年'),('gt3','三年以上',r'3\s*年以上')]:
        data=values(396,r'^\s*'+pattern+r'\s+([^\n]+)',True)
        append('icl_ar_'+metric,'应收账款'+label+'原值','元','金域招股书应收账龄，原表单位万元。',396,data,1e4)
    cash=values(343,r'^经营活动产生的现金流量净额\s+([^\n]+)')
    capex=values(344,r'购建固定资产、无形资产和其他长\s*([^\n]+)\s*期资产支付的现金')
    append('icl_filing_cfo','集团经营现金流','元','招股书合并现金流量表。',343,cash)
    append('icl_filing_capex','集团购建长期资产支付的现金','元','招股书合并现金流量表。',344,capex)
    append('icl_filing_fcf','集团自由现金流（披露期）','元','招股书合并经营现金流减购建长期资产。',343,
           ([a-b for a,b in zip(cash[0],capex[0])],cash[1]+'；合并Capex见PDF第344页 '+capex[1]))
    return report.records


PUMEN_REPLY = 'https://static.cninfo.com.cn/finalpage/2026-06-25/1225386580.PDF'


def pumen_reply(evidence):
    file=evidence/'pumen_reply.pdf'
    if not file.exists():
        return []
    report=Report.__new__(Report)
    report.ticker,report.published,report.url='688389.SH','2026-06-25',PUMEN_REPLY
    report.title='关于2025年年度报告的信息披露监管问询函的回复公告'
    report.digest=sha256(file.read_bytes()).hexdigest()
    report.topic,report.kind,report.period,report.records='ivd','annual','2025-12-31',[]
    pages=file.with_suffix('.txt').read_text().split('\f')
    for page,body in enumerate(pages,1):
        if '实际销售出货数量统计' in body and '2,370.52' in body:
            pattern=r'境内\s+(370\.00)\s+(413\.00)\s+-10\.41%\s+(2,370\.52)\s+(2,376\.35).{0,70}?境外\s+(457\.00)\s+(312\.00)\s+46\.47%\s+(838\.40)\s+(577\.25)'
            matched=re.search(pattern,body,re.S)
            if matched:
                p=' '.join(matched[0].split())
                for offset,metrics in [(0,('ivd_new_domestic','境内化学发光新增装机','台','实际装机数。')),
                   (2,('ivd_pumen_reagent_volume_domestic','境内电化学发光试剂销量','人份','试剂销量（原文万人份）。')),
                   (4,('ivd_sales_overseas','境外化学发光仪器销量','台','公司明确以实际出货量统计。')),
                   (6,('ivd_pumen_reagent_volume_overseas','境外电化学发光试剂销量','人份','试剂销量（原文万人份）。'))]:
                    metric,label,unit,scope=metrics
                    for i,year in enumerate((2025,2024)):
                        report.add(metric,label,unit,'普门电化学发光平台，交易所问询回复。'+scope,
                            (number(matched[offset+i+1]),page,p),10000 if unit=='人份' else 1,period=f'{year}-12-31')
        match_sales=re.search(r'试剂\s+(22,672\.24)\s+(-17\.07)%',body)
        if match_sales and '全自动化学发' in body:
            report.add('ivd_pumen_clia_reagent_revenue','电化学发光试剂收入','元',
                       '普门电化学发光试剂全球收入，含境内与境外。',(number(match_sales[1]),page,match_sales[0]),1e4)
            report.add('ivd_pumen_clia_reagent_yoy','电化学发光试剂收入同比','%',
                       '普门电化学发光试剂全球收入，公司公布同比。',(number(match_sales[2]),page,match_sales[0]))
        abroad=re.search(r'体外诊断业务实现收入(40,230\.60)\s*万元，同比增加(5,241\.32)\s*万元',body)
        if abroad:
            for year,val in [(2025,number(abroad[1])),(2024,number(abroad[1])-number(abroad[2]))]:
                scope='普门体外诊断业务境外收入。' + ('2024年按本期与披露增量相减。' if year==2024 else '2025年公司公开披露。')
                report.add('ivd_pumen_overseas_segment','境外 IVD 收入','元',scope,(val,page,abroad[0]),1e4,period=f'{year}-12-31')
    return report.records


def build(evidence, ledger, output):
    documents = json.loads((evidence / 'issuers.json').read_text())
    old = json.loads(ledger.read_text())
    reviewed = {r['id']:r for r in old['records']}
    candidates = defaultdict(list)
    for name, doc in sorted(documents.items()):
        if not re.fullmatch(r'(?:snibe|autobio|yhlo|mindray|maccura|pumen|king|dian|lanwei)\d\d(?:h|q3)?',name):
            continue
        if not (evidence / (name + '.txt')).exists():
            continue
        report = Report(name,doc,evidence)
        run(report)
        augment_verified(report)
        if name.endswith('q3'):
            report.records=[r for r in report.records if r['period_kind']=='point']
        for row in report.records:
            if row['id'] not in reviewed:
                candidates[row['id']].append(row)
    if documents.get('lanweiIPO'):
        for row in lanwei_prospectus(documents['lanweiIPO'], evidence):
            if row['id'] not in reviewed:
                candidates[row['id']].append(row)
    for row in pumen_reply(evidence)+king_prospectus(evidence):
        if row['id'] not in reviewed:
            candidates[row['id']].append(row)
    result = []
    for identifier, rows in candidates.items():
        distinct = {r['value'] for r in rows}
        if len(distinct) > 1 and max(distinct)-min(distinct) > max(1, max(abs(v) for v in distinct))*0.0001:
            continue
        row = rows[0]
        result.append(row)
    output.write_text(json.dumps(sorted(result,key=lambda r:r['id']),ensure_ascii=False,indent=2)+'\n')
    print(len(result),'non-overwriting candidates')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.evidence, ROOT / 'v2/update-center/operating-metrics.json', args.output)
