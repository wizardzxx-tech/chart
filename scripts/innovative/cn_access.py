"""Reviewed CN product events and versioned national reimbursement clauses."""
from functools import lru_cache
from pathlib import Path
import json


@lru_cache(maxsize=1)
def evidence():
    return json.loads((Path(__file__).resolve().parents[2]/'config/cn-adc-access.json').read_bytes())


def integrate(name, records):
    if name not in ('sources', 'indications', 'molecules', 'regulatory_events',
                    'commercial_events', 'reimbursement'):
        return records
    data = evidence()
    additions = {r['id']: r for r in data.get(name, [])}
    if len(additions) != len(data.get(name, [])):
        raise ValueError(f'Duplicate CN input in {name}')
    out = []
    for original in records:
        row = original
        key = row['id']
        if name == 'molecules' and key in data['aliases']:
            row = dict(row, aliases=list(dict.fromkeys(row['aliases'] + data['aliases'][key])))
        if name == 'regulatory_events' and key.startswith('CN/sac-tmt/tnbc-1l/2026-07-30/'):
            row = dict(row, scope_id='tnbc-io-ineligible',
                       support_ids=list(dict.fromkeys([*row.get('support_ids', []), data['review_source_id']])),
                       molecule_ids=['sac-tmt'])
        item = additions.pop(key, None)
        if item:
            if item.get('previous_period') and row['period'] == item['previous_period']:
                if row['source_id'] not in item['support_ids'] or row['product_id'] != item['product_id']:
                    raise ValueError(f'Unexpected previous approval {key}')
                row = {**row, **item}
            elif any(row.get(k) != v for k, v in item.items()):
                raise ValueError(f'Review conflicting CN evidence {key}')
        out.append(row)
    return out + [dict(r) for r in additions.values()]


def validate_access(ids):
    seen = set()
    for name in ('regulatory_events','commercial_events','reimbursement'):
        for r in ids.get(name, {}).values():
            if r.get('region') != 'CN' or r.get('product_id') not in ('datroway','sac-tmt-cn'):
                continue
            for s in r.get('support_ids', []):
                if s not in ids['sources']:
                    raise ValueError(f'Missing supporting source {s}')
            if name == 'reimbursement':
                key = (name, r['region'], r['product_id'], r['scope_id'], r['version'])
                if (not r.get('notice_source_id') or not r['original_text'] or
                    not r['announcement_date'] <= r['effective_from'] <= r['agreement_end'] or
                    (r['standard_marker'] == '*' and r['payment_standard'] is not None)):
                    raise ValueError(f'Invalid reimbursement {key}')
            else:
                key = (r['region'], r['product_id'], r['indication_id'], r['action_kind'], r['period'])
                if r.get('setting_id') and ids['treatment_settings'][r['setting_id']]['indication_id'] != r['indication_id']:
                    raise ValueError(f'Wrong indication {key}')
                if r.get('trial_id') and not any(
                    c['trial_id']==r['trial_id'] and c['setting_id']==r['setting_id']
                    for c in ids['trial_comparisons'].values()):
                    raise ValueError(f'Wrong trial setting {key}')
            if key in seen:
                raise ValueError(f'Duplicate CN event {key}')
            seen.add(key)
