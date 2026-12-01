import {all,chart,checks,colors,el,escape,fmt,handlePoint,index,option,pairs,rowTable,selected,sourceLink,table} from './components.js';
import {downloadControl,plotControl} from '../assets/research-export.js';

const groups={'obesity-no-t2d':'肥胖或超重 · 无糖尿病','obesity-t2d':'肥胖或超重 · T2D',
  'obesity-rerandomized':'肥胖 · 再随机剂量探索','withdrawal-runin':'随机撤药 · 导入期后','withdrawal-extension':'停药延长期子组',
  'cvd-no-t2d':'心血管病 · 无糖尿病','ckd-t2d':'慢性肾病 · T2D',t2d:'2 型糖尿病'};
const metrics={weight:'治疗组体重变化',placebo_adjusted_weight:'安慰剂调整后体重变化',ae_discontinuation:'因 AE 停药',
  gi_ae:'胃肠道 AE',sae:'严重不良事件',hba1c:'HbA1c 变化',mace_hr:'MACE 风险比',kidney_composite_hr:'肾脏复合终点风险比',
  withdrawal_weight:'撤药试验随机化后体重变化',withdrawal_regain:'停药延长期体重回升',lean_mass:'瘦体重变化',fat_mass:'脂肪量变化'};
const estimateLabel=x=>({'treatment policy':'治疗策略（treatment policy）','treatment regimen':'治疗方案（treatment regimen）',
  'efficacy':'疗效估计（假定维持治疗）','observed visit mean':'实际访视观测均值','observed extension':'延长期观察',
  'time-to-event':'事件发生时间','sponsor reported; estimand not verified':'公司顶线，估计策略待核实','safety population':'安全性分析人群'}[x]||x);
const routeNames=[['oral','口服'],['injection','注射']];
export const mechanismNames=[['single','单靶点'],['dual','双靶点'],['triple','三靶点'],['amylin','Amylin'],['combination','联合疗法']];
const metricName=x=>metrics[x]||x.replace(/^threshold_(\d+)$/,'减重 ≥$1% 达标率');
const match=(picked,value)=>picked==='all'||picked===value;
const isPolicy=new Set(['treatment policy','treatment regimen']);

export async function mountClinical(meta,subset){
  const [arms,results]=await Promise.all([table('trial_arms'),table('trial_results')]);
  const armBy=index(arms),trials=index(subset),molecules=index(meta.molecules),companies=index(meta.companies);
  const ids=[...new Set(arms.map(a=>a.molecule_id).filter(Boolean))];
  const rows=results.map(row=>{
    const arm=armBy.get(row.arm_id),trial=trials.get(arm.trial_id),molecule=molecules.get(arm.molecule_id);
    return {...row,arm,trial,molecule,company:companies.get(molecule?.company_id)};
  });
  const fitDoses=arms.filter(a=>a.molecule_id).map(a=>[a.id,`${molecules.get(a.molecule_id)?.name} · ${a.dose}`]);
  const benchmarks=[['both','两条参照曲线'],['semaglutide','STEP 1 · 司美格鲁肽'],['tirzepatide','SURMOUNT-1 · 替尔泊肽'],['none','不叠加']];
  el('clinical-filters').innerHTML=[
    option('clinical-view','研究视图',[['scatter','周数与疗效'],['curves','实际访视时间曲线'],['safety','疗效与因 AE 停药'],['threshold','减重阈值达标率'],
      ['dose','剂量组与安全性'],['withdrawal','停药后体重'],['body','瘦体重与脂肪量'],['outcomes','血糖、心血管及肾脏终点']], 'scatter'),
    option('clinical-metric','体重指标',[['placebo_adjusted_weight','安慰剂调整后'],['weight','绝对减重']], 'placebo_adjusted_weight'),
    option('clinical-estimand','估计策略',[['policy-family','治疗策略 / 治疗方案'],all(),...Array.from(new Set(rows.map(r=>r.estimand)),v=>[v,estimateLabel(v)])], 'policy-family'),
    option('clinical-population','人群',[all(),...Object.entries(groups)],'obesity-no-t2d'),
    option('clinical-route','给药方式',[all(),...routeNames],'all'),
    option('clinical-mechanism','机制',[all(),...mechanismNames],'all'),
    option('clinical-company','研发企业',[all(),['cn','中国企业'],['overseas','海外企业']],'all'),
    option('clinical-cn','中国肥胖开发',[all(),['approved','已核实肥胖获批'],['registered','已见中国站点或 CTR'],['unknown','覆盖未知']],'all'),
    option('clinical-phase','阶段',[all(),['PHASE1','I 期'],['PHASE2','II 期'],['PHASE3','III 期']],'all'),
    option('clinical-benchmark','参照曲线',benchmarks,'both'),
    checks('clinical-molecules','选择分子',ids.map(id=>[id,molecules.get(id).name])),
    checks('clinical-doses','选择剂量组',fitDoses),
    '<label>最短周数<input id="clinical-from" type="number" min="0" max="160" placeholder="不限"></label>',
    '<label>最长周数<input id="clinical-until" type="number" min="0" max="160" placeholder="不限"></label>',
    '<label class="inline"><input id="clinical-ci" type="checkbox">置信区间</label>',
    '<label class="inline"><input id="clinical-labels" type="checkbox">数据标签</label>',
  ].join('');
  const chartMode=()=>el('clinical-view').value;
  const filter=id=>el('clinical-'+id).value;
  const select=()=>rows.filter(r=>{
    const picked=selected('clinical-molecules'),doses=selected('clinical-doses');
    const benchmark=r.series_role==='benchmark';
    const region=r.company?.country==='CN'?'cn':'overseas';
    const view=chartMode();
    const trialPhase=r.trial?.phases||[];
    const phase=filter('phase');
    const stage=r.molecule && meta.china_development[r.molecule.id]||'unknown';
    if(picked.length&&!picked.includes(r.molecule?.id)||doses.length&&!doses.includes(r.arm.id))return false;
    if(!match(filter('population'),r.group)||!match(filter('route'),r.arm.route)||
      !match(filter('mechanism'),r.molecule?.mechanism)||!match(filter('company'),region)||!match(filter('cn'),stage)||
      phase!=='all'&&!trialPhase.includes(phase))return false;
    if((filter('from')&&(!Number.isFinite(r.week)||r.week<Number(filter('from'))))||
       (filter('until')&&(!Number.isFinite(r.week)||r.week>Number(filter('until')))))return false;
    if(benchmark){
      const overlay=filter('benchmark');
      return ['scatter','curves'].includes(view)&&overlay!=='none'&&(overlay==='both'||r.molecule?.id===overlay)&&
        r.metric===filter('metric')&&!!r.molecule;
    }
    if(view==='curves')return false;
    const est=filter('estimand');
    const estimandFits=est==='all'||(est==='policy-family'?isPolicy.has(r.estimand):est===r.estimand);
    if(view==='withdrawal')return r.metric.startsWith('withdrawal_');
    if(view==='body')return ['lean_mass','fat_mass'].includes(r.metric);
    if(view==='outcomes')return ['hba1c','mace_hr','kidney_composite_hr'].includes(r.metric);
    if(view==='threshold')return r.metric.startsWith('threshold_')&&estimandFits;
    if(view==='dose')return ['ae_discontinuation','sae','gi_ae'].includes(r.metric);
    return r.metric===filter('metric')&&estimandFits&&!!r.molecule;
  });
  const safetyFor=r=>rows.find(s=>s.arm_id===r.arm_id&&s.week===r.week&&s.group===r.group&&s.metric==='ae_discontinuation');
  let current=[];
  let sourcesPromise;
  const getSources=()=>sourcesPromise??=table('sources').then(index);
  const trialName=r=>r.trial?.short||r.trial?.title||r.arm.trial_id;
  const rowLabel=r=>`${r.molecule?.name||'安慰剂'} · ${r.arm.dose}`;
  const textHover=r=>[
    `<b>${escape(rowLabel(r))}</b>`,escape(r.company?.name),escape(trialName(r)),
    escape((r.trial?.registry_ids||[r.arm.trial_id]).join(' / ')),`随机化组 n=${fmt(r.arm.n)} · ${Number.isFinite(r.week)?'第 '+r.week+' 周':'随访事件'}`,
    `${escape(groups[r.group]||r.group)} · ${escape(estimateLabel(r.estimand))}`,
    `${escape(metricName(r.metric))} ${fmt(r.value)} ${escape(r.unit)}`,
    `因 AE 停药 ${fmt(safetyFor(r)?.value)}%`,r.origin==='digitized'?`数字化误差约 ±${r.error_pp} 个百分点`:''].filter(Boolean).join('<br>');
  async function detail(r){
    const src=(await getSources()).get(r.source_id);
    const links=(r.trial?.registry_ids||[r.arm.trial_id]).filter(x=>x.startsWith('NCT')).map(x=>sourceLink('https://clinicaltrials.gov/study/'+x,x)).join('');
    el('clinical-detail').innerHTML=`<strong>${escape(rowLabel(r))} · ${escape(trialName(r))}</strong><p>${escape(groups[r.group])} · ${escape(estimateLabel(r.estimand))} · ${escape(metricName(r.metric))} ${fmt(r.value)} ${escape(r.unit)} ${r.low!=null?`(${r.ci_level}% CI ${fmt(r.low)} 至 ${fmt(r.high)})`:''}</p>
    <p class="muted">${escape(r.locator)} · ${escape(r.method||r.origin)} ${r.p_value?' · P '+escape(r.p_value):''} ${r.arm.titration?' · '+escape(r.arm.titration):''}</p>${links}${sourceLink(src?.url,src?.title)}`;
    el('clinical-detail').focus({preventScroll:true});
  }
  const recordsForExport=()=>current.map(r=>{
    const s=meta.sources[r.source_id];
    return {'试验':trialName(r),'登记号':r.arm.trial_id,'方案号':r.trial?.protocol,'分子':r.molecule?.name||'安慰剂','公司':r.company?.name,
      '剂量':r.arm.dose,'给药':r.arm.route,'随机化组N':r.arm.n,'人群':r.group,'估计策略':r.estimand,'周数':r.week,'终点':metricName(r.metric),
      '数值':r.value,'单位':r.unit,'CI下限':r.low,'CI上限':r.high,'CI水平':r.ci_level,'P值':r.p_value,'因AE停药率%':safetyFor(r)?.value,
      '资料类型':r.origin,'数字化误差ppt':r.error_pp,'计算方法':r.method,'版本':r.version,'原件位置':r.locator,
      '发布日期':s?.published,'来源':s?.url,'哈希':s?.sha256};
  });
  const toolbar=el('clinical-export');

  async function render(){
    const view=chartMode();
    current=select();
    if(view==='safety')current=current.filter(r=>safetyFor(r));
    const pivot=['scatter','curves','safety'].includes(view);
    let traces=[];
    const groupsBy=Map.groupBy(current,r=>r.origin==='digitized'?'observed:'+r.arm_id:
      pivot?r.molecule?.id||r.arm_id:r.metric);
    for(const [i,[k,values]] of [...groupsBy].entries()){
      const benchmark=k.startsWith('observed:');
      const order=[...values].sort((a,b)=>(a.week??0)-(b.week??0));
      const name=benchmark?`${trialName(order[0])} · 数字化访视均值`:pivot?(order[0].molecule?.name||rowLabel(order[0])):metricName(k);
      const color=colors[i%colors.length];
      const x=order.map(r=>view==='safety'?safetyFor(r).value:pivot?r.week:
        `${r.molecule?.name||'安慰剂'} · ${r.arm.dose} / ${trialName(r)}`);
      const y=order.map(r=>r.value);
      const options={name,x,y,text:order.map(textHover),customdata:order.map(r=>r.id),
        hovertemplate:'%{text}<extra></extra>',marker:{color,size:8,opacity:.86,symbol:benchmark?'circle-open':
        order.map(r=>['approved','registered'].includes(meta.china_development[r.molecule?.id])?'triangle-up':'circle')}};
      if(!pivot){
        traces.push({...options,type:'bar'});
      }else{
        const visible=el('clinical-labels').checked&&!benchmark;
        traces.push({...options,type:'scatter',mode:benchmark?'lines+markers':visible?'markers+text':'markers',
          line:{color,width:2,dash:benchmark?'dash':'solid'},text:visible?order.map(rowLabel):options.text,
          hovertext:options.text,hovertemplate:'%{hovertext}<extra></extra>',textposition:'top center',
          error_y:{type:'data',symmetric:false,visible:el('clinical-ci').checked&&!benchmark,
            array:order.map(r=>r.high==null?null:r.high-r.value),arrayminus:order.map(r=>r.low==null?null:r.value-r.low)}});
      }
    }
    let y=pivot?(filter('metric')==='weight'?'体重变化（%）':'安慰剂调整后体重变化（百分点）'):'比例（%）';
    if(view==='outcomes'){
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
    el('clinical-count').textContent=`${current.filter(r=>r.origin!=='digitized').length} 条已发表结果 · ${current.filter(r=>r.origin==='digitized').length} 个原图数字化访视点。▲ 已核实中国肥胖适应症获批或已见相关登记。点选可追溯原件。`;
    downloadControl(toolbar,'glp1-clinical-filtered.csv',recordsForExport);
    plotControl(toolbar,el('efficacy-chart'),'glp1-clinical',current.length>0);
    if(el('raw-open').open)await renderRaw();
  }
  async function renderRaw(){
    const sources=await getSources();
    el('raw-table').innerHTML=rowTable(['试验','剂量','人群','周数','估计策略','终点','数值','原件'],current.map(r=>
      [escape(trialName(r)),escape(rowLabel(r)),escape(groups[r.group]),fmt(r.week),escape(estimateLabel(r.estimand)),
      escape(metricName(r.metric)),`${fmt(r.value)} ${escape(r.unit)}`,sourceLink(sources.get(r.source_id)?.url)]));
  }
  el('clinical-filters').addEventListener('change',event=>{
    if(event.target.id==='clinical-phase'&&['PHASE1','PHASE2'].includes(filter('phase'))&&filter('estimand')==='policy-family'){
      el('clinical-estimand').value='all';
    }
    if(event.target.id==='clinical-view'){
      const view=chartMode();
      if(view==='withdrawal'||view==='outcomes')el('clinical-population').value='all';
      if(view==='threshold')el('clinical-population').value='obesity-no-t2d';
    }
    void render();
  });
  el('raw-open').addEventListener('toggle',()=>{if(el('raw-open').open)void renderRaw();});
  await render();
}
