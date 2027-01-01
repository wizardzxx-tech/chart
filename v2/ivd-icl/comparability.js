const plain = (value = '') => String(value).normalize('NFKC').replace(/[\s。．，、；]+/g, '');
const scopeEquivalents = new Map([
  ['新产业主营业务地域分类公开金额。', '按新产业主营业务地区分类，不含其他业务'],
  ['财报分产品诊断服务收入，报告原始口径，历史可含新冠', '财报诊断服务毛利率，报告原始口径，历史可含新冠'],
  ['公司原文标准化／连锁实验室数量，合作共建另计。', '自有或标准化连锁医学实验室，合作共建另计'],
  ['公司实验室流水线当期新增。', '公司披露的实验室流水线当期新增'],
  ['公司实验室流水线期末累计。', '公司披露的实验室流水线期末累计装机'],
].map(([alias, scope]) => [plain(alias), plain(scope)]));

export function scopeKey(row) {
  const scope = plain(row.scope);
  const equivalent = row.metric === 'icl_services_revenue' ? scope : scopeEquivalents.get(scope) ?? scope;
  return [plain(row.unit), equivalent, row.geography ?? '',
    row.platform ?? '', row.comparison_basis ?? '', row.kind ?? ''].join('/');
}

export function operatingChange(current, prior, reported = false) {
  if ([current,prior].some(r=>r?.qualifier==='原报，待核重列'||r?.comparison==='比较基准待核'))return {value:null,reason:'重列或比较基准待核'};
  if (!Number.isFinite(current.value)) return {value: null, reason: '缺少披露值'};
  if (reported) return {value: current.value, reason: '公司披露同比'};
  if (!prior || !Number.isFinite(prior.value)) return {value: null, reason: '无上年同期'};
  if (current.qualifier || prior.qualifier) return {value: null, reason: '披露为范围或下限'};
  if (!current.scope || scopeKey(current) !== scopeKey(prior) || current.period_kind !== prior.period_kind) {
    return {value: null, reason: '业务范围或口径不同'};
  }
  if (current.unit === '%' || current.unit === '天') return {value: current.value - prior.value, reason: ''};
  if (prior.value <= 0) return {value: null, reason: '上年基期非正'};
  return {value: (current.value / prior.value - 1) * 100, reason: ''};
}

export function policyStatus(row, today) {
  if (row.status === '公示稿') return ['draft', '公示稿'];
  if (row.status?.includes('征求')) return ['draft', '征求意见稿'];
  if (row.effective && row.effective <= today) return ['active', '正式执行'];
  if (row.effective || row.status?.includes('正式')) return ['announced', '已发布、未生效'];
  return ['unknown', row.status || '尚未发现'];
}

export function tariffKey(row) {
  // The national code identifies the service. Restrictive assay wording adds
  // a method constraint so a method-specific charge cannot enter a broad basket.
  const methods = /化学发光|免疫比浊|液相色谱|质谱|免疫荧光|时间分辨|放射免疫|酶联免疫|核酸扩增|PCR/gi;
  const method = row.method || [row.item, row.terms, row.extension, row.surcharge]
    .flatMap((txt) => [...(txt || '').matchAll(methods)].map((m) => plain(m[0]).toUpperCase()));
  return `${row.code}/${plain(row.item)}/${row.unit}/${[...new Set([method].flat())].sort().join(',')}`;
}

export function fixedCommon(list) {
  if (list.length < 2) return [];
  return [...list[0].keys()].filter((key) => list.every((rows) => rows.has(key)));
}

export function basketPrice(lines, byCode, grade) {
  const rows = lines.map(([code, n]) => [byCode.get(code), n]);
  return rows.every(([r, n]) => Number.isFinite(r?.prices?.[grade]) && ['项','次'].includes(r.unit) && (n === 1 || r.unit === '项'))
    ? rows.reduce((sum, [r, n]) => sum + n * r.prices[grade], 0) : null;
}

export function combinationPrice(sum, count, rules) {
  const factor = rules?.find(([limit]) => limit === null || count <= limit)?.[1];
  return Number.isFinite(sum) && Number.isFinite(factor) ? sum * factor : null;
}
