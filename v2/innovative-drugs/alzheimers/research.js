import {all,chart,el,escape,fmt,handlePoint,index,openLazy,option,rowTable,sourceLink,readAsset} from '../components.js';
import {riskHorizon} from '../beyond-pd1/analytics.js';
import {annotateReport} from '../clinical-report-layout.js';
import {connectEndpointGuide} from '../endpoint-guide.js';
import {pathway,relations} from '../immunology/pathway.js';
import {download,downloadControl,plotControl} from '../../assets/research-export.js';

const stages={early:'有症状早期 · MCI／轻度阿尔茨海默病痴呆',preclinical:'临床前 · 病理阳性无症状',later:'轻至中度或中度阶段',inherited:'遗传型研究队列'};
const outcomes={met:'达到主要终点',failed:'未达主要终点',mixed:'共同主要终点结果不一致'};
const actionNames={initial:'首次获批',commercial_launch:'开始商业供应',traditional_approval:'完全批准',approval_announced:'公告获批',sc_initiation_approval:'皮下起始治疗获批',commercial_discontinuation:'停止商业化',application_withdrawn:'撤回上市申请',accelerated_approval:'加速批准'};
const markers={ 'aria-e':'ARIA-E（MRI）','aria-h':'ARIA-H（MRI）','symptomatic-aria-e':'症状性 ARIA-E',
  'intracerebral-hemorrhage':'脑内出血 >1 cm',infusion:'输液相关反应'};
const palette=['#15645d','#335fc0','#8a5a8d','#7a571d'];
const axes={zeroline:true,zerolinecolor:'#859b9c',gridcolor:'#e7eeee',automargin:true};
const caption=(str)=>`<small>${escape(str)}</small>`;
const value=(r,key)=>r.observations.find(x=>x.key===key);
const pair=r=>r?.values?.map(fmt).join(' / ')||'—';
const endpointNames={'cdr-dose-response':'CDR-SB 剂量反应（MCP-Mod）','cdr-sb':'CDR-SB',iadrs:'iADRS',pacc:'PACC',adas11:'ADAS-Cog11',adas12:'ADAS-Cog12',adas14:'ADAS-Cog14','adcs-adl':'ADCS-ADL'};
const eventPair=(r)=>r?.events?.map((e,i)=>`${e}/${r.n[i]} (${fmt(r.values[i])}%)`).join(' / ')||'—';
const relativeAtEndpoint=r=>r?.relative_slowing??(r?.values?slowing(difference(r),...r.values):null);
const signed=x=>x==null?'—':(x>0?'+':'')+fmt(x);
const ci=r=>r?.ci?`95% CI ${r.ci.map(fmt).join(' 至 ')}`:'';
const asMonths=(x,unit)=>unit==='周'?x*7/30.4375:x;
const difference=r=>r?.estimate??(r?.values?r.values[0]-r.values[1]:null);
function slowing(d,active,control){
  return Number.isFinite(d)&&active>=0&&control>0?-100*d/control:null;
}

const db=await readAsset('alzheimers/research.json');
const trial=index(db.trials);
const comparison=index(db.comparisons);
const small=matchMedia('(max-width:650px)');
const name=t=>t.short_name||t.title;
const mol=r=>db.molecules[trial.get(r.trial_id).molecule_ids[0]];
const issuer=r=>db.companies[mol(r).company_id]?.name;
const url=id=>db.sources[id]?.url;
const link=(id,label)=>sourceLink(url(id),label||db.sources[id]?.title);
connectEndpointGuide(el('ad-endpoint-guide'),document.querySelector('main'),'alzheimers');
const field=id=>el(id).value;
const status=r=>outcomes[r.status]||'结果待核实';
const params=new URLSearchParams(location.search);

function mountPathway(){
  const dto=db.pathway,host=el('pathology-map');
  let selected;
  const pathwayDB={layers:dto.columns,lanes:dto.lanes,pathway_nodes:dto.nodes,pathway_edges:dto.edges,overview:{nodes:dto.nodes,edges:dto.edges.map(e=>e.id),columns:dto.columns},
    target_disease_evidence:[],drug_target_actions:dto.nodes.flatMap(n=>n.drugs.map(id=>({node_id:n.id,molecule_id:id}))),molecules:db.molecules};
  const render=()=>{
    pathway(host,pathwayDB,{mode:'drug',lane:field('map-lane')||null,advanced:true,narrow:small.matches,selected,onselect:show});
    const svg=host.querySelector('svg');
    svg.setAttribute('aria-label','阿尔茨海默病病理机制与治疗靶点');
    svg.querySelector('title').textContent='阿尔茨海默病病理机制与治疗靶点';
  };
  function show(id){
    selected=id;
    const node=dto.nodes.find(r=>r.id===id);
    const related=dto.edges.filter(r=>r.from_id===id||r.to_id===id);
    const matched=db.comparisons.filter(r=>trial.get(r.trial_id).molecule_ids.some(m=>node.drugs.includes(m)));
    el('map-detail').innerHTML=`<h3>${escape(node.label)}</h3><p>${escape(node.description)}</p>
    ${matched.length?rowTable(['药物／试验','阶段与结果','来源'],matched.map(r=>[
      escape(mol(r).name+' · '+name(trial.get(r.trial_id))),escape(stages[r.stage]+' · '+status(r)),link(r.source_id)
    ])):node.drugs.length?`<p>${escape(node.drugs.map(m=>db.molecules[m]?.name||m).join('、'))} · 见登记管线</p>`:''}
    ${related.map(r=>`<p>${escape(relations[r.relation])} · ${escape(r.description)} ${link(r.source_id)}</p>`).join('')}`;
    render();
  }
  const select=el('map-lane');
  select.add(new Option('全部泳道',''));
  dto.lanes.forEach(r=>select.add(new Option(r.label,r.id)));
  if(small.matches)select.value=dto.lanes[0].id;
  select.addEventListener('change',()=>{selected=null;render();});
  small.addEventListener('change',()=>{if(small.matches&&!select.value)select.value=dto.lanes[0].id;render();});
  el('map-export').addEventListener('click',()=>download('alzheimers-pathology.svg',new XMLSerializer().serializeToString(host.querySelector('svg')),'image/svg+xml'));
  render();
}

function clinical(){
  const ext=db.followup||[];
  if(ext.length){
    const host=document.createElement('section');
    host.id='clarity-lte';
    host.innerHTML='<h3>Clarity AD · 五年开放标签随访</h3><p>ADNI 和 BioFINDER 为外部自然史队列。以下结果单列，不参与 18 个月随机对照比较。风险下降采用报告值，不由粗比例反推。</p>'+
      rowTable(['随访','人群或对照','终点','报告值','治疗 / 外部队列'],ext.map(r=>[r.window,r.external,r.metric,r.value+' '+r.unit,r.external_pct?r.treated_pct+'% / '+r.external_pct+'%':'—']))+
      link(ext[0].source_id,'CTAD 2026 原件');
    el('readouts').append(host);
  }
  el('ad-filters').innerHTML=option('ad-stage','疾病分期',[all(),...Object.entries(stages)],'all')+
    option('ad-mode','证据',[['selected','关键临床结果'],['all','含分析亚组'],['failed','主要终点未达到']],'selected');
  const labels=['药物及企业','试验／阶段','分期与人群','随机人数／访视','CDR-SB 基线','CDR-SB 变化','CDR-SB 差值','相对减缓','iADRS 或其他终点','Aβ PET 差值','ARIA-E / H','统计状态及来源'];
  let selected=[];
  const trialN=r=>r.randomized?.reduce((x,y)=>x+y,0)??r.published_enrollment??null;
  const ordered=['NCT03887455','NCT04437511','NCT03444870','NCT03443973','NCT02484547','NCT02477800','NCT02008357','NCT04777396','NCT04777409'];
  function render(){
    const region=field('ad-stage'),mode=field('ad-mode');
    selected=db.comparisons.filter(r=>(region==='all'||r.stage===region)&&(mode==='all'||r.featured!==false)&&
      (mode!=='failed'||r.status==='failed')).sort((a,b)=>(ordered.includes(a.trial_id)?ordered.indexOf(a.trial_id):ordered.length)-(ordered.includes(b.trial_id)?ordered.indexOf(b.trial_id):ordered.length));
    selected=[...Map.groupBy(selected,r=>mol(r).mechanism).values()].flatMap(group=>[...Map.groupBy(group,r=>mol(r).name).values()].flat());
    const results=selected.map(r=>{
      const cdr=value(r,'cdr-sb'),pet=value(r,'amyloid');
      const other=r.observations.filter(o=>endpointNames[o.key]&&o.key!=='cdr-sb'&&o.key!=='cdr-dose-response');
      const theta=relativeAtEndpoint(cdr);
      const arias=['aria-e','aria-h'].map(k=>value(r,k)).filter(Boolean);
      const t=trial.get(r.trial_id);
      return [`<strong>${escape(mol(r).name)}</strong>`+caption(issuer(r)+' · '+mol(r).mechanism),
        sourceLink('https://clinicaltrials.gov/study/'+r.trial_id,name(t))+caption(t.phases.map(i=>i.replace('PHASE','Ph ')).join(' / ')),
        escape(stages[r.stage])+caption(r.population)+(r.eligibility?`<details><summary>入组</summary>${escape(r.eligibility)}</details>`:''),escape(fmt(trialN(r)))+caption(r.visit),
        escape(r.baseline_cdr?.map(fmt).join(' / ')||'—'),escape(pair(cdr))+ (cdr?.visit_n?caption('末次访视 n='+cdr.visit_n.join(' / ')):''),escape(signed(cdr?.estimate))+caption(ci(cdr)),
        escape(theta==null?'—':signed(theta)+'%')+(theta==null?'':caption(cdr?.relative_slowing!=null?'原文模型':'描述性复算')),other.length?other.map(o=>`${escape(endpointNames[o.key])} ${escape(pair(o))}${caption(signed(o.estimate)+(o.ci?' · '+ci(o):''))}${o.visit_n?caption('末次访视 n='+o.visit_n.join(' / ')):''}`).join(''):'—',
        pet?escape(signed(pet.estimate)+' CL')+caption(pet.population):'—',
        arias.length?arias.map((o,i)=>escape((i?'H ':'E ')+pair(o)+'%')).join('<br>'):'—',
        `<strong>${escape(status(r))}</strong>${caption('主要终点：'+(endpointNames[r.primary]||r.primary)+(value(r,r.primary)?.p?' · p '+value(r,r.primary).p:''))}${caption(r.dose)}${r.protocol_stop?`<details><summary>给药与停药规则</summary>${escape(r.protocol_stop)}</details>`:''}${r.interpretation?caption(r.interpretation):''}${link(r.source_id,'原文')}${r.extension_source_id?link(cdr.source_id,'差值')+link(r.extension_source_id,'开放延长期'):''}`];
    });
    el('ad-readouts').innerHTML=rowTable(labels,results);
    el('ad-readouts').querySelectorAll('tbody tr').forEach((row,i)=>{
      row.classList.add('ad-readout',`ad-${selected[i].status}`);
      row.dataset.trial=selected[i].trial_id;
      const mechanism=mol(selected[i]).mechanism;
      if(i===0||mol(selected[i-1]).mechanism!==mechanism){
        const header=document.createElement('tr');header.className='ad-mechanism';
        const cell=document.createElement('th');cell.colSpan=labels.length;cell.textContent=mechanism;
        header.append(cell);row.before(header);
      }
      row.querySelectorAll('td').forEach((td,j)=>td.dataset.title=labels[j]);
    });
    el('ad-count').textContent=`${selected.length} 个分析人群 · ${new Set(selected.map(r=>r.trial_id)).size} 项随机试验`;
    downloadControl(el('ad-export'),'alzheimers-readouts.csv',()=>selected.flatMap(r=>r.observations.map(o=>({
      试验:name(trial.get(r.trial_id)),登记号:r.trial_id,药物:mol(r).name,分期:stages[r.stage],筛选标准:r.eligibility,
      人群:o.population||r.population,访视:r.visit,终点:o.key,单位:o.unit,方案:r.dose,实验组:o.values?.[0],对照组:o.values?.[1],
      实验组分母:o.n?.[0],对照组分母:o.n?.[1],分母口径:o.n_basis,末访实验组:o.visit_n?.[0],末访对照组:o.visit_n?.[1],原文相对减缓:o.relative_slowing,组间估计:o.estimate,CI下限:o.ci?.[0],CI上限:o.ci?.[1],P值:o.p,
      统计状态:status(r),安全性观察期:o.safety_window,观察期登记:o.safety_window_url,表图:o.locator,来源:url(o.source_id||r.source_id)
    }))));
  }
  if(stages[params.get('stage')])el('ad-stage').value=params.get('stage');
  el('ad-filters').addEventListener('change',render);
  render();
}

function exportChart(id,graph,name,rows){
  const host=el(id);
  downloadControl(host,name+'.csv',()=>rows);
  plotControl(host,graph,name,rows.length>0);
}
async function curves(){
  const controls=el('curves-controls');
  const series=Map.groupBy(db.curves,c=>c.comparison_id);
  controls.innerHTML=option('cdr-trial','试验',[all(),...[...series.keys()].map(k=>[k,name(trial.get(comparison.get(k).trial_id))])],'all')+
    option('cdr-mode','显示',[['arms','双组绝对变化'],['delta','同访视组间差'],['slowing','同访视相对减缓']],'arms');
  async function render(){
    const filter=field('cdr-trial'),mode=field('cdr-mode'),traces=[],exports=[],endLabels=[];
    let k=0;
    for(const [id,group] of series){
      const color=palette[k++];
      if(filter!=='all'&&filter!==id)continue;
      const [a,b]=[...group].sort((l,r)=>l.arm-r.arm),comp=comparison.get(id),title=name(trial.get(comp.trial_id));
      const contrast=value(comp,'cdr-sb');
      const changes=a.points.map((p,i)=>{
        const ctl=b.points[i], delta=i===a.points.length-1?contrast.estimate:p.value-ctl.value;
        return {...p,value:mode==='delta'?delta:i===a.points.length-1?relativeAtEndpoint(contrast):slowing(delta,p.value,ctl.value),n:null,
          error_points:p.error_points==null?null:p.error_points+ctl.error_points};
      });
      for(const [j,points] of (mode==='arms'?[a.points,b.points]:[changes]).entries()){
        const label=title+(mode==='arms'?(j===0?' · '+mol(comp).name:' · 安慰剂'):'');
        const last=points.at(-1);
        if(Number.isFinite(last.value))endLabels.push({id:label,week:asMonths(last.time,a.time_unit),value:last.value,
          lines:[`${mode==='arms'?(j===0?mol(comp).name:'安慰剂'):mol(comp).name} · ${signed(last.value)}${mode==='slowing'?'%':' 分'}`,`${title} · ${status(comp)}`]});
        for(const p of points)exports.push({试验:title,系列:label,原始访视:p.time,访视单位:a.time_unit,绘图月:asMonths(p.time,a.time_unit),
          人群:comp.population,值:p.value,单位:mode==='slowing'?'%':'分',样本数:p.n,观测:p.origin,读图误差分:p.error_points,来源:url(a.source_id)});
        traces.push({type:'scatter',mode:'lines+markers',name:label,x:points.map(p=>asMonths(p.time,a.time_unit)),
          y:points.map(p=>p.value),connectgaps:false,line:{color,width:2.4,dash:j?'dash':'solid'},
          marker:{size:7,symbol:points.map(p=>p.origin==='published'?'circle':'circle-open')},
          customdata:points.map(p=>[p.time,a.time_unit,p.n??'—',p.origin==='published'?'原文精确值':'原图数字化']),
          hovertemplate:'%{fullData.name}<br>%{customdata[0]} %{customdata[1]} · %{y:.2f}<br>n=%{customdata[2]} · %{customdata[3]}<extra></extra>'});
      }
    }
    const y=mode==='arms'?'CDR-SB 较基线变化（分）':mode==='delta'?'CDR-SB 组间差（分）':'相对恶化减缓（%）';
    const graph=await chart('cdr-chart',traces,{x:'治疗月数',y,height:small.matches?430:450,margin:{t:35,b:95,l:66,r:20},
      title:{text:'原图实际访视 · 空心为数字化读数',font:{size:13}}});
    const applyLabels=()=>window.Plotly.relayout(graph,{annotations:annotateReport(graph,endLabels,{}).placements});
    graph.removeAllListeners?.('plotly_relayout');
    await applyLabels();
    graph.on('plotly_relayout',event=>{if(!Object.keys(event).every(k=>k.startsWith('annotations')))requestAnimationFrame(applyLabels);});
    exportChart('cdr-export',graph,'cdr-sb-progression',exports);
  }
  controls.addEventListener('change',()=>void render());
  await render();
}
async function clearance(){
  const host=el('clearance-controls');
  host.innerHTML=option('pet-cohort','人群配对',[['study','纳入试验层面关联'],['matched','限完全相同分析集']],'study')+
    option('pet-effect','临床效应',[['absolute','CDR-SB 组间差（分）'],['relative','相对恶化减缓（%）']],'absolute');
  async function render(){
    const relative=field('pet-effect')==='relative';
    const points=db.comparisons.flatMap(r=>{
      const p=value(r,'amyloid'),c=value(r,'cdr-sb');
      if(r.featured===false||!p||!c||(field('pet-cohort')==='matched'&&!p.match_population))return [];
      const y=relative?relativeAtEndpoint(c):c.estimate;
      return y==null?[]:[{r,p,c,x:-p.estimate,y}];
    });
    el('clearance-scope').textContent=points.length?
      '横轴为同试验内较安慰剂的 Aβ 下降，CDR-SB 较安慰剂负差表示恶化较慢。空心点用于试验层面关联，药物间差异未经随机头对头检验。':
      '当前没有同分析集、同访视的已核实样本。可切回试验级关联，查看 PET 亚组与临床结果。';
    const labels=points.map(({r,p,x,y})=>{
      const t=name(trial.get(r.trial_id));
      const effect=`${fmt(x)} CL · ${signed(y)}${relative?'%':' 分'}`;
      const lines=small.matches?[t,effect,status(r)]:
        [mol(r).name+' · '+t,effect,`${r.visit} · ${status(r)}`,r.population+'／PET 子样本'];
      return {id:r.id,week:x,value:y,lines};
    });
    const traces=points.length?[{type:'scatter',mode:'markers',x:points.map(p=>p.x),y:points.map(p=>p.y),
      marker:{size:12,symbol:points.map(p=>p.p.match_population?'circle':'circle-open'),
        color:points.map(p=>p.r.status==='met'?'#146d65':'#a36643')},
      text:labels.map(l=>l.lines.join('<br>')),
      customdata:points.map((p,i)=>i),
      hovertemplate:'%{text}<br>Aβ 下降 %{x:.2f} CL · 纵轴 %{y:.2f}<extra></extra>'
    }]:[];
    const values=points.map(p=>p.y);
    const extent=relative?[Math.min(-6,...values),Math.max(36,...values)+4]:[Math.min(-.85,...values),Math.max(.05,...values)+.03];
    const graph=await chart('amyloid-chart',traces,{height:small.matches?540:500,xaxis:{...axes,title:'Aβ PET 相对安慰剂下降（Centiloid）',range:[18,115]},
      yaxis:{...axes,title:relative?'相对恶化减缓（%）':'CDR-SB 组间差（分）',range:extent},showlegend:false,margin:{t:33,b:75,l:68,r:25}});
    const annotate=()=>window.Plotly.relayout(graph,{annotations:annotateReport(graph,labels,{}).placements});
    graph.removeAllListeners?.('plotly_relayout');
    if(labels.length){
      await annotate();
      graph.on('plotly_relayout',event=>{
        if(!Object.keys(event).every(k=>k.startsWith('annotations')))requestAnimationFrame(annotate);
      });
    }
    exportChart('amyloid-export',graph,'amyloid-and-clinical-benefit',points.map(({r,p,c,x,y})=>({
      试验:name(trial.get(r.trial_id)),登记号:r.trial_id,药物:mol(r).name,方案:r.dose,访视:r.visit,PET人群:p.population,临床人群:r.population,
      同分析人群:p.match_population?'是':'否，试验级关联',CL下降:x,临床效应:y,临床单位:relative?'%':'分',CDRSB下限:c.ci?.[0],CDRSB上限:c.ci?.[1],
      主要终点:r.primary,状态:status(r),来源:url(p.source_id||r.source_id)
    })));
    el('amyloid-point').replaceChildren();
    handlePoint(graph,event=>{
      const {r,p,c}=points[event.customdata];
      el('amyloid-point').innerHTML=`<strong>${escape(name(trial.get(r.trial_id)))}</strong>
        <p>${escape(r.dose)} · ${escape(r.visit)} · ${escape(status(r))}</p>
        <p>PET · ${escape(p.population)} ${escape(p.n?.join(' / ')||'')} · ${link(p.source_id||r.source_id,p.locator)}</p>
        <p>CDR-SB · ${escape(r.population)} · ${escape(ci(c))} ${link(r.source_id)}</p>`;
    });
  }
  host.addEventListener('change',()=>void render());
  await render();
}

async function progression(){
  const controls=el('progression-controls');
  const cohorts=index(db.progression_curves.map(row=>({...row,id:row.comparison_id})));
  controls.innerHTML=option('progress-cohort','分析人群',[...cohorts.values()].map(row=>[row.id,row.population]),'NCT04437511/main')+
    option('progress-risk-floor','共同风险集下限',[['0','显示原图全程'],['100','每组至少 100 人'],['400','每组至少 400 人'],['500','每组至少 500 人']],'0');
  async function render(){
    const row=cohorts.get(field('progress-cohort')),limit=Number(field('progress-risk-floor'));
    const c=comparison.get(row.comparison_id), effect=value(c,'adprogress');
    const horizon=Math.min(...row.arms.map(arm=>riskHorizon({...arm,origin:row.origin},{points:row.risk_days.map((day,i)=>({month:day,at_risk:arm.number_at_risk[i]}))},limit)??0));
    const series=['Donanemab','安慰剂'];
    const colors=['#ae5e13','#16626a'];
    const axesText='进入下一 CDR-G 分期的累计比例（%）';
    const selected=row.arms.map(arm=>arm.points.filter(([day])=>day<=horizon));
    const graph=await chart('progression-chart',horizon>0?selected.map((points,i)=>({type:'scatter',mode:'lines',name:series[i],
      x:points.map(p=>p[0]),y:points.map(p=>p[1]),line:{shape:'hv',color:colors[i],width:2.2},
      hovertemplate:'%{fullData.name}<br>第 %{x} 天 · %{y:.1f}%（读图）<extra></extra>'})):[],
      {x:'距基线天数',y:axesText,title:{text:'TRAILBLAZER-ALZ 2 · 原图数字化',font:{size:14}},margin:{t:42,b:82,r:20,l:66}});
    el('progression-method').innerHTML=`${escape(row.analysis)}。HR ${fmt(effect.estimate)}（${escape(ci(effect))}）。${link(row.source_id,row.locator+' · 原图与风险集')}<br>${escape(row.method)} 读图误差约 ±${row.reading_error_pp} 个百分点、±${row.time_error_days} 天。${limit?`按两组共同满足下限的最后一个实报时点截断至第 ${horizon} 天。`:''}`;
    el('progression-risk').innerHTML=rowTable(['原图风险集',...row.risk_days.map(day=>day+' 天')],row.arms.map(arm=>[
      escape(series[arm.arm]),...arm.number_at_risk.map(r=>escape(fmt(r)))]));
    const rows=horizon>0?selected.flatMap((points,i)=>points.map(([day,pct])=>({
      试验:'TRAILBLAZER-ALZ 2',人群:row.population,方案:series[i],天:day,累计进展百分比:pct,观察类型:'原图数字化',
      读图误差百分点:row.reading_error_pp,时间误差天:row.time_error_days,原文风险集:row.arms[i].number_at_risk[row.risk_days.indexOf(day)],
      HR:effect.estimate,CI下限:effect.ci[0],CI上限:effect.ci[1],图号:row.locator,原件哈希:db.sources[row.source_id].sha256,来源:url(row.source_id)
    }))):[];
    exportChart('progression-export',graph,'cdr-g-time-to-progression',rows);
  }
  controls.addEventListener('change',()=>void render());
  await render();
}

function other(){
  const observedSafety=o=>o?.safety_window?escape(o.safety_window)+' '+sourceLink(o.safety_window_url,'观察期登记'):'原文安全性观察期';
  const safety=db.comparisons.flatMap(r=>r.observations.filter(o=>markers[o.key]).map(o=>[
    escape(name(trial.get(r.trial_id))),escape(markers[o.key]),escape(o.n.map((n,i)=>`${o.events[i]}/${n} (${fmt(o.values[i])}%)`).join(' / ')),
    observedSafety(o),link(o.source_id||r.source_id,o.locator)]));
  const riskComps=db.comparisons.filter(r=>value(r,'aria-e'));
  const riskLabels=['药物与试验','主要终点结论','CDR-SB 组间差（分）','ARIA-E','ARIA-H','症状性 ARIA-E','分析集及来源'];
  el('aria-compare').innerHTML=rowTable(riskLabels,riskComps.map(r=>{
    const cdr=value(r,'cdr-sb');
    return [escape(mol(r).name+' · '+name(trial.get(r.trial_id)))+caption(r.visit),escape(status(r))+caption(endpointNames[r.primary]||r.primary),
      escape(signed(cdr?.estimate))+caption(ci(cdr)),...['aria-e','aria-h','symptomatic-aria-e'].map(key=>escape(eventPair(value(r,key)))),
      caption(r.safety_population||'至少接受一次试验给药')+link(r.source_id,'统计表')+(value(r,'aria-e')?.safety_window?'<p>'+observedSafety(value(r,'aria-e'))+'</p>':'')];
  }))+(db.pooled_safety||[]).map(r=>`<p><strong>${escape(r.label)}</strong> · ${escape(r.scope)}<br>${r.metrics.map(o=>escape(markers[o.key]+' '+eventPair(o))).join(' · ')}<br>${escape(r.note)} ${link(r.source_id,'FDA 历史说明书')}</p>`).join('');
  el('aria-compare').querySelectorAll('tbody tr').forEach(row=>{
    row.querySelectorAll('td').forEach((cell,i)=>cell.dataset.title=riskLabels[i]);
  });
  el('aria-table').innerHTML=rowTable(['试验','安全性指标','实验组／安慰剂','观察期','原文'],safety)+
    '<details><summary>按 APOE ε4 分层的 ARIA-E</summary>'+rowTable(['试验及亚组','实验组／安慰剂','原件'],
      db.apoe_safety.map(r=>[escape(name(trial.get(comparison.get(r.comparison_id).trial_id))+' · '+r.label),
        escape(r.events.map((e,i)=>`${e}/${r.denominators[i]} (${fmt(100*e/r.denominators[i])}%)`).join(' / ')),
        link(r.source_id,r.locator)]))+'</details>';
  el('label-table').innerHTML=rowTable(['产品及地区','获批用法','MRI 监测','说明书'],db.labels.map(r=>[
    escape(db.products[r.product_id].name+' · '+r.region),escape(r.scope),escape(r.mri),link(r.source_id)]));
  el('event-table').innerHTML=rowTable(['试验与分析集','定义','HR','CI','进展事件／分析分母','分析','来源'],db.comparisons.flatMap(r=>r.observations
    .filter(o=>o.key==='adprogress').map(o=>[escape(name(trial.get(r.trial_id))+' · '+r.population),escape('CDR-G 进入下一疾病分期'),
      escape(fmt(o.estimate)),escape(ci(o)),escape(o.event_counts?.map((count,i)=>`${count}/${o.n[i]}`).join(' / ')||'—'),escape(o.method),link(r.source_id,o.locator)])));
  el('ad-pipeline').innerHTML=rowTable(['试验及登记','分子','阶段及范围','登记状态','证据','主要完成日'],db.trials.map(t=>[
    sourceLink('https://clinicaltrials.gov/study/'+t.id,name(t))+caption(t.id),
    escape(t.molecule_ids.map(id=>db.molecules[id].name).join('、')),escape(t.phases.join(' / ')+' · '+(stages[t.ad_stage]||'分期以原登记为准')),
    escape(t.status),db.comparisons.some(r=>r.trial_id===t.id)?'已收录数值比较':t.result_status==='failed'?link(t.result_source_id,'未达主要终点 · 结果公告'):'登记资料',
    escape((t.completion_basis==='ESTIMATED'?'登记预计 · ':'')+(t.primary_completion||'—'))]))+
    '<h3>下一代机制证据</h3>'+rowTable(['药物／登记','人群及剂量','公开证据','原件'],db.next_mechanisms.map(r=>[
      escape(db.molecules[r.molecule_id].name+' · '+r.trial_id),escape(r.group),escape(r.finding),link(r.source_id)]));
  el('ad-diagnostics').innerHTML=`<ol class="ad-funnel">${db.funnel.map(s=>`<li>${escape(s)}</li>`).join('')}</ol>
    <p>血液标志物有助于初步路径分流，PET 和 CSF 可用于病理确认。实际使用范围、参考标准与检测通量依产品、机构和地区而异。</p>`+
    rowTable(['产品和适用人群','参考标准','样本','PPV','NPV','仅明确结果敏感度／特异度','不确定结果','来源'],db.diagnostics.map(r=>[
      escape(r.product)+caption(r.scope),escape(r.comparator),fmt(r.n),fmt(r.ppv)+'%',fmt(r.npv)+'%',fmt(r.sensitivity_definite)+'% / '+fmt(r.specificity_definite)+'%',escape(r.indeterminate),
      link(r.source_id)+(r.followup_source_id?' · '+link(r.followup_source_id,'批次召回记录'):'')]))+
    '<h3>已核实的检测与治疗观察</h3>'+rowTable(['环节','市场／产品','状态','时点','披露口径','来源'],(db.patient_path||[]).map(r=>[
      escape(r.step),escape(r.place+' · '+r.asset),escape(r.stage),escape(r.period),escape(r.data),link(r.source_id)]))+
    '<p class="muted">PPV 和 NPV 取自原验证人群，受先验患病率和不确定结果处理影响。敏感度及特异度排除 98 例不确定结果后计算，适用范围限于明确判定者。该路径未假设患者转化率。</p><p class="ad-figure-sources"><a href="../../ivd-icl/#pricing">检验收费与 IVD 监测</a><a href="../../medical-devices/#imaging-exports">CT／MRI 设备贸易</a><a href="../../medical-services/#trend">医疗服务量</a></p>';
  el('ad-commercial').innerHTML=rowTable(['产品','地区','期间','频次','金额（百万原币）','公司口径','来源'],[...db.sales].sort((a,b)=>b.period.localeCompare(a.period)).map(r=>[
    escape(db.products[r.product_id].name),escape(r.region),escape(r.period),escape(r.window==='annual'?'全年':'单季'),escape(fmt(r.million)+' '+r.currency),
    escape(r.geo_scope||r.income_type||'产品收入'),link(r.source_id)+(r.input_ids?' · '+r.input_ids.map(id=>db.sales.find(s=>s.id===id)).map(s=>link(s.source_id,s.period)).join(' '):'')]))+
    '<h3>公开标价与支付覆盖</h3>'+rowTable(['产品','地区','披露时点','口径','适用范围','来源'],db.commercial_access.map(r=>[
      escape(r.product),escape(r.region),escape(r.period),escape(r.type),escape(r.basis),link(r.source_id)]))+
    rowTable(['产品','地区','日期或期间','监管事项','适用范围','来源'],db.events.sort((a,b)=>b.period.localeCompare(a.period)).map(r=>[
      escape(db.products[r.product_id].name),escape(r.region),escape(r.period),escape(actionNames[r.action_kind]||r.action_kind),escape(r.scope),link(r.source_id)]))+
    rowTable(['合作／交易','公开日期','首付款（原币百万）','口径','来源'],db.deals.map(r=>[
      escape(r.title),escape(r.period),escape(r.upfront_million==null?'—':r.upfront_million+' '+r.currency),escape(r.scope),link(r.source_id)]));
  const sales=el('sales');
  async function renderSales(){
    const rows=db.sales.filter(r=>r.region==='world'&&r.window==='quarter'&&r.currency==='USD'&&r.income_type==='product');
    const trace=[...Map.groupBy(rows,r=>r.product_id)].map(([id,series],i)=>{
      const map=new Map(series.map(r=>[r.period,r.million]));
      const ordinal=p=>4*Number(p.slice(0,4))+Number(p.at(-1))-1;
      const nums=series.map(r=>ordinal(r.period)), min=Math.min(...nums),max=Math.max(...nums);
      const x=Array.from({length:max-min+1},(_,i)=>`${Math.floor((min+i)/4)}Q${(min+i)%4+1}`);
      return {type:'scatter',mode:'lines+markers',name:db.products[id].name,x,y:x.map(p=>map.get(p)??null),
        line:{color:palette[i]},connectgaps:false};
    });
    const graph=await chart('ad-sales-chart',trace,{x:'财务季度',y:'百万美元',title:{text:'全球产品收入 · 每季披露口径',font:{size:14}}});
    exportChart('ad-sales-export',graph,'alzheimers-worldwide-product-sales',rows.map(r=>({
      产品:db.products[r.product_id].name,期间:r.period,百万美元:r.million,收入口径:r.geo_scope,来源:url(r.source_id)
    })));
  }
  sales.addEventListener('toggle',()=>{if(sales.open)void renderSales();});
  if(location.hash==='#sales')sales.open=true;
  el('source-index').innerHTML=`<p><a href="../evidence/alzheimers.json">规范化证据与访视记录 JSON</a> · <a href="../endpoints/library.json">临床指标词典 JSON</a></p><p class="muted">研究快照 ${escape(db.as_of)}。病例范围、版本及经核验数值均随原文保留。</p>`+
    rowTable(['原始来源','发表日期','原文位置','原件版本哈希'],Object.entries(db.sources).map(([id,s])=>[
      link(id),escape(s.published||'—'),escape(s.locator||'—'),escape(s.sha256?.slice(0,16)||'—')]));
}
mountPathway();
clinical();
other();
openLazy('progression-events',progression,'#progression-events');
window.addEventListener('hashchange',()=>{
  if(location.hash==='#progression-events')el('progression-events').open=true;
});
await Promise.all([curves(),clearance()]);
document.documentElement.dataset.alzheimers='ready';
