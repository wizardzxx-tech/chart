"""Close stale filing revisions when the exact candidate came from a truncated warm-up window."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from data_update import ROOT, REVIEW, load_registry, read_json, dump_json, save
from research.financial_periods import quarterly
from updaters.finance import a_share
from updaters.http import HTTP
from validators.data import material


def reconcile(write):
    spec = next(row for row in load_registry() if row['dataset_id'] == 'financials.standard')
    first = spec['incremental_start']
    published = {r['id']: r for r in read_json(ROOT / spec['local_data_path'], {})['records']}
    queue = read_json(REVIEW, {})
    companies = {x['ticker']: x for x in read_json(ROOT / 'config/company_registry.json', {})['companies']}
    grouped = {}
    baseline_year = first[:4]
    for key, row in queue['tasks'].items():
        if row['status'] == 'open' and row['dataset_id'] == spec['dataset_id'] and row['period'][:4] == baseline_year:
            grouped.setdefault(row['row_id'].split('/')[0], []).append((key, row))
    now = datetime.now(timezone.utc).isoformat(timespec='seconds')

    def verify(entry):
        ticker, tasks = entry
        client = HTTP()
        try:
            current = a_share(companies[ticker], client, first, now[:10])
            with_history = {r['id']: material(r, spec) for r in current}
            truncated = {r['id']: material(r, spec) for r in quarterly(current)}
            accepted = []
            for key, task in tasks:
                ident = task['row_id']
                old = material(published[ident], spec)
                exact = with_history.get(ident) == old
                faulty_digest = sha256(dump_json(truncated[ident])).hexdigest() if ident in truncated else None
                if exact and faulty_digest == task['candidate_sha256']:
                    accepted.append((key, {'row': ident, 'published_sha256': sha256(dump_json(old)).hexdigest(),
                        'truncated_candidate_sha256': faulty_digest, 'files': client.evidence}))
            return accepted
        finally:
            client.session.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        closed = dict(pair for result in pool.map(verify, grouped.items()) for pair in result)
    outstanding = sum(map(len, grouped.values())) - len(closed)
    print(f'{len(closed)} exact equivalent records, {outstanding} still require substantive review')
    if write and closed:
        receipt = {'reason': 'Prior-year balance and YTD inputs were omitted in the 2024 incremental query.',
                   'verified_at': now, 'ledger_values_unchanged': True, 'closed': closed}
        digest = sha256(dump_json(receipt)).hexdigest()
        path = f'logs/reviewed/financial-warmup-{digest[:12]}.json'
        save(ROOT / path, receipt)
        for identifier in closed:
            queue['tasks'][identifier].update(status='resolved', reviewed_at=now, receipt_sha256=digest,
                resolution='增量窗口缺少期初及上年累计，足窗重放与已发数据一致', receipt_path=path)
        save(REVIEW, queue)
    return outstanding


if __name__ == '__main__':
    p = ArgumentParser(description=__doc__)
    p.add_argument('--apply', action='store_true')
    sys.exit(bool(reconcile(p.parse_args().apply)))
