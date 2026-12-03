import {el,escape,fmt,rowTable} from '../components.js';
import {cohortKey,rank,isKM} from './analytics.js';

// Treatment benchmarks and consequential comparisons, ordered for reading within each tumor.
// Selection is independent of effect size. Each entry resolves against the current research data.
const featured={
  nsclc:['NCT02142738/main','NCT02578680/main','NCT02775435/main','NCT05499390/main','NCT06448312/main',
    'NCT06711900/main','NCT05840016/main','NCT05899608/squamous','NCT06396065/main','NCT04656652/main','NCT05089734/main'],
  tnbc:['NCT02819518/main','NCT05382286/main','NCT05382299/main','NCT05374512/main','NCT02574455/main'],
  urothelial:['NCT04223856/main','NCT03036098/main','NCT02256436/main','NCT03474107/main'],
  sclc:['NCT02763579/main','NCT03043872/main','NCT04234607/main','NCT06211036/main','NCT05740566/main','NCT05280470/main']
};
const phases={EARLY_PHASE1:'早期 I 期',PHASE1:'I 期',PHASE2:'II 期',PHASE3:'III 期',PHASE4:'IV 期'};
const headings=[['asset','药物及企业'],['tech','技术路线'],['trial','临床／阶段'],['setting','治疗场景／分析集'],
  ['arms','实验组／对照组'],['n','样本量'],['pfs-med','中位 PFS（月）'],['pfs-hr','PFS HR'],['os-med','中位 OS（月）'],
  ['os-hr','OS HR'],['state','OS 状态／成熟度']];
const endpointNames=['PFS','OS'];
const number=v=>Number.isFinite(v)?fmt(v):'未披露';
const effect=v=>Number.isFinite(v)?v.toFixed(2):'—';
const maturity=r=>{
  const events=Array.isArray(r?.event_count)?r.event_count.reduce((sum,v)=>sum+v,0):r?.event_count_total??r?.event_count;
  const fraction=r?.information_fraction??(Number.isFinite(events)&&r?.planned_events?events/r.planned_events:null);
  return {events,fraction};
};

function groupReadouts(data,comparison){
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

function mainRow(data,row,ui,i){
  const {comparison:c,pfs,os}=row;
  const trial=data.trial.get(c.trial_id),setting=data.setting.get(c.setting_id);
  const {names,companies}=experimentalAgents(data,c);
  const phasesLabel=trial.phases.map(p=>phases[p]).filter(Boolean).join(' / ');
  const {n,split}=sample(data,row);
  const {fraction}=maturity(os);
  const alternatives=row.versions.some(v=>v.endpoint==='OS'&&v.id!==os?.id&&v.cutoff&&(v.cutoff>=(os?.cutoff||'')));
  const detail=`readout-detail-${i}`;
  const values=[emphasis(names||ui.armName(data,c.experimental_arm_id))+tag(companies||trial.sponsor),
    `<span class="readout-route">${escape(ui.labelFor(c))}</span>`,
    `<button class="readout-toggle" type="button" aria-expanded="false" aria-controls="${detail}">${escape(ui.title(data,c))}</button>`+tag(phasesLabel),
    emphasis(setting.name)+tag((pfs||os).population),
    `${escape(ui.armName(data,c.experimental_arm_id))}${tag(c.control_arm_id?ui.armName(data,c.control_arm_id):'单臂')}`,
    emphasis(fmt(n))+(split?tag(split):''),emphasis(median(pfs,c.control_arm_id)),estimate(pfs,ui),
    emphasis(median(os,c.control_arm_id)),estimate(os,ui),
    `<span class="readout-status-badge" data-state="${escape(os?.result_status||'undisclosed')}">${escape(statusText(os,ui))}</span>`+
      (fraction!=null?tag(`${fmt(fraction*100)}%`):'')+(alternatives?tag('另有随访更新'):'')];
  return `<tr class="readout-row" data-row="${i}" data-comparison="${escape(c.id)}" data-population="${escape((pfs||os).population)}" role="row">${values.map((value,j)=>
    `<td role="cell" class="readout-${headings[j][0]}" data-label="${headings[j][1]}">${value}</td>`).join('')}</tr>
    <tr class="readout-detail" role="row" id="${detail}" hidden><td role="cell" colspan="${headings.length}"></td></tr>`;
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
  return `<div class="readout-detail-body"><div class="readout-detail-header"><div>
    <p><b>实验组</b> ${escape(regimen[0])}</p><p><b>对照组</b> ${escape(regimen[1]||'单臂')}</p>
    <p>${escape([trial.sponsor,c.region,setting.stage,setting.drivers,setting.prior_therapy].filter(Boolean).join(' · '))} ${source}</p>
    <p class="muted">${escape(c.design)}</p></div>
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

export function mountReadouts(data,ui){
  const table=el('readout-content'),button=el('readout-toggle-all');
  const rows=data.trial_comparisons.flatMap(c=>groupReadouts(data,c));
  const preferred=featured[data.tumor].flatMap(id=>rows.filter(r=>r.comparison.id===id));
  const selected=preferred.length?preferred:rows.slice(0,8);
  let expanded=false,visible=selected;
  function render(){
    visible=expanded?rows:selected;
    el('readout-count').textContent=`${visible.length} 个分析人群 · ${new Set(visible.map(r=>r.comparison.id)).size} 项治疗比较`;
    button.textContent=expanded?'返回精选':'查看全部结果';
    button.setAttribute('aria-pressed',String(expanded));
    button.hidden=selected.length===rows.length;
    table.innerHTML=visible.length?`<table class="readouts" role="table" aria-describedby="readout-method">
      <thead role="rowgroup"><tr role="row">${headings.map(([,label])=>`<th scope="col" role="columnheader">${label}</th>`).join('')}</tr></thead><tbody role="rowgroup">
      ${visible.map((r,i)=>mainRow(data,r,ui,i)).join('')}</tbody></table>`:'<p class="muted">该癌种暂无已核实的 PFS 或 OS 结果。</p>';
  }
  button.addEventListener('click',()=>{expanded=!expanded;render();});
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
