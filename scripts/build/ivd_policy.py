"""Rebuild reviewed IVD price and procurement snapshots from official workbooks."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from openpyxl import load_workbook
import requests

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / 'v2/ivd-icl/public-data'


def clean(value):
    return ' '.join(str(value).split()) if value is not None else ''


def price(value):
    try:
        result = Decimal(clean(value).replace(',', ''))
        return float(result) if result.is_finite() and result >= 0 else None
    except InvalidOperation:
        return None


def attachment(source, title, cache):
    """Resolve the current document attachment by title and keep its original hash."""
    portal = requests.get(source, timeout=25)
    portal.raise_for_status()
    links = {urljoin(source, a['href']) for a in BeautifulSoup(portal.content, 'html.parser').select('a[href]')
             if title in a.get_text(' ', strip=True) and a['href'].lower().endswith('.xlsx')}
    if len(links) != 1:
        raise ValueError(f'Expected one official workbook named {title}')
    url = links.pop()
    response = requests.get(url, timeout=40)
    response.raise_for_status()
    if not response.content.startswith(b'PK'):
        raise ValueError(f'Unexpected file format for {url}')
    raw = response.content
    (cache / (sha256(raw).hexdigest() + '.xlsx')).write_bytes(raw)
    workbook = load_workbook(BytesIO(raw), read_only=True, data_only=True)
    meta = {'source': source, 'file': url, 'sha256': sha256(raw).hexdigest(), 'sheet': workbook.worksheets[0].title}
    return workbook, meta


def lookup_rows(book, row, width):
    return enumerate(book.worksheets[0].iter_rows(min_row=row, max_col=width, values_only=True), row)


def label_group(name, code):
    for category, pattern in (
        ('甲状腺功能', '甲状腺|三碘甲状|甲状腺原氨酸|反三碘'), ('性激素', '促黄体|卵泡刺激|雌二醇|睾酮|泌乳素|催乳素|孕酮'),
        ('肿瘤标志物', '癌胚抗原|甲胎蛋白|附睾|特异性抗原|烯醇化酶|鳞状细胞癌|糖类抗原|胃泌素释放肽|细胞角蛋白'),
        ('心肌标志物', '肌钙蛋白|脑钠肽|利钠肽|肌红蛋白|肌酸激酶'), ('炎症指标', 'C反应蛋白|降钙素原|白细胞介素'),
        ('糖代谢', '血红蛋白糖|糖化血红蛋白|葡萄糖|胰岛素|C肽'), ('传染病', '病毒|肺炎支原体|梅毒|人类免疫缺陷'),
    ):
        if re.search(pattern, name, re.I):
            return category
    return {'012201': '临床检验', '012202': '输血与血型', '012203': '微生物', '012204': '分子诊断',
            '012205': '生化检验', '012206': '免疫检验'}.get(code[:6], '其他检验')


def price_rows(cache, manifest):
    output = []
    for region in manifest['prices']:
        current, evidence = attachment(region['source'], region['attachment'], cache)
        before = {}
        old_evidence = None
        if region.get('retired'):
            old, old_evidence = attachment(region['source'], region['retired'], cache)
            counts = Counter(clean(r[0]) for _, r in lookup_rows(old, 5, 12) if clean(r[11]) == '停用')
            for line, r in lookup_rows(old, 5, 12):
                code = clean(r[0])
                if clean(r[11]) == '停用' and counts[code] == 1:
                    before[code] = (line, r)
            old.close()
        source_id = region['id']
        metadata = {k: region[k] for k in ('province', 'status', 'published', 'effective')}
        metadata.update(evidence, id=source_id, retired=old_evidence)
        records = []
        seen = set()
        for line, r in lookup_rows(current, region['first_row'], 12):
            code, name, unit = map(clean, (r[1], r[2], r[5]))
            if not re.fullmatch(r'\d{15}', code):
                continue
            if code in seen or not name or not unit:
                raise ValueError(f'{source_id}/{code}: duplicate or incomplete price row')
            seen.add(code)
            grade = [price(x) for x in r[7:10]]
            record = {'code': code, 'item': name, 'group': label_group(name, code), 'unit': unit,
                      'prices': grade, 'price_text': [clean(x) for x in r[7:10]] if None in grade else None,
                      'payment': clean(r[region['payment_col']]), 'row': line}
            prior_code = region.get('comparable', {}).get(code)
            if prior_code:
                old_line, old = before[prior_code]
                mapped = clean(r[11])
                if '\n' in str(r[11]).strip() or mapped != clean(old[1]):
                    raise ValueError(f'{code}: reviewed mapping changed')
                record['prior'] = {'code': prior_code, 'item': clean(old[1]), 'unit': clean(old[5]),
                                   'prices': [price(x) for x in old[7:10]], 'row': old_line}
            records.append(record)
        if len(records) < 650 or sum('prior' in r for r in records) != len(region.get('comparable', {})):
            raise ValueError(f'{source_id}: incomplete official catalog or mapping')
        current.close()
        output.append({**metadata, 'records': records})
    return output


def match_brand(manufacturer, classification):
    normalized = unicodedata.normalize('NFKC', manufacturer).casefold()
    for record in classification:
        if re.search(record['pattern'], normalized):
            return record['region']
    return '未核实'


def vbp_rows(cache, manifest):
    v = manifest['vbp']
    catalog, files = attachment(v['source'], '中选产品供应清单', cache)
    quantity, qfiles = attachment(v['source'], '中选产品首年协议量明细', cache)
    supply = []
    by_key = {}
    for line, r in lookup_rows(catalog, 4, 18):
        flow, category, item, conversion, group = map(clean, r[1:6])
        certificate, product, pack, model, unit, maker, applicant, code = map(clean, r[9:17])
        amount = price(r[17])
        if not flow:
            continue
        key = (flow, code)
        count = price(conversion)
        normalized = amount / count if amount is not None and count and re.search('测试|人份', pack) and not re.search('校准|质控|清洗', product) else None
        row = [flow, category, item, certificate, product, pack, unit, maker, applicant, group, amount, normalized, line]
        if key in by_key and by_key[key][:-1] != row[:-1]:
            raise ValueError('Conflicting VBP supply product ' + str(key))
        if key not in by_key:
            by_key[key] = row
            supply.append(row)
    groups = defaultdict(lambda: {'境内品牌': 0, '境外品牌': 0, '未核实': 0, '境内注册': 0, '进口注册': 0, '注册未知': 0, 'lines': 0})
    items = defaultdict(lambda: [0, 0, 0])
    institutions = set()
    observed = set()
    for line, r in lookup_rows(quantity, 4, 23):
        flow, code, certificate, product, pack, count, applicant, maker, category, item = map(clean, r[:10])
        if not flow:
            continue
        province, institution, demand, contract = clean(r[13]), clean(r[20]), price(r[21]), price(r[22])
        key = (flow, code, institution)
        if not institution or province != '青海省' or contract is None or demand is None or contract > demand or key in observed:
            raise ValueError(f'Invalid or duplicate Qinghai contract row {line}')
        observed.add(key)
        institutions.add(institution)
        brand = match_brand(maker, v['brands'])
        origin = '进口注册' if '械注进' in certificate else '境内注册' if '械注准' in certificate else '注册未知'
        targets = ['全部', category]
        for target in targets:
            groups[target][brand] += contract
            groups[target][origin] += contract
            groups[target]['lines'] += 1
        summary = items[(category, item, maker, certificate, pack, brand, origin)]
        summary[0] += demand
        summary[1] += contract
        summary[2] += 1
    catalog.close()
    quantity.close()
    if len(supply) < 5000 or len(observed) < 1000:
        raise ValueError('Incomplete alliance VBP workbook')
    return {**{k: v[k] for k in ('round', 'region', 'published', 'effective', 'quantity_basis')},
            'supply_source': files, 'quantity_source': qfiles, 'supply': supply,
            'contracts': [list(k) + values for k, values in sorted(items.items())],
            'groups': dict(groups), 'institution_count': len(institutions), 'quantity_rows': len(observed),
            'brand_sources': v['brands'], 'events': v['events']}


def build(cache, target=TARGET):
    manifest = json.loads((ROOT / 'config/ivd_policy.json').read_text())
    cache.mkdir(parents=True, exist_ok=True)
    target.mkdir(parents=True, exist_ok=True)
    pricing = price_rows(cache, manifest)
    vbp = vbp_rows(cache, manifest)
    for name, data in [('service-prices', {'regions': pricing}), ('reagent-vbp', vbp)]:
        # Legacy workbooks cover only part of the maintained tariffs. Never
        # replace a versioned schedule with the original two-region seed.
        path = target / f'{name}.json'
        if name == 'service-prices' and path.exists():
            previous = json.loads(path.read_bytes())
            if previous.get('history') or previous.get('coverage'):
                continue
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    parser.add_argument('--out', type=Path, default=TARGET)
    args = parser.parse_args()
    build(args.cache, args.out)
