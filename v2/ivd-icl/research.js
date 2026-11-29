const $ = (id) => document.getElementById(id);
const num = Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const display = (v) => Number.isFinite(v) ? num.format(v) : '—';
const signed = (v, unit = '%') => Number.isFinite(v) ? `${v > 0 ? '+' : ''}${display(v)}${unit}` : 'N/A';
const el = (tag, value, cls) => {
  const n = document.createElement(tag);
  if (value != null) n.textContent = value;
  if (cls) n.className = cls;
  return n;
};
function link(url, title = '查看原文') {
  const a = el('a', title, 'data-link');
  a.href = url;
  return a;
}
function select(host, name, entries, value, change) {
  const label = el('label', name, 'field');
  const field = el('select');
  field.setAttribute('aria-label', name);
  options(field, entries, value);
  field.addEventListener('change', change);
  label.append(field);
  host.append(label);
  return field;
}
function options(input, values, selected = input.value) {
  input.replaceChildren(...values.map(([key, label]) => new Option(label, key)));
  if (values.some(([key]) => key === selected)) input.value = selected;
}
const choices = (values) => [...new Set(values)].sort().map((value) => [value, value]);
function search(host, name, change) {
  const label = el('label', name, 'field');
  const input = el('input');
  input.type = 'search';
  input.setAttribute('aria-label', name);
  input.addEventListener('input', change);
  label.append(input);
  host.append(label);
  return input;
}
function table(host, headings, rows, cls = 'compact-table') {
  const t = el('table', null, cls);
  const head = t.createTHead().insertRow();
  for (const h of headings) {
    const th = el('th', h);
    th.scope = 'col';
    head.append(th);
  }
  const body = t.createTBody();
  for (const row of rows) {
    const r = body.insertRow();
    for (const value of row) {
      const cell = r.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
  if (!rows.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = headings.length;
    cell.textContent = '当前筛选暂无可比数据。';
  }
  host.replaceChildren(t);
}
function paginate(host, pages, header, renderRow, rows, initial = 0) {
  const limit = 16;
  const count = Math.max(1, Math.ceil(rows.length / limit));
  function render(index) {
    table(host, header, rows.slice(index * limit, (index + 1) * limit).map(renderRow));
    const previous = el('button', '上一页', 'control-button');
    previous.disabled = index === 0;
    previous.onclick = () => render(index - 1);
    const next = el('button', '下一页', 'control-button');
    next.disabled = index >= count - 1;
    next.onclick = () => render(index + 1);
    pages.replaceChildren(previous, el('span', `${rows.length.toLocaleString('zh-CN')} 条 · ${index + 1} / ${count} 页`), next);
  }
  render(initial);
}
function figure(node, series, unit, {growth = false, bars = false} = {}) {
  const plotly = globalThis.Plotly || globalThis.exports?.Plotly;
  if (!series.some((s) => s.y.some(Number.isFinite))) {
    plotly?.purge(node);
    node.classList.add('is-empty');
    node.textContent = 'N/A · 缺少可核实的该口径序列。';
    return;
  }
  node.classList.remove('is-empty');
  if (!plotly) return;
  const palette = ['#176d65', '#47739a', '#b57839', '#786094', '#a04a4d'];
  plotly.react(node, series.map((s, i) => ({...s, type: bars ? 'bar' : 'scatter', mode: bars ? undefined : 'lines+markers',
    connectgaps: false, marker: {color: palette[i % palette.length]},
    hovertemplate: `%{x}<br>%{y:,.2f} ${unit}<extra>%{fullData.name}</extra>`})), {
    barmode: 'stack', height: node.clientHeight, margin: {l: 62, r: 17, t: 12, b: 53},
    font: {family: 'system-ui, sans-serif', size: 11, color: '#34505b'},
    showlegend: series.length > 1, legend: {orientation: 'h'},
    yaxis: {title: unit, gridcolor: '#e3edeb', zeroline: growth, zerolinecolor: '#617981',
      rangemode: growth ? 'tozero' : 'normal', automargin: true},
    xaxis: {automargin: true, type: bars ? 'category' : 'date'},
    paper_bgcolor: '#fff', plot_bgcolor: '#fff',
  }, {responsive: true, displayModeBar: false});
}
const percentage = (updated, before) => Number.isFinite(updated) && Number.isFinite(before) && before > 0 ? (updated / before - 1) * 100 : null;
const periodLabel = (date, mode) => `${date.slice(0, 4)}${date.endsWith('06-30') && mode !== 'quarter' ? 'H1' : date.endsWith('12-31') && mode !== 'quarter' ? 'FY' : date.slice(4)}`;
const selectedGrade = ['三级', '二级', '一级'];

function pricing(prices) {
  const controls = $('price-controls');
  const region = select(controls, '地区与状态', prices.regions.map((r) => [r.id, `${r.province} · ${r.status}`]), prices.regions[0].id, render);
  const grade = select(controls, '医院等级', selectedGrade.map((g, i) => [String(i), g]), '0', render);
  const group = select(controls, '检验类别', [], '', render);
  const needle = search(controls, '搜索收费项目', render);
  const mode = select(controls, '项目范围', [['all', '全部收费项目'], ['matched', '仅已核对新旧收费']], 'all', render);
  function render() {
    const r = prices.regions.find((row) => row.id === region.value);
    const tier = Number(grade.value);
    options(group, [['all', '全部类别'], ...choices(r.records.map((row) => row.group))]);
    const all = r.records.filter((row) => (group.value === 'all' || group.value === row.group) &&
      (row.item + row.code).toLowerCase().includes(needle.value.trim().toLowerCase()));
    const matched = all.filter((row) => row.prior && Number.isFinite(percentage(row.prices[tier], row.prior.prices[tier])));
    const caption = el('p', `${r.province} · ${r.status} · ${r.published} 公布${r.effective ? ` · ${r.effective} 起执行` : ' · 执行日期未定'} · Tier 1 · `, 'chart-note');
    caption.append(link(r.source, '政策原文'), ' · ', link(r.file, '收费附件'));
    if (r.retired) caption.append(' · ', link(r.retired.file, '停用旧项目附件'));
    $('price-summary').replaceChildren(caption);
    const categories = [...new Set(matched.map((row) => row.group))];
    const basket = (category) => matched.filter((row) => row.group === category);
    const cells = categories.map((category) => {
      const rows = basket(category);
      const avg = rows.reduce((sum, row) => sum + percentage(row.prices[tier], row.prior.prices[tier]), 0) / rows.length;
      const c = el('span', `${signed(avg)} · ${rows.length} 项`);
      if (avg !== 0) c.dataset.direction = avg > 0 ? 'up' : 'down';
      return c;
    });
    table($('price-heat'), ['地区', ...categories], cells.length ? [[r.province, ...cells]] : [], 'ivd-matrix');
    $('price-heat-note').textContent = matched.length ? '按已核对的单项收费等权平均。单一分析物的原“项”与新“次”按一次对应检测比较。合并项目和口径不清的价格不参与。' : '暂无可核对的新旧收费配对。草案金额可在下表单独查看。';
    const originalRows = (row) => {
      const cell = el('span');
      cell.append(link(r.file, '新 ' + row.row));
      if (row.prior) cell.append(' ／ ', link(r.retired.file, '旧 ' + row.prior.row));
      return cell;
    };
    paginate($('price-table'), $('price-pages'), ['项目编码', '项目／类别', '计价单位', '原指导价（元）', '新指导价（元）', '变化', '医保支付', '附件行'],
      (row) => [row.code, `${row.item} · ${row.group}`, row.prior && row.prior.unit !== row.unit ? row.prior.unit + ' → ' + row.unit : row.unit,
        display(row.prior?.prices[tier]), row.price_text?.[tier] || display(row.prices[tier]),
        row.prior ? signed(percentage(row.prices[tier], row.prior.prices[tier])) : '—', row.payment || '—',
        originalRows(row)], mode.value === 'matched' ? matched : all);
  }
  render();
}

function procurement(vbp, prices) {
  const controls = $('vbp-controls');
  const groups = Object.keys(vbp.groups).filter((g) => g !== '全部');
  const group = select(controls, '集采项目组', choices(groups), '甲状腺功能检测', render);
  const basis = select(controls, '协议量分类', [['brand', '按品牌集团'], ['registration', '按注册属性']], 'brand', render);
  const needle = search(controls, '搜索注册证、企业或产品', render);
  function render() {
    const subsets = basis.value === 'brand' ? ['境内品牌', '境外品牌', '未核实'] : ['境内注册', '进口注册', '注册未知'];
    figure($('vbp-chart'), subsets.map((name) => ({name, x: groups, y: groups.map((groupName) => {
      const row = vbp.groups[groupName];
      const total = subsets.reduce((sum, key) => sum + row[key], 0);
      return total ? 100 * row[name] / total : null;
    })})), '%', {bars: true});
    const cap = $('vbp-caption');
    cap.replaceChildren(`${vbp.region} · ${vbp.effective} 起执行 · ${vbp.institution_count} 家报量机构 · ${vbp.quantity_rows.toLocaleString('zh-CN')} 条有效明细 · ${vbp.quantity_basis} `,
      link(vbp.quantity_source.file, '协议量附件'), ' · ', link(vbp.supply_source.source, '执行通知'));
    const searchFor = needle.value.trim().toLowerCase();
    const hits = (text) => text.join(' ').toLowerCase().includes(searchFor);
    const selected = vbp.supply.filter((row) => row[1] === group.value && hits([row[2], row[3], row[4], row[7]]));
    paginate($('vbp-table'), $('vbp-pages'), ['检验项目', '注册证', '生产企业', '包装／分组', '供应价（元／包装）', '单位测试价（元）', '来源'],
      (r) => [r[2], r[3], r[7], r[5] + ' · ' + r[9], display(r[10]), display(r[11]), link(vbp.supply_source.file, `附件第 ${r[12]} 行`)], selected);
    table($('vbp-contracts'), ['项目', '企业', '注册证', '包装', '品牌归属', '注册属性', '需求量', '协议量', '记录数'],
      vbp.contracts.filter((row) => row[0] === group.value && hits([row[1], row[2], row[3]])).map((r) =>
        [r[1], r[2], r[3], r[4], r[5], r[6], ...r.slice(7).map(display)]));
  }
  render();
  table($('vbp-history'), ['时间','采购项目','执行范围','状态','已确认口径','来源'],
    vbp.events.map((r) => [r.period, r.round, r.region, r.status, r.detail, link(r.source)]));
  const qh = prices.regions.find((r) => r.province === '青海');
  const pairs = [{label: '癌胚抗原（CEA）', code: '012206001770000', needle: 'CEA'}, {label: '甲胎蛋白（AFP）', code: '012206001780000', needle: 'AFP'},
    {label: '促甲状腺激素（TSH）', code: '012205001740000', needle: 'TSH'}];
  table($('price-cost'), ['检验项目', '三级旧收费', '三级新收费', '收费变化', '中选试剂单测区间（元）', '入围计算规格数', '原件'], pairs.map((pair) => {
    const service = qh.records.find((row) => row.code === pair.code);
    const test = new RegExp(`(?:^|[（(])${pair.needle}(?:[)）]|$)`, 'i');
    const amounts = vbp.supply.filter((row) => test.test(row[2]) && Number.isFinite(row[11])).map((row) => row[11]);
    const span = el('span');
    span.append(link(qh.file, '收费'), ' · ', link(vbp.supply_source.file, '集采'));
    return [pair.label, display(service?.prior?.prices[0]), display(service?.prices[0]), signed(percentage(service?.prices[0], service?.prior?.prices[0])),
      amounts.length ? `${display(Math.min(...amounts))}–${display(Math.max(...amounts))}` : '—', amounts.length, span];
  }));
}

const financeMetrics = {
  dso: ['集团 DSO · TTM 方法 C', '天'], cfo: ['集团经营现金流', '元'], fcf: ['集团自由现金流', '元'],
};
function financialSeries(ledger, issuers) {
  return ledger.records.filter((row) => Object.hasOwn(issuers, row.ticker)).flatMap((r) => {
    const base = {ticker: r.ticker, period: r.period, period_kind: 'quarter', source: r.filing?.document_url || r.source, published: r.filing?.announced};
    const flows = r.quarter || {};
    return [
      {...base, metric: 'dso', value: r.ttm?.dso, scope: '集团 TTM 扩展应收口径，五季度加权余额。'},
      {...base, metric: 'cfo', value: flows.operating_cash_flow, scope: '集团单季度经营活动现金净流量。'},
      {...base, metric: 'fcf', value: Number.isFinite(flows.operating_cash_flow) && Number.isFinite(flows.capex) ? flows.operating_cash_flow - flows.capex : null,
        scope: '集团单季度经营现金流减去购建长期资产支付的现金。'},
    ].map((p) => ({...p, label: financeMetrics[p.metric][0], unit: financeMetrics[p.metric][1]}));
  });
}
function previousYear(date) {
  return Number(date.slice(0, 4)) - 1 + date.slice(4);
}
function panel(topic, all, names, defaultMetric, preferred = []) {
  const host = $(`${topic}-controls`);
  const fields = new Map(all.map((r) => [r.metric, r]));
  const metric = select(host, topic.toUpperCase() + ' 研究指标', [...fields].map(([key, r]) => [key, r.label]), defaultMetric, onMetric);
  const frequency = select(host, topic.toUpperCase() + ' 报告期', [], 'half', render);
  const mode = select(host, topic.toUpperCase() + ' 图表显示', [['raw','绝对值'],['yoy','可比同比']], 'raw', render);
  const checks = el('fieldset', null, 'company-checks');
  checks.append(el('legend', '比较公司'));
  host.after(checks);
  const periods = {half: '上半年', annual: '全年', quarter: '季度', point: '期末'};
  function onMetric() {
    const rows = all.filter((r) => r.metric === metric.value);
    options(frequency, Object.keys(periods).filter((k) => rows.some((r) => r.period_kind === k)).map((k) => [k, periods[k]]), 'half');
    const available = Object.keys(names).filter((id) => rows.some((r) => r.ticker === id && Number.isFinite(r.value)));
    const pick = preferred.filter((id) => available.includes(id));
    checks.replaceChildren(el('legend', '比较公司'));
    for (const id of Object.keys(names)) {
      const input = el('input');
      input.type = 'checkbox';
      input.value = id;
      input.disabled = !available.includes(id);
      input.checked = (pick.length ? pick : available.slice(0, 3)).includes(id);
      input.addEventListener('change', render);
      const label = el('label');
      label.append(input, names[id]);
      if (input.disabled) label.title = '该指标暂无可核实数据';
      checks.append(label);
    }
    render();
  }
  function render() {
    const selected = [...checks.querySelectorAll('input:checked')].map((x) => x.value);
    const rows = all.filter((r) => r.metric === metric.value && r.period_kind === frequency.value && selected.includes(r.ticker));
    const definition = fields.get(metric.value);
    const alreadyGrowth = metric.value.endsWith('_yoy');
    const growth = alreadyGrowth || mode.value === 'yoy';
    const multiplier = !growth && definition.unit === '元' ? 1e8 : 1;
    const unit = growth ? (definition.unit === '天' ? '天' : definition.unit === '%' && !alreadyGrowth ? '百分点' : '%') : multiplier > 1 ? '亿元' : definition.unit;
    const lookup = new Map(rows.map((r) => [r.ticker + '/' + r.period, r]));
    function change(r) {
      const prior = lookup.get(r.ticker + '/' + previousYear(r.period));
      if (alreadyGrowth) return r.value;
      if (!prior || !Number.isFinite(r.value) || !Number.isFinite(prior.value) || r.qualifier || prior.qualifier) return null;
      return definition.unit === '%' || definition.unit === '天' ? r.value - prior.value : percentage(r.value, prior.value);
    }
    const textValue = (r) => `${r.qualifier || ''}${display(r.value / multiplier)}`;
    const dates = [...new Set(rows.map((r) => r.period))].sort();
    const first = dates[0], last = dates.at(-1);
    const stamps = [];
    if (first) {
      for (let year = Number(first.slice(0, 4)); year <= Number(last.slice(0, 4)); year++) {
        for (const ending of {annual: ['12-31'], half: ['06-30'], point: ['06-30', '12-31'], quarter: ['03-31','06-30','09-30','12-31']}[frequency.value]) {
          const p = `${year}-${ending}`;
          if (p >= first && p <= last) stamps.push(p);
        }
      }
    }
    figure($(`${topic}-plot`), selected.map((id) => ({name: names[id], x: stamps, y: stamps.map((p) => {
      const r = lookup.get(id + '/' + p);
      return r && Number.isFinite(r.value) ? growth ? change(r) : r.value / multiplier : null;
    })})), unit, {growth});
    const summary = selected.map((id) => {
      const r = rows.filter((p) => p.ticker === id && Number.isFinite(p.value)).sort((a,b) => a.period.localeCompare(b.period)).at(-1);
      const n = el('div', null, 'series-value');
      const value = r ? growth ? signed(change(r), unit) : textValue(r) + ' ' + unit : 'N/A';
      n.append(el('span', names[id], 'series-name'), el('strong', value, 'series-primary'),
        el('small', r ? `${periodLabel(r.period, r.period_kind)} · ${r.published || '发布日未披露'}` : '当前口径尚无记录'));
      return n;
    });
    $(`${topic}-summary`).replaceChildren(...summary);
    $(`${topic}-scope`).textContent = `${[...new Set(rows.map((r) => r.scope))].join(' ')}${growth && !alreadyGrowth ? ' 缺少同口径上年同期时显示 N/A。' : ''}`;
    const sorted = rows.filter((r) => Number.isFinite(r.value)).sort((a,b) => b.period.localeCompare(a.period));
    table($(`${topic}-table`), ['公司','统计期','披露值','同比变化','覆盖或口径','证据'], sorted.slice(0, 120).map((r) => {
      const proof = el('span');
      proof.append(link(r.source + (r.page ? '#page=' + r.page : ''), r.page ? `公告 PDF 第 ${r.page} 页` : '来源'));
      if (r.excerpt) proof.title = r.excerpt;
      return [names[r.ticker], periodLabel(r.period, r.period_kind), `${r.qualifier || ''}${display(r.value)} ${r.unit}`,
        signed(change(r), definition.unit === '天' ? ' 天' : definition.unit === '%' && !alreadyGrowth ? ' 个百分点' : '%'), r.scope, proof];
    }));
  }
  onMetric();
}

function registration(vbp) {
  const host = $('reg-controls');
  const group = select(host, '注册证目录', [['all','全部中选项目'], ...choices(vbp.supply.map((r) => r[1]))], 'all', render);
  const input = search(host, '查询检测项目、注册证或企业', render);
  const unique = new Map(vbp.supply.filter((r) => r[3]).map((r) => [r[3], r]));
  function render() {
    const query = input.value.trim().toLowerCase();
    const selected = [...unique.values()].filter((r) => (group.value === 'all' || r[1] === group.value) && r.slice(2, 8).join(' ').toLowerCase().includes(query));
    paginate($('reg-table'), $('reg-pages'), ['注册证编号','申报检测项目','注册证原名称','生产企业','注册属性','来源'],
      (r) => [r[3], r[2], r[4], r[7], r[3].includes('械注进') ? '进口注册' : r[3].includes('械注准') ? '境内注册' : '待核', link(vbp.supply_source.file, `附件第 ${r[12]} 行`)], selected);
  }
  render();
}

async function json(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path} HTTP ${r.status}`);
  return r.json();
}
async function start() {
  const [prices, vbp, operating, companies, financial, context, activity] = await Promise.all([
    json('public-data/service-prices.json'), json('public-data/reagent-vbp.json'), json('../update-center/operating-metrics.json'), json('companies.json'),
    json('../pharmacy/public-data/financials.standard.json'), json('public-data/industry-context.json'), json('../medical-services/activity.json'),
  ]);
  const ivd = operating.records.filter((r) => r.topic === 'ivd').concat(context.derived);
  const icl = operating.records.filter((r) => r.topic === 'icl');
  pricing(prices);
  procurement(vbp, prices);
  panel('ivd', ivd, companies.ivd, 'ivd_new_domestic', ['300832.SZ', '688575.SH']);
  panel('icl', icl.concat(financialSeries(financial, companies.icl)), companies.icl, 'icl_services_revenue', ['603882.SH', '300244.SZ', '301060.SZ']);
  registration(vbp);
  const current = activity.monthly.at(-1);
  const demand = current?.data?.all;
  table($('industry-table'), ['指标','统计期','数值','口径与覆盖','原始依据'], context.industry.concat([
    {name: '全国医疗卫生机构诊疗人次', value: demand?.visits, unit: '亿人次', period: current?.period, scope: '卫健委医疗服务需求代理指标', source: current?.source, tier: 1},
    {name: '全国医疗卫生机构出院人次', value: demand?.discharges, unit: '万人次', period: current?.period, scope: '卫健委医疗服务需求代理指标', source: current?.source, tier: 1},
  ]).map((r) => [r.name, r.period, `${display(r.value)} ${r.unit}`, r.scope, r.source ? link(r.source, `Tier ${r.tier}`) : '—']));
  $('research-status').textContent = `收费 ${prices.regions.length} 个地区 · 青海集采协议量 ${vbp.quantity_rows.toLocaleString('zh-CN')} 条原始明细 · 已核对公司特色数据 ${ivd.length + icl.length} 项次`;
  document.body.dataset.ready = 'true';
}
window.addEventListener('load', () => start().catch((err) => {
  $('research-status').textContent = '数据加载失败，请刷新后重试。';
  console.error(err);
}), {once:true});
