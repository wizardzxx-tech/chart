"""List HS10 revision events or replay a batch against its exact public source version."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path

from data_update import ROOT, REVIEW, TODAY, dump_json, load_registry, read_json, save
from research.trade_review import revision_batches
from updaters.http import HTTP
from updaters.trade_monthly_sources import collect_archive
from validators.data import material, validate_records


def replay(batch, spec, http):
    tasks = batch['tasks']
    start, end = min(t['period'] for t in tasks), max(t['period'] for t in tasks)
    code = batch['source'].rsplit('/', 1)[-1]
    result = collect_archive({**spec, 'review_unit': code}, http, start, end)
    found = {row['id']: row for row in result['records']}
    source = next((x for x in http.evidence if x['url'] == batch['source']), None)
    same = bool(source and batch['original_sha256'] == source['sha256'])
    destination = ROOT / spec['local_data_path']
    originals = {row['id']: row for row in read_json(destination, {'records': []})['records']}
    rows = []
    for task in tasks:
        candidate = found.get(task['row_id'])
        match = candidate is not None and sha256(dump_json(material(candidate, spec))).hexdigest() == task['candidate_sha256']
        old = originals.get(task['row_id'])
        if same and match and old:
            validate_records(spec, [candidate], [], TODAY)
        rows.append({**task, 'candidate_matches': match, 'old': old, 'candidate': candidate if match else None})
    return {**batch, 'receipt_version': 1, 'checked_source': source, 'same_source_version': same,
            'source_checks': result['checks'], 'target': spec['local_data_path'], 'rows': rows,
            'ready_for_evidence_review': same and all(r['candidate_matches'] and r['old'] for r in rows)}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--batch')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    batches = revision_batches(ROOT, read_json(REVIEW, {})['tasks'])
    if args.batch:
        batch = next((r for r in batches if r['id'] == args.batch), None)
        if not batch:
            parser.error('Unknown open batch')
        spec = next(r for r in load_registry() if r['dataset_id'] == batch['dataset_id'])
        http = HTTP()
        try:
            result = replay(batch, spec, http)
        finally:
            http.session.close()
    else:
        result = {'batches': batches, 'open_tasks': sum(len(b['tasks']) for b in batches)}
    if args.output:
        save(args.output, result)
    else:
        print(dump_json(result).decode())


if __name__ == '__main__':
    main()
