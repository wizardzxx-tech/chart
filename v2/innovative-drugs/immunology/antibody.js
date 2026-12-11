import {kineticsSummary,matchingAssociation} from './igg.js';
import {setupImmuneReset,setupChinaLandscape} from './immune-reset.js';

export const diseases={
  gmg:['gMG · 全身型重症肌无力','Generalized Myasthenia Gravis Report',
    'MG-ADL 为 0–24 分，QMG 为 0–39 分。分数下降表示改善。固定访视、周期应答、秩分析及多访视均值分别展示。'],
  igan:['IgAN · IgA 肾病','IgA Nephropathy Report',
    'UPCR 的组间相对降幅来自几何均值比。长期 eGFR 斜率、时点变化和时间加权 eGFR 保持独立。'],
  sle:['SLE · 系统性红斑狼疮','Systemic Lupus Erythematosus Report',
    'SRI-4、改良 SRI-4 与 BICLA 采用各研究的原始定义。'],
  ln:['LN · 狼疮性肾炎','Lupus Nephritis Report',
    '按研究分别显示 UPCR、肾功能、救援治疗及激素限制。完整肾脏应答由各研究定义。'],
  cidp:['CIDP','CIDP Report','先分开查看开放诱导和应答者随机撤药。各阶段的分析分母独立。'],
  itp:['ITP','Immune Thrombocytopenia Report','主要终点保留慢性 ITP 分母、应答窗口及 IV/SC 方案。']
};
const status={met:'主要终点达到',failed:'主要终点未达到',ongoing:'已登记 / 按原件追踪',noninferior:'药效学非劣效',secondary:'次要或亚组结果',descriptive:'描述性结果'};
const design={randomized_placebo:'随机安慰剂对照',randomized_active:'随机主动对照',randomized_withdrawal:'应答者随机撤药',
  single_arm:'开放标签 / 单臂',pooled_analysis:'多臂合并分析',case_series:'病例系列',registry_only:'已登记'};
const labels={
  mg_adl:'MG-ADL 变化',mg_adl_average:'MG-ADL 平均变化',mg_adl_rank:'最差秩 MG-ADL',qmg:'QMG 变化',qmg_average:'QMG 平均变化',
  mg_adl_response:'MG-ADL 应答率',qmg_response:'QMG 应答率',minimal_disease:'最小疾病表现',igg_total:'总 IgG',
  mg_adl_per_10_pct_igg:'IgG 每下降 10% 的 MG-ADL 关联（分）',achr_ab:'AChR 自身抗体变化',
  egfr_prespecified_slope:'W4 起算预设 eGFR 斜率',egfr_post_hoc_slope:'基线起算事后 eGFR 斜率',
  egfr_time_weighted_delta:'时间加权平均 eGFR 变化',
  upcr_pct:'UPCR 较基线变化',upcr_ratio:'UPCR 较基线比值',egfr_total_slope:'总 eGFR 斜率',egfr_chronic_slope:'慢性 eGFR 斜率',
  egfr_pct:'eGFR 较基线变化',egfr_time_weighted_ratio:'时间加权 eGFR 比率',egfr_delta:'eGFR 变化',
  gdiga1_pct:'Gd-IgA1 变化',serum_iga_pct:'血清 IgA 变化',serum_igm_pct:'血清 IgM 变化',
  sri4:'SRI-4',modified_sri4:'改良 SRI-4',bicla:'BICLA',crr:'完全肾脏应答',perr:'主要肾脏应答（PERR）',prr:'部分肾脏应答',
  low_steroid_crr:'低剂量激素下肾脏应答',cidp_eci:'确认临床改善',cidp_relapse_hr:'首次恶化 HR',
  cidp_relapse_pct:'aINCAT 恶化比例',platelet_sustained:'持续血小板应答'
};
const points=new Set(['mg_adl','mg_adl_average','qmg','qmg_average','mg_adl_per_10_pct_igg']);
const ratioReadings=new Set(['upcr_ratio','egfr_time_weighted_ratio','cidp_relapse_hr']);
const pdTypes={igg:['igg_total','总 IgG 较基线变化（%）'],achr:['achr_ab','抗 AChR 较基线变化（%）'],
  'igg-absolute':['igg_absolute','总 IgG 浓度较基线变化（g/L）'],albumin:['albumin_pct','血清白蛋白较基线变化（%）']};
const ratioResult=p=>p.statistic?.toLowerCase().includes('geometric');
const palette={met:'#236e6a',failed:'#a04936',secondary:'#586b9b',noninferior:'#786037',descriptive:'#6b728c'};
const qualifiers={randomized_placebo:'对安慰剂',randomized_active:'对主动药'};
const renalUnit='mL/min/1.73 m²/年';
function metricUnit(p){
  if(p.number_kind==='events')return ' 人';
  if(ratioReadings.has(p.key)||p.key==='albumin')return '';
  if(points.has(p.key))return ' 分';
  if(p.key==='mg_adl_rank')return ' 秩';
  if(p.key.endsWith('_slope'))return ' '+renalUnit;
  if(p.key==='egfr_delta'||p.key==='egfr_time_weighted_delta')return ' mL/min/1.73 m²';
  return '%';
}
export function proteinuriaEffect(row,outcome,estimate=outcome.estimate){
  if(row.design!=='randomized_placebo'||!['upcr_pct','upcr_ratio'].includes(outcome.key)||!Number.isFinite(estimate))return null;
  if(outcome.effect_type==='adjusted_percent_difference')return -estimate;
  return ratioResult(outcome)&&estimate>0?(1-estimate)*100:null;
}
export function fixedMGEffect(row,p){
  return row.design==='randomized_placebo'&&p.key==='mg_adl'&&p.role==='primary'&&Number.isFinite(p.week)&&
    p.values.every(Number.isFinite)&&Number.isFinite(p.estimate)?p.estimate:null;
}
const evidenceStatus=r=>r.metrics.some(p=>p.values.some(Number.isFinite)||Number.isFinite(p.estimate))?'numeric':
  r.status==='failed'?'failure_without_values':'registry_only';
const evidenceLabel={numeric:'有数值',failure_without_values:'主要终点未达到 · 具体数值尚未收录',registry_only:'只有登记 · 暂无已收录结果'};
const observedVisit=p=>p.visit||('W'+String(Math.round(p.week*100)/100));
const visit=p=>p.week??(p.window.startsWith('M9')?9*365.25/12/7:null);

export function setupAntibody(api){
  const {el,safe,source,num,option,exportCsv,imageExport,plotConfig}=api;
  const db=api.data();
  const all=db.antibody_comparisons||[];
  const nav=el('antibody-navigation');
  const withResults=new Set(all.filter(r=>r.metrics.length).map(r=>r.indication_id));
  const P=globalThis.Plotly;
  let disease,shown=[],chartRows=[];
  function table(headers,rows,asCards=false){
    if(!rows.length)return '<p class="muted">此筛选下暂无可显示的原始结果。</p>';
    return `<div class="table-wrap"><table class="ii-table ${asCards?'clinical-table ab-table':''}"><thead>
      <tr>${headers.map(h=>`<th scope="col">${safe(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r)=>{
        if(typeof r==='string')return `<tr class="group"><th scope="rowgroup" colspan="${headers.length}">${safe(r)}</th></tr>`;
        return `<tr>${r.map((v,i)=>`<td>${asCards&&i>2?`<span class="clinical-mobile-label">${safe(headers[i])}</span>`:''}${v}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table></div>`;
  }
  const product=r=>db.molecules[r.molecule_id];
  const trialUrl=id=>'https://clinicaltrials.gov/study/'+id;
  const signed=(v,places=2)=>v==null?'—':(v>0?'+':'')+num(v,places);
  const unitValue=(v,unit,places=2)=>v==null?'—':num(v,places)+unit;
  const paired=(p,unit=metricUnit(p))=>p.values.map(v=>p.key==='upcr_pct'&&Number.isFinite(v)
    ?v.toLocaleString('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:2})+unit:unitValue(v,unit)).join(' vs ');
  const nText=n=>n?.some(x=>x!=null)?n.map(x=>num(x,0)).join(' vs '):'—';
  const ci=(p,lim=p.ci)=>lim?` · ${p.ci_level}% CI ${num(lim[0],3)}–${num(lim[1],3)}`:'';
  const emphasize=r=>r.status==='failed'?'resp-failed':r.status==='met'?'resp-met':'';
  const sourceUrl=id=>db.sources[id]?.url;
  const metricsIn=(r,predicate)=>r.metrics.filter(predicate);
  function display(r,p){
    if(p.analysis_status==='pending')return `<div class="ab-outcome">${safe(p.label)} · <strong>结果待公布</strong><small>${safe(p.analysis_layer)} · ${source(p.source_id,'登记方案')}</small></div>`;
    const displayEffect=proteinuriaEffect(r,p);
    const pval=p.p?(' · P '+safe(p.p)):'';
    const estimate=(p.number_kind==='events'||p.statistic==='HR'||p.statistic==='RR')?num(p.estimate,3):signed(p.estimate,3);
    const effect=p.estimate==null?'':displayEffect==null||p.effect_type==='adjusted_percent_difference'
      ? `<small>${safe(p.statistic||'效应')} ${estimate}${ci(p)}${pval}</small>`
      : `<small>相对安慰剂下降 ${num(displayEffect,1)}%${p.ci?` · ${p.ci_level}% CI ${num((1-p.ci[1])*100,1)}–${num((1-p.ci[0])*100,1)}%`:''}${pval}</small>`;
    return `<div class="ab-outcome">${safe(labels[p.key]||p.label)} · <strong>${paired(p)}</strong><small>${safe(p.window)} · n=${nText(p.n)}${p.analysis_layer?' · '+safe(p.analysis_layer):''}</small>${effect}</div>`;
  }
  function detail(r){
    const basics=Object.entries(r.baseline||{}).map(([key,val])=>`<p>${safe(key)}基线 · ${safe(val)}</p>`).join('');
    const measures=r.metrics.map(p=>`<p><strong>${safe(labels[p.key]||p.label)}</strong> · ${safe(p.label)}${p.definition?' · '+safe(p.definition):''} · ${source(p.source_id,'终点原件')} ${(p.supporting_source_ids||[]).map(id=>source(id,'补充材料')).join(' ')}</p>`).join('');
    const harms=r.safety.map(p=>`<p>${safe(p.label)} · ${p.values.map((v,i)=>v+'/'+p.n[i]).join(' vs ')}
      <small>${safe(p.population)} · ${safe(p.window)} · ${safe(p.groups.join(' vs '))}</small>${source(p.source_id,'安全性原件')}</p>`).join('');
    return `<details><summary>定义、基线与安全性</summary>${basics}${r.notes?`<p>${safe(r.notes)}</p>`:''}${measures}${harms}</details>`;
  }
  function csvRow(r,p){
    return {disease:r.indication_id,trial:r.label,nct:r.trial_id,drug:product(r).name,mechanism:product(r).mechanism,
      regimen:r.dose,route:r.route,retreatment:r.repeat,design:r.design,setting:r.setting,population:r.population,background:r.background,
      status:r.status,evidence_status:evidenceStatus(r),control:r.control,endpoint:p?.key,name:p?.label,role:p?.role,window:p?.window,study_week:p?.week,
      visit_day:p?.visit_day,day_origin:p?.day_origin,plot_conversion:p?.plot_conversion,analysis_type:p?.analysis_type,analysis_layer:p?.analysis_layer,
      start_week:p?.start_week,end_week:p?.end_week,analysis_status:p?.analysis_status,effect_type:p?.effect_type,number_kind:p?.number_kind,supporting_sources:p?.supporting_source_ids?.map(sourceUrl).join(' | '),
      active:p?.values?.[0],control_value:p?.values?.[1],n_active:p?.n?.[0],n_control:p?.n?.[1],statistic:p?.statistic,effect:p?.estimate,
      percent_placebo_adjusted:p?proteinuriaEffect(r,p):null,confidence_level:p?.ci_level,ci_lower:p?.ci?.[0],ci_upper:p?.ci?.[1],
      p_value:p?.p,definition:p?.definition,baseline:r.baseline?JSON.stringify(r.baseline):null,source:sourceUrl(p?.source_id||r.source_id),
      safety:r.safety.length?JSON.stringify(r.safety.map(s=>({...s,source:sourceUrl(s.source_id)}))):null};
  }
  function renderTable(){
    const order=disease==='gmg'?[['mg_adl','mg_adl_average','mg_adl_response','mg_adl_rank','minimal_disease'],['qmg','qmg_average','qmg_response']]:
      disease==='igan'?[['upcr_pct','upcr_ratio'],['egfr_total_slope','egfr_chronic_slope','egfr_delta','egfr_pct','egfr_time_weighted_ratio']]:
      disease==='ln'?[['perr','crr','prr','low_steroid_crr'],['egfr_delta']]:[[],[]];
    const specific=disease==='gmg'||disease==='igan'||disease==='ln';
    const headers=['药物及机制','试验及设计','治疗场景与分析人群',
      disease==='gmg'?'MG-ADL / 复合应答':disease==='igan'?'尿蛋白':disease==='ln'?'肾脏应答':'主要临床终点',
      disease==='gmg'?'QMG / 药效学':disease==='igan'||disease==='ln'?'肾功能及其他指标':'其他结局',
      '统计状态及原件'];
    const groups=Map.groupBy(shown,r=>r.design==='single_arm'?'单臂证据':r.design==='randomized_active'?'主动药对照':r.setting);
    const out=[...groups].flatMap(([group,rs])=>[group,...rs.map(r=>{
      const a=metricsIn(r,p=>specific?order[0].includes(p.key):p.role==='primary'||p.role==='descriptive');
      const aa=new Set(a.map(p=>p.key));
      const b=r.metrics.filter(p=>!aa.has(p.key)&&p.key&&p.number_kind!=='events');
      return [
        `<strong>${safe(product(r).name)}</strong><small>${safe(product(r).company)} · ${safe(product(r).mechanism)}<br>${safe(r.dose)}</small>`,
        `${safe(r.label)}<small>${safe(r.phase?'Phase '+r.phase:'')} · ${safe(design[r.design])}</small><a href="${trialUrl(r.trial_id)}">${safe(r.trial_id)}</a>`,
        `${safe(r.population)}<small>${safe(r.background||'')}${r.control?' · 对照 '+safe(r.control):''}</small>`,
        a.map(p=>display(r,p)).join('')||'—',b.map(p=>display(r,p)).join('')||'—',
        `<strong class="${emphasize(r)}">${safe(status[r.status])}</strong><small>${safe(evidenceLabel[evidenceStatus(r)])}${r.trial_status?' · '+safe(r.trial_status):''}</small>`+
          source(r.source_id,'试验原件')+detail(r)
      ];
    })]);
    el('ab-table').innerHTML=table(headers,out,true);
    el('ab-note').textContent=`${new Set(shown.map(r=>r.trial_id)).size} 项登记试验 · ${shown.length} 组报告。 ${diseases[disease][2]}`;
    el('ab-csv').disabled=!shown.length;
    const eventRows=shown.flatMap(r=>r.metrics.filter(p=>p.number_kind==='events').map(p=>[safe(r.label),
      safe(p.label),display(r,p),safe(p.definition),source(p.source_id,'原件')]));
    el('ab-kidney-events').hidden=disease!=='igan'||!eventRows.length;
    el('ab-kidney-table').innerHTML=eventRows.length?table(['试验','长期临床事件','实验组 vs 对照','事件定义','原件'],eventRows,true):'';
    const reviewDates=db.immunology_catalysts.filter(r=>r.event_type==='fda_target_action'&&r.indication_id===disease);
    el('ab-review').hidden=!reviewDates.length;
    el('ab-review-table').innerHTML=reviewDates.length?table(['药物','审评事项','FDA 目标决定日','来源'],reviewDates.map(r=>[
      safe(product(r).name),safe(r.label),safe((r.date_relation==='no_later_than'?'不晚于 ':'')+r.period),source(r.source_id,'公告')]),true):'';
    const molecules=new Set(shown.map(r=>r.molecule_id));
    const dosing=shown.filter(r=>r.route&&r.repeat).map(r=>[safe(product(r).name),safe(r.label),safe(r.dose),safe(r.repeat),source(r.source_id,'原件')]);
    const approvals=db.approvals.filter(r=>r.indication_id===disease&&molecules.has(r.molecule_id||r.molecule_ids?.[0]));
    el('ab-regimen').innerHTML=table(['药物','研究','已核实治疗方案','维持与再次给药','原件'],dosing)+
      (approvals.length?'<h4>监管记录</h4>'+table(['产品','市场','批准时间','批准口径','来源'],approvals.map(r=>[
        safe(r.product||r.product_id),safe(r.region),safe(r.period),safe(r.scope||r.note||r.action_kind),source(r.source_id,'原件')])):'');
  }
  function plot(traces,layout){
    const host=el('ab-plot');
    el('ab-png').disabled=!traces.length||!P;
    el('ab-chart-csv').disabled=!chartRows.length;
    if(!traces.length||!P){
      if(host.data)P?.purge(host);
      host.textContent='所选条件暂无符合此图表定义的数据。';
      return;
    }
    P.react(host,traces,{height:405,margin:{t:20,b:80,l:80,r:25},paper_bgcolor:'#fff',plot_bgcolor:'#fff',
      font:{family:'Arial, PingFang SC, sans-serif',size:12,color:'#183544'},legend:{orientation:'h',y:-.26},...layout},plotConfig());
  }
  function marker(rows,color,mapping){
    return {type:'scatter',mode:'markers',x:rows.map(x=>x.x),y:rows.map(x=>x.y),
      name:mapping,text:rows.map(x=>safe(x.label)),marker:{size:10,color},hovertemplate:'%{text}<extra>%{fullData.name}</extra>',
      error_y:{type:'data',symmetric:false,array:rows.map(x=>x.hi==null?0:x.hi-x.y),
        arrayminus:rows.map(x=>x.lo==null?0:x.y-x.lo)}};
  }
  function renderCharts(){
    const visible=['gmg','igan'].includes(disease);
    el('ab-analysis').hidden=!visible;
    if(!visible)return;
    const mode=el('ab-chart-mode').value;
    el('ab-additional').innerHTML='';
    const pdMode=pdTypes[mode];
    el('ab-pd-population-label').hidden=!pdMode;
    if(pdMode){
      const [metric,ylabel]=pdMode,populationType=el('ab-pd-population').value;
      el('ab-chart-title').textContent=mode==='igg'?'IgG Reduction & Recovery':ylabel;
      el('ab-chart-note').textContent=populationType==='healthy'
        ?'健康受试者单列。点为实际访视，折线只连接同一组原始观测。'
        :'按试验和方案画实测访视。实测阈值取首次观测访视；共同期 AUC 采用观测范围内线性梯形积分。';
      const comparisons=new Set(shown.map(r=>r.id));
      const trials=new Set(shown.map(r=>r.trial_id));
      const match=c=>c.metric===metric&&(c.population_type||'patient')===populationType&&
        (populationType==='healthy'||(c.comparison_id?comparisons.has(c.comparison_id):trials.has(c.trial_id)));
      const curves=(db.antibody_curves||[]).filter(match);
      const points=(db.antibody_pd_landmarks||[]).filter(match);
      const summaries=new Map(kineticsSummary(curves).map(x=>[x.curve.id,x]));
      chartRows=curves.flatMap(c=>c.points.map(p=>{
        const k=summaries.get(c.id);
        return {trial:c.trial_id,cohort:c.population,population_type:populationType,metric:c.metric,origin:c.origin,dose:c.dose,cycle:c.cycle,...p,
          dose_weeks:c.dose_weeks.join(' / '),source:sourceUrl(c.source_id),first_observed_50:k?.first?.week,
          first_observed_recovery_90:k?.recovery?.week,common_auc:k?.auc,auc_start_week:k?.start,auc_end_week:k?.end};
      })).concat(points.map(({source_id,...point})=>({...point,origin:'published_landmark',source:sourceUrl(source_id)})));
      const traces=curves.map(c=>({type:'scatter',mode:'lines+markers',x:c.points.map(p=>p.week),y:c.points.map(p=>p.value),
        name:c.label,customdata:c.points.map(p=>[p.n??'—',c.population,observedVisit(p),c.dose_weeks.join(' / ')]),
        hovertemplate:'%{customdata[2]} · %{y:.2f}<br>%{customdata[1]} · n=%{customdata[0]}<br>方案给药周 %{customdata[3]}<extra>%{fullData.name}</extra>'}));
      if(points.length)traces.push({type:'scatter',mode:'markers',x:points.map(p=>p.week),y:points.map(p=>p.value),
        name:'独立访视或周期',marker:{symbol:'diamond-open',size:11},text:points.map(p=>p.label+' · '+p.visit),
        hovertemplate:'%{text} · %{y:.2f}<extra></extra>'});
      const schedules=[...new Set(curves.map(c=>c.dose_weeks.join(',')))];
      const doses=schedules.length===1?curves[0].dose_weeks:[];
      plot(traces,{xaxis:{title:'从首剂起算的周数'},yaxis:{title:ylabel,zeroline:true},
        shapes:doses.map(x=>({type:'line',x0:x,x1:x,y0:0,y1:.1,yref:'paper',line:{color:'#80959c',width:1,dash:'dash'}}))});
      if(summaries.size)el('ab-additional').innerHTML=table(['试验及方案','实测降幅 ≥50%','降幅后实测恢复 ≥90% 基线','共同期 IgG 抑制 AUC（%·周）','原件'],
        [...summaries.values()].map(k=>[safe(k.curve.label),k.first?safe(observedVisit(k.first)):'—',
          k.recovery?safe(observedVisit(k.recovery)):'—',k.auc==null?'—':num(k.auc,2)+' · W'+num(k.start,2)+'–W'+num(k.end,2),
          source(k.curve.source_id,'原件')]),true);
      if(points.length)el('ab-additional').innerHTML+=table(['研究与人群','方案','观测及口径','原件'],points.map(p=>[
        safe(p.label)+'<small>'+safe(p.population)+'</small>',safe(p.dose),num(p.value)+' · '+safe(p.visit)+'<small>'+safe(p.note||'')+'</small>',
        source(p.source_id,'原件')]),true);
    }else if(mode==='igg-clinical'){
      el('ab-chart-title').textContent='IgG Reduction vs. Clinical Efficacy';
      el('ab-chart-note').textContent='使用研究登记按同一访视成对分析的系数。AChR 阳性亚组与总体重叠。系数代表该分析内关联。';
      const results=(db.antibody_igg_associations||[]).filter(r=>matchingAssociation(shown,r));
      chartRows=results.map(r=>({...r,source:sourceUrl(r.source_id)}));
      plot(results.length?[{type:'bar',orientation:'h',x:results.map(r=>r.mg_adl_per_10_pct_igg),y:results.map(r=>r.population),
        name:'Vivacity-MG II 期 · D57',text:results.map(r=>`${r.mg_adl_per_10_pct_igg} · n=${r.n}`),textposition:'inside',marker:{color:'#336771'}}]:[],
        {height:285,margin:{l:155,r:25,t:15,b:70},xaxis:{title:'总 IgG 每下降 10% 对应的 MG-ADL 变化（分）',zeroline:true}});
      el('ab-additional').innerHTML=results.map(r=>`<p>${safe(r.label)} · ${safe(r.population)} · ${safe(r.window)} · ${source(r.source_id,'成对分析原件')}</p>`).join('');
    }else if(mode==='mg-gap'||mode==='mg-absolute'){
      const absolute=mode==='mg-absolute';
      el('ab-chart-title').textContent='MG-ADL Efficacy Benchmark';
      el('ab-chart-note').textContent='仅绘制固定主要访视的随机安慰剂比较。负值表示改善。表格另列周期应答、范围均值、亚组及秩分析。';
      const matches=shown.flatMap(r=>r.metrics.filter(p=>fixedMGEffect(r,p)!=null).map(p=>({r,p})));
      const observations=matches.flatMap(({r,p})=>(absolute?p.values:[p.estimate]).map((v,i)=>({
        x:p.week,y:v,lo:absolute?null:p.ci?.[0],hi:absolute?null:p.ci?.[1],
        label:`${r.label} · ${r.dose} · ${r.population} · ${p.visit_day?'D'+p.visit_day+'（约 W'+p.week+'）':'W'+p.week} · ${num(v,2)} 分`,
        name:absolute?(i?'安慰剂':'实验组'):r.setting, color:absolute?(i?'#7d8b99':'#245a86'):r.setting==='单周期'?'#22695e':'#245a86'
      })));
      const traces=[...Map.groupBy(observations,r=>r.name)].map(([name,rows])=>marker(rows,rows[0].color,name));
      chartRows=matches.map(({r,p})=>csvRow(r,p));
      plot(traces,{xaxis:{title:'治疗周数',rangemode:'tozero'},yaxis:{title:absolute?'较基线变化（分）':'安慰剂调整后变化（分）',zeroline:true}});
    }else if(mode==='upcr'){
      el('ab-chart-title').textContent='相对安慰剂 UPCR 降幅';
      el('ab-chart-note').textContent='优先取原文模型调整后的相对降幅。若原文给出几何均值比，则以 1 减去该比值。按月报告的访视换算为近似周数，CSV 保留原访视。';
      const matches=shown.flatMap(r=>r.metrics.filter(p=>proteinuriaEffect(r,p)!=null&&visit(p)!=null).map(p=>({r,p})));
      const observations=matches.map(({r,p})=>{
        const y=proteinuriaEffect(r,p),lo=p.ci?proteinuriaEffect(r,p,p.ci[1]):null,hi=p.ci?proteinuriaEffect(r,p,p.ci[0]):null;
        const interval=lo!=null&&hi!=null?` · ${p.ci_level}% CI ${num(lo,1)}–${num(hi,1)}%`:'';
        return {x:visit(p),y,lo,hi,label:`${r.label} · ${p.window} · ${num(y,1)}%${interval}`,
          mechanism:product(r).mechanism,color:palette[r.status]||'#245a86'};
      });
      chartRows=matches.map(({r,p})=>({...csvRow(r,p),plot_week:visit(p)}));
      plot([...Map.groupBy(observations,o=>o.mechanism)].map(([name,rows])=>marker(rows,rows[0].color,name)),
        {xaxis:{title:'治疗周数（M9 按日历月近似）',rangemode:'tozero'},yaxis:{title:'相对安慰剂降低（%）',zeroline:true}});
      const slopes=shown.flatMap(r=>r.metrics.filter(p=>p.key.endsWith('_slope')).map(p=>({r,p})));
      el('ab-additional').innerHTML='<h4>长期 eGFR 斜率</h4>'+table(['试验 / 研究设计','斜率口径 / 观察期','实验组 vs 对照','出处'],slopes.map(({r,p})=>[
        safe(r.label)+'<small>'+safe(design[r.design])+'</small>',safe(labels[p.key]||p.label)+'<small>'+safe(p.window)+'</small>',display(r,p),source(p.source_id,'原件')]));
    }
  }
  function render(){
    if(!disease)return;
    const criteria=[['ab-setting','setting'],['ab-mechanism','mechanism']];
    const scope=el('ab-scope').value;
    const scoped=all.filter(r=>r.indication_id===disease&&(scope==='all'||
      (scope==='registered')===(evidenceStatus(r)==='registry_only')));
    for(const [id,field] of criteria){
      const options=[...new Set(scoped.map(r=>field==='mechanism'?product(r).mechanism:r[field]))];
      option(id,[['all','全部'],...options.map(t=>[t,t])]);
    }
    shown=scoped.filter(r=>criteria.every(([id,key])=>el(id).value==='all'||el(id).value===(key==='mechanism'?product(r).mechanism:r[key])));
    renderTable();
    renderCharts();
  }
  nav.innerHTML=Object.entries(diseases).filter(([id])=>withResults.has(id)).map(([id,[caption]])=>
    `<button type="button" data-disease="${id}" aria-pressed="false">${safe(caption)}</button>`).join('');
  setupImmuneReset(api,table);
  setupChinaLandscape(api,table);
  el('ab-path-link').addEventListener('click',()=>{el('map-lane').value='antibody';el('map-lane').dispatchEvent(new Event('change'));});
  ['ab-scope','ab-setting','ab-mechanism'].forEach(id=>el(id).addEventListener('change',render));
  for(const id of ['ab-chart-mode','ab-pd-population'])el(id).addEventListener('change',renderCharts);
  el('ab-csv').addEventListener('click',()=>exportCsv(disease+'-clinical.csv',shown.flatMap(r=>r.metrics.length?r.metrics.map(p=>csvRow(r,p)):[csvRow(r,null)])));
  el('ab-chart-csv').addEventListener('click',()=>exportCsv(disease+'-'+el('ab-chart-mode').value+'.csv',chartRows));
  el('ab-png').addEventListener('click',()=>imageExport('ab-plot',disease+'-'+el('ab-chart-mode').value));
  return id=>{
    disease=withResults.has(id)?id:null;
    el('antibody-report').hidden=!disease;
    if(!disease)return false;
    el('ab-title').textContent=diseases[disease][1];
    el('ab-scope').value='readouts';
    el('ab-setting').value='all';
    el('ab-mechanism').value='all';
    el('ab-pd-population').value='patient';
    const modes=disease==='gmg'?[['mg-gap','安慰剂调整后 MG-ADL'],['mg-absolute','各组绝对 MG-ADL'],['igg','IgG 下降与恢复'],['achr','抗 AChR 变化'],['igg-absolute','总 IgG 变化（g/L）'],['albumin','白蛋白变化'],['igg-clinical','IgG 与临床的同访视分析']]:
      disease==='igan'?[['upcr','相对安慰剂 UPCR 降幅']]:[];
    option('ab-chart-mode',modes,modes[0]?.[0]);
    render();
    return true;
  };
}
