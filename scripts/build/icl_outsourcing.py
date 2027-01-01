"""Build the two-hospital event ledger. Never infer a contract from an award."""
import json
from datetime import date
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[2] / 'config/icl-outsourcing.json'
OPTIONAL = ('project_id lot notice_date contract_start contract_end service_months supplier '
            'previous rate_label raw_pct ceiling_pct payment_pct reduction_pct inferred_pct '
            'bid_score best_raw_pct tariff tariff_version adjustment budget_yuan award_yuan '
            'contract_estimate_yuan settlement_yuan note').split()


def penetration(sent, total):
    if not sent or not total:
        return None
    for key in ('hospital', 'start', 'end', 'scope', 'unit'):
        if not sent.get(key) or sent[key] != total.get(key):
            return None
    n, d = sent.get('quantity'), total.get('quantity')
    if n is None or not d or not 0 <= n <= d:
        return None
    return 100 * n / d


def build(data=None):
    data = data or json.loads(SOURCE.read_text())
    rows = {}
    keys = set()
    for event in data['events']:
        doc = data['documents'][event['document']]
        r = {**dict.fromkeys(OPTIONAL), **doc, **event}
        rid, stage = r['id'], r['stage']
        key = (r['hospital'], r['project_id'] or r['document'], r['lot'], stage, r['notice_date'])
        if rid in rows or key in keys or r['source_url'] in {
                s['url'] for d in data['documents'].values() for s in d.get('reprints', [])}:
            raise ValueError('Duplicate or reprinted event: ' + rid)
        keys.add(key)
        if not r['locator'] or not r['source_url'].startswith('https://'):
            raise ValueError(rid)
        date.fromisoformat(r['notice_date'] or r['contract_start'])
        if (r['notice_date'] or r['contract_start']) > data['as_of']:
            raise ValueError(rid)
        if r['previous']:
            prev = rows[r['previous']]
            if (not r['project_id'] or any(r[k] != prev[k] for k in ('project_id','hospital','lot','category'))
                    or prev['notice_date'] > r['notice_date'] or prev.get('next')
                    or (prev['stage'], stage) not in {('招标','中标'), ('中标','终止')}):
                raise ValueError('Invalid package chain: ' + rid)
            prev['next'] = rid
            if stage == '终止':
                prev.update(status='已终止', terminated_on=r['notice_date'], termination_url=r['source_url'])
            elif r['payment_pct'] is not None and (
                    r['tariff'] != prev['tariff'] or r['payment_pct'] > prev['ceiling_pct']):
                raise ValueError('Review tariff or cap: ' + rid)
        elif stage == '终止':
            raise ValueError('Missing previous award: ' + rid)
        if stage == '合同' and not r['contract_start'] <= r['contract_end'] < data['as_of']:
            raise ValueError('Review contract term: ' + rid)
        r['status'] = {'中标':'有效中标', '招标':'招标历史', '终止':'已终止', '合同':'历史合同'}[stage]
        r['inferred_pct'] = None
        if r['bid_score'] is not None:
            candidate = 100 - r['raw_pct']
            if (r['payment_pct'] is not None or r['reduction_pct'] is not None or candidate <= 0
                    or round(10 * (100-r['best_raw_pct']) / candidate, 2) != r['bid_score']):
                raise ValueError('Recheck score or supply contract separately: ' + rid)
            r['inferred_pct'] = candidate
        if r['payment_pct'] is not None:
            if not r['tariff'] or stage not in ('合同','中标') or not 0 < r['payment_pct'] <= 100:
                raise ValueError(rid)
            if r['reduction_pct'] is not None and r['payment_pct'] + r['reduction_pct'] != 100:
                raise ValueError(rid)
        r['evidence'] = ('合同明示' if stage == '合同' else '公告公式' if r['payment_pct'] is not None
                         else '评分推断' if r['inferred_pct'] is not None else '招标上限' if stage == '招标' else '终止公告')
        sent, total = r.get('sent'), r.get('total')
        r['sent_qty'] = sent.get('quantity') if sent else None
        r['total_qty'] = total.get('quantity') if total else None
        r['penetration_pct'] = penetration(sent, total) if sent and sent['hospital']==r['hospital'] else None
        rows[rid] = r

    for r in rows.values():
        r['active_award'] = r['status'] == '有效中标'
        r['current_payment_pct'] = r['payment_pct'] if r['active_award'] else None
    return {'schema': data['schema'], 'as_of': data['as_of'], 'records':list(rows.values())}
