import {palette as colors, plotFont, dateAxis, valueAxis, stroke, endpoint, endMargin} from '../assets/chart-reading.js';
const $ = (selector) => document.querySelector(selector);
const nf = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const directions = {up: '#117457', down: '#a33f42', flat: '#526a73'};
const valid = Number.isFinite;
const print = (value) => valid(value) ? nf.format(value) : '—';
const signed = (value, unit = '%') => valid(value) ? `${value > 0 ? '+' : ''}${print(value)}${unit === '%' ? '%' : ' ' + unit}` : '—';
const absolute = (value, unit) => valid(value) ? print(value) + (unit === '%' ? '%' : ' ' + unit) : 'N/A';
const yearBefore = (p) => String(Number(p.slice(0, 4)) - 1) + p.slice(4);
const relative = (value, base) => valid(value) && valid(base) && base > 0 && value >= 0 ? (value / base - 1) * 100 : null;
const changeUnit = (type, unit) => ({points: '百分点', days: '天', amount: unit}[type] || '%');
const changeLabel = (type) => ({points: '同比变动', days: '同比变动', amount: '同比差额', published: '官方公布同比'}[type] || '同比');
const colorDirection = (value) => value > 0 ? 'up' : value < 0 ? 'down' : 'flat';
const flowStates = new Set(['转盈', '转亏', '转正', '转负', '基期非正']);
const comparison = (value, unit, state) => valid(value) ? signed(value, unit) :
  flowStates.has(state) ? state : state ? `N/A · ${state}` : 'N/A';
const tag = (name, value, cls) => {
  const el = document.createElement(name);
  if (value !== undefined && value !== null) el.textContent = value;
  if (cls) el.className = cls;
  return el;
};
function link(url, label = '原始来源') {
  if (!url || !/^(https?:|\.\.\/)/.test(url)) return tag('span', '—');
  const a = tag('a', label, 'data-link');
  a.href = url;
  return a;
}
const latest = (items) => items.at(-1);
const displayPeriod = (p) => p?.includes('Q') ? p : p?.slice(0, 10) || '—';
const sections = {
  pharmacy: '零售药房', 'blood-products': '血制品', vaccines: '疫苗', ophthalmology: '眼科医院',
  api: '原料药', 'medical-devices': '医疗器械', ivd: 'IVD · 体外诊断', icl: 'ICL · 第三方医学检验', biosimilars: '生物类似药', insulin: '胰岛素',
};
const renderers = [];
const modeSelectors = new Map();
const preferencesKey = 'china-healthcare-dashboard-display';
const savedMode = (value) => ['growth', 'absolute'].includes(value) ? value : null;
const defaults = () => ({mode: 'growth', overrides: {}, range: '3', rangeBasis: 'series'});
let preferences = defaults();
let data;
let reports;
let financialProof;

function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(preferencesKey));
    if (!saved) return;
    preferences = {mode: savedMode(saved.mode) || 'growth', overrides: saved.overrides || {},
      range: ['0', '1', '3', '5'].includes(saved.range) ? saved.range : '3',
      rangeBasis: saved.rangeBasis === 'calendar' ? 'calendar' : 'series'};
  } catch { preferences = defaults(); }
}

function savePreferences() {
  try { localStorage.setItem(preferencesKey, JSON.stringify(preferences)); } catch { /* View remains usable without storage. */ }
}

function localMode(place, key, label, render) {
  const input = selector(place, label, [['inherit', '跟随全局'], ['growth', '同比变化'], ['absolute', '绝对值']],
    savedMode(preferences.overrides[key]) || 'inherit', () => {
      if (input.value === 'inherit') delete preferences.overrides[key];
      else preferences.overrides[key] = input.value;
      savePreferences();
      render();
    });
  modeSelectors.set(key, input);
  return () => input.value === 'inherit' ? preferences.mode : input.value;
}

function preferenceControls() {
  const display = $('#display-mode');
  const history = $('#history-range');
  const basis = $('#range-basis');
  basis.value = preferences.rangeBasis;
  display.value = preferences.mode;
  history.value = preferences.range;
  const refresh = () => renderers.forEach((render) => render());
  display.addEventListener('change', () => {
    preferences.mode = display.value;
    preferences.overrides = {};
    for (const input of modeSelectors.values()) input.value = 'inherit';
    savePreferences();
    refresh();
  });
  history.addEventListener('change', () => {
    preferences.range = history.value;
    savePreferences();
    refresh();
  });
  basis.addEventListener('change', () => {
    preferences.rangeBasis = basis.value;
    savePreferences();
    refresh();
  });
  $('#reset-dashboard').addEventListener('click', () => {
    preferences = defaults();
    savePreferences();
    window.location.reload();
  });
}

function selector(place, label, choices, preferred, onChange) {
  const field = tag('label', null, 'field');
  field.append(tag('span', label));
  const input = tag('select');
  input.setAttribute('aria-label', label);
  fill(input, choices, preferred);
  input.addEventListener('change', onChange);
  field.append(input);
  place.append(field);
  return input;
}

function fill(input, choices, selected = input.value) {
  input.replaceChildren(...choices.map(([key, label]) => new Option(label, key)));
  if (choices.some(([key]) => key === selected)) input.value = selected;
}

function grid(parent, headings, rows, cls) {
  const table = tag('table', null, cls);
  const header = table.createTHead().insertRow();
  const body = table.createTBody();
  for (const h of headings) {
    const th = tag('th', h);
    th.scope = 'col';
    header.append(th);
  }
  for (const list of rows) {
    const row = body.insertRow();
    for (const [i, value] of list.entries()) {
      const cell = i === 0 && cls === 'matrix' ? tag('th') : tag('td');
      if (cell.tagName === 'TH') cell.scope = 'row';
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
      row.append(cell);
    }
  }
  parent.replaceChildren(table);
  if (cls==='matrix') {
    parent.scrollLeft=parent.scrollWidth;
    const key=parent.id+'-key';
    const guide=document.getElementById(key)||tag('div',null,'matrix-key');
    guide.id=key;
    const ccc=parent.id==='momentum-matrix' && $('#momentum-controls select').value==='ccc';
    const terms=ccc ? ['缩短','延长'] : ['上升','下降'];
    guide.replaceChildren(...[...terms,'无可比值'].map(t=>tag('span',t)),
      tag('small','颜色越深，变化越大'+(parent.id==='momentum-matrix'?' · 分数为可比公司数 / 样本数':'')));
    parent.before(guide);
  }
}

const [calendarYear, calendarMonth] = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit'})
  .format(new Date()).split('-').map(Number);
const calendarEnd = calendarYear * 12 + calendarMonth;
const topicLink = (topic) => ['ivd', 'icl'].includes(topic) ? `../ivd-icl/#${topic}` : `../${topic}/`;

function range(items, get = (x) => x.p) {
  const years = Number($('#history-range').value);
  if (!years || !items.length) return items;
  const end = preferences.rangeBasis === 'calendar' ? calendarEnd : Math.max(...items.map((p) => periodIndex(get(p))));
  return items.filter((p) => {
    const stamp = periodIndex(get(p));
    return stamp > end - years * 12 && stamp <= end;
  });
}

function commonCalendarWindow() {
  const years = Number($('#history-range').value);
  if (!years || preferences.rangeBasis !== 'calendar') return null;
  const edge = (year, month, day) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  return [edge(calendarYear - years, calendarMonth, 1), edge(calendarYear, calendarMonth, 0)];
}

function freshness(period, threshold = 12) {
  return period && calendarEnd - periodIndex(period) > threshold ? ' · 较久未更新' : '';
}

function axisPeriod(p) {
  const q = /^(\d{4})Q(\d)$/.exec(p);
  const h = /^(\d{4})H([12])$/.exec(p);
  if (h) return h[1] + (h[2] === '1' ? '-06-30' : '-12-31');
  if (q) return q[1] + '-' + ['03-31', '06-30', '09-30', '12-31'][Number(q[2]) - 1];
  return /^(\d{4})(FY)?$/.test(p) ? p.slice(0, 4) + '-12-31' : p;
}

function line(node, traces, unit, label, empty = 'N/A · 该口径暂无可比数据。', {growth = false, secondUnit = null} = {}) {
  const plotting = globalThis.Plotly || globalThis.exports?.Plotly;
  node.classList.toggle('is-empty', !traces.some((t) => t.y.some(valid)));
  node.setAttribute('aria-label', `${label}（${unit}${secondUnit ? '／' + secondUnit : ''}）`);
  node.dataset.display = growth ? 'growth' : 'absolute';
  if (node.classList.contains('is-empty')) {
    if (plotting) plotting.purge(node);
    node.textContent = empty;
    return;
  }
  if (!plotting) {
    node.textContent = '交互图层加载失败。可查看下方来源或明细表。';
    node.classList.add('is-empty');
    return;
  }
  if (!node.data) node.replaceChildren();
  node.classList.toggle('split-plot',Boolean(secondUnit));
  const calendarWindow = commonCalendarWindow();
  const width = node.clientWidth;
  const dates = traces.flatMap(t => t.x.filter((p,i) => valid(t.y[i])).map(axisPeriod));
  const only = traces.length === 1 ? traces[0] : null;
  const last = only && latest(only.y);
  const text = valid(last) ? (growth && last>0 ? '+' : '') + print(last) + (unit==='%'?'%':'') : '';
  const labelEnd = text && text.length<=12 && !calendarWindow;
  const ends=traces.map(t=>latest(t.y));
  const values=traces.flatMap(t=>t.y).filter(valid);
  const spread=Math.max(...values,growth?0:-Infinity)-Math.min(...values,growth?0:Infinity);
  const pair=traces.length===2 && !calendarWindow && !secondUnit && ends.every(valid)
    && latest(traces[0].x)===latest(traces[1].x) && Math.abs(ends[0]-ends[1])>spread*.20;
  const dual=pair ? ends.map((v,i)=>{
    const name=traces[i].name;
    const prefix=width>=470 && /^统筹基金(收入|支出)$/.test(name) ? name.slice(-2)+' ' : '';
    return prefix+(growth && v>0?'+':'')+print(v)+(unit==='%'?'%':'');
  }) : [];
  if (dual.some(t=>t.length>12)) dual.length=0;
  const axis = (u) => ({...valueAxis(u,growth),
    ...(u==='%' ? {} : {title:{text:u,standoff:5,font:{size:12}}})});
  // Two panels share the same dates. Amounts and rates have independent scales.
  const panels = secondUnit ? {
    yaxis:{...axis(unit),domain:[.56,1]},
    yaxis2:{...axis(secondUnit),domain:[0,.36],anchor:'x',nticks:3},
    annotations:[{xref:'paper',yref:'paper',x:0,y:.45,xanchor:'left',showarrow:false,
      text:'收支差额同比变动（'+secondUnit+'）',font:{size:12,color:colors[2]}}],
  } : {yaxis:axis(unit),annotations:labelEnd?[endpoint(axisPeriod(latest(only.x)),last,text)]:
      dual.map((v,i)=>endpoint(axisPeriod(latest(traces[i].x)),ends[i],v,colors[i]))};
  plotting.react(node, traces.map(({unit: ownUnit, ...t}, i) => ({
    ...t, x: t.x.map(axisPeriod), type:'scatter',visible:true,
    ...stroke(t.y,colors[i%colors.length],width,i>=colors.length?'dash':'solid'),
    hovertemplate:'%{customdata}<br>%{y:,.2f} '+(ownUnit||unit)+'<extra>%{fullData.name}</extra>',
  })), {
    margin:{l:unit==='%'?43:54,r:labelEnd?endMargin(text):Math.max(19,...dual.map(endMargin)),t:12,b:38},
    paper_bgcolor:'#fff',plot_bgcolor:'#fff',height:node.clientHeight,font:plotFont,
    xaxis:{...dateAxis(node,calendarWindow?[]:dates),...(calendarWindow?{range:calendarWindow}:{}),anchor:secondUnit?'y2':'y'},
    ...panels, hovermode:'x',showlegend:false,
  }, {responsive:true,displayModeBar:false,scrollZoom:false});
}

function legend(host, plot, items) {
  host.replaceChildren(...items);
  if (items.length<2 || plot.classList.contains('is-empty')) return;
  items.forEach((item,i) => {
    const name=item.querySelector('.series-name');
    const button=tag('button',name.textContent,'series-toggle');
    button.type='button';
    button.setAttribute('aria-pressed','true');
    button.title='点击隐藏或显示这条线';
    button.style.setProperty('--series-color',colors[i%colors.length]);
    if (i>=colors.length) button.classList.add('dashed');
    button.onclick=() => {
      const on=button.getAttribute('aria-pressed')==='true';
      button.setAttribute('aria-pressed',String(!on));
      const update=plot.layout.annotations?.length===2 ? {['annotations['+i+'].visible']:!on} : {};
      (globalThis.Plotly || globalThis.exports.Plotly).update(plot,{visible:on?'legendonly':true},update,[i]);
    };
    name.replaceChildren(button);
  });
}

function trace(points, field, name) {
  return {name, x: points.map((p) => p.p), y: points.map((p) => p[field]), customdata: points.map((p) => p.p)};
}

function summaryValue(title, value, secondary, period, direction) {
  const item = tag('div', null, 'series-value');
  const primary = tag('strong', value, 'series-primary');
  if (String(value).startsWith('N/A')) primary.classList.add('unavailable');
  const note=tag('small',period);
  if (secondary) note.append(tag('span',secondary));
  if (valid(direction)) primary.dataset.direction = colorDirection(direction);
  item.append(tag('span', title, 'series-name'), primary, note);
  return item;
}

function details(parent, rows, title = '数据口径与原始来源') {
  const item = tag('details', null, 'data-caption');
  item.append(tag('summary', title));
  for (const row of rows) {
    const p = tag('p', row.text);
    if (row.url) p.append(' ', link(row.url));
    item.append(p);
  }
  parent.replaceChildren(item);
}

function macroCard(title, list, defaultMode, notice) {
  const section = tag('article', null, 'chart-card');
  const top = tag('header', null, 'chart-card-head');
  top.append(tag('h3', title));
  const plot = tag('div', null, 'plot');
  const stat = tag('div', null, 'series-legend');
  const rule = tag('p', notice, 'chart-notice');
  const axis = tag('p', null, 'chart-note chart-axis');
  const caption = tag('div');
  section.append(top, stat);
  section.append(axis, plot);
  if (notice) section.append(rule);
  section.append(caption);
  $('#macro-grid').append(section);
  const modes = [...new Set(list.map((r) => r.period_type))];
  const choices = list.map((r) => [r.id, r.title + ' · ' + r.period_type + (r.id.startsWith('retail/') ? ' · ' + r.scope.split(' · ')[0] : '')]);
  const controlled = !['医保统筹基金'].includes(title);
  const requested = new URLSearchParams(location.search).get('macro');
  const match = controlled && choices.find(([id]) => id === requested);
  const select = selector(top, title + '口径', controlled ? choices : modes.map((m) => [m, m]), match ? match[0] : defaultMode, render);
  if (match) {
    section.id = 'macro-selection';
    requestAnimationFrame(() => section.scrollIntoView({block:'start'}));
  }
  const published = list.every((s) => s.change_type === 'published');
  const display = published ? () => 'growth' : localMode(top, defaultMode, title + '显示', render);
  function render() {
    const chosen = controlled ? list.filter((r) => r.id === select.value) : list.filter((r) => r.period_type === select.value);
    const growing = display() === 'growth';
    const unitFor = (s) => growing ? changeUnit(s.change_type, s.unit) : s.unit;
    const [unit, secondUnit] = [...new Set(chosen.map(unitFor))];
    axis.textContent = published ? '官方公布同比（%）' : growing ?
      `${changeLabel(chosen[0].change_type)}（${unit}${secondUnit ? '，上图' : ''}）` : `绝对值（${unit}）`;
    line(plot, chosen.map((s) => {
      const col = growing && s.change_type !== 'published' ? 'yoy' : 'v';
      const seriesUnit = unitFor(s);
      const selected = range(s.points);
      const points = timeGaps(selected, s.period_type === '年度' ? 12 : 1);
      return {...trace(points, col, s.title),
        yaxis: seriesUnit === unit ? 'y' : 'y2', unit: seriesUnit};
    }), unit, axis.textContent, undefined, {growth: growing, secondUnit});
    legend(stat, plot, chosen.map((s) => {
      const p = latest(s.points);
      const change = published ? p?.v : p?.yoy;
      const secondary = !published && p ? (growing ? '当期 '+absolute(p.v,s.unit) :
        '同比 '+comparison(change,changeUnit(s.change_type,s.unit),p.yoy_status)) : null;
      return summaryValue(s.title + (growing && !published ? ' · 同比' : ''), growing ? comparison(change, unitFor(s), p?.yoy_status || s.latest_status) : absolute(p?.v, s.unit),
        secondary, p ? `${p.p}${freshness(p.p, s.period_type === '年度' ? 24 : 6)}` : '', growing ? change : null);
    }));
    details(caption, chosen.map((s) => {
      const p = latest(s.points);
      const update = (p?.updated || (s.id.startsWith('nbs/') ? data.nbs_updated : null))?.slice(0, 10);
      return {text: `${s.scope} ${p ? '统计期 ' + p.p + ' · Tier ' + p.tier : ' · 无可比值'}${update ? ' · 最近更新 ' + update : ' · 更新日未披露'}${p?.note ? ' · ' + p.note : ''}${p?.yoy_kind ? ' · ' + p.yoy_kind : ''}`, url: p?.source};
    }));
  }
  renderers.push(render);
  render();
}

function moneyPair(r, metric, period) {
  if (r == null) return '—';
  if (metric === 'gross_margin') return print(r) + ' %';
  return print(metric === 'ccc' ? r : r / 1e6) + (metric === 'ccc' ? ' 天' : ' 百万元');
}

function heat(value, reverse = false) {
  if (!valid(value)) return '#f2f5f5';
  if (value===0) return '#fff';
  const polarity = reverse ? -value : value;
  const scale = Math.min(1, Math.abs(value) / 24);
  return polarity >= 0 ? `rgba(31, 137, 106, ${.10 + scale * .35})` : `rgba(186, 95, 82, ${.10 + scale * .34})`;
}

function matrixButton(value, unit, coverage, state, handler, context, reverse) {
  const button = tag('button', valid(value) ? signed(value, unit) : state);
  button.type = 'button';
  button.setAttribute('aria-label', context);
  if (!valid(value)) button.classList.add('no-comparison');
  button.setAttribute('aria-description',button.textContent+(coverage?'，样本覆盖 '+coverage:''));
  button.title=context+' · '+button.textContent+(coverage?' · 样本覆盖 '+coverage:'');
  button.style.setProperty('--cell', heat(value, reverse));
  if (coverage) button.append(tag('small', coverage));
  button.addEventListener('click', handler);
  return button;
}

function filing(r) {
  const evidence = financialProof?.companies?.[r.ticker]?.records?.find((e) => e.period === r.period && e.source);
  return evidence?.source || r.filing?.document_url || r.source;
}

function drill(title, content, headings = [], rows = []) {
  const dialog = $('#evidence-dialog');
  $('#evidence-title').textContent = title;
  const body = $('#evidence-body');
  body.replaceChildren(...content.map((p) => tag('p', p)));
  if (headings.length) {
    const wrapper = tag('div', null, 'scroll-table');
    grid(wrapper, headings, rows);
    body.append(wrapper);
  }
  dialog.showModal();
}

function momentum() {
  const pick = selector($('#momentum-controls'), '景气指标', Object.entries(data.metrics).map(([k, v]) => [k, v[0]]), 'revenue', render);
  const records = new Map(data.momentum.map((r) => [r.sector + '/' + r.quarter, r]));
  function reveal(sector, row, metric) {
    const v = row.values[metric];
    const prev = yearBefore(row.period);
    const mode = metric === 'ccc' ? 'ttm' : 'quarter';
    const formula = {
      gross_margin: '以固定样本合计毛利除以合计收入，再减去上年同期毛利率。',
      ccc: '以收入加权 DSO、营业成本加权 DIO 和 DPO，按固定样本计算两期 TTM CCC 差。',
      gross_profit: '以固定样本营业收入减营业成本的合计与上年同期合计比较。',
    }[metric] || '以固定样本当期合计与上年同期合计比较。基期非正或符号改变时单列状态。';
    const inputRows = sector.cohort.map((code) => {
      const newer = reports.byKey.get(code + '/' + row.period);
      const older = reports.byKey.get(code + '/' + prev);
      const value = (r) => {
        const x = r?.[mode];
        if (metric === 'gross_profit') return valid(x?.revenue) && valid(x?.cost) ? (x.revenue - x.cost) / 1e6 : null;
        if (metric === 'gross_margin') return valid(x?.gross_margin) ? 100 * x.gross_margin : null;
        if (metric === 'ccc') return x?.ccc;
        return valid(x?.[metric]) ? x[metric] / 1e6 : null;
      };
      return [newer?.name || older?.name || code, code, print(value(newer)), print(value(older)),
        newer ? link(filing(newer), '当期财报') : '—', older ? link(filing(older), '上年同期财报') : '—'];
    });
    drill(`${sector.label} · ${row.quarter} · ${data.metrics[metric][0]}`, [
      `当期 ${row.period} · 同期 ${prev} · 口径 ${mode === 'ttm' ? 'TTM' : '单季'} · 单位 ${metric === 'gross_margin' ? '%' : metric === 'ccc' ? '天' : '人民币百万元'}`,
      `${formula} 固定样本覆盖 ${v.n}/${v.denominator}。这些数据反映上市集团整体财务。最近更新 ${data.finance_updated?.slice(0, 10) || '暂无'}。`,
      ...(!sector.cohort.length ? ['该专题暂缺可验证的固定可比财务样本。'] : []),
      `合计或加权值 ${moneyPair(v.current, metric)} ／ ${moneyPair(v.previous, metric)}`,
    ], ['公司', '代码', '当期', '同期', '当期来源', '同期来源'], inputRows);
  }
  function render() {
    const qs = range([...new Set(data.momentum.map((r) => r.quarter))].sort(), (q) => q);
    const metric = pick.value;
    const unit = data.metrics[metric][1];
    const recent=qs.at(-1);
    const counts={up:0,down:0,flat:0,missing:0};
    for (const sector of data.sectors) {
      const value=records.get(sector.id+'/'+recent)?.values[metric].value;
      counts[valid(value)?colorDirection(value):'missing']++;
    }
    const summary=document.getElementById('momentum-reading')||tag('p',null,'matrix-reading');
    summary.id='momentum-reading';
    summary.setAttribute('role','status');
    summary.replaceChildren(tag('strong',recent+' · '+data.metrics[metric][0]),
      tag('span',counts.up+' 个子行业'+(metric==='ccc'?'延长':'上升')),
      tag('span',counts.down+' 个'+(metric==='ccc'?'缩短':'下降')));
    if (counts.flat) summary.append(tag('span',counts.flat+' 个持平'));
    if (counts.missing) summary.append(tag('span',counts.missing+' 个无可比值'));
    $('#momentum').querySelector('header').after(summary);
    grid($('#momentum-matrix'), ['子行业', ...qs], data.sectors.map((sector) => [
      link('../' + sector.id + '/', sector.label),
      ...qs.map((q) => {
        const row = records.get(sector.id + '/' + q);
        const v = row.values[metric];
        return matrixButton(v.value, unit, v.denominator ? v.n + '/' + v.denominator : '', v.state,
                            () => reveal(sector, row, metric), sector.label + ' ' + q + ' ' + data.metrics[metric][0], metric === 'ccc');
      }),
    ]), 'matrix');
  }
  renderers.push(render);
  render();
}

function timing(series, point) {
  if (!point) return {kind: series.cadence || series.period_type, step: 0};
  if (point.p.endsWith('FY')) return {kind: '年度', step: 12};
  if (/H[12]$/.test(point.p)) return {kind: point.p.endsWith('1') ? '上半年' : '下半年', step: 12};
  const kind = series.cadence || ({'季度末': '季度', '单月': '月度', '公告周': '周度'}[series.period_type] || series.period_type);
  return {kind, step: {'年度': 12, '季度': 3, '半年度': 6, '月度': 1, '周度': 7}[kind] || 0};
}

function periodIndex(period, kind) {
  if (kind === '周度') return Date.parse(period) / 86400000;
  const axis = axisPeriod(period);
  return Number(axis.slice(0, 4)) * 12 + (Number(axis.slice(5, 7)) || 12);
}

function operatingSeries(series) {
  const ordered = [...series.points].sort((a, b) => periodIndex(a.p) - periodIndex(b.p));
  const point = latest(ordered);
  const {kind, step} = timing(series, point);
  const points = ordered.filter((p) => timing(series, p).kind === kind);
  const previous = points.find((p) => step && periodIndex(point.p, kind) - periodIndex(p.p, kind) === step);
  const unit = changeUnit(series.change_type, series.unit);
  const acceleration = unit === '%' && valid(point?.yoy) && valid(previous?.yoy) ? point.yoy - previous.yoy : null;
  return {...series, points, point, previous, kind, step, changeUnit: unit, acceleration};
}

function spark(series, growth) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const list = range(series.points).slice(-12);
  const values = list.map((p) => growth ? p.yoy : p.v).filter(valid);
  if (!values.length) return tag('span', 'N/A');
  const start = periodIndex(list[0].p, series.kind);
  const width = periodIndex(latest(list).p, series.kind) - start;
  const lo = Math.min(...values, ...(growth ? [0] : []));
  const hi = Math.max(...values, ...(growth ? [0] : []));
  const y = (value) => hi === lo ? 11 : 19 - 16 * (value - lo) / (hi - lo);
  const shape = (name, attrs) => {
    const item = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
    svg.append(item);
  };
  svg.setAttribute('viewBox', '0 0 90 22');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${series.title}${growth ? '同比趋势' : '绝对值趋势'}（${growth ? series.changeUnit : series.unit}）`);
  svg.classList.add('sparkline');
  if (growth) shape('line', {x1: 2, x2: 88, y1: y(0), y2: y(0), stroke: '#b1c3c2'});
  let prior = null;
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const value = growth ? row.yoy : row.v;
    if (!valid(value)) { prior = null; continue; }
    const index = periodIndex(row.p, series.kind);
    const x = width ? 2 + (index - start) * 86 / width : list.length === 1 ? 45 : 2 + i * 86 / (list.length - 1);
    const cy = y(value);
    if (prior && series.step && index - prior.index === series.step) {
      shape('line', {x1: prior.x, x2: x, y1: prior.cy, y2: cy, stroke: colors[0], 'stroke-width': 1.4, 'data-segment': ''});
    }
    shape('circle', {cx: x, cy, r: 1.6, fill: growth ? directions[colorDirection(value)] : colors[0]});
    prior = {x, cy, index};
  }
  return svg;
}

function changeCell(value, unit, state) {
  const cell = tag('span', comparison(value, unit, state), 'change-cell');
  if (valid(value)) cell.dataset.direction = colorDirection(value);
  else cell.title = state || '当前口径缺少可比数值';
  return cell;
}

function operating() {
  const rows = data.operating.map(operatingSeries);
  const root = $('#operating-controls');
  const topics = [...new Set(rows.map((r) => r.topic))];
  const kinds = [...new Set(rows.map((r) => r.kind))];
  const pick = selector(root, '经营指标专题', [['all', '全部专题'], ...topics.map((x) => [x, sections[x] || x])], 'all', render);
  const kind = selector(root, '经营指标统计周期', [['all', '全部周期'], ...kinds.map((x) => [x, x])], 'all', render);
  const direction = selector(root, '最新同比筛选', [['all', '全部变化'], ['up', '上升'], ['down', '下降'], ['flat', '持平'], ['na', '缺少可比同比']], 'all', render);
  const order = selector(root, '经营指标排序', [['original', '专题顺序'], ['growth', '最新同比 ↓'], ['growth-up', '最新同比 ↑'],
    ['acceleration', '增速变化 ↓'], ['acceleration-up', '增速变化 ↑']], 'original', render);
  const display = localMode(root, 'operating', '经营指标显示', render);
  const scope = (s) => {
    const box = tag('div', s.scope + (s.latest_status ? ' · ' + s.latest_status : ''));
    if (s.point) box.append(tag('br'), link(s.point.source, 'Tier ' + s.point.tier),
      tag('small', s.point.updated ? ' · 更新 ' + s.point.updated.slice(0, 10) : ' · 更新日未披露'));
    return box;
  };
  function render() {
    const growing = display() === 'growth';
    const selected = rows.filter((s) => (pick.value === 'all' || s.topic === pick.value) && (kind.value === 'all' || s.kind === kind.value) &&
      (direction.value === 'all' || direction.value === (valid(s.point?.yoy) ? colorDirection(s.point.yoy) : 'na')));
    if (order.value !== 'original') {
      const measure = (s) => order.value.startsWith('growth') ? s.point?.yoy : s.acceleration;
      const factor = order.value.endsWith('-up') ? 1 : -1;
      // Compare numerical changes within the same frequency and unit only.
      selected.sort((a, b) => a.kind.localeCompare(b.kind, 'zh-CN') || a.changeUnit.localeCompare(b.changeUnit, 'zh-CN') ||
        Number(valid(measure(b))) - Number(valid(measure(a))) || factor * (measure(a) - measure(b)));
    }
    const columns = ['最新同比或同比变化', '上一可比期同比', '增速变化', '同比趋势', '最新绝对值'];
    if (!growing) {
      columns.unshift(columns.pop());
      columns[4] = '绝对值趋势';
    }
    $('#operating-table').dataset.display = display();
    grid($('#operating-table'), ['子行业', '指标', ...columns, '统计期', '来源与覆盖范围', '对应专题'],
      selected.map((s) => {
        const {point: p, previous, changeUnit: unit} = s;
        const view = tag('button', s.title, 'control-button');
        const all = data.operating.find((row) => row.id === s.id).points;
        view.addEventListener('click', () => drill(s.title, [s.scope, s.latest_status, `来源更新时间 ${p?.updated?.slice(0, 10) || '原表未提供'}`].filter(Boolean),
          ['期间', '数值', '单位', '同比变化', '原文'], all.slice(-35).reverse().map((row) =>
            [row.p, (row.qualifier || '') + print(row.v), s.unit, changeCell(row.yoy, unit, row.yoy_status), link(row.source, 'Tier ' + row.tier)])));
        const raw = p ? (p.qualifier || '') + absolute(p.v, s.unit) : 'N/A';
        const stats = [changeCell(p?.yoy, unit, p?.yoy_status || s.latest_status || '缺少可比同比'),
          changeCell(previous?.yoy, unit, previous?.yoy_status || '缺少相邻可比期'),
          changeCell(s.acceleration, '百分点', '缺少相邻可比同比'), spark(s, growing)];
        return [sections[s.topic] || s.topic, view, ...(growing ? [...stats, raw] : [raw, ...stats]),
          p ? displayPeriod(p.p) + ' · ' + s.kind + freshness(p.p, s.kind === '年度' ? 24 : 12) : '无可比数据', scope(s), link(topicLink(s.topic), '查看专题')];
      }));
  }
  renderers.push(render);
  render();
}

function monthShift(period, shift) {
  const [y, m] = period.split('-').map(Number);
  const i = y * 12 + m - 1 + shift;
  return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
}

function exportValues(rows) {
  const map = new Map(rows.map((r) => [r.p, r]));
  const rolling = (p, count) => {
    const items = Array.from({length: count}, (_, i) => map.get(monthShift(p, -i))?.amount);
    return items.every(valid) ? items.reduce((a, b) => a + b, 0) : null;
  };
  const result = [];
  const periods = [...map.keys()].sort();
  for (let p = periods[0]; p && p <= periods.at(-1); p = monthShift(p, 1)) {
    const item = map.get(p);
    const prev = monthShift(p, -12);
    const previous = map.get(prev);
    const count = Number(p.slice(5));
    const r3 = rolling(p, 3);
    const ytd = rolling(p, count);
    result.push({...item, p, r3, ytd, amount_yoy: relative(item?.amount, previous?.amount),
      qty_yoy: relative(item?.qty, previous?.qty), asp_yoy: relative(item?.asp, previous?.asp),
      r3_yoy: relative(r3, rolling(prev, 3)), ytd_yoy: relative(ytd, rolling(prev, count))});
  }
  return result;
}

function exportsPanel() {
  const values = data.trade.map((g) => ({...g, points: exportValues(g.rows)}));
  const tools = $('#export-tools');
  const topics = [...new Set(values.map((s) => s.topic))];
  const group = selector(tools, '产品专题', topics.map((x) => [x, sections[x]]), 'medical-devices', changeTopic);
  const source = selector(tools, '出口数据来源', [], null, changeSource);
  const product = selector(tools, '出口商品', [], null, render);
  const heatSource = selector($('#export-heat-controls'), '出口热力图来源', [], null, renderHeat);
  const metrics = {amount: '月度金额', qty: '月度数量', asp: '单位出口金额', r3: '滚动三个月金额', ytd: '年内累计金额'};
  const measure = selector(tools, '出口指标', Object.entries(metrics), 'amount', render);
  const display = localMode(tools, 'exports', '出口图表显示', render);
  const snapshot = $('#export-snapshot');
  const snapshotHead = tag('header', null, 'snapshot-heading');
  snapshotHead.append(tag('h3', 'Latest Snapshot / 最新快照', 'minor-heading'));
  const snapshotPick = selector(snapshotHead, '最新快照商品', [], null, renderSnapshot);
  const snapshotSummary = tag('div', null, 'series-legend');
  const snapshotNote = tag('p', null, 'chart-note');
  snapshot.classList.add('chart-card');
  snapshot.append(snapshotHead, snapshotSummary, snapshotNote);
  const panel = tag('article', null, 'chart-card');
  const summary = tag('div', null, 'series-legend');
  const axis = tag('p', null, 'chart-note chart-axis');
  const plot = tag('div', null, 'plot tall');
  const note = tag('div');
  panel.append(summary, axis, plot, note);
  $('#export-content').append(panel);
  const productLabel = (g) => `${g.label} · HS${g.code.length} ${g.code}`;
  const recent = (g) => latest(g.points.filter((p) => valid(p.amount)));
  const basis = (g) => `Tier ${g.tier} · ${g.origin}`;
  const unavailable = '缺少同源同税号的可比上年同期';
  function changeTopic() {
    const candidates = values.filter((g) => g.topic === group.value);
    const options = [...new Set(candidates.map((g) => g.origin))];
    const comparable = [...new Set(candidates.filter((g) => g.points.some((r) => valid(r.amount_yoy))).map((g) => g.origin))];
    const preferred = comparable.includes('UN Comtrade 标准 HS6') ? 'UN Comtrade 标准 HS6' : comparable[0];
    fill(source, options.map((x) => [x, x]), preferred);
    fill(heatSource, [...new Set([...comparable, ...options])].map((x) => [x, x]), preferred);
    const snapshots = candidates.filter(recent).sort((a, b) => recent(b).p.localeCompare(recent(a).p));
    const ct = snapshots.find((g) => g.code === '90221200' && recent(g).p === recent(snapshots[0]).p);
    fill(snapshotPick, snapshots.map((g) => [g.id, `${productLabel(g)} · ${recent(g).p} · ${g.origin}`]), ct?.id || snapshots[0]?.id);
    renderSnapshot();
    changeSource();
  }
  function changeSource() {
    const candidates = values.filter((g) => g.topic === group.value && g.origin === source.value);
    const first = candidates.find((g) => ['902212', '90221200'].includes(g.code)) || candidates.find((g) => g.points.some((r) => valid(r.amount_yoy)));
    fill(product, candidates.map((g) => [g.id, `${productLabel(g)}${g.unit ? ' · ' + g.unit : ''}`]), first?.id || product.value);
    render();
  }
  function renderSnapshot() {
    const g = values.find((row) => row.id === snapshotPick.value);
    if (!g) return;
    const p = recent(g);
    snapshotSummary.replaceChildren(summaryValue('月度金额', absolute(p.amount, '美元'), `同比 ${comparison(p.amount_yoy, '%', unavailable)}`, p.p),
      summaryValue('月度数量', valid(p.qty) ? absolute(p.qty, g.unit) : 'N/A · 未披露可用数量'),
      summaryValue('单位出口金额', valid(p.asp) ? absolute(p.asp, '美元／' + g.unit) : 'N/A · 缺少同单位数量'));
    snapshotNote.replaceChildren(`${productLabel(g)} · ${basis(g)} · 最近更新 ${g.updated?.slice(0, 10) || '来源未提供'} · `, link(p.source));
  }
  function render() {
    const g = values.find((row) => row.id === product.value);
    if (!g) return;
    const m = measure.value;
    const growing = display() === 'growth';
    const field = growing ? m + '_yoy' : m;
    const rawUnit = m === 'qty' ? g.unit || '未确认' : m === 'asp' ? '美元／' + (g.unit || '未确认') : '美元';
    const unit = growing ? '%' : rawUnit;
    const selected = range(g.points);
    const p = recent(g);
    const newest = latest(selected.filter((x) => valid(x[field])));
    const label = metrics[m] + (growing ? '同比' : '');
    const reason = growing ? unavailable + '或完整计算窗口' : '数据未披露或计算窗口未覆盖';
    const primary = growing ? comparison(newest?.[field], unit, reason) : valid(newest?.[field]) ? absolute(newest[field], unit) : `N/A · ${reason}`;
    summary.replaceChildren(summaryValue(`${g.label} · ${label}`, primary, growing && newest ? '当期值 ' + absolute(newest[m], rawUnit) : null,
      `${newest?.p || p.p} · ${basis(g)}${freshness(newest?.p || p.p, 6)}`, growing ? newest?.[field] : null));
    axis.textContent = `${label}（${unit}）${growing && newest && newest.p !== p.p ? ` · ${p.p} 缺少可比值` : ''}`;
    line(plot, [trace(selected, field, g.label)], unit, label, `N/A · ${reason}。`, {growth: growing});
    details(note, [{text: `${basis(g)} · ${productLabel(g)} · 全国出口 · 最新绝对统计期 ${p.p} · 最近更新 ${g.updated?.slice(0, 10) || '来源未提供'} · ${g.status || '按可用统计期'}`, url: (newest || p).source},
      {text: `滚动额及累计额要求完整的连续月份，同比使用同源同单位同期。当前冲突隔离月份 ${g.excluded.length}。`}]);
    grid($('#export-history .scroll-table'), ['统计期', '金额（美元）', '金额同比', `数量（${g.unit || '未确认'}）`, '数量同比', `ASP（美元／${g.unit || '数量单位'}）`,
      'ASP同比', '滚动三月（美元）', '同比', '年内累计（美元）', '同比', '来源'], selected.slice().reverse().map((r) =>
        [r.p, print(r.amount), signed(r.amount_yoy), print(r.qty), signed(r.qty_yoy), print(r.asp), signed(r.asp_yoy),
         print(r.r3), signed(r.r3_yoy), print(r.ytd), signed(r.ytd_yoy), link(r.source)]));
    renderHeat();
  }
  function renderHeat() {
    const peers = values.filter((s) => s.topic === group.value && s.origin === heatSource.value);
    const months = range([...new Set(peers.flatMap((s) => s.points.filter((r) => valid(r.amount_yoy)).map((r) => r.p)))].sort(), (p) => p).slice(-12);
    const label = $('#export-heat-coverage');
    const matrix = $('#export-matrix');
    if (!months.length) {
      label.textContent = heatSource.value + ' · 当前缺少同口径上年同期金额，暂无可比同比。';
      matrix.replaceChildren();
      return;
    }
    label.textContent = `${heatSource.value} · Tier ${peers[0].tier} · ${months[0]} 至 ${months.at(-1)}`;
    grid(matrix, ['产品／申报码', ...months], peers.slice(0, 24).map((s) => [s.label + ' · HS ' + s.code,
      ...months.map((p) => {
        const row = s.points.find((r) => r.p === p);
        return matrixButton(row?.amount_yoy, '%', '', '—', () => drill(s.label + ' · ' + p, [
          `HS ${s.code} · Tier ${s.tier} · ${s.origin}`, `出口金额 ${print(row?.amount)} 美元 · 同比 ${signed(row?.amount_yoy)}`,
          '同比要求同来源、同税号及上年同期实际值。',
        ], ['统计期', '来源'], [[p, link(row?.source)]]), s.label + ' ' + p + ' 出口金额同比');
      })]), 'matrix');
  }
  renderers.push(render);
  changeTopic();
}

const measures = {
  revenue: ['营业收入', '原币百万元', 'percent'], net_profit: ['归母净利润', '原币百万元', 'percent', 'profit'],
  operating_cash_flow: ['经营现金流', '原币百万元', 'percent', 'cash'], gross_margin: ['毛利率', '%', 'points'],
  net_margin: ['归母净利率', '%', 'points'], selling_ratio: ['销售费用率', '%', 'points'],
  admin_ratio: ['管理费用率', '%', 'points'], rd_ratio: ['研发费用率', '%', 'points'],
  dso: ['DSO', '天', 'days'], dio: ['DIO', '天', 'days'], dpo: ['DPO', '天', 'days'], ccc: ['CCC', '天', 'days'],
};
function annualToDate(rows) {
  const snapshot = new Map(rows.map((r) => [r.period, r]));
  const fiscalEnds = ['03-31', '06-30', '09-30', '12-31'];
  return rows.map((r) => {
    const elapsed = fiscalEnds.indexOf(r.period.slice(5)) + 1;
    const opening = Number(r.period.slice(0, 4)) - 1 + '-12-31';
    const periods = [opening, ...fiscalEnds.slice(0, elapsed).map((end) => r.period.slice(0, 5) + end)];
    const days = (Date.parse(r.period) - Date.parse(opening)) / 86400000;
    const turnover = (key, flow) => {
      const balances = periods.map((p) => snapshot.get(p)?.[key]);
      if (!elapsed || !balances.every(valid) || !valid(r[flow]) || r[flow] <= 0) return null;
      const average = balances.slice(1).reduce((sum, value, i) => sum + (value + balances[i]) / 2, 0) / elapsed;
      return days * average / r[flow];
    };
    const dso = turnover('ar', 'revenue'), dio = turnover('inventory', 'cost'), dpo = turnover('ap', 'cost');
    return {...r, ytd: {...r, dso, dio, dpo, ccc: [dso, dio, dpo].every(valid) ? dso + dio - dpo : null}};
  });
}
const ratioFields = {net_margin: 'net_profit', selling_ratio: 'selling', admin_ratio: 'admin', rd_ratio: 'rd'};
const financialValue = (one, measure, mode) => {
  const v = one?.[mode];
  if (!v) return null;
  if (measure === 'gross_margin' || measure in ratioFields) {
    if (!valid(v.revenue) || v.revenue <= 0) return null;
    if (measure === 'gross_margin') return valid(v.cost) ? 100 * (1 - v.cost / v.revenue) : null;
    const numerator = v[ratioFields[measure]];
    return valid(numerator) ? 100 * numerator / v.revenue : null;
  }
  return valid(v[measure]) ? v[measure] : null;
};

function companyChange(value, prior, type, flow) {
  if (!valid(value)) return {change: null, state: '当期未披露该指标'};
  if (!valid(prior)) return {change: null, state: '缺少同口径上年同期'};
  if (type !== 'percent') return {change: value - prior};
  if (flow && prior < 0 && value > 0) return {change: null, state: flow === 'profit' ? '转盈' : '转正'};
  if (flow && prior >= 0 && value < 0) return {change: null, state: flow === 'profit' ? '转亏' : '转负'};
  if (prior <= 0) return {change: null, state: '基期非正'};
  return {change: relative(value, prior), state: '当前数值不可比'};
}

function timeGaps(points, maxMonths) {
  const filled = [];
  for (const p of points) {
    const prior = latest(filled);
    if (prior && periodIndex(p.p) - periodIndex(prior.p) > maxMonths) {
      const gap = new Date(axisPeriod(prior.p));
      gap.setUTCDate(gap.getUTCDate() + 1);
      filled.push({p: gap.toISOString().slice(0, 10)});
    }
    filled.push(p);
  }
  return filled;
}

function companyPanel() {
  const root = $('#company-tools');
  const group = selector(root, '公司专题', data.sectors.map((s) => [s.id, s.label]), 'pharmacy', chooseTopic);
  const metric = selector(root, '财务指标', Object.entries(measures).map(([key, m]) => [key, m[0]]), 'revenue', render);
  const mode = selector(root, '财务期间', [['quarter', '单季度'], ['ytd', '年初至今累计'], ['ttm', 'TTM'], ['native', '共同可比半年／全年']], 'quarter', render);
  const frequency = selector(root, '原报披露频率', [['半年', '半年'], ['年度', '年度']], '半年', render);
  const display = localMode(root, 'company', '财务图表显示', render);
  const fieldset = $('#company-picks');
  const chart = tag('article', null, 'chart-card');
  const info = tag('div', null, 'series-legend');
  const axis = tag('p', null, 'chart-note chart-axis');
  const plot = tag('div', null, 'plot tall');
  const caption = tag('div');
  chart.append(info, axis, plot, caption);
  $('#company-content').append(chart);
  function chooseTopic() {
    fieldset.replaceChildren(tag('legend', '比较公司'));
    const set = data.companies.filter((c) => c.topics.includes(group.value));
    const available = set.filter((c) => reports.group.has(c.ticker) || reports.native.has(c.ticker));
    const defaults = group.value === 'pharmacy' ? ['603939.SH', '603233.SH'] : available.slice(0, 2).map((c) => c.ticker);
    for (const c of set) {
      const yes = available.some((x) => x.ticker === c.ticker);
      const label = tag('label');
      const box = tag('input');
      box.type = 'checkbox';
      box.value = c.ticker;
      box.checked = defaults.includes(c.ticker);
      box.disabled = !yes;
      label.append(box, c.name + (yes ? '' : '（待接入）'));
      box.addEventListener('change', render);
      fieldset.append(label);
    }
    if (!defaults.some((k) => reports.group.has(k))) mode.value = 'native';
    render();
  }
  function render() {
    const selected = Array.from(fieldset.querySelectorAll('input:checked'), (x) => x.value);
    const chosen = mode.value;
    frequency.parentElement.hidden = chosen !== 'native';
    const m = metric.value;
    const [name, absUnit, type, flow] = measures[m];
    const monetary = absUnit === '原币百万元';
    const growing = display() === 'growth';
    const series = selected.map((ticker) => {
      const main = reports.group.get(ticker) || [];
      const overseas = reports.native.get(ticker) || [];
      const native = chosen === 'native' || (chosen === 'ttm' && !main.length);
      const dateEnd = frequency.value === '半年' ? '-06-30' : '-12-31';
      const available = main.length ? main.filter((r) => r.period.endsWith(dateEnd)).map((r) => ({...r, native: r.ytd, classification: frequency.value})) :
        overseas.filter((r) => r.classification === frequency.value);
      const rows = chosen === 'native' ? available : native ? overseas : main;
      const records = new Map(rows.map((r) => [r.period, r]));
      const points = rows.map((r) => {
        const current = financialValue(r, m, chosen);
        const before = records.get(yearBefore(r.period));
        const prior = before?.currency === r.currency ? financialValue(before, m, chosen) : null;
        return {p: r.period, v: monetary && valid(current) ? current / 1e6 : current,
          source: filing(r), currency: r.currency, label: r.classification, current, prior,
          ...companyChange(current, prior, type, flow)};
      });
      return {name: data.companies.find((c) => c.ticker === ticker).name, points, step: chosen === 'native' ? 12 : native ? 6 : 3};
    });
    const currencies = [...new Set(series.flatMap((s) => s.points.filter((p) => valid(p.current)).map((p) => p.currency)).filter(Boolean))];
    const mixed = !growing && monetary && currencies.length > 1;
    const unit = growing ? changeUnit(type, absUnit) : monetary && currencies.length === 1 ? currencies[0] + ' 百万' : absUnit;
    const label = name + (growing ? changeLabel(type) : '');
    const raw = (value, currency) => absolute(monetary && valid(value) ? value / 1e6 : value, monetary ? currency + ' 百万' : absUnit);
    const missing = mixed ? 'N/A · 当前公司涉及多个币种，请选择同币种公司或切换同比。' :
      growing ? 'N/A · 当前指标缺少同口径上年同期或当期披露。' : 'N/A · 当前口径无披露记录。可选共同可比半年／全年。';
    const missingNative = ['quarter', 'ytd'].includes(chosen) && selected.some((ticker) => !reports.group.has(ticker) && reports.native.has(ticker));
    axis.textContent = `${label}（${unit}） · ${chosen === 'native' ? frequency.value + '实际披露' : mode.selectedOptions[0].textContent}` +
      (missingNative ? ' · 半年报或年报披露公司可用共同可比半年／全年。' : '');
    line(plot, mixed ? [] : series.map((s) => trace(timeGaps(range(s.points), s.step), growing ? 'change' : 'v', s.name)), unit, label, missing, {growth: growing});
    const summaries = series.map((s) => {
      const p = latest(s.points);
      const primary = growing ? comparison(p?.change, unit, p?.state || '当前口径无记录') :
        valid(p?.current) ? raw(p.current, p.currency) : 'N/A · 当前口径无披露';
      const secondary = growing && valid(p?.current) ? '绝对值 ' + raw(p.current, p.currency) : null;
      return summaryValue(s.name, primary, secondary, p ? `${p.p} · ${p.label || mode.selectedOptions[0].textContent}${freshness(p.p)}` : null, growing ? p?.change : null);
    });
    legend(info,plot,summaries);
    const sources = series.map((s) => {
      const p = latest(s.points);
      return {text: `${s.name} · ${p ? '统计期 ' + p.p + ' · 原币 ' + p.currency : '暂无可比披露'} · 最近入库 ${data.finance_updated?.slice(0, 10) || '未记录'}`, url: p?.source};
    });
    if (chosen === 'ytd' && type === 'days') {
      sources.push({text: '累计周转天数使用年初至本期的各季首尾平均余额，除以累计收入或营业成本，再乘实际日历天数。'});
    }
    if (growing && (type === 'days' || m.endsWith('_ratio'))) {
      sources.push({text: '颜色表示增减方向。周转天数或费用率下降的含义取决于具体科目。'});
    }
    details(caption, sources);
    grid($('#company-evidence .scroll-table'), ['公司', '报表期', '期间', '原币', `${label}（${unit}）`, '上年同期绝对值', '来源'],
      series.flatMap((s) => range(s.points).slice(-12).reverse().map((p) => [s.name, p.p, p.label || mode.selectedOptions[0].textContent, p.currency,
        growing ? changeCell(p.change, unit, p.state) : raw(p.current, p.currency), raw(p.prior, p.currency), link(p.source)])));
  }
  renderers.push(render);
  chooseTopic();
}

async function read(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ' HTTP ' + response.status);
  return response.json();
}

async function start() {
  const [projection, ledger, evidence] = await Promise.all([
    read('dashboard.json'), read('../pharmacy/public-data/financials.standard.json'),
    read('../update-center/financial-coverage.json').catch(() => null),
  ]);
  data = projection;
  financialProof = evidence;
  loadPreferences();
  preferenceControls();
  reports = {byKey: new Map(), group: new Map(), native: new Map()};
  for (const r of ledger.records) {
    reports.byKey.set(r.ticker + '/' + r.period, r);
    if (!reports.group.has(r.ticker)) reports.group.set(r.ticker, []);
    reports.group.get(r.ticker).push(r);
  }
  for (const [ticker, rows] of reports.group) reports.group.set(ticker, annualToDate(rows));
  for (const r of data.native.slice().sort((a, b) => a.period.localeCompare(b.period))) {
    if (!reports.native.has(r.ticker)) reports.native.set(r.ticker, []);
    reports.native.get(r.ticker).push(r);
  }
  const fund = data.macro.filter((s) => s.id.startsWith('fund/'));
  const fundNotice = '2026 年部分省份调整居民医保缴费收入确认方式，影响同比。单月由同口径相邻累计值相减。';
  macroCard('医保统筹基金', fund.filter((s) => /\/(total_income|total_spending|balance)$/.test(s.id)), '单月', fundNotice);
  macroCard('职工及居民医保', fund.filter((s) => /\/(employee|resident)_/.test(s.id)), 'fund/单月/employee_income', fundNotice);
  macroCard('医疗服务需求', data.macro.filter((s) => s.id.startsWith('services/')), 'services/monthly/visits');
  macroCard('零售药品市场', data.macro.filter((s) => s.id.startsWith('retail/')), 'retail/1');
  const manufacturing = data.macro.filter((s) => s.id.startsWith('nbs/'));
  macroCard('规上医药制造业财务', manufacturing.filter((s) => !s.id.includes('added')), 'nbs/revenue',
    '收入及利润同比沿用国家统计局可比口径。1–2 月合并统计。');
  macroCard('规上医药制造业产出', manufacturing.filter((s) => s.id.includes('added')), 'nbs/value_added_yoy',
    '直接显示官方公布同比。1–2 月合并统计，保留在累计序列。');
  momentum();
  operating();
  exportsPanel();
  companyPanel();
  $('#dashboard-status').textContent = `最近已入库公司报表 ${latest(ledger.records)?.period || '暂无'} · 来源见各图下方`;
  document.body.dataset.ready = 'true';
}

if (document.readyState === 'complete') start().catch(failure);
else window.addEventListener('load', () => start().catch(failure), {once: true});
function failure(error) {
  console.error(error);
  $('#dashboard-status').textContent = '研究数据加载失败，请刷新后重试。';
}
