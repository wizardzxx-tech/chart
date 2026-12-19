"""Project the current review queue onto the existing publication status."""
from collections import defaultdict
import re

from research.checks import GOOD, PROBLEM, summarize


def reconcile(states, tasks):
    open_tasks = defaultdict(list)
    for task in tasks.values():
        if task['status'] == 'open':
            open_tasks[task['dataset_id']].append(task)
    for state in states:
        active = open_tasks[state['dataset_id']]
        units = {task['unit_id'] for task in active if task.get('unit_id') and task.get('revision')}
        state['pending_review_tasks'] = len(active)
        state['pending_revision_tasks'] = sum(bool(task.get('revision')) for task in active)
        # Keep the last collection outcome, replace only the live queue count.
        if re.match(r'^\d+ 份来源文件待审核。',state.get('detail') or ''):
            state['detail']=re.sub(r'^\d+ 份来源文件待审核。',f'{len(active)} 份来源文件待审核。',state['detail'])
        checks = state.get('subtasks', [])
        previous = {check['id'] for check in checks if check['status'] == 'pending_revision'}
        for check in checks:
            if check['status'] == 'pending_revision' and check['id'] not in units:
                check['status'] = check.pop('pre_review_status', 'unchanged' if check.get('latest_period') else 'no_new')
                check.pop('detail', None)
        if checks:
            counts = state['coverage'] = summarize(checks)
            checked_units = {check['id'] for check in checks}
            counts['pending_revision'] += len(units - checked_units)
        if not (previous or units or state.get('status') == 'Pending review'):
            continue
        if (state['status']=='Source unavailable' and units and checks
                and all(t['status']=='pending_revision' for t in checks)
                and all(t.get('last_ok')==state.get('last_checked') and t.get('last_ok') for t in checks)):
            state['status']='Pending review'
        if state['status'] in ('Validation failed', 'Source unavailable', 'Manual update required'):
            continue
        state['quality_notes'] = [note for note in state.get('quality_notes', [])
                                  if not any(note.startswith(key + ':') for key in previous - units)]
        if any(check['status'] in PROBLEM and check['status'] != 'pending_revision' for check in checks):
            state['status'] = 'Partial success' if any(check['status'] in GOOD for check in checks) else state['status']
        elif active:
            state['status'] = 'Pending review'
        elif state['status'] in ('Pending review', 'Partial success'):
            state['status'] = 'Updated' if state.get('last_success', '') > state.get('last_checked', '') else 'No new data'
        if active:
            state['detail'] = f'当前待审 {len(active)} 条' + (f'，涉及 {len(units)} 个采集子项。' if units else '。')
            if checks and (counts['failed'] or counts['uncovered']):
                state['detail'] += f'来源失败 {counts["failed"]}，未覆盖 {counts["uncovered"]}。'
        elif previous or '待审核' in (state.get('detail') or ''):
            state['detail'] = '审核队列已关闭。具体发布及复核记录见更新日志。'
