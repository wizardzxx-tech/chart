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


def apply(db):
    config = Path(__file__).resolve().parents[2]/'config'
    ledger = json.loads((config/'deals-rm64.json').read_bytes())
    links = json.loads((config/'drug_links.json').read_bytes())
    for name, items in ledger['tables'].items():
        unique(items,'id')
        db[name] = merged(db[name], items)
    deals = unique(db['licensing_deals'] + links['deals'],'id')
    unique(ledger['events'],'event_id')
    seen = set()
    grouped = {}
    for event in ledger['events']:
        key = event['deal_id']
        identity = (key,event['event_type'],event['event_date'],event['accounting_period'],event.get('payment_month'))
        if identity in seen or deals[key]['currency'] != event['currency']:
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
            basis = 'net_cash_received' if amounts[0]['net_cash_received'] is not None else 'received_amount'
            if not all(e.get(basis) is not None for e in amounts):
                raise ValueError('Mixed receipt bases '+key)
            cash = float(sum(Decimal(str(e[basis])) for e in amounts))
            prior = deal.get('prior_receipt_million')
            if prior is not None and (amounts[0][basis]!=prior or deal['receipt_check_million']!=cash):
                raise ValueError('Receipt roll-forward '+key)
            if deal.get('cash_received_million') not in (None,cash,prior):
                raise ValueError('Unreconciled BD balance '+key)
            deal.update(cash_received_million=cash,cash_basis='扣税后净额' if basis=='net_cash_received' else '已披露收款，未拆税')
        deal['payment_events'] = events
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
    return links
