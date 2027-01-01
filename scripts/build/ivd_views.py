"""Build lazy IVD and ICL views from approved research data and the standard ledger."""
import json


def build(site):
    def read(path):
        return json.loads((site / 'v2' / path).read_text())

    target = site / 'v2/ivd-icl/public-data'
    if not target.exists():
        return

    def write(name, value):
        (target / (name + '.json')).write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n')

    from build.tariff_views import build as tariffs
    tariffs(target)
    from build.icl_outsourcing import build as outsourcing
    write('outsourcing', outsourcing())
    all_operating = read('update-center/operating-metrics.json')['records']
    from build.snibe import snibe_records
    # Keep estimates in the IVD research view, outside the approved financial ledger.
    have = {r['id'] for r in all_operating}
    all_operating.extend(r for r in snibe_records() if r['id'] not in have)
    context = read('ivd-icl/public-data/industry-context.json')
    issuers = read('ivd-icl/companies.json')
    ledger = read('pharmacy/public-data/financials.standard.json')['records']
    ivd = [r for r in all_operating if r['topic'] == 'ivd'] + context['derived']
    # Preserve the H1/FY disclosure filters without duplicating an ageing balance.
    icl = []
    for r in all_operating:
        if r['topic']!='icl':
            continue
        if (r['period_kind']=='point' and r['metric'] in ('icl_ar_lt1','icl_ar_1_2','icl_ar_2_3','icl_ar_gt3')
                and r['period'][5:] in ('06-30','12-31')):
            r=dict(r,measure='期末余额',period_kind='half' if r['period'].endswith('06-30') else 'annual')
        icl.append(r)
    financial = [dict(ticker=r['ticker'], period=r['period'], source=r['source'],
                      filing={k:r['filing'].get(k) for k in ('announced','document_url')},
                      quarter={k:r['quarter'].get(k) for k in ('operating_cash_flow','capex')},
                      ttm={'dso':r['ttm'].get('dso')}, approved_revision=r.get('approved_revision'))
                 for r in ledger if r['ticker'] in issuers['icl']]
    issuers['ivd'].update({'300396.SZ':'迪瑞医疗','002022.SZ':'科华生物'})
    write('ivd-analytics', {'companies': issuers['ivd'], 'records': ivd})
    write('icl-analytics', {'companies': issuers['icl'], 'records': icl, 'financial': financial})
    records = []
    for ticker, metric, label in (
        ('300832.SZ', 'ivd_new_domestic', '新产业 · 国内新增装机'),
        ('300832.SZ', 'ivd_overseas_reagent_yoy', '新产业 · 海外试剂收入同比'),
        ('603882.SH', 'icl_ar_gross', '金域医学 · 应收账款原值'),
        ('300244.SZ', 'icl_services_revenue', '迪安诊断 · 诊断服务收入'),
    ):
        candidates = [r for r in all_operating if r['ticker'] == ticker and r['metric'] == metric and r['period_kind'] in ('half', '9m')]
        if not candidates:
            continue
        latest = max(candidates,key=lambda r:r['period'])
        previous = str(int(latest['period'][:4])-1) + latest['period'][4:]
        comparable = next((r for r in candidates if r['period'] == previous and r['period_kind'] == latest['period_kind']), None)
        records.append({'label': label, 'topic': latest['topic'], 'current': latest, 'prior': comparable})
    write('snapshot', records)
