"""Row-specific decisions. Container drift alone never proves an approval changed."""
import json
from research.disclosure_checks import digest


def action_id(identifier):
    application, kind, number, date = identifier.split('/')
    return '/'.join((application.upper(), kind.upper(), str(int(number))))


def label_index(app):
    labels = {}
    for s in app.get('submissions', []):
        if s.get('submission_status') != 'AP':
            continue
        key = action_id('/'.join([app['application_number'], s['submission_type'],
                                 str(s['submission_number']), s.get('submission_status_date','')]))
        labels[key] = sorted([[str(d.get(k) or '') for k in ('id','date','url')]
                              for d in s.get('application_docs', []) if d.get('type') == 'Label'])
    return labels


def classification(t, receipt, key):
    ds = t['dataset_id']
    if t.get('revision'):
        if ds.endswith('reference-history'):
            if key in receipt.get('conflicts', {}):
                return 'P1', 'provider_conflict', '参考源金额冲突，缺同税号同口径官方月表'
            return 'P1', 'unreproduced', '历史参考版本未复现，不得覆盖'
        if ds.endswith('fda-actions'):
            return 'P1', 'unreproduced', '审批记录或标签须比对历史版本'
        return 'P1', 'revision', '需比对原公告与修订版明细'
    if 'discovery' in ds or 'publications' in ds:
        return 'P2', 'discovery', '待核研究对象、终点与重复发表'
    return 'P1', 'document', '待核原件、披露期及提取字段'


def review(root, tasks, now):
    evidence = json.loads((root/'config/replay62.json').read_text())
    records = {}
    for key, t in tasks.items():
        if t['status'] != 'open':
            continue
        ds = t['dataset_id']
        row = t.get('row_id','')
        code = row.split('/')[0] if ds.endswith('fda-actions') else t.get('url','').split('/')[-1]
        e = evidence.get(code,{})
        if key in e.get('tasks',[]) and ds.endswith('fda-actions'):
            if ds not in records:
                path = root/'v2/innovative-drugs/public-data'/(ds+'.json')
                records[ds] = {v['id']:v for v in json.loads(path.read_text())['records']}
            prior = records[ds].get(row)
            if prior and prior['source']==t['url'] and prior['period']==t['period']:
                replay = dict(prior, provenance=dict(prior['provenance'], sha256=e['application_hash']))
                if digest(replay)==t['candidate_sha256'] and prior!=replay:
                    t.update(status='resolved',reviewed_at=now,decision='same_action',
                             approval=dict(rule='application-container-v1',receipt=code,
                                           before=digest(prior),after=digest(replay),impact='none'))
                    continue
        priority, reason, blocker = classification(t,e,key)
        t.update(priority=priority, classification=reason, blocker_reason=blocker)
        if reason=='provider_conflict':
            t['reference_evidence'] = dict(receipt=code,amount=e['conflicts'][key],currency='USD')


def fda_guard(root, previous, response):
    """Guard both previous IDs and duplicates within or across query batches."""
    known = {action_id(r['id']):r for r in previous}
    pinned = json.loads((root/'config/replay62.json').read_text())
    file=root/'logs/fda-labels.json'
    captured=json.loads(file.read_text()) if file.exists() else {}
    seen = {}
    conflicts = {}
    accepted = []
    for r in response['records']:
        k = action_id(r['id'])
        prior = known.get(k)
        labels = response.get('labels',{}).get(k)
        baseline = pinned.get(k.split('/')[0],{}).get('labels',{}).get(k,captured.get(k,{}).get('labels'))
        if prior and (prior['id']!=r['id'] or (baseline is not None and labels is not None and labels!=baseline)):
            conflicts[r['id']] = (prior,baseline,labels)
        elif k in seen:
            if r['item']!=seen[k]['item']:
                raise ValueError('Conflicting FDA approval identifiers: '+k)
            continue
        seen[k] = r
        accepted.append(r)
    return accepted, conflicts
