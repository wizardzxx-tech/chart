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
                            'source': current['source'], 'page': current['page'], 'published': current['published'],
                            'excerpt': f"估算期内试剂收入 {revenues:,.2f} 元 × 2 ÷ 台数下限均值 {average:,.0f}。文件为 {first['source']} 及 {last['source']}。"})
    industry = [
        {'name': '国内在业 ICL', 'period': '2010', 'value': 89, 'unit': '家', 'tier': 2,
         'scope': '凯普生物2023年报转引行业历史统计，非卫健委年末总量。', 'source': REPORT},
        {'name': '国内在业 ICL', 'period': '2021-06-28', 'value': 1966, 'unit': '家', 'tier': 2,
         'scope': '凯普生物2023年报转引行业历史统计，统计截至6月28日。', 'source': REPORT},
        {'name': '全国公立医院检验市场规模', 'period': '2021', 'value': 4093, 'unit': '亿元', 'tier': 2,
         'scope': '凯普生物2023年报转引《中国卫生健康统计年鉴》，限公立医院。', 'source': REPORT},
        {'name': '全国 IVD 市场规模', 'period': '2025', 'value': 1300, 'unit': '亿元', 'tier': 2,
         'scope': '国家医保局指南政策解读转述，约数。', 'source': 'https://www.nhsa.gov.cn/art/2026/8/14/art_14_21764.html'},
    ]
    file = destination / 'v2/ivd-icl/public-data/industry-context.json'
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps({'derived': derived, 'industry': industry}, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[2]
    build(root, root)
