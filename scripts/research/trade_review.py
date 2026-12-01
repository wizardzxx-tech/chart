"""Group canonical HS10 revision tasks by the original fetched document and release event."""
from collections import defaultdict
from hashlib import sha256
import json


def revision_batches(root, tasks):
    pending = {k: t for k, t in tasks.items() if t['status'] == 'open' and
               t['dataset_id'].endswith('.trade-reference-history') and t.get('revision')}
    relevant = {(t['dataset_id'], t['first_seen']) for t in pending.values()}
    evidence = defaultdict(set)
    for path in sorted((root / 'logs').glob('checks-*.jsonl')):
        for line in path.read_text().splitlines():
            event = json.loads(line)
            key = (event.get('dataset_id'), event.get('time'))
            if key in relevant:
                for source in event.get('source_files', []):
                    evidence[(*key, source['url'])].add(source['sha256'])
    groups = {}
    for task_id, task in sorted(pending.items()):
        dataset, seen, source = (task[k] for k in ('dataset_id', 'first_seen', 'url'))
        hashes = evidence[dataset, seen, source]
        version = next(iter(hashes)) if len(hashes) == 1 else None
        key = (dataset, seen, source, version or 'unverified')
        batch = groups.setdefault(key, {'id': sha256('\n'.join(key).encode()).hexdigest()[:16],
                                        'dataset_id': dataset, 'source': source, 'event': seen,
                                        'original_sha256': version, 'version': version, 'tasks': []})
        batch['tasks'].append({'id': task_id, 'period': task['period'], 'row_id': task['row_id'],
                               'candidate_sha256': task['candidate_sha256']})
    return sorted(groups.values(), key=lambda batch: (batch['dataset_id'], batch['event'], batch['source']))
