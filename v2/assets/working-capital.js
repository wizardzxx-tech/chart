import { mountCompanyTrend } from '../pharmacy/company-trend.js';

const section = document.querySelector('#working-capital');
const status = section.querySelector('.capital-status');
const precision = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const days = value => Number.isFinite(value) ? precision.format(value) : '—';

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function sourceLink(name, url, title) {
  const link = element('a', name);
  link.href = url;
  link.title = title;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

async function start() {
  const response = await fetch(new URL('working-capital.json',document.baseURI));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  const companies = data.companies.map(c => ({
    name:c.name, code:c.code, periods:new Map(c.records.map(r=>[r[0],r]))
  }));
  const peerSelect = section.querySelector('#capital-peer');
  const pharmacy = peerSelect && await import('../pharmacy/retail-capital.js')
    .then(module=>module.loadRetailCapital(section,companies,data.latest,section.querySelector('#capital-mode')))
    .catch(()=>null);
  if (peerSelect && !pharmacy) peerSelect.closest('label').hidden = true;
  const panel = section.querySelector('.capital-interactive');
  const figure = section.querySelector('.capital-trend');
  const mode = section.querySelector('#capital-mode');
  const metric = section.querySelector('#capital-metric');
  const range = section.querySelector('#capital-range');
  const period = section.querySelector('#capital-period');
  const issuer = section.querySelector('#capital-company');
  const table = section.querySelector('.capital-interactive > .capital-scroll tbody');
  const periods = Array.from(new Set(companies.flatMap(c=>[...c.periods.keys()]))).sort();
  for (const quarter of [...periods].reverse()) period.add(new Option(quarter,quarter));
  period.value = data.latest;
  section.querySelector('[data-capital-latest]').textContent=data.latest;
  for (const company of companies) issuer.add(new Option(company.name,company.code));
  const trend = mountCompanyTrend(figure,companies,periods,{
    defaultCode: ['603939', '600161', '300122', '300015'].find(code => companies.some(c => c.code === code)),
    emptyMessage: '勾选公司后查看周转天数',
    exports:{filename:'working-capital-trend',row(company,point,quarter) {
      const record = company.periods.get(quarter);
      return {metric:metric.selectedOptions[0].textContent,unit:'天',scope:mode.selectedOptions[0].textContent,
              source:record[3]?.url || record[4],quality:point.detail || '合并财报复算',source_date:record[3]?.published};
    }},
    getStart: dates => range.value==='all' ? 0 : Math.max(0,dates.length-Number(range.value)),
    getPoints: (company,dates) => dates.map(quarter => {
      if (pharmacy && !pharmacy.includes(company.code,quarter,peerSelect.value)) return null;
      const observation = company.periods.get(quarter)?.[Number(mode.value)];
      const value = observation?.[0]?.[Number(metric.value)];
      if (!Number.isFinite(value)) return null;
      return {count:value, detail:observation[1].map(n=>n.quarter+' '+n.title).join(' · ')};
    }),
    describe: point => point ? {value:days(point.count)+' 天',detail:point.detail} : {value:'—'}
  });

  function renderTable() {
    const filtered = issuer.value === 'all' ? companies : companies.filter(c=>c.code===issuer.value);
    const chosenPeriods = period.value === 'all' ? [...periods].reverse() : [period.value];
    const rows = [];
    for (const quarter of chosenPeriods) {
      for (const c of filtered) {
        if (pharmacy && !pharmacy.includes(c.code,quarter,peerSelect.value)) continue;
        const record = c.periods.get(quarter);
        if (!record) continue;
        const [values, notes, missing] = record[Number(mode.value)];
        const tr = document.createElement('tr');
        tr.dataset.company = c.code;
        tr.dataset.quarter = quarter;
        const heading = element('th',c.name);
        heading.scope = 'row';
        const source = document.createElement('td');
        if (notes.length || missing) {
          const details = document.createElement('details');
          details.append(element('summary', notes.length ? notes.map(n=>n.title).join('；') : missing));
          for (const note of notes) {
            const p = element('p',note.quarter+' '+note.text+' ');
            if (note.source) p.append(sourceLink('查看披露',note.source.url,note.source.title));
            details.append(p);
          }
          if (notes.length && missing) details.append(element('p',missing));
          source.append(details);
        }
        if (pharmacy) {
          const group = pharmacy.group(c.code,quarter);
          if (group) {
            const note = element('p',group[1]==='retail'?'零售为主 · ':'混合经营 · ');
            const [title,url] = pharmacy.source(group[4]);
            const label = group[3] == null ? ' 分部披露' : ' 零售 '+days(group[3])+'%';
            note.append(sourceLink(group[2]+label,url,title));
            source.append(note);
          }
        }
        if (record[3]) source.append(sourceLink('当期报告',record[3].url,record[3].title));
        else if (record[4]) source.append(sourceLink('合并报表',record[4],c.name+'财务分析'));
        tr.append(heading,element('td',quarter),...values.map(v=>element('td',days(v))),source);
        rows.push(tr);
      }
    }
    table.replaceChildren(...rows);
    status.textContent = rows.length ? `显示 ${rows.length} 条记录` : '该公司在所选季度暂无记录。';
  }

  function refreshChart() {
    section.querySelector('#capital-caption').textContent =
      `${metric.selectedOptions[0].text} · ${mode.value==='1'?'TTM 方法 C':'单季'} · 天`;
    trend.refresh();
  }

  period.add(new Option('全部季度','all'));
  mode.addEventListener('change', () => {refreshChart();renderTable();});
  if (pharmacy) peerSelect.addEventListener('change',()=>{refreshChart();renderTable();});
  metric.addEventListener('change', refreshChart);
  range.addEventListener('change', refreshChart);
  period.addEventListener('change', renderTable);
  issuer.addEventListener('change', renderTable);
  panel.hidden = false;
  refreshChart();
  renderTable();
}
start().catch(() => {
  status.textContent = '暂时无法加载数据，可下载上方 CSV。';
});
