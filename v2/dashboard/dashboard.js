const $ = (selector) => document.querySelector(selector);
const nf = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const colors = ['#176d65', '#427099', '#b37933', '#71558e', '#a04c58', '#2f8a9a'];
const valid = Number.isFinite;
const print = (value) => valid(value) ? nf.format(value) : '—';
const signed = (value, unit = '%') => valid(value) ? `${value > 0 ? '+' : ''}${print(value)}${unit === '%' ? '%' : ' ' + unit}` : '—';
const yearBefore = (p) => String(Number(p.slice(0, 4)) - 1) + p.slice(4);
const relative = (value, base) => valid(value) && valid(base) && base > 0 && value >= 0 ? (value / base - 1) * 100 : null;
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
  api: '原料药', 'medical-devices': '医疗器械', biosimilars: '生物类似药', insulin: '胰岛素',
};
const renderers = [];
let data;
let reports;
let financialProof;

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
}

function range(items, get = (x) => x.p) {
  const years = Number($('#history-range').value);
  if (!years || !items.length) return items;
  const month = (p) => {
    const token = axisPeriod(p);
    if (/^\d{4}H[12]$/.test(p)) return Number(p.slice(0, 4)) * 12 + (p.endsWith('1') ? 6 : 12);
    return Number(token.slice(0, 4)) * 12 + (Number(token.slice(5, 7)) || 12);
  };
  const newest = Math.max(...items.map((p) => month(get(p))));
  return items.filter((p) => month(get(p)) > newest - years * 12);
}

function axisPeriod(p) {
  const q = /^(\d{4})Q(\d)$/.exec(p);
  const h = /^(\d{4})H([12])$/.exec(p);
  if (h) return h[1] + (h[2] === '1' ? '-06-30' : '-12-31');
  return q ? q[1] + '-' + ['03-31', '06-30', '09-30', '12-31'][Number(q[2]) - 1] : p;
}

function line(node, traces, unit, label, empty = '该口径暂无可比数据。') {
  const plotting = globalThis.Plotly || globalThis.exports?.Plotly;
  node.classList.toggle('is-empty', !traces.some((t) => t.y.some(valid)));
  node.setAttribute('aria-label', label);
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
  plotting.react(node, traces.map((t, i) => ({
    ...t, x: t.x.map(axisPeriod), type: 'scatter', mode: 'lines+markers', connectgaps: false,
    line: {color: colors[i % colors.length], width: 2}, marker: {size: 5},
    hovertemplate: '%{customdata}<br>%{y:,.2f} ' + unit + '<extra>%{fullData.name}</extra>',
  })), {
    margin: {l: 56, r: 17, t: 11, b: traces.length > 1 ? 58 : 34},
    paper_bgcolor: '#fff', plot_bgcolor: '#fff',
    height: node.clientHeight,
    font: {family: '-apple-system, BlinkMacSystemFont, Segoe UI, Microsoft YaHei, sans-serif', size: 11, color: '#36505b'},
    xaxis: {type: 'date', showgrid: false, automargin: true},
    yaxis: {gridcolor: '#e5eeeb', zerolinecolor: '#becfc9', automargin: true, tickformat: ',~s'},
    legend: {orientation: 'h', x: 0, y: -.24, font: {size: 11}},
    hovermode: 'closest', showlegend: traces.length > 1,
  }, {responsive: true, displayModeBar: false, scrollZoom: false});
}

function trace(points, field, name) {
  return {name, x: points.map((p) => p.p), y: points.map((p) => p[field]), customdata: points.map((p) => p.p)};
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

function macroCard(title, list, defaultMode) {
  const section = tag('article', null, 'chart-card');
  const top = tag('header', null, 'chart-card-head');
  top.append(tag('h3', title));
  const plot = tag('div', null, 'plot');
  const stat = tag('div', null, 'series-legend');
  const caption = tag('div');
  section.append(top, stat, plot, caption);
  $('#macro-grid').append(section);
  const modes = [...new Set(list.map((r) => r.period_type))];
  const choices = list.map((r) => [r.id, r.title + ' · ' + r.period_type + (r.id.startsWith('retail/') ? ' · ' + r.scope.split(' · ')[0] : '')]);
  const controlled = !['医保统筹基金'].includes(title);
  const select = selector(top, title + '口径', controlled ? choices : modes.map((m) => [m, m]), defaultMode, render);
  const toggle = selector(top, title + '显示', [['v', '数值'], ['yoy', '同比']], 'v', render);
  function render() {
    const chosen = controlled ? list.filter((r) => r.id === select.value) : list.filter((r) => r.period_type === select.value);
    const unit = toggle.value === 'v' ? chosen[0]?.unit : chosen[0]?.unit === '%' && chosen[0]?.id.endsWith('/beds') ? '百分点' : '%';
    line(plot, chosen.map((s) => trace(range(s.points), toggle.value, s.title)), unit || '', title);
    stat.replaceChildren(...chosen.map((s, index) => {
      const p = latest(s.points);
      const el = tag('span', p ? `${s.title} ${print(p.v)} ${s.unit} · ${p.p} · Tier ${p.tier}${valid(p.yoy) ? ' · ' + signed(p.yoy, p.yoy_kind === '同比百分点' ? '百分点' : '%') : ''}` : `${s.title} · ${s.latest_status || '暂无数据'}`);
      el.style.color = colors[index % colors.length];
      return el;
    }));
    details(caption, chosen.map((s) => {
      const p = latest(s.points);
      const update = (p?.updated || (s.id.startsWith('nbs/') ? data.nbs_updated : null))?.slice(0, 10);
      return {text: `${s.scope} ${p ? '统计期 ' + p.p + ' · Tier ' + p.tier : ' · 无可比值'}${update ? ' · 最近更新 ' + update : ' · 更新日未披露'}${p?.note ? ' · ' + p.note : ''}`, url: p?.source};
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
  if (!valid(value)) return '#edf2f1';
  const polarity = reverse ? -value : value;
  const scale = Math.min(1, Math.abs(value) / 24);
  return polarity >= 0 ? `rgba(31, 137, 106, ${.10 + scale * .35})` : `rgba(186, 95, 82, ${.10 + scale * .34})`;
}

function matrixButton(value, unit, coverage, state, handler, context, reverse) {
  const button = tag('button', valid(value) ? signed(value, unit) : state);
  button.type = 'button';
  button.setAttribute('aria-label', context);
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
      ...(!sector.cohort.length ? ['该专题暂缺可验证的独立生物类似药分部财务，集团财务仅纳入公司页。'] : []),
      `合计或加权值 ${moneyPair(v.current, metric)} ／ ${moneyPair(v.previous, metric)}`,
    ], ['公司', '代码', '当期', '同期', '当期来源', '同期来源'], inputRows);
  }
  function render() {
    const qs = range([...new Set(data.momentum.map((r) => r.quarter))].sort(), (q) => q);
    const metric = pick.value;
    const unit = data.metrics[metric][1];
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

function spark(points, title) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 90 22');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);
  svg.classList.add('sparkline');
  const list = range(points).slice(-12);
  if (list.length < 2) return tag('span', '—');
  const values = list.map((x) => x.v), lo = Math.min(...values), hi = Math.max(...values);
  const path = document.createElementNS(ns, 'polyline');
  path.setAttribute('points', values.map((v, i) => `${2 + 86 * i / (values.length - 1)},${hi === lo ? 11 : 19 - 16 * ((v - lo) / (hi - lo))}`).join(' '));
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', colors[0]);
  path.setAttribute('stroke-width', '1.7');
  svg.append(path);
  return svg;
}

function operating() {
  const values = [...new Set(data.operating.map((r) => r.topic))];
  const pick = selector($('#operating-controls'), '经营指标专题', [['all', '全部专题'], ...values.map((x) => [x, sections[x] || x])], 'all', render);
  function render() {
    grid($('#operating-table'), ['子行业', '指标', '最新数值', '统计期', '可比同比', '趋势', '覆盖与口径', '来源', '专题'],
      data.operating.filter((s) => pick.value === 'all' || s.topic === pick.value).map((s) => {
        const p = latest(s.points);
        const view = tag('button', s.title, 'control-button');
        view.addEventListener('click', () => drill(s.title, [s.scope, s.latest_status, `来源更新时间 ${p?.updated?.slice(0, 10) || '原表未提供'}`].filter(Boolean),
          ['期间', '数值', '单位', '同比', '原文'], s.points.slice(-35).reverse().map((row) =>
            [row.p, (row.qualifier || '') + print(row.v), s.unit, signed(row.yoy), link(row.source, 'Tier ' + row.tier)])));
        return [sections[s.topic] || s.topic, view, p ? (p.qualifier || '') + print(p.v) + ' ' + s.unit : '—',
                p ? displayPeriod(p.p) + ' · ' + s.period_type : '无可比数据', signed(p?.yoy), spark(s.points, s.title + '历史趋势'),
                s.scope + (s.latest_status ? ' · ' + s.latest_status : ''), p ? link(p.source, 'Tier ' + p.tier) : '—', link('../' + s.topic + '/', '查看专题')];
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
  const measure = selector(tools, '出口指标', Object.entries(metrics).flatMap(([m, label]) => [[m, label], [m + '_yoy', label + '同比']]), 'amount', render);
  const panel = tag('article', null, 'chart-card');
  const summary = tag('div', null, 'series-legend');
  const plot = tag('div', null, 'plot tall');
  const note = tag('div');
  panel.append(summary, plot, note);
  $('#export-content').append(panel);
  function changeTopic() {
    const options = [...new Set(values.filter((g) => g.topic === group.value).map((g) => g.origin))];
    fill(source, options.map((x) => [x, x]), '国贸通公开月报');
    const paired = values.filter((g) => g.topic === group.value && g.points.some((r) => valid(r.amount_yoy)));
    const comparable = [...new Set(paired.map((g) => g.origin))];
    const heatOptions = [...new Set([...comparable, ...options])];
    fill(heatSource, heatOptions.map((x) => [x, x]), comparable.includes('UN Comtrade 标准 HS6') ? 'UN Comtrade 标准 HS6' : comparable[0]);
    changeSource();
  }
  function changeSource() {
    const candidates = values.filter((g) => g.topic === group.value && g.origin === source.value);
    const first = candidates.find((g) => g.code === '90221200');
    fill(product, candidates.map((g) => [g.id, `${g.label} · HS ${g.code}${g.unit ? ' · ' + g.unit : ''}`]), first?.id || product.value);
    render();
  }
  function render() {
    const g = values.find((row) => row.id === product.value);
    if (!g) return;
    const field = measure.value;
    const unit = field.endsWith('_yoy') ? '%' : field === 'qty' ? g.unit || '未确认' : field === 'asp' ? '美元／' + (g.unit || '未确认') : '美元';
    const select = range(g.points);
    const p = latest(g.points.filter((x) => valid(x.amount)));
    summary.textContent = `${g.label} · HS${g.code.length} ${g.code} · ${p.p} · ${print(p[field])} ${unit} · Tier ${g.tier}`;
    line(plot, [trace(select, field, g.label)], unit, g.label + '出口');
    details(note, [{text: `${g.origin} · 全国出口 · 最新统计期 ${p.p} · 最近更新 ${g.updated?.slice(0, 10) || '来源未提供'} · ${g.status || '按可用统计期'}`, url: p.source},
      {text: `滚动额及累计额要求完整的连续月份，同比使用同源同单位同期。当前冲突隔离月份 ${g.excluded.length}。`}]);
    grid($('#export-history .scroll-table'), ['统计期', '金额（美元）', '金额同比', '数量', '数量同比', 'ASP（美元／数量单位）',
      'ASP同比', '滚动三月（美元）', '同比', '年内累计（美元）', '同比', '来源'], select.slice().reverse().map((r) =>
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
  revenue_yoy: ['营业收入同比', '%'], net_profit_yoy: ['归母净利润同比', '%'],
  operating_cash_flow_yoy: ['经营现金流同比', '%'], gross_margin: ['毛利率', '%'],
  net_margin: ['归母净利率', '%'], dso: ['DSO', '天'], dio: ['DIO', '天'], dpo: ['DPO', '天'], ccc: ['CCC', '天'],
  revenue: ['营业收入', '原币百万元'], net_profit: ['归母净利润', '原币百万元'],
  operating_cash_flow: ['经营现金流', '原币百万元'],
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
const financialValue = (one, measure, mode) => {
  const v = one?.[mode];
  if (!v) return null;
  if (measure === 'gross_margin' || measure === 'net_margin') {
    if (!valid(v.revenue) || v.revenue <= 0) return null;
    if (measure === 'gross_margin') return valid(v.cost) ? 100 * (1 - v.cost / v.revenue) : null;
    return valid(v.net_profit) ? 100 * v.net_profit / v.revenue : null;
  }
  const raw = v[measure];
  return valid(raw) ? raw : null;
};

function companyPanel() {
  const root = $('#company-tools');
  const group = selector(root, '公司专题', data.sectors.map((s) => [s.id, s.label]), 'pharmacy', chooseTopic);
  const metric = selector(root, '财务指标', Object.entries(measures).map(([key, m]) => [key, m[0]]), 'revenue_yoy', render);
  const mode = selector(root, '财务期间', [['quarter', '单季度'], ['ytd', '年初至今累计'], ['ttm', 'TTM'], ['native', '半年／年度原披露']], 'quarter', render);
  const fieldset = $('#company-picks');
  const chart = tag('article', null, 'chart-card');
  const info = tag('div', null, 'series-legend');
  const plot = tag('div', null, 'plot tall');
  const caption = tag('div');
  chart.append(info, plot, caption);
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
      box.addEventListener('change', () => {
        if (box.checked && !reports.group.has(box.value) && ['quarter', 'ytd'].includes(mode.value)) mode.value = 'native';
        render();
      });
      fieldset.append(label);
    }
    if (!defaults.some((k) => reports.group.has(k))) mode.value = 'native';
    render();
  }
  function render() {
    const selected = Array.from(fieldset.querySelectorAll('input:checked'), (x) => x.value);
    const chosen = mode.value;
    const m = metric.value;
    const monetary = measures[m][1] === '原币百万元';
    const series = selected.map((ticker) => {
      const main = reports.group.get(ticker) || [];
      const overseas = reports.native.get(ticker) || [];
      const rows = chosen === 'native' ? overseas : chosen === 'ttm' && !main.length ? overseas : main;
      const records = new Map(rows.map((r) => [r.period, r]));
      const name = data.companies.find((c) => c.ticker === ticker).name;
      const points = rows.map((r) => {
        const current = financialValue(r, m.replace('_yoy', ''), chosen);
        const old = financialValue(records.get(yearBefore(r.period)), m.replace('_yoy', ''), chosen);
        const yoy = m.endsWith('_yoy');
        const valuation = yoy ? relative(current, old) : monetary && valid(current) ? current / 1e6 : current;
        const state = yoy && valid(current) && valid(old) && old < 0 && current > 0 ? '转正' :
          yoy && valid(current) && old > 0 && current < 0 ? '转负' :
          yoy && valid(old) && old <= 0 ? '基期非正' : '—';
        return {p: r.period, v: valuation, source: filing(r), currency: r.currency, label: r.classification, state,
                current, prior: old};
      });
      return {name, ticker, currency: rows[0]?.currency, points};
    });
    const currencies = [...new Set(series.map((s) => s.currency).filter(Boolean))];
    const mixed = monetary && currencies.length > 1;
    const unit = monetary && currencies.length === 1 ? currencies[0] + ' 百万' : measures[m][1];
    const missing = mixed ? '当前公司涉及多个币种，请选择同币种公司或切换同比、利润率。' :
      '当前筛选下暂无可比记录。港股原披露数据请选择半年／年度。';
    line(plot, mixed ? [] : series.map((s) => trace(range(s.points), 'v', s.name)), unit, measures[m][0], missing);
    info.replaceChildren(...series.map((s) => {
      const p = latest(s.points.filter((x) => valid(x.current)));
      return tag('span', p ? `${s.name} · ${p.p} · ${p.label || mode.selectedOptions[0].textContent} · ${valid(p.v) ? print(p.v) + ' ' + (monetary ? p.currency + ' 百万' : unit) : p.state}` : s.name + ' · 当前口径无记录');
    }));
    const sources = series.map((s) => {
      const p = latest(s.points);
      return {text: `${s.name} · ${p ? '统计期 ' + p.p + ' · 原币 ' + p.currency : '暂无可比披露'} · 最近入库 ${data.finance_updated?.slice(0, 10) || '未记录'}`, url: p?.source};
    });
    if (chosen === 'ytd' && ['dso', 'dio', 'dpo', 'ccc'].includes(m)) {
      sources.push({text: '累计周转天数使用年初至本期的各季首尾平均余额，除以累计收入或营业成本，再乘实际日历天数。'});
    }
    details(caption, sources);
    grid($('#company-evidence .scroll-table'), ['公司', '报表期', '期间', '原币', '指标值及单位', '同比的同期基础', '来源'],
      series.flatMap((s) => range(s.points).slice(-12).reverse().map((p) => [
        s.name, p.p, p.label || mode.selectedOptions[0].textContent, p.currency,
        valid(p.v) ? print(p.v) + ' ' + (monetary ? p.currency + ' 百万' : unit) : p.state,
        m.endsWith('_yoy') && valid(p.prior) ? print(p.prior / 1e6) + ' ' + p.currency + ' 百万' : '—', link(p.source)])));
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
  macroCard('医保统筹基金', fund.filter((s) => /\/(total_income|total_spending|balance)$/.test(s.id)), '单月');
  macroCard('职工及居民医保', fund.filter((s) => /\/(employee|resident)_/.test(s.id)), 'fund/累计/employee_income');
  macroCard('医疗服务需求', data.macro.filter((s) => s.id.startsWith('services/')), 'services/monthly/visits');
  macroCard('零售药品市场', data.macro.filter((s) => s.id.startsWith('retail/')), 'retail/1');
  const manufacturing = data.macro.filter((s) => s.id.startsWith('nbs/'));
  macroCard('规上医药制造业财务', manufacturing.filter((s) => !s.id.includes('added')), 'nbs/revenue');
  macroCard('规上医药制造业产出', manufacturing.filter((s) => s.id.includes('added')), 'nbs/value_added_yoy');
  momentum();
  operating();
  exportsPanel();
  companyPanel();
  $('#history-range').addEventListener('change', () => renderers.forEach((render) => render()));
  $('#dashboard-status').textContent = `最近已入库公司报表 ${latest(ledger.records)?.period || '暂无'} · 可从各图表查看原始来源`;
  document.body.dataset.ready = 'true';
}

if (document.readyState === 'complete') start().catch(failure);
else window.addEventListener('load', () => start().catch(failure), {once: true});
function failure(error) {
  console.error(error);
  $('#dashboard-status').textContent = '研究数据加载失败，请刷新后重试。';
}
