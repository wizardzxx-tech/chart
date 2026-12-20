import {growth as salesGrowth} from '../../drugs/sales-calcs.js';
import {connectEndpointGuide} from '../endpoint-guide.js';
import {pathway,legend,relations,direct} from './pathway.js';
import {renderFixed, fixedConfig} from './fixed-report.js';
import {marketSeries, convertUSD} from './commercial.js';
import {setupIBD} from './ibd.js';
import {setupRespiratory} from './respiratory.js';
import {setupAntibody} from './antibody.js';
import {setupCommercial,renderDevelopment} from './commercial-view.js';
import {download,exportCsv} from '../../assets/research-export.js';
import {annotateReport, reportFont, reportHeight} from '../clinical-report-layout.js';

const el=id=>document.getElementById(id);
const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));
const num=(v,d=1)=>v==null?'—':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:d});
const signed=v=>v==null?'—':(v>0?'+':'')+num(v);
const val=id=>el(id).value;
const color={oral:'#965325',inject:'#235b8f'};
const statuses={approved:'已获批',phase3_success:'III期成功',phase3_ongoing:'III期进行中',phase2:'II期',
  early:'早期探索',failed:'未达终点',safety_limit:'疗效 / 安全性限制',mechanistic:'机制关联'};
const actionNames={blockade:'阻断',inhibition:'抑制',agonism:'激动',depletion:'耗竭',
  igg_reduction:'降低循环 IgG',cell_therapy:'细胞治疗'};
const regions={CN:'中国',US:'美国',EU:'欧洲',ROW:'其他地区',world:'全球',Greater_China:'大中华区',ex_US:'美国以外',AZ_ex_US:'AstraZeneca 美国以外',amgen_US_CA:'Amgen 美国及加拿大',US_exports:'美国出口',AZ:'AstraZeneca 合作业务'};
const testNames={superiority:'优效',noninferiority:'非劣效',equivalence:'等效',failed:'未达终点'};
const respiratoryDiseases=new Set(['asthma','copd']);
const diseaseEndpoint={ad:'easi75',pso:'pasi90',uc:'uc-remission',crohns:'crohns-cda'};
let db,nodes,comparisons,endpoints,switchIBD,switchRespiratory,switchAntibody;
let disease='ad',selectedNode=null,readoutRows=[],plotRows=[],fixedRows=[],salesRows=[],marketRows=[],renderSeq=0;
const chosenCurves=new Map();
const mobile=matchMedia('(max-width: 700px)');

function option(id,values,preferred){
  const select=el(id), existing=preferred??select.value;
  select.replaceChildren(...values.map(([v,l])=>new Option(l,v)));
  if(values.some(([v])=>v===existing))select.value=existing;
}
const selectOptions=values=>[['all','全部'],...[...new Set(values.filter(Boolean))].map(v=>[v,v])];
const makeTable=(heads,rows,classes='')=>`<div class="table-wrap"><table class="ii-table ${classes}"><thead><tr>${heads.map(h=>`<th scope="col">${safe(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const row=(cells,attrs='')=>`<tr ${attrs}>${cells.map(c=>`<td>${c}</td>`).join('')}</tr>`;
const groupRow=(content,count)=>`<tr class="group"><th scope="rowgroup" colspan="${count}">${safe(content)}</th></tr>`;
const items=collection=>collection.map(r=>`<li>${r}</li>`).join('');
function source(id,title){
  const s=db.sources[id];
  if(!s)return '—';
  const url=new URL(s.url);
  if(!['http:','https:'].includes(url.protocol))return '—';
  return `<a href="${safe(url.href)}" target="_blank" rel="noopener">${safe(title||s.title)}</a>`;
}
function phase(r){return r.phase?.map(x=>x.replace(/^PHASE(\d+)$/,'Phase $1')).join(' / ')||'—';}
function sampleBasis(r){return ({corrected_analysis:'更正后分析人数',source_analysis:'原件分析人数'})[r.active.n_basis]||'随机化人数';}
function formatDifference(r){return `${signed(r.formal_test?.revision?r.formal_test.effect_pp:r.difference_pp)} pp`;}
function drawMap(){
  const lane=val('map-lane');
  if(lane==='ibd'||lane==='antibody')el('map-level').value='detail';
  const mode=val('map-view');
  el('map-disease-control').hidden=mode!=='disease';
  const counts=pathway(el('immune-map'),db,{mode,lane,selected:selectedNode,advanced:val('map-level')==='detail',
    narrow:mobile.matches,disease:val('map-disease'),onselect:selectNode});
  const map=el('immune-map');
  map.style.setProperty('--map-scale',val('map-zoom')+'%');
  el('map-count').textContent=`${counts.nodes} 节点 · ${counts.edges} 条关系 · ${val('map-level')==='detail'?'详细机制':'总览'}`;
}
function latestSales(filter=()=>true){
  const result=new Map();
  for(const r of db.sales.filter(x=>x.window==='quarter'&&x.region==='world'&&x.value_basis==='net_product_sales'&&filter(x))){
    if(!result.has(r.brand)||result.get(r.brand).period<r.period)result.set(r.brand,r);
  }
  return [...result.values()].sort((a,b)=>a.brand.localeCompare(b.brand));
}
function evidenceList(list){
  return list.length?`<ul>${items(list.map(r=>{
    const trial=(r.indication_id in diseaseEndpoint||respiratoryDiseases.has(r.indication_id)||db.antibody_comparisons?.some(x=>x.indication_id===r.indication_id))?` · <a href="#clinical" data-jump-disease="${r.indication_id}">临床研究</a>`:'';
    return `<strong>${safe(statuses[r.status])}</strong> · ${safe(db.diseases[r.indication_id])}${r.region?' · '+safe(regions[r.region]):''}
      · ${safe(db.molecules[r.molecule_id]?.name||'')}<br>${safe(r.note)} · ${source(r.source_id,'证据原件')}${trial}`;
  }))}</ul>`:'<p class="muted">当前没有与此节点关联的已入库临床记录。</p>';
}
function selectNode(id){
  selectedNode=id;
  drawMap();
  const n=nodes.get(id);
  const relationsList=db.pathway_edges.filter(e=>e.from_id===id||e.to_id===id);
  const actions=db.drug_target_actions.filter(r=>r.node_id===id);
  const evidenceRows=db.target_disease_evidence.filter(r=>r.target_id===n.target_id);
  const sales=latestSales(r=>actions.some(a=>a.molecule_id===r.molecule_id));
  const affected=new Set(actions.map(r=>r.molecule_id));
  const relevant=db.trials.filter(t=>t.molecule_ids.some(m=>affected.has(m)));
  const observed=db.comparisons.filter(r=>r.selected&&affected.has(r.molecule_id));
  const sourceLinks=`<p>${source(n.source_id,'节点证据')} · ${safe(n.locator)}</p>`;
  const drugs=actions.length?`<h4>药物与干预机制</h4><ul>${items(actions.map(a=>{
    const m=db.molecules[a.molecule_id], t=relevant.filter(r=>r.molecule_ids.includes(a.molecule_id));
    const phaseNames=[...new Set(t.flatMap(x=>x.phases||[]))].map(x=>x.replace('PHASE','Phase '));
    return `${safe(m.name)} · ${safe(m.company)} · ${safe(actionNames[a.action])} · ${safe(a.label)}
      ${phaseNames.length?' · '+safe(phaseNames.join(' / ')):''} · ${source(a.source_id,'机制证据')}`;
  }))}</ul>`:'';
  el('node-evidence').innerHTML=`<h4>${safe(n.label)}</h4><p>${safe(n.description)}</p>${sourceLinks}
    <div class="node-columns"><div><h4>直接相邻的上游与下游</h4><ul>${items(relationsList.map(e=>{
      const from=e.from_id===id, other=from?e.to_id:e.from_id;
      const connection=e.relation==='synergy'?'协同 ↔':from?'下游 →':'上游 ←';
      return `${connection} <button type="button" data-focus-node="${safe(other)}">${safe(nodes.get(other).label)}</button>
        · ${safe(relations[e.relation])} · ${direct.has(e.relation)?'分子作用':'细胞 / 组织关系'}
        <small>${safe(db.pathway_context.find(c=>c.id===e.context_id)?.tissue)} · ${safe(e.evidence)}
        · ${source(e.source_id,'原件')}</small>`;
    }))}</ul></div><div>${drugs}
    <h4>疾病证据</h4>${evidenceList(evidenceRows)}
    ${observed.length?`<h4>精选临床</h4><ul>${items(observed.map(r=>`${safe(r.trial)} · 第${r.week}周 · ${safe(endpoints.get(r.endpoint_id).name)}
    · ${num(r.value)}% vs ${num(r.control_value)}% · ${source(r.source_id,'原件')}`))}</ul>`:''}
    ${sales.length?`<h4>近期产品净销售额</h4><ul>${items(sales.map(r=>`${safe(r.brand)} · ${safe(r.period)} · ${num(r.million)} ${safe(r.currency)} 百万
      · ${source(r.source_id,'披露文件')}`))}</ul>`:''}</div></div>`;
}
const targetNode=id=>nodes.get(id)||db.pathway_nodes.find(n=>n.target_id===id);
function matrix(){
  const region=val('matrix-region');
  const ids=(val('matrix-group')==='all'?Object.keys(db.diseases):
    ['ad','pso','asthma','copd','crohns','uc','axspa','sle','gmg','igan','ln']).filter(k=>db.diseases[k]);
  const evidence=db.target_disease_evidence.filter(r=>r.status!=='approved'||region==='all'||r.region===region);
  const targets=[...new Set(db.target_disease_evidence.map(r=>r.target_id))].sort((a,b)=>(targetNode(a)?.layer??99)-(targetNode(b)?.layer??99));
  el('matrix-table').innerHTML=makeTable(['靶点 / 机制',...ids.map(id=>db.diseases[id])],targets.map(t=>
    `<tr><th scope="row">${safe(targetNode(t)?.label||t)}</th>${ids.map(d=>{
      const records=evidence.filter(e=>e.target_id===t&&e.indication_id===d);
      const statusesHere=[...new Set(records.map(e=>e.status))];
      return `<td class="matrix-cell">${statusesHere.map(s=>`<button type="button" class="status-${s}" data-cell="${t}|${d}"
        aria-label="${safe((targetNode(t)?.label||t)+' · '+db.diseases[d]+' · '+statuses[s])}">${statuses[s]}</button>`).join('')||'<span class="muted">—</span>'}</td>`;
    }).join('')}</tr>`));
  el('matrix-evidence').replaceChildren();
}
function showCell(key){
  const [target,d]=key.split('|'),region=val('matrix-region');
  const records=db.target_disease_evidence.filter(r=>r.target_id===target&&r.indication_id===d
    &&(r.status!=='approved'||region==='all'||r.region===region));
  el('matrix-evidence').innerHTML=`<div class="detail"><h4>${safe(targetNode(target)?.label||target)} · ${safe(db.diseases[d])}</h4>${evidenceList(records)}
    ${targetNode(target)?`<button type="button" data-jump-node="${safe(targetNode(target).id)}">在通路图定位靶点</button>`:''}</div>`;
}
function signalTable(){
  const axis=['JAK1','JAK2','JAK3','TYK2','STAT1','STAT2','STAT3','STAT4','STAT5','STAT6'];
  el('signals-table').innerHTML=makeTable(['细胞因子','受体',...axis,'来源'],db.signals.map(r=>
    row([safe(r.ligand),safe(r.receptor),...axis.map(s=>r.primary.includes(s)?'●':r.auxiliary.includes(s)?'○':'—'),source(r.source_id,'原件')])));
}
let setEndpointGuide;
function report(d){
  disease=d;
  setEndpointGuide(d);
  switchIBD(d);
  const isRespiratory=switchRespiratory(d);
  const isAntibody=switchAntibody(d);
  for(const id of ['readouts','fixed-report','benchmark','head-to-head','dosing'])el(id).hidden=d==='crohns'||isRespiratory||isAntibody;
  document.querySelectorAll('[data-disease]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.disease===d));
  if(isRespiratory||isAntibody){
    renderSeq++;
    el('withdrawal').hidden=true;
    return;
  }
  const rows=db.comparisons.filter(r=>r.indication_id===d);
  const metrics=[...new Set(rows.filter(r=>r.plot).map(r=>r.endpoint_id))];
  option('bench-endpoint',metrics.map(m=>[m,endpoints.get(m).name]),diseaseEndpoint[d]);
  el('bench-scale').value=d==='ad'?'pp':'absolute';
  for(const [id,field] of [['bench-context','background'],['bench-mechanism','mechanism'],['bench-population','population'],['bench-window','window']]){
    option(id,selectOptions(rows.map(r=>r[field])),'all');
  }
  el('benchmark-title').textContent=({ad:'特应性皮炎疗效参照图',pso:'银屑病疗效参照图',uc:'溃疡性结肠炎诱导缓解',crohns:'克罗恩病诱导缓解'})[d];
  el('benchmark-note').textContent=d==='ad'?'对照内应答率百分点差保留随机化。SOLO 参照曲线来自说明书中的实际访视，部分读数为数字化。':
    d==='uc'?'显示随机诱导期临床缓解。不同 Mayo 定义和诱导时长在试验详情中标注。':
    '同一试验的访视用线连接。绝对值可以展示主动药对照组，安慰剂调整模式仅使用同试验安慰剂组。';
  const curves=db.responder_curves.filter(c=>c.indication_id===d);
  const explicit=['solo-1','erasure-pasi90','eclipse-pasi90','immerge-pasi90'];
  el('bench-curves').innerHTML=curves.map(c=>{
    if(!chosenCurves.has(c.id))chosenCurves.set(c.id,explicit.includes(c.id));
    return `<label class="check"><input type="checkbox" data-curve="${safe(c.id)}" ${chosenCurves.get(c.id)?'checked':''}> ${safe(c.name)}</label>`;
  }).join('');
  el('readout-detail').replaceChildren();
  el('bench-detail').replaceChildren();
  renderReadouts();
  option('fixed-endpoint',fixedConfig[d].metrics.filter(m=>rows.some(r=>r.endpoint_id===m)).map(m=>[m,endpoints.get(m).name]),diseaseEndpoint[d]);
  option('fixed-visit',fixedConfig[d].visits,fixedConfig[d].visits[0][0]);
  option('fixed-context',selectOptions(rows.map(r=>r.background)),'all');
  el('fixed-comparator').value=d==='ad'?'placebo':'all';
  drawFixed();
  renderFormal();
  renderWithdrawal();
  renderBenchmark();
  if(el('dosing').open)renderDosing();
}
const clinicalCell=(label,value)=>`<span class="clinical-mobile-label">${safe(label)}</span>${value}`;
function renderReadouts(){
  const list=db.comparisons.filter(r=>r.indication_id===disease&&r.selected);
  const key=r=>val('readout-group')==='asset'?r.molecule:`${r.population} · ${r.background}`;
  const groups=Map.groupBy(list,key);
  readoutRows=[];
  const body=[];
  for(const [group,records] of groups){
    body.push(groupRow(group,8));
    for(const r of records){
      readoutRows.push(r);
      const clinical=source(r.source_id,'原件');
      const safety=r.safety.map(a=>`${a.outcome} ${num(a.active)}% vs ${num(a.control)}%`).join(' · ');
      body.push(row([
        `<strong>${safe(r.molecule)}</strong><small>${safe(r.company)} · ${safe(r.mechanism)}</small>`,
        `<button class="readout-button" type="button" data-readout="${safe(r.id)}">${safe(r.trial)}</button><small>${safe(phase(r))} · ${safe(r.registry_ids[0])} · ${clinical}</small>`,
        `${safe(r.active.label)} vs ${safe(r.control.label)}<small>${safe(r.background)}</small>`,
        clinicalCell(sampleBasis(r),`${num(r.active.n,0)} / ${num(r.control.n,0)}<small>${r.active.n_basis==='corrected_analysis'?'更正后分析集':'实验组 / 对照组'}</small>`),
        clinicalCell('终点与周数',`${safe(endpoints.get(r.endpoint_id).name)}<small>第 ${r.week} 周</small>`),
        clinicalCell('应答率及差值',`<span class="numeric strong">${num(r.value)}% vs ${num(r.control_value)}%</span><small><span class="heat">${formatDifference(r)}</span>${r.formal_test?.revision?' 调整后':''}</small>`),
        clinicalCell('维持方案',`${safe(r.route)}<small>${safe(r.dosing?.maintenance||'—')}</small>`),
        clinicalCell('已核实安全性',safety?safe(safety):'—')
      ],`data-comparison="${safe(r.id)}"`));
    }
  }
  el('readout-table').innerHTML=makeTable(['药物与靶点','试验及阶段','治疗方案','人数','终点 / 访视','应答率 / 差值','维持方案','关键安全性'],body,'clinical-table');
}
function comparisonDetail(r,host){
  const t=r.formal_test;
  const revision=t?.revision;
  const prior=revision?t.previous_versions.map(v=>`<li>早期版本 · 分析 ${num(v.analysis_n,0)} 人 · P = ${safe(v.p)}${v.active_pct!=null?` · ${num(v.active_pct)}% vs ${num(v.control_pct)}% · 调整后 ${signed(v.effect_pp)} pp · 95% CI ${num(v.ci[0])} 至 ${num(v.ci[1])} pp`:''} · ${source(v.source_id,'登记存档')}</li>`).join(''):'';
  const safety=r.safety.map(a=>`<p>${safe(a.outcome)} · ${num(a.active)}% vs ${num(a.control)}% · ${a.window_weeks} 周
    · ${source(a.source_id,'安全性原件')}</p>`).join('');
  host.innerHTML=`<div class="detail">
    <h4>${safe(r.trial)} · ${safe(endpoints.get(r.endpoint_id).name)} · 第 ${r.week} 周</h4>
    <p>${safe(r.population)} · ${safe(r.background)} · ${safe(r.window)} · ${safe(r.analysis)}</p>
    <p>${safe(r.active.label)} ${num(r.value)}%${revision?`（n=${r.active.n}）`:''} vs ${safe(r.control.label)} ${num(r.control_value)}%${revision?`（n=${r.control.n}）`:''}
      · ${revision?'调整后差值':'同试验原始比例差'} ${formatDifference(r)} · ${r.origin==='digitized'?`原图数字化（差值读取误差约 ±${num(r.error_pp)} pp）`:'原文披露数值'}</p>
    ${t?`<p>${safe(testNames[t.test])} · ${safe(t.detail)}${t.ci?` · ${t.ci_level||95}% CI ${num(t.ci[0])} 至 ${num(t.ci[1])} pp`:''}
      ${t.p?` · P ${t.p.startsWith('<')?'':'= '}${safe(t.p)}`:''} · ${source(t.source_id,'检验原件')}</p>`:''}
    ${revision?`<p>${safe(revision.reason)} 更正后分析 ${num(revision.analysis_n,0)} 人。 · ${source(revision.source_id,'期刊更正')}</p>
      <details><summary>历史版本</summary><ul>${prior}</ul></details>`:''}
    ${safety}
    <p>${source(r.source_id,'结果原件')} · ${safe(r.locator)} · ${r.registry_ids.filter(x=>x.startsWith('NCT')).map(x=>`<a href="https://clinicaltrials.gov/study/${safe(x)}">${safe(x)}</a>`).join(' · ')}</p></div>`;
}
function renderFormal(){
  const list=db.comparisons.filter(r=>r.indication_id===disease&&r.formal_test);
  el('h2h-table').innerHTML=list.length?makeTable(['随机试验','方案','终点 / 周数','应答率','正式统计检验','效应与区间','原件'],list.map(r=>{
    const t=r.formal_test;
    const significance=t.p?(t.p.startsWith('<')?'P '+t.p:'P = '+t.p):null;
    const interval=t.ci?`${t.ci_level||95}% CI ${num(t.ci[0])} 至 ${num(t.ci[1])} pp`:null;
    return row([safe(r.trial),`${safe(r.active.label)}<small>vs ${safe(r.control.label)}</small>`,
      `${safe(endpoints.get(r.endpoint_id).name)}<small>第 ${r.week} 周</small>`,`${num(r.value)}% vs ${num(r.control_value)}%`,
      `<strong>${safe(testNames[t.test])}</strong><small>${safe(t.detail)}${t.margin_pp!=null?' · 界值 '+num(t.margin_pp)+' pp':''}</small>`,
      [t.effect_pp==null?null:`${signed(t.effect_pp)} pp`,interval,significance].filter(Boolean).map(safe).join('<br>')||'—',
      source(t.source_id,'原件')]);
  })):'<p class="muted">当前疾病没有已经核实的主动对照统计检验。</p>';
}

function getBenchmark(){
  const metric=val('bench-endpoint'),adjusted=val('bench-scale')==='pp';
  const candidates=db.comparisons.filter(r=>r.indication_id===disease&&r.endpoint_id===metric&&
    (el('bench-all').checked||r.plot)&&(!adjusted||r.control.role==='placebo')&&
    [['bench-route','route'],['bench-context','background'],['bench-population','population'],
      ['bench-mechanism','mechanism'],['bench-window','window']].every(([id,field])=>val(id)==='all'||val(id)===r[field]));
  const curves=db.responder_curves.filter(c=>c.indication_id===disease&&c.endpoint_id===metric&&chosenCurves.get(c.id)&&
    (c.choice==='placebo'||!adjusted));
  return {metric,adjusted,candidates,curves};
}
function exportRow(r,kind,adjusted){
  const test=r.formal_test;
  return {series:kind,disease:db.diseases[r.indication_id],trial:r.trial,registry:r.registry_ids.join(' / '),drug:r.molecule,
    company:r.company,phase:phase(r),dose:r.active.dose,route:r.route,population:r.population,background:r.background,
    analysis:r.analysis,window:r.window,endpoint:endpoints.get(r.endpoint_id).name,week:r.week,active_n:r.active.n,
    control:r.control.label,control_n:r.control.n,analysis_n_basis:sampleBasis(r),active_pct:r.value,control_pct:r.control_value,
    adjusted_difference_pp:test?.effect_pp,adjusted_ci_level:test?.ci?(test.ci_level||95):null,
    adjusted_ci_low:test?.ci?.[0],adjusted_ci_high:test?.ci?.[1],p_value:test?.p,
    correction_source:test?.revision?db.sources[test.revision.source_id].url:null,
    value:adjusted?r.difference_pp:r.value,unit:adjusted?'pp':'%',origin:r.origin,reading_error_pp:adjusted?r.error_pp:r.error_pp/2||null,
    locator:r.locator,source:db.sources[r.source_id].url,source_sha256:db.sources[r.source_id].sha256??null};
}
function plotConfig(){
  return {responsive:true,displaylogo:false,displayModeBar:false,locale:'zh-CN'};
}
async function renderBenchmark(){
  const id=++renderSeq;
  const P=globalThis.Plotly;
  const plot=el('benchmark-plot');
  const {metric,adjusted,candidates,curves}=getBenchmark();
  const value=r=>adjusted?r.difference_pp:r.value;
  const ytitle=adjusted?'安慰剂调整后应答率（百分点）':'原组应答率（%）';
  const unit=adjusted?' pp':'%';
  plotRows=[];
  const traces=[];
  const seriesColors=['#166d90','#2d7958','#93702d','#6e537a'];
  curves.forEach((curve,index)=>{
    const ref=curve.comparison_ids.map(id=>comparisons.get(id));
    const drawn=curve.choice==='active'?['active','control']:['active'];
    drawn.forEach(arm=>{
      const hue=seriesColors[(index+(arm==='control'?2:0))%seriesColors.length];
      const name=curve.choice==='active'?`${ref[0][arm].label} · ${ref[0].trial}`:curve.name;
      const landmarks=curve.choice==='active'&&(curve.observation_type==='landmarks'||ref.length===2);
      const participants=ref.map(r=>arm==='control'?r.control_value:value(r));
      traces.push({x:ref.map(r=>r.week),y:participants,type:'scatter',mode:landmarks?'markers':'lines+markers',
        name:name+(landmarks?' · 里程碑':'')+(curve.id.startsWith('solo')?' · 含数字化读数':''),line:{color:hue,dash:'dash',width:2.3},
        marker:{color:hue,size:5,symbol:ref.map(r=>r.origin==='digitized'?'circle-open':'circle')},customdata:ref.map(r=>r.id),
        text:ref.map(r=>`${r.trial} · ${r.origin==='digitized'?'原图数字化':'原文访视'}${r.error_pp?`（±${num(adjusted?r.error_pp:r.error_pp/2)}${adjusted?' pp':' pp 读数'}）`:''}`),
        hovertemplate:`%{text}<br>第 %{x} 周 · %{y:.1f}${unit}<extra>${safe(name)}</extra>`});
      ref.forEach((r,i)=>{
        const exportData=exportRow(r,`${curve.id}/${arm}`,adjusted);
        exportData.observation_type=landmarks?'landmark':'visit';
        plotRows.push({...exportData,value:participants[i],display_arm:arm==='control'?r.control.label:r.active.label});
      });
    });
  });
  for(const route of ['注射','口服']){
    const rows=candidates.filter(r=>r.route===route);
    if(!rows.length)continue;
    traces.push({type:'scatter',mode:'markers',name:route,x:rows.map(r=>r.week),y:rows.map(value),customdata:rows.map(r=>r.id),
      text:rows.map(r=>[r.molecule,r.active.dose,r.trial,phase(r),r.population,r.background,
        `${sampleBasis(r)} ${r.active.n} / ${r.control.n}`,`${num(r.value)}% vs ${num(r.control_value)}%`].map(safe).join('<br>')),
      marker:{color:route==='注射'?color.inject:color.oral,symbol:route==='注射'?'circle':'diamond',size:9,line:{color:'#fff',width:1}},
      hovertemplate:`%{text}<br>第 %{x} 周 · %{y:.1f}${unit}<extra></extra>`});
    rows.forEach(r=>plotRows.push(exportRow(r,'candidate',adjusted)));
  }
  const selected=candidates.filter(r=>r.selected||r.week===2).sort((a,b)=>b.selected-a.selected||a.week-b.week);
  const lab=el('bench-labels').checked?(selected.length?selected:candidates).slice(0,mobile.matches?5:13):[];
  const status=el('benchmark-coverage');
  status.textContent=`${candidates.length} 个候选观测 · ${curves.length} 项参照试验 · ${endpoints.get(metric).name}。${curves.length?'参照保持独立选择，仅显示适用纵轴及终点。':'当前终点与口径暂无所选参照。'} 定量结果为描述性跨试验比较，试验内检验可见主动药对照表。`;
  el('bench-csv').disabled=!plotRows.length;
  el('bench-png').disabled=!traces.length||!P;
  if(!P||!traces.length){
    if(P&&plot.data)P.purge(plot);
    plot.textContent=traces.length?'绘图库暂不可用。请使用临床表或 CSV。':'当前筛选无可比读数。';
    return;
  }
  const end=Math.max(16,...traces.flatMap(t=>t.x));
  const plotted=traces.flatMap(t=>t.y);
  const rangeY=[Math.min(0,Math.floor((Math.min(...plotted)-5)/5)*5),Math.min(100,Math.max(20,Math.ceil((Math.max(...plotted)+7)/10)*10))];
  const layout={height:mobile.matches?Math.max(460,reportHeight(520,lab.length)-170):520,
    font:{family:reportFont,color:'#173143',size:12},paper_bgcolor:'#fff',plot_bgcolor:'#fff',
    title:{text:`${endpoints.get(metric).name} · ${ytitle}`,font:{size:15},x:.065,xanchor:'left'},
    xaxis:{title:'治疗周数',range:[0,end+(mobile.matches?7:9)],gridcolor:'#e7edf0',zerolinecolor:'#9eaeb4'},
    yaxis:{title:ytitle,range:rangeY,gridcolor:'#e7edf0',zerolinecolor:'#9eaeb4'},
    margin:{l:mobile.matches?62:80,r:mobile.matches?12:26,t:51,b:130},showlegend:true,
    legend:{orientation:'h',x:0,y:-.28,font:{size:10}},hoverlabel:{align:'left'},annotations:[]};
  await P.react(plot,traces,layout,plotConfig());
  if(id!==renderSeq)return;
  const labels=lab.map(r=>({id:r.id,molecule:r.molecule,week:r.week,value:value(r),
    lines:[`${r.molecule} ${r.active.dose}`,`${phase(r)} · W${r.week} · ${num(value(r))}${unit}`]}));
  let placing=false;
  const place=async()=>{
    if(placing||id!==renderSeq||!plot._fullLayout)return;
    placing=true;
    try {
      const {placements}=annotateReport(plot,labels,{});
      await P.relayout(plot,{annotations:placements});
    } finally {placing=false;}
  };
  plot.removeAllListeners('plotly_click');
  plot.removeAllListeners('plotly_relayout');
  plot.on('plotly_click',event=>{
    const r=comparisons.get(event.points[0]?.customdata);
    if(r)comparisonDetail(r,el('bench-detail'));
  });
  plot.on('plotly_relayout',event=>{
    if(Object.keys(event).some(k=>k.startsWith('xaxis.range')||k.startsWith('yaxis.range')||k==='autosize'))place();
  });
  await place();
}
function drawFixed(){
  const choice={metric:val('fixed-endpoint'),visit:val('fixed-visit'),context:val('fixed-context'),comparator:val('fixed-comparator')};
  const result=renderFixed(el('fixed-plot'),db.comparisons.filter(r=>r.indication_id===disease),choice,{
    name:endpoints.get(choice.metric).name,mobile:mobile.matches,config:plotConfig(),onselect:r=>comparisonDetail(r,el('fixed-detail'))
  });
  fixedRows=result.map(r=>exportRow(r,'fixed_visit',false));
  el('fixed-numbers').innerHTML=result.length?makeTable(['试验与方案','实验组','对照组','原始差值'],result.map(r=>row([
    `<button type="button" data-fixed-readout="${safe(r.id)}">${safe(r.trial)}</button><small>${safe(r.active.label)} · W${r.week}</small>`,
    num(r.value)+'%',num(r.control_value)+'%<small>'+safe(r.control.label)+'</small>',signed(r.difference_pp)+' pp'
  ]))):'';
  el('fixed-status').textContent=result.length
    ?`${result.length} 组试验内配对结果。原始百分点差可随表下载，正式调整后差值及统计检验见试验详情。`
    :'当前条件暂无对应结果。';
  el('fixed-csv').disabled=!result.length;
  el('fixed-png').disabled=!result.length||!globalThis.Plotly;
}
function drawMarket(){
  const scope=val('market-scope'),metric=val('market-metric'),window=val('market-window'),result=marketSeries(db,scope,metric,window);
  const host=el('market-chart');
  marketRows=result.points;
  host.hidden=!result.points.length;
  const fx=db.commercial.fx_source_id;
  el('market-note').innerHTML=result.points.length
    ?`${safe(result.periods[0])}–${safe(result.periods.at(-1))} · ${safe(result.names.join('、'))}。欧元与英镑按相同期间的 ECB 日度参考汇率均值折算。 ${source(fx,'ECB 汇率原件')}`
    :'当前频率下暂无共同覆盖。可切换年度查看可核实的年度数据。';
  el('market-csv').disabled=!result.points.length;
  el('market-png').disabled=!result.points.length||!globalThis.Plotly;
  if(!globalThis.Plotly||!result.points.length){if(host.data)globalThis.Plotly.purge(host);return;}
  let layer=0;
  const total=result.traces.reduce((sum,t)=>sum+t.y.at(-1),0);
  const annotations=result.traces.map(t=>{
    const y=t.y.at(-1),middle=layer+y/2;
    layer+=y;
    const brands=result.points.filter(p=>p.period===result.periods.at(-1)&&p.mechanism===t.name).map(p=>p.product).join(' / ');
    return {xref:'paper',x:1.015,y:middle,xanchor:'left',showarrow:false,
      text:`${safe(t.name)} · ${num(y,0)}${metric==='share'?'%':'m'}<br>${safe(brands)}`,font:{size:10,color:t.line.color},visible:!mobile.matches&&y/total>.085};
  });
  globalThis.Plotly.react(host,result.traces,{
    annotations,height:mobile.matches?420:455,font:{family:reportFont,color:'#173143',size:12},
    margin:{l:mobile.matches?51:80,r:mobile.matches?15:175,b:88,t:36},yaxis:{title:metric==='share'?'已覆盖样本份额（%）':'全球净销售额（百万美元）',
      gridcolor:'#e6edef',rangemode:'tozero'},
    xaxis:{type:'category',tickangle:-45,nticks:12},legend:{orientation:'h',y:-.26},hovermode:'x unified'},plotConfig());
}
function imageExport(id,filename){
  const plot=el(id);
  return globalThis.Plotly?.downloadImage(plot,{format:'png',filename,width:Math.max(740,plot.clientWidth),height:plot.clientHeight,scale:3});
}
function renderDosing(){
  const rows=[...Map.groupBy(db.comparisons.filter(r=>r.indication_id===disease&&r.week===16&&r.dosing&&
    r.endpoint_id===diseaseEndpoint[disease]&&r.control.role==='placebo'),r=>r.molecule_id).values()].map(group=>group[0]);
  el('dosing-table').innerHTML=makeTable(['药物 / 试验','疗效','负荷及诱导','维持用法','检查和剂量说明'],rows.map(r=>
    row([`${safe(r.molecule)}<small>${safe(r.trial)}</small>`,`${num(r.value)}%`,
      `${safe(r.dosing.loading||'—')}<small>${safe(r.dosing.induction)}</small>`,`${safe(r.dosing.maintenance)} · ${safe(r.route)}`,
      `${safe(r.dosing.laboratory_monitoring)} · ${source(r.dosing.source_id,'说明书')}`])));
  if(globalThis.Plotly&&rows.length)globalThis.Plotly.react(el('dosing-plot'),['注射','口服'].map(route=>{
    const data=rows.filter(r=>r.route===route);
    return {type:'scatter',mode:'markers+text',name:route,x:data.map(r=>365.25/r.dosing.days),y:data.map(r=>r.value),
      text:data.map(r=>r.molecule),textposition:'top center',marker:{size:10,color:route==='注射'?color.inject:color.oral}};
  }),{height:360,margin:{l:58,r:24,t:22,b:58},xaxis:{type:'log',title:'年化维持给药次数 · 对数坐标'},
    yaxis:{title:`${endpoints.get(diseaseEndpoint[disease]).name}（%）`,range:[0,100]},legend:{orientation:'h'}},plotConfig());
}
function renderWithdrawal(){
  const rows=disease==='ad'?db.treatment_withdrawal:[];
  el('withdrawal').hidden=!rows.length;
  el('withdrawal-table').innerHTML=makeTable(['试验','再随机人群','维持访视','继续用药 / 停药','原件'],rows.map(r=>
    row([safe(r.name),safe(r.population),`第 ${r.week} 周`,`${num(r.active)}% vs ${num(r.control)}%`,source(r.source_id,'原件')])));
}
function quarterOrdinal(period){
  const match=/^(\d{4})Q([1-4])$/.exec(period);
  return match?Number(match[1])*4+Number(match[2])-1:null;
}
function quarterLabel(n){return `${Math.floor(n/4)}Q${n%4+1}`;}
function renderSalesTrends(){
  const brand=val('sales-brand'),metric=val('sales-metric');
  const observations=db.sales.filter(r=>r.product_id===brand);
  const regionsForBrand=[...new Set(observations.map(r=>r.region))].sort((a,b)=>Number(b==='world')-Number(a==='world')||a.localeCompare(b));
  option('sales-region',regionsForBrand.map(r=>[r,regions[r]||r]));
  const relevant=observations.filter(r=>r.region===val('sales-region')).sort((a,b)=>a.period.localeCompare(b.period));
  const latest=relevant.at(-1);
  const quarterly=relevant.filter(r=>r.window==='quarter'&&r.value_basis==='net_product_sales');
  const quarter=new Map(quarterly.map(r=>[quarterOrdinal(r.period),r]));
  const min=quarterOrdinal(quarterly[0]?.period),max=quarterOrdinal(quarterly.at(-1)?.period);
  const periods=min==null?[]:Array.from({length:max-min+1},(_,n)=>min+n);
  const points=periods.map(n=>{
    const r=quarter.get(n);
    if(!r)return null;
    if(metric==='ttm'){
      const inputs=[0,1,2,3].map(i=>quarter.get(n-i));
      return inputs.every(x=>x?.currency===r.currency)?inputs.reduce((sum,x)=>sum+x.million,0):null;
    }
    if(metric==='absolute-usd')return convertUSD(r,db.commercial);
    if(metric==='absolute'||metric==='launch'||metric==='biosimilar')return r.million;
    const previous=quarter.get(n-4);
    return previous?.currency===r.currency?salesGrowth(r,previous).yoy:null;
  });
  const plot=el('sales-plot');
  const label=metric==='growth'?'同比（%）':`${metric==='absolute-usd'?'USD':latest?.currency||''} 百万`;
  const launch=db.commercial.launches?.[brand];
  const launchOrdinal=launch?quarterOrdinal(launch):null;
  const biosim=db.commercial.biosimilar?.[brand];
  const event=metric==='launch'?launchOrdinal:metric==='biosimilar'&&biosim?quarterOrdinal(biosim.period):null;
  const x=event!==null?periods.map(n=>n-event+(metric==='launch'?1:0)):periods.map(quarterLabel);
  const hasValues=points.some(v=>v!=null)&&(!['launch','biosimilar'].includes(metric)||event!==null);
  el('sales-reference').innerHTML=metric==='biosimilar'&&biosim?
    `${safe(biosim.label)} · 以所选地区的原币销售额观察趋势 ${source(biosim.source_id,'企业披露')}`:
    metric==='launch'&&launch?`以所收录首批批准季度 ${safe(launch)} 为第 1 季。图表从首个已披露销售季度起。`:'';
  if(globalThis.Plotly&&hasValues)globalThis.Plotly.react(plot,[{type:'scatter',mode:'lines+markers',
    x,y:points,connectgaps:false,line:{color:color.inject},hovertemplate:`%{x} · %{y:.2f} ${label}<extra></extra>`}],
    {height:320,title:{text:`${safe(latest.brand)} · ${label}`,x:.07},yaxis:{title:label,zerolinecolor:'#718690'},
      xaxis:{title:metric==='launch'?'批准首季起的季度数':metric==='biosimilar'?'距离事件的季度数（事件季为 0）':''},shapes:metric==='biosimilar'?[{type:'line',xref:'x',x0:0,x1:0,yref:'paper',y0:0,y1:1,line:{dash:'dot',color:'#a86d3a'}}]:[],margin:{l:74,r:23,t:55,b:55},font:{family:reportFont,size:12}},plotConfig());
  else{
    if(plot.data)globalThis.Plotly.purge(plot);
    plot.textContent='该指标目前没有可比观测。';
  }
  const computed=new Map(hasValues?periods.map((n,i)=>[quarterLabel(n),points[i]]):[]);
  salesRows=relevant.map(r=>({product:r.brand,period:r.period,period_basis:r.window,region:r.region,currency:r.currency,
    amount_million:r.million,value_basis:r.value_basis,scope:r.scope,amount_usd_million:convertUSD(r,db.commercial),reported_yoy:r.reported_yoy,cer_yoy:r.cer_yoy,series_metric:metric,
    series_value:r.window==='quarter'&&r.value_basis==='net_product_sales'?computed.get(r.period):null,source:db.sources[r.source_id].url}));
  el('sales-history').innerHTML=makeTable(['统计期','地区','口径','原币金额','报告同比','固定汇率同比','原件'],relevant.toReversed().map(r=>row([
    safe(r.period),safe(regions[r.region]||r.region),safe(({annual:'全年',quarter:'单季',half:'半年',ytd:'年初至报告期末'})[r.window]||r.window),`${num(r.million,0)} ${safe(r.currency)} 百万<small>${safe(r.scope||'产品净销售额')}</small>`,
    r.reported_yoy==null?'—':signed(r.reported_yoy)+'%',r.cer_yoy==null?'—':signed(r.cer_yoy)+'%',source(r.source_id,'披露原件')])));
}
function showApprovals(){
  el('approvals-table').innerHTML=makeTable(['日期','产品','地区','适应症','类型','申请号','原件'],
    [...db.approvals].sort((a,b)=>b.period.localeCompare(a.period)).map(r=>row([`${safe(r.period)}${r.date_basis&&r.date_basis!=='exact'?`<small>${safe(r.date_basis)}</small>`:''}`,safe(r.brand||r.product_id),
      safe(regions[r.region]),safe(db.diseases[r.indication_id]||'申请元数据，适应症待核'),safe(r.action_kind),safe(r.application||'—'),
      source(r.source_id,'监管原件')])));
}

function sales(){
  el('sales-table').innerHTML=makeTable(['产品','最新季度','全球净销售额','报告同比','固定汇率同比','来源'],latestSales().map(r=>
    row([safe(r.brand),safe(r.period),`${num(r.million,0)} ${safe(r.currency)} 百万`,
      r.reported_yoy==null?'—':signed(r.reported_yoy)+'%',r.cer_yoy==null?'—':signed(r.cer_yoy)+'%',source(r.source_id,'企业披露')])));
}
function rawSources(){
  const files=[['pathway_nodes','通路节点'],['pathway_edges','通路关系'],['pathway_context','组织与物种'],
    ['target_disease_evidence','疾病证据'],['drug_target_actions','治疗靶点'],['immunology_comparisons','试验组比较'],
    ['immunology_endpoints','临床定义'],['responder_curves','参照曲线'],['safety_analyses','安全性分析'],
    ['head_to_head_comparisons','主动对照检验'],['dosing_regimens','维持方案'],['product_sales','共享产品销售'],
    ['regulatory_events','共享审批'],['antibody_comparisons','抗体介导疾病比较'],['antibody_curves','抗体访视曲线'],
    ['immune_reset_cohorts','免疫重建队列'],['sources','共享原始来源']];
  el('raw-links').innerHTML=files.map(([id,label])=>`<a href="../data/${id}.json" target="_blank">${label} JSON</a>`).join('');
  el('definitions').innerHTML=`<ul>${items([...endpoints.values()].map(r=>`<strong>${safe(r.name)}</strong> · ${safe(r.definition)}`))}</ul>`;
}
function pipeline(){
  const candidates=db.trials.filter(t=>t.registry_ids.some(id=>id.startsWith('NCT')));
  el('pipeline-table').innerHTML=makeTable(['登记','试验','疾病','阶段','状态','主要完成日','日期类型'],candidates.map(t=>
    row([source(t.source_id,t.registry_ids[0]),safe(t.short_name||t.title),safe(t.indication_ids.map(d=>db.diseases[d]).filter(Boolean).join('、')),
      safe(phase({phase:t.phases})),safe(t.status),safe(t.primary_completion||'—'),
      t.completion_basis==='ESTIMATED'?'登记预计日期，读出日期另行核实':t.completion_basis==='ACTUAL'?'登记实际日期':'—'])));
}

function svgFile(){
  const svg=el('immune-map').querySelector('svg').cloneNode(true);
  // XMLSerializer inserts the SVG namespace; an explicit duplicate would invalidate the image.
  svg.removeAttribute('xmlns');
  return new XMLSerializer().serializeToString(svg);
}
async function mapPNG(){
  const svg=el('immune-map').querySelector('svg');
  const url=URL.createObjectURL(new Blob([svgFile()],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const image=new Image();
    image.src=url;
    await image.decode();
    const width=Number(svg.getAttribute('width')),height=Number(svg.getAttribute('height'));
    const scale=Math.min(3,Math.sqrt(34e6/(width*height)));
    const canvas=document.createElement('canvas');
    canvas.width=Math.floor(width*scale); canvas.height=Math.floor(height*scale);
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    canvas.toBlob(blob=>{if(blob)download('immune-signaling.png',blob,'image/png');});
  }finally{URL.revokeObjectURL(url);}
}
function installEvents(){
  ['map-view','map-level','map-zoom','map-disease'].forEach(id=>el(id).addEventListener('change',drawMap));
  el('map-lane').addEventListener('change',()=>{
    if(selectedNode&&val('map-lane')&&nodes.get(selectedNode).lane!==val('map-lane')){
      selectedNode=null;
      el('node-evidence').innerHTML='<p class="muted">选择一个节点查看证据。</p>';
    }
    drawMap();
  });
  el('map-reset').addEventListener('click',()=>{
    selectedNode=null;
    drawMap();
    el('node-evidence').innerHTML='<p class="muted">选择一个节点查看证据。</p>';
  });
  el('map-svg').addEventListener('click',()=>download('immune-signaling.svg',svgFile(),'image/svg+xml;charset=utf-8'));
  el('map-png').addEventListener('click',()=>mapPNG().catch(err=>{el('load-status').textContent='PNG 导出失败 · '+err.message;}));
  ['matrix-region','matrix-group'].forEach(id=>el(id).addEventListener('change',matrix));
  ['fixed-endpoint','fixed-visit','fixed-context','fixed-comparator'].forEach(id=>el(id).addEventListener('change',()=>{
    if(id==='fixed-visit'&&disease==='pso')el('fixed-comparator').value=val('fixed-visit')==='long'?'active_control':'all';
    el('fixed-detail').replaceChildren();
    drawFixed();
  }));
  el('fixed-csv').addEventListener('click',()=>exportCsv(`immunology-fixed-${disease}.csv`,fixedRows));
  el('fixed-png').addEventListener('click',()=>imageExport('fixed-plot',`immunology-fixed-${disease}`));
  ['market-scope','market-metric','market-window'].forEach(id=>el(id).addEventListener('change',()=>{
    if(id==='market-scope'&&val(id)==='bcell')el('market-window').value='annual';
    drawMarket();
  }));
  el('market-csv').addEventListener('click',()=>exportCsv('immunology-sales-by-mechanism.csv',marketRows.map(r=>({
    ...r,source:r.source_ids.map(id=>db.sources[id]?.url).filter(Boolean).join(' | '),fx_source:r.fx_source_id?db.sources[r.fx_source_id].url:null
  }))));
  el('market-png').addEventListener('click',()=>imageExport('market-chart','immunology-sales-by-mechanism'));
  el('readout-group').addEventListener('change',renderReadouts);
  el('readouts-csv').addEventListener('click',()=>exportCsv(`immunology-${disease}-readouts.csv`,readoutRows.map(r=>exportRow(r,'selected',false))));
  el('bench-csv').addEventListener('click',()=>exportCsv(`immunology-${disease}-benchmark.csv`,plotRows));
  el('bench-png').addEventListener('click',()=>globalThis.Plotly?.downloadImage(el('benchmark-plot'),{
    format:'png',filename:`immunology-${disease}-benchmark`,width:el('benchmark-plot').clientWidth,
    height:el('benchmark-plot').clientHeight,scale:3
  }));
  ['bench-endpoint','bench-scale','bench-route','bench-context','bench-window','bench-mechanism','bench-population','bench-all','bench-labels'].forEach(id=>
    el(id).addEventListener('change',renderBenchmark));
  el('bench-curves').addEventListener('change',event=>{
    if(event.target.dataset.curve){chosenCurves.set(event.target.dataset.curve,event.target.checked);renderBenchmark();}
  });
  el('sales-trends').addEventListener('toggle',()=>{if(el('sales-trends').open)renderSalesTrends();});
  ['sales-brand','sales-metric','sales-region'].forEach(id=>el(id).addEventListener('change',event=>{
    if(event.target.id==='sales-brand')el('sales-region').replaceChildren();
    renderSalesTrends();
  }));
  el('sales-csv').addEventListener('click',()=>exportCsv('immunology-product-sales.csv',salesRows));
  el('approval-evidence').addEventListener('toggle',()=>{if(el('approval-evidence').open)showApprovals();});
  el('dosing').addEventListener('toggle',()=>{if(el('dosing').open)renderDosing();});
  el('pipeline').addEventListener('toggle',()=>{if(el('pipeline').open&&!el('pipeline-table').children.length)pipeline();});
  el('source-tables').addEventListener('toggle',()=>{if(el('source-tables').open&&!el('raw-links').children.length)rawSources();});
  mobile.addEventListener('change',()=>{
    setMapLanes();
    drawMap();
    drawMarket();
    if(!el('fixed-report').hidden){drawFixed();renderBenchmark();}
  });
  document.addEventListener('click',event=>{
    const fixedReadout=event.target.closest('[data-fixed-readout]');
    if(fixedReadout){comparisonDetail(comparisons.get(fixedReadout.dataset.fixedReadout),el('fixed-detail'));return;}
    const control=event.target.closest('[data-disease],[data-jump-disease],[data-cell],[data-focus-node],[data-jump-node],[data-readout]');
    if(!control)return;
    const x=control.dataset;
    if(x.disease||x.jumpDisease){
      report(x.disease||x.jumpDisease);
      const hash=new URL(location);
      hash.searchParams.set('disease',disease);
      history.replaceState(null,'',hash);
    }else if(x.cell)showCell(x.cell);
    else if(x.focusNode||x.jumpNode){
      const id=x.focusNode||x.jumpNode;
      if(mobile.matches||val('map-lane')||nodes.get(id)?.lane==='antibody')el('map-lane').value=nodes.get(id).lane;
      if(!db.overview.nodes.some(n=>n.id===id))el('map-level').value='detail';
      selectNode(id);
      if(x.jumpNode)el('signaling').scrollIntoView();
    }else if(x.readout)comparisonDetail(comparisons.get(x.readout),el('readout-detail'));
  });
}
function setMapLanes(preferred){
  option('map-lane',[...(mobile.matches?[]:[['','全部泳道']]),...db.lanes.map(l=>[l.id,l.label])],preferred);
}
async function init(){
  const reply=await fetch('research.json');
  if(!reply.ok)throw Error('研究数据读取失败');
  db=await reply.json();
  nodes=new Map(db.pathway_nodes.map(r=>[r.id,r]));
  comparisons=new Map(db.comparisons.map(r=>[r.id,r]));
  endpoints=new Map(db.immunology_endpoints.map(r=>[r.id,r]));
  const params=new URLSearchParams(location.search);
  setMapLanes(nodes.get(params.get('target'))?.lane||(mobile.matches?'type2':''));
  option('map-disease',Object.entries(db.diseases),'ad');
  legend(el('map-legend'));
  installEvents();
  const hooks={el,safe,source,num,signed,option,exportCsv,plotConfig,imageExport,data:()=>db,endpoints:()=>endpoints};
  switchIBD=setupIBD(hooks);
  switchRespiratory=setupRespiratory(hooks);
  switchAntibody=setupAntibody(hooks);
  setupCommercial(hooks);
  renderDevelopment(hooks);
  if(nodes.has(params.get('target'))){
    if(!db.overview.nodes.some(n=>n.id===params.get('target')))el('map-level').value='detail';
    selectNode(params.get('target'));
  }
  else drawMap();
  matrix();
  signalTable();
  sales();
  drawMarket();
  const products=new Map(db.sales.map(r=>[r.product_id,r.brand]));
  option('sales-brand',[...products],params.get('product')||'dupixent');
  if(products.has(params.get('product')))el('sales-trends').open=true;
  const requested=params.get('disease');
  setEndpointGuide=connectEndpointGuide(el('ii-endpoint-guide'),el('clinical'),'ad');
  connectEndpointGuide(el('reset-endpoint-guide'),el('reset-endpoint-guide')?.closest('section'),'immune-reset');
  report(requested in diseaseEndpoint||respiratoryDiseases.has(requested)||db.antibody_comparisons?.some(r=>r.indication_id===requested)?requested:'ad');
  el('load-status').textContent=`数据整理日期 ${db.as_of} · ${db.comparisons.length} 项配对观测`;
}
init().catch(error=>{el('load-status').textContent=`加载失败 · ${error.message}`;console.error(error);});
