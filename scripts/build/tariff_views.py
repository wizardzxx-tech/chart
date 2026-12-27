"""Versioned tariff details; cross-province index contains only comparison rows."""
import json
import hashlib

GROUPS = {'甲状腺功能','性激素','传染病','肿瘤标志物','心肌标志物','炎症指标','糖代谢'}
EXAMPLES = [
    ('心肌损伤三项','肌钙蛋白、肌红蛋白、CK-MB质量',5,[94,95,142]),
    ('肝功能四项','ALT、AST、总胆红素、直接胆红素',5,[136,137,52,53]),
    ('肾功能三项','肌酐、尿酸、尿素',5,[56,57,58]),
    ('血脂四项','总胆固醇、HDL-C、LDL-C、甘油三酯',5,[61,62,63,65]),
    ('血常规','全血细胞计数和五分类（按一个项目）',1,[1]),
    ('凝血四项','PT、APTT、TT、纤维蛋白原',1,[50,56,59,60]),
    ('糖代谢两项','葡萄糖、糖化血红蛋白',5,[15,113]),
]
THYROID = ['250310001-2','250310011-1','250310010-1','250310014-1','250310013-1']


def reason(code):
    if code == '250310015-2':
        return '原表名称与方法冲突，T3摄取与FT4分析物不同，排除比较'
    if code == '250310015-1':
        return '合并立项，T3摄取与FT4分析物不同，排除比较'
    if code in THYROID:
        return '化学发光法历史参考，末次执行依据待核'
    return '历史参考，未确认严格可比'


def build(target):
    def encode(x):
        return json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n'
    def read(name):
        return json.loads((target/name).read_bytes())
    data=read('service-prices.json')
    for label,desc,group,nums in EXAMPLES:
        data['baskets'].append(dict(label=label,definition=desc+'，各计一次，研究选项',lines=[
            [f'01220{group}{n:05d}0000',1] for n in nums]))
    wanted={c for b in data['baskets']for c,_ in b['lines']}
    for r in data['regions']+data.get('history',[]):
        if r['id']=='jx-202612':
            legacy={}
            for row in r['records']:
                for x in row.get('legacy',[]):
                    x['review']=reason(x['code'])
                    x['comparable']=False
                    if x['code'] in THYROID:
                        if x['code'] in legacy or '化学发光法' not in x['item'] or x['terms']!='化学发光法':
                            raise ValueError('江西旧方法版本需复核')
                        legacy[x['code']]=(row['code'],x['price'])
            if [legacy[c] for c in THYROID] != [(code,p) for (code,n),p in zip(data['baskets'][0]['lines'],[50,40,40,50,50],strict=True)]:
                raise ValueError('江西甲功配对已变')
            r['thyroid_reference']={'codes':THYROID,'sum':sum(legacy[c][1] for c in THYROID)}
            for key in ('mapping','retired'):
                f=r[key]['asset']
                rows=read(f)
                for x in rows:
                    code=x.get('old_code') if key=='mapping' else x['code']
                    x.update(review=reason(code),comparable=False)
                (target/f).write_text(encode(rows))
        detail=encode(r['records'])
        r['asset']='tariff-'+r['id']+'-'+hashlib.sha256(detail.encode()).hexdigest()[:12]+'.json'
        (target/r['asset']).write_text(detail)
        r['records']=[x for x in r['records'] if x['group'] in GROUPS or x['code'] in wanted]
    (target/'tariff-index.json').write_text(encode(data))
