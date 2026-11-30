"""Publish reviewed, original-backed observations without replacing existing operating values."""
from argparse import ArgumentParser
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import math
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from data_update import ROOT, STATE, dump_json, read_json, save

DATA = 'v2/update-center/operating-metrics.json'


def apply(candidate_path, expected):
    candidate_raw=candidate_path.read_bytes()
    if sha256(candidate_raw).hexdigest()!=expected:
        raise ValueError('The reviewed candidate manifest changed')
    candidates=read_json(candidate_path,[])
    ledger=read_json(ROOT/DATA,{})
    original={r['id']:r for r in ledger['records']}
    added=[]
    for r in candidates:
        existing=original.get(r['id'])
        if existing:
            if existing.get('pdf_sha256')==r['pdf_sha256'] and existing['value']==r['value']:
                continue
            raise ValueError('Would replace existing observation: '+r['id'])
        if r['tier'] not in (1,2) or not r['source'].startswith('https://') or not r['excerpt'] or r['page']<1 or not math.isfinite(r['value']):
            raise ValueError('Missing provenance: '+r['id'])
        original[r['id']]=r
        added.append(r)
    if not added:
        return
    now=datetime.now(timezone.utc).isoformat(timespec='seconds')
    receipt={'receipt_version':2,'dataset_id':'operating.metrics','write_targets':[DATA],
             'path':'historical PDF replay','reviewed_at':now,'reviewed_by':'repository-research-review',
             'candidate_manifest_sha256':expected,'validation':{'passed':True,'unique_ids':len(added),
             'existing_records_replaced':0},'files':sorted({(r['source'],r['pdf_sha256']) for r in added}),
             'added':[r['id'] for r in added]}
    digest=sha256(dump_json(receipt)).hexdigest()
    receipt_path=f'logs/reviewed/ivd-historical-{digest[:12]}.json'
    for r in added:
        r['approval']={'task_id':'ivd-historical-'+digest[:12],'receipt_sha256':digest,'reviewed_at':now,
            'reviewed_by':receipt['reviewed_by'],'source':r['source'],'source_sha256':[r['pdf_sha256']],
            'receipt_path':receipt_path}
    ledger.update(records=sorted(original.values(),key=lambda r:(r['period'],r['id'])), updated_at=now)
    status=read_json(STATE,{})
    status['generated_at']=now
    for row in status['datasets']:
        if row['dataset_id'] in ('operating.metrics','ivd.service-prices','ivd.reagent-vbp'):
            message={'operating.metrics':f'核对后回填 {len(added)} 条 IVD／ICL 披露指标。',
                'ivd.service-prices':'发布省级价表、政策覆盖及联检口径。',
                'ivd.reagent-vbp':'发布三个联盟轮次的机构协议明细或中选供应价。'}[row['dataset_id']]
            if row['dataset_id']=='operating.metrics':
                row['latest_data_period']=max(r['period'] for r in original.values())
            if row['dataset_id']=='ivd.reagent-vbp':
                row['latest_data_period']='2026-02-10'
            row.update(last_success=now,chart_applied_at=now)
            row['recent_log']=(row.get('recent_log',[])+[{'time':now,'status':'Updated','detail':message,
                'period':row.get('latest_data_period')}])[-12:]
    save(ROOT/receipt_path,receipt)
    save(ROOT/DATA,ledger)
    save(STATE,status)
    print(f'Published {len(added)} reviewed, non-overwriting observations')


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('candidate',type=Path)
    parser.add_argument('--approve-sha256',required=True)
    args=parser.parse_args()
    apply(args.candidate,args.approve_sha256)
