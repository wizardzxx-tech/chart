"""SNIBE investor-relations disclosures. Amount inputs in CNY 100m, rates in percent."""
from pathlib import Path
import json


def snibe_records():
    docs = json.loads((Path(__file__).resolve().parents[2]/'config/snibe-2026-9m.json').read_text())
    nine, half = docs['9m'], docs['h1']
    rows = []

    def add(metric, label, value, unit, scope, page=2, yoy=None, calculation=None):
        estimated = calculation is not None
        kind = 'quarter_estimate' if estimated else '9m'
        row = dict(id=f'300832.SZ/2026-09-30/{metric}/{kind}', period='2026-09-30', period_kind=kind,
                   ticker='300832.SZ', topic='ivd', metric=metric, label=label, value=value, unit=unit,
                   scope=scope, page=page, period_yoy=yoy, origin='Estimated' if estimated else 'Reported',
                   **{k:nine[k] for k in ('source','published','pdf_sha256')})
        if estimated:
            row.update(formula=calculation, baseline_source=half['source'], baseline_sha256=half['pdf_sha256'],
                       qualifier='约 ', scope='估算 · '+scope+'。'+calculation+'。披露值经四舍五入，非公司披露单季值。')
        rows.append(row)

    domestic = '国内主营收入'
    add('ivd_mainland_sales',domestic,round(nine['domestic']*1e8),'元','前三季度，国内主营业务',1,nine['domestic_growth'])
    add('ivd_foreign_sales','海外主营收入',round(nine['overseas']*1e8),'元','前三季度，海外主营业务',2,nine['overseas_growth'])
    add('ivd_domestic_reagent_yoy','境内试剂收入同比',nine['domestic_reagent_growth'],'%','国内试剂业务',1)
    add('ivd_overseas_reagent_yoy','境外试剂收入同比',nine['reagent_growth'],'%','海外试剂业务')
    add('ivd_overseas_reagent_share','境外试剂收入占比',nine['reagent_share'],'%','分母为海外主营收入')
    add('ivd_new_domestic','境内化学发光新增装机',nine['domestic_installed'],'台','前三季度国内完成装机，非活跃存量')
    add('ivd_sales_overseas','境外化学发光仪器销量',nine['overseas_sold'],'台','海外市场销售台数，不计入国内装机或活跃台数')
    add('ivd_snibe_domestic_large_share','境内大型机装机占比',nine['domestic_large'],'%','国内大型机占当期国内装机')
    add('ivd_snibe_foreign_large_share','境外中大型机销售占比',nine['overseas_large'],'%','海外中大型机占海外仪器销量')

    for key, metric, label, page in [('domestic','ivd_mainland_sales',domestic,1),
                                     ('reagent','ivd_overseas_reagent_revenue','境外试剂收入',2)]:
        def amount(d):
            return d[key] if key=='domestic' else d['overseas']*d['reagent_share']/100
        def prior(d):
            return amount(d)/(1+d[key+'_growth']/100)
        q = amount(nine)-amount(half)
        growth = round(100*(q/(prior(nine)-prior(half))-1),1)
        formula = ('20.22 − 13.21' if key=='domestic' else '16.76 × 68.87% − 10.97 × 68.47%')
        formula += f"（亿元）。上年同期按两期金额分别除以（1 + 各期同比）后相减，所用同比为 {nine[key+'_growth']:.2f}% 和 {half[key+'_growth']:.2f}%"
        add(metric,label,round(q*100)*1000000,'元',label,page,growth,formula)
        if key=='reagent':
            add('ivd_overseas_reagent_yoy','境外试剂收入同比',growth,'%',label,page,calculation=formula)
    return rows
