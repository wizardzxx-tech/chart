const byId = (id) => document.getElementById('catalog-'+id);
const fields = ['topic','company','frequency'].map(byId);
const params = new URLSearchParams(location.search);
const entry = (tag, text) => Object.assign(document.createElement(tag), {textContent: text});
function link(url, label) {
  const anchor = entry('a',label);
  anchor.href = url;
  return anchor;
}
const unique = (rows) => [...new Map(rows).entries()].sort((a,b) => a[1].localeCompare(b[1],'zh-CN'));
async function start() {
  const response = await fetch('data.json', {signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error('Cannot load data catalog');
  const rows = await response.json();
  const [topic,company,frequency] = fields;
  const query = byId('query');
  const year = byId('year');
  function options(field, values, value = field.value) {
    field.replaceChildren(new Option('全部',''), ...unique(values).map(([v,t]) => new Option(t,v)));
    if ([...field.options].some((o) => o.value === value)) field.value = value;
  }
  options(topic, rows.map((r) => [r.topic,r.sector]), params.get('topic') || '');
  options(frequency,rows.map((r) => [r.frequency,r.frequency]));
  function render(page = 0) {
    const scope = rows.filter((r) => !topic.value || r.topic === topic.value);
    options(company, scope.filter((r) => r.company).map((r) => [r.company,r.company]));
    const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const selected = scope.filter((r) => (!company.value || r.company === company.value) &&
      (!frequency.value || r.frequency === frequency.value) && (!year.value || (r.first?.slice(0,4) <= year.value && r.last?.slice(0,4) >= year.value)) &&
      words.every((word) => [r.title,r.company,r.ticker,r.sector,r.scope].join(' ').toLowerCase().includes(word)));
    const max = Math.max(1,Math.ceil(selected.length/22));
    byId('count').textContent = `${selected.length.toLocaleString('zh-CN')} 项 · ${page+1} / ${max} 页。覆盖首末期之间可能有缺口。`;
    const makeRow = (row) => {
      const result = entry('tr','');
      for (const value of [row.sector,row.title,row.company || '—',row.frequency,
        row.first ? `${row.first} 至 ${row.last}` : row.latest || '待核实']) result.append(entry('td',value));
      if (row.scope) result.children[1].title = row.scope;
      const source = entry('td','');
      source.append(link(row.target,'专题'));
      if (row.source) source.append(' · ',link(row.source,'来源'));
      if (row.download) source.append(' · ',link('../'+row.download,'数据'));
      result.append(source);
      return result;
    };
    byId('rows').replaceChildren(...selected.slice(page*22,(page+1)*22).map(makeRow));
    const controls = [[-1,'上一页',page===0],[1,'下一页',page+1>=max]].map(([offset,label,disabled]) => {
      const button = entry('button',label);
      button.className='control-button';button.disabled=disabled;button.onclick=()=>render(page+offset);
      return button;
    });
    byId('pages').replaceChildren(...controls);
  }
  for (const field of fields) field.onchange = () => render();
  query.oninput = year.oninput = () => render();
  render();
}
start().catch(() => {byId('count').textContent = '目录暂时无法读取。';});
