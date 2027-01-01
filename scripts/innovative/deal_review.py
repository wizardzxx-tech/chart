"""Apply sourced additions once, keeping the historical ledger and payments separate."""
from decimal import Decimal
import json
from pathlib import Path
from innovative.immunology import merged


def unique(rows, key):
    index = {r[key]: r for r in rows}
    if len(index) != len(rows):
        raise ValueError('Duplicate BD ' + key)
    return index


def profitability(r):
    def ratio(x,y):
        return None if x is None or not y else 100*x/y
    def diff(x,y):
        return None if None in (x,y) else round(x-y,8)
    def delta(k):
        return diff(r[k],r['previous' if k=='revenue' else 'prior_'+k])
    for prefix in ('','prior_'):
        for key in ('cost','goods','services','goods_cost','license_cost'):
            r.setdefault(prefix+key,None)
        revenue=r['previous' if prefix else 'revenue']
        fee=r[prefix+'license']
        cost=r[prefix+'cost']
        net=diff(revenue,fee)
        r[prefix+'gross_profit']=diff(revenue,cost)
        r[prefix+'license_profit']=diff(fee,r[prefix+'license_cost'])
        r[prefix+'margin']=ratio(r[prefix+'gross_profit'],revenue)
        r[prefix+'adjusted_margin']=ratio(diff(net,diff(cost,r[prefix+'license_cost'])),net)
        goods=r[prefix+'goods']
        r[prefix+'goods_margin']=ratio(diff(goods,r[prefix+'goods_cost']),goods)
        if prefix+'distribution' in r and diff(goods,r[prefix+'distribution'])!=net:
            raise ValueError('分销费未勾稽')
        if prefix+'cdmo' in r and diff(net,goods)!=r[prefix+'cdmo']:
            raise ValueError('CDMO未勾稽')
        if r[prefix+'services'] is not None and diff(net,goods)!=r[prefix+'services']:
            raise ValueError('药品、服务及许可未勾稽')
    for k in ('goods','services'):
        r[k+'_growth']=ratio(delta(k),r['prior_'+k])
    r['license_revenue_contribution']=ratio(delta('license'),delta('revenue'))
    r['license_profit_contribution']=ratio(delta('license_profit'),delta('gross_profit'))


def adjustment(rows,ubt,supplements):
    rows=rows+[dict(ticker='03933.HK',name='联邦制药',period='2026H1',unit='人民币百万',
                    revenue=ubt['revenue_2026h1_cny_k']/1000,previous=ubt['revenue_2025h1_cny_k']/1000,
                    license=ubt['license_2026h1_cny_k']/1000,prior_license=ubt['license_2025h1_cny_k']/1000,
                    cash=None,source=ubt['note3_url'],page='13',note='扣除许可后为外部销售。7月现金不重复确认。')]
    for r in rows:
        r.update(supplements.get(r['ticker']+'/'+r['period'],{}))
        total,old,fee,prior=[r[k] for k in ('revenue','previous','license','prior_license')]
        net=total-fee if fee is not None else None
        before=old-prior if prior is not None else None
        r.update(reported_growth=100*(total/old-1),license_share=fee/total*100 if fee is not None else None,
                 adjusted=round(net,8) if net is not None else None,adjusted_previous=round(before,8) if before is not None else None,
                 adjusted_growth=(net/before-1)*100 if before else None)
        profitability(r)
    return rows


def apply(db, reorder=None):
    config = Path(__file__).resolve().parents[2]/'config'
    ledger = json.loads((config/'deals-rm64.json').read_bytes())
    links = json.loads((config/'drug_links.json').read_bytes())
    supplement=json.loads((config/'deals-rm65.json').read_bytes())
    extra=json.loads((config/'deals-rm66.json').read_bytes())
    for name,items in extra['tables'].items():
        supplement['tables'][name].extend(items)
    supplement['events'].extend(extra['events'])
    supplement['analysis'].extend(extra['analysis'])
    ib=next(r for r in supplement['analysis'] if (r['ticker'],r['period'])==('01801.HK','2026H1'))
    ib.update(extra['innovent'])
    for name, items in supplement['tables'].items():
        ledger['tables'][name].extend(items)
    ledger['events'].extend(supplement['events'])
    for e in ledger['events']:
        if e['event_id']=='innovent/spero/ibi355/sper/现金首付':
            e.update(payer_paid=35,payer_iprd=35,payer_expense_period='2026Q3',
                     source_page='10-Q MD&A · Acquired IPR&D expense',
                     source_excerpt='8 月已付，买方另列研发费用。同笔收款见信达中报第 13 页。',
                     seller_url=ib['source'].split('#')[0]+'#page=13')
            deals_spero_url=e['source_url']
        if e['event_id']=='innovent/lilly/7/7/现金首付':
            e.update(withholding_cny_million=242.2,source_page='13、32、34',
                     source_excerpt='六月末对价列合同负债。预扣税按人民币披露，未推算净收款。')
    if reorder:
        reorder(ledger['events'])
    for name, items in ledger['tables'].items():
        unique(items,'id')
        unique(db[name],'id')
        db[name] = merged(db[name], items)
    deals = unique(db['licensing_deals'] + links['deals'],'id')
    deals['innovent/spero/ibi355']['counterparty_url']=deals_spero_url
    unique(ledger['events'],'event_id')
    seen = set()
    grouped = {}
    for event in ledger['events']:
        key = event['deal_id']
        identity = (key,event['event_type'],event['event_date'],event['accounting_period'],event.get('payment_month'))
        cash_event=event.get('received_amount') is not None or event.get('net_cash_received') is not None
        if identity in seen or (deals[key]['currency'] != event['currency'] and
                                (cash_event or event.get('revenue_recognized') is None or event['currency']!='CNY')):
            raise ValueError('Recheck BD receipt '+key)
        seen.add(identity)
        grouped.setdefault(key,[]).append(event)
    for key, values in ledger['updates'].items():
        if key not in deals:
            raise ValueError(key)
        for field, value in values.items():
            if deals[key].get(field) not in (None, [], value):
                raise ValueError('Re-review '+key+' '+field)
            deals[key][field] = value
    for key, events in grouped.items():
        deal = deals[key]
        amounts = [e for e in events if e.get('received_amount') is not None or e['net_cash_received'] is not None]
        if amounts:
            basis = 'net_cash_received' if any(e['net_cash_received'] is not None for e in amounts) else 'received_amount'
            if not all(e.get(basis) is not None for e in amounts):
                raise ValueError('Mixed receipt bases '+key)
            cash = float(sum(Decimal(str(e[basis])) for e in amounts))
            prior = deal.get('prior_receipt_million')
            first=[e[basis] for e in amounts if e['event_type']=='首付']
            if prior is not None and (first!=[prior] or deal['receipt_check_million']!=cash):
                raise ValueError('Receipt roll-forward '+key)
            if deal.get('cash_received_million') not in (None,cash,prior):
                raise ValueError('Unreconciled BD balance '+key)
            deal.update(cash_received_million=cash,cash_basis='扣税后净额' if basis=='net_cash_received' else '已披露收款，未拆税')
        paid = [e for e in events if e.get('payer_paid') is not None]
        if paid:
            for e in paid:
                if (e.get('payer_accrued') is not None or e['currency']!=deal['currency'] or
                    e.get('received_amount') not in (None,e['payer_paid'])):
                    raise ValueError('Check payer evidence '+key)
            deal['payer_paid_million']=float(sum(Decimal(str(e['payer_paid'])) for e in paid))
        deal['payment_events'] = sorted(events,key=lambda e:(e['event_date'] or e['announcement_date'],e['event_id']))
    for deal in deals.values():
        if not deal.get('note3_url'):
            continue
        prior,now = [deal['revenue_'+period+'_cny_k'] for period in ('2025h1','2026h1')]
        l0,l1 = [deal['license_'+period+'_cny_k'] for period in ('2025h1','2026h1')]
        deal.update(ex_license_prior_cny_k=prior-l0,ex_license_current_cny_k=now-l1,
                    reported_growth_pct=100*(now-prior)/prior,
                    ex_license_growth_pct=100*((now-l1)/(prior-l0)-1),
                    license_decline_share_pct=100*(l0-l1)/(prior-now))
    molecules = unique(db['molecules'],'id')
    for deal in deals.values():
        for asset in deal.get('asset_ids',[]):
            if asset not in molecules:
                raise ValueError('Unknown asset '+asset)
        if not deal.get('program_label') and not deal.get('title'):
            names = [molecules[m]['name'] for m in deal.get('asset_ids') or [deal['molecule_id']]]
            deal['program_label'] = ' / '.join(names)
    links['license_analysis']=adjustment(supplement['analysis'],deals['ubt251/novo/2025-03-24'],extra['supplements'])
    return links
