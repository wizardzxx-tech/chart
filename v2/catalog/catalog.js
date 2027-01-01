import {basket} from '../assets/basket.js';
import {exportCsv} from '../assets/research-export.js';
import {element as entry, exportRows, jsonResource, loadSeries, sourceLink as link} from '../assets/research-series.js';

const byId = (id) => document.getElementById('catalog-'+id);
const fields = ['topic','company','frequency','kind'].map(byId);
const params = new URLSearchParams(location.search);
const kinds = {'series':'数据序列','dataset':'数据集入口','unavailable':'暂无数据'};
const unique = (rows) => [...new Map(rows).entries()].sort((a,b) => a[1].localeCompare(b[1],'zh-CN'));

async function start() {
  const rows = await jsonResource('catalog/data.json');
  const [topic,company,frequency,kind] = fields;
  const query = byId('query');
  const year = byId('year');
  function options(field, values, value = field.value) {
    field.replaceChildren(new Option('全部',''),...unique(values).map(([v,t]) => new Option(t,v)));
    if ([...field.options].some((o) => o.value === value)) field.value = value;
  }
  options(topic, rows.map((r) => [r.topic,r.sector]), params.get('topic') || '');
  options(frequency,rows.map((r) => [r.frequency,r.frequency]));
  options(kind,Object.entries(kinds),'');
  query.value = params.get('q') || '';
  year.value = params.get('year') || '';
  function render(page = 0) {
    const scope = rows.filter((r) => !topic.value || r.topic === topic.value);
    options(company, scope.filter((r) => r.company).map((r) => [r.company,r.company]));
    const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const selected = scope.filter((r) => (!company.value || r.company === company.value) &&
      (!frequency.value || r.frequency === frequency.value) && (!kind.value || r.kind===kind.value) &&
      (!year.value || r.years.includes(Number(year.value))) &&
      words.every((word) => [r.title,r.company,r.ticker,r.sector,r.scope,r.id,...(r.aliases||[])].join(' ').toLowerCase().includes(word)));
    const max = Math.max(1,Math.ceil(selected.length/22));
    byId('count').textContent = `${selected.length.toLocaleString('zh-CN')} 项 · ${page+1} / ${max} 页。覆盖首末期之间可能有缺口；年份按实际观测筛选。`;
    const makeRow = (row) => {
      const result = entry('tr');
      result.dataset.kind = row.kind;
      result.dataset.series = row.id;
      const count = row.kind === 'dataset' ? '—' : String(row.observations);
      const last = row.latest && row.latest !== '—' ? row.latest : '—';
      const gaps = row.gap_count == null ? '—' : String(row.gap_count);
      const vals = [row.sector,row.title,row.company || '—',row.frequency,kinds[row.kind],count,last];
      for (const value of vals) result.append(entry('td',value));
      if (row.scope) result.children[1].title = row.scope;
      const history = entry('td');
      if (row.first) {
        const span = entry('span',`${row.first} 至 ${row.latest}`);
        history.append(span);
        if (row.gap_count) {
          const disclosure = entry('details');
          const combined = row.topic==='dashboard' && row.title.startsWith('医药制造业') &&
            row.gaps.every(p=>p.endsWith('-01') || (row.frequency==='月度' && p.endsWith('-02')));
          const label=combined ? '1–2 月合并发布' : `${gaps} 个未收录期间`;
          disclosure.append(entry('summary',label),entry('span',row.gaps.join('、')));
          history.append(disclosure);
        } else if (row.gap_count===0) history.append(entry('small',' · 0 缺口'));
        else history.append(entry('small',' · 披露周期不适用断点计数'));
      } else history.textContent = '—';
      result.append(history);
      const source = entry('td');
      const target = new URL(row.target,location.href);
      if (year.value && row.kind==='series' && target.hash==='#research-analytics') {
        target.searchParams.set('from',year.value);
        target.searchParams.set('to',year.value);
      }
      source.append(link(target.href,row.kind==='series' ? '定位到指标' : '专题'));
      if (row.source) source.append(' · ',link(row.source,'来源'));
      if (row.asset) source.append(' · ',link(new URL(row.asset,location.href).href,'数据集'));
      if (row.kind==='series') {
        const action = entry('button','完整历史 CSV','control-button');
        action.type = 'button';
        action.onclick = async () => {
          action.disabled = true;
          try {exportCsv(`${row.topic}-${row.id}-history.csv`,exportRows(row,await loadSeries(row)));}
          catch {action.textContent = '读取失败，重试 CSV';}
          finally {action.disabled = false;}
        };
        source.append(' ',action,' ',basket(row.id));
      }
      result.append(source);
      return result;
    };
    byId('rows').replaceChildren(...selected.slice(page*22,(page+1)*22).map(makeRow));
    const controls = [[-1,'上一页',page===0],[1,'下一页',page+1>=max]].map(([offset,label,disabled]) => {
      const button = entry('button',label,'control-button');
      button.type='button'; button.disabled=disabled; button.onclick=()=>render(page+offset);
      return button;
    });
    byId('pages').replaceChildren(...controls);
  }
  for (const field of fields) field.onchange = () => render();
  query.oninput = year.oninput = () => render();
  render();
}
start().catch(() => {byId('count').textContent = '目录暂时无法读取。';});
