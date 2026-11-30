"""Build documented IVD/ICL research proxies from the shared approved ledger."""
import json
from pathlib import Path


REPORT = 'https://static.cninfo.com.cn/finalpage/2024-04-24/1219766580.PDF'


def build(repo, destination):
    records = json.loads((repo / 'v2/update-center/operating-metrics.json').read_text())['records']
    known = {(r['period'], r['metric']): r for r in records if r['ticker'] == '300832.SZ'}
    derived = []
    current = known.get(('2023-06-30','ivd_overseas_reagent_share'))
    for period in ('2022-06-30', '2023-06-30'):
        opening = str(int(period[:4]) - 1) + '-12-31'
        geographic_sales = known.get((period, 'ivd_foreign_sales'))
        reagent_sales = known.get((period, 'ivd_reagent_revenue'))
        if not (geographic_sales and reagent_sales and current):
            continue
        # The 2023 interim report gives a 3.68-point year-on-year change on the same rounded share.
        share = current['value'] - (3.68 if period == '2022-06-30' else 0)
        abroad = geographic_sales['value'] * share / 100
        for geography, metric, revenues in (
            ('海外', 'ivd_total_overseas_sales', abroad),
            ('国内', 'ivd_total_domestic_lower', reagent_sales['value'] - abroad),
        ):
            first, last = (known.get((p, metric)) for p in (opening, period))
            if not first or not last or min(first['value'], last['value'], revenues) <= 0:
                continue
            average = (first['value'] + last['value']) / 2
            suffix = 'domestic' if geography == '国内' else 'overseas'
            derived.append({'topic': 'ivd', 'ticker': '300832.SZ', 'metric': f'ivd_reagent_productivity_{suffix}',
                            'label': f'{geography}年化单机试剂产出参考值', 'period_kind': 'half', 'period': period,
                            'scope': '年化分区试剂收入估算÷期初与期末累计台数披露下限均值。海外为累计销量，境内为累计装机。试剂收入由地区主营收入及披露占比估算，境内由试剂合计扣除海外。结果仅为口径代理。',
                            'value': revenues * 2 / average, 'unit': '元／台', 'qualifier': '约 ',
                            'method': 'estimated_regional_reagent_revenue_divided_by_mean_reported_cumulative_floor',
                            'inputs': [{'id': r['id'], 'value': r['value'], 'period': r['period'],
                                        'pdf_sha256': r.get('pdf_sha256'), 'source': r['source'],
                                        'page': r['page'], 'published': r['published']}
                                       for r in (first,last,geographic_sales,reagent_sales,current)],
                            'formula': {'annualization': 2, 'reagent_share_pct': share,
                                        'overseas_reagent_revenue': abroad, 'regional_reagent_revenue': revenues,
                                        'average_cumulative_floor': average},
                            'source': current['source'], 'page': current['page'], 'published': current['published'],
                            'excerpt': f"估算期内试剂收入 {revenues:,.2f} 元 × 2 ÷ 台数下限均值 {average:,.0f}。文件为 {first['source']} 及 {last['source']}。"})
    prior_shares = {'2024-12-31':('2025-12-31',7.62), '2025-06-30':('2026-06-30',8.82)}
    for period in ('2023-06-30','2023-12-31','2024-12-31','2025-06-30','2025-12-31','2026-06-30'):
        share_period, adjustment = prior_shares.get(period,(period,0))
        share = known.get((share_period,'ivd_overseas_reagent_share'))
        sales = known.get((period,'ivd_foreign_sales'))
        total = known.get((period,'ivd_reagent_revenue'))
        if not (share and sales and total):
            continue
        rate=share['value']-adjustment
        abroad=sales['value']*rate/100
        domestic=total['value']-abroad
        if min(abroad,domestic)<=0:
            continue
        for area,label,result in [('overseas','境外',abroad),('domestic','境内',domestic)]:
            derived.append({'topic':'ivd','ticker':'300832.SZ','metric':'ivd_snibe_regional_reagent_'+area,
                'label':label+'试剂收入（财报口径估算）','value':round(result,2),'unit':'元','qualifier':'约 ',
                'period':period,'period_kind':'half' if period.endswith('06-30') else 'annual',
                'scope':'试剂类包含多平台。境外用海外主营收入乘披露的试剂收入占比，境内用试剂收入合计减境外估值。',
                'method':'regional_reagent_revenue_from_reported_share',
                'formula':{'regional_sales':sales['value'],'adjusted_share_pct':rate,'prior_share_adjustment_ppt':adjustment,
                           'total_reagent_revenue':total['value'],'overseas_reagent_revenue':abroad},
                'inputs':[{'id':r['id'],'value':r['value'],'source':r['source'],'page':r['page'],
                           'published':r['published'],'pdf_sha256':r.get('pdf_sha256')} for r in (share,sales,total)],
                'source':share['source'],'page':share['page'],'published':share['published'],
                'excerpt':f"境外 {sales['value']:,.0f} 元 × ({share['value']:.2f}% - {adjustment:.2f} 个百分点)。境内以 {total['value']:,.2f} 元为合计扣除境外。"})
    industry = [
        {'name': '国内在业 ICL', 'period': '2010', 'value': 89, 'unit': '家', 'tier': 2,
         'scope': '凯普生物2023年报转引行业历史统计，非卫健委年末总量。', 'source': REPORT},
        {'name': '国内在业 ICL', 'period': '2021-06-28', 'value': 1966, 'unit': '家', 'tier': 2,
         'scope': '凯普生物2023年报转引行业历史统计，统计截至6月28日。', 'source': REPORT},
        {'name': '全国公立医院检验市场规模', 'period': '2021', 'value': 4093, 'unit': '亿元', 'tier': 2,
         'scope': '凯普生物2023年报转引《中国卫生健康统计年鉴》，限公立医院。', 'source': REPORT},
        {'name': '全国临检室间质评参加样本', 'period': '2023', 'value': 14405, 'unit': '个实验室', 'tier': 2,
         'scope': '全国临检中心参评实验室建设研究样本，包含不同机构类型。',
         'source': 'https://cs.medjournals.cn/cn/toc/64410'},
        {'name': '临检专业十五项质量指标评价样本', 'period': '2024', 'value': 14436, 'unit': '个实验室', 'tier': 2,
         'scope': '国家及省级临检中心十五项指标室间评价样本；与2023年建设研究范围不同，不计算同比。',
         'source': 'https://www.sinomed.ac.cn/article.do?ui=2026214315'},
        {'name': '境内三类医疗器械中的 IVD 试剂注册受理', 'period': '2025', 'value': 2003, 'unit': '项', 'tier': 1,
         'scope': '药监局注册工作报告，境内第三类 IVD 试剂注册申请受理量。',
         'source': 'https://www.nmpa.gov.cn/xxgk/fgwj/gzwj/gzwjylqx/20260224172356196.html'},
        {'name': '全国 IVD 市场规模', 'period': '2025', 'value': 1300, 'unit': '亿元', 'tier': 2,
         'scope': '国家医保局指南政策解读转述，约数。', 'source': 'https://www.nhsa.gov.cn/art/2026/8/14/art_14_21764.html'},
    ]
    file = destination / 'v2/ivd-icl/public-data/industry-context.json'
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps({'derived': derived, 'industry': industry}, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[2]
    build(root, root)
