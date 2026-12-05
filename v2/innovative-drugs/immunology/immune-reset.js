const designs={case_report:'病例报告',case_series:'病例系列',single_arm:'单臂临床',randomized_placebo:'随机对照',
  randomized_active:'随机主动对照',registry_only:'只有登记'};
const eventStyles={
  infusion:['输注','#243f58','diamond'],first_zero:['首次实测为 0','#9b5544','circle'],
  redetection:['首次重新检出','#26756b','circle'],last_measurement:['最后一次可见访视','#717e87','line-ns-open'],
  remission:['临床终点首次达到','#346f79','star'],withdrawal:['停用免疫抑制 / 激素','#5a7350','square'],
  relapse:['复发','#a74d40','x'],last_followup:['原文末次随访','#607180','line-ns-open']
};
const optionRows=(values,name=v=>v)=>[['all','全部'],...[...new Set(values)].sort().map(x=>[x,name(x)])];

export function setupImmuneReset(api,table){
  const {el,safe,source,option,exportCsv,imageExport,plotConfig,data}=api;
  const db=data(),P=globalThis.Plotly;
  const rows=db.immune_reset_cohorts||[], tracks=db.immune_reset_patient_tracks||[];
  const disease=id=>db.diseases[id]||id, original=id=>db.sources[id]?.url;
  const count=(n,total)=>n==null?'—':n+'/'+total;
  let shown=[], exportTracks=[];
  const filters=[['reset-mechanism','mechanism'],['reset-design','design'],['reset-disease','indication_ids']];
  for(const [id,key] of filters)option(id,optionRows(rows.flatMap(r=>r[key]),key==='design'?v=>designs[v]:key==='indication_ids'?disease:undefined),'all');
  option('reset-track-disease',optionRows(tracks.map(r=>r.indication_id),disease),'all');

  function resetPlot(){
    if(!el('reset-analytics').open)return;
    const host=el('reset-plot');
    const patients=el('reset-view').value==='patient';
    el('reset-track-disease-label').hidden=!patients;
    el('reset-chart-note').textContent=patients
      ?'CASTLE 原始源表。每行是一位公开去标识参与者；线段截至所选源表的最后一次实测访视。B 细胞重新检出按实际记录，临床缓解及用药时间需有独立出处。'
      :'各研究的实际公开时间点或队列汇总。横截面中位数代表群组统计。';
    if(patients&&db.reset_followup_figure){
      el('reset-chart-note').append(' ');
      const link=document.createElement('a');
      link.href=original(db.reset_followup_figure);
      link.textContent='CASTLE 原始末次随访图';
      el('reset-chart-note').append(link);
    }
    const selected=el('reset-track-disease').value;
    const selectedIds=new Set(shown.map(r=>r.id));
    const p=tracks.filter(r=>selectedIds.has(r.cohort_id)&&(selected==='all'||r.indication_id===selected));
    const c=shown.filter(r=>r.timeline?.length);
    let traces=[];
    if(patients){
      const lines={type:'scatter',mode:'lines',x:[],y:[],showlegend:false,line:{color:'#b3bfc7',width:4},hoverinfo:'skip'};
      for(const r of p){lines.x.push(0,r.last_measured_day,null);lines.y.push(r.patient_label,r.patient_label,null);}
      if(p.length)traces.push(lines);
      const events=p.flatMap(r=>r.events.map(e=>({patient:r.patient_label,...e})));
      for(const [type,set] of Map.groupBy(events,r=>r.event_type)){
        const [name,color,symbol]=eventStyles[type];
        traces.push({type:'scatter',mode:'markers',name,x:set.map(r=>r.day),y:set.map(r=>r.patient),
          text:set.map(r=>r.event+(r.value==null?'':' · '+r.value+' '+r.unit)),
          marker:{color,symbol,size:9,line:{width:1}},hovertemplate:'%{y} · 第 %{x} 天<br>%{text}<extra></extra>'});
      }
      exportTracks=p.flatMap(r=>[
        ...r.events.map(e=>({patient:r.patient_label,disease:r.indication_id,grain:'individual_event',...e,source:original(r.source_id)})),
        ...r.measurements.map(e=>({patient:r.patient_label,disease:r.indication_id,grain:'individual_observation',...e,source:original(r.source_id)})),
        ...r.antibody_visits.map(e=>({patient:r.patient_label,disease:r.indication_id,grain:'individual_nominal_month',...e,source:original(r.source_id)}))
      ]);
    }else{
      traces=c.map(r=>({type:'scatter',mode:'lines+markers',x:r.timeline.map(p=>p.day),y:r.timeline.map(()=>r.label),
        name:designs[r.design],text:r.timeline.map(p=>safe(p.event)),marker:{size:9},showlegend:false,
        hovertemplate:'%{y} · 第 %{x} 天<br>%{text}<extra>%{fullData.name}</extra>'}));
      exportTracks=c.flatMap(r=>r.timeline.map(p=>({cohort:r.label,grain:'cohort',...p,source:original(r.source_id)})));
    }
    el('reset-png').disabled=!traces.length||!P;
    el('reset-track-csv').disabled=!exportTracks.length;
    if(!P||!traces.length){if(host.data)P?.purge(host);host.textContent='当前筛选暂无时间图数据。';return;}
    P.react(host,traces,{height:patients?Math.max(330,Math.min(660,p.length*22+145)):330,
      margin:{l:patients?78:140,r:20,t:47,b:85},title:{text:patients?'CASTLE · 患者级 B 细胞访视':'Immune Reset · 队列随访',x:0.04,xanchor:'left',font:{size:15}},xaxis:{title:'输注后天数',rangemode:'tozero'},
      yaxis:{type:'category',autorange:'reversed',automargin:true},legend:{orientation:'h',y:-.18},font:{size:11,color:'#16394c'}},plotConfig());
  }

  function show(){
    shown=rows.filter(r=>filters.every(([id,key])=>{
      const value=el(id).value;
      return value==='all'||[r[key]].flat().includes(value);
    }));
    const display=shown.map(r=>{
      const m=db.molecules[r.molecule_id],scope=r.indication_ids.map(disease).join('、');
      const endpoints=(r.readouts||[]).map(p=>'<p><strong>'+safe(p.label)+'</strong><small>'+
        safe(p.window)+' · 临床 '+count(p.clinical_n,p.n)+' · 无药缓解 '+count(p.free_n,p.n)+' · 停药 '+count(p.off_n,p.n)+
        '</small><small>'+safe(p.definition)+'</small></p>').join('');
      return ['<strong>'+safe(r.label)+'</strong><small>'+safe(m?.company||r.sponsor||'')+' · '+safe(r.mechanism)+'</small>',
        safe(designs[r.design])+'<small>'+safe(scope)+'</small>',r.treated_n==null?'—':safe(r.treated_n+' 人')+
          '<small>'+safe(r.follow_up||'')+'</small><small>'+safe(r.regimen||'')+'</small>',
        safe(r.result)+'<small>'+safe(r.definition)+'</small>'+endpoints,
        safe(r.recovery||'—')+'<small>复发 '+count(r.relapse_n,r.treated_n)+' · 再治 '+count(r.retreatment_n,r.treated_n)+
          '</small><small>'+safe(r.safety||'')+'</small>',
        source(r.source_id,'原件')+(r.trial_id?' <a href="https://clinicaltrials.gov/study/'+safe(r.trial_id)+'">登记</a>':'')+
          '<small>'+safe(r.overlap_group||r.id)+(r.version_parent?' · '+safe(r.version_parent):'')+'</small>'];
    });
    el('reset-table').innerHTML=table(['研究、企业及机制','疾病与设计','实际治疗及随访','疾病终点 / 无药缓解 / 已停药','B 细胞、复发及安全性','来源 / 重叠组'],display,true);
    el('reset-csv').disabled=!shown.length;
    resetPlot();
  }

  const examples=[
    ['长期补体抑制','CHAMPION-MG','负荷后连续给药。随机期 W26 的 MG-ADL 为评估窗口。'],
    ['FcRn 周期治疗','ADAPT','重复给药按研究规定及复发情况；首周期应答使用实际分母。'],
    ['BAFF/APRIL 长期治疗','ORIGIN 3','研究以每周维持为主；随机长期肾功能结局与停药问题分别追踪。'],
    ['CD19/CD20 抗体','MINT · AChR 阳性','研究按疾病及方案评价持续治疗；计入输注风险及安全性。'],
    ['CAR-T 与 TCE 有限疗程','CASTLE','CASTLE 披露一次输注后的分疾病无药随访；TCE 各研究有各自疗程。']
  ];
  el('reset-paradigm-table').innerHTML=table(['治疗范式','证据示例','给药、随访及解读'],
    examples.flatMap(([label,name,scope])=>{
      const row=db.antibody_comparisons.find(r=>r.label===name)||rows.find(r=>r.label===name);
      return row?[[safe(label),safe(name)+' '+source(row.source_id,'原件'),
        safe(scope)+'<small>'+safe(row.dose||row.regimen||'')+' · '+safe(row.repeat||row.recovery||'')+'</small>']]:[];
    }),true);
  el('reset-csv').addEventListener('click',()=>exportCsv('immune-reset-cohorts.csv',shown.flatMap(r=>(r.readouts?.length?r.readouts:[{}]).map(p=>({
    cohort_id:r.id,study:r.label,diseases:r.indication_ids.join(' / '),treated_n:r.treated_n,design:r.design,mechanism:r.mechanism,
    follow_up:r.follow_up,result:r.result,definition:r.definition,regimen:r.regimen,relapse_n:r.relapse_n,retreatment_n:r.retreatment_n,
    overlap_group:r.overlap_group||r.id,cut_history:r.version_parent,recovery:r.recovery,safety:r.safety,
    endpoint:p.label,visit:p.window,analysis_n:p.n,clinical_n:p.clinical_n,drug_free_remission_n:p.free_n,off_medications_n:p.off_n,
    endpoint_definition:p.definition,timeline:JSON.stringify(r.timeline),source:original(r.source_id)
  })))));
  filters.forEach(([id])=>el(id).addEventListener('change',show));
  for(const id of ['reset-view','reset-track-disease'])el(id).addEventListener('change',resetPlot);
  el('reset-analytics').addEventListener('toggle',resetPlot);
  el('reset-track-csv').addEventListener('click',()=>exportCsv('immune-reset-timeline.csv',exportTracks));
  el('reset-png').addEventListener('click',()=>imageExport('reset-plot','immune-reset-swimmer'));
  el('immune-reset').hidden=!rows.some(r=>r.treated_n);
  show();
}

export function setupChinaLandscape(api,table){
  const {data,el,option,safe,source,num,exportCsv}=api;
  const db=data();
  const rows=db.china_immunology_programs||[];
  let filtered=[];
  option('china-target',optionRows(rows.map(r=>r.display_group)),'all');
  option('china-stage',optionRows(rows.map(r=>r.stage)),'all');
  function render(){
    const term=el('china-search').value.trim().toLowerCase(),target=el('china-target').value,stage=el('china-stage').value;
    const stages=['上市','III 期','II 期','I/II 期','临床许可','早期登记'];
    filtered=rows.flatMap(r=>{
      const m=db.molecules[r.molecule_id];
      if((target!=='all'&&r.display_group!==target)||(stage!=='all'&&r.stage!==stage)||
        (term&&![m.name,...m.aliases,m.company,...r.partners].join(' ').toLowerCase().includes(term)))return [];
      const approvals=db.approvals.filter(x=>(x.molecule_id||x.molecule_ids?.[0])===r.molecule_id&&r.indication_ids.includes(x.indication_id)&&
        ['approval','approval_original','approval_supplement','label_expansion','initial','indication_expansion'].includes(x.action_kind||x.kind||'approval'));
      const rights=db.deals.filter(x=>(x.asset_ids||[x.molecule_id]).includes(r.molecule_id));
      const trials=db.antibody_comparisons.filter(x=>x.molecule_id===r.molecule_id&&x.metrics.length&&x.design.startsWith('randomized'))
        .concat(db.comparisons.filter(x=>x.molecule_id===r.molecule_id&&x.formal_test).map(x=>({label:x.trial,trial_id:x.trial_id,source_id:x.source_id})));
      const milestones=db.immunology_catalysts.filter(x=>x.molecule_id===r.molecule_id&&x.period>=db.as_of);
      return [{...r,m,approvals,rights,trials:[...new Map(trials.map(x=>[x.trial_id,x])).values()],milestones}];
    }).sort((a,b)=>a.display_group.localeCompare(b.display_group)||stages.indexOf(a.stage)-stages.indexOf(b.stage));
    const groups=Map.groupBy(filtered,r=>r.display_group);
    el('china-table').innerHTML=table(['药物及公司','路线与阶段','适应症 / 随机证据','CN / US / EU 审批','权益与实际付款','下一公开节点 / 来源'],
      [...groups].flatMap(([group,rs])=>[group,...rs.map(r=>[
        '<strong>'+safe(r.m.name)+'</strong><small>'+safe([r.m.company,...r.partners.filter(p=>!r.m.company.split(' / ').includes(p))].join(' · '))+'</small>',
        safe(r.m.mechanism)+' · '+safe(r.stage)+'<small>'+safe(r.coverage)+'</small>',
        safe(r.indication_ids.map(i=>db.diseases[i]||i).join('、'))+
          '<small>'+r.trials.slice(0,4).map(x=>'<a href="https://clinicaltrials.gov/study/'+safe(x.trial_id)+'">'+safe(x.label)+'</a>').join(' · ')+'</small>',
        ['CN','US','EU'].map(region=>'<small>'+region+' · '+(r.approvals.filter(a=>a.region===region)
          .map(a=>source(a.source_id,a.period+' '+(db.diseases[a.indication_id]||a.indication_id))).join(' · ')||'待核实')+'</small>').join(''),
        safe(r.rights_kind)+'<small>'+r.rights.map(d=>source(d.source_id,d.territory+(d.cash_received_million==null?'':' · 实付 '+num(d.cash_received_million)+' '+d.currency+'m'))).join(' · ')+'</small>',
        (r.milestones[0]?source(r.milestones[0].source_id,r.milestones[0].label||r.milestones[0].period)+'<small>'+safe(r.milestones[0].date_basis)+'</small>':'')+
          source(r.source_id,'开发原件')+(r.note?'<small>'+safe(r.note)+'</small>':'')
      ])]),true);
    el('china-csv').disabled=!filtered.length;
  }
  el('china-search').addEventListener('input',render);
  for(const id of ['china-target','china-stage'])el(id).addEventListener('change',render);
  el('china-csv').addEventListener('click',()=>exportCsv('china-immunology.csv',filtered.map(r=>({
    asset:r.m.name,company:r.m.company,partners:r.partners.join(' / '),mechanism:r.m.mechanism,stage:r.stage,coverage:r.coverage,
    ownership:r.rights_kind,indications:r.indication_ids.join(' / '),randomized_trials:r.trials.map(x=>x.trial_id).join(' / '),
    approvals:JSON.stringify(r.approvals.map(x=>({region:x.region,period:x.period,indication:x.indication_id,source:db.sources[x.source_id]?.url}))),
    deals:JSON.stringify(r.rights.map(x=>({period:x.period,territory:x.territory,paid:x.cash_received_million,currency:x.currency,source:db.sources[x.source_id]?.url}))),
    catalysts:JSON.stringify(r.milestones.map(x=>({period:x.period,basis:x.date_basis,label:x.label,source:db.sources[x.source_id]?.url}))),
    source:db.sources[r.source_id]?.url
  }))));
  render();
}
