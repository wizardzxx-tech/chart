const labels={asthma:'Asthma Report · 哮喘',copd:'COPD Report · 慢阻肺'};
const formal={met:'主要终点达到',failed:'主要终点未达到',nominal:'名义结果 / 检验层级受限',secondary:'次要终点',descriptive:'描述性亚组',pending:'待完整披露'};
const measures={pre_BD:'支扩前',post_BD:'支扩后',pre_BD_trough:'支扩前谷值'};
const kindLabels={annual_severe_rate:'严重加重年化率',annual_rate:'年化急性加重率',annual_hospital_rate:'需住院加重年化率',period_rate:'研究期间加重率',
  first_exac_hr:'首次急性加重 HR',patient_pct:'至少一次加重患者比例',loss_control_pct:'失去哮喘控制患者比例'};
const colors={met:'#22766c',failed:'#a5513c',nominal:'#846638',secondary:'#496986'};
export const annual=r=>r.exacerbations.find(x=>x.kind==='annual_rate');
export const reduction=r=>r?.estimate!=null?Number(((1-r.estimate)*100).toFixed(2)):r?.reported_reduction_pct??null;
export function sameVisit(r){
  const rate=annual(r);
  return r.fev1.find(x=>rate?.estimate!=null&&x.week===rate.weeks&&x.analysis_population===r.analysis_population&&
    x.n[0]!=null&&x.n[0]===r.active_n&&x.n[1]!=null&&x.n[1]===r.control_n);
}
export function threshold(r){
  const unit=r.marker==='feno'?'ppb':'cells/μL';
  if(r.low_inclusive==null)return '<'+r.high_exclusive+' '+unit;
  return (r.high_exclusive==null?'≥'+r.low_inclusive:r.low_inclusive+'–<'+r.high_exclusive)+' '+unit;
}
export function regimenEvidence(dose, rows){
  return (dose.evidence_links||[]).flatMap(reference=>{
    const candidate=rows.find(r=>r.id===reference.comparison_id);
    const actual=candidate?.regimen_signature;
    return candidate?.molecule_id===dose.molecule_id&&candidate.indication_id===dose.indication&&actual&&
      ['dose','unit','route','spacing_weeks'].every(field=>actual[field]===reference[field])?[candidate]:[];
  });
}
const sortMarkers=(a,b)=>(a.low_inclusive??-1)-(b.low_inclusive??-1)||(a.high_exclusive??Infinity)-(b.high_exclusive??Infinity);

export function setupRespiratory(api){
  const {el,safe,source,num,signed,option,exportCsv,imageExport,plotConfig}=api;
  const data=api.data();
  const P=globalThis.Plotly;
  const mobile=matchMedia('(max-width: 700px)');
  let disease,tableRows=[],chartRows=[],readoutGroups;
  const url=id=>data.sources[id]?.url??'';
  const chart=el('resp-chart');
  const names=r=>r.label+' · '+r.drug+' '+r.dose;
  const pair=(a,unit='')=>a?.every(x=>x!=null)?a.map(x=>num(x,2)+unit).join(' vs '):'—';
  const numberCI=(estimate,ci,level=95)=>estimate==null?'—':num(estimate,2)+(ci?.length?`<small>${level}% CI ${num(ci[0],2)}–${num(ci[1],2)}</small>`:'');
  const sourceTag=r=>source(r.source_id,'原始结果');
  const line=(label,value)=>`<span class="clinical-mobile-label">${safe(label)}</span>${value}`;
  const table=(head,body,cls='')=>`<div class="table-wrap"><table class="ii-table ${cls}"><thead><tr>${head.map(r=>'<th scope="col">'+safe(r)+'</th>').join('')}</tr></thead>
    <tbody>${body.map(cols=>typeof cols==='string'?'<tr class="group"><th colspan="'+head.length+'" scope="rowgroup">'+safe(cols)+'</th></tr>': '<tr>'+cols.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  const catalogRow=(r,x,extra={})=>({disease:r.indication_id,trial:r.label,nct:r.trial_id,drug:r.drug,mechanism:r.mechanism,dose:r.dose,
    n_active:r.active_n,n_control:r.control_n,status:formal[r.status],enrollment:r.selection,background:r.background,weeks:x?.weeks??r.weeks,
    metric:x?.kind??null,definition:x?.definition??r.primary,active_value:x?.arm_values?.[0]??null,control_value:x?.arm_values?.[1]??null,
    estimate:x?.estimate??null,odds_ratio:x?.odds_ratio??null,eligibility:r.eligibility?JSON.stringify(r.eligibility):null,confidence_level:x?.ci_level??null,low:x?.ci?.[0]??null,high:x?.ci?.[1]??null,
    reduction_pct:x?.kind==='annual_rate'?reduction(x):null,reported_pct:x?.reported_reduction_pct??null,
    p_value:x?.p??r.p,source:url(x?.source_id||r.source_id),locator:r.source_locator,...extra});

  function renderTable(){
    const selected=tableRows;
    el('resp-title').textContent=labels[disease];
    el('resp-status').textContent=`${new Set(selected.map(r=>r.trial_id)).size} 项随机试验 · ${selected.length} 个剂量或分析人群。样本量及访视均为对应原文的分析口径。`;
    el('resp-csv').disabled=!selected.length;
    const byAsset=el('resp-group').value==='asset';
    const groups=Map.groupBy(selected,r=>byAsset?r.drug:
      Object.entries(readoutGroups).find(([,labels])=>labels.includes(r.label))?.[0]||'其他已核实证据');
    el('resp-table').innerHTML=!selected.length?'<p class="muted">当前筛选没有已核实的临床数据。</p>':table(
      ['药物 / 机制','试验 / 阶段','入组人群及背景','样本 / 周数','年化率（实验 vs 对照）','Rate Ratio / 降幅',
       'FEV₁ / OCS 或生活质量','正式统计状态 / 原件'],[...groups].flatMap(([name,rows])=>[name,...rows.map(r=>{
        const e=annual(r);
        const reduced=reduction(e);
        const details=r.exacerbations.filter(x=>x.kind!=='annual_rate');
        return [
          '<strong>'+safe(r.drug)+'</strong><small>'+safe(r.company)+' · '+safe(r.mechanism)+'<br>'+safe(r.dose)+'</small>',
          safe(r.label)+'<small>Phase '+safe(r.phase)+' · '+safe(r.trial_id)+'</small>',
          safe(r.selection)+'<small>'+safe(r.background)+'</small>',
          line('样本量及治疗期',pair([r.active_n,r.control_n])+'<small>'+safe(r.weeks)+' 周</small>'),
          line('双组年化事件率',pair(e?.arm_values))+(e?.arm_values?'<small>次 / 人年</small>':''),
          line('Rate Ratio',numberCI(e?.estimate,e?.ci,e?.ci_level))+
            (reduced==null?'':'<small>'+signed(reduced)+'% 相对下降'+(e.estimate==null?' · 原文披露':'')+'</small>'),
          line('肺功能及其他结局',r.fev1.length?r.fev1.map(f=>`<div>${signed(f.delta_ml)} mL <small>W${f.week} · ${safe(measures[f.measure])}${f.analysis_population!==r.analysis_population?' · 独立分析样本':''}</small></div>`).join(''):'—')+
            r.quality.map(q=>`<small>${safe(q.metric)} ${q.arm_values?pair(q.arm_values,q.unit):num(q.value,1)+' '+safe(q.unit)}${q.week?' · W'+q.week:''}${q.source_id?' · '+source(q.source_id,'原件'):''}</small>`).join('')+
            (r.ocs?.reduction?`<small>OCS ${pair(r.ocs.reduction,'%')}</small>`:''),
          line('统计状态',`<strong class="resp-${safe(r.status)}">${safe(formal[r.status])}</strong><small>${safe(r.primary)}${r.p?' · P '+safe(r.p):''}</small>`)+
            sourceTag(r)+popover(r,details)
        ];
      })]),'clinical-table resp-table');
    const ocs=selected.filter(r=>r.ocs);
    el('resp-ocs').hidden=disease!=='asthma'||!ocs.length;
    el('resp-ocs-table').innerHTML=table(['试验及剂量','基线 OCS / 主要终点','维持剂量减量','完全停用','保持控制时减量','统计结果 / 来源'],ocs.map(r=>[
      safe(r.label)+'<small>'+safe(r.dose)+'</small>',safe(r.ocs.baseline)+'<small>'+safe(r.ocs.effect)+'</small>',
      pair(r.ocs.reduction,'%')+(r.ocs.summary?'<small>'+safe(r.ocs.summary)+'</small>':''),pair(r.ocs.stopped,'%')+
        (r.ocs.stopped_scope?'<small>'+safe(r.ocs.stopped_scope)+'</small>':''),
      pair(r.ocs.maintained,'%')+(r.ocs.maintained_scope?'<small>'+safe(r.ocs.maintained_scope)+'</small>':''),
      safe(formal[r.status])+'<small>'+safe(r.ocs.statistic)+'</small>'+sourceTag(r)
    ]));
  }
  function popover(r,details){
    if(!details.length&&!r.safety.length&&!r.notes)return '';
    return '<details><summary>其他终点与安全性</summary>'+
      details.map(x=>'<p>'+safe(kindLabels[x.kind]||x.kind)+' · '+safe(x.definition)+' · '+(x.arm_values?pair(x.arm_values,x.kind.endsWith('_pct')?'%':''):numberCI(x.estimate,x.ci,x.ci_level))+
      (x.odds_ratio?' · OR '+numberCI(x.odds_ratio,x.ci,x.ci_level):x.estimate&&x.arm_values?' · RR '+numberCI(x.estimate,x.ci,x.ci_level):'')+' '+source(x.source_id,'来源')+'</p>').join('')+
      r.safety.map(x=>`<p>${safe(x.metric)} · ${pair(x.values,x.unit)} · n=${pair(x.n)} · ${safe(x.window)} ${source(x.source_id||r.source_id,'安全性原件')}${x.groups?`<small>${safe(x.groups.join(' vs '))}</small>`:''}</p>`).join('')+
      (r.notes?'<p>'+safe(r.notes)+'</p>':'')+'</details>';
  }

  function chartConfig(note,traces,layout){
    el('resp-chart-note').textContent=note;
    el('resp-png').disabled=!traces.length||!P;
    el('resp-chart-csv').disabled=!chartRows.length;
    if(!traces.length||!P){
      if(P&&chart.data)P.purge(chart);
      chart.textContent='当前筛选没有可绘制的同口径数据。';
      return;
    }
    const isMobile=mobile.matches;
    P.react(chart,traces,{autosize:true,paper_bgcolor:'#fff',plot_bgcolor:'#fff',font:{size:isMobile?10:12,color:'#163449'},
      xaxis:{gridcolor:'#e1eaed'},yaxis:{gridcolor:'#e1eaed'},margin:{l:isMobile?60:90,r:16,t:22,b:65},
      hoverlabel:{align:'left'},legend:{orientation:'h',y:-.23},...layout},plotConfig());
  }

  function renderChart(){
    const mode=el('resp-chart-kind').value;
    el('resp-marker-field').hidden=mode!=='biomarkers';
    el('resp-chart-detail').replaceChildren();
    const shortLabel=r=>r.label+' · '+r.drug+(r.label==='QUEST'?' '+r.dose.split(' ')[0]+'mg':'');
    if(mode==='biomarkers'){
      const marker=el('resp-marker').value;
      const map=new Map(tableRows.map(r=>[r.id,r]));
      const sub=data.respiratory_subgroups.filter(r=>r.marker===marker&&map.has(r.comparison_id)).sort(sortMarkers);
      const name=r=>r.basis_label||(r.kind==='pooled_posthoc'?'PATHWAY + NAVIGATOR · 合并':shortLabel(map.get(r.comparison_id)));
      chartRows=sub.map(s=>({...catalogRow(map.get(s.comparison_id),null),analysis_basis:s.kind,reported_analysis:name(s),marker,
        threshold:threshold(s),n_active:s.n?.[0]??null,n_control:s.n?.[1]??null,rate_ratio:s.rate_ratio,
        ci_level:s.level,low:s.ci?.[0],high:s.ci?.[1],interaction_p:s.interaction_p,
        annual_active:s.rates?.[0]??null,annual_control:s.rates?.[1]??null,reduction_pct:reduction({estimate:s.rate_ratio}),source:url(s.source_id)}));
      const traces=[...Map.groupBy(sub,name)].map(([n,rows])=>({type:'scatter',mode:'markers',name:n,x:rows.map(threshold),
        y:rows.map(s=>reduction({estimate:s.rate_ratio})),customdata:rows.map(s=>[
          s.rate_ratio,s.level??'—',s.ci?.join('–')??'—',s.n?pair(s.n):'未披露',s.interaction_p??'未披露',s.kind==='pooled_posthoc'?'合并事后分析':'原试验分层']),
        error_y:{type:'data',symmetric:false,array:rows.map(s=>s.ci?(s.rate_ratio-s.ci[0])*100:0),arrayminus:rows.map(s=>s.ci?(s.ci[1]-s.rate_ratio)*100:0)},
        hovertemplate:'%{x}<br>相对下降 %{y:.1f}%<br>RR %{customdata[0]} · %{customdata[1]}% CI %{customdata[2]}<br>n %{customdata[3]} · 交互 P %{customdata[4]}<br>%{customdata[5]}<extra>%{fullData.name}</extra>',marker:{size:10}}));
      el('resp-chart-detail').innerHTML=sub.length?`<details><summary>分层样本、交互检验及原件</summary>${table(
        ['研究分析','原阈值','Rate Ratio','组别样本量','交互 P 值','来源'],
        sub.map(s=>[safe(name(s)),safe(threshold(s)),numberCI(s.rate_ratio,s.ci,s.level),pair(s.n),safe(s.interaction_p??'—'),source(s.source_id,'原件')]))}</details>`:'';
      chartConfig('横轴保留原研究阈值。重叠区间可同时显示，点之间无连线。误差线采用各原件置信水平。未入库置信区间的观测只显示点估计。',
         traces,{height:400,xaxis:{type:'category',title:marker==='eos'?'基线血嗜酸性粒细胞':'基线 FeNO'},
           yaxis:{title:'急性加重率相对下降（%）',zeroline:true,zerolinecolor:'#596f78'}});
      return;
    }
    if(mode==='fev'){
      const matched=tableRows.map(r=>[r,annual(r),sameVisit(r)]).filter(([,x,f])=>x&&f);
      chartRows=matched.map(([r,x,f])=>catalogRow(r,x,{FEV1_ml:f.delta_ml,FEV1_week:f.week,FEV1_measure:f.measure,FEV1_source:url(f.source_id)}));
      const traces=[...Map.groupBy(matched,([,,f])=>measures[f.measure])].map(([name,rows])=>({
        type:'scatter',mode:'markers',name,x:rows.map(([,x])=>reduction(x)),y:rows.map(([,,f])=>f.delta_ml),
        text:rows.map(([r,,f])=>safe(names(r)+' · W'+f.week)),hovertemplate:'%{text}<br>相对下降 %{x}% · FEV₁ %{y} mL<extra>%{fullData.name}</extra>',
        marker:{color:'#25667b',size:11}}));
      chartConfig('仅配对同一试验、方案、分析人群、组别分母及访视。支扩前后读数分列。',
        traces,{height:380,xaxis:{title:'急性加重率相对下降（%）',zeroline:true},yaxis:{title:'FEV₁ 组间差（mL）',zeroline:true}});
      return;
    }
    const selected=tableRows.map(r=>[r,annual(r)]).filter(([,x])=>mode==='rates'?x?.arm_values:x?.estimate!=null);
    chartRows=selected.map(([r,x])=>catalogRow(r,x));
    const short=mobile.matches;
    const dose=r=>r.dose.replace(/\s+(SC|IV)$/,'');
    const labels=selected.map(([r])=>short?safe(r.label)+'<br>'+safe(dose(r)):safe(r.label+' · '+r.drug+' '+dose(r)));
    const ids=selected.map(([r])=>r.id);
    const opts={height:Math.max(370,145+selected.length*(short?34:25)),margin:{l:short?112:306,r:22,t:24,b:64},
      yaxis:{autorange:'reversed',type:'category',categoryorder:'array',categoryarray:ids,
        tickmode:'array',tickvals:ids,ticktext:labels,tickfont:{size:short?9:11}}};
    if(mode==='rates'){
      const traces=selected.length?['实验组','对照组'].map((name,i)=>({type:'bar',orientation:'h',name,
        y:ids,x:selected.map(([,x])=>x.arm_values[i]),marker:{color:i?'#839ca9':'#276d79'},
        text:selected.map(([,x])=>num(x.arm_values[i],2)),customdata:selected.map(([r])=>safe(names(r))),
        textposition:'auto',hovertemplate:'%{customdata}<br>%{x:.2f} 次/人年<extra>%{fullData.name}</extra>'})):[];
      chartConfig('每对条形为同一试验内披露的年化事件率。COPD 与哮喘各自独立筛选。',traces,
        {...opts,barmode:'group',xaxis:{title:'急性加重（次 / 人年）',rangemode:'tozero'}});
      return;
    }
    const traces=[...Map.groupBy(selected,([r])=>r.status)].map(([status,rows])=>({type:'scatter',mode:'markers',name:formal[status],
      y:rows.map(([r])=>r.id),x:rows.map(([,x])=>x.estimate),marker:{size:9,color:colors[status]||'#496986'},
      error_x:{type:'data',symmetric:false,array:rows.map(([,x])=>x.ci?x.ci[1]-x.estimate:0),
        arrayminus:rows.map(([,x])=>x.ci?x.estimate-x.ci[0]:0)},
      customdata:rows.map(([r,x])=>[x.ci_level??'—',x.ci?.join('–')??'—',reduction(x),r.p??'—',safe(names(r))]),
      hovertemplate:'%{customdata[4]}<br>RR %{x:.2f} · %{customdata[0]}% CI %{customdata[1]}<br>相对下降 %{customdata[2]}% · P %{customdata[3]}<extra>%{fullData.name}</extra>'}));
    chartConfig('相对下降使用原文模型的 1 − Rate Ratio。首次加重 HR、期间事件率及患者比例保留在表内详情。置信水平随原文。',
      traces,{...opts,xaxis:{title:'Rate Ratio（实验组 / 对照组）'},shapes:[{type:'line',x0:1,x1:1,y0:0,y1:1,yref:'paper',line:{color:'#647982',dash:'dash'}}]});
  }

  function renderExtras(){
    el('resp-dose').innerHTML=table(['药物','获批或在研状态','负荷方案','维持给药','约每年维持次数','同方案试验证据','方案原件'],
      data.respiratory_regimens.filter(r=>r.indication===disease).map(r=>{
        const evidence=regimenEvidence(r,data.respiratory_comparisons);
        const readings=evidence.map(t=>{
          const x=annual(t);
          const result=x?.estimate!=null?`RR ${num(x.estimate,3)} · ${safe(formal[t.status])}`:
            t.fev1.length?`FEV₁ ${signed(t.fev1[0].delta_ml)} mL`:'本方案已登记或结果待完整披露';
          return `<div>${safe(t.label)} · ${safe(t.dose)} · ${result} · ${sourceTag(t)}</div>`;
        }).join('');
        return [safe(data.molecules[r.molecule_id].name),safe(r.status),safe(r.loading||'—'),safe(r.maintenance),
          r.spacing_weeks?String(Math.round(52/r.spacing_weeks)):'—',readings||'—',sourceTag(r)];
      }));
    el('resp-development').innerHTML=data.respiratory_development.filter(r=>r.diseases.includes(disease)).map(r=>
      `<p><strong>${safe(data.molecules[r.molecule_id].name)}</strong> · ${safe(r.label)}。 ${safe(r.status)} ${source(r.source_id,'原件')}</p>`).join('');
    el('resp-science').innerHTML=data.respiratory_biomarkers.map(r=>`<p><strong>${safe(r.marker)}</strong> · ${safe(r.text)} ${sourceTag(r)}</p>`).join('');
  }
  function select(reset=false){
    if(!disease)return;
    const rows=data.respiratory_comparisons.filter(r=>r.indication_id===disease);
    readoutGroups=data.respiratory_readouts?.[disease]||{};
    if(reset)option('resp-mechanism',[['all','全部机制'],...[...new Set(rows.map(r=>r.mechanism))].map(x=>[x,x])],'all');
    const mechanism=el('resp-mechanism').value,scope=el('resp-scope').value;
    tableRows=rows.filter(r=>(mechanism==='all'||r.mechanism===mechanism)&&
      (scope==='all'||(scope==='key'?Object.values(readoutGroups).some(labels=>labels.includes(r.label)):
        scope==='phase3'?r.phase==='III':['failed','nominal'].includes(r.status))));
    renderTable();
    renderChart();
  }
  mobile.addEventListener('change',()=>{if(disease)renderChart();});
  for(const id of ['resp-mechanism','resp-scope','resp-group'])el(id).addEventListener('change',()=>select());
  for(const id of ['resp-chart-kind','resp-marker'])el(id).addEventListener('change',renderChart);
  el('resp-type-map').addEventListener('click',()=>{
    el('map-lane').value='type2';
    el('map-lane').dispatchEvent(new Event('change'));
  });
  el('resp-csv').addEventListener('click',()=>exportCsv(disease+'-clinical.csv',tableRows.flatMap(r=>{
    const measures=r.exacerbations.length?r.exacerbations:[null];
    return measures.map(x=>catalogRow(r,x,{FEV1_results:JSON.stringify(r.fev1.map(f=>({...f,source:url(f.source_id)}))),
      OCS:r.ocs?JSON.stringify(r.ocs):null,quality:r.quality.length?JSON.stringify(r.quality):null,
      safety:r.safety.length?JSON.stringify(r.safety.map(x=>({...x,source:url(x.source_id||r.source_id)}))):null}));
  })));
  el('resp-chart-csv').addEventListener('click',()=>exportCsv(disease+'-'+el('resp-chart-kind').value+'.csv',chartRows));
  el('resp-png').addEventListener('click',()=>imageExport('resp-chart',disease+'-'+el('resp-chart-kind').value));
  return id=>{
    disease=id in labels?id:null;
    el('respiratory-report').hidden=!disease;
    if(!disease)return false;
    el('resp-scope').value='key';
    el('resp-group').value='setting';
    el('resp-chart-kind').value='forest';
    select(true);
    renderExtras();
    return true;
  };
}
