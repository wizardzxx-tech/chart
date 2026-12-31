import {readJSON} from './workspace.js';
const base = new URL('../', import.meta.url);
const pending = new Map();
export function jsonResource(path) {
  path=new URL(path,base).href;
  if (!pending.has(path)) {
    pending.set(path, readJSON(path).catch((error) => {pending.delete(path); throw error;}));
  }
  return pending.get(path);
}

export async function loadSeries(entry) {
  const file = await jsonResource(`catalog/series/${entry.topic}.json`);
  if (!file.series[entry.id]) throw new Error('序列暂不可读');
  return file.series[entry.id].map(([p,v,change,source,tier,updated,qualifier,quality,revision,change_state,change_basis,evidence]) =>
    ({p,v,change,source:file.sources[source],tier,updated,qualifier,quality,revision,change_state,change_basis,evidence}));
}

export function evidenceFields(p){
  const e=p?.evidence;
  return e?{...e,input_ids:e.input_ids?.join('|')}:{};
}

export function exportRows(entry, points, display = '完整历史') {
  return points.map((p) => ({
    metric:entry.title, company:entry.company, ticker:entry.ticker, period:p.p, frequency:entry.frequency,
    value:p.v, unit:entry.unit, currency:entry.currency, change:p.change, change_unit:entry.change_unit,
    displayed_as:display, qualifier:p.qualifier, scope:entry.scope, source:p.source, source_tier:p.tier,
    ...evidenceFields(p),source_date:p.updated, quality:p.quality, revision:p.revision??p.evidence?.revision, change_status:p.change_state, change_basis:p.change_basis,
  }));
}

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function sourceLink(url, text) {
  const a = element('a',text);
  const target = new URL(url,location.href);
  a.href = target.href;
  if (target.origin !== location.origin && /^https?:$/.test(target.protocol)) {a.target = '_blank'; a.rel = 'noopener';}
  return a;
}

export function periodKey(period) {
  if (/^\d{4}$/.test(period) || period.endsWith('FY')) return period.slice(0,4)+'-12-31';
  const match = period.match(/^(\d{4})(?:-?Q([1-4])|H([12]))$/);
  if (match) return `${match[1]}-${({1:'03-31',2:'06-30',3:'09-30',4:'12-31'})[match[2] ?? Number(match[3])*2]}`;
  return period.length === 7 ? period+'-01' : period;
}

export function format(value, unit, signed = false) {
  if (!Number.isFinite(value)) return '—';
  const number = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(value);
  return `${signed && value > 0 ? '+' : ''}${number}${unit === '%' ? '%' : ` ${unit}`}`;
}
