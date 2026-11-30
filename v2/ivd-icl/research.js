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
  const grade = select(controls, '公布价格口径', selectedGrade.map((g, i) => [String(i), g]), '0', render);
  const group = select(controls, '检验类别', [], '', render);
  const needle = search(controls, '搜索收费项目', render);
  const mode = select(controls, '项目范围', [['all', '全部收费项目'], ['matched', '仅已核对新旧收费']], 'all', render);
  function render() {
    const r = prices.regions.find((row) => row.id === region.value);
    options(grade, (r.basis || selectedGrade).flatMap((g, i) => g ? [[String(i), g]] : []));
    const tier = Number(grade.value);
    options(group, [['all', '全部类别'], ...choices(r.records.map((row) => row.group))]);
    const all = r.records.filter((row) => (group.value === 'all' || group.value === row.group) &&
      (row.item + row.code).toLowerCase().includes(needle.value.trim().toLowerCase()));
    const matched = all.filter((row) => row.prior && Number.isFinite(percentage(row.prices[tier], row.prior.prices[tier])));
    const caption = el('p', `${r.province} · ${r.status} · ${r.published} 公布${r.effective ? ` · ${r.effective} 起执行` : ' · 执行日期未定'} · Tier ${r.tier || 1} · `, 'chart-note');
    caption.append(link(r.source, '政策原文'), ' · ', link(r.file, '收费附件'));
    if (r.retired) caption.append(' · ', link(r.retired.file, '停用旧项目附件'));
    $('price-summary').replaceChildren(caption);
    const originalRows = (row) => {
      const cell = el('span');
      cell.append(link(r.file + (row.page ? '#page=' + row.page : ''), '新 ' + (row.page ? '第'+row.page+'页' : '第'+row.row+'行')));
      cell.title = [row.terms, row.surcharge, row.extension].filter(Boolean).join(' · ');
      if (row.prior) cell.append(' ／ ', link(r.retired.file, '旧 ' + row.prior.row));
      return cell;
    };
    paginate($('price-table'), $('price-pages'), ['项目编码', '项目／类别', '计价单位', '原指导价（元）', '新指导价（元）', '变化', '加收／扩展与支付', '附件定位'],
      (row) => [row.code, `${row.item} · ${row.group}`, row.prior && row.prior.unit !== row.unit ? row.prior.unit + ' → ' + row.unit : row.unit,
        display(row.prior?.prices[tier]), row.price_text?.[tier] || display(row.prices[tier]),
        row.prior ? signed(percentage(row.prices[tier], row.prior.prices[tier])) : '—', [row.surcharge && '加收 '+row.surcharge, row.extension && '扩展 '+row.extension, row.payment && '原表支付 '+row.payment].filter(Boolean).join(' · ') || '—',
        originalRows(row)], mode.value === 'matched' ? matched : all);
  }
  render();
}

const coreGroups = ['甲状腺功能','性激素','传染病','肿瘤标志物','心肌标志物','炎症指标','糖代谢'];
const money = (v) => Number.isFinite(v) ? display(v) : 'N/A';
const percentCell = (value, suffix = '') => {
  const node = el('span', Number.isFinite(value) ? signed(value) + suffix : 'N/A');
  if (Number.isFinite(value) && value !== 0) node.dataset.direction = value > 0 ? 'up' : 'down';
  return node;
};

function crossProvince(prices) {
  const host = $('cross-price-controls');
  const category = select(host, '跨省比较检验类别', choices(coreGroups), '甲状腺功能', render);
  const measure = select(host, '跨省比较指标', [['price','新收费（元）'],['change','新旧变化（%）']], 'price', render);
  const basis = select(host, '跨省价格口径', [['all','各地公布首列（院级／省直见表头）'],['grade','仅明确三级医院']], 'all', render);
  const rowsByRegion = new Map(prices.regions.map((r) => [r.id, new Map(r.records.map((p) => [p.code, p]))]));
  function render() {
    const visible = prices.regions.filter((r) => basis.value === 'all' || r.basis?.[0] === '三级');
    const coded = new Map();
    visible.forEach((r) => r.records.filter((p) => p.group === category.value && /^\d{15}$/.test(p.code)).forEach((p) => coded.set(p.code,p)));
    const codes = [...coded.values()].filter((p) => measure.value === 'price' || visible.some((r) => rowsByRegion.get(r.id).get(p.code)?.prior));
    const headings = ['项目／目录单位', ...visible.map((r) => `${r.province} · ${r.basis[0]}${r.effective ? '' : '（拟）'}`)];
    paginate($('cross-prices'), $('cross-pages'), headings, (p) => [p.item + ' · ' + p.unit, ...visible.map((r) => {
      const record = rowsByRegion.get(r.id).get(p.code);
      if (!record || record.unit !== p.unit) return 'N/A';
      const v = record.prices[0];
      if (measure.value === 'change') return percentCell(percentage(v, record.prior?.prices[0]));
      return Number.isFinite(v) ? link(r.file+(record.page ? '#page='+record.page : ''), money(v)) : 'N/A';
    })], codes);
    const counts = visible.map((r) => [r, r.records.filter((p) => p.prior && p.group && Number.isFinite(percentage(p.prices[0],p.prior.prices[0])))]);
    table($('price-heat'), ['地区 · 口径', ...coreGroups], counts.map(([r, pairs]) => [
      `${r.province} · ${r.basis[0]}`, ...coreGroups.map((group) => {
        const points = pairs.filter((p) => p.group === group);
        return points.length ? percentCell(points.reduce((s,p) => s+percentage(p.prices[0],p.prior.prices[0]),0) / points.length, ` · ${points.length}项`) : 'N/A';
      })
    ]), 'ivd-matrix');
    $('price-heat-note').textContent = '各地区只对原件可核对的单位与单项收费计算变化，类别格为已核对项目的等权平均。各地医院等级及拟价状态见表头。';
  }
  render();
  table($('province-matrix'), ['地区','政策状态','最新公布','新价项目','旧价附件','映射附件或已配对','已核对配对','生效日','政策与附件'], prices.coverage.map((r) => {
    const source = el('span');
    source.append(link(r.portal,'医保局'));
    if (r.source) source.append(' · ',link(r.source,`政策 · Tier ${r.tier}`));
    if (r.file) source.append(' · ',link(r.file,'附件'));
    const inForce = r.effective && r.effective <= new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
    return [r.province, inForce ? '已正式执行' : r.status, r.published || '—', r.prices ?? '—',
      r.old ? '已取得' : '—', r.mapping ? '已取得' : '—', r.pairs ?? '—', r.effective || '—', source];
  }));
}

function baskets(prices) {
  const selected = select($('basket-controls'), '固定检验组合', prices.baskets.map((b, i) => [String(i),b.label]), '0', render);
  function render() {
    const basket = prices.baskets[Number(selected.value)];
    $('basket-scope').textContent = `${basket.definition}。联检场景须同一样本、同次检验操作。分开检测只按单项相加。价格不含验前服务、未核实加减收、除外耗材及医保报销比例。`;
    table($('basket-table'), ['地区及口径','分别检测（元）','同次联检（元）','旧费同口径（元）','联检新旧变化','计价证据'], prices.regions.map((r) => {
      const byCode = new Map(r.records.map((p) => [p.code,p]));
      const current = basket.lines.map(([code,n]) => [byCode.get(code),n]);
      const complete = current.every(([line,n]) => Number.isFinite(line?.prices[0]) && ['项','次'].includes(line.unit) && (n === 1 || line.unit === '项'));
      const sum = complete ? current.reduce((total,[line,n]) => total + n * line.prices[0],0) : null;
      const count = basket.lines.reduce((total,[,n]) => total+n,0);
      const rate = r.multiplex?.find(([limit]) => limit === null || count <= limit)?.[1];
      const multiplex = complete && rate ? sum * rate : null;
      const evidence = el('span', r.basket_citation || '联检折扣未取得原件');
      evidence.append(' · ',link(r.file,'价表'));
      evidence.title = current.map(([line,n]) => line ? `${line.item} × ${n}${line.terms ? ' · '+line.terms : ''}` : '缺少匹配项').join('\n');
      return [`${r.province} · ${r.basis[0]}`,money(sum),money(multiplex),'N/A','N/A',evidence];
    }));
  }
  render();
}

function coverage(topic, records, names) {
  const metrics = [...new Map(records.map((r) => [r.metric,r.label]))].sort((a,b) => a[1].localeCompare(b[1], 'zh'));
  const ids = Object.keys(names);
  const values = new Map();
  for (const r of records) {
    const k = r.metric+'/'+r.ticker;
    if (!values.has(k)) values.set(k,new Set());
    if (Number.isFinite(r.value)) values.get(k).add(periodLabel(r.period, r.period_kind));
  }
  table($(`${topic}-coverage`), ['指标', ...ids.map((t) => names[t])], metrics.map(([metric,label]) => [
    label, ...ids.map((id) => [...(values.get(metric+'/'+id) || [])].sort().join(' · ') || '—')
  ]));
}

function procurement(vbp, prices, history) {
  const controls = $('vbp-controls');
  const round = select(controls, '集采轮次', history.rounds.map((r) => [r.id,r.name]), 'ah28', render);
  const loading = new Map();
  const detail = $('vbp-contracts').closest('details');
  detail.addEventListener('toggle', render);
  const group = select(controls, '集采项目组', [], '', render);
  const test = select(controls, '协议量比较项目', [], '', render);
  const basis = select(controls, '协议量分类', [['brand','按企业集团'],['registration','按注册属性']], 'brand', render);
  const needle = search(controls, '搜索注册证、企业或产品', render);
  function render() {
    const report = history.rounds.find((r) => r.id === round.value);
    const external = (detail.open ? ['supply','contracts'] : ['supply']).filter((k) => !report[k] && report[k+'_parts']);
    for (const field of external) {
      const resource = report.id+'/'+field;
      if (loading.has(resource)) continue;
      $('vbp-caption').textContent = '正在加载该轮次原始清单…';
      const load = Promise.all(report[field+'_parts'].map((name) => json('public-data/'+name)));
      loading.set(resource, load);
      load.then((chunks) => {
        report[field] = chunks.flat();
        if (round.value === report.id) render();
      }).catch(() => {
        loading.delete(resource);
        if (round.value === report.id) {
          (field === 'contracts' ? $('vbp-contracts') : $('vbp-caption')).textContent = '当前轮次附件读取失败，可重新选择轮次。';
        }
      });
    }
    const supply = report.existing_supply ? vbp.supply : report.supply;
    if (!supply) return;
    const contractCount = report.contracts?.length ?? report.contract_count ?? (report.existing_supply ? vbp.quantity_rows : 0);
    options(group, choices(supply.map((r) => r[1])), group.value || (report.existing_supply ? '甲状腺功能检测' : ''));
    const candidates = (report.totals || []).filter((r) => r.group === group.value);
    options(test, candidates.length ? choices(candidates.map((r) => r.item)) : [['','暂无经复核的可加总单位']]);
    test.disabled = !candidates.length;
    const compare = candidates.find((r) => r.item === test.value);
    const totals = new Map();
    compare?.rows.forEach((r) => {
      const k = basis.value === 'brand' ? r[0] : r[1];
      totals.set(k,(totals.get(k) || 0) + r[2]);
    });
    const sum = [...totals.values()].reduce((a,b) => a+b,0);
    figure($('vbp-chart'), [...totals].map(([name,n]) => ({name,x:[compare.item],y:[sum ? n/sum*100 : null]})), '%', {bars:true});
    const cap = $('vbp-caption');
    cap.replaceChildren(`${report.scope} · ${contractCount.toLocaleString('zh-CN')} 条原始协议明细 · ${report.basis ? '同一检测项目按人份汇总' : '原件未确认可加总协议量单位'} · `,link(report.file.file,'原始附件'), ' · ',link(report.file.source,'执行通知'));
    const query = needle.value.trim().toLowerCase();
    const matches = (fields) => fields.join(' ').toLowerCase().includes(query);
    const priceFile = report.existing_supply ? vbp.supply_source.file : report.file.file;
    const mark = report.locator || '行';
    paginate($('vbp-table'), $('vbp-pages'), ['检验项目','注册证','生产企业','包装／分组','供应价（元／包装）','单位测试价（元）','来源'],
      (r) => [r[2],r[3],r[7],r[5]+' · '+r[9],display(r[10]),display(r[11]),link(priceFile + (mark === '页' ? '#page='+r[12] : ''), `附件第 ${r[12]} ${mark}`)],
      supply.filter((r) => r[1]===group.value && matches([r[2],r[3],r[4],r[7]])));
    if (!detail.open) return;
    if (!report.contracts && report.contracts_parts) {
      $('vbp-contracts').textContent = '正在加载机构原始明细…';
      return;
    }
    const contractRows = (report.contracts || []).filter((r) => r[6]===group.value && (!test.value || test.value===r[7]) && matches(r));
    paginate($('vbp-contracts'), $('vbp-contract-pages'), ['机构','检测小项','企业集团／生产企业','注册证','包装','需求','协议','勾稽','依据'],
      (r) => [r[11],r[7],r[8]+'／'+r[5],r[1],r[4],display(r[13]),display(r[14]),r[24]||'—',link(report.file.file,`第 ${r[15]} 行`)], contractRows);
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
  dso: ['集团 DSO · TTM 方法 C', '天'], cfo: ['集团经营现金流', '元'], capex: ['集团资本开支（单季）','元'], fcf: ['集团自由现金流', '元'],
};
function financialSeries(ledger, issuers) {
  return ledger.records.filter((row) => Object.hasOwn(issuers, row.ticker)).flatMap((r) => {
    const base = {ticker: r.ticker, period: r.period, period_kind: 'quarter', source: r.filing?.document_url || r.source, published: r.filing?.announced};
    const flows = r.quarter || {};
    return [
      {...base, metric: 'dso', value: r.ttm?.dso, scope: '集团 TTM 扩展应收口径，五季度加权余额。'},
      {...base, metric: 'cfo', value: flows.operating_cash_flow, scope: '集团单季度经营活动现金净流量。'},
      {...base, metric: 'capex', value: flows.capex, scope: '集团单季度购建长期资产支付的现金。'},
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
  const mode = select(host, topic.toUpperCase() + ' 图表显示', [['yoy','可比同比'],['raw','绝对值']], 'yoy', render);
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
      if (r.ticker === '300760.SZ' && metric.value.startsWith('ivd_segment') && prior && prior.scope !== r.scope) return null;
      if (!prior || !Number.isFinite(r.value) || !Number.isFinite(prior.value) || r.qualifier || prior.qualifier) return null;
      return definition.unit === '%' || definition.unit === '天' ? r.value - prior.value : percentage(r.value, prior.value);
    }
    const textValue = (r) => `${r.qualifier || ''}${display(r.value / multiplier)}`;
    const dates = [...new Set(rows.map((r) => r.period))].sort();
    const first = dates[0], last = dates.at(-1);
    const stamps = [];
    if (first) {
      for (let year = Number(first.slice(0, 4)); year <= Number(last.slice(0, 4)); year++) {
        const pointEndings = [...new Set(['06-30','12-31',...dates.map((date) => date.slice(5))])].sort();
        for (const ending of {annual: ['12-31'], half: ['06-30'], point: pointEndings, quarter: ['03-31','06-30','09-30','12-31']}[frequency.value]) {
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
  const endpoint = new URL(path, document.baseURI);
  let failure;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) endpoint.searchParams.set('retry', attempt);
    try {
      const r = await fetch(endpoint, {signal: AbortSignal.timeout(15000)});
      if (!r.ok) throw new Error(`${path} HTTP ${r.status}`);
      return await r.json();
    } catch (err) {
      failure = err;
    }
  }
  throw failure;
}
async function start() {
  const [prices, vbp, operating, companies, financial, context, activity, vbpHistory] = await Promise.all([
    json('public-data/service-prices.json'), json('public-data/reagent-vbp.json'), json('../update-center/operating-metrics.json'), json('companies.json'),
    json('../pharmacy/public-data/financials.standard.json'), json('public-data/industry-context.json'), json('../medical-services/activity.json'), json('public-data/reagent-vbp-history.json'),
  ]);
  const ivd = operating.records.filter((r) => r.topic === 'ivd').concat(context.derived);
  const icl = operating.records.filter((r) => r.topic === 'icl');
  pricing(prices);
  crossProvince(prices);
  baskets(prices);
  procurement(vbp, prices, vbpHistory);
  panel('ivd', ivd, companies.ivd, 'ivd_new_domestic', ['300832.SZ', '688575.SH']);
  panel('icl', icl.concat(financialSeries(financial, companies.icl)), companies.icl, 'icl_services_revenue', ['603882.SH', '300244.SZ', '301060.SZ']);
  coverage('ivd', ivd, companies.ivd);
  coverage('icl', icl, companies.icl);
  registration(vbp);
  const current = activity.monthly.at(-1);
  const demand = current?.data?.all;
  table($('industry-table'), ['指标','统计期','数值','口径与覆盖','原始依据'], context.industry.concat([
    {name: '全国医疗卫生机构诊疗人次', value: demand?.visits, unit: '亿人次', period: current?.period, scope: '卫健委医疗服务需求代理指标', source: current?.source, tier: 1},
    {name: '全国医疗卫生机构出院人次', value: demand?.discharges, unit: '万人次', period: current?.period, scope: '卫健委医疗服务需求代理指标', source: current?.source, tier: 1},
  ]).map((r) => [r.name, r.period, `${display(r.value)} ${r.unit}`, r.scope, r.source ? link(r.source, `Tier ${r.tier}`) : '—']));
  $('research-status').textContent = `收费 ${prices.regions.length} 个地区入库 · ${prices.coverage.length} 个省级地区政策追踪 · ${vbpHistory.rounds.length} 个集采轮次原表 · 已核对公司特色数据 ${ivd.length + icl.length} 项次`;
  document.body.dataset.ready = 'true';
}
window.addEventListener('load', () => start().catch((err) => {
  $('research-status').textContent = '数据加载失败，请刷新后重试。';
  console.error(err);
}), {once:true});
