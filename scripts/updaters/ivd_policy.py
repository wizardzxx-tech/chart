"""Monitor official price and procurement notices and versions of accepted XLSX files."""
from hashlib import sha256
import json
from pathlib import Path

from research.checks import unit
from updaters import notices
from updaters.http import SourceUnavailable

ROOT = Path(__file__).resolve().parents[2] / 'v2/ivd-icl/public-data'


def originals(province):
    prices = json.loads((ROOT / 'service-prices.json').read_text())
    for region in prices['regions']:
        if region['province'] == province:
            yield '检验收费', region
            if region['retired']:
                yield '旧项目价格', region['retired']
    if province == '青海':
        vbp = json.loads((ROOT / 'reagent-vbp.json').read_text())
        yield '集采中选', vbp['supply_source']
        yield '首年协议量', vbp['quantity_source']


def collect(spec, http, start, end):
    queue = []
    checks = []
    warnings = []
    index = spec['source_url']
    try:
        discovered = notices.collect(spec, http, start, end)['notices']
        queue.extend(discovered)
        checks.append(unit('公告目录', 'listing', end, 'records' if discovered else 'no_new', count=len(discovered)))
    except (SourceUnavailable, ValueError) as error:
        warnings.append(f'公告目录 · {error}')
        checks.append(unit('公告目录', 'listing', end, 'failed', detail=error))
    for label, file in originals(spec['province']):
        try:
            raw = http.get(file['file'], limit=18_000_000)
            if not raw.startswith(b'PK'):
                raise ValueError('官网下载未返回 XLSX')
            digest = sha256(raw).hexdigest()
        except (SourceUnavailable, ValueError) as error:
            warnings.append(f'{label} · {error}')
            checks.append(unit(label, 'official XLSX', end, 'failed', detail=error))
            continue
        changed = digest != file['sha256']
        checks.append(unit(label, 'official XLSX', end, 'records' if changed else 'no_new', count=int(changed)))
        if changed:
            queue.append({'title': f'{spec["province"]} · {label}附件版本变更', 'url': file['file'],
                          'period': end, 'published': end, 'source_document': file['source'],
                          'indicators': '原始表格版本核对', 'revision': True,
                          'dataset_checksum': digest, 'previous_sha256': file['sha256']})
    if warnings and all(row['status'] == 'failed' for row in checks):
        raise SourceUnavailable('；'.join(warnings))
    return {'notices': queue, 'checks': checks, 'warnings': warnings}
