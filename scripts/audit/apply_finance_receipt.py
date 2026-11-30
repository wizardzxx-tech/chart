"""Apply exact, previously audited financial-window revisions on a checked-out commit."""
import argparse
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import tempfile

LEDGER = 'v2/pharmacy/public-data/financials.standard.json'
QUEUE = 'logs/review.json'


def payload(obj):
    return (json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode()


def digest(obj):
    return sha256(payload(obj)).hexdigest()


def material(row):
    return {k:v for k,v in row.items() if k not in ('filing','approved_revision')}


def atomic(path, obj):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as stream:
        other=Path(stream.name)
        stream.write(payload(obj))
    try:
        other.chmod(path.stat().st_mode & 0o777)
        os.replace(other,path)
    finally:
        other.unlink(missing_ok=True)


def approve(repo, receipt_path, approved_hash):
    raw=(repo/receipt_path).read_bytes()
    if sha256(raw).hexdigest()!=approved_hash:
        raise ValueError('The audited receipt did not match its approved SHA-256')
    receipt=json.loads(raw)
    if receipt['dataset_id']!='financials.standard' or receipt['changed_file']!=LEDGER or receipt['receipt_version']!=2:
        raise ValueError('Wrong receipt dataset or version')
    accepted=receipt['accepted']
    if not accepted or len(accepted)!=receipt['summary']['accepted']:
        raise ValueError('Incomplete audited records')
    ledger_path,queue_path=repo/LEDGER,repo/QUEUE
    ledger,queue=(json.loads(p.read_bytes()) for p in (ledger_path,queue_path))
    rows={r['id']:r for r in ledger['records']}
    changes=0
    to_close=0
    for key,proof in accepted.items():
        row=rows[proof['row_id']]
        next_digest=proof['after_material_sha256']
        if key not in queue['tasks'] and proof.get('allow_manual_review_registration'):
            task_key=sha256(f"financials.standard/{row['id']}/{next_digest}".encode()).hexdigest()[:24]
            if (row['ticker']!='300760.SZ' or not row['period'].startswith(('2023-09-30','2024-')) or task_key!=key
                or not receipt.get('original_filed_periods')):
                raise ValueError('Unable to identify the reviewed Mindray accounting scope')
            queue['tasks'][key]={'title':'财务周转口径修复 · '+row['id'],'dataset_id':'financials.standard','topic':'pharmacy',
                'url':proof['source'],'period':row['period'],'first_seen':receipt['verified_at'],'status':'open',
                'revision':True,'row_id':row['id'],'candidate_sha256':next_digest,'unit_id':row['ticker']}
        task=queue['tasks'][key]
        base_digest=proof['before_material_sha256']
        current_digest=digest(material(row))
        if (task['dataset_id']!='financials.standard' or task['row_id']!=row['id']
            or next_digest!=task['candidate_sha256'] or next_digest!=proof['warmup_confirmation_sha256']
            or base_digest!=proof['deliberately_truncated_sha256'] or proof['reported_source_fields_changed']
            or task['status'] not in ('open','resolved')
            or task['status']=='resolved' and task.get('receipt_sha256')!=approved_hash):
            raise ValueError('Queued candidate and exact audit proof differ: '+key)
        approval={'task_id':key,'receipt_sha256':approved_hash,'receipt_path':receipt_path.as_posix(),
                  'reviewed_at':receipt['verified_at'],'kind':'calculation_window_repair','source':proof['source']}
        if current_digest==base_digest:
            candidate=deepcopy(row)
            for field,(before,after) in proof['values_before_and_after'].items():
                parts=field.split('.')
                safe_suppression=(
                    after is None and proof.get('allow_withhold_mixed_basis') and row['id']=='300760.SZ/2023-09-30'
                    and parts[0] in ('quarter', 'ttm')
                    and '.'.join(parts[1:]) in {'cost','selling','gross_margin','dio','dpo','ccc','expenses.selling'})
                if parts[0] not in ('quarter','ttm') or (after is None and not safe_suppression):
                    raise ValueError('Only approved derived quarterly or TTM fields can be repaired')
                if not safe_suppression and before is not None and (not isinstance(before,(int,float)) or abs(after-before)>1e-5):
                    raise ValueError('Receipt would change an existing calculated value')
                branch=candidate
                for k in parts[:-1]:
                    branch=branch[k]
                if branch[parts[-1]]!=before:
                    raise ValueError('Published field has changed: '+row['id']+'/'+field)
                branch[parts[-1]]=after
            if digest(material(candidate))!=next_digest:
                raise ValueError('Derived values no longer match the approved candidate: '+row['id'])
            prior=candidate.get('approved_revision')
            if prior and prior!=approval:
                approval['previous_approval']=prior
            candidate['approved_revision']=approval
            rows[row['id']]=candidate
            changes+=1
        elif current_digest!=next_digest or (row.get('approved_revision') or {}).get('receipt_sha256')!=approved_hash:
            raise ValueError('The ledger row changed since review or has conflicting approval: '+row['id'])
        if task['status']=='open':
            task.update(status='resolved',reviewed_at=receipt['verified_at'],receipt_sha256=approved_hash,
                        receipt_path=receipt_path.as_posix(),approval=approval,
                        resolution=('已撤下因历史费用重分类产生的混合口径单季及TTM衍生值，披露原值保留。' if proof.get('allow_withhold_mixed_basis') else '2023 期初及 TTM 余额窗口已补齐。既有报表原值未修改。'))
            to_close+=1
    # Both documents are validated in full first. A retry also repairs an interrupted queue write.
    if changes:
        ledger['records']=[rows[r['id']] for r in ledger['records']]
        ledger['updated_at']=max(ledger.get('updated_at',''),receipt['verified_at'])
        atomic(ledger_path,ledger)
    if to_close:
        queue['generated_at']=max(queue.get('generated_at',''),receipt['verified_at'])
        atomic(queue_path,queue)
    return {'repaired_rows':changes,'closed_reviews':to_close,'already_applied':len(accepted)-changes}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('receipt',type=Path)
    parser.add_argument('--sha256',required=True)
    parser.add_argument('--repo',type=Path,default=Path.cwd())
    args=parser.parse_args()
    if args.receipt.is_absolute() or '..' in args.receipt.parts:
        parser.error('Receipt uses a repository-relative audited path')
    print(json.dumps(approve(args.repo,args.receipt,args.sha256),ensure_ascii=False))
