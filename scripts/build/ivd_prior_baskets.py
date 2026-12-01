"""Replay the verified Qinghai pre-reform thyroid and sex hormone tariffs."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path

from openpyxl import load_workbook

SOURCE = 'https://ybj.qinghai.gov.cn/20250825/8de91660a745425ab2ef5b05ecd3efe4/c.html'
FILE = SOURCE.replace('c.html', '9505a21aff8c4e8dacc0e97411ab0187.xlsx')
MAPPING = {'CEQD1000':'012205001740000', 'CEQJ1000':'012205001940000', 'CEQH1000':'012205001930000',
           'CEQM1000':'012205001960000', 'CEQL1000':'012205001950000', 'CEQE8000':'012205001730000',
           'CEQF8000':'012205001720000', 'CEQB8000':'012205001680000', 'CERH1000':'012205002090000',
           'CERL1000':'012205002120000', 'CERM1000':'012205002140000'}


def build(original):
    workbook = load_workbook(original, read_only=True, data_only=True)
    sheet = workbook.worksheets[0]
    lines = []
    chapter = None
    for number, row in enumerate(sheet.iter_rows(max_col=10, values_only=True), 1):
        if row[1] and '固定组合单次检出' in row[1]:
            chapter = number
        if row[0] in MAPPING:
            if row[5] != '项' or row[6] or any(not isinstance(x, (float, int)) for x in row[7:10]):
                raise ValueError(f'Unexpected old charging terms at row {number}')
            lines.append(dict(code=MAPPING[row[0]], old_code=row[0], item=row[1], unit=row[5], row=number, prices=row[7:10]))
    title = sheet.title
    workbook.close()
    if len(lines) != len(MAPPING) or chapter is None:
        raise ValueError('Incomplete old tariff evidence')
    return {'qh-202611': dict(source=SOURCE, file=FILE, sha256=sha256(original.read_bytes()).hexdigest(),
                              sheet=title, published='2025-08-25', rule_row=chapter, records=lines,
                              rule='旧目录逐项计费。固定组合单次检出不得拆分或叠加收费；未核实该组合旧套价。')}


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('original', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(build(args.original), ensure_ascii=False, indent=2) + '\n')
