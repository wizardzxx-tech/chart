import {$,el,link,btn,F,D,field,bind,box,details,raw,note,h,msg,unique,lookup,table,records,tables,json,fmt,exportCsv,download,section,sources,q,all,go} from './core.js';
export function interval(p){
 if(/^\d{4}$/.test(p))return [p+'-01-01',p+'-12-31'];
 if(/^\d{4}-\d{2}$/.test(p))return [p+'-01',new Date(Date.UTC(+p.slice(0,4),+p.slice(5),0)).toISOString().slice(0,10)];
 return [p,p]
}
// One estimated completion per canonical study and date, even for multi-arm trials.
export function calendarRows(rows,trials,links,asof){
 const byStudy=new Map(),out=[],arms=new Map();
 for(const a of links){if(!arms.has(a.trial))arms.set(a.trial,[]);arms.get(a.trial).push(a.m)}
 for(const r of rows){
  if(!r.date_basis.startsWith('registry')){out.push({...r,members:[r.molecule_id]});continue}
  const key=r.trial_id+'/primary/'+r.period;
  if(!byStudy.has(key))byStudy.set(key,{...r,id:key,members:[],records:[]});
  const x=byStudy.get(key);x.members.push(r.molecule_id);x.records.push(r.id)
 }
 const end=new Date(asof+'T00:00:00Z');end.setUTCFullYear(end.getUTCFullYear()+2);
 const until=end.toISOString().slice(0,10);
 for(const t of trials){
  const p=t.primary_completion,ids=arms.get(t.id)||[];
  if(!ids.length||!p||t.completion_basis!=='ESTIMATED'||!t.phases.includes('PHASE3')||!['RECRUITING','ACTIVE_NOT_RECRUITING','NOT_YET_RECRUITING','ENROLLING_BY_INVITATION'].includes(t.status))continue;
  const k=t.id+'/primary/'+p;
  if(!byStudy.has(k)&&p>=asof&&p<=until&&!t.molecule_ids.length)byStudy.set(k,{id:k,trial_id:t.id,period:p,date_basis:'registry estimated primary completion · regimen link',records:[],members:[],source_id:t.source_id});
  if(byStudy.has(k))byStudy.get(k).members.push(...ids)
 }
 for(const r of byStudy.values()){r.members=unique(r.members);out.push(r)}
 return out
}
export async function events(A){
 const [K,feed,registry]=await Promise.all([tables('catalysts trials patent_exclusivity regulatory_events licensing_deals sources trial_results trial_arms survival_analyses trial_comparisons'),json('../whats-new/feed.json'),json('../drugs/registry.json')]);
 const armLinks=await json('../drugs/arm-links.json');
 const src={...lookup(K.sources),...A.L.evidence},tr=lookup(K.trials),arms=lookup(K.trial_arms),cs=lookup(K.trial_comparisons),map=new Map();
 function add(r,type,status,label,mols,period=r.period,ids=r.trial_ids||[r.trial_id],key=r.id){
  const source=src[r.source_id];if(!source||!period)return;
  let [start,end]=interval(String(period));
  if(r.date_basis?.includes('1H27'))start='2027-01-01';
  if(r.date_relation==='no_later_than')start=r.published||start;
  const drugs=unique(mols).filter(x=>A.drugs[x]),ts=unique(ids).map(x=>tr[x]).filter(Boolean);
  const old=map.get(key);if(old){old.drugs=unique([...old.drugs,...drugs]);return}
  map.set(key,{key,r,type,status,label,drugs,start,end,source,ts,ind:unique([r.indication_id,...ts.flatMap(t=>t.indication_ids)]),pub:feed.find(x=>x.topic==='innovative-drugs'&&x.id.endsWith('/'+key))})
 }
 for(const s of K.sources.filter(x=>x.kind==='official_coverage'&&x.id==='bcb56685b9ee3f76c0a3'))add({id:'cms/ncd2003',source_id:s.id,indication_id:'alzheimers'},'支付','Completed','CMS NCD 200.3 · 抗淀粉样蛋白单抗有条件覆盖，非单品准入',[],s.published);
 for(const r of calendarRows(K.catalysts,K.trials,armLinks,registry.asof)){
  const registry=r.date_basis.startsWith('registry'),action=r.event_type==='fda_target_action';
  add(r,registry?'登记主要完成':action?'监管':'临床读出',registry?'Estimated':r.prior_target_date?'Delayed':action?'Confirmed':'Company-guided',r.label||'预计主要完成 · 非读出',r.members)
 }
 for(const r of K.regulatory_events)if(r.period<=registry.asof)add(r,'监管','Completed',[r.region,r.brand||r.product_id,r.action_kind,r.scope].filter(Boolean).join(' · '),[...(r.molecule_ids||[]),r.molecule_id,A.productsBy[r.product_id]?.molecule_id]);
 for(const r of [...K.licensing_deals,...A.L.deals])if(r.period<=registry.asof)add(r,'商业化','Completed',r.program_label||r.title||r.id,r.asset_ids||[r.molecule_id]);
 for(const r of K.patent_exclusivity)add(r,'专利','Estimated',r.type+' · '+r.region,[A.productsBy[r.product_id]?.molecule_id],r.expiry_year);
 for(const x of [...K.trial_results,...K.survival_analyses]){
  const s=src[x.source_id],t=tr[arms[x.arm_id||cs[x.comparison_id]?.experimental_arm_id]?.trial_id];
  if(!s?.published||!t||!['conference','journal','publication','primary_journal','peer_reviewed'].includes(s.kind)||!/^\d{4}-\d\d-\d\d$/.test(s.published)||s.published>registry.asof)continue;
  add(x,s.kind==='conference'?'医学会议':'临床读出','Completed',s.title,[...t.molecule_ids,...armLinks.filter(a=>a.trial===t.id).map(a=>a.m)],s.published,[t.id],'publication/'+t.id+'/'+s.id)
 }
 return [...map.values()]
}
function stored(){try{return JSON.parse(localStorage.getItem('follow65')||'[]')}catch{return []}}
export function star(m){
 const b=btn('',()=>{const ids=stored();try{localStorage.setItem('follow65',JSON.stringify(ids.includes(m)?ids.filter(x=>x!==m):[...ids,m]));update();window.dispatchEvent(new Event('follow65'))}catch{msg('本地存储不可用')}});function update(){b.textContent=stored().includes(m)?'★ 已关注':'☆ 关注分子'}update();return b
}
export default async function(A){
 const list=await events(A),selector=(id,name,k)=>field(id,name,all('全部',A[k].filter(x=>k!=='companies'||x.id!=='johnson-johnson').map(x=>[x.name,x.id])));
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
 const latest=(await json('registry.json')).asof;
 const reviewed=field('review','进度',all('全部进度',['已过期待核','已延期','待核实','已完成','窗口内或未到']));
 const progress=x=>x.status==='Completed'?'已完成':x.end<today?'已过期待核':x.status==='Delayed'?'已延期':x.status==='Estimated'||x.status==='Company-guided'?'待核实':'窗口内或未到';
 const defaultDate=[today,latest].sort()[0];
 const view=field('layout','视图',['列表','时间轴','月历']),m=selector('m','分子','molecules'),company=selector('company','公司','companies'),target=selector('target','靶点','targets'),i=selector('i','适应症','indications'),type=field('type','事件',all('全部类型',['临床读出','登记主要完成','监管','医学会议','商业化','支付','专利'])),status=field('status','状态',all('全部状态',['Confirmed','Company-guided','Estimated','Delayed','Completed'])),from=field('from','起始',null,q.has('id')||q.has('status')||q.has('m')||q.has('type')||q.has('review')||q.has('month')?'':defaultDate,'date'),to=field('to','结束',null,'','date'),month=field('month','日历月份',null,today.slice(0,7),'month');
 const initialFrom=q.has('from'),only=el('input');only.type='checkbox';const label=el('label','只看本机关注');label.append(only);
 F.after(box(label,go('今天','events',{from:today}),go('最近快照 '+latest,'events',{from:latest}),go('过期待核','events',{review:'已过期待核'}),link('研究动态','../whats-new/'),go('全部事件','events',{status:''})));
 if(q.get('id'))F.append(link('清除事件定位','?view=events&status='));
 const render=bind(()=>{
  month.parentNode.hidden=view.value!=='月历';
  const [low,high]=interval(month.value||today.slice(0,7));
  const rows=list.filter(x=>(!reviewed.value||progress(x)===reviewed.value)&&(!q.get('id')||x.key===q.get('id')||x.r.records?.includes(q.get('id')))&&(!type.value||x.type===type.value)&&(!status.value||x.status===status.value)&&(!i.value||x.ind.includes(i.value))&&(!m.value||x.drugs.includes(m.value))&&(!target.value||x.drugs.some(k=>A.drugs[k].targets.includes(target.value)))&&(!company.value||x.drugs.some(k=>A.drugs[k].companies.some(c=>c===company.value||A.tickers[c]&&A.tickers[c]===A.tickers[company.value]))||[x.r.licensee_id,x.r.licensor_id].includes(company.value))&&(!only.checked||x.drugs.some(k=>stored().includes(k)))&&(!from.value||x.end>=from.value)&&(!to.value||x.start<=to.value)&&(view.value!=='月历'||x.start<=high&&x.end>=low)).sort((a,b)=>a.end.localeCompare(b.end));
  D.replaceChildren(note('同一登记试验的同一预计主要完成日只计一次，列出关联组分与对照药。登记主要完成日期不等于结果公布。Confirmed 指有披露的目标日期，不保证批准。宽区间采用交集筛选，不填造具体日期。专利年份不推断竞品上市。'));
  if(from.value&&to.value&&from.value>to.value){msg('结束日早于起始日');return}
  msg('上海日期 '+today+' · 快照 '+latest+' · '+rows.length+' 条事件 · 预计日期经过后不会自动转为已完成');
  if(!rows.length){D.append(el('p','该条件没有已核实的记录。支付年度统计不视作支付政策生效日。'));return}
  D.append(btn('事件 CSV',()=>exportCsv('catalysts.csv',rows.map(x=>({ID:x.key,类型:x.type,状态:x.status,进度:progress(x),统计日期:today,事件:x.label,分子:x.drugs.join('|'),试验:x.ts.map(t=>t.id).join('|'),起始:x.start,结束:x.end,上次日期:x.r.prior_target_date,日期依据:x.r.date_basis,原文:x.source.url})))));
  const date=x=>x.r.date_relation==='no_later_than'?'不晚于 '+x.end:x.start===x.end?x.end:x.start+' 至 '+x.end;
  const links=x=>box(...x.drugs.map(A.drug),...x.ts.map(t=>link(t.id,'../search/?entity=临床试验:'+encodeURIComponent(t.id))),link('原始证据 ↗',x.source.url),x.pub?link('研究动态','../whats-new/?record='+encodeURIComponent(x.pub.id)):x.status==='Completed'?link('事件档案','../whats-new/?history=1&record='+encodeURIComponent('archive/'+x.key)):raw(x.r));
  const item=x=>[el('small',date(x)+' · '+x.status+' · '+progress(x)),el('b',x.label),links(x)];
  if(view.value==='月历'){
   const grid=el('div','','calendar');grid.style.setProperty('--start',new Date(low+'T00:00:00Z').getUTCDay()+1);
   for(const name of '日一二三四五六')grid.append(el('b',name));
   for(let d=1;d<=Number(high.slice(-2));d++){
    const cell=el('article');cell.append(el('strong',d));if(d===1)cell.style.gridColumnStart='var(--start)';
    for(const x of rows.filter(x=>x.start===x.end&&+x.end.slice(-2)===d))cell.append(details(x.type,...item(x)));
    grid.append(cell)
   }
   D.append(grid,h('覆盖本月的日期范围'));
   for(const x of rows.filter(x=>x.start!==x.end))D.append(details(x.label+' · '+date(x),...item(x)))
  }else if(view.value==='时间轴'){
   for(const period of unique(rows.map(x=>x.end.slice(0,7)))){
    D.append(h(period+' · 按窗口末月分组'));for(const x of rows.filter(x=>x.end.startsWith(period)))D.append(details(x.label,...item(x)))
   }
  }else D.append(table(['时间或区间','状态','类型与事件','历史目标','分子、登记与来源'],rows.map(x=>[date(x),x.status+" · "+progress(x),box(el('small',x.type),el('b',x.label)),x.r.prior_target_date,links(x)])))
 });
 for(const control of [reviewed,status,month,view])control.addEventListener('input',()=>{
  if(from.value===defaultDate&&!initialFrom)from.value=''
 });
 only.onchange=render;render()
}
