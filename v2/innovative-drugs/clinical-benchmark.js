import {all,chart,checks,colors,el,escape,fmt,handlePoint,index,option,rowTable,selected,sourceLink,table} from './components.js';
import {downloadControl,plotControl} from '../assets/research-export.js';
import {annotateReport,reportFont,reportHeight} from './clinical-report-layout.js';
import {estimandTag,representativeResults} from './clinical-research.js';
import {mountGap} from './clinical-gap.js';

const groups={'obesity-all':'肥胖 · 含或不含 T2D','obesity-no-t2d':'肥胖或超重 · 无糖尿病','obesity-t2d':'肥胖或超重 · T2D',
  'obesity-rerandomized':'肥胖 · 再随机剂量探索','withdrawal-runin':'随机撤药 · 导入期后','withdrawal-extension':'停药延长期子组',
  'cvd-no-t2d':'心血管病 · 无糖尿病','ckd-t2d':'慢性肾病 · T2D',t2d:'2 型糖尿病',healthy:'健康受试者'};
const metrics={weight:'治疗组体重变化',placebo_adjusted_weight:'安慰剂调整后体重变化',ae_discontinuation:'因 AE 停药',
  gi_ae:'胃肠道 AE',sae:'严重不良事件',hba1c:'HbA1c 变化',mace_hr:'MACE 风险比',kidney_composite_hr:'肾脏复合终点风险比',
  withdrawal_weight:'撤药试验随机化后体重变化',withdrawal_regain:'停药延长期体重回升',lean_mass:'瘦体重变化',fat_mass:'脂肪量变化'};
const estimateLabel=x=>({'treatment policy':'治疗策略（treatment policy）','treatment regimen':'治疗方案（treatment regimen）',
  'efficacy':'疗效估计（假定维持治疗）','trial product':'试验用药估计（trial product）','observed visit mean':'实际访视观测均值','observed extension':'延长期观察',
  'time-to-event':'事件发生时间','sponsor reported; estimand not verified':'公司顶线，估计策略待核实','safety population':'安全性分析人群'}[x]||x);
const routeNames=[['oral','口服'],['injection','注射']];
export const mechanismNames=[['single','单靶点'],['dual','双靶点'],['triple','三靶点'],['amylin','Amylin'],['combination','联合疗法']];
const metricName=x=>metrics[x]||x.replace(/^threshold_(\d+)$/,'减重 ≥$1% 达标率');
const match=(picked,value)=>picked==='all'||picked===value;
const isPolicy=new Set(['treatment policy','treatment regimen']);


const studyNames={aleniglipron:'GSBR-1290'};
const phaseNames={EARLY_PHASE1:'Ph I',PHASE1:'Ph I',PHASE2:'Ph II',PHASE3:'Ph III',PHASE4:'Ph IV'};
const palette={china:'#d27624',unknown:'#123959',ended:'#606970'};
const referenceLines={
  semaglutide:{title:'Semaglutide 2.4 mg',study:'STEP 1',color:'#2383cf',offset:[64,-19]},
  tirzepatide:{title:'Tirzepatide 15 mg',study:'SURMOUNT-1',color:'#008753',offset:[63,33]},
};
// Offsets are preferred targets for label placement. The collision pass can move them.
const labelOffsets={'semaglutide':[25,-30],'tirzepatide':[12,35],'orforglipron':[25,0],
  'aleniglipron':[-34,15],'danuglipron':[26,25]};
const formalEstimands=new Set(['efficacy','trial product','treatment regimen','treatment policy']);
const presets=[['oral-landscape','Oral Competitive Landscape'],['all-modalities','All Modalities'],
  ['full-dataset','Full Clinical Dataset']];

export async function mountClinical(meta,subset){
  const [allArms,allResults,territories,selection]=await Promise.all([table('trial_arms'),table('trial_results'),
    table('clinical_china_evidence'),table('clinical_report_selection')]);
  const arms=allArms.filter(r=>r.topic!=='oncology'&&r.topic!=='alzheimers'),results=allResults.filter(r=>r.topic!=='oncology'&&r.topic!=='alzheimers');
  const territory=index(territories);
  const rules=Map.groupBy(selection,r=>r.trial_id);
  const armBy=index(arms),trials=index(subset),molecules=index(meta.molecules),companies=index(meta.companies);
  const ids=[...new Set(arms.map(a=>a.molecule_id).filter(Boolean))];
  const rows=results.map(row=>{
    const arm=armBy.get(row.arm_id),trial=trials.get(arm.trial_id),molecule=molecules.get(arm.molecule_id);
    const china=territory.get(`${molecule?.id}/${arm.route}/obesity`);
    return {...row,arm,trial,molecule,china,company:companies.get(molecule?.company_id)};
  });
  const head=rows.filter(r=>r.arm.trial_id==='NCT06662383');
  if(head.length){
    const node=document.createElement('details');
    node.id='triumph5';
    const pairs=head.filter(r=>r.arm.molecule_id==='retatrutide').map(r=>{
      const other=head.find(x=>x.arm_id===r.comparator_arm_id&&x.group===r.group&&x.metric===r.metric);
      return [groups[r.group],metrics[r.metric]||escape(r.metric),r.value+'%',other?other.value+'%':'—',r.formal_test];
    });
    node.innerHTML='<summary>TRIUMPH-5 · 80 周活性药头对头 · 疗效及安全性</summary><p>863 人，BMI ≥35，随机双盲，每周给药至最大耐受剂量。体重为各组较基线变化，采用 efficacy estimand。总人群和亚组分列。</p>'+
      rowTable(['人群','指标','Retatrutide ≤12 mg','Tirzepatide ≤15 mg','检验'],pairs)+sourceLink(meta.sources[head[0].source_id].url,'礼来原件')+
      ' · <a href="../../drugs/?view=clinical&i=obesity&mode=matrix&trial=NCT06662383">临床比较和导出</a>';
    node.open=new URLSearchParams(location.search).get('trial')==='NCT06662383';
    el('clinical-filters').before(node);
  }
  const fitDoses=arms.filter(a=>a.molecule_id).map(a=>[a.id,`${molecules.get(a.molecule_id)?.name} · ${a.dose}`]);
  const benchmarks=[['both','两条参照曲线'],['semaglutide','STEP 1 · 司美格鲁肽'],['tirzepatide','SURMOUNT-1 · 替尔泊肽'],['none','不叠加']];
  const estimands=Array.from(new Set(rows.map(r=>r.estimand)),v=>[v,estimateLabel(v)]);
  el('clinical-filters').innerHTML=`<div class="controls clinical-presets">${option('clinical-preset','研究预设',presets,'oral-landscape')}</div><div class="controls clinical-primary">${[
    option('clinical-route','给药方式',[all(),...routeNames],'oral'),
    option('clinical-population','人群',[['obesity-no-t2d',groups['obesity-no-t2d']],['obesity-t2d','T2D（含超重或肥胖人群）'],
      all('全部人群'),...Object.entries(groups).filter(([key])=>!['obesity-no-t2d','obesity-t2d'].includes(key))],'obesity-no-t2d'),
    option('clinical-metric','体重指标',[['placebo_adjusted_weight','安慰剂调整后'],['weight','绝对减重']], 'placebo_adjusted_weight'),
    option('clinical-presentation','展示模式',[['report','Report View'],['explorer','Interactive Explorer']], 'report'),
  ].join('')}</div><details class="clinical-advanced"><summary>高级筛选 · Advanced Filters</summary><div class="controls">${[
    option('clinical-view','研究视图',[['scatter','周数与疗效'],['curves','实际访视时间曲线'],['safety','疗效与因 AE 停药'],['threshold','减重阈值达标率'],
      ['dose','剂量组与安全性'],['withdrawal','停药后体重'],['body','瘦体重与脂肪量'],['outcomes','血糖、心血管及肾脏终点']], 'scatter'),
    option('clinical-comparison','比较口径',[['descriptive','描述性比较'],['strict','严格可比']], 'descriptive'),
    option('clinical-estimand','估计策略',[['primary','各试验主要估计'],all(),['policy-family','治疗策略 / 治疗方案'],...estimands], 'primary'),
    option('clinical-mechanism','机制',[all(),...mechanismNames],'all'),
    option('clinical-company','研发企业',[all(),['cn','中国企业'],['overseas','海外企业']],'all'),
    option('clinical-cn','中国肥胖开发',[all(),['approved','已核实肥胖获批'],['verified','已核实肥胖开发'],
      ['nda-accepted','上市申请获受理'],['nda-filed','已披露提交上市申请'],['registered','临床登记'],
      ['unknown','未核实']],'all'),
    option('clinical-phase','阶段',[all(),['PHASE1','I 期'],['PHASE2','II 期'],['PHASE3','III 期']],'all'),
    option('clinical-benchmark','参照曲线',benchmarks,'both'),
    checks('clinical-molecules','选择分子',ids.map(id=>[id,molecules.get(id).name])),
    checks('clinical-doses','选择剂量组',fitDoses),
    '<label>最短周数<input id="clinical-from" type="number" min="0" max="160" placeholder="不限"></label>',
    '<label>最长周数<input id="clinical-until" type="number" min="0" max="160" placeholder="不限"></label>',
    '<label class="inline"><input id="clinical-ci" type="checkbox">置信区间</label>',
    '<label class="inline"><input id="clinical-labels" type="checkbox" checked>数据标签</label>',
  ].join('')}</div></details>`;
  const chartMode=()=>el('clinical-view').value;
  const filter=id=>el('clinical-'+id).value;
  const isBenchmark=r=>r.series_role==='benchmark';
  const isEndpoint=r=>!isBenchmark(r)&&r.series_role!=='visit-curve';
  const terminated=r=>r.development_status==='terminated'||r.molecule?.development_status==='terminated';
  const strict=()=>filter('comparison')==='strict'&&['scatter','safety'].includes(chartMode());
  function select({complete=false}={}){
    const picked=selected('clinical-molecules'),doses=selected('clinical-doses');
    const view=chartMode(),phase=filter('phase'),est=filter('estimand');
    const from=filter('from'),until=filter('until'),overlay=filter('benchmark');
    const results=rows.filter(r=>{
      if(isBenchmark(r)){
        return ['scatter','curves'].includes(view)&&overlay!=='none'&&(overlay==='both'||r.molecule?.id===overlay)&&
          r.metric===filter('metric')&&!!r.molecule;
      }
      const region=r.company?.country==='CN'?'cn':'overseas';
      if(picked.length&&!picked.includes(r.molecule?.id)||doses.length&&!doses.includes(r.arm.id))return false;
      const population=filter('population');
      const populationFits=match(population,r.group)||(population==='obesity-t2d'&&!strict()&&r.group==='t2d');
      if(!populationFits||!match(filter('route'),r.arm.route)||
        !match(filter('mechanism'),r.molecule?.mechanism)||!match(filter('company'),region)||
        !(filter('cn')==='verified'?r.china:match(filter('cn'),r.china?.status||'unknown'))||
        (phase!=='all'&&(r.phase_code?r.phase_code!==phase:!r.trial?.phases?.includes(phase))))return false;
      if((from&&(!Number.isFinite(r.week)||r.week<Number(from)))||
         (until&&(!Number.isFinite(r.week)||r.week>Number(until))))return false;
      if(view==='curves')return r.series_role==='visit-curve'&&r.metric===filter('metric')&&!!r.molecule;
      if(r.series_role==='visit-curve')return false;
      const estimandFits=(complete&&!strict()&&est==='primary')||est==='all'||(est==='primary'?!r.secondary_estimand:est==='policy-family'?isPolicy.has(r.estimand):est===r.estimand);
      if(!estimandFits&&['scatter','safety','threshold'].includes(view))return false;
      if(strict()&&(!formalEstimands.has(est)||!from||from!==until||
        !['obesity-no-t2d','obesity-t2d'].includes(filter('population'))||
        (r.metric==='placebo_adjusted_weight'&&!r.comparator_arm_id)))return false;
      if(view==='withdrawal')return r.metric.startsWith('withdrawal_');
      if(view==='body')return ['lean_mass','fat_mass'].includes(r.metric);
      if(view==='outcomes')return ['hba1c','mace_hr','kidney_composite_hr'].includes(r.metric);
      if(view==='threshold')return r.metric.startsWith('threshold_');
      if(view==='dose')return ['ae_discontinuation','sae','gi_ae'].includes(r.metric);
      return r.metric===filter('metric')&&!!r.molecule;
    });
    if(view!=='scatter'||complete||filter('preset')==='full-dataset'||doses.length)return results;
    return [...results.filter(isBenchmark),...representativeResults(results.filter(isEndpoint),rules)];
  }
  const phaseLabel=r=>r.study_phase||(r.trial?.phases||[]).map(p=>phaseNames[p]).filter(Boolean).join('/')||'阶段未披露';
  const unitLabel=r=>r.unit==='百分点'?' pp':r.unit==='%'?'%':` ${r.unit}`;
  const basisNote=()=>{
    if(strict())return filter('population')==='obesity-t2d'
      ?'严格可比仅纳入超重或肥胖合并 T2D 的人群，并要求估计策略及治疗周数相同。'
      :'严格可比要求同人群、同一估计策略及相同治疗周数。';
    return filter('estimand')==='primary'?'默认每组每时间点显示一个估计。跨试验可混用估计策略。':'跨试验描述性比较。';
  };
  const referenceNote=()=>current.some(isBenchmark)
    ?`参照为无糖尿病人群的数字化访视均值。${filter('population')!=='obesity-no-t2d'?'当前筛选人群与参照人群不完全一致。':''}${['all','primary'].includes(filter('estimand'))?'估计策略与候选药主要终点可不同。':'参照曲线与所选估计策略独立，口径可不同。'}`:'';
  const safetyFor=r=>rows.find(s=>s.arm_id===r.arm_id&&s.week===r.week&&s.group===r.group&&s.metric==='ae_discontinuation');
  let current=[];
  let sourcesPromise;
  const getSources=()=>sourcesPromise??=table('sources').then(index);
  const trialName=r=>r.trial?.short||r.trial?.title||r.arm.trial_id;
  const rowLabel=r=>`${r.molecule?.name||'安慰剂'} · ${r.arm.dose}`;
  const textHover=r=>[
    `<b>${escape(rowLabel(r))}</b>`,escape(r.company?.name),escape(trialName(r)),
    escape((r.trial?.registry_ids||[]).join(' / ')),`${escape(phaseLabel(r))} · 随机化组 n=${fmt(r.arm.n)} · ${Number.isFinite(r.week)?'第 '+r.week+' 周':'随访事件'}`,
    r.visit_n!=null?`该次访视 n=${r.visit_n}${r.comparator_n!=null?' · 安慰剂 n='+r.comparator_n:''}`:'',
    `${escape(groups[r.group]||r.group)} · ${escape(estimateLabel(r.estimand))}`,
    `${escape(metricName(r.metric))} ${fmt(r.value)} ${escape(r.unit)}`,
    r.china ? '有中国肥胖开发证据 · '+escape(r.arm.route) : r.molecule ? '该剂型的中国肥胖开发状态未核实' : '',
    terminated(r)?'该适应症研发已终止 · 保留历史结果':'',
    `因 AE 停药 ${fmt(safetyFor(r)?.value)}%`,r.origin==='digitized'?`数字化误差约 ±${r.error_pp} 个百分点`:''].filter(Boolean).join('<br>');
  async function detail(r,fromGap=false){
    const src=(await getSources()).get(r.source_id);
    const links=(r.trial?.registry_ids||[r.arm.trial_id]).filter(x=>x.startsWith('NCT')).map(x=>sourceLink('https://clinicaltrials.gov/study/'+x,x)).join('');
    const neighbors=chartMode()==='scatter'&&isEndpoint(r)?current.filter(p=>
      isEndpoint(p)&&p.id!==r.id&&p.week===r.week&&p.value===r.value):[];
    el('clinical-detail').innerHTML=`<strong>${escape(rowLabel(r))} · ${escape(trialName(r))}</strong><p>${escape(groups[r.group])} · ${escape(estimateLabel(r.estimand))} · ${escape(metricName(r.metric))} ${fmt(r.value)} ${escape(r.unit)} ${r.low!=null?`(${r.ci_level}% CI ${fmt(r.low)} 至 ${fmt(r.high)})`:''}</p>
    <p class="muted">${escape(r.locator)} · ${escape(r.method||r.origin)} ${r.p_value?' · P '+escape(r.p_value):''} ${r.arm.titration?' · '+escape(r.arm.titration):''}</p>${links}${sourceLink(src?.url,src?.title)}${sourceLink(r.china?.url,'中国肥胖开发证据')}${sourceLink(meta.sources[r.development_source_id]?.url,'终止研发公告')}
    ${r.selection?`<p>精选依据 · ${escape(r.selection.reason)} ${sourceLink(r.selection.source?.url,r.selection.source?.locator)}</p>`:''}`;
    if(neighbors.length){
      const other=document.createElement('p');
      other.append('同坐标结果 ');
      neighbors.forEach(p=>{
        const button=document.createElement('button');
        button.type='button';
        button.textContent=`${rowLabel(p)} · ${estimateLabel(p.estimand)}`;
        button.onclick=()=>void detail(p);
        other.append(button,' ');
      });
      el('clinical-detail').append(other);
    }
    el('clinical-detail').focus({preventScroll:true});
    if(fromGap)el('clinical-detail').scrollIntoView({block:'nearest'});
  }
  const refreshGap=mountGap(rows,referenceLines,{sources:meta.sources,trialName,rowLabel,estimateLabel,groups,detail});
  const recordsForExport=()=>current.map(r=>{
    const s=meta.sources[r.source_id];
    return {'试验':trialName(r),'登记号':r.trial?.registry_ids?.join(' / '),'方案号':r.trial?.protocol,'分子':r.molecule?.name||'安慰剂','公司':r.company?.name,
      '剂量':r.arm.dose,'临床阶段':phaseLabel(r),'给药':r.arm.route,'随机化组N':r.arm.n,'访视N':r.visit_n,'对照访视N':r.comparator_n,'人群':r.group,'估计策略':r.estimand,'周数':r.week,'终点':metricName(r.metric),
      '数值':r.value,'单位':r.unit,'估计标记':estimandTag(r.estimand),'CI下限':r.low,'CI上限':r.high,'CI水平':r.ci_level,'P值':r.p_value,'因AE停药率%':safetyFor(r)?.value,
      '资料类型':r.origin,'序列角色':isBenchmark(r)?'参照曲线':r.series_role||'试验结果','中国肥胖开发状态':r.china?.status||'未核实',
      '中国开发来源':r.china?.url,'研发状态':terminated(r)?'terminated':null,'终止来源':meta.sources[r.development_source_id]?.url,
      '数字化误差ppt':r.error_pp,'计算方法':r.method,'版本':r.version,'原件位置':r.locator,
      '发布日期':s?.published,'来源':s?.url,'哈希':s?.sha256,'精选依据':r.selection?.reason,
      '精选依据原件':r.selection?.source?.url,'精选依据位置':r.selection?.source?.locator};
  });
  const toolbar=el('clinical-export');
  const graph=el('efficacy-chart');
  let mode='report',layoutRequest=Promise.resolve(),renderRequest=Promise.resolve(),relabel=()=>{};
  function scheduleRender(){
    renderRequest=renderRequest.catch(()=>{}).then(render);
    return renderRequest;
  }
  const renew=()=>{
    graph.dataset.reportReady='false';
    layoutRequest=layoutRequest.catch(()=>{}).then(()=>relabel());
    return layoutRequest;
  };
  const showPlotly=()=>window.Plotly;
  const compareMode=()=>filter('presentation')==='report'&&chartMode()==='scatter';
  function makeLabels(data){
    const labels=data.filter(r=>!isBenchmark(r)).map(r=>{
      const name=['amycretin','ecnoglutide','semaglutide','hrs9531'].includes(r.molecule?.id)&&r.arm.route==='oral'
        ?'Oral '+r.molecule.name:studyNames[r.molecule?.id]||r.molecule?.name;
      const dose=(r.molecule?.id==='cagrisema'?'2.4 + 2.4 mg':r.arm.dose?.replace(/（试验胶囊剂量）/g,''))||'剂量未披露';
      const result=`${fmt(r.value).replace('-', '−')}${unitLabel(r)}`;
      const lines=[name,`${dose} · ${phaseLabel(r)} · ${result} · ${estimandTag(r.estimand)}`];
      if(terminated(r))lines[0]+=' (terminated)';
      return {id:r.id,molecule:r.molecule?.id,week:r.week,value:r.value,lines,
        priority:r.secondary_estimand?0:1,
        color:terminated(r)?palette.ended:undefined};
    });
    for(const [id,rows] of Map.groupBy(data.filter(isBenchmark),r=>r.molecule.id)){
      const curve=referenceLines[id];
      const point=[...rows].sort((a,b)=>a.week-b.week).at(-1);
      if(!curve||!point)continue;
      const lines=[curve.title,`${curve.study} · 数字化访视均值`];
      labels.push({id:'reference-'+id,priority:2,marker:false,week:point.week,value:point.value,lines,
        color:curve.color,offset:curve.offset});
    }
    return labels;
  }
  function printFootnote(compact,data,preset){
    const line=(strict()?'严格可比 · 同人群、估计策略和周数':'跨试验描述性比较')+' · '+preset;
    const refs=data.some(isBenchmark)
      ?(filter('population')!=='obesity-no-t2d'?'参照为无 T2D 人群，筛选人群与参照范围不同':
        compact?'参照为无 T2D 人群数字化访视均值，估计口径可不同':'参照为无 T2D 人群数字化访视均值，估计策略与主要终点可不同')
      :'';
    const text=[line,refs,'TP = Treatment policy · TR = Treatment regimen'].filter(Boolean).join('<br>');
    return [{xref:'paper',yref:'paper',x:0,y:1,xanchor:'left',yanchor:'bottom',yshift:47,text,
      showarrow:false,align:'left',font:{family:reportFont,size:compact?10:11,color:'#526773'}}];
  }
  function tracesFor(data,view,presentation){
    const pivot=['scatter','curves','safety'].includes(view);
    const traces=[];
    const groupsBy=Map.groupBy(data,r=>isBenchmark(r)?'benchmark:'+r.arm_id:
      (r.series_role==='visit-curve'?'visit:'+r.arm_id+':'+r.estimand:pivot?r.molecule?.id||r.arm_id:r.metric));
    for(const [i,[k,values]] of [...groupsBy].entries()){
      const benchmark=values.every(isBenchmark);
      const visit=values.every(r=>r.series_role==='visit-curve');
      const curve=benchmark?referenceLines[values[0].molecule?.id]:null;
      const order=[...values].sort((a,b)=>(a.week??0)-(b.week??0));
      const name=benchmark?`${curve?.title||rowLabel(order[0])} · ${trialName(order[0])} · 数字化访视均值`:visit?`${rowLabel(order[0])} · ${trialName(order[0])} · ${order[0].origin==='digitized'?'数字化访视均值':'逐次访视'}`:pivot?(order[0].molecule?.name||rowLabel(order[0])):metricName(k);
      const color=curve?.color||colors[i%colors.length];
      const x=order.map(r=>view==='safety'?safetyFor(r).value:pivot?r.week:
        `${r.molecule?.name||'安慰剂'} · ${r.arm.dose} / ${trialName(r)}`);
      const y=order.map(r=>r.value);
      const options={name,x,y,text:order.map(textHover),customdata:order.map(r=>r.id),
        hovertemplate:'%{text}<extra></extra>',showlegend:presentation!=='report',
        marker:{color:presentation==='report'&&!benchmark?order.map(r=>r.china?palette.china:palette.unknown):color,
          size:benchmark?0:8,opacity:.95,symbol:order.map(r=>r.china?'triangle-up':'circle')}};
      if(!pivot){
        traces.push({...options,type:'bar'});
      }else{
        const visible=presentation!=='report'&&el('clinical-labels').checked&&!benchmark&&!visit;
        traces.push({...options,type:'scatter',mode:benchmark?'lines':visit?'lines+markers':visible?'markers+text':'markers',
          line:{color,width:benchmark?2.3:2,dash:benchmark?'dash':'solid'},text:visible?order.map(rowLabel):options.text,
          hovertext:options.text,hovertemplate:'%{hovertext}<extra></extra>',textposition:'top center',
          error_y:{type:'data',symmetric:false,visible:el('clinical-ci').checked&&!benchmark,
            array:order.map(r=>r.high==null?null:r.high-r.value),arrayminus:order.map(r=>r.low==null?null:r.value-r.low)}});
      }
    }
    return {traces,groupsBy,pivot};
  }
  function reportLayout(data,traces,width,preset){
    const candidateCount=data.filter(isEndpoint).length;
    const compact=width<600;
    const maxWeek=Math.max(72,...data.map(r=>r.week??0));
    const showIntervals=el('clinical-ci').checked;
    const minWeight=Math.min(-5,...data.map(r=>showIntervals?r.low??r.value:r.value));
    const maxWeight=Math.max(0,...data.map(r=>showIntervals?r.high??r.value:r.value));
    const y=filter('metric')==='weight'?'体重变化（%）':'安慰剂调整后体重变化（百分点）';
    if(candidateCount)traces.push(
      {type:'scatter',mode:'markers',x:[null],y:[null],marker:{color:palette.china,symbol:'triangle-up',size:9},
        name:'有中国肥胖开发证据',hoverinfo:'skip',showlegend:true},
      {type:'scatter',mode:'markers',x:[null],y:[null],marker:{color:palette.unknown,symbol:'circle',size:8},
        name:'该剂型中国开发未核实',hoverinfo:'skip',showlegend:true});
    const annotations=printFootnote(compact,data,preset);
    if(!candidateCount)annotations.push({xref:'paper',yref:'paper',x:.5,y:.35,text:strict()?
      (compact?'请选择同一估计策略、具体人群<br>及相同的起止周数':'请选择单一估计策略、具体人群及相同的起止周数，或检查是否有可比结果。'):
      '当前筛选下暂无候选结果',
      showarrow:false,font:{color:'#526773',size:compact?10:12}});
    return {autosize:false,width,height:reportHeight(width,candidateCount),paper_bgcolor:'#fff',plot_bgcolor:'#fff',
      hovermode:'closest',annotations,
      margin:{l:compact?47:82,r:compact?7:22,t:compact?104:91,b:compact?70:57},font:{family:reportFont,color:'#183542',size:11},
      legend:{orientation:'h',x:0,y:0,yanchor:'top',yshift:-12,font:{size:compact?9:11},itemwidth:30},
      xaxis:{title:{text:'治疗周数',standoff:10},side:'top',range:[0,Math.ceil(maxWeek/10)*10+(compact?14:24)],
        dtick:compact?20:10,gridcolor:'#e4e8ea',zeroline:false,showline:true,linecolor:'#c5d0d6'},
      yaxis:{title:{text:y,standoff:compact?6:13},range:[Math.floor((minWeight-1.1)/5)*5,Math.max(1.2,maxWeight+1)],
        dtick:5,gridcolor:'#e4e8ea',zeroline:true,zerolinecolor:'#acb7bf',showline:true,linecolor:'#c5d0d6'},
      uirevision:['preset','metric','population','route','phase','estimand','comparison'].map(filter).join('/')};
  }
  async function applyReportLabels(target,data,footnote,showLabels){
    const labels=makeLabels(data).filter(p=>p.marker===false||showLabels);
    let result=annotateReport(target,labels,labelOffsets);
    for(let attempt=0;result.placements.length<result.visible&&attempt<3;attempt++){
      await showPlotly().relayout(target,{height:Math.ceil(target._fullLayout.height*1.24)});
      result=annotateReport(target,labels,labelOffsets);
    }
    await showPlotly().relayout(target,{annotations:[...footnote,...result.placements]});
    return result;
  }
  async function exportComplete(control){
    control.disabled=true;
    const print=document.createElement('div');
    print.className='clinical-print-chart';
    print.setAttribute('aria-hidden','true');
    try{
      await renderRequest;
      const data=select({complete:true});
      const {traces}=tracesFor(data,'scatter','report');
      const layout=reportLayout(data,traces,1560,'Full Clinical Dataset · 当前筛选');
      document.body.append(print);
      await showPlotly().newPlot(print,traces,layout,{displayModeBar:false});
      await applyReportLabels(print,data,layout.annotations,true);
      await showPlotly().downloadImage(print,{format:'png',filename:'glp1-clinical-complete',
        width:print._fullLayout.width,height:print._fullLayout.height,scale:2});
    }catch{
      el('clinical-count').textContent='完整图导出失败。可切换到 Full Clinical Dataset 后重试。';
    }finally{
      if(print.isConnected)showPlotly().purge(print);
      print.remove();
      control.disabled=false;
    }
  }

  function renderExport(){
    downloadControl(toolbar,'glp1-clinical-filtered.csv',recordsForExport);
    const png=plotControl(toolbar,graph,'glp1-clinical',current.length>0);
    if(mode!=='report')return;
    const replacement=png.cloneNode(true);
    replacement.onclick=async()=>{
      replacement.disabled=true;
      try{
        await renderRequest;
        await layoutRequest;
        await showPlotly().downloadImage(graph,{format:'png',filename:'glp1-clinical-report',width:graph.clientWidth,height:graph.clientHeight,scale:2});
      }finally{replacement.disabled=false;}
    };
    png.replaceWith(replacement);
    if(filter('preset')!=='full-dataset'){
      const full=document.createElement('button');
      full.type='button';
      full.textContent='导出完整剂量与时间点 PNG';
      full.disabled=!current.some(isEndpoint);
      full.onclick=()=>void exportComplete(full);
      toolbar.append(full);
    }
  }



  async function render(){
    const view=chartMode();
    mode=compareMode()?'report':'explorer';
    graph.dataset.reportReady='false';
    delete graph.dataset.renderedPreset;
    current=select();
    if(view==='safety')current=current.filter(r=>safetyFor(r));
    const {traces,groupsBy,pivot}=tracesFor(current,view,mode);
    let y=pivot?(filter('metric')==='weight'?'体重变化（%）':'安慰剂调整后体重变化（百分点）'):'比例（%）';
    if(mode==='report'){
      const preset=presets.find(([id])=>id===filter('preset'))[1];
      const layout=reportLayout(current,traces,graph.clientWidth,preset);
      await chart('efficacy-chart',traces,layout);
      relabel=async()=>{
        if(!compareMode())return;
        const result=await applyReportLabels(graph,current,layout.annotations,el('clinical-labels').checked);
        graph.dataset.reportLabels=String(result.placements.filter(r=>!r.name?.startsWith('reference-')).length);
        graph.dataset.reportWidth=String(graph._fullLayout.width);
        graph.dataset.reportReady='true';
      };
      await renew();
      handlePoint(graph,p=>{const r=current.find(x=>x.id===p.customdata);if(r)void detail(r);});
    }else if(view==='outcomes'){
      const chosen=[...groupsBy.keys()];
      const graphRows=chosen.map(m=>current.filter(r=>r.metric===m));
      // Use independent scales for percentage points and hazard ratios.
      graphRows.forEach((arr,i)=>{traces[i]={...traces[i],xaxis:'x'+(i?i+1:''),yaxis:'y'+(i?i+1:'')};});
      const fixed=await chart('efficacy-chart',traces,{height:Math.max(420,chosen.length*235),
        grid:{rows:Math.max(1,chosen.length),columns:1,pattern:'independent'},yaxis:{title:chosen[0]==='hba1c'?'HbA1c（百分点）':'HR'},
        yaxis2:{title:chosen[1]==='hba1c'?'HbA1c（百分点）':'HR'},yaxis3:{title:chosen[2]==='hba1c'?'HbA1c（百分点）':'HR'},margin:{l:65,r:18,t:12,b:80}});
      handlePoint(fixed,p=>{const r=current.find(x=>x.id===p.customdata);if(r)void detail(r);});
    }else{
      if(view==='withdrawal')y='体重变化（原始 % 或百分点，见图例与明细）';
      if(view==='body')y='体成分变化（原始单位，见明细）';
      const graph=await chart('efficacy-chart',traces,{x:view==='safety'?'因 AE 停药率（%）':pivot?'治疗周数':'分组与试验',y,
        ...(pivot&&view!=='safety'?{xaxis:{title:'治疗周数',side:'top',gridcolor:'#e7eeee',automargin:true}}:pivot?{}:{barmode:'group',height:520,margin:{l:68,r:15,t:16,b:155}})});
      handlePoint(graph,p=>{const r=current.find(x=>x.id===p.customdata);if(r)void detail(r);});
    }
    const points=current.filter(isEndpoint).length;
    const visits=current.length-points;
    el('clinical-context').textContent=[basisNote(),referenceNote()].filter(Boolean).join(' ');
    el('clinical-count').textContent=`${points} 条试验结果 · ${visits} 个曲线访视点。点选可追溯原件。`;
    renderExport();
    await refreshGap(view==='scatter'?current.filter(isEndpoint):[]);
    graph.dataset.renderedPreset=filter('preset');
    if(el('raw-open').open)await renderRaw();
  }
  async function renderRaw(){
    const sources=await getSources();
    el('raw-table').innerHTML=rowTable(['试验','剂量','人群','周数','估计策略','终点','数值','原件'],current.map(r=>
      [escape(trialName(r)),escape(rowLabel(r)),escape(groups[r.group]),fmt(r.week),escape(estimateLabel(r.estimand)),
      escape(metricName(r.metric)),`${fmt(r.value)} ${escape(r.unit)}`,sourceLink(sources.get(r.source_id)?.url)]));
  }
  el('clinical-filters').addEventListener('change',event=>{
    if(event.target.id==='clinical-preset'){
      const preset=filter('preset');
      el('clinical-route').value=preset==='oral-landscape'?'oral':'all';
      el('clinical-view').value='scatter';
      if(preset==='oral-landscape')el('clinical-benchmark').value='both';
      if(!strict())el('clinical-estimand').value=preset==='full-dataset'?'all':'primary';
    }
    if(event.target.id==='clinical-route'&&filter('route')!=='oral'&&filter('preset')==='oral-landscape'){
      el('clinical-preset').value='all-modalities';
    }
    if(event.target.id==='clinical-view'){
      const view=chartMode();
      if(view==='withdrawal'||view==='outcomes')el('clinical-population').value='all';
      if(view==='threshold')el('clinical-population').value='obesity-no-t2d';
    }
    if(event.target.id==='clinical-comparison'&&strict()){
      if(!formalEstimands.has(filter('estimand')))el('clinical-estimand').value='efficacy';
      if(!filter('from')&&!filter('until')){
        el('clinical-from').value='72';
        el('clinical-until').value='72';
      }
    }
    void scheduleRender();
  });
  el('raw-open').addEventListener('toggle',()=>{if(el('raw-open').open)void renderRaw();});
  await scheduleRender();
  let width=graph.clientWidth,resizeTimer;
  new ResizeObserver(()=>{
    if(Math.abs(width-graph.clientWidth)<2)return;
    width=graph.clientWidth;
    if(compareMode())graph.dataset.reportReady='false';
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{if(compareMode())void scheduleRender();},90);
  }).observe(graph);
  graph.on('plotly_relayout',event=>{
    if(compareMode()&&Object.keys(event).some(k=>/^([xy]axis\.(range|autorange))/.test(k)))void renew();
  });
}
