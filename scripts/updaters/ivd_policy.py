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
            if province == '新疆' and region.get('mapping'):
                yield '项目映射', region['mapping']
            if region['retired']:
                yield ('取消清单' if region.get('supersedes') else '旧项目价格'), region['retired']
    if province == '青海':
        vbp = json.loads((ROOT / 'reagent-vbp.json').read_text())
        yield '集采中选', vbp['supply_source']
        yield '首年协议量', vbp['quantity_source']


def collect(spec, http, start, end):
    if spec.get("province") == "全国":
        return national(spec, http, start, end)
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


def national(spec, http, start, end):
    """Check government indices for each jurisdiction and version every available attachment."""
    from concurrent.futures import ThreadPoolExecutor
    from urllib.parse import urljoin, urlsplit

    from bs4 import BeautifulSoup
    import re
    from updaters.http import HTTP

    root = ROOT.parents[2]
    catalog = json.loads((root / 'config/ivd_provinces.json').read_text())
    coverage = json.loads((ROOT / 'service-prices.json').read_text())
    accepted = {r['province']: r for r in coverage['regions']}

    def per_province(entry):
        province, urls = entry
        client = HTTP()
        discovered, checks, warnings, queued = {}, [], [], []
        issues = []
        try:
            valid=[]
            for index in dict.fromkeys(urls[1:] + urls[:1]):
                if index==urls[0] and valid:
                    continue
                try:
                    raw = client.get(index)
                    visible = BeautifulSoup(raw, 'html.parser')
                    if len(visible.select('a[href]')) < 10 or visible.select_one('title') is None:
                        raise ValueError('省级栏目未返回可识别公告索引')
                    for row in notices.notices_from_html(raw,index,spec['title_pattern']):
                        if start <= row['published'] <= end:
                            discovered[row['url']] = row
                    if province=='广东':
                        for anchor in visible.select('a[href*="/hdjlpt/yjzj/answer/"]'):
                            title=anchor.get('title') or anchor.get_text(strip=True)
                            url=urljoin(index,anchor['href'])
                            if not re.search(spec['title_pattern'],title) or urlsplit(url).netloc!='hsa.gd.gov.cn' or urlsplit(url).scheme!='https':
                                continue
                            page=BeautifulSoup(client.get(url),'html.parser')
                            date=page.select_one('meta[name="PubDate"]')
                            if date and start<=date['content'][:10]<=end:
                                discovered[url]=dict(title=title,url=url,published=date['content'][:10])
                    if not discovered and index!=urls[0] and not notices.notices_from_html(raw,index,'.'):
                        issues.append('结构待核 · 未识别可定位日期的公告')
                        continue
                    # A fallback homepage cannot prove there were no new policies.
                    if not discovered and index == urls[0]:
                        issues.append('备用首页未检出带日期的匹配公告')
                        continue
                    valid.append(index)
                except (SourceUnavailable, ValueError) as error:
                    issues.append(str(error))
            if valid:
                checks.append(unit(province,'provincial policy catalog',end,'records' if discovered else 'no_new',
                                   count=len(discovered),detail=' / '.join(valid)))
                warnings.extend(f'{province} · {issue}' for issue in issues)
            if not checks:
                reason = '；'.join(issues)
                category=('访问限制' if re.search(r'HTTP (401|403|412|429)|Restricted',reason) else
                          '地址失效' if 'HTTP 404' in reason else
                          '连接失败' if re.search('Timeout|Error|HTTP 5',reason) else
                          '索引解析待核' if '结构' in reason or '可识别' in reason else '仅首页，发布状态未核')
                reason=category+' · '+reason
                warnings.append(f'{province} · {reason}')
                checks.append(unit(province, 'provincial policy catalog', end, 'failed', detail=reason))
            region = accepted.get(province)
            for row in discovered.values():
                try:
                    body = client.get(row['url'])
                    soup = BeautifulSoup(body,'html.parser')
                    attachments = sorted({urljoin(row['url'],a['href']) for a in soup.select('a[href]')
                        if re.search(r'\.(?:xlsx?|docx?|pdf|zip)(?:[?#&]|$)',a['href'],re.I) and
                        urlsplit(urljoin(row['url'],a['href'])).hostname == urlsplit(row['url']).hostname})
                    if not attachments:
                        raise ValueError('未从公告解析出同站附件')
                    files = [{'url':url,'sha256':sha256(client.get(url,limit=24_000_000)).hexdigest()} for url in attachments[:12]]
                    digest = sha256(json.dumps(files,sort_keys=True).encode()).hexdigest()
                    checks.append(unit(f'{province}/{row["url"]}', 'policy attachments', end,'records',count=len(files)))
                    seen = {item['sha256'] for item in (region, region.get('retired'), region.get('mapping')) if item} if region else set()
                    if row['published'] > spec['review_since'] or (
                            region and row['url'] == region['source'] and not seen <= {x['sha256'] for x in files}):
                        queued.append({**row,'title':province+' · '+row['title'],'period':row['published'],
                            'indicators':spec['label'],'dataset_checksum':digest,'attachments':files,
                            'revision':bool(region and row['url']==region['source'])})
                except (SourceUnavailable, ValueError) as error:
                    warnings.append(f'{province} · {error}')
                    checks.append(unit(f'{province}/{row["url"]}', 'policy attachments', end,'failed',detail=error))
                    if row['published'] > spec['review_since']:
                        queued.append({**row,'title':province+' · '+row['title'],'period':row['published'],
                            'indicators':spec['label'],'attachment_error':str(error)})
            # Directly verify previously approved official attachment URLs even after an older notice falls off the index.
            if region and region['tier']==1 and province not in ('青海','新疆'):
                for item in (region,region.get('mapping'),region.get('retired')):
                    if not item:
                        continue
                    try:
                        url=item['file']
                        raw=client.get(url,limit=24_000_000)
                        signature = b'%PDF-' if url.lower().endswith('.pdf') else b'PK'
                        if not raw.startswith(signature):
                            raise ValueError('附件格式与已核文件不符')
                        digest=sha256(raw).hexdigest()
                        changed=digest != item['sha256']
                        checks.append(unit(province+'/'+url,'approved price attachment',end,'records' if changed else 'no_new',count=int(changed)))
                        if changed:
                            queued.append({'title':province+' · 收费附件版本修订','url':url,'published':end,'period':end,
                                'dataset_checksum':digest,'previous_sha256':item['sha256'],'source_document':region['source'],
                                'indicators':spec['label'],'revision':True})
                    except (SourceUnavailable,ValueError) as error:
                        warnings.append(f'{province} · {error}')
                        checks.append(unit(province+'/'+item['file'],'approved price attachment',end,'failed',detail=error))
            return queued, checks, warnings, client.evidence
        finally:
            client.session.close()

    notices_out, checks, warnings = {}, [], []
    with ThreadPoolExecutor(max_workers=7) as pool:
        for found, units, errors, evidence in pool.map(per_province,catalog.items()):
            notices_out.update({row['url']:row for row in found})
            checks.extend(units)
            warnings.extend(errors)
            http.evidence.extend(evidence)
    return {'notices':list(notices_out.values()),'checks':checks,'warnings':warnings}
