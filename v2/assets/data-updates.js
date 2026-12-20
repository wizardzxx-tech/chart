import {exportCsv} from './research-export.js';
const freshness={source_failed:'来源访问失败',extraction_failed:'提取或校验失败',partial:'部分覆盖',
  pending_review:'等待审核',manual:'人工维护',not_released:'官方未发布',monitor_only:'仅监测',
  unbound:'尚未绑定',binding_unverified:'待核图表应用',overdue_check:'超过复核日',within_window:'复核期内',
  unchecked:'还未检查',unknown_release:'发布日期待确认'};
const bindings={unbound:'未绑定',chart_applied:'有图表应用记录',configured_only:'已配置，未确认应用',
  topic_resource:'已登记专题资源',review_only:'仅供审核',reference:'参考资料'};
const localized = {
  'Updated':'已更新', 'Partial success':'部分成功', 'No new data':'暂无新数据', 'Pending review':'待审核',
  'Source unavailable':'来源暂不可用', 'Validation failed':'校验失败',
  'Manual update required':'需人工更新'
};
const methods = {fully_automated:'结构化自动采集', rule_based:'规则发现 · 人工审核',
  manual_or_ai_review:'人工或 AI 辅助审核'};
const frequencies = {daily:'每日', weekly:'每周', monthly:'每月', manual:'随披露人工处理',
  quarterly:'每季', annual:'每年', semiannual:'每半年', irregular:'不定期',
  'monthly + annual':'月度及年度'};
const statusURL = new URL('../update-center/status.json', import.meta.url);
const centerURL = new URL('../update-center/', import.meta.url);

function node(tag, text, css) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (css) el.className = css;
  return el;
}

function link(title, url) {
  const a = node('a', title);
  a.href = new URL(url, centerURL).href;
  return a;
}

function formatted(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit',
    day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).format(new Date(value));
}

function renderCenter(root, datasets) {
  root.replaceChildren();
  const total = datasets.length;
  const counts = [
    ['独立监测', datasets.filter(row => row.monitoring_enabled).length],
    ['有提取记录', datasets.filter(row => row.last_extracted && row.dataset_id !== 'cms.catalog').length],
    ['需人工审核', datasets.filter(row => row.review_required).length],
    ['自动更新已应用至图表', datasets.filter(row => row.chart_binding && row.chart_applied_at && row.eligible_cloud_check && !row.review_required).length]
  ];
  const coverage = node('dl','','update-coverage');
  for (const [label,value] of counts) coverage.append(node('dt',label),node('dd',`${value} / ${total} · ${Math.round(1000*value/total)/10}%`));
  root.append(coverage);
  const shared=datasets.filter(r=>r.watch?.mode==='shared').length;
  const full=datasets.filter(r=>r.watch?.status==='full').length;
  const partial=datasets.filter(r=>r.watch?.status==='partial').length;
  root.append(node('p',`另有 ${shared} 项共享公告、年报或试验登记监测。最近一次检查中，${full} 项所查来源全部返回，${partial} 项部分返回，共 ${full+partial}/${total} 项读到来源。共享监测只提示复核，不自动写入指标。`));
  const verification=node('p');
  verification.append(link('逐项核查来源、审核与入库记录 JSON','pipeline.json'),document.createTextNode(' · '));
  verification.append(link('查看线上 JSON 与浏览器验收记录',
    'https://github.com/wizardzxx-tech/chart/actions/workflows/pages.yml'));
  root.append(verification);
  const bar = node('div', '', 'update-controls');
  const health=node('select');
  const download=node('button','导出筛选 CSV','control-button');
  download.type='button';
  const topic = node('select'); const status = node('select'); const query = node('input');
  query.type = 'search'; query.placeholder = '数据集、来源或主题';
  const topics = new Map(datasets.map(row => [row.topic, row.topic_label]));
  const option = (parent, label, value) => { const item = node('option', label); item.value=value; parent.append(item); };
  option(health,'全部进度','');
  for(const [key,title] of Object.entries(freshness)) if(datasets.some(r=>r.freshness_status===key)) option(health,title,key);
  option(topic, '全部专题', '');
  for (const [value, label] of topics) option(topic, label, value);
  option(status, '全部状态', '');
  for (const [value, label] of Object.entries(localized)) option(status, label, value);
  option(status, '待首次检查', 'initial');
  for (const [label, input] of [['专题', topic],['状态', status],['数据进度',health],['搜索', query]]) {
    input.setAttribute('aria-label', label);
    const wrapper = node('label', label); wrapper.append(input); bar.append(wrapper);
  }
  bar.append(download);
  const count = node('p', '', 'update-count'); count.setAttribute('aria-live','polite');
  const scroll = node('div', '', 'update-scroll'); const table = node('table');
  table.append(node('caption', '数据集更新状态'));
  const thead = table.createTHead().insertRow();
  for (const title of ['数据集','最新统计期','最近检查','最近成功更新','发布 / 检查','更新方式','当前状态','历史日志']) {
    const th = node('th', title); th.scope = 'col'; thead.append(th);
  }
  const tbody = table.createTBody();
  const render = () => {
    const items = datasets.filter(row => (!topic.value || topic.value === row.topic)
      && (!health.value || row.freshness_status===health.value)
      && (!status.value || status.value === (row.status || 'initial'))
      && (!query.value || [row.label,row.source_name,row.topic_label,row.dataset_id]
        .join(' ').toLowerCase().includes(query.value.trim().toLowerCase())));
    count.textContent = `显示 ${items.length} / ${datasets.length} 项 · 时间为北京时间`;
    download.disabled=!items.length;
    download.onclick=()=>exportCsv('update-center.csv',items.map(r=>({
      数据集:r.dataset_id,名称:r.label,最新统计期:r.latest_data_period,发布频率:r.data_frequency,
      检查频率:r.check_frequency,自动化:r.automation_level,最近检查:r.last_checked,
      最近成功入库:r.last_successful_update,内部预计复核日:r.expected_release_date,
      进度:freshness[r.freshness_status],原因:r.blocker_reason,展示:bindings[r.frontend_binding],
      监测:r.watch?.mode,信号来源:r.watch?.source,来源响应:r.watch?.status,源检查时间:r.watch?.checked,待审:r.pending_review_tasks,原始入口:r.source_url
    })));
    if(!items.length) count.textContent='没有符合条件的数据集，请清空关键词或放宽筛选条件。';
    tbody.replaceChildren();
    for (const item of items) {
      const tr = tbody.insertRow();
      const header = node('th'); header.scope = 'row';
      header.append(link(item.label, `../${item.topic}/#${item.section || ''}`),
        node('span', item.topic_label, 'update-sub'), link(item.source_name,item.source || item.source_url));
      if (item.data_url && item.last_success) header.append(link('查看校验后的记录 JSON', item.data_url));
      header.append(node('span',item.dataset_id,'update-sub'));
      if(item.fallback_sources?.length){
        const refs=node('details');refs.append(node('summary','备用核对入口'));
        for(const [label,url] of item.fallback_sources)refs.append(link(label,url));
        header.append(refs);
      }
      tr.append(header);
      for (const value of [item.latest_data_period, formatted(item.last_checked), formatted(item.last_success),
        `${frequencies[item.data_frequency] || item.data_frequency} / ${frequencies[item.check_frequency]}`,
        methods[item.automation_level]]) tr.insertCell().textContent = value;
      if(item.freshness_status){
        const info=tr.cells[1];
        info.append(node('strong',freshness[item.freshness_status],'update-sub'));
        if(item.expected_release_date) info.append(node('span','预计复核 '+item.expected_release_date,'update-sub'));
        if(item.official_unreleased_count) info.append(node('span',item.official_unreleased_count+' 个子项尚未发布','update-sub'));
        if(item.blocker_reason && item.blocker_reason!==item.detail) info.append(node('span',item.blocker_reason,'update-sub'));
        tr.cells[5].append(node('span',bindings[item.frontend_binding],'update-sub'));
        const w=item.watch;
        if(w?.mode==='shared'){
          const result={full:'全部响应',partial:'部分响应',failed:'未获得有效响应',stale:'缺近期检查'}[w.status];
          info.append(node('span',`共享 · ${w.source} · ${formatted(w.checked)} · ${result} ${w.ok}/${w.total} · ${w.candidates} 条关联待核`,'update-sub'));
        }
        if(item.province_coverage){
          const list=node('details'),rows=item.province_coverage;
          const success=rows.filter(r=>['no_new','records'].includes(r.catalog)).length;
          list.append(node('summary',rows.length+' 省级目录 · 读到 '+success+' 个'));
          const coverage=item.policy_summary;
          if(coverage)info.append(node('span',`发现 ${coverage.discovered}/31（含草案） · 入库 ${coverage.stored}/31 · 正式 ${coverage.official}/31 · 原表复验 ${coverage.verified}/31`,'update-sub'));
          for(const p of rows)list.append(link(p.province+' · '+({records:'检出公告',no_new:'未检出新增',failed:'访问或解析失败'}[p.catalog]||'未检查')+' · '+p.policy,p.document||p.urls[1]||p.urls[0]));
          info.append(list);
        }
        if(item.trade_coverage){
          const c=item.trade_coverage;
          info.append(node('span',`共 ${c.records} 条 · 金额 ${c.amount??'—'} · 数量 ${c.qty??'—'} · 单价 ${c.asp??'—'}`,'update-sub'));
        }
      }
      const cell = tr.insertCell();
      const tag = node('span', localized[item.status] || '待首次检查', 'update-pill');
      tag.dataset.status = item.status || 'initial'; tag.title = item.status || '';
      cell.append(tag);
      if (item.detail) cell.append(node('span', item.detail, 'update-sub'));
      if (item.pending_review_tasks > 0) cell.append(node('span', `当前开放 ${item.pending_review_tasks} 条 · 历史修订 ${item.pending_revision_tasks} 条`, 'update-sub'));
      if(item.coverage&&item.subtasks?.length){
        const c=item.coverage;
        const more=node('details');
        more.append(node('summary',`配置 ${c.configured} · 实查 ${c.checked} · 成功 ${c.successful} · 有实际数据 ${c.actual_data??c.latest} · 最新 ${c.latest}`));
        const list=node('ul');
        const labels={records:'取得数据',unchanged:'暂无新增',no_new:'暂无新增',unpublished:'尚未发布',
          failed:'失败',uncovered:'未覆盖',pending_revision:'修订待审'};
        const priority={'failed':0,'pending_revision':1,'uncovered':2};
        const units=[...item.subtasks].sort((a,b)=>(priority[a.status]??3)-(priority[b.status]??3));
        for(const task of units){
          const entry=node('li',`${task.id} · ${labels[task.status]||task.status}`+
            (task.observed_period||task.latest_period?` · 已取得 ${task.observed_period||task.latest_period}`:'')+
            (task.detail?` · ${task.detail}`:''));
          if(task.source)entry.append(' ',link('原始出处',task.source));
          list.append(entry);
        }
        more.append(node('p',`暂无新增 ${c.no_new} · 沿用已核对 ${c.previously_verified??0} · 失败 ${c.failed} · 未覆盖 ${c.uncovered} · 修订待审 ${c.pending_revision}`),list);
        cell.append(more);
      } else if(item.quality_notes?.length) {
        const more=node('details');more.append(node('summary','检查提示'));
        const list=node('ul');for(const warning of item.quality_notes)list.append(node('li',warning));
        more.append(list);cell.append(more);
      }
      const history = tr.insertCell();
      if (item.recent_log.length) {
        const details = node('details'); details.append(node('summary', `最近 ${item.recent_log.length} 次`));
        const ul = node('ul');
        for (const row of [...item.recent_log].reverse()) {
          ul.append(node('li', `${formatted(row.time)} · ${localized[row.status]} · ${row.detail}`));
        }
        details.append(ul); history.append(details);
      } else history.textContent = '—';
    }
  };
  for (const select of [topic,status,health,query]) select.addEventListener('input',render);
  scroll.append(table);
  root.append(bar,count,scroll);
  render();
}

function showTopic(datasets) {
  const topic = document.body.dataset.updateTopic;
  if (!topic) return;
  const bySection = new Map();
  for (const item of datasets.filter(row => row.topic === topic)) {
    if (!bySection.has(item.section)) bySection.set(item.section, []);
    bySection.get(item.section).push(item);
  }
  for (const [target,batch] of bySection) {
    const section = document.getElementById(target);
    const area = node('div','','update-provenance');
    area.setAttribute('aria-label','数据统计期、来源和更新时间');
    for (const item of batch) {
      const line = node('p');
      line.append(node('strong',item.label),
        document.createTextNode(` · ${item.latest_data_period} · `), link(item.source_name, item.source || item.source_url),
        document.createTextNode(item.last_success ? ` · 更新 ${formatted(item.last_success)}` : ' · 暂无自动更新时间'));
      if (item.data_url && item.last_success) {
        line.append(document.createTextNode(' · '),link('下载记录',item.data_url));
      }
      area.append(line);
    }
    const chart = section?.querySelector('figure, svg[role="img"], canvas, [class*="chart-wrap"]');
    if (chart) chart.after(area);
    else if (section?.matches('figure, svg, canvas')) section.after(area);
    else if (section) section.append(area);
    else (document.querySelector('.update-topic-status') || document.querySelector('main')).append(area);
  }
}

const center = document.querySelector('[data-update-center]');
if (center || document.body.dataset.updateTopic) {
  fetch(statusURL, {cache:'no-cache'}).then(response=>{
    if (!response.ok) throw new Error('Unavailable');
    return response.json();
  }).then(({datasets})=>{
    if (center) renderCenter(center, datasets);
    showTopic(datasets);
  }).catch(()=>{
    const target=center||document.querySelector('.update-topic-status')||document.querySelector('main');
    if(target){
      const warning=node('p','暂时无法读取更新记录，请稍后刷新。原始资料可在专题内核对。','update-sub');
      warning.setAttribute('role','alert');
      if(center)center.replaceChildren(warning);else target.append(warning);
    }
  });
}

if (document.body.dataset.updateTopic) import('./research-updates.js');

function evidenceTable(headers,values){
  const scroller=node('div','','update-scroll'), table=node('table');
  const head=table.createTHead().insertRow();
  for(const label of headers){const title=node('th',label);title.scope='col';head.append(title);}
  const body=table.createTBody();
  for(const row of values){
    const line=body.insertRow();
    for(const value of row){
      const cell=line.insertCell();
      if(value instanceof Node)cell.append(value);else cell.textContent=value??'—';
    }
  }
  scroller.append(table);
  return scroller;
}

async function evidenceData(file) {
  const r=await fetch(new URL(file,centerURL));
  if(!r.ok)throw new Error('资料暂不可读');
  return r.json();
}

async function financeEvidence() {
  const root=document.querySelector('[data-field-coverage]');
  if(!root)return;
  const {fields,companies}=await evidenceData('financial-coverage.json');
  root.append(node('h2','公司财务字段覆盖'));
  const company=node('select');company.setAttribute('aria-label','字段覆盖公司');
  const period=node('select');period.setAttribute('aria-label','字段覆盖报告期');
  for(const [ticker,data] of Object.entries(companies))company.add(new Option(data.name+' · '+ticker,ticker));
  if(companies['603939.SH'])company.value='603939.SH';
  const body=node('div');root.append(company,period,body);
  function records(){
    const values=companies[company.value].records;
    period.replaceChildren(...values.map((row,i)=>new Option(row.period,i)));
    if(values.length)period.value=String(values.length-1);
    render();
  }
  function render(){
    body.replaceChildren();
    const row=companies[company.value].records[Number(period.value)];
    if(!row){body.append(node('p','暂无可核对的财务字段。'));return;}
    const modes={quarterly_cn:'A 股财政报告期',quarterly_us:'SEC 报告期',native_verified_history:'历史披露原生报告期'};
    body.append(node('p',`${row.period} · ${modes[row.mode]} · ${row.currency} · 公告日 ${row.announced||'待补'} · ${row.fields.length}/${row.eligible.length} 个有值字段`));
    const accounting={ar:'balance',ap:'balance',inventory:'balance',revenue:'income',cost:'income',net_profit:'income',selling:'income',sga:'income',rd:'income',admin:'income',finance:'income'};
    if(row.versions&&Object.keys(row.versions).length){
      const proof=node('details');proof.append(node('summary','公告版本与报表时间'));
      for(const [label,version] of Object.entries(row.versions)) proof.append(node('p',label+' · '+version));
      body.append(proof);
    }
    body.append(evidenceTable(['财务字段','覆盖','原件或申报码'],Object.entries(fields).map(([field,label])=>{
      const page=row.pages[accounting[field]];
      const evidence=node('span',row.tags[field]||'');
      if(row.source)evidence.append(' ',link(page?'PDF 第 '+page+' 页':'财报原件',row.source+(page?'#page='+page:'')));
      else if(row.locator)evidence.append(link('公告入口',row.locator));
      return [label,row.fields.includes(field)?'有值':row.eligible.includes(field)?'缺失':'不适用',evidence];
    })));
  }
  company.addEventListener('change',records);period.addEventListener('change',render);
  records();
}

async function operatingEvidence() {
  const root=document.querySelector('[data-operating-review]');
  if(!root)return;
  const data=await evidenceData('operating-review.json');
  root.append(node('h2','特色经营指标审核'));
  const defs=node('details');defs.append(node('summary','指标定义与单位'));
  defs.append(evidenceTable(['专题','指标','单位','期间要求','业务范围'],Object.values(data.definitions)));
  root.append(defs);
  const select=node('select');select.setAttribute('aria-label','经营指标公告');
  const body=node('div');
  for(const doc of data.documents)select.add(new Option(doc.title,doc.id));
  root.append(select,body);
  const num=x=>x==null?'—':new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(x);
  function render(){
    body.replaceChildren();
    const doc=data.documents.find(x=>x.id===select.value);
    if(!doc){body.append(node('p','暂无待核对公告。'));return;}
    body.append(node('p',doc.period+' · '+(doc.status==='resolved'?'已审核':'待审')+' · '+doc.id),link('原始公告',doc.url));
    body.append(evidenceTable(['指标','旧值','提取值','单位','上年同期','同比 %','原文证据'],doc.candidates.map(r=>{
      const proof=node('span',r.excerpt);
      proof.append(' ',link('PDF 第 '+r.page+' 页',r.source+'#page='+r.page));
      const prior=r.prior_source?link(num(r.year_ago),r.prior_source):num(r.year_ago);
      return [r.label,num(r.before),num(r.after),r.unit,prior,num(r.yoy_pct),proof];
    })));
  }
  select.addEventListener('change',render);render();
}
financeEvidence().catch(console.warn);
operatingEvidence().catch(console.warn);

const tradeReview = document.querySelector('[data-trade-review]');
if (tradeReview) {
  tradeReview.append(node('h2','海关历史修订审核批次'),link('下载跨税号隔离台账与来源原值（JSON）',new URL('trade-integrity.json',location.href).href));
  const detail = node('details');
  const body = node('div');
  detail.append(node('summary','按来源与原件版本查看待审批次'),body);
  tradeReview.append(detail);
  detail.addEventListener('toggle', async () => {
    if (!detail.open || body.dataset.loaded) return;
    try {
      const rows = await evidenceData('trade-review.json');
      body.replaceChildren(node('p', `${rows.length} 批 · ${rows.reduce((n,r) => n+r.open_tasks,0)} 条开放候选。`),
        evidenceTable(['数据集','版本／事件','覆盖期','待审条数','专项核对（保留原值）','原始页面'], rows.map((r) => [r.dataset_id,
          r.original_sha256 ? `${r.original_sha256.slice(0,12)} · ${formatted(r.event)}` : `待核对原件 · ${formatted(r.event)}`,
          `${r.first_period} 至 ${r.last_period}`,Number(r.open_tasks).toString(),r.review_note||'原件及口径待核',link('查看该税号',r.source)])));
      body.dataset.loaded = 'true';
    } catch {body.textContent = '待审批次暂时无法读取。';}
  });
}
