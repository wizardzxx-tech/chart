"""Apply verified consolidated columns without changing the archived filing ledger."""
from decimal import Decimal
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BALANCE = 'consolidated_contract_liabilities'


def research_companies(companies):
    # These projections must not change the monitored universe or sector samples.
    extra = [('300676.SZ','华大基因','ivd'),('688506.SH','百利天恒','innovative-drugs')]
    return companies + [dict(ticker=t,name=n,topics=[s],market=t[-2:],
                             disclosure_url='https://www.cninfo.com.cn/new/disclosure/stock?stockCode='+t[:6])
                        for t,n,s in extra if not any(c['ticker']==t for c in companies)]


def current(doc):
    header = doc['header']
    if ('合并资产负债表' not in header or '元' not in header or
        re.search('母公司|年初调整|调整数|万元|千元|变动原因',header)
        or not doc['row'].startswith('合同负债 ')):
        raise ValueError(header)
    # Do not concatenate note numbers, current and previous balances.
    amounts = re.findall(r'(?<!\S)\d{1,3}(?:,\d{3})+(?:\.\d{2})?(?!\S)',doc['row'])
    value = float(amounts[0].replace(',','')) if amounts else None
    if value != doc['value']:
        raise ValueError(doc['row'])
    return value


def enrich(records):
    data=json.loads((ROOT/'config/operating-rm65.json').read_bytes())
    reports=data['reports']
    date=data['reviewed']
    index={r['id']:r for r in records}
    sources={d['source']:d for d in reports.values()}
    template={r['ticker']:r for r in records if r['metric']==BALANCE}
    for key,doc in reports.items():
        t,d=key[:9],key[9:]
        value=current(doc)
        uid=f'{t}/{d}/{BALANCE}/point'
        if value is None:
            if uid in index:
                raise ValueError('Empty balance '+uid)
            continue
        if uid not in index:
            item={k:template[t][k] for k in ('ticker','metric','topic','period_kind','unit','label','scope')}
            index[uid]=dict(item,id=uid,period=d,source=doc['source'],value=value,origin='Reported',
                            extraction='rm65-disclosure',qualifier='')
            records.append(index[uid])
        r=index[uid]
        if r['source']!=doc['source'] or r['unit']!='元':
            raise ValueError(uid)
        if r['value']!=value:
            if key!='688575.SH2023-06-30' or r['value']!=526345867.05:
                raise ValueError('Unexpected revision '+uid)
            r.update(prior_value=r['value'],prior_page=r['page'],revision='原提取误用年初调整表，改用合并期末列，附注七38 p173 复核',
                     revised_at=date,revision_source='https://notice.10jqka.com.cn/api/pdf/f980f8e8af86361e.pdf')
        r.update(value=value,page=doc['page'],header_page=doc['header_page'],excerpt=doc['row'],
                 document_title=doc['document_title'],pdf_sha256=doc['pdf_sha256'])
    for r in data['metrics']:
        ir=r.pop('ir',False)
        doc=data['ir' if ir else 'reports'][r['ticker']+r['period']]
        r.setdefault('origin','Reported')
        r.update(extraction='rm65-calculated' if r['origin']=='Calculated' else 'rm65-disclosure',
                 **{k:doc[k] for k in ('document_title','source','pdf_sha256','published')})
        if ir:
            r.update(indexed_date=doc['indexed_date'])
        if r['id'] in index:
            raise ValueError(r['id'])
        index[r['id']]=r
        records.append(r)
    for r in records:
        if r['ticker']=='300760.SZ' and r['metric']=='ivd_segment_revenue' and r['period'] in ('2025-12-31','2026-06-30'):
            ref=index['300760.SZ/'+r['period']+'/mr_ivd_new/'+r['period_kind']]
            if abs(ref['value']-r['value'])>50:
                raise ValueError('IVD reporting precision')
            r.update(comparable_prior=ref['comparable_prior'],baseline_page=ref['baseline_page'],
                     baseline_source=ref['source'],baseline_kind=ref['baseline_kind'],period_yoy=ref['period_yoy'],
                     raw_cny=ref['value'],formula='同比取附注45原元值 ÷ 同表重列基数 − 1，原报金额保留',
                     revision='同比改用重列分类',revised_at=date)
            doc=reports[r['ticker']+r['period']]
        else:
            doc=sources.get(r.get('source'))
        if not doc and r['ticker']=='688575.SH' and r['source'].endswith(('1225635488.PDF','1225515269.PDF')):
            doc=reports[r['ticker']+r['period']]
        if doc:
            r.update(published=doc['published'],filing_url=doc['filing_url'])
        elif not r.get('extraction','').startswith(('rm64','rm65')) and r.get('extraction'):
            continue
        r.update(available_on=doc['published'] if doc else None,reviewed_at=date,
                 date_basis='交易所公告日' if doc else '首发日期待核')
    for r in records:
        if r.get('extraction') in ('rm64-calculated','rm65-calculated') and r.get('input_ids'):
            a,b=[index[i] for i in r['input_ids']]
            inputs=[a.get('available_on'),b.get('available_on')]
            r.update(available_on=max(inputs) if all(inputs) else None,baseline_source=b['source'],
                     baseline_page=b['page'],date_basis='全部输入最晚公告日' if all(inputs) else '输入日期待核')
            if r['metric'].startswith('uih_'):
                if (a['metric']!=b['metric'] or a['unit']!=b['unit'] or
                    (a['period_kind'],b['period_kind'])!=('9m','half') or a['period'][:4]!=b['period'][:4] or
                    round(Decimal(str(a['value']))-Decimal(str(b['value'])),r['precision'])!=Decimal(str(r['value']))):
                    raise ValueError('Scope or rounding '+r['id'])
        if 'available_on' in r:
            r['point_in_time']=bool(r['available_on'])
