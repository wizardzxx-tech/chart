"""Publication-time diagnostics. No inference of official availability from elapsed time."""
from calendar import monthrange
from datetime import date, timedelta
import json
import re
import yaml

ALTERNATIVES = {
    'services.activity': [('卫健委统计数据', 'https://www.nhc.gov.cn/mohwsbwstjxxzx/tjtjnj/tjsj_list.shtml'),
                          ('南昌市卫健委转载目录', 'https://hc.nc.gov.cn/ncwjw/gktjsj/bmxxgk_list.shtml')],
    'innovative.lilly-reports': [('礼来发布稿', 'https://www.prnewswire.com/news/eli-lilly-and-company/'),
                                  ('SEC 季报', 'https://www.sec.gov/edgar/browse/?CIK=59478')],
    'innovative.oncology-sales': [('SEC 季报', 'https://www.sec.gov/edgar/browse/?CIK=310158')],
}
# Review targets for operational triage, never official publication commitments.
LAG = {'monthly':45, 'monthly + annual':180, 'quarterly':60, 'annual':150, 'semiannual':90, 'weekly':14}
def release(row):
    freq = row['data_frequency']
    p = str(row.get('latest_data_period',''))
    if freq not in LAG or not re.fullmatch(r'20\d\d(?:-\d\d(?:-\d\d)?|Q[1-4]|H[12])?', p):
        return None
    year = int(p[:4])
    if len(p)==4 and freq!='annual':
        return None
    if freq=='weekly':
        return (date.fromisoformat(p)+timedelta(days=7+LAG[freq])).isoformat() if len(p)==10 else None
    m = int(p[5:])*3 if 'Q' in p else int(p[5:])*6 if 'H' in p else int(p[5:7]) if len(p)>4 else 12
    if m not in range(1,13):
        return None
    step={'quarterly':3,'annual':12,'semiannual':6}.get(freq,1)
    y,mon=divmod(year*12+m-1+step,12)
    return (date(y,mon+1,monthrange(y,mon+1)[1])+timedelta(days=LAG[freq])).isoformat()

def binding(spec, row, site):
    path=spec.get('local_data_path')
    name=spec['dataset_id']
    if not path or name.endswith(('.discovery','-discovery','-reports','-publications')):
        return 'review_only'
    if not (site/path).is_file():
        return 'unbound'
    if row.get('chart_binding'):
        return 'chart_applied' if row.get('chart_applied_at') else 'configured_only'
    if name in {'cms.catalog','fda.drugsfda','fda.insulins','nih.clinical-trials','fda.research-actions','vax.agency-coverage'}:
        return 'reference'
    if (site/'v2'/row['topic']/'index.html').is_file() and row.get('section'):
        return 'topic_resource'
    return 'unbound'

def classify(row, asof):
    checks=row.get('subtasks',[])
    c=row.get('coverage',{})
    status=row.get('status')
    waiting=row.get('pending_review_tasks',0)
    if status=='Validation failed':
        return 'extraction_failed',row.get('detail') or '提取或校验失败'
    if status=='Source unavailable':
        return 'source_failed',row.get('detail') or '来源请求失败'
    if status=='Partial success' or c.get('failed') or c.get('uncovered'):
        return 'partial',row.get('detail') or '存在未覆盖的子项'
    if waiting or status=='Pending review':
        return 'pending_review',f'有 {waiting} 条待核对' if waiting else '等待审核'
    if row['frontend_binding']=='unbound':
        return 'unbound','未找到注册数据文件或展示入口'
    if checks and all(x['status']=='unpublished' for x in checks):
        return 'not_released','来源目录明确标记所查期间尚未发布'
    if row['frontend_binding']=='configured_only' and row.get('last_success'):
        return 'binding_unverified','已取得数据，尚无图表应用记录'
    if row.get('expected_release_date') and row['expected_release_date']<asof:
        return 'overdue_check','已过内部复核日，需复核来源及统计期'
    if not row.get('monitoring_enabled'):
        return 'manual','依赖人工核验'
    if not row.get('last_checked'):
        return 'unchecked','尚无检查记录'
    if row['frontend_binding']=='review_only':
        return 'monitor_only','仅监测候选，不直接覆盖图表'
    return ('within_window',None) if row.get('expected_release_date') else ('unknown_release','暂无可靠发布日期')

def apply(site,root,state):
    specs={s['dataset_id']:s for s in yaml.safe_load((root/'config/dataset_registry.yaml').read_text())['datasets']}
    rows=state['datasets']
    if len(rows)!=len(specs) or {r['dataset_id'] for r in rows}!=set(specs):
        raise ValueError('Registry and publication status do not match')
    provinces=json.loads((root/'config/ivd_provinces.json').read_bytes())
    tariffs=json.loads((site/'v2/ivd-icl/public-data/service-prices.json').read_bytes())['regions']
    regions={r['province']:r['status'] for r in tariffs}
    asof=state['generated_at'][:10]
    for row in rows:
        name=row['dataset_id']
        spec=specs[name]
        checks=row.get('subtasks',[])
        if name=='ivd.policy-provinces':
            # Only imported tariffs can advance the coverage date. The monitoring run is independent.
            row['latest_data_period']=max([row.get('latest_data_period') or '']+
                [r['published'] for r in tariffs if r.get('published') and r.get('records')])
        expected=release(row)
        row.update(expected_release_date=expected,release_date_basis='internal_review_estimate' if expected else None,
                   last_successful_update=row.get('last_success'),frontend_binding=binding(spec,row,site),
                   official_unreleased_count=sum(t['status']=='unpublished' for t in checks),
                   fallback_sources=ALTERNATIVES.get(name,[]))
        if name=='ivd.policy-provinces':
            indexes={t['id']:t for t in checks if t['kind']=='provincial policy catalog'}
            row['province_coverage']=[dict(province=p,catalog=indexes.get(p,{}).get('status','unchecked'),
                policy=regions.get(p,'未核入价格表'),urls=urls) for p,urls in provinces.items()]
        if name.endswith(('.trade-monthly','.trade-hs6','.trade-reference-history','.trade-summary')):
            path=site/spec['local_data_path']
            records=json.loads(path.read_bytes())['records'] if path.is_file() else []
            row['trade_coverage']={'records':len(records),**{field:sum(r.get(field) is not None for r in records)
                for field in ('amount','qty','asp') if any(field in r for r in records)}}
        row['freshness_status'],row['blocker_reason']=classify(row,asof)
