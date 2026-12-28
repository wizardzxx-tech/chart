import {reviewed,panel} from './review.js';
import {$,el,link,go,q,F,D,field,bind,box,details,raw,note,h,msg,table,tables,json,lookup,all,section,sources,unique,norm,btn,exportCsv} from './core.js';
export function endpoints(lib,id,metric){
 const profile=lib.disease_endpoint_profiles[({'cervical-cancer':'oncology','gastric-gej':'oncology',nsclc:'oncology',obesity:'glp1',t2d:'glp1'})[id]||id],div=el('div');
 const names=unique([metric?.toLowerCase(),...(profile?.core||[])]);
 if(profile)div.append(note([profile.goal,profile.pitfall,profile.safety].filter(Boolean).join(' ')));
 for(const key of names){
  const d=lib.endpoint_definitions[key];if(!d)continue;
  const src=lib.sources[d.source];div.append(details(d.abbreviation+' · '+d.direction,el('p',[d.definition,d.visit].filter(Boolean).join('　')),src?link(src.title,src.url):link('知识库','../innovative-drugs/endpoints/')))
 }
 div.append(box(link('终点知识库 ↗','../innovative-drugs/endpoints/'),link('免疫机制图谱 ↗','../innovative-drugs/immunology/?disease='+encodeURIComponent(id)+'#signaling')));
 return div
}
export default async function(A){
 const i=field('i','疾病',all('所有适应症',A.indications.map(x=>[x.name,x.disease_id])),q.has('target')?'':'nsclc'),target=field('target','靶点',all('全部机制',A.targets.map(x=>[x.name,x.id])));
 const [K,lib]=await Promise.all([tables('trials trial_arms trial_comparisons treatment_settings regimens regimen_components standard_of_care immunology_comparisons trial_results alzheimer_comparisons regulatory_events target_disease_evidence'),json('../innovative-drugs/endpoints/library.json')]);
 const arms=lookup(K.trial_arms),reg=lookup(K.regimens),settings=lookup(K.treatment_settings),results=lookup(K.trial_results);
 const scene=field('setting','治疗场景',all('全部场景',K.treatment_settings.map(x=>[x.name,x.id]))),line=field('line','线数',all('所有线数',unique(K.treatment_settings.map(x=>x.line)))),hist=field('hist','组织学'),marker=field('marker','标志物'),pop=field('pop','严重度 / 人群'),prior=field('prior','既往 / 背景治疗'),state=field('state','项目标记',all('全部状态',['批准动作','临床开发','已终止','失败','状态未核实','登记完成']));
 const rows=[],comps=new Map();
 function add(t,c){if(!comps.has(t))comps.set(t,[]);comps.get(t).push(c)}
 for(const c of K.trial_comparisons){
  const a=arms[c.experimental_arm_id],b=arms[c.control_arm_id],s=settings[c.setting_id];
  add(c.trial_id,{setting:s,ids:K.regimen_components.filter(x=>x.regimen_id===a.regimen_id).map(x=>x.molecule_id),role:reg[a.regimen_id]?.name+' vs '+(b?reg[b.regimen_id]?.name:'单臂'),pop:c.eligibility||s.stage,prior:s.prior_therapy,ind:s.indication_id})
 }
 const seen=new Set();
 for(const c of K.immunology_comparisons){
  const r=results[c.active_result_id],a=arms[r.arm_id],key=[a.id,r.group,c.background,c.indication_id].join('|');
  if(seen.has(key))continue;seen.add(key);
  add(c.trial_id,{ind:c.indication_id,ids:[a.molecule_id],pop:r.group,prior:c.background,role:a.label||a.dose})
 }
 for(const x of K.alzheimer_comparisons)add(x.trial_id,{ind:'alzheimers',ids:x.arm_ids.map(k=>arms[k]?.molecule_id),pop:[x.stage,x.population,x.eligibility].join(' '),role:x.dose,failed:x.status==='failed'});
 for(const a of K.trial_arms.filter(x=>x.topic==='hematology'&&x.role==='experimental')){
  const evidence=K.trial_results.filter(r=>r.arm_id===a.id);
  if(evidence.length)add(a.trial_id,{ind:'multiple-myeloma',ids:[a.molecule_id],role:a.label+' · '+evidence[0].design,pop:evidence[0].group});
 }
 for(const t of K.trials){
  for(const c of comps.get(t.id)||t.indication_ids.map(ind=>({ind,ids:t.molecule_ids,role:'登记关联 · 可能为对照',pop:t.conditions?.join(' ')}))){
   const status=c.failed||t.result_status==='failed'?'失败':['TERMINATED','WITHDRAWN'].includes(t.status)?'已终止':t.status==='COMPLETED'?'登记完成':['RECRUITING','NOT_YET_RECRUITING','ACTIVE_NOT_RECRUITING','ENROLLING_BY_INVITATION'].includes(t.status)?'临床开发':'状态未核实';
   for(const m of unique(c.ids))if(A.drugs[m])rows.push({...c,m,t,status,phase:t.phases.join(' ')})
  }
 }
 for(const r of K.regulatory_events.filter(x=>x.indication_id&&(['approval','indication_expansion','initial'].includes(x.action_kind)||x.topic==='hematology'&&['conversion','supplement'].includes(x.action_kind)))){
  for(const m of unique([...(r.molecule_ids||[]),r.molecule_id,A.productsBy[r.product_id]?.molecule_id]))if(A.drugs[m])rows.push({ind:r.indication_id,m,role:r.scope,phase:r.region+' · '+r.period,status:'批准动作',setting:settings[r.setting_id],t:r})
 }
 const ref=await sources([...K.standard_of_care,...K.target_disease_evidence,...rows.map(x=>x.t)],A.L);
 let output=[];
 F.append(btn('矩阵 CSV',()=>exportCsv('landscape.csv',output)));
 const refs=Object.values(await reviewed().catch(()=>({})));
 bind(()=>{
  const id=A.indications.find(x=>x.disease_id===i.value)?.id;
  const pass=(x,f)=>!f.value||norm(x).includes(norm(f.value));
  const filtered=rows.filter(x=>(!id||x.ind===id)&&(!target.value||A.drugs[x.m].targets.includes(target.value))&&(!scene.value||x.setting?.id===scene.value)&&(!line.value||x.setting?.line===line.value)&&pass(x.setting?.histology,hist)&&pass(JSON.stringify(x.setting?.biomarker||''),marker)&&pass(x.pop,pop)&&pass(x.prior,prior)&&(!state.value||state.value===x.status));
  output=filtered.map(x=>({疾病:A.indicationsBy[x.ind]?.name,分子:x.m,靶点:A.drugs[x.m].targets.join('|'),状态:x.status,方案:x.role,场景:x.setting?.name,试验或动作:x.t.id,阶段:x.phase,人群:x.pop,背景:x.prior,来源ID:x.t.source_id}));
  D.replaceChildren();msg(filtered.length+' 条分子与场景关联 · '+unique(filtered.map(x=>x.m)).length+' 个分子 · '+unique(filtered.filter(x=>x.status!=='批准动作').map(x=>x.t.id)).length+' 项试验');
  D.append(note('同靶点不等于同适应症。选定具体场景后仅保留场景有依据的记录。登记完成不代表成功，批准动作仅代表当次披露。组合内的药物可能为备选组分。'));
  const soc=K.standard_of_care.filter(x=>(!id||settings[x.setting_id]?.indication_id===id)&&(!scene.value||x.setting_id===scene.value)&&(!line.value||settings[x.setting_id]?.line===line.value));
  const matched=refs.filter(x=>x.ind===id&&filtered.some(a=>a.t?.id===x.nct&&a.m===x.m));
  if(matched.length)D.append(panel(matched));
  if(id)D.append(details('临床目标、终点方向与解读',endpoints(lib,id)));
  else if(target.value)D.append(go('查看本靶点临床记录 →','clinical',{target:target.value,i:A.indicationsBy[filtered[0]?.ind]?.disease_id||'nsclc',mode:'matrix'}));
  if(id)D.append(box(go('比较本场景证据 →','clinical',{i:i.value,setting:scene.value,target:target.value,mode:id==='nsclc'?'forest':'matrix'})));
  const matrix=el('div');D.append(matrix);
  const show=()=>{
   const chunk=filtered.slice(0,limit);matrix.replaceChildren();
   matrix.append(table(['疾病 / 场景','分子 / 靶点','试验方案或关联','阶段 / 状态','人群 / 背景','证据'],chunk.map(x=>[box(A.disease(x.ind),el('small',x.setting?.name||'未分层')),box(A.drug(x.m),...A.drugs[x.m].targets.map(A.target)),box(el('b',x.t.oncology_name||x.t.short_name||x.t.id),el('small',x.role||'')),[x.status,x.phase].join(' · '),[x.pop,x.prior].filter(Boolean).join(' / '),box(ref(x.t),raw(x.setting||x.t))])));
   if(filtered.length>limit)matrix.append(btn('继续显示',()=>{limit+=80;show()}))
  };
  let limit=80;if(filtered.length)show();else matrix.append(el('p','暂无匹配，缺字段的记录不参加该项筛选。'));
  section('疾病路径与地区治疗选项','场景 地区 有效期 方案 依据 证据',soc.map(x=>[settings[x.setting_id]?.name,x.region,x.effective,reg[x.regimen_id]?.name,x.qualification||x.basis,ref(x)]),'现有路径未覆盖此场景。');
  const evidence=K.target_disease_evidence.filter(x=>(!id||x.indication_id===id)&&(!target.value||x.target_id===target.value));
  if(evidence.length)section('靶点与疾病的独立证据','靶点 疾病 分子 状态 范围 证据',evidence.map(x=>[A.target(x.target_id),A.disease(x.indication_id),x.molecule_id?A.drug(x.molecule_id):'—',x.status,x.note,ref(x)]));
  if(id)D.append(link('查看原专题深度研究','../innovative-drugs/'+({oncology:'beyond-pd1',glp1:'glp1',immunology:'immunology',alzheimers:'alzheimers'}[A.indicationsBy[id].topic]||(['tnbc','urothelial'].includes(id)?'beyond-pd1':id==='other'?'':'glp1'))+'/'))
 })()
}
