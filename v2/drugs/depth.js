import {el,link,btn,go,q,D,F,msg,json,section,details,note,field,box,raw,h,exportCsv,bind} from './core.js';
const keys='registeredBefore registered posted resultBefore result structured gap terminated regulatory_events product_sales commercial_rights licensing_deals patent_exclusivity utilization_pricing catalysts'.split(' ');
const titles='原登记 登记 平台发布 原结构化 有结果 结构化 待提取 中止等 审批 销售 权益 BD 专利 支付 催化剂';
export default async function(A){
 const data=await json('depth.json'),m=q.get('m');
 const rows=data.rows.sort((a,b)=>b.cards.length-a.cards.length||b.core-a.core);
 msg(data.checked+' 核对 · '+rows.length+' 项资产 · '+data.posted+' / '+data.lookups+' 个 NCT 已发布结果 · 全库结构化试验 '+data.old+' → '+data.after);
 const search=field('q','分子或代号',null),scope=field('scope','范围',[['核心 40','core'],['全部资产','all'],['本次版本核对','cards'],['有结果待提取','gap']]);
 F.append(btn('导出覆盖矩阵',()=>exportCsv('coverage.csv',rows.map(r=>({分子:r.id,核心:r.core,...Object.fromEntries(keys.map((k,i)=>[titles.split(' ')[i],r[k]])),原表字段覆盖:JSON.stringify(r.fields)})))),link('疾病与终点映射','crosswalk.json'),link('登记结果索引','nct-posted.json'));
 function render(){
 const list=rows.filter(r=>A.matches(r.id,search.value)&&(scope.value==='all'||(scope.value==='cards'?r.cards.length:r[scope.value])));
 D.replaceChildren();
 if(m&&A.drugs[m])D.append(box(A.drug(m),go('返回全部','depth',{scope:'all'})));
 const chosen=m?rows.filter(r=>r.id===m):list;
 D.append(note('按关联试验去重。平台发布按 NCT 结果标记统计。有结果包含原表数值、平台发布或本期文献。结构化指至少一个直接数值终点，排除数字化 KM。各分子可能共用试验，不能加总。零代表未关联。'));
 section('证据覆盖','分子 核对 '+titles,chosen.map(r=>[A.drug(r.id),go('明细 '+r.cards.length,'depth',{m:r.id}),...keys.map(k=>r[k])]));
 if(!m)return;
 const row=chosen[0];if(!row)return;
 D.append(details('原表各字段有值的试验数',raw(row.fields)),note('登记结果按原表保留分组顺序及分析集。不同估计策略、观察窗和论文版本请分开阅读。缺项回查原文。'));
 if(row.pending.length)D.append(details('平台已发布但本站待提取 · '+row.pending.length,box(...row.pending.map(k=>link(k,'https://clinicaltrials.gov/study/'+k+'?tab=results')))));
 if(!row.cards.length)D.append(note('本次尚未逐字段复核。'));
 }
 if(!m){bind(render);render();return}
 search.parentElement.remove();scope.parentElement.remove();render();
 for(const c of rows.find(r=>r.id===m)?.cards||[]){
  const x=await json(c.id+'.json'),p=x.paper;
  D.append(h(c.id+' · '+x.protocol),el('p',x.study),box(link('登记原文',x.url),link('结构化记录',c.id+'.json'),el('span',[x.status,'登记 N '+x.N?.count,'首次结果 '+(x.first||'未列'),'登记版本 '+x.version].join(' · '))));
  if(x.methods)D.append(box(link('分析依据',x.methods.url),note(x.methods.note),raw(x.methods)));
  if(p){
   D.append(box(link(p.stage,p.url),el('span',p.scope+' · '+p.arms)),raw(p));
   if(p.effect)D.append(note(p.effect+' '+p.estimate+' · 95% CI '+p.ci95.join(' 至 ')+' · P '+p.P));
   if(p.results.length)section('论文读出','终点 中位月数（试验/对照） HR 95%CI P',p.results.map(r=>[r.endpoint,r.months.join(' / '),r.HR,r.CI95.join(' – '),r.P??'未列']));
  }
  if(x.measures.length)section('终点与分析','终点及时间窗 组别与结果 检验及方法',x.measures.map(r=>{
   const group=id=>r.groups.find(g=>g.id===id)?.title;
   return [[r.type,r.title,r.timeFrame,r.paramType,r.unitOfMeasure].join(' · '),r.classes.flatMap(b=>b.categories.flatMap(z=>z.measurements.map(v=>[b.title,z.title,group(v.groupId),v.value].filter(Boolean).join(' ')))).join(' / '),details('比较 '+(r.analyses?.length||0),...(r.analyses||[]).map(a=>el('p',[a.groupIds.map(group).join(' × '),a.paramType,a.paramValue,a.pValue&&'P '+a.pValue].filter(Boolean).join(' · '))),raw(r))]
  }));
  if(x.safety)section('安全性','试验组 严重不良事件人数/分母 死亡人数/分母 观察窗',x.safety.groups.map(g=>[g.title,(g.seriousNumAffected??'—')+' / '+(g.seriousNumAtRisk??'—'),(g.deathsNumAffected??'—')+' / '+(g.deathsNumAtRisk??'—'),x.safety.time]));
 }
}
