"""Replay reviewed provincial price schedules and derive comparable single-analyte pairs."""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
from unicodedata import normalize

from openpyxl import load_workbook

from ivd_policy import clean, label_group, price

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / 'v2/ivd-icl/public-data/service-prices.json'


def key(name):
    return re.sub(r'\s+', '', normalize('NFKC', clean(name))).casefold()


def analyte(name):
    name = re.sub(r'\([A-Za-z0-9.αβγ_+%/-]+\)', '', key(name))
    name = re.sub(r'检测费|检测|测定|测量|定量|血清|血浆|\(化学发光法\)|\(免疫法\)', '', name)
    return {'促卵泡激素': '卵泡刺激素', '卵泡刺激激素': '卵泡刺激素', '促黄体激素': '促黄体生成素',
            '催乳素': '泌乳素', '三碘甲腺原氨酸': '三碘甲状腺原氨酸',
            '游离三碘甲腺原氨酸': '游离三碘甲状腺原氨酸'}.get(name, name)


def workbook_rows(path, sheet, start, width):
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        yield from enumerate(book.worksheets[sheet].iter_rows(min_row=start, max_col=width, values_only=True), start)
    finally:
        book.close()


def original(info, entry, evidence, sheet=None):
    name, url = entry
    return {'source': info['source'], 'file': url, 'sha256': sha256((evidence / name).read_bytes()).hexdigest(),
            'sheet': sheet or name}


def row_data(number, name, unit, amounts, codes, province_id, line, **extra):
    code = codes.get(key(name), f'{province_id}-{number}')
    return {'code': code, 'item': clean(name), 'group': label_group(clean(name), code), 'unit': clean(unit),
            'prices': [price(x) for x in amounts], 'price_text': [clean(x) for x in amounts], 'payment': '',
            'row': line, **extra}


def read_xlsx(evidence, info, codes):
    hb = info['province'] == '河北'
    new_file, mapping_file, old_file = [evidence / item[0] for item in info['files']]
    new_items = workbook_rows(new_file, 0, 15 if hb else 5, 10)
    old_items = workbook_rows(old_file, 2 if hb else 0, 4, 9)
    candidate_map = defaultdict(set)
    reverse_map = defaultdict(set)
    current = None
    for line, row in workbook_rows(mapping_file, int(hb), 5, 16):
        if str(row[0]).isdigit() and row[1]:
            current = key(row[1])
        old_code = clean(row[11 if hb else 10])
        if current and old_code:
            candidate_map[current].add(old_code)
            reverse_map[old_code].add(current)
    before = defaultdict(list)
    for line, row in old_items:
        old_code, name = clean(row[1]), clean(row[2])
        unit = clean(row[3 if hb else 5])
        amounts = ([price(row[4]), price(row[5]), None] if hb else [price(row[6]), None, None])
        if old_code and name and unit and any(v is not None for v in amounts):
            before[old_code].append({'code': old_code, 'item': name, 'unit': unit, 'prices': amounts, 'row': line,
                                    'exclusions': clean(row[4]) if not hb else '', 'terms': clean(row[7])})
    result = []
    for line, row in new_items:
        seq, name = row[:2]
        unit = row[9 if hb else 6]
        if not str(seq).isdigit() or not name or not unit:
            continue
        record = row_data(seq, name, unit, (row[7], row[8] if hb else None, None), codes, info['id'], line,
                          surcharge=clean(row[5 if hb else 4]), extension=clean(row[6 if hb else 5]),
                          terms=clean(row[4 if hb else 8]))
        if not any(x is not None for x in record['prices']):
            continue
        matches = []
        for old_code in sorted(candidate_map[key(name)]):
            if len(reverse_map[old_code]) != 1 or len(before[old_code]) != 1:
                continue
            previous = before[old_code][0]
            if analyte(previous['item']) != analyte(name) or previous['exclusions'] or previous['terms']:
                continue
            if record['unit'] == previous['unit'] or (
                set((record['unit'], previous['unit'])) == {'项', '次'} and record['group'] in CORE and
                not re.search(r'病毒抗[原体]|糖类抗原|自身抗体|组合|多种', name)):
                matches.append(previous)
        if len(matches) == 1 and record['group'] in CORE:
            record['prior'] = {**matches[0], 'comparison': '官方映射内同名单一指标；旧价不含另计条件。'}
        result.append(record)
    return result


def read_pdf(evidence, info, codes):
    import fitz

    records = []
    ln = info['province'] == '辽宁'
    with fitz.open(evidence / info['files'][0][0]) as document:
        for number, page in enumerate(document, 1):
            for t in page.find_tables().tables:
                if t.col_count != (9 if ln else 7):
                    continue
                for row in t.extract():
                    if not str(row[0]).strip().isdigit() or not row[1]:
                        continue
                    name = re.sub(r'\s+', '', row[1])
                    unit, amount, terms = (row[6], row[8], row[7]) if ln else (row[4], row[5], row[6])
                    if not unit or price(amount) is None:
                        continue
                    records.append(row_data(int(row[0]), name, unit, (amount, None, None), codes,
                                            info['id'], number, page=number, terms=clean(terms),
                                            surcharge=clean(row[4]) if ln else '', extension=clean(row[5]) if ln else ''))
    return records


def word_rows(path):
    from zipfile import ZipFile
    from xml.etree import ElementTree as ET

    ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
    with ZipFile(path.with_suffix('.docx')) as archive:
        root = ET.fromstring(archive.read('word/document.xml'))
    for n, tr in enumerate(root.findall('.//w:tr', ns), 1):
        cells = [''.join(t.text or '' for t in tc.findall('.//w:t', ns)) for tc in tr.findall('w:tc', ns)]
        yield n, cells


def read_word(evidence, info, codes):
    new, mapping, old = [evidence / file[0] for file in info['files']]
    prior = defaultdict(list)
    for line,cells in word_rows(old):
        if len(cells) == 9 and cells[0].isdigit() and cells[2] and not cells[4] and not cells[7] and price(cells[6]) is not None:
            prior[key(cells[2])].append({'code':cells[1],'item':cells[2],'unit':cells[5],
                                       'prices':[price(cells[6]),None,None],'row':line,'payment':cells[8]})
    links = {key(cells[1]):key(cells[2]) for _,cells in word_rows(mapping)
             if len(cells) == 4 and cells[0].isdigit() and cells[2] and not cells[3]}
    records = []
    for n,cells in word_rows(new):
        if len(cells) != 10 or not cells[0].isdigit() or not cells[1] or not cells[6] or price(cells[7]) is None:
            continue
        row = row_data(cells[0], cells[1], cells[6], (cells[7], None, None), codes, info['id'], n,
                       terms=cells[8], surcharge=cells[4], extension=cells[5], payment=cells[9])
        entries = prior[links.get(key(cells[1]))]
        if len(entries) == 1 and row['group'] in CORE:
            old = entries[0]
            if analyte(old['item']) == analyte(row['item']) and {old['unit'],row['unit']} <= {'次','项'}:
                row['prior'] = {**old,'comparison':'官方明确同新项目收费的旧项目，仅比同名单一指标。'}
        records.append(row)
    return records


CORE = {'甲状腺功能','性激素','肿瘤标志物','心肌标志物','炎症指标','糖代谢','传染病'}


def finite_in(row):
    return any(a is not None for a in row['prices'])


def build(evidence, baseline, output):
    data = json.loads(baseline.read_text())
    # Replaying November must not discard approved December schedules and annex pointers.
    newer = [r for r in data['regions'] if r['id'] in ('xj-202612','js-202612','hn-202612','sx-202612')]
    verified = data.get('baseline_date')
    data['regions'] = [r for r in data['regions'] if r['id'] in ('qh-202611', 'xj-202611')]
    manifest = json.loads((ROOT / 'config/ivd_price_history.json').read_text())
    codes = {key(r['item']): r['code'] for r in data['regions'][0]['records']}
    for region in data['regions']:
        region.update(manifest['existing'][region['province']])
    for info in manifest['schedules']:
        rows = {'xlsx': read_xlsx, 'pdf': read_pdf, 'doc': read_word}[info['format']](evidence, info, codes)
        counts = Counter(r['code'] for r in rows)
        if len(rows) < info['minimum'] or any(n > 1 for n in counts.values()):
            raise ValueError(f"{info['province']}: {len(rows)} records, duplicate keys {dict((k,n) for k,n in counts.items() if n>1)}")
        region = {k: v for k, v in info.items() if k not in ('minimum', 'files', 'format')}
        region.update(original(info, info['files'][0], evidence), effective=None, status='征求意见稿', records=rows,
                      retired=original(info, info['files'][2], evidence) if len(info['files']) > 2 else None,
                      mapping=original(info, info['files'][1], evidence) if len(info['files']) > 1 else None)
        for r in rows:
            if not finite_in(r):
                raise ValueError(r['item'])
        data['regions'].append(region)
    data['regions'][1:1] = newer
    data['coverage'] = []
    for province, portal in json.loads((ROOT / 'config/ivd_provinces.json').read_text()).items():
        region = next((r for r in data['regions'] if r['province'] == province), None)
        status = dict(province=province, portal=portal[0])
        if region:
            if region in newer:
                status['id'] = region['id']
            status.update({k: region[k] for k in ('source','published','effective','status','tier','file')},
                          prices=len(region['records']), old=bool(region['retired']),
                          mapping=bool(region.get('mapping') or any('prior' in r for r in region['records'])),
                          pairs=sum('prior' in r for r in region['records']),
                          core_pairs=sum('prior' in r and r['group'] in CORE for r in region['records']),
                          basket_rules=bool(region.get('multiplex')))
        else:
            status.update(manifest['leads'].get(province, {'status':'本轮尚未发现可核实文件'}))
        data['coverage'].append(status)
    data['baskets'] = manifest['baskets']
    data['baseline_date'] = verified if newer else manifest['verified']
    output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)+'\n')
    for r in data['coverage']:
        if r.get('prices'): print(r['province'], r['prices'], r['pairs'], r['core_pairs'])


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('evidence', type=Path)
    parser.add_argument('--baseline', type=Path, default=TARGET)
    parser.add_argument('--output', type=Path, default=TARGET)
    options = parser.parse_args()
    build(options.evidence, options.baseline, options.output)
