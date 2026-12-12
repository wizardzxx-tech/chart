"""Retire false Merck revisions only with exact, replayable digest evidence."""
from hashlib import sha256
import json
import re

NAME='innovative.oncology-sales'

def digest(record):
    raw=json.dumps(record,ensure_ascii=False,indent=2,allow_nan=False)+'\n'
    return sha256(raw.encode()).hexdigest()

def reconcile_documents(root, rows, tasks, now):
    candidates=[t for t in tasks.values() if t.get('dataset_id')==NAME and t.get('status')=='open'
                and t.get('revision') and t.get('first_seen') and t.get('candidate_sha256')]
    if not candidates:
        return
    state=next((r for r in rows if r['dataset_id']==NAME),None)
    if not state:
        return
    source=root/'v2/innovative-drugs/public-data'/f'{NAME}.json'
    records={r['id']:r for r in json.loads(source.read_bytes())['records']}
    evidence={}
    for month in {t['first_seen'][:7] for t in candidates}:
        log=root/'logs'/f'checks-{month}.jsonl'
        if not log.exists():
            continue
        with log.open(encoding='utf8') as stream:
            for line in stream:
                if NAME not in line:
                    continue
                event=json.loads(line)
                if event['dataset_id']==NAME:
                    for item in event.get('source_files',[]):
                        evidence[event['time'],item['url']]=item.get('sha256')
    count=0
    for task in candidates:
        current=records.get(task.get('row_id'))
        raw_hash=evidence.get((task['first_seen'],task['url']))
        if not current or current['source']!=task['url'] or not re.fullmatch('[0-9a-f]{64}',raw_hash or ''):
            continue
        replay={**current,'provenance':{**current['provenance'],'sha256':raw_hash}}
        if digest(replay)!=task['candidate_sha256']:
            continue
        task.update(status='resolved',reviewed_at=now,resolution='identical_disclosure',
                    evidence_sha256=raw_hash,retained_record_sha256=digest(current))
        count+=1
    checks=state.get('subtasks',[])
    if count and checks and state['status']=='Source unavailable' and all(
            t.get('last_ok') and t['last_ok']==state.get('last_checked') and
            t['status']=='pending_revision' for t in checks):
        state['status']='Pending review'
