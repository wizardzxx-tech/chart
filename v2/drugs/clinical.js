import {reviewed,panel} from './review.js';
import {$,el,link,btn,q,go,F,D,field,bind,all,details,raw,box,note,h,msg,unique,lookup,table,records,tables,json,fmt,exportCsv,download,fail} from './core.js';
import {endpoints} from './land.js';
import {sheets} from '../explorer/book.js';
import {plot,theme,colors} from '../assets/chart.js';
export async function clinical(A){
 const K=await tables('trials trial_results trial_arms trial_comparisons treatment_settings regimens regimen_components immunology_comparisons alzheimer_comparisons survival_analyses head_to_head_comparisons');
 const arms=lookup(K.trial_arms),trials=lookup(K.trials),settings=lookup(K.treatment_settings),reg=lookup(K.regimens),comparisons=lookup(K.trial_comparisons);
 const imm=groupLinks(K.immunology_comparisons,['active_result_id','control_result_id']);
 const comps=groupLinks(K.trial_comparisons,['experimental_arm_id','control_arm_id']);
 const ids=a=>unique([a.molecule_id,...K.regimen_components.filter(r=>r.regimen_id===a.regimen_id).map(r=>r.molecule_id)]);
 const name=a=>a?(reg[a.regimen_id]?.name||a.label||[A.moleculesBy[a.molecule_id]?.name,a.dose].filter(Boolean).join(' ')||a.role):'无对照';
 const rows=[];
 for(const x of [...K.trial_results,...K.survival_analyses]){
  const hr=!!x.comparison_id&&!!x.endpoint;
  const a=arms[hr?comparisons[x.comparison_id].experimental_arm_id:x.arm_id],t=trials[a.trial_id];
  const matches=hr?[comparisons[x.comparison_id]]:(comps.get(x.arm_id)||[]).filter(c=>!x.comparator_arm_id||[c.control_arm_id,c.experimental_arm_id].includes(x.comparator_arm_id));
  const adLinks=K.alzheimer_comparisons.filter(r=>r.arm_ids.includes(a.id)&&x.id.startsWith(r.id+'/'));
  for(const c of matches.length?matches:[null])for(const im of imm.get(x.id)||[null])for(const ad of adLinks.length?adLinks:[null]){
  const s=settings[c?.setting_id];
  const possible=K.trial_arms.filter(b=>b.trial_id===t.id&&b.role==='placebo');
  const paired=c?(a.id===c.control_arm_id?c.experimental_arm_id:c.control_arm_id):im?K.trial_results.find(r=>r.id===(x.id===im.control_result_id?im.active_result_id:im.control_result_id))?.arm_id:null;
  const ctrl=x.external?null:arms[x.comparator_arm_id||paired]||(!c&&possible.length===1&&a.id!==possible[0].id?possible[0]:null);
  const h2h=im&&K.head_to_head_comparisons.find(r=>r.comparison_id===im.id);
  const design=x.design||(c?(!c.control_arm_id?'单臂':(c.randomized?'随机 · ':'')+(c.control_class||'对照')):h2h?'头对头 · '+h2h.test:ctrl?.role==='placebo'?'安慰剂对照':t.design||'对照待核');
  const pop=x.group||x.population,metric=x.metric||x.endpoint,visit=x.week!=null?x.week+' 周':ad?.visit||x.window||'未列访视';
  const ind=unique([s?.indication_id,im?.indication_id,...(!s&&!im?t.indication_ids:[])]);
  const drugs=ids(a),value=hr?x.hr:x.value;
  const effect=hr?'HR':metric.includes('adjusted')?'安慰剂调整差值':metric.endsWith('_hr')?'HR':metric==='weight'?'较基线相对变化':x.unit||'原始值';
  const o={id:x.id,x,t,a,c,ad,im,h2h,ctrl,hr,s,drugs,ind,metric,visit,pop,value,effect,design,label:name(a),control:x.topic==='hematology'&&a.role==='control'?'共享对照，仅一次':x.external|| (!ctrl&&design.includes('单臂')?'无同期对照':ctrl?name(ctrl):c&&!c.control_arm_id?'单臂':'未匹配'),unit:hr?'HR':x.unit,est:x.estimand||'未列出',bg:im?.background||s?.prior_therapy||'',target:unique(drugs.flatMap(m=>A.drugs[m]?.targets||[]))};
  o.comparison=[c?.id,im?.id,ad?.id].filter(Boolean).join("|");
  rows.push(o)
  }
 }
 const src=lookup(await records('sources',unique(rows.map(r=>r.x.source_id))));
 for(const r of rows)r.source=src[r.x.source_id];
 return {rows,K}
}
export function record(r){
 const {x,t,a,s,ad,im,source}=r;
 return {结果ID:r.id,比较ID:r.comparison,试验:t.id,登记:t.registry_ids.join('|'),分子:r.drugs.join('|'),疾病:r.ind.join('|'),靶点:r.target.join('|'),场景:s?.name,试验组:a.id,方案:r.label,角色:a.role,对照或配对组:r.control,设计:r.design,剂量:a.dose,人群:r.pop,分析集:x.analysis||x.population,背景:r.bg,终点:r.metric,效应:r.effect,值:r.value??x.value_status,单位:r.unit,访视:r.visit,估计策略:r.est,样本量:x.analysis_n??x.denominator,组样本:x.analysis_n===129&&t.id==='NCT05396885'?null:a.n,随访月:x.followup_months,截止:x.cutoff,CI下限:x.ci_low,CI上限:x.ci_high??x.ci_high_status,亚组:x.subgroup_id,阶段:x.analysis_stage,结果状态:x.result_status||ad?.status,正式检验:x.formal_test,P:x.p_value,版本:x.version||x.id,来源类别:x.origin,停药处理:x.discontinuation||'见原文或未列明',缺失值处理:x.imputation||'见原文或未列明',评估:x.assessment,终点窗口:x.window,原始来源:source?.url,页表:x.locator||im?.locator||source?.locator,来源ID:x.source_id,原始字段:JSON.stringify(x)}
}
const title={scatter:'疗效散点',forest:'Forest · HR 与区间',km:'KM 曲线',dose:'剂量反应',time:'疗效时间',matrix:'疗效与安全性矩阵',subgroup:'亚组 · HR',table:'数据表'};
export default async function(A){
 const lookupVersion=q.get('review');
 if(lookupVersion){
  const ref=(await reviewed())[lookupVersion];
  if(!ref?.nct){msg('未匹配复核版本');D.append(go('返回临床比较','clinical'));return}
  const versions=panel([ref]);versions.open=true;
  msg('单试验来源核对 · 仅供对照，不进入比较统计');
  D.append(box(A.drug(ref.m),go('返回临床比较','clinical',ref.ind?{i:A.indicationsBy[ref.ind].disease_id,mode:'matrix',trial:ref.nct}:{})),versions);
  versions.querySelector('[data-review]').open=true;return
 }
 const [{rows,K},lib]=await Promise.all([clinical(A),json('../innovative-drugs/endpoints/library.json')]);
 const mode=field('mode','视图',Object.entries(title).map(([k,v])=>[v,k]),'forest');
 const disease=field('i','疾病',A.indications.map(x=>[x.name,x.disease_id]),'nsclc'),setting=field('setting','肿瘤场景',all('所有场景',K.treatment_settings.map(x=>[x.name,x.id]))),m=field('m','分子 / 实验组分',all('所有分子',A.molecules.map(x=>[x.name,x.id]))),target=field('target','靶点',all('全部靶点',A.targets.map(x=>[x.name,x.id]))),trial=field('trial','试验',all('全部登记',unique(rows.map(r=>r.t.id)).sort())),metric=field('metric','单一终点',unique(rows.map(r=>r.metric)).sort(),'PFS'),group=field('group','人群',all('全部人群',unique(rows.map(r=>r.pop)))),visit=field('visit','疗程',all('全部访视',unique(rows.map(r=>r.visit)))),est=field('est','Estimand',all('所有估计策略',unique(rows.map(r=>r.est)))),background=field('bg','背景治疗',all('全部背景',unique(rows.map(r=>r.bg)))),origin=field('origin','数字化估算',[['排除估算','exact'],['仅数字化','digitized']]);
 // Do not apply the NSCLC default to molecule-only links for other indications.
 const mm=['anitocabtagene-autoleucel','talquetamab'];
 const syncStudy=(initial=false)=>{
  if(mm.includes(m.value)&&(!initial||!q.has('i')))disease.value='multiple-myeloma';
  if(disease.value==='multiple-myeloma'){
   if(!initial||!q.has('setting'))setting.value='';
   if(!initial||!q.has('mode'))mode.value='matrix';
   if(!initial||!q.has('metric'))metric.value=m.value==='talquetamab'?'pfs_hr':'ORR';
   return;
  }
  if(m.value==='cadonilimab'){
   const gastric=trial.value==='NCT05008783'||(!trial.value&&disease.value==='gastric-gej');
   if(!initial||!q.has('i'))disease.value=gastric?'gastric-gej':'cervical-cancer';
   if(!initial||!q.has('metric'))metric.value=disease.value==='gastric-gej'?'OS':'PFS';
   if(!initial||!q.has('setting'))setting.value='';
  }else if(m.value==='diranersen'&&(!initial||!q.has('i'))){
   disease.value='alzheimer-disease';setting.value='';mode.value='matrix'
  }
 };
 syncStudy(true);
 m.addEventListener('input',()=>{if(['cadonilimab','diranersen',...mm].includes(m.value)){trial.value='';syncStudy()}});
 disease.addEventListener('input',()=>{
  if(disease.value==='multiple-myeloma'){
   if(!mm.includes(m.value))m.value='';
   trial.value='';syncStudy();return;
  }
  if(m.value==='cadonilimab'){
   trial.value='';setting.value='';
   if(disease.value==='gastric-gej')metric.value='OS'
  }
 });
 trial.addEventListener('input',()=>{if(m.value==='cadonilimab'&&trial.value)syncStudy()});
 if(!q.has('setting')&&!q.has('trial')&&disease.value==='nsclc'&&mode.value==='forest')setting.value='positive';
 const actions=box(),choices=box(go('TRIUMPH-5 · 80 周','clinical',{i:'obesity',mode:'matrix',trial:'NCT06662383'}),go('NSCLC · PFS','clinical',{setting:'positive'}),go('GLP-1 · 68 周','clinical',{i:'obesity',mode:'scatter',group:'obesity-no-t2d',metric:'weight',visit:'68 周',est:'treatment policy'}),go('特应性皮炎','clinical',{i:'atopic-dermatitis',mode:'scatter',metric:'easi75',visit:'16 周'}),go('AD · 认知与安全性','clinical',{i:'alzheimer-disease',mode:'matrix',metric:'cdr-sb'}));
 const slot=el('div');F.before(choices,slot);
 const index=await reviewed().catch(()=>null);
 const byTrial=Object.values(index||{});
 if(!index)slot.textContent='复核版本暂不可用';
 const storage='clinical65';
 actions.append(btn('保存视图',()=>{try{localStorage.setItem(storage,location.search);msg('已保存在此浏览器')}catch{msg('存储不可用')}}),btn('恢复视图',()=>{const x=localStorage.getItem(storage);if(x?.startsWith('?'))location.search=x;else msg('尚无已保存视图')}),btn('复制公开链接',async()=>{try{await navigator.clipboard.writeText(location.href);msg('已复制')}catch{msg('请复制地址栏链接')}}));
 F.after(actions);
 let seq=0;
 bind(async()=>{
  const token=++seq,id=A.indications.find(x=>x.disease_id===disease.value)?.id,v=mode.value,mat=v==='matrix',km=v==='km',forest=['forest','subgroup','km'].includes(v);
  const pick=(f,val)=>!f.value||f.value===val;
  if(index){
   const list=byTrial.filter(r=>pick(trial,r.nct)&&pick(m,r.m)&&(!target.value||A.drugs[r.m].targets.includes(target.value))&&r.ind===id);
   slot.replaceChildren(...(list.length?[panel(list)]:[]));
   if(!trial.value&&!m.value&&!target.value){
    const more=byTrial.filter(r=>!r.ind);
    if(more.length){const x=panel(more);x.firstChild.textContent='其他适应症 · 仅核对来源，未纳入当前疾病';slot.append(x)}
   }
  }
  metric.disabled=mat;origin.disabled=km;
  const data=rows.filter(r=>r.ind.includes(id)&&pick(trial,r.t.id)&&pick(setting,r.s?.id)&&(!m.value||r.drugs.includes(m.value))&&(!target.value||r.target.includes(target.value))&&pick(group,r.pop)&&pick(visit,r.visit)&&pick(est,r.est)&&pick(background,r.bg)&&(mat||r.metric===metric.value)&&(!forest||r.hr)&&(v==='subgroup'?r.x.subgroup_id:!forest||!r.x.subgroup_id)&&(km||(r.x.origin==='digitized')===(origin.value==='digitized')));
  D.replaceChildren(el('p','跨试验仅描述，未经调整不能证明优效。各臂与 HR、差值、不同人群和访视分列。停药或缺失值处理未披露时保持未知。','warn'));
  if(data.some(r=>r.t.id==='NCT05396885'))D.append(note('iMMagine-1 为开放单臂试验。登记 136 人。单采 129 人中 12 人未接受治疗，另 4 人桥接后无可测病灶。推荐剂量疗效集 113 人，缓解者 107 人。安全集 124 人按实际输注定义，不能与单采集直接相减。不可与随机试验直接比较。'));
  if(data.some(r=>r.t.id==='NCT06662383'))D.append(note('TRIUMPH-5 · 863 人，随机双盲活性药头对头。80 周体重结果为各组较基线变化，按最大耐受剂量比较。总体安全性不分摊至 T2D 亚组。'));
  if(data.some(r=>r.x.external))D.append(note('Clarity AD 五年随访采用开放标签延长期及外部自然史资料，不与安慰剂随机期合并。'));
  const celia=data.find(r=>r.t.id==='NCT05399888')?.ad;
  if(celia)D.append(note('CELIA · 76 周剂量反应主要检验未达标（P='+celia.observations.find(x=>x.key===celia.primary).p+'）。'+celia.interpretation));
  const foot=km?'KM 为原图数字化估算或已披露坐标，误差与校准见原始字段。':'效应按原文口径，跨试验仅供描述。';
  const label=r=>(r.t.oncology_name||r.t.short_name||r.t.id)+' · '+r.label;
  msg(data.length+' 条结果 · '+unique(data.map(r=>r.t.id)).length+' 项试验 · '+(mat?'矩阵展示当前人群全部终点':metric.value));
  D.append(details('终点解释与改善方向',endpoints(lib,id,metric.value)));
  if(!data.length){D.append(note('此组合暂无可用结果，请核对场景、终点和人群。可使用上方示例重置筛选。'));return}
  let traces=[],extra=[],layout=theme('',metric.value+' · '+title[v]);
  const graph=el('div','','graph65'),warn=t=>D.append(note(t));
  const mixed=unique(data.map(r=>[r.unit,r.effect,r.pop,r.visit,r.est,r.s?.id,r.bg].join('|'))).length>1;
  const pack=data.map(record);
  if(new Set(data.map(r=>r.t.id)).size>1)warn('不同试验的比较仅属描述。请分别核对随机分配、对照、估计策略和中断处理，不做合并估计。');
  if(forest){
   if(unique(data.map(r=>r.s?.id)).length>1)warn('请先选定同一治疗场景。');
   else if(km){
    const curves=(await records('survival_curves')).filter(x=>data.some(r=>r.id===x.analysis_id));
    if(token!==seq)return;
    if(!trial.value||unique(curves.map(x=>x.analysis_id)).length!==1)warn('需选择单一试验、终点与结果版本，且原文已有曲线坐标。');
    else{
     const src=lookup(await records('sources',curves.map(x=>x.source_id)));
     for(const c of curves){
      traces.push({name:c.arm_id+' · '+c.origin,x:c.points.map(p=>p[0]),y:c.points.map(p=>p[1]),mode:c.origin==='reported_landmark'?'markers':'lines',line:{shape:'hv'}});
      for(const [month,rate]of c.points)extra.push({组:c.arm_id,月:month,百分比:rate,来源类型:c.origin,来源:src[c.source_id]?.url,定位:c.locator,方法:c.method,误差pp:c.error_pp,质量:JSON.stringify(c.validation)})
      D.append(details(c.arm_id+' · '+c.origin+' · 质量与定位',link('原图来源',src[c.source_id].url),raw({...c,points:undefined})))
     }
     layout.xaxis={title:'月'};layout.yaxis={title:'生存概率 %',range:[0,101]};layout.title.text+=' · 数字化 / 披露值'
    }
   }else{
    const points=data.filter(r=>r.value>0&&r.x.ci_low>0&&r.x.ci_high>=r.value&&r.value>=r.x.ci_low);
    if(points.length!==data.length)warn('缺少完整区间的结果仅列于底表。');
    if(points.length){
     traces=[{type:'scatter',mode:'markers',x:points.map(r=>r.value),y:points.map((r,j)=>[j+1,r.t.oncology_name||r.t.id,r.pop,r.x.analysis_stage].join(' · ')),error_x:{type:'data',symmetric:false,array:points.map(r=>r.x.ci_high-r.value),arrayminus:points.map(r=>r.value-r.x.ci_low)},text:points.map(r=>r.id)}];
     traces[0].mode='markers+text';traces[0].text=points.map(r=>r.value+' ['+r.x.ci_low+', '+r.x.ci_high+']');traces[0].textposition='top center';traces[0].customdata=points.map(r=>r.label+' vs '+r.control);traces[0].hovertemplate='%{customdata}<br>%{text}<extra></extra>';
     layout.yaxis={};layout.xaxis={title:'HR · 原报告区间',type:'log',automargin:true};layout.yaxis={automargin:true,type:'category',range:[-.6,points.length-.35]};layout.shapes=[{type:'line',xref:'x',x0:1,x1:1,yref:'paper',y0:0,y1:1,line:{dash:'dot',color:'#72818c'}}]
    }
   }
  }else if(!mat&&v!=='table'){
   if(mixed&&v!=='time')warn('检测到人群、单位、疗程、背景、场景或估计策略存在差异。请收窄筛选后绘图。');
   else if(v==='time'||v==='dose'){
    const time=v==='time';
    if(unique(data.map(r=>r.t.id)).length!==1||unique(data.map(r=>[r.unit,r.pop,r.est,r.bg].join('|'))).length!==1)warn('请选择一个试验和同一分析口径。');
    else for(const arm of time?unique(data.map(r=>r.a.id)):['dose']){
     const subset=data.filter(r=>(!time||r.a.id===arm&&Number.isFinite(r.x.week))&&Number.isFinite(r.value)).sort((a,b)=>a.x.week-b.x.week);
     if(subset.length<2)continue;
     traces.push({name:time?subset[0].label:'按披露剂量分列',x:subset.map(r=>time?r.x.week:r.label+' · '+r.a.dose),y:subset.map(r=>r.value),mode:time?'lines+markers':'markers'})
    }
    if(time)layout.xaxis={title:'周',type:'linear'}
   }else traces=[{mode:'markers',x:data.map((r,j)=>j+1+' · '+label(r)),y:data.map(r=>r.value),marker:{size:10,color:data.map(r=>r.a.role==='active'?colors[0]:colors[1])}}];
   layout.yaxis.title.text=data[0].unit;
   if(origin.value==='digitized')layout.title.text+=' · 数字化估算'
  }
  if(seq!==token)return;
  const tools=box(btn('CSV',()=>exportCsv('clinical.csv',extra.length?extra:pack)),btn('Excel',()=>download('clinical.xlsx',sheets([{name:'结果与来源',rows:pack},...(extra.length?[{name:'KM坐标',rows:extra}]:[])]),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')));
  D.append(tools);
  if(traces.length){
   D.append(graph);layout.height=Math.max(430,Math.min(1400,45*data.length));layout.hovermode='closest';
   layout.margin.b=120;
   layout.annotations=[{xref:'paper',yref:'paper',x:0,y:1.04,showarrow:false,xanchor:'left',font:{size:10,color:'#415968'},text:'跨试验仅描述 · 逐项来源与分析口径见底表'}];
   await plot(graph,traces,layout);
   for(const format of ['png','svg'])tools.append(btn(format.toUpperCase(),()=>Plotly.downloadImage(graph,{format,filename:'clinical-'+metric.value,width:1420,height:Math.max(780,layout.height),scale:format==='png'?2:1})))
  }else if(!mat&&v!=='table')warn('当前无满足绘图要求的坐标，保留原始数据。');
  if(seq!==token)return;
  D.append(el('p',foot),table(['试验 / 组','终点','结果 / 单位','人群 · 访视','设计 / 配对组','分析策略','来源及版本'],data.map(r=>[box(el('b',label(r)),...r.drugs.map(A.drug)),r.metric,[r.value??r.x.value_status,r.value==null?'':r.unit,r.x.ci_low!=null?'['+r.x.ci_low+', '+(r.x.ci_high??r.x.ci_high_status??'未列')+']':''].join(' '),[r.pop,r.x.analysis,r.x.analysis_n?'n='+r.x.analysis_n:null,r.visit,r.bg,r.x.followup_months?'随访 '+r.x.followup_months+' 月':null].filter(Boolean).join(' · '),[r.design,r.control].join(' / '),[r.est,r.x.analysis_stage==='interim'?'期中分析':r.x.analysis_stage,r.x.result_status,r.x.origin,r.x.cutoff,r.x.p_value!=null?'P '+r.x.p_value:''].filter(Boolean).join(' · '),box(link('原文',r.source.url),raw({结果:r.x,组:r.a,设计:r.c,分析:r.ad,人群:r.im,检验:r.h2h,来源:r.source}))])))
 })()
}

export function groupLinks(rows,keys){
 const groups=new Map();
 for(const row of rows)for(const id of new Set(keys.map(k=>row[k]).filter(Boolean))){
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(row)
 }
 return groups
}
