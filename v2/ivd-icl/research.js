import {plotly as loadPlotly} from '../assets/research-topic.js';
import {palette,plotFont,stroke,valueAxis,dateAxis} from '../assets/chart-reading.js';
import {basketPrice, combinationPrice, fixedCommon, operatingChange, policyStatus, tariffKey} from './comparability.js';
import {downloadControl, exportCsv, plotControl} from '../assets/research-export.js';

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
  if (!node.data) node.replaceChildren();
  plotly.react(node, series.map((s, i) => ({...s, type: bars ? 'bar' : 'scatter', ...(bars ? {marker:{color:palette[i%palette.length]}} : stroke(s.y,palette[i%palette.length],node.clientWidth)),
    hovertemplate: `%{x}<br>%{y:,.2f} ${unit}<extra>%{fullData.name}</extra>`})), {
    barmode: 'stack', height: node.clientHeight, margin: {l: 62, r: 17, t: 12, b: 53},
    font:plotFont,hovermode:bars?'closest':'x',
    showlegend: series.length > 1, legend: {orientation: 'h'},
    yaxis:{...valueAxis(unit,growth||bars),title:unit},
    xaxis:bars?{automargin:true,type:'category'}:dateAxis(node,series.flatMap(s=>s.x.filter((d,i)=>Number.isFinite(s.y[i])))),
    paper_bgcolor: '#fff', plot_bgcolor: '#fff',
  }, {responsive: true, displayModeBar: false});
}
const percentage = (updated, before) => Number.isFinite(updated) && Number.isFinite(before) && before > 0 ? (updated / before - 1) * 100 : null;
const periodLabel = (date, mode) => mode === '9m' ? date.slice(0,4)+' 9M' : mode === 'quarter_estimate' ? date.slice(0,4)+' Q3（估算）' : `${date.slice(0, 4)}${date.endsWith('06-30') && mode !== 'quarter' ? 'H1' : date.endsWith('12-31') && mode !== 'quarter' ? 'FY' : date.slice(4)}`;
const selectedGrade = ['三级', '二级', '一级'];

function attachments(region) {
  const host = $('tariff-annexes');
  host.replaceChildren();
  for (const [key, label] of [['mapping','映射'],['retired','取消清单']]) {
    const file = region?.[key];
    if (!file?.asset) continue;
    const button = el('button', label+' CSV（'+file.rows+' 行）');
    button.type = 'button';
    button.className = 'control-button';
    button.onclick = async () => {
      button.disabled = true;
      try {
        const rows = await json('public-data/'+file.asset);
        if (rows.length !== file.rows) throw Error('附件行数不符');
        exportCsv(region.id+'-'+key+'.csv', rows.map(row => ({
          province:region.province,revision:region.id,quality:stateOf(region)[1],period:region.published,
          effective:region.effective,...row,source:file.file,sha256:file.sha256
        })));
      } catch {
        button.textContent = label+'读取失败，点击重试';
      } finally { button.disabled = false; }
    };
    host.append(button);
  }
}

const schedules = prices => [...prices.regions,...(prices.history || [])];
const revisionLabel = r => [r.province, r.published, stateOf(r)[1]].join(' · ');
// The historical method file and prior basket are independent optional sources.
const methodStatus = r => r.methodRows ? 'ready' :
  ['hn-202612','ln-202610'].includes(r.id) ? $('method-status').dataset.state || 'loading' : '';
// Remove floating point noise only from calculated combination fees in downloads.
const feeCSV = value => Number.isFinite(value) ? Number(value.toFixed(10)) : null;
function reference(r, row, grade) {
  if (grade!==0 || !row?.legacy) return '';
  const ln=r.id==='ln-202610';
  const warning=r.id==='jx-202612'?'在昌省直医院，旧价按方法和范围分列。':ln?'辽宁历史最高限价，按分析物关联，非官方新旧映射。':'旧一类在长部省属，限原方法和范围。';
  return warning+'未核实执行衔接，不计算降幅。'+row.legacy.map(x=>
    [x.code+(x.suffix?' / '+x.suffix:''),x.item,x.price+' 元/'+x.unit,x.terms,
     r.id==='hn-202612'&&x.terms==='化学发光法加收200%'?'满足条件时按基价 × 3 推算 '+(x.price*3)+' 元/'+x.unit+'（非实收）':'',
     x.review,x.scope,x.excluded&&'除外 '+x.excluded,x.document,ln?'历史限价 PDF 第 '+x.page+' 页':'映射 '+x.mapping_row+' 行 / 废止 '+x.retired_row+' 行'].filter(Boolean).join(' · ')).join(' / ');
}
function pricing(prices) {
  const controls = $('price-controls');
  const versions = schedules(prices);
  const region = select(controls, '地区与状态', versions.map(r=>[r.id,revisionLabel(r)]),
    new URLSearchParams(location.search).get('tariff') || prices.regions[0].id, render);
  const grade = select(controls, '公布价格口径', selectedGrade.map((g, i) => [String(i), g]), '0', render);
  const group = select(controls, '检验类别', [], '', render);
  const needle = search(controls, '搜索收费项目', render);
  const code = new URLSearchParams(location.search).get('code');
  if (/^\d{15}$/.test(code)) {
    needle.value = code;
    $('price-table').closest('details').open = true;
  }
  const mode = select(controls, '项目范围', [['all', '全部收费项目'], ['matched', '仅已核对新旧收费']], 'all', render);
  let token=0;
  async function render() {
    const mine=++token;
    const state = $('policy-status').value;
    options(region, versions.filter(r => state==='all' || stateOf(r)[0]===state).map(r => [r.id, revisionLabel(r)]));
    const meta=versions.find(row => row.id===region.value);
    $('price-table').removeAttribute('data-revision');
    if(meta && !meta.detail){
      for(const id of ['price-download','tariff-annexes','price-table','price-pages']) $(id).replaceChildren();
      $('price-summary').textContent=meta.province+' · 正在读取价表…';
      try {
        const detail=await json('public-data/'+meta.asset);
        if(!Array.isArray(detail)||!detail.length)throw Error('价表为空');
        meta.detail=detail;
        if(meta.methodRows) addMethods(meta,detail);
      } catch {
        if(mine===token)moduleError($('price-summary'),meta.province+'价表',render);
        return;
      }
      if(mine!==token)return;
    }
    const r=meta && {...meta,records:meta.detail};
    attachments(r);
    if (!r) {
      $('price-summary').textContent = '该状态暂无已核价表。政策原件见地区覆盖表。';
      $('price-table').replaceChildren();
      $('price-pages').replaceChildren();
      $('price-download').replaceChildren();
      return;
    }
    options(grade, (r.basis || selectedGrade).flatMap((g, i) => g ? [[String(i), g]] : []));
    const tier = Number(grade.value);
    options(group, [['all', '全部类别'], ...choices(r.records.map((row) => row.group))]);
    const all = r.records.filter((row) => (group.value === 'all' || group.value === row.group) &&
      (row.item + row.code).toLowerCase().includes(needle.value.trim().toLowerCase()));
    const matched = all.filter((row) => row.prior && Number.isFinite(percentage(row.prices[tier], row.prior.prices[tier])));
    const caption = el('p', `${r.province} · ${stateOf(r)[1]} · ${r.published} 公布 · ${r.id}${r.effective ? ` · ${r.effective} 起执行` : ' · 执行日期未定'} · Tier ${r.tier || 1} · `, 'chart-note');
    caption.append(link(r.source, '政策原文'), ' · ', link(r.file, '收费附件'));
    if (r.mapping?.file) caption.append(' · ', link(r.mapping.file, '映射原件'));
    if (r.retired) caption.append(' · ', link(r.retired.file, r.supersedes ? '取消清单原件' : '停用旧项目附件'));
    if (r.id==='jx-202612') caption.append(' · 仅在昌省直医院价格，各市另定。原项目名称、编码可过渡结算至 2027-02-28。参考映射不可直接用于降幅。');
    else if (r.supersedes) caption.append(' · '+r.document+'。参考映射可为多对多，取消清单含分类行，不据此推算旧价。');
    if (prices.history?.includes(meta)) caption.append(' · 历史版本，已发布正式通知。');
    if (r.province==='江苏') caption.append(' · 拟价不分院级。普通套餐按单项计费，同一份样本、一次操作的联检才可折算。');
    if (r.province==='山西') caption.append(' · 反馈截至 2026-12-22。六种原表口径，未定项留空，不作零价。');
    if (r.province==='湖南') caption.append(' · 在长部省属医疗机构与价格基准分列，减收项按原表符号展示。');
    const count=all.reduce((n,row)=>n+(tier===0&&row.legacy?row.legacy.length:0),0);
    if(count)caption.append(' 单列 '+count+' 条历史方法/范围依据，不计入可比降幅。');
    $('price-summary').replaceChildren(caption);
    const originalRows = (row) => {
      const cell = el('span');
      cell.append(link(r.file + (row.page ? '#page=' + row.page : ''), '新 ' + (row.page ? '第'+row.page+'页' : '第'+row.row+'行')));
      cell.title = [row.terms, row.surcharge, row.extension].filter(Boolean).join(' · ');
      if (reference(r,row,tier)&&r.id==='ln-202610') cell.append(' ／ ',link(r.methodFile+'#page='+row.legacy[0].page,'历史限价'),el('div',reference(r,row,tier)));
      else if (reference(r,row,tier)) cell.append(' ／ ',link(r.mapping.file,'旧项映射'), ' · ',link(r.retired.file,'废止表'),el('div',reference(r,row,tier)));
      if (row.prior) cell.append(' ／ ', link(r.retired.file, '旧 ' + row.prior.row));
      return cell;
    };
    $('price-table').dataset.revision=r.id;
    const selection = mode.value === 'matched' ? matched : all;
    downloadControl($('price-download'), 'ivd-service-prices.csv', () => selection.map((row) => ({province:r.province, period:r.published, effective:r.effective, grade:r.basis[tier], quality:stateOf(r)[1], tier:r.tier || 1, code:row.code, item:row.item, unit:row.unit, currency:'CNY', old:row.prior?.prices[tier], value:row.prices[tier], change_pct:percentage(row.prices[tier],row.prior?.prices[tier]), source:r.file, sheet:r.sheet, row:row.row, page:row.page, revision:r.id, transition_end:r.transition_end, price_text:row.price_text?.[tier], category:row.kind, terms:row.terms, payment:row.payment, policy:r.source, sha256:r.sha256, old_reference:reference(r,row,tier), evidence_status:row.legacy?.map(x=>x.review).filter(Boolean).join(' / '), method_status:methodStatus(r), method_source:r.methodFile, method_sha256:r.methodHash, mapping_sha256:r.mapping?.sha256, mapping_url:r.mapping?.file, retired_url:r.retired?.file})));
    paginate($('price-table'), $('price-pages'), ['项目编码', '项目／类别', '计价单位', '原指导价（元）', '新指导价（元）', '变化', '加收／扩展与支付', '附件定位'],
      (row) => [row.code, `${row.item} · ${row.group}`, row.prior && row.prior.unit !== row.unit ? row.prior.unit + ' → ' + row.unit : row.unit,
        display(row.prior?.prices[tier]), row.price_text?.[tier] || display(row.prices[tier]),
        row.prior ? signed(percentage(row.prices[tier], row.prior.prices[tier])) : '—', [row.surcharge && '加收 '+row.surcharge, row.extension && '扩展 '+row.extension, row.payment && '原表支付 '+row.payment].filter(Boolean).join(' · ') || '—',
        originalRows(row)], selection);
  }
  $('policy-status').addEventListener('change', render);
  region.refresh=render;
  region.ready=render();
  return region;
}

const coreGroups = ['甲状腺功能','性激素','传染病','肿瘤标志物','心肌标志物','炎症指标','糖代谢'];
const money = (v) => Number.isFinite(v) ? display(v) : 'N/A';
const shanghaiToday = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
const stateOf = r => policyStatus(r, shanghaiToday());
// Compare one schedule per province. Only substitute a superseded draft on explicit selection.
function comparisonRows(prices, state, selected) {
  const archived = prices.history?.find(r => r.id === selected);
  return prices.regions.map(r => archived && r.supersedes === archived.id ? archived : r)
    .filter(r => state==='all' || stateOf(r)[0]===state);
}
function defaultBasis(prices, selection) {
  const r = schedules(prices).find(r=>r.id===selection.value);
  return r && !r.basis.includes('三级') ? 'first' : '三级';
}
const percentCell = (value, suffix = '') => {
  const node = el('span', Number.isFinite(value) ? signed(value) + suffix : 'N/A');
  if (Number.isFinite(value) && value !== 0) node.dataset.direction = value > 0 ? 'up' : 'down';
  return node;
};
const byCode = (records) => new Map(records.map((r) => [r.code, r]));

function crossProvince(prices, selection) {
  const host = $('cross-price-controls');
  const category = select(host, '跨省比较检验类别', choices(coreGroups), '甲状腺功能', render);
  const measure = select(host, '跨省比较指标', [['price','新收费（元）'],['change','新旧变化（%）']], 'price', render);
  const basis = select(host, '跨省价格口径', [['三级','同为三级医院'], ['二级','同为二级医院'], ['一级','同为一级医院'], ['一级及以下','同为一级及以下'], ['first','各地公布首列（含统一拟价）']], defaultBasis(prices,selection), render);
  const sample = select(host, '跨省项目样本', [['union','各地可比项目'],['common','固定共同项目']], 'union', render);
  const rowsByRegion = new Map(schedules(prices).map((r) => [r.id, new Map(r.records.filter((p) => /^\d{15}$/.test(p.code)).map((p) => [tariffKey(p), p]))]));
  const status = $('policy-status');
  function render() {
    const selected = comparisonRows(prices,status.value,selection.value);
    const visible = selected.map((r) => ({r, grade: basis.value === 'first' ? 0 : r.basis.indexOf(basis.value)})).filter((x) => x.grade >= 0);
    const subset = (v, group, changes) => new Map([...rowsByRegion.get(v.r.id)].filter(([,p]) => p.group === group &&
      Number.isFinite(changes ? percentage(p.prices[v.grade], p.prior?.prices[v.grade]) : p.prices[v.grade])));
    const priceSets = visible.map((v) => subset(v, category.value, measure.value === 'change'));
    const catalog = new Map(priceSets.flatMap((x) => [...x]));
    const selectedKeys = sample.value === 'common' ? fixedCommon(priceSets) : [...catalog.keys()];
    const caption = (r, grade) => revisionLabel(r)+' · '+r.basis[grade];
    paginate($('cross-prices'), $('cross-pages'), ['项目／目录单位', ...visible.map(({r,grade}) => caption(r,grade))], (key) => {
      const p = catalog.get(key);
      return [p.item + ' · ' + p.unit, ...visible.map(({r,grade}, i) => {
        const record = priceSets[i].get(key);
        if (!record) return 'N/A';
        return measure.value === 'change' ? percentCell(percentage(record.prices[grade], record.prior.prices[grade])) :
          link(r.file + (record.page ? '#page=' + record.page : ''), money(record.prices[grade]));
      })];
    }, selectedKeys);
    const groups = coreGroups.map((group) => visible.map((v) => subset(v, group, true)));
    const common = groups.map(fixedCommon);
    const average = (m, keys, grade) => keys.length ? keys.reduce((sum,k) => {
      const p = m.get(k);
      return sum + percentage(p.prices[grade],p.prior.prices[grade]);
    },0) / keys.length : null;
    const heat = (mount, comparable) => table($(mount), ['地区 · 口径', ...coreGroups], visible.map(({r,grade}, i) => [
      caption(r,grade), ...groups.map((m, j) => {
        const keys = comparable ? common[j] : [...m[i].keys()];
        return percentCell(average(m[i],keys,grade), ` · ${keys.length}项`);
      }),
    ]), 'ivd-matrix');
    heat('price-heat', false);
    heat('price-common-heat', true);
    $('price-heat-note').textContent = `当前纳入 ${visible.length} 个地区。固定共同样本要求至少两个地区，并逐项核对编码、名称、计量单位和有明确限制的检测方法。草案表示拟议变化。`;
    downloadControl($('cross-download'), 'ivd-cross-prices.csv', () => selectedKeys.flatMap((key) => visible.flatMap(({r,grade},i) => {
      const p = priceSets[i].get(key);
      return p ? [{province:r.province, period:r.published, effective:r.effective, quality:stateOf(r)[1], grade:r.basis[grade],
        code:p.code, item:p.item, unit:p.unit, currency:'CNY', old:p.prior?.prices?.[grade], value:p.prices[grade],
        change_pct:percentage(p.prices[grade], p.prior?.prices?.[grade]), old_reference:reference(r,p,grade), method_status:methodStatus(r), method_source:r.methodFile, method_sha256:r.methodHash, mapping_sha256:r.mapping?.sha256, mapping_url:r.mapping?.file, retired_url:r.retired?.file, source:r.file, revision:r.id}] : [];
    })));
    table($('province-matrix'), ['地区','政策状态','最新公布','新价项目','旧价附件','映射附件或已配对','已核对配对','生效日','政策与附件'], prices.coverage.filter((r) => status.value === 'all' ||
      (status.value === 'missing' ? !r.file : stateOf(r)[0] === status.value)).map((r) => {
      const source = el('span');
      source.append(link(r.portal,'医保局'));
      if (r.source) source.append(' · ',link(r.source,r.lead?'待核线索':`政策 · Tier ${r.tier}`));
      if (r.file) source.append(' · ',link(r.file,'附件'));
      return [r.province, r.file ? stateOf(r)[1] : `${r.status || '尚未发现'} · 未取得附件`, r.published || '—', r.prices ?? '—',
        r.old ? '已取得' : '—', r.mapping ? '已取得' : '—', r.pairs ?? '—', r.effective || '—', source];
    }));
  }
  for (const control of [selection, status]) {
    control.addEventListener('change', () => { basis.value=defaultBasis(prices,selection); render(); });
  }
  render();
}

function baskets(prices, historical, selection) {
  const host = $('basket-controls');
  const selected = select(host, '固定检验组合', prices.baskets.map((b, i) => [String(i),b.label]), '0', render);
  const hospital = select(host, '组合医院等级', [['三级','三级'],['二级','二级'],['一级','一级'],['一级及以下','一级及以下'],['first','各地公布首列（含统一拟价）']], defaultBasis(prices,selection), render);
  const status = $('policy-status');
  function scenario(r,basket,raw,joint) {
    if(!r.thyroid_reference||basket.label!=='甲功五项'||!Number.isFinite(raw)||!Number.isFinite(joint))return '';
    const old=r.thyroid_reference.sum;
    return '条件情景估算 · 若旧化学发光单项合计 '+old+' 元仍有效且同范围，分别检测差 '+signed(percentage(raw,old))+
      '，符合条件的联检相对旧单项合计差 '+signed(percentage(joint,old))+'。旧执行价和联检规则待核，非实际降幅。';
  }
  function render() {
    const basket = prices.baskets[Number(selected.value)];
    const count = basket.lines.reduce((total,[,n]) => total+n,0);
    $('basket-scope').textContent = `${basket.definition}。分别检测按单项计费。联检仅限利用联检试剂或平台对同一份样本一次操作检测多个指标。普通套餐不自动折价。联检列为政策条件下的数学假设，未核实整组注册产品、样本类型、方法及同批操作，不代表医院实际可收费。价格不含额外加收、除外耗材或医保报销。`;
    const rows = comparisonRows(prices,status.value,selection.value).flatMap((r) => {
      const grade = hospital.value === 'first' ? 0 : r.basis.indexOf(hospital.value);
      if (grade < 0) return [];
      const old = historical[r.id];
      const current = byCode(r.records);
      const allPrior = byCode(old?.records || []);
      const raw = basketPrice(basket.lines,current,grade);
      const rawPrior = basketPrice(basket.lines,allPrior,grade);
      const joint = count>1 ? combinationPrice(raw, count, r.multiplex) : null;
      const jointPrior = count===1 ? null : old?.packages?.[basket.label]?.prices?.[grade] ?? combinationPrice(rawPrior, count, old?.multiplex);
      return [{r, grade, old, current, raw, rawPrior, joint, jointPrior}];
    });
    table($('basket-table'), ['地区及口径','分别检测新费（元）','同次联检新费（元）','分别检测旧费（元）','分别检测新旧变化','同次联检旧费（元）','联检新旧变化','计价证据'], rows.map(({r,grade,old,current,raw,rawPrior,joint,jointPrior}) => {
      const evidence = el('span', (count===1?'单项不适用':joint==null?'无可核联检情景':'联检假设 · 整组平台待核')+' · '+(r.basket_citation || '联检规则待核'));
      evidence.append(' · ',link(r.file,'新价表'));
      if(r.thyroid_reference && basket.label==='甲功五项') evidence.append(el('div',scenario(r,basket,raw,joint)),link(r.retired.file,'旧方法价原表'));
      if (grade===0 && r.id==='hn-202612') evidence.append(' · ',link(r.mapping.file,'旧价按方法分列，参见下载'));
      if (r.id==='ln-202610'&&r.methodFile) evidence.append(' · ',link(r.methodFile,'历史限价按方法分列，参见下载'));
      if (old) evidence.append(' · ',link(old.file, `旧目录第 ${old.rule_row} 行`), ' · '+old.rule);
      evidence.title = basket.lines.map(([code,n]) => `${current.get(code)?.item || code} × ${n}`).join('\n');
      return [revisionLabel(r)+' · '+r.basis[grade],money(raw),money(joint),money(rawPrior),
        signed(percentage(raw,rawPrior)),money(jointPrior),signed(percentage(joint,jointPrior)),evidence];
    }));
    const historyState=$('basket-table').dataset.history;
    const download=downloadControl($('basket-download'), 'ivd-baskets.csv', () => rows.map(({r,grade,old,raw,rawPrior,joint,jointPrior}) => ({
      province:r.province, period:r.published, effective:r.effective, grade:r.basis[grade], basket:basket.label,analytes:basket.definition,lines:basket.lines.map(([k,n])=>k+' × '+n).join(' / '),conditional_scenario:scenario(r,basket,raw,joint), quality:stateOf(r)[1],
      unit:'元', currency:'CNY', separate_old:feeCSV(rawPrior), separate_new:feeCSV(raw), separate_change_pct:percentage(raw,rawPrior),
      joint_evidence:count===1?'单项不适用':joint==null?'无可核规则或价格':'仅数学假设 · 整组产品与同次操作未核实',actual_joint:null,joint_old:feeCSV(jointPrior), joint_new:feeCSV(joint), joint_change_pct:percentage(joint,jointPrior), source:r.file, history_status:historyState, prior_source:old?.file, retired_url:r.retired?.file, method_status:methodStatus(r), method_source:r.methodFile, method_sha256:r.methodHash, mapping_sha256:r.mapping?.sha256, mapping_url:r.mapping?.file, old_reference:basket.lines.map(([code])=>reference(r,r.records.find(x=>x.code===code),grade)).filter(Boolean).join(' / '), revision:r.id, condition:r.basket_citation, policy:r.source,
    })));
    if(!historyState || historyState==='loading'){
      download.disabled=true;
      download.textContent='组合旧价加载后可下载';
    }else if(historyState==='failed')download.textContent='下载新价 CSV（旧组合价读取失败）';
  }
  for (const control of [selection, status]) {
    control.addEventListener('change', () => { hospital.value=defaultBasis(prices,selection); render(); });
  }
  render();
  return (replacement) => {historical = replacement; render();};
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

function procurement(history, prices) {
  const rounds = history.rounds;
  const controls = $('vbp-controls');
  const quantityRound = select(controls, '协议量轮次', rounds.filter((r) => r.contract_count).map((r) => [r.id, r.name]), 'ah25', quantity);
  const quantityGroup = select(controls, '协议量项目组', [], '', quantity);
  const test = select(controls, '协议量比较项目', [], '', quantity);
  const basis = select(controls, '协议量分类', [['brand','按企业集团'],['registration','按注册属性']], 'brand', quantity);
  const rawDetails = $('vbp-contracts').closest('details');
  const detailsFilter = search($('vbp-contract-controls'), '搜索机构、注册证或企业', quantity);
  rawDetails.addEventListener('toggle', quantity);

  function quantity() {
    const report = rounds.find((r) => r.id === quantityRound.value);
    const groups = report.contract_groups || choices((report.totals || []).map((r) => r.group)).map(([value]) => value);
    options(quantityGroup, groups.length ? choices(groups) : [['','暂无项目目录']], quantityGroup.value || '甲状腺功能检测');
    const candidates = (report.totals || []).filter((r) => r.group === quantityGroup.value);
    options(test, candidates.length ? choices(candidates.map((r) => r.item)) : [['','暂无经复核的可加总单位']]);
    test.disabled = !candidates.length;
    const compare = candidates.find((r) => r.item === test.value);
    const totals = new Map();
    compare?.rows.forEach(([brand, registration, count]) => {
      const key = basis.value === 'brand' ? brand : registration;
      totals.set(key,(totals.get(key) || 0) + count);
    });
    const sum = [...totals.values()].reduce((a,b) => a+b,0);
    const mount = $('vbp-chart');
    figure(mount, [...totals].map(([name,n]) => ({name,x:[compare.item],y:[sum ? n/sum*100 : null]})), '%', {bars:true});
    const original = report.contract_source || report.file;
    const cap = $('vbp-caption');
    cap.replaceChildren(`${report.scope} · ${report.contract_count.toLocaleString('zh-CN')} 条原始协议明细 · ${report.basis ? '同一检测项目按人份汇总' : '原件未确认可加总协议量单位'} · `,
      link(original.file,`原始附件${original.sheet ? ' · '+original.sheet : ''}`), ' · ',link(original.source,'执行通知'));
    downloadControl($('vbp-mix-download'), 'ivd-vbp-agreement-share.csv', () => [...totals].map(([name,n]) => ({
      round:report.id, period:report.period, scope:report.scope, item:compare.item, classification:basis.value, name, agreement:n,
      unit:report.basis, share_pct:n/sum*100, source:original.file, sheet:original.sheet, quality:'Tier 1 · 已复核同一小项和单位', revision:original.sha256,
    })));
    plotControl($('vbp-mix-download'),mount,'ivd-agreement-share',Boolean(sum));
    if (!rawDetails.open) return;
    const state = $('vbp-contracts');
    const query = detailsFilter.value.trim().toLowerCase();
    state.textContent = '正在读取机构协议量…';
    $('vbp-contract-download').replaceChildren();
    loadParts(report.contracts_parts).then((rows) => {
      if (quantityRound.value !== report.id || !rawDetails.open || query !== detailsFilter.value.trim().toLowerCase()) return;
      const selection = rows.filter((r) => (!quantityGroup.value || r[6]===quantityGroup.value) && (!test.value || test.value===r[7]) && r.join(' ').toLowerCase().includes(query));
      paginate(state, $('vbp-contract-pages'), ['机构','检测小项','企业集团／生产企业','注册证','包装','需求','协议','勾稽','依据'],
        (r) => [r[11],r[7],r[8]+'／'+r[5],r[1],r[4],display(r[13]),display(r[14]),r[24]||'—',link(original.file,`${original.sheet || '原表'} · 第 ${r[15]} 行`)], selection);
      downloadControl($('vbp-contract-download'), 'ivd-vbp-institutions.csv', () => selection.map((r) => ({
        round:report.id, period:report.period, scope:report.scope, institution:r[11], company:r[5], group:r[8], test:r[7], certificate:r[1], package:r[4],
        demand:r[13], agreement:r[14], unit:report.basis ?? '原表未确认', quality:r[24] || 'Tier 1 · 原表', source:original.file, sheet:original.sheet, row:r[15], revision:original.sha256,
      })));
    }).catch(() => moduleError(state, '机构协议量', quantity));
  }

  const supplyHost = $('vbp-supply-controls');
  const round = select(supplyHost, '集采轮次', rounds.map((r) => [r.id,r.name]), 'ah28', supply);
  const group = select(supplyHost, '集采项目组', [], '', supply);
  const needle = search(supplyHost, '搜索注册证、企业或产品', supply);
  const detail = supplyHost.closest('details');
  detail.addEventListener('toggle', supply);
  async function supply() {
    if (!detail.open) return;
    const report = rounds.find((r) => r.id === round.value);
    const info = $('vbp-supply-note');
    const state = $('vbp-table');
    const query = needle.value.trim().toLowerCase();
    if (state.dataset.round !== report.id) {
      state.textContent = '正在读取中选供应表…';
      info.replaceChildren();
      $('vbp-pages').replaceChildren();
      $('vbp-supply-download').replaceChildren();
    }
    let rows;
    try {
      const existing = report.existing_supply ? await json('public-data/reagent-vbp.json') : null;
      rows = existing?.supply || await loadParts(report.supply_parts);
      if (round.value !== report.id || query !== needle.value.trim().toLowerCase()) return;
      const original = report.supply_source || existing?.supply_source || report.file;
      const mark = report.locator || '行';
      info.replaceChildren(`${report.scope} · `,link(original.file,`中选供应附件${original.sheet ? ' · '+original.sheet : ''}`));
      options(group, choices(rows.map((r) => r[1])), group.value || '甲状腺功能检测');
      const selected = rows.filter((r) => r[1] === group.value && [r[2],r[3],r[4],r[7]].join(' ').toLowerCase().includes(query));
      paginate(state, $('vbp-pages'), ['检验项目','注册证','生产企业','包装／分组','供应价（元／包装）','单位测试价（元）','来源'],
        (r) => [r[2],r[3],r[7],r[5]+' · '+r[9],display(r[10]),display(r[11]),link(original.file + (mark === '页' ? '#page='+r[12] : ''), `${original.sheet || '附件'}第 ${r[12]} ${mark}`)], selected);
      state.dataset.round = report.id;
      downloadControl($('vbp-supply-download'), 'ivd-vbp-supply.csv', () => selected.map((r) => ({round:report.id, period:report.period, scope:report.scope,
        item:r[2], certificate:r[3], company:r[7], package:r[5], price_per_package:r[10], price_per_test:r[11], unit:'原表包装', currency:'CNY',
        quality:'Tier 1 · 原始中选价', source:original.file, sheet:original.sheet, locator:r[12],revision:original.sha256,
      })));
    } catch {
      if (round.value === report.id) moduleError(state, '供应价格', supply);
    }
  }
  lazyDetails($('vbp-history'), async () => {
    const vbp = await json('public-data/reagent-vbp.json');
    table($('vbp-history'), ['时间','采购项目','执行范围','状态','已确认口径','来源'],
      vbp.events.map((r) => [r.period,r.round,r.region,r.status,r.detail,link(r.source)]));
  });
  lazyDetails($('price-cost'), async () => {
    const [tariffs, vbp] = await Promise.all([prices(),json('public-data/reagent-vbp.json')]);
    const qh = tariffs.regions.find((r) => r.province === '青海');
    const pairs = [{label:'癌胚抗原（CEA）',code:'012206001770000',needle:'CEA'}, {label:'甲胎蛋白（AFP）',code:'012206001780000',needle:'AFP'},
      {label:'促甲状腺激素（TSH）',code:'012205001740000',needle:'TSH'}];
    table($('price-cost'), ['检验项目','三级旧收费','三级新收费','收费变化','中选试剂单测区间（元）','入围计算规格数','原件'], pairs.map((pair) => {
      const service = qh.records.find((row) => row.code === pair.code);
      const test = new RegExp(`(?:^|[（(])${pair.needle}(?:[)）]|$)`, 'i');
      const amounts = vbp.supply.filter((row) => test.test(row[2]) && Number.isFinite(row[11])).map((row) => row[11]);
      const span = el('span');
      span.append(link(qh.file, '收费'), ' · ', link(vbp.supply_source.file, '集采'));
      return [pair.label,display(service?.prior?.prices[0]),display(service?.prices[0]),signed(percentage(service?.prices[0],service?.prior?.prices[0])),
        amounts.length ? `${display(Math.min(...amounts))}–${display(Math.max(...amounts))}` : '—',amounts.length,span];
    }));
  });
  quantity();
  supply();
}

const financeMetrics = {
  dso: ['集团 DSO · TTM 方法 C', '天'], cfo: ['集团经营现金流', '元'], capex: ['集团资本开支（单季）','元'], fcf: ['集团自由现金流', '元'],
};
function financialSeries(ledger, issuers) {
  return ledger.records.filter((row) => Object.hasOwn(issuers, row.ticker)).flatMap((r) => {
    const base = {ticker: r.ticker, period: r.period, period_kind: 'quarter', source: r.filing?.document_url || r.source, published: r.filing?.announced, approved_revision:r.approved_revision};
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
function volumePrice(data) {
  const host=$('quantity-filters');
  const periods={quarter:'单季度',half:'上半年','9m':'前三季度',annual:'全年',point:'时点',quarter_estimate:'单季估算'};
  const peers=['300463.SZ','300760.SZ','300832.SZ','688575.SH','603658.SH','300396.SZ','002022.SZ','300482.SZ'];
  const dataRows=data.records.filter(r=>peers.includes(r.ticker)&&r.period>='2023'&&r.metric!=='consolidated_contract_liabilities')
    .map(r=>({...r,area:/海外|境外|国际/.test(r.label)?'境外':/国内|境内/.test(r.label)?'境内':/全球/.test(r.label)?'全球':'未拆分',
      group:r.platform&&r.platform!=='整体'?r.platform.replace('海外',''):r.label.match(/流水线|智慧化实验室|免疫|临检|生化|化学发光|试剂|仪器/)?.[0]||'整体'}))
    .sort((a,b)=>b.period.localeCompare(a.period)||a.group.localeCompare(b.group,'zh'));
  const firm=select(host,'量价公司',peers.map(t=>[t,data.companies[t]]),peers[0],()=>reset(''));
  const platform=select(host,'量价平台',[],'',render);
  const area=select(host,'量价地区',[],'',render);
  const kind=select(host,'量价期间',[['','全部期间'],...Object.entries(periods)],'9m',render);
  function reset(initial){
    const rows=dataRows.filter(r=>r.ticker===firm.value);
    options(platform,[['','全部平台'],...choices(rows.map(r=>r.group))],'');
    options(area,[['','全部地区'],...choices(rows.map(r=>r.area))],'');
    kind.value=initial;render();
  }
  function render(){
    const rows=dataRows.filter(r=>r.ticker===firm.value&&(!area.value||area.value===r.area)&&
       (!platform.value||platform.value===r.group)&&(!kind.value||kind.value===r.period_kind));
    const show=v=>v==null?'—':signed(v);
    const summary=[];
    for(const r of rows.filter(r=>r.metric.endsWith('_revenue_growth'))){
      const get=s=>rows.find(x=>x.period===r.period&&x.period_kind===r.period_kind&&x.metric===r.metric.replace('_revenue_growth',s));
      const t=get('_tests'),u=get('_unit_change');
      summary.push([r.period,periods[r.period_kind],r.group,r.comparison,show(r.value),show(t?.value),show(u?.value)]);
    }
    $('quantity-summary').hidden=!summary.length;
    table($('quantity-summary'),['截止','期间','平台','基准','试剂收入变化','测试量变化','隐含单位测试收入变化'],summary);
    for(const row of $('quantity-summary').querySelectorAll('tbody tr')){
      const labels=['截止','期间','平台','基准','收入变化','测试量变化','隐含单位变化'];
      [...row.cells].forEach((cell,i)=>cell.dataset.label=labels[i]);
    }
    table($('quantity-table'),['截止','期间','地区','平台','指标','数值','性质','范围与证据'],rows.map(r=>[
      r.period,periods[r.period_kind],r.area,r.group,r.label,(r.qualifier||'')+' '+display(r.value)+' '+r.unit,r.origin||'未分类',
      link(r.source+(r.page?'#page='+r.page:''),r.scope+(r.page?' · p'+r.page:''))]));
    downloadControl($('quantity-download'),'ivd-'+firm.value+'.csv',()=>rows.map(r=>({
      公司:data.companies[r.ticker],截止:r.period,期间:periods[r.period_kind],地区:r.area,平台:r.group,指标:r.label,值:r.value,单位:r.unit,
      限定:r.qualifier,性质:r.origin,基准:r.comparison,范围:r.scope,公式:r.formula,输入:r.input_ids?.join('|'),ID:r.id,可用:r.available_on,原文:r.source,页:r.page})));
    $('quantity-lab').hidden=firm.value!=='300463.SZ';
  }
  reset('9m');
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
  const periods = {half: '上半年', '9m':'前三季度（9M）', quarter_estimate:'第三季度（估算）', annual: '全年', quarter: '季度', point: '期末'};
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
    for (const input of checks.querySelectorAll("input")) {
      input.disabled = !all.some((r) => r.metric === metric.value && r.period_kind === frequency.value && r.ticker === input.value && Number.isFinite(r.value));
      input.parentElement.title = input.disabled ? "所选报告期无数据" : "";
    }
    const selected = [...checks.querySelectorAll('input:checked:not(:disabled)')].map((x) => x.value);
    const rows = all.filter((r) => r.metric === metric.value && r.period_kind === frequency.value && selected.includes(r.ticker));
    const definition = fields.get(metric.value);
    const alreadyGrowth = metric.value.endsWith('_yoy');
    const rawOnly = !alreadyGrowth && !rows.some(r=>Number.isFinite(r.period_yoy)||rows.some(p=>p.ticker===r.ticker && p.period===previousYear(r.period) && Number.isFinite(operatingChange(r,p).value)));
    if(rawOnly)mode.value='raw';
    mode.options[0].disabled=rawOnly;
    const growth = alreadyGrowth || mode.value === 'yoy';
    const multiplier = !growth && definition.unit === '元' ? 1e8 : 1;
    const unit = growth ? (definition.unit === '天' ? '天' : definition.unit === '%' && !alreadyGrowth ? '百分点' : '%') : multiplier > 1 ? '亿元' : definition.unit;
    const lookup = new Map(rows.map((r) => [r.ticker + '/' + r.period, r]));
    const compare = (r) => Number.isFinite(r.period_yoy) ? {value:r.period_yoy,reason:r.baseline_kind||(r.origin==='Estimated'?'估算同比':'公司披露同比')} :
      r.origin==='Estimated' && alreadyGrowth ? {value:r.value,reason:'估算同比'} : operatingChange(r, lookup.get(r.ticker + '/' + previousYear(r.period)), alreadyGrowth);
    const change = (r) => compare(r).value;
    const textValue = (r) => `${r.qualifier || ''}${display(r.value / multiplier)}`;
    const dates = [...new Set(rows.map((r) => r.period))].sort();
    const first = dates[0], last = dates.at(-1);
    const stamps = [];
    if (first) {
      for (let year = Number(first.slice(0, 4)); year <= Number(last.slice(0, 4)); year++) {
        const pointEndings = [...new Set(['06-30','12-31',...dates.map((date) => date.slice(5))])].sort();
        for (const ending of {'9m':['09-30'],quarter_estimate:['09-30'],annual: ['12-31'], half: ['06-30'], point: pointEndings, quarter: ['03-31','06-30','09-30','12-31']}[frequency.value]) {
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
    const buttons = $(`${topic}-download`);
    downloadControl(buttons, `${topic}-current.csv`, () => sorted.map((r) => ({ticker:r.ticker,company:names[r.ticker],metric:r.metric,
      period:r.period,period_kind:r.period_kind,value:r.value,unit:r.unit,currency:r.unit === '元' ? 'CNY' : '',
      change:change(r),change_unit:r.unit === '天' ? '天' : r.unit === '%' && !alreadyGrowth ? '百分点' : '%',
      chart_mode:growth ? 'yoy' : 'absolute',scope:r.scope,comparison:compare(r).reason,published:r.published,available_on:r.available_on,point_in_time:r.point_in_time,
      reviewed_at:r.reviewed_at,filing_url:r.filing_url,revised_at:r.revised_at,revision:r.revision,prior_value:r.prior_value,
      raw_cny:r.raw_cny,comparable_prior:r.comparable_prior,baseline_kind:r.baseline_kind,source:r.source,source_page:r.page,
      origin:r.origin,qualifier:r.qualifier,input_ids:r.input_ids?.join("|"),baseline_page:r.baseline_page,formula:r.formula,baseline_source:r.baseline_source,baseline_sha256:r.baseline_sha256,quality:r.origin || r.qualifier || (r.tier ? `Tier ${r.tier}` : '公司财报'),revision:r.approval?.receipt_sha256 || r.approved_revision?.receipt_sha256 || r.pdf_sha256 || '',
    })));
    const chart = $(`${topic}-plot`);
    plotControl(buttons, chart, `${topic}-${metric.value}`, !chart.classList.contains('is-empty'));
    paginate($(`${topic}-table`), $(`${topic}-pages`), ['公司','统计期',frequency.value==='quarter_estimate'?'估算值':'原值或计算值','同比变化','覆盖或口径','证据'], (r) => {
      const proof = el('span');
      proof.append(link(r.source + (r.page ? '#page=' + r.page : ''), r.page ? `公告 PDF 第 ${r.page} 页` : '来源'));
      if (r.baseline_source) proof.append(' · ',link(r.baseline_source+'#page='+(r.baseline_page||r.page),'计算依据'));
      if(r.origin==='Calculated') proof.append(el('small',' 计算 · '+r.formula));
      if(r.baseline_kind)proof.append(el('small',' '+r.baseline_kind+' '+r.comparable_prior+' 元'));
      if('point_in_time' in r)proof.append(el('small',' 公告 '+(r.published||'待核')+' · 可用 '+(r.available_on||'待核')));
      if (r.excerpt) proof.title = r.excerpt;
      return [names[r.ticker], periodLabel(r.period, r.period_kind), `${r.qualifier || ''}${display(r.value)} ${r.unit}`,
        signed(change(r), definition.unit === '天' ? ' 天' : definition.unit === '%' && !alreadyGrowth ? ' 个百分点' : '%'), compare(r).reason ? `${r.scope} · ${compare(r).reason}` : r.scope, proof];
    }, sorted);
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
    downloadControl($('reg-download'), 'ivd-registration.csv', () => selected.map((r) => ({certificate:r[3], item:r[2], name:r[4], company:r[7], period:vbp.effective, quality:'集采附件中选证书', source:vbp.supply_source.file, row:r[12], revision:vbp.supply_source.sha256})));
    paginate($('reg-table'), $('reg-pages'), ['注册证编号','申报检测项目','注册证原名称','生产企业','注册属性','来源'],
      (r) => [r[3], r[2], r[4], r[7], r[3].includes('械注进') ? '进口注册' : r[3].includes('械注准') ? '境内注册' : '待核', link(vbp.supply_source.file, `附件第 ${r[12]} 行`)], selected);
  }
  render();
}

const resources = new Map();
function json(path) {
  if (!resources.has(path)) {
    resources.set(path, readJSON(path).catch((error) => {
      resources.delete(path);
      throw error;
    }));
  }
  return resources.get(path);
}
let leaving=false;
window.addEventListener('pagehide',()=>{leaving=true});
window.addEventListener('pageshow',()=>{leaving=false});
async function readJSON(path) {
  const endpoint = new URL(path, document.baseURI);
  let failure;
  const auxiliary=path.endsWith('/method-references.json')||path.endsWith('/basket-prior.json');
  for (let attempt = 0; attempt < (auxiliary?1:2); attempt++) {
    if (attempt) endpoint.searchParams.set('retry', attempt);
    try {
      const response = await fetch(endpoint, {signal: AbortSignal.timeout(auxiliary ? 6000 : 12000)});
      if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
      return await response.json();
    } catch (err) {
      failure = err;
      // WebKit can reject outstanding fetches while navigating away.
      if(!attempt)await new Promise(resolve=>setTimeout(resolve,100));
      if(leaving)break;
    }
  }
  throw failure;
}
const loadParts = async (paths = []) => (await Promise.all(paths.map((path) => json('public-data/'+path)))).flat();
function moduleError(mount, label, retry) {
  const message = el('p', `${label}暂时无法读取。`, 'section-note');
  message.setAttribute('role','status');
  const button = el('button', '重试', 'control-button');
  button.onclick = retry;
  mount.replaceChildren(message, button);
}
function lazyDetails(mount, task) {
  const details = mount.closest('details');
  let pending = false;
  let loaded = false;
  async function open() {
    if (!details.open || pending || loaded) return;
    pending = true;
    try {await task(); loaded = true;}
    catch {moduleError(mount, '该原始表格', open);}
    finally {pending = false;}
  }
  details.addEventListener('toggle', open);
  open();
}

function addMethods(r,records){
  for(const row of records)if(r.methodRows[row.code]&&!row.legacy)row.legacy=r.methodRows[row.code];
}
function outsourcing({records, as_of}) {
  const controls = $('out-filters');
  controls.replaceChildren();
  const filters = [
    ['hospital','医院'], ['category','服务类别'], ['stage','公告阶段'],
    ['status','项目状态'], ['evidence','价格口径']
  ].map(([k,label]) => {
    const values = records.map(r => r[k]);
    if (k === 'category') values.push('遗传检测');
    return [k, select(controls, label, [['','全部'], ...choices(values)], '', render)];
  });
  const pct = x => x == null ? '—' : display(x)+'%';
  function sources(r) {
    const box = el('div');
    box.append(link(r.source_url, r.locator));
    for (const s of r.reprints || []) box.append(el('br'),link(s.url,s.date+' 转载'));
    if (r.termination_url) box.append(el('br'),link(r.termination_url,r.terminated_on+' 终止'));
    return box;
  }
  function render() {
    const rows = records.filter(r => filters.every(([k,f]) => !f.value || r[k] === f.value));
    const active = rows.filter(r => r.active_award);
    const confirmed = active.filter(r => r.current_payment_pct != null);
    const penetration = rows.filter(r => r.penetration_pct != null);
    $('out-summary').textContent = '核验至 '+as_of+' · 筛选内 '+rows.length+' 条记录 · 有效中标 '+active.length+' 包 · 可确认现行支付乘数 '+confirmed.length+' 包 · 外送渗透率'+(penetration.length ? '见明细' : '缺失');
    const quotes = $('out-quotes');
    quotes.replaceChildren(el('strong', '有效中标 · 仅列公告可确认的支付比例'));
    for (const r of confirmed) {
      const bar = el('meter');
      bar.max = 100;
      bar.value = r.current_payment_pct;
      bar.setAttribute('aria-label', r.hospital+r.service+'支付比例');
      const line = el('p',r.hospital+' · 包'+r.lot+' · '+r.supplier+'　');
      line.append(bar, ' '+pct(bar.value)+' × '+r.tariff);
      quotes.append(line);
    }
    if (!confirmed.length) quotes.append(el('p','当前筛选没有已确认的有效报价。'));
    table($('out-table'), ['医院 / 包','服务','阶段 / 状态','供应商法律实体','原始口径','明确支付','明确降幅','推断支付（待核）',
      '日期 / 合同期','基准与调价','预算 / 中标 / 实结（元）','渗透率','项目及说明','来源与定位'],
      rows.map(r => [
        r.hospital+(r.lot ? ' · 包'+r.lot : ''),r.service,r.stage+' · '+r.status,r.supplier,
        r.rate_label && r.rate_label+' '+pct(r.raw_pct),pct(r.payment_pct),pct(r.reduction_pct),
        r.inferred_pct == null ? null : pct(r.inferred_pct)+' · 得分 '+(100-r.best_raw_pct)+'/'+r.inferred_pct+' × 10 ≈ '+r.bid_score,
        r.notice_date || r.contract_start+' 至 '+r.contract_end,
        [r.tariff,r.adjustment].filter(Boolean).join('。') || null,
        [r.budget_yuan,r.award_yuan,r.settlement_yuan].map(display).join(' / '),
        pct(r.penetration_pct),[r.project_id,r.note].filter(Boolean).join(' · '),sources(r)
      ]));
    downloadControl($('out-export'),'icl-outsourcing.csv',()=>rows.map(r=>({
      as_of,...Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v && typeof v==='object'?JSON.stringify(v):v]))
    })));
  }
  render();
  const scenario = $('out-scenario');
  scenario.replaceChildren();
  const contracts = records.filter(r=>r.stage==='合同' && r.payment_pct>0);
  const pick = select(scenario,'合同示例',contracts.map(r=>[r.id,r.hospital+' · '+pct(r.payment_pct)]),
    contracts.find(r=>r.id==='xs25-all')?.id, calculate);
  function amount(label, value) {
    const host = el('label',label,'field');
    const input = el('input');
    input.type='number'; input.min='0.01'; input.step='0.01'; input.value=value;
    input.addEventListener('input',calculate);
    host.append(input); scenario.append(host);
    return input;
  }
  const before=amount('原收费（元）',100), after=amount('假设收费（元）',90);
  function calculate() {
    const a=before.valueAsNumber, b=after.valueAsNumber;
    const rate=contracts.find(r=>r.id===pick.value)?.payment_pct;
    $('out-result').textContent = a>0 && b>0 && before.validity.valid && after.validity.valid && rate>0
      ? '每项结算 '+display(a*rate/100)+' → '+display(b*rate/100)+' 元（'+signed((b/a-1)*100)+'） · 收入持平所需业务量变化 '+signed((a/b-1)*100)
      : '请选择有明确比例的合同，并输入正数金额，最多两位小数。';
  }
  calculate();
}

function start() {
  const sections = new Map();
  const io = new IntersectionObserver((entries) => {
    for (const item of entries) if (item.isIntersecting) sections.get(item.target.id)?.();
  }, {rootMargin:'150px 0px'});
  function section(id, mount, task) {
    let started = false;
    async function run() {
      if (started) return;
      started = true;
      try {await task(); $(id).dataset.loaded = 'true';}
      catch {
        started = false;
        moduleError($(mount), $(id).querySelector('h2').textContent, run);
      }
    }
    sections.set(id, run);
    // At the deep link the empty fee tables initially occupy almost no height.
    // Observe other panels after layout so they cannot preempt the selected tariff.
    if(id!=='pricing' && location.hash==='#pricing'){
      document.addEventListener('tariff-layout',()=>io.observe($(id)),{once:true});
    }else io.observe($(id));
    if (location.hash === '#'+id) run();
  }
  // Earlier lazy panels grow after a Catalog jump. Stop aligning on the first
  // user gesture so background layout changes cannot steal scroll position.
  function alignOutsourcing() {
    if (location.hash !== '#outsourcing') return;
    const target = $('outsourcing');
    const controller = new AbortController();
    const observer = new ResizeObserver(() => {
      if (location.hash === '#outsourcing') target.scrollIntoView({behavior:'instant'});
    });
    function stop() {
      observer.disconnect();
      controller.abort();
    }
    for (let prev=target.previousElementSibling; prev; prev=prev.previousElementSibling) observer.observe(prev);
    for (const type of ['wheel','touchstart','keydown','pointerdown','hashchange']) {
      window.addEventListener(type,stop,{passive:true,signal:controller.signal});
    }
    setTimeout(stop,8000);
  }
  alignOutsourcing();
  window.addEventListener('hashchange',alignOutsourcing);
  section('outsourcing','out-summary', async () => outsourcing(await json('public-data/outsourcing.json')));
  const prices = () => json('public-data/tariff-index.json');
  section('pricing','price-summary', async () => {
    try {
    const data=await prices();
    const selection=pricing(data);
    crossProvince(data,selection);
    const setPrior=baskets(data,{},selection);
    async function oldBaskets(){
      $('basket-table').dataset.history='loading';
      $('basket-source-status').textContent='正在读取旧组合费用…';
      setPrior({});
      try {
        const prior=await json('public-data/basket-prior.json');
        if(!prior?.['qh-202611']?.records?.length)throw Error('组合旧价不完整');
        $('basket-source-status').replaceChildren();
        $('basket-table').dataset.history='ready';
        setPrior(prior);
      } catch {
        $('basket-table').dataset.history='failed';
        setPrior({});
        moduleError($('basket-source-status'),'旧组合费用原件',oldBaskets);
      }
    }
    async function augment(){
      $('method-status').dataset.state='loading';
      $('method-status').textContent='正在补充湖南和辽宁历史方法价，当前可查看新价。';
      try {
        const methods=await json('public-data/method-references.json');
        for(const id of ['hn-202612','ln-202610']){
          if(!methods[id]?.rows)throw Error('历史方法价不完整');
        }
        for(const r of data.regions){
          const entry=methods[r.id];
          if(!entry)continue;
          if(r.mapping&&(entry.mapping_sha256!==r.mapping.sha256||entry.sha256!==r.retired?.sha256))throw Error('旧价版本待复核');
          r.methodFile=entry.source;
          r.methodHash=entry.sha256;
          r.methodRows=entry.rows;
          addMethods(r,r.records);
          if(r.detail)addMethods(r,r.detail);
        }
        if(data.regions.some(r=>r.id===selection.value&&r.methodRows&&r.detail))selection.refresh();
        $('method-status').dataset.state='ready';
        $('method-status').replaceChildren();
      } catch {
        $('method-status').dataset.state='failed';
        moduleError($('method-status'),'辅助历史方法价（新价可用）',augment);
      }
    }
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();oldBaskets();}
    },{rootMargin:'180px'});
    observer.observe($('basket-controls'));
    await selection.ready;
    augment();
    } finally {requestAnimationFrame(()=>document.dispatchEvent(new Event('tariff-layout')))}
  });
  section('vbp','vbp-caption', async () => {await loadPlotly();return procurement(await json('public-data/reagent-vbp-history.json'),prices);});
  for (const topic of ['ivd','icl']) {
    section(topic, `${topic}-scope`,async () => {
      const [data] = await Promise.all([json(`public-data/${topic}-analytics.json`), loadPlotly()]);
      const [metric, preferred] = topic === 'ivd' ? ['ivd_new_domestic', ['300832.SZ', '688575.SH']] : ['icl_services_revenue', ['603882.SH', '300244.SZ', '301060.SZ']];
      if(topic==='ivd')volumePrice(data);
      panel(topic, data.records.concat(data.financial ? financialSeries({records:data.financial}, data.companies) : []),data.companies,metric,preferred);
      lazyDetails($(`${topic}-coverage`), () => coverage(topic,data.records,data.companies));
    });
  }
  section('industry','industry-table',async () => {
    const [context, activity] = await Promise.allSettled([json('public-data/industry-context.json'), json('../medical-services/activity.json')]);
    const current = activity.value?.monthly.at(-1);
    const demand = current?.data?.all;
    const items = (context.value?.industry || []).concat(current ? [
      {name:'全国医疗卫生机构诊疗人次',value:demand?.visits,unit:'亿人次',period:current.period,scope:'卫健委医疗服务需求代理指标',source:current.source,tier:1},
      {name:'全国医疗卫生机构出院人次',value:demand?.discharges,unit:'万人次',period:current.period,scope:'卫健委医疗服务需求代理指标',source:current.source,tier:1},
    ] : []);
    if (!items.length) throw new Error('No source could be loaded');
    table($('industry-table'), ['指标','统计期','数值','口径与覆盖','原始依据'], items.map((r) =>
      [r.name, r.period, `${display(r.value)} ${r.unit}`, r.scope, r.source ? link(r.source, `Tier ${r.tier}`) : '—']));
    const partial = [context.status === 'rejected' && '实验室网络',activity.status === 'rejected' && '医疗服务量'].filter(Boolean);
    if (partial.length) $('industry-table').append(el('p', `${partial.join('、')}读取失败。`, 'section-note'));
  });
  const registrationButton = $('load-registration');
  registrationButton.onclick = async () => {
    registrationButton.disabled = true;
    try {registration(await json('public-data/reagent-vbp.json')); registrationButton.hidden = true;}
    catch {moduleError($('reg-table'),'中选注册证',() => registrationButton.click());}
    finally {registrationButton.disabled = false;}
  };
  async function snapshot() {
    try {
      const records = await json('public-data/snapshot.json');
      $('snapshot-grid').replaceChildren(...records.map(({label,topic,current,prior}) => {
        const card = el('article',null,'snapshot-card');
        const reported = current.metric.endsWith('_yoy');
        const delta = operatingChange(current,prior,reported);
        const unit = current.unit === '%' && !reported ? ' 个百分点' : '%';
        const value = current.unit === '元' ? `${display(current.value/1e8)} 亿元` : `${display(current.value)} ${current.unit}`;
        card.append(el('h3',label),el('strong',current.period_kind==='9m' && !reported ? value : signed(delta.value,unit)),
          el('p', `${periodLabel(current.period,current.period_kind)}${reported || current.period_kind==='9m' ? '' : ' · '+value}${delta.reason && !reported && current.period_kind!=='9m' ? ' · '+delta.reason : ''}`),
          link(current.source,'原始披露'), ' · ',link('#'+topic,'查看趋势'));
        return card;
      }));
    } catch {moduleError($('snapshot-grid'),'行业快照',snapshot);}
  }
  snapshot().finally(() => {document.body.dataset.ready = 'true';});
}
start();
