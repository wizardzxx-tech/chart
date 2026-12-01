import {downloadControl, plotControl} from './research-export.js';
import {element, exportRows, format, jsonResource, loadSeries, periodKey, sourceLink} from './research-series.js';

const root = document.querySelector('[data-research-topic]');
const params = new URLSearchParams(location.search);
const metricTitle = (entry) => entry.company && !entry.title.includes(entry.company) ? entry.company+' · '+entry.title : entry.title;
const plotlyFile = new URL('../dashboard/vendor/plotly-basic-2.35.2.min.js',import.meta.url);
let plotlyPromise;

async function plotly() {
  if (globalThis.Plotly) return globalThis.Plotly;
  if (!plotlyPromise) {
    plotlyPromise = new Promise((resolve,reject) => {
      const script = element('script');
      script.src = plotlyFile.href;
      script.onload = () => resolve(globalThis.Plotly);
      script.onerror = () => {script.remove(); plotlyPromise = null; reject(new Error('图表组件暂不可读'));};
      document.head.append(script);
    });
  }
  return plotlyPromise;
}

function select(host,label) {
  const field = element('label',label);
  const dropdown = element('select');
  dropdown.setAttribute('aria-label',label);
  field.append(dropdown);
  host.append(field);
  return dropdown;
}

function options(select,entries,selected = select.value) {
  select.replaceChildren(...entries.map(([key,label]) => new Option(label,key)));
  if (entries.some(([key]) => key===selected)) select.value = selected;
}

function tablePanel(details, entry, rows) {
  const body = details.querySelector('.research-table-wrap');
  const pages = details.querySelector('.research-pager');
  function render(page) {
    const limit = 18;
    const count = Math.max(1,Math.ceil(rows.length/limit));
    const table = element('table',null,'research-table');
    const head = table.createTHead().insertRow();
    for (const label of ['统计期','绝对值','同比变化','数据质量','原始来源']) {
      const th = element('th',label); th.scope = 'col'; head.append(th);
    }
    const tbody = table.createTBody();
    for (const p of rows.slice(page*limit,(page+1)*limit)) {
      const tr = tbody.insertRow();
      tr.insertCell().textContent = p.p;
      tr.insertCell().textContent = (p.qualifier || '')+format(p.v,entry.unit);
      tr.insertCell().textContent = Number.isFinite(p.change) ? format(p.change,entry.change_unit,true) : p.change_state || '缺少可比同期';
      tr.insertCell().textContent = [p.tier && `Tier ${p.tier}`,p.quality,p.updated].filter(Boolean).join(' · ') || '—';
      const source = tr.insertCell();
      if (p.source) source.append(sourceLink(p.source,'原始披露'));
      if (p.revision) source.title = `修订收执 ${p.revision}`;
    }
    body.replaceChildren(table);
    const controls = [[-1,'上一页',page===0],[1,'下一页',page+1>=count]].map(([step,label,disabled]) => {
      const button = element('button',label); button.type='button'; button.disabled=disabled;
      button.onclick = () => render(page+step);
      return button;
    });
    pages.replaceChildren(...controls,element('span',`${rows.length} 条 · ${page+1}／${count}`));
  }
  details.ontoggle = () => {if (details.open && !body.firstChild) render(0);};
  if (details.open) render(0);
  else {body.replaceChildren(); pages.replaceChildren();}
}

function chartPoints(rows, entry, mode) {
  const keyed = new Map(rows.map((row) => [periodKey(row.p),row]));
  if (rows.length) for (const period of entry.gaps) {
    const key = periodKey(period);
    if (key > periodKey(rows[0].p) && key < periodKey(rows.at(-1).p) && !keyed.has(key)) keyed.set(key,{p:period});
  }
  const points = [...keyed].sort(([a],[b]) => a.localeCompare(b));
  return {x:points.map(([date]) => date), y:points.map(([,p]) => p[mode === 'change' ? 'change' : 'v'] ?? null),
          customdata:points.map(([,p]) => [p.p,p.qualifier||'',p.change_state||''])};
}

async function mountAnalytics(section, topic, suggested) {
  const items = await jsonResource(`catalog/series/${topic}-index.json`);
  if (!items.length) return;
  const state = section.querySelector('[data-research-message]');
  const host = section.querySelector('.research-controls');
  const company = select(host,'研究公司');
  const metric = select(host,'历史指标');
  const mode = select(host,'历史指标显示');
  const from = select(host,'起始年份');
  const to = select(host,'结束年份');
  const chart = section.querySelector('.research-chart');
  const tools = section.querySelector('.research-actions');
  const scope = section.querySelector('[data-research-scope]');
  const details = section.querySelector('.research-observations');
  const byId = new Map(items.map((r) => [r.id,r]));
  const seeded = byId.get(params.get('series')) || byId.get(suggested) || items[0];
  const firms = [...new Map(items.filter((r) => r.ticker).map((r) => [r.ticker,r.company]))];
  options(company,[['','全部公司及行业'],...firms.sort((a,b) => a[1].localeCompare(b[1],'zh'))],seeded.ticker);
  options(mode,[['change','同比变化'],['absolute','绝对值']],params.get('mode')||'change');
  let revision = 0;
  let previousEntry = null;
  const currentMetricOptions = (selected) => options(metric,
    items.filter((r) => !company.value || r.ticker===company.value).map((r) => [r.id,`${metricTitle(r)} · ${r.frequency}`]),selected);
  currentMetricOptions(seeded.id);
  function chooseBounds(entry, first, last) {
    const years = entry.years.map((y) => [String(y),String(y)]);
    options(from,[['','全部'],...years],first);
    options(to,[['','全部'],...years],last);
  }
  chooseBounds(seeded,params.get('from'),params.get('to'));
  const lib = plotly();
  lib.catch(() => {});
  async function render({initial=false, selectDefault=false}={}) {
    const entry = byId.get(metric.value);
    const draw = ++revision;
    try {
      const all = await loadSeries(entry);
      if (draw!==revision) return;
      if (previousEntry!==entry.id && !initial) chooseBounds(entry,from.value,to.value);
      if ((selectDefault || initial && !params.has('mode')) && !all.some((p) => Number.isFinite(p.change))) mode.value = 'absolute';
      else if (selectDefault && all.some((p) => Number.isFinite(p.change))) mode.value = 'change';
      previousEntry = entry.id;
      const start = from.value;
      const end = to.value;
      const rows = all.filter((r) => (!start || Number(r.p.slice(0,4))>=Number(start)) && (!end || Number(r.p.slice(0,4))<=Number(end)));
      const selected = mode.value;
      const unit = selected==='change' ? entry.change_unit : entry.unit;
      const recent = rows.at(-1);
      const value = recent?.[selected==='change'?'change':'v'];
      const qualifier = selected==='absolute' ? recent?.qualifier||'' : '';
      state.textContent = recent ? `${recent.p} · ${qualifier}${format(value,unit,selected==='change')} · ${rows.length} 条实测${Number.isFinite(value) ? '' : ` · ${recent.change_state || '缺少可比同期'}`}` : '当前年份范围暂无观测。';
      scope.replaceChildren(element('span',entry.scope),document.createTextNode(` · ${entry.frequency} · ${entry.unit}`));
      if (recent?.source) scope.append(document.createTextNode(' · '),sourceLink(recent.source,'最新所选原始来源'));
      if (recent?.updated) scope.append(document.createTextNode(` · 来源日期 ${recent.updated}`));
      scope.append(document.createTextNode(' · '),sourceLink(entry.original,'专题原表与方法'));
      downloadControl(tools,`${topic}-${entry.id}.csv`,() => exportRows(entry,rows,selected==='change'?'同比变化':'绝对值'));
      tablePanel(details,entry,[...rows].reverse());
      const trace = chartPoints(rows,entry,selected);
      const hasValues = trace.y.some(Number.isFinite);
      if (hasValues) {
        try {
          const Plotly = await lib;
          if (draw!==revision) return;
          chart.removeAttribute('data-empty');
          await Plotly.react(chart,[{...trace,name:metricTitle(entry),type:'scatter',mode:'lines+markers',
            connectgaps:false,line:{color:'#176d65',width:2},marker:{size:6,color:'#176d65'},
            hovertemplate:`%{customdata[0]}<br>%{customdata[1]}%{y:,.2f} ${unit}<extra></extra>`}],{
            height:chart.clientHeight,margin:{l:65,r:14,t:6,b:37},
            font:{family:'system-ui, sans-serif',size:11,color:'#34545b'},
            xaxis:{type:'date',automargin:true}, yaxis:{title:unit,automargin:true,zeroline:selected==='change',zerolinecolor:'#657b81'},
            showlegend:false,paper_bgcolor:'white',plot_bgcolor:'white',
          },{responsive:true,displayModeBar:false});
          if (draw!==revision) return;
          plotControl(tools,chart,`${topic}-${entry.id}`,true);
        } catch {
          chart.dataset.empty = 'true';
          chart.textContent = '图表暂不可用，仍可查看明细或下载 CSV。';
        }
      } else {
        if (globalThis.Plotly && chart.data) globalThis.Plotly.purge(chart);
        chart.dataset.empty = 'true';
        chart.textContent = selected==='change' ? '该范围暂无可比同比，可切换绝对值。' : '该范围暂无观测。';
      }
      section.dataset.renderedSeries = entry.id;
      section.dataset.renderedMode = selected;
      if (!initial) {
        const url = new URL(location.href);
        url.searchParams.set('series',entry.id);
        url.searchParams.set('mode',selected);
        for (const [key,value] of [['from',start],['to',end]]) {
          if (value) url.searchParams.set(key,value); else url.searchParams.delete(key);
        }
        url.hash = 'research-analytics';
        history.replaceState(null,'',url);
      }
    } catch {
      if (draw!==revision) return;
      state.textContent = '当前序列暂不可读。';
      tools.replaceChildren();
      const retry = element('button','重试'); retry.type='button'; retry.onclick=() => render(); tools.append(retry);
      if (globalThis.Plotly && chart.data) globalThis.Plotly.purge(chart);
      chart.dataset.empty = 'true'; chart.replaceChildren();
      scope.replaceChildren(); details.hidden = true;
      return;
    }
    details.hidden = false;
  }
  company.onchange = () => {currentMetricOptions(metric.value); render({selectDefault:true});};
  metric.onchange = () => render({selectDefault:true});
  mode.onchange = from.onchange = to.onchange = () => render();
  await render({initial:true});
}

function snapshot(section, data) {
  const container = section.querySelector('.research-snapshot-grid');
  container.replaceChildren(...data.entries.map((entry) => {
    const point = entry.point;
    const tile = element('article',null,'research-tile');
    const title = metricTitle(entry);
    const hasChange = Number.isFinite(point.change);
    const main = hasChange ? format(point.change,entry.change_unit,true) : (point.qualifier||'')+format(point.v,entry.unit);
    const detail = hasChange ? `同比 · ${point.p} · ${point.qualifier||''}${format(point.v,entry.unit)}` :
      `${point.p} · ${point.change_state || '暂无同口径同比'}`;
    const links = element('div',null,'research-links');
    links.append(sourceLink(entry.target,'历史走势'));
    if (point.source) links.append(sourceLink(point.source,'来源'));
    tile.append(element('h3',title),element('strong',main),element('small',detail),links);
    tile.title = entry.scope;
    return tile;
  }));
}

function fillRaw(section) {
  const links = section.querySelector('[data-research-raw-links]');
  if (!links) return;
  const files = [...new Map([...document.querySelectorAll('a[download]')].filter((a) => /\.csv(?:[?#]|$)/i.test(a.href)).map((a) => [a.href,a])).values()];
  for (const file of files.slice(0,12)) {
    const label = file.closest('section')?.querySelector('h2,h3')?.textContent ?? '专题原表';
    links.append(sourceLink(file.href,label.trim()+' CSV'));
  }
}

async function start() {
  const topic = root.dataset.researchTopic;
  const section = root.querySelector('#research-analytics');
  const raw = document.getElementById('research-sources');
  if (raw) fillRaw(raw);
  const snapshotData = jsonResource('catalog/snapshots.json').then((data) => data[topic]);
  const snap = root.querySelector('#research-snapshot');
  if (snap) snapshotData.then((data) => snapshot(snap,data)).catch(() => {
    snap.querySelector('.research-snapshot-grid').textContent = '快照暂不可读，可继续查看专题原有数据。';
  });
  let active = false;
  const observer = new IntersectionObserver((records) => {if (records.some((r) => r.isIntersecting) && !section.hidden) activate();}, {rootMargin:'40px'});
  async function activate() {
    if (active) return;
    active = true;
    section.hidden = false;
    observer.disconnect();
    try {
      const data = await snapshotData.catch(() => null);
      await mountAnalytics(section,topic,data?.default);
    } catch {
      const p = section.querySelector('[data-research-message]');
      p.replaceChildren(document.createTextNode('研究数据暂不可读。 '));
      const retry = element('button','重试'); retry.onclick = () => {active=false;activate();}; p.append(retry);
    }
  }
  const matchesFragment = () => location.hash === '#research-analytics';
  if (params.has('series') || matchesFragment()) activate();
  else observer.observe(section);
  window.addEventListener('hashchange',() => {if (matchesFragment()) activate();});
}
if (root) start();
