import {all,el,escape,fmt,option,rowTable} from '../components.js';
import {cohortKey,rank,isKM} from './analytics.js';
import {exportReadoutImage,exportReadoutWorkbook,hrBackground} from './readout-export.js';

const phases={EARLY_PHASE1:'早期 I 期',PHASE1:'I 期',PHASE2:'II 期',PHASE3:'III 期',PHASE4:'IV 期'};
const headings=[['asset','药物及企业'],['tech','技术路线'],['trial','临床／阶段'],['setting','治疗场景／分析集'],
  ['arms','实验组／对照组'],['n','样本量'],['pfs-med','中位 PFS（月）'],['pfs-hr','PFS HR'],['os-med','中位 OS（月）'],
  ['os-hr','OS HR'],['state','OS 状态／成熟度']];
const endpointNames=['PFS','OS'];
const lines={'1L':'一线','2L+':'后线','2L':'二线',adjuvant:'辅助',perioperative:'围手术期'};
export const regulatoryLabels={application_accepted:'已受理',priority_review:'优先审评',initial:'首次获批',indication_expansion:'适应症扩展获批',approval:'获批'};
const number=v=>Number.isFinite(v)?fmt(v):'未披露';
const effect=v=>Number.isFinite(v)?v.toFixed(2):'—';
const maturity=r=>{
  const events=Array.isArray(r?.event_count)?r.event_count.reduce((sum,v)=>sum+v,0):r?.event_count_total??r?.event_count;
  const fraction=r?.information_fraction??(Number.isFinite(events)&&r?.planned_events?events/r.planned_events:null);
  return {events,fraction};
};

export function groupReadouts(data,comparison){
  const evidence=data.resultsByComparison.get(comparison.id)||[];
  const candidates=evidence.filter(r=>!r.subgroup_id&&endpointNames.includes(r.endpoint));
  const cohorts=Map.groupBy(candidates.filter(r=>r.chart_default),cohortKey);
  return [...cohorts].map(([key,results])=>{
    const select=ep=>results.filter(r=>r.endpoint===ep).sort((a,b)=>Number(Boolean(b.formal_test))-Number(Boolean(a.formal_test))||rank(a,b))[0];
    return {comparison, pfs:select('PFS'), os:select('OS'), versions:candidates.filter(r=>cohortKey(r)===key)};
  });
}

function sample(data,row){
  const {comparison,pfs,os}=row, result=pfs||os;
  const exp=data.arm.get(comparison.experimental_arm_id)?.n,ctl=data.arm.get(comparison.control_arm_id)?.n;
  const broad=/^(?:full |squamous )?ITT$/i.test(result.population);
  const paired=Number.isFinite(exp)&&Number.isFinite(ctl);
  const n=result.analysis_n??(broad?(paired?exp+ctl:comparison.control_arm_id?null:exp):null);
  const split=paired&&n===exp+ctl?`${fmt(exp)}／${fmt(ctl)}`:null;
  return {n,split};
}

function experimentalAgents(data,comparison){
  const regimen=data.arm.get(comparison.experimental_arm_id)?.regimen_id;
  const molecules=data.regimen_components.filter(r=>r.regimen_id===regimen)
    .map(r=>data.molecule.get(r.molecule_id)).filter(Boolean);
  const relevant=molecules.filter(m=>m.mechanism===comparison.mechanism||
    (comparison.mechanism==='adc-io'&&(/adc/.test(m.mechanism)||['pd1','pdl1'].includes(m.mechanism)))||
    (comparison.mechanism==='pdl1-antiangiogenic'&&['pdl1','vegfr-tki'].includes(m.mechanism)));
  const agents=[...new Set(relevant.length?relevant:molecules.filter(m=>m.mechanism!=='chemotherapy'))];
  const names=agents.map(m=>m.name).join('＋');
  const companies=[...new Set(agents.map(m=>data.company.get(m.company_id)?.name).filter(Boolean))].join('／');
  return {names,companies};
}

const tag=(text,cls='')=>`<small${cls?` class="${cls}"`:''}>${escape(text)}</small>`;
const emphasis=text=>`<span class="readout-value">${escape(text)}</span>`;
const middle=(r,arm)=>r?.[`median_${arm}_status`]==='not_reached'?'NR':(Number.isFinite(r?.[`median_${arm}`])?fmt(r[`median_${arm}`]):'—');
const median=(r,hasControl)=>r?[middle(r,'exp'),...(hasControl?[middle(r,'ctl')]:[])].join(' / '):'—';
const estimate=(r,ui)=>emphasis(effect(r?.hr))+(r?.ci_low!=null?`<small class="readout-ci">${escape(r.ci_level||95)}% CI <span>${effect(r.ci_low)}–${effect(r.ci_high)}</span></small>`:'');
const statusText=(r,ui)=>r?ui.states[r.result_status]:'未披露';
const badge=(r,ui,extra='')=>`<span class="readout-status-badge ${extra}" data-state="${escape(r?.result_status||'undisclosed')}">${escape(statusText(r,ui))}</span>`;
const testLabel=(r,ui)=>r?`${r.formal_test?'正式检验 · ':''}${statusText(r,ui)}`:'未披露';
function updatedResult(row,primary){
  if(!primary?.cutoff)return null;
  const latest=row.versions.filter(r=>r.endpoint===primary.endpoint&&r.cutoff>primary.cutoff&&
    !r.formal_test&&Number.isFinite(r.hr)).sort(rank)[0];
  return latest&&effect(latest.hr)!==effect(primary.hr)?latest:null;
}
function updateText(row,primary,ui){
  const update=updatedResult(row,primary);
  return update?`随访 ${effect(update.hr)} · ${statusText(update,ui)} · ${update.cutoff}`:'';
}
function updatedBadge(row,primary,ui){
  const latest=updatedResult(row,primary);
  return latest?`<small class="readout-update" title="${escape(latest.cutoff)}"><span>随访 ${effect(latest.hr)}</span> · ${escape(statusText(latest,ui))}</small>`:'';
}
function asset(data,c,ui){
  const {names,companies}=experimentalAgents(data,c);
  return [names||ui.armName(data,c.experimental_arm_id),companies||data.trial.get(c.trial_id).sponsor];
}


function mainRow(data,row,ui,i){
  const {comparison:c,pfs,os}=row;
  const trial=data.trial.get(c.trial_id),setting=data.setting.get(c.setting_id);
  const [names,companies]=asset(data,c,ui);
  const interim=[pfs,os].some(r=>r?.analysis_stage==='interim')?'期中分析':'';
  const phasesLabel=trial.phases.map(p=>phases[p]).filter(Boolean).join(' / ');
  const {n,split}=sample(data,row);
  const {fraction}=maturity(os);
  const detail=`readout-detail-${i}`;
  const decisions=cnEvents(data,c);
  const values=[emphasis(names)+tag(companies)+(decisions.length?tag('中国 · '+decisions.map(x=>regulatoryLabels[x.action_kind]||x.action_kind).join(' / ')):''),
    `<span class="readout-route">${escape(ui.labelFor(c))}</span>`,
    `<button class="readout-toggle" type="button" aria-expanded="false" aria-controls="${detail}">${escape(ui.title(data,c))}</button>`+tag([phasesLabel,interim].filter(Boolean).join(' · ')),
    emphasis(setting.name)+tag([c.region,(pfs||os).population].filter(Boolean).join(' · ')),
    `${escape(ui.armName(data,c.experimental_arm_id))}${tag(c.control_arm_id?ui.armName(data,c.control_arm_id):'单臂')}`,
    emphasis(fmt(n))+(split?tag(split):''),emphasis(median(pfs,c.control_arm_id)),estimate(pfs,ui)+badge(pfs,ui,'readout-pfs-state')+updatedBadge(row,pfs,ui),
    emphasis(median(os,c.control_arm_id)),estimate(os,ui)+updatedBadge(row,os,ui),
    badge(os,ui)+(fraction!=null?tag(`${fmt(fraction*100)}%`):'')];
  const heat={7:pfs?.hr,9:os?.hr};
  return `<tr class="readout-row" data-row="${i}" data-comparison="${escape(c.id)}" data-population="${escape((pfs||os).population)}" role="row">${values.map((value,j)=>
    `<td role="cell" class="readout-${headings[j][0]}" data-label="${headings[j][1]}"${Number.isFinite(heat[j])?` style="--hr-bg:${hrBackground(heat[j])}"`: ''}>${value}</td>`).join('')}</tr>
    <tr class="readout-detail" role="row" id="${detail}" hidden><td role="cell" colspan="${headings.length}"></td></tr>`;
}

function cnEvents(data,c){
  return data.regulatory_events.filter(r=>r.region==='CN'&&r.trial_id===c.trial_id&&r.setting_id===c.setting_id);
}

function detail(data,row,ui){
  const {comparison:c,versions}=row, trial=data.trial.get(c.trial_id), setting=data.setting.get(c.setting_id);
  const other=(data.resultsByComparison.get(c.id)||[]).filter(r=>r.subgroup_id);
  const subgroups=data.biomarker_subgroups.filter(r=>r.comparison_id===c.id);
  const armIds=[c.experimental_arm_id,c.control_arm_id];
  const safety=data.trial_results.filter(r=>armIds.includes(r.arm_id)&&!['ORR','DCR','deep_response'].includes(r.metric));
  const curves=Map.groupBy(data.survival_curves.filter(isKM),r=>r.analysis_id);
  const availableCurves=versions.filter(r=>curves.has(r.id));
  const regimen=[c.experimental_arm_id,c.control_arm_id].filter(Boolean).map(id=>ui.armName(data,id));
  const source=ui.link(data,trial.source_id,trial.registry_ids.join('／'));
  const contextLinks=(c.context_source_ids||[]).map(id=>ui.link(data,id)).join(' · ');
  const milestones=cnEvents(data,c);
  const approved=milestones.find(r=>['approval','initial','indication_expansion'].includes(r.action_kind));
  const cnTnbc=milestones.length&&c.setting_id==='tnbc-io-ineligible';
  const hasCoverage=data.reimbursement.some(x=>x.version===2026&&x.scope_id===c.setting_id&&x.product_id===milestones[0]?.product_id);
  return `<div class="readout-detail-body"><div class="readout-detail-header"><div>
    <p><b>实验组</b> ${escape(regimen[0])}</p><p><b>对照组</b> ${escape(regimen[1]||'单臂')}</p>
    <p>${escape([trial.sponsor,c.region,setting.stage,setting.drivers,setting.prior_therapy].filter(Boolean).join(' · '))} ${source}</p>
    <p class="muted">${escape(c.design)}</p>
    ${c.eligibility?`<p><b>入组条件</b> ${escape(c.eligibility)}</p>`:''}
    ${c.interpretation?`<p>${escape(c.interpretation)}</p>`:''}
    ${contextLinks?`<p>${contextLinks}</p>`:''}
    ${milestones.length?`<p><b>中国审评</b> ${milestones.map(r=>
      `${escape(r.period)}（${escape(r.date_basis)}） ${ui.link(data,r.source_id,regulatoryLabels[r.action_kind]||r.action_kind)}`).join(' · ')}</p>`:''}
    ${cnTnbc?`<p><b>${approved?'中国标签':'申请范围'}</b> ${escape((approved||milestones[0]).scope)}
      ${approved?'企业公告 '+escape(approved.announcement_date)+'。一线为试验入组条件，标签未限定线次。':'审评中。'}
      </p><p><b>2026 版基本医保</b> ${hasCoverage?'见目录限定':'一线 TNBC 未列入支付范围'} · <a href="../../drugs/?view=drug&m=${escape(data.product.get(milestones[0].product_id).molecule_id)}">查看中国时间线及医保原文</a></p>`:''}</div>
    ${availableCurves.length?`<div class="readout-curve-links">${availableCurves.map(r=>
      `<a href="#km" data-km-analysis="${escape(r.id)}">查看 ${escape(r.endpoint)} KM${r.cutoff?` · ${escape(r.cutoff)}`:''}</a>`).join('')}</div>`:
      '<small>本分析集暂无公开 KM 曲线。</small>'}</div>
    <h3>终点与随访</h3>${rowTable(['终点／分析','数据截止日','随访（月）','事件数／计划','中位数（月）','HR／原文区间','统计状态及来源'],
      [...versions].sort(rank).map(r=>{const {events,fraction}=maturity(r);return [
        `${escape(r.endpoint)} · ${escape(ui.stage[r.analysis_stage]||r.analysis_stage)}${tag(r.population)}`,escape(r.cutoff||'未披露'),number(r.followup_months),
        `${escape(Array.isArray(r.event_count)?r.event_count.map(fmt).join('／'):number(events))} · ${number(r.planned_events)}${fraction!=null?tag(`${fmt(fraction*100)}%`):''}`,
        escape(median(r,c.control_arm_id)),`${effect(r.hr)}${r.ci_low!=null?tag(ui.ci(r)):''}`,
        `${escape(statusText(r,ui))}${r.formal_test?tag('正式检验'):''}${tag(r.note||'')}${ui.link(data,r.source_id,'结果原件')}`];} ))}
    <h3>安全性</h3>${safety.length?rowTable(['指标','组别','原文分析集','值','截止日及来源'],safety.map(r=>[
      escape(ui.measures[ui.safetyKey(r)]||r.metric),escape(r.arm_id===c.experimental_arm_id?'实验组':'对照组'),
      escape([r.group,r.estimand,r.analysis_n!=null?`n=${fmt(r.analysis_n)}`:null].filter(Boolean).join(' · ')),
      `${number(r.value)}${escape(r.unit||'')}`,`${escape(r.cutoff||'未披露')} · ${ui.link(data,r.source_id,'原件')}`])):'<p class="muted">当前样本暂无已核实的安全性记录。</p>'}
    <h3>亚组</h3>${subgroups.length?rowTable(['亚组','终点／分析日期','HR／原文区间','来源'],subgroups.flatMap(g=>{
      const records=other.filter(r=>r.subgroup_id===g.id);
      return records.length?records.map(r=>[escape(g.label),escape(`${r.endpoint} · ${r.cutoff||'未披露'}`),
        `${effect(r.hr)}${r.ci_low!=null?tag(ui.ci(r)):''}`,ui.link(data,r.source_id,'亚组原件')]):
        [[escape(g.label),'暂无已核实结果','—',ui.link(data,g.source_id,'亚组定义')]];
    })):'<p class="muted">当前样本暂无已核实的亚组记录。</p>'}</div>`;
}

function exportGroup(groups,data,ui){
  const ci=r=>r?.ci_low==null?'':ui.ci(r);
  return [...groups].map(([label,rows])=>({label,rows:rows.map(row=>{
    const {comparison:c,pfs,os}=row,trial=data.trial.get(c.trial_id);
    const {n,split}=sample(data,row);
    const {fraction}=maturity(os);
    const status=[testLabel(os,ui),fraction!=null?fmt(fraction*100)+'%':null].filter(Boolean).join('\n');
    const hrText=r=>[effect(r?.hr),ci(r),r===pfs?testLabel(pfs,ui):null,updateText(row,r,ui)].filter(Boolean).join('\n');
    const values=[asset(data,c,ui).join('\n'),ui.labelFor(c),[ui.title(data,c),trial.phases.map(p=>phases[p]).filter(Boolean).join(' / ')].join('\n'),
      [data.setting.get(c.setting_id).name,c.region,(pfs||os).population].filter(Boolean).join('\n'),[ui.armName(data,c.experimental_arm_id),ui.armName(data,c.control_arm_id)].join('\n'),
      [fmt(n),split].filter(Boolean).join('\n'),median(pfs,c.control_arm_id),hrText(pfs),median(os,c.control_arm_id),hrText(os),status];
    const details=[label,ui.title(data,c),trial.registry_ids.join('／'),(pfs||os).population,n, ...[pfs,os].flatMap(r=>{
      const update=updatedResult(row,r);
      return [r?.hr,r?.ci_level??(r?.ci_low!=null?95:null),r?.ci_low,r?.ci_high,testLabel(r,ui),r?.cutoff,data.source.get(r?.source_id)?.url,
        update?.hr,update?.cutoff,update?testLabel(update,ui):null,data.source.get(update?.source_id)?.url];
    }),ui.armName(data,c.experimental_arm_id),ui.armName(data,c.control_arm_id),
      ...[pfs,os].map(r=>ui.stage[r?.analysis_stage]||r?.analysis_stage),c.interpretation];
    return {values,details,hrs:[pfs?.hr,os?.hr]};
  })}));
}
const numericHeaders=['归组','试验','登记号','分析人群','样本数', ...['PFS','OS'].flatMap(ep=>
   ['HR','CI 置信水平（%）','CI 下限','CI 上限','状态','截止日','原始来源','随访 HR','随访截止日','随访状态','随访来源'].map(label=>ep+' '+label)),
   '实验组','对照组','PFS 分析阶段','OS 分析阶段','比较限制'];

export function mountReadouts(data,ui){
  const table=el('readout-content'),button=el('readout-toggle-all');
  const rows=data.trial_comparisons.flatMap(c=>groupReadouts(data,c));
  const preferred=(data.report_review?.selection?.[data.tumor]||[]).flatMap(id=>rows.filter(r=>r.comparison.id===id));
  const selected=preferred.length?preferred:rows.slice(0,8);
  let expanded=false,visible=selected,groups;
  const params=new URLSearchParams(location.search);
  const lineOptions=[...new Set(rows.map(r=>data.setting.get(r.comparison.setting_id).line).filter(Boolean))];
  const regions=[...new Set(rows.map(r=>r.comparison.region).filter(Boolean))];
  el('readout-scope').innerHTML=
    (lineOptions.length?option('readout-line','治疗线数',[all(),...lineOptions.map(line=>[line,lines[line]||line])],params.get('line')):'')+
    (regions.length?option('readout-region','试验地区',[all(),...regions.map(region=>[region,region])],
      params.get('region')==='CN'?'中国':params.get('region')):'');
  const inScope=({comparison:c})=>{
    const line=el('readout-line')?.value||'all',region=el('readout-region')?.value||'all';
    return (line==='all'||data.setting.get(c.setting_id).line===line)&&(region==='all'||c.region===region);
  };
  const grouping=el('readout-group'),xlsx=el('readout-xlsx'),png=el('readout-png');
  const groupLabel=row=>grouping.value==='asset'?asset(data,row.comparison,ui).filter(Boolean).join(' · '):
    data.setting.get(row.comparison.setting_id).name;
  const exportTitle=()=>`${data.tumors[data.tumor]} · 关键临床结果 · ${expanded?'全部结果':'精选'} · ${grouping.value==='asset'?'按药物及企业':'按治疗场景'}`;
  const filename=()=>`beyond-pd1-${data.tumor}-${grouping.value}-${expanded?'all':'featured'}`;
  xlsx.addEventListener('click',()=>exportReadoutWorkbook(filename(),exportTitle(),headings.map(([,label])=>label),
    numericHeaders,exportGroup(groups,data,ui)));
  png.addEventListener('click',()=>exportReadoutImage(filename(),exportTitle(),headings.map(([,label])=>label),exportGroup(groups,data,ui)));
  function render(){
    const eligible=rows.filter(inScope);
    const featured=selected.filter(inScope);
    groups=Map.groupBy(expanded||!featured.length?eligible:featured,groupLabel);
    visible=[...groups.values()].flat();
    xlsx.disabled=png.disabled=!visible.length;
    let i=0;
    el('readout-count').textContent=`${visible.length} 个分析人群 · ${new Set(visible.map(r=>r.comparison.id)).size} 项治疗比较`;
    button.textContent=expanded?'返回精选':'查看全部结果';
    button.setAttribute('aria-pressed',String(expanded));
    button.hidden=!featured.length||featured.length===eligible.length;
    table.innerHTML=visible.length?`<table class="readouts" role="table" aria-describedby="readout-method">
      <thead role="rowgroup"><tr role="row">${headings.map(([,label])=>`<th scope="col" role="columnheader">${label}</th>`).join('')}</tr></thead>
      ${[...groups].map(([label,records])=>`<tbody role="rowgroup"><tr class="readout-group-heading"><th scope="rowgroup" colspan="${headings.length}">${escape(label)}</th></tr>
      ${records.map(r=>mainRow(data,r,ui,i++)).join('')}</tbody>`).join('')}</table>`:'<p class="muted">该癌种暂无已核实的 PFS 或 OS 结果。</p>';
  }
  button.addEventListener('click',()=>{expanded=!expanded;render();});
  grouping.addEventListener('change',render);
  el('readout-scope').addEventListener('change',()=>{expanded=false;render();});
  table.addEventListener('click',event=>{
    const anchor=event.target.closest('a[data-km-analysis]');
    if(anchor){
      const select=el('km-curve');
      if(select&&[...select.options].some(o=>o.value===anchor.dataset.kmAnalysis)){
        select.value=anchor.dataset.kmAnalysis;
        select.dispatchEvent(new Event('change',{bubbles:true}));
      }
      return;
    }
    const row=event.target.closest('tr[data-row]');
    if(!row||(!event.target.closest('.readout-toggle')&&window.getSelection()?.toString()))return;
    const toggle=row.querySelector('.readout-toggle'),panel=el(toggle.getAttribute('aria-controls'));
    const open=panel.hidden;
    if(open&&!panel.cells[0].hasChildNodes())panel.cells[0].innerHTML=detail(data,visible[Number(row.dataset.row)],ui);
    panel.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
  });
  render();
}
