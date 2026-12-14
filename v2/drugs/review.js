// Projection of reviewed snapshots. This table is never an input to pooling or plotting.
import {json,el,link,table,btn} from '../assets/workspace.js';
import {exportCsv} from '../assets/research-export.js';
const root=new URL('./',import.meta.url);
const path=k=>new URL(k,root).href;
export const reviewed=()=>json(path('review-index.json'));
const text=(...v)=>v.filter(x=>x!=null&&x!=='').join(' · ');
const count=(d,id)=>(d||[]).flatMap(x=>x.counts.filter(y=>y.groupId===id).map(y=>y.value+' '+x.units)).join(' / ');
export async function project(ref){
 const t=ref.nct,c=await json(path(t+'.json')),p=c.paper,rows=[],used=new Set();
 if(t!==c.nct||c.sha256!==ref.sha256||ref.version!==c.version||ref.m!==c.m)throw Error('快照与版本索引不符 '+t);
 const source=p?.url||c.url,version=p?'PMID-'+p.url.split('/').filter(Boolean).at(-1):'CTgov-'+c.version;
 const add=(key,fields,edition=version)=>{
  const ids=ref.links[key]||[];
  if(used.has(key))throw Error('重复版本键');
  used.add(key);
  rows.push({版本键:[t,edition,key].join('/'),试验:t,分子:c.m,疾病:ref.ind||c.study,方案编号:c.protocol,版本:edition,
   阶段:p?.stage||'登记结果快照',类型:'',终点:'',组号:'',治疗组:'',剂量与方案:'',人群:'',分层:'',观察窗:'',估计策略:'',统计量:'',值:'',单位:'',区间类型:'',下限:'',上限:'',P:'',截止:p?.cutoff||'',
   原始来源:source,登记研究:c.study,定位:p?.locator||'',登记版本:c.version,登记链接:c.url,登记SHA256:c.sha256,原表关联:ids.join('|'),核对说明:ref.note,用途:'版本核查，不并入图表或合计',...fields})
 };
 for(const m of c.measures){
  const k='m'+m.position,loc='resultsSection.outcomeMeasuresModule.outcomeMeasures['+m.position+']';
  const arm=id=>m.groups.find(g=>g.id===id).title;
  const base={终点:m.title,终点层级:m.type,观察窗:m.timeFrame,人群:m.populationDescription,定义:m.description,终点单位:m.unitOfMeasure,方案注记:ref.regimen};
  m.classes.forEach((b,i)=>b.categories.forEach((z,j)=>z.measurements.forEach((v,l)=>{
   const id=v.groupId,ci=/confidence interval/i.test(m.dispersionType);
   add([k,i,j,id].join('/'),{...base,类型:'登记组值',组号:id,治疗组:arm(id),剂量与方案:text(arm(id),ref.regimen),
    分层:text(b.title,z.title),统计量:m.paramType,值:v.value,单位:m.unitOfMeasure,
    总分母:count(m.denoms,id),层分母:count(b.denoms,id),离散类型:m.dispersionType,离散值:v.spread,
    区间类型:ci?m.dispersionType:'',下限:ci?v.lowerLimit:'',上限:ci?v.upperLimit:'',
    定位:loc+'.classes['+i+'].categories['+j+'].measurements['+l+']',原始结果:JSON.stringify(v)})
  })));
  (m.analyses||[]).forEach((a,i)=>{
   const groups=a.groupIds.map(arm).join(' / '),est=/estimand/i.test(a.groupDescription||'')?a.groupDescription:'';
   add(k+'/a'+i,{...base,类型:'登记比较',组号:a.groupIds.join('|'),治疗组:groups,剂量与方案:text(groups,ref.regimen),
    估计策略:est,分析说明:a.groupDescription,检验:a.statisticalMethod,统计量:a.paramType,值:a.paramValue,
    单位:/ratio|odds|cox proportional hazard/i.test(a.paramType)?'比值':/percent/i.test(m.unitOfMeasure)?'百分点':m.unitOfMeasure,
    区间类型:text(a.ciPctValue&&a.ciPctValue+'% CI',a.ciNumSides),下限:a.ciLowerLimit,上限:a.ciUpperLimit,P:a.pValue,
    定位:loc+'.analyses['+i+']',原始结果:JSON.stringify(a),方法依据:c.methods?.url,方法说明:c.methods?.note})
  })
 }
 c.safety?.groups.forEach((g,j)=>{
  for(const [f,e] of [['serious','严重不良事件'],['deaths','死亡']]){
   if(g[f+'NumAffected']==null&&g[f+'NumAtRisk']==null)continue;
   add('ae/'+g.id+'/'+f,{类型:'登记安全性',组号:g.id,治疗组:g.title,剂量与方案:g.title,终点:e,观察窗:c.safety.time,
    人群:'按登记安全性事件组及各项风险分母',统计量:'受影响人数',值:g[f+'NumAffected'],单位:'人',风险分母:g[f+'NumAtRisk'],定位:'resultsSection.adverseEventsModule.eventGroups['+j+'].'+f+'NumAffected'})
  }
 });
 if(p){
  const base={类型:'论文比较',治疗组:p.arms,剂量与方案:p.arms,人群:p.scope,论文总样本:[p.n].flat().join(' / '),随访月:p.followupMonths,检验说明:p.test,区间类型:'95% CI'};
  p.results.forEach((v,j)=>add('hr'+j,{...base,终点:v.endpoint,统计量:'HR',值:v.HR,单位:'比值',下限:v.CI95[0],上限:v.CI95[1],P:v.P,中位月:v.months.join(' / '),原始结果:JSON.stringify(v)}));
  if(p.effect)add('effect',{...base,终点:p.effect,观察窗:p.stage,统计量:'组差',值:p.estimate,单位:'分',下限:p.ci95[0],上限:p.ci95[1],P:p.P});
  if(ref.links.os){
   const folder='../innovative-drugs/data/',db=await json(path(folder+'survival_analyses.json'));
   const list=db.records||(await Promise.all(db.parts.map(part=>json(path(folder+part))))).flatMap(x=>x.records);
   const v=list.find(x=>x.id===p.existing);
   if(!v||v.cutoff!==p.cutoff||v.id!==ref.links.os[0])throw Error('论文与原表版本不符');
   add('os',{...base,终点:v.endpoint,人群:text(p.scope,v.population),统计量:'HR',值:v.hr,单位:'比值',下限:v.ci_low,上限:v.ci_high,P:v.p_value,中位月:[v.median_exp,v.median_ctl].join(' / '),原始结果:JSON.stringify(v)});
   Object.entries(p.safety).forEach(([e,v],i)=>add('s'+i,{...base,类型:'论文安全性',人群:p.scope+' · 安全性分母见各组',终点:e,区间类型:'',统计量:'人数/分母',值:v.join(' vs '),检验说明:''}))
  }
 }
 if(ref.respiratory){
  // Separate label contrasts from the registry. No conversions, imputed cutoffs or pooled subgroups.
  const {id,source,hash}=ref.respiratory,folder='../innovative-drugs/data/';
  const [db,parts,lookup]=await Promise.all([json(path(folder+'respiratory_comparisons.json')),json(path(folder+'sources.json')),json(path('sources-lookup.json'))]);
  const data=parts.records?parts:await json(path(folder+parts.parts[lookup[source]]));
  const a=db.records.find(x=>x.id===id),src=data.records.find(x=>x.id===source);
  if(!a||a.trial_id!==t||a.source_id!==source||a.molecule_id!==c.m||src?.sha256!==hash)throw Error('呼吸专题版本待核');
  const label='Label-'+source;
  const meta={类型:'说明书比较',阶段:'呼吸专题 · '+a.label,组号:a.active_arm_id+' / '+a.control_arm_id,治疗组:c.m+' / Placebo',剂量与方案:a.dose,
   人群:a.selection,背景:a.background,原始来源:src.url,来源哈希:hash,定位:a.source_locator,专题关联:id,核对说明:'说明书独立口径。率比和差值、支气管扩张前后肺功能不可互换。'};
  for(const v of a.exacerbations){
   if(v.source_id!==source)throw Error('来源变化');
   add(v.kind,{...meta,终点:v.definition,统计量:v.kind==='first_exac_hr'?'HR':'Rate Ratio',值:v.estimate,单位:'比值',区间类型:v.ci_level+'% CI',下限:v.ci[0],上限:v.ci[1],观察窗:v.weeks+' 周',分组年化率:v.arm_values?.join(' / '),原始结果:JSON.stringify(v)},label)
  }
  for(const v of a.fev1){
   if(v.source_id!==source)throw Error('来源变化');
   add(v.measure+'/'+v.week,{...meta,终点:'FEV1 · '+v.measure,统计量:'组差',值:v.delta_ml,单位:'mL',区间类型:'CI（水平见来源）',下限:v.ci_ml[0],上限:v.ci_ml[1],观察窗:v.week+' 周',分析集:v.analysis_population,分组人数:v.n.join(' / '),原始结果:JSON.stringify(v)},label)
  }
 }
 if(rows.some(x=>!x.类型||!x.治疗组||!x.终点||!x.原始来源||Object.keys(x).some(k=>/^\d+$/.test(k))))throw Error('版本必填字段缺失 '+t);
 if(!rows.length||Object.keys(ref.links).some(k=>!used.has(k)))throw Error('版本定位失败 '+t);
 return rows
}
export function panel(list){
 const wrap=el('details');wrap.className='review66';
 wrap.append(el('summary','核对原始结果版本 · '+list.length+' 项试验（独立于图表筛选）'));
 const intro=el('p','按来源分列，不参与作图或跨试验合并。组号仅在当前终点内有效，列示顺序不代表效应方向。空字段表示该版本未提取或不适用，登记更新日不作数据截止日。');
 wrap.append(intro);
 for(const ref of list){
  const item=el('details');item.dataset.review=ref.nct;
  item.append(el('summary',[ref.nct,ref.m,ref.protocol].join(' · ')));
  item.ontoggle=async()=>{
   if(!item.open||item.dataset.ready) return;
   item.dataset.ready='loading';
   const host=el('div','正在读取复核记录…');item.append(host);
   try{
    const rows=await project(ref),r=rows[0];
    const body=table(['类型 / 时间','终点 / 分层','组别','统计量与结果','区间 / P','字段与关联'],rows.map(a=>{
     const d=el('details');d.append(el('summary','明细'),link(a.版本+' ↗',a.原始来源),el('pre',JSON.stringify(a,null,2)));
     return [text(a.类型,a.观察窗),text(a.终点,a.分层),a.治疗组,text(a.统计量,a.值??'—',a.单位,a.风险分母!=null?'分母 '+a.风险分母:'',a.估计策略),text(a.区间类型,a.下限!==''&&a.下限!=null?[a.下限,a.上限??'—'].join(' 至 '):'',a.P!=null&&a.P!==''?'P '+a.P:''),d]
    }));
    body.querySelectorAll('tbody tr').forEach((tr,j)=>tr.dataset.key=rows[j].版本键);
    host.replaceChildren(el('p',text(r.版本,r.阶段,r.截止&&'截止 '+r.截止,ref.note,ref.respiratory?'下方附说明书版本，来源见逐行明细。':'')),link('原始来源 ↗',r.原始来源),'　',link('分子与版本',path('?view=depth&m='+ref.m)),'　',link('临床证据',path('?view=clinical&review='+ref.nct)),'　',btn('导出该版本 CSV',()=>exportCsv(ref.nct+'-'+r.版本+'.csv',rows)),body);
    item.dataset.ready='yes'
   }catch(e){host.replaceChildren(el('p','该版本无法核对，已暂停显示。'),btn('重试',()=>{host.remove();delete item.dataset.ready;item.open=false;item.open=true}))}
  };
  wrap.append(item)
 }
 return wrap
}
const anchor=document.querySelector('[data-review-topic]');
if(anchor)reviewed().then(index=>anchor.append(panel(Object.values(index).filter(x=>x.topic===anchor.dataset.reviewTopic)))).catch(()=>anchor.textContent='版本索引暂不可用');
