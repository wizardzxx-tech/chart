"""Auditable period bridges. Never interpret a stock/flow residual as removals."""
from build.snibe import snibe_records


def additions(records):
    rows = [r for r in snibe_records() if r['origin']=='Reported']
    index = {r['id']:r for r in records + rows}
    mac, ya, sn = '300463.SZ','688575.SH','300832.SZ'
    fy, q1, h1, q3 = '2025-12-31','2026-03-31','2026-06-30','2026-09-30'

    def bridge(t, date, kind, metric, left, right, label=None, scope=None, plus=False):
        a,b = [index[t+'/'+key] for key in (left,right)]
        if a.get('qualifier') or b.get('qualifier') or a['unit']!=b['unit'] or a['period']!=date:
            raise ValueError('Inexact bridge '+left)
        value = a['value'] + (1 if plus else -1)*b['value']
        row = dict(id='/'.join((t,date,metric,kind)),ticker=t,topic='ivd',metric=metric,
                   period=date,period_kind=kind,origin='Calculated',extraction='rm64-calculated',
                   label=label or a['label'],scope=scope or a['scope'],value=value,unit=a['unit'],
                   source=a['source'],page=a['page'],published=a.get('published'),
                   baseline_source=b['source'],baseline_page=b['page'],input_ids=[a['id'],b['id']],
                   formula=f"{a['label']} {a['value']:g} {'+' if plus else '−'} {b['label']} {b['value']:g} = {value:g} {a['unit']}")
        rows.append(row)
        index[row['id']] = row

    for ticker,years,second in [(sn,['2025','2026'],'ivd_sales_overseas'),(ya,['2026'],'ivd_new_overseas')]:
        for year in years:
            for metric in ('ivd_new_domestic',second):
                bridge(ticker,year+'-09-30','quarter',metric,year+'-09-30/'+metric+'/9m',
                       year+'-06-30/'+metric+'/half',scope='同年9M减半年，'+
                       ('海外销量，非装机' if metric=='ivd_sales_overseas' else '同范围化学发光新增装机'))
    for metric in ('ivd_new_domestic','ivd_sales_overseas'):
        bridge(sn,fy,'quarter',metric,fy+'/'+metric+'/annual','2025-09-30/'+metric+'/9m',scope='全年减9M，'+
               ('海外销量，非装机' if metric=='ivd_sales_overseas' else '境内新增装机'))
    bridge(ya,q3,'quarter','yhl_global_new',q3+'/ivd_new_domestic/quarter',q3+'/ivd_new_overseas/quarter',
           '全球化学发光新增装机','境内及海外新增装机之和',True)
    bridge(ya,q3,'quarter','ivd_auto_new',q3+'/ivd_auto_new/9m',h1+'/ivd_auto_new/half',scope='流水线9M减半年')
    for start,end,kind,stock,flow,key,name in [
        (h1,q3,'quarter','ivd_total_global','yhl_global_new','clia','化学发光装机'),
        (fy,h1,'half','ivd_auto_total','ivd_auto_new','line','流水线'),
        (h1,q3,'quarter','ivd_auto_total','ivd_auto_new','line','流水线'),
        (fy,h1,'half','mac_lab_signed','mac_lab_new','lab','智慧化实验室签单')]:
        ticker = mac if key=='lab' else ya
        bridge(ticker,end,kind,key+'_stock_change',end+'/'+stock+'/point',start+'/'+stock+'/point',
               name+'净变动','期末累计减期初累计')
        bridge(ticker,end,kind,key+'_unexplained',end+'/'+flow+'/'+kind,end+'/'+key+'_stock_change/'+kind,
               name+'未解释差额','新增减累计净变动。原因待核，不推断撤机、取消或重述')
    for start,end in [(fy,q1),(q1,h1)]:
        bridge(mac,end,'quarter','mac_lab_delivered_net',end+'/mac_lab_delivered/point',start+'/mac_lab_delivered/point',
               '智慧化实验室交付净增加（计算）','相邻季末交付累计差，验收及项目试剂收入待核')
    return rows
