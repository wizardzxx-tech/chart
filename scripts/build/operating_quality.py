"""Evidence projections. The filing ledger and its IDs remain immutable."""
from decimal import Decimal
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def implied(a, b):
    keys = ('ticker','period','period_kind','platform','comparison','scope','source')
    if any(a[k]!=b[k] for k in keys) or a['comparison']!='同比' or b['value']<=-100:
        return None
    return round(float(100*(Decimal(str(a['value']))-Decimal(str(b['value'])))/(100+Decimal(str(b['value'])))),6)


def project(snapshot):
    cfg=json.loads((ROOT/'config/operating-rm66.json').read_bytes())
    rows=snapshot['records']
    rows.extend(cfg['metrics'])
    rows.extend(json.loads((ROOT/'config/ivd-products.json').read_bytes()))
    index={r['id']:r for r in rows}
    if len(index)!=len(rows):
        raise ValueError('经营观测 ID 冲突')
    for r in rows:
        doc=cfg['dates'].get(r['source'])
        if doc and doc['ticker']==r['ticker'][:6] and not r.get('input_ids'):
            r.update(published=doc['published'],available_on=doc['published'],point_in_time=True,
                     date_basis='巨潮公告索引 · 日期粒度',filing_url=doc['filing_url'])
    for r in cfg['metrics']:
        if not r['metric'].endswith('_revenue_growth'):
            continue
        b=index[r['id'].replace('_revenue_growth/','_tests/')]
        value=implied(r,b)
        if value is None:
            continue
        metric=r['metric'].replace('_revenue_growth','_unit_change')
        row=dict(r,id=r['id'].replace(r['metric'],metric),metric=metric,origin='Calculated',
                 value=value,extraction='rm66-calculated',label=r['platform']+' · 隐含单位测试收入变化',
                 input_ids=[r['id'],b['id']],baseline_page=b['page'],baseline_source=b['source'],
                 formula='(1+试剂收入同比)/(1+测试量同比)−1，含结构、渠道、库存和时差影响，非纯价格')
        if row['id'] in index:
            raise ValueError(row['id'])
        rows.append(row)
        index[row['id']]=row

    def available(r,chain=()):
        if r['id'] in chain:
            raise ValueError('派生循环')
        if r.get('input_ids') and any(k not in index for k in r['input_ids']):
            r.update(available_on=None,point_in_time=False,date_basis='输入未匹配')
        elif r.get('input_ids'):
            dates=[available(index[k],chain+(r['id'],)) for k in r['input_ids']]
            if r.get('available_on'):
                dates.append(r['available_on'])
            r.update(available_on=max(dates) if all(dates) else None,point_in_time=all(dates),
                     date_basis='输入及披露最晚日期' if all(dates) else '输入日期待核')
        return r.get('available_on')

    for r in rows:
        available(r)
        if r.get('available_on') and r['available_on']<r['period']:
            raise ValueError('可用日早于统计截止日 '+r['id'])
    aliases=cfg['aliases']
    archive=[]
    scale={'元':1,'亿元':100000000}
    for old,new in aliases.items():
        a,b=index[old],index[new]
        if (any(a[k]!=b[k] for k in ('period','ticker')) or new in aliases or
            abs(Decimal(str(a['value']))*scale[a['unit']]-Decimal(str(b['value']))*scale[b['unit']])>
            (50 if a['metric'] in ('mr_int_sales','mr_ivd_new','mr_ivd_legacy') else 0)):
            raise ValueError('需重审历史映射 '+old)
        archive.append(dict(a,canonical_id=new))
        b['alternate_id']=old
        b['alternate_source']=a['source']
        b['alternate_page']=a['page']
        if a['metric'].startswith('mr_ivd_'):
            b['raw_cny']=a['value']
            b['classification']=a['metric']
        if a.get('available_on') and not b.get('available_on') and a.get('pdf_sha256')==b.get('pdf_sha256'):
            b.update(available_on=a['available_on'],date_basis=a['date_basis'],point_in_time=True)
    for r in rows:
        if r['metric']=='ivd_maccura_immune_dispatch':
            r.update(label='免疫平台仪器出库',scope='迈克免疫平台出库，地域未拆分。',revision='原文未限定为国内',revised_at='2027-01-01')
        if r['ticker']=='603882.SH' and r['metric'].startswith('icl_ar_') and r['period']=='2025-06-30':
            ref=index.get(r['id'].replace('2025-06-30','2026-06-30').replace('/half','/point'))
            if ref and ref['id'] in aliases.values():
                r.update(period_kind='point',scope=ref['scope'],label=ref['label'])
    rows[:]=[r for r in rows if r['id'] not in aliases]
    snapshot.update(alternate_evidence=archive,series_aliases=cfg['series'])
