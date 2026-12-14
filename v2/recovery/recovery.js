import {$,table,link,json,fail,btn,el} from '../assets/workspace.js';
import {colors,theme,plot} from '../assets/chart.js';
import {basket} from '../assets/basket.js';
import {exportCsv} from '../assets/research-export.js';
import {periodKey} from '../assets/research-series.js';
const sectors={icl:'ICL',ivd:'IVD',pharmacy:'零售药房','blood-products':'血制品','medical-devices':'医疗器械',ophthalmology:'眼科',insulin:'胰岛素',vaccines:'疫苗',api:'原料药',biosimilars:'生物类似药 · 单列'};
const f=Number.isFinite,fmt=x=>f(x)?x.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
const diff=(a,b)=>f(a)&&f(b)?a-b:null;
const ratio=(a,b)=>f(a)&&b>0?a/b:null;
const growth=(a,b)=>f(a)&&b>0?(a/b-1)*100:null;
const qnum=p=>+p.slice(0,4)*4+Number(p.slice(5,7))/3-1,label=i=>Math.floor(i/4)+'Q'+(i%4+1);
const fields=['g','acc','gm','op','cash','fcf','quality','inv','ar','dso'];
function calc(c,i){
 const r=c.ledger.get(i),b=c.ledger.get(i-4),p=c.ledger.get(i-1),d=c.ledger.get(i-5);
 if(!r||!b||!p||!d||!(b.quarter.revenue>=1e6&&d.quarter.revenue>=1e6))return null;
 const cur=r.quarter,prior=b.quarter,g=growth(cur.revenue,prior.revenue),h=growth(p.quarter.revenue,d.quarter.revenue);
 if(!f(g)||!f(h))return null;
 const cash=cur.operating_cash_flow,fcf=diff(cash,cur.capex);
 return {name:c.name,ticker:c.ticker,g,acc:g-h,base:prior.revenue,rev:cur.revenue/1e6,profit:f(cur.net_profit)?cur.net_profit/1e6:null,
  gm:f(cur.gross_margin)&&f(prior.gross_margin)?(cur.gross_margin-prior.gross_margin)*100:null,
  op:diff(c.op.get(i)?.v,c.op.get(i-4)?.v),opSource:c.op.get(i)?.source,src:r.filing.document_url||r.source,
  cash:f(cash)?cash/1e6:null,fcf:f(fcf)?fcf/1e6:null,quality:ratio(cash,cur.net_profit),
  inv:diff(growth(r.inventory,b.inventory),g),ar:diff(growth(r.ar,b.ar),g),dso:diff(cur.dso,prior.dso),days:cur.dso,
  revenue:c.rev,cfo:c.cfo}
}
async function start(){
 const [{tickers,values},names]=await Promise.all(['input.json','../search/companies.json'].map(json));
 const all=new Map(names.map(c=>[c.ticker,{...c,ledger:new Map(),op:new Map()}]));
 for(const [ticker,period,inventory,ar,revenue,gross_margin,operating_cash_flow,capex,net_profit,dso,src]of values){
  all.get(ticker).ledger.set(qnum(period),{inventory,ar,source:src||tickers[ticker].src,filing:{},quarter:{revenue,gross_margin,operating_cash_flow,capex,net_profit,dso}})
 }
 const list=[...all.values()].filter(c=>c.ledger.size);
 const dates=values.map(x=>qnum(x[1])),end=Math.max(...dates),first=Math.min(...dates)+5;
 for(const c of list){
  const t=tickers[c.ticker];c.rev=t.revenue;c.cfo=t.operating_cash_flow;
  for(const [p,v,source] of t.op||[])c.op.set(qnum(periodKey(p)),{v,source});
  c.results=new Map();for(let i=first;i<=end;i++)c.results.set(i,calc(c,i))
 }
 const state=new URLSearchParams(location.search);
 for(let i=end;i>=first;i--)$('period').add(new Option(label(i),label(i)));
 for(const [v,name] of Object.entries(sectors))$('sector').add(new Option(name,v));
 function pick(k){$('sector').value=k;render();$('detail').scrollIntoView({block:'start'})}
 const head=['收入同比 %','加速 pp','毛利率 Δpp','营业利润率 Δpp','经营现金流','自由现金流','现金 / 利润','存货差 pp','应收差 pp','DSO Δ天'];
 function render(){
 const chosen=$('sector').value,now=end-$('period').selectedIndex,weighted=$('weight').value==='weighted',fixed=$('sample').value==='fixed';
 const qs=[now-3,now-2,now-1,now],qas=new URLSearchParams();
 for(const id of ['period','weight','sector','sample'])qas.set(id,$(id).value);
 history.replaceState(null,'','?'+qas);
 function group(k){
  const eligible=list.filter(c=>c.topics.includes(k)&&(!fixed||qs.every(i=>c.results.get(i))));
  return qs.map(i=>{
   const rows=eligible.map(c=>c.results.get(i)).filter(Boolean);
   const result={k,i,rows,n:rows.length,up:rows.filter(r=>r.acc>0).length};
   for(const m of fields){
    const subset=rows.filter(r=>f(r[m])),w=r=>weighted?r.base:1;
    result[m]=ratio(subset.reduce((s,r)=>s+r[m]*w(r),0),subset.reduce((s,r)=>s+w(r),0));result[m+'Count']=subset.length
   }
   return result
  })
 }
 const by=Object.fromEntries(Object.keys(sectors).map(k=>[k,group(k)])),latest=Object.values(by).map(g=>g.at(-1)),line=by[chosen],members=line.at(-1).rows;
 const points=latest.filter(x=>x.n&&x.k!=='biosimilars');
 const layout=theme('增速变化（百分点）','');layout.hovermode='closest';layout.margin={l:60,t:20,b:60,r:40};
 layout.xaxis={title:'营业收入同比（%）',zerolinecolor:'#799493',gridcolor:'#e1e8e6',rangemode:'tozero',automargin:true};layout.yaxis.rangemode='tozero';
 const traces=[{type:'scatter',mode:'markers+text',text:points.map(x=>sectors[x.k]),textposition:'top center',cliponaxis:false,customdata:points.map(x=>x.k),x:points.map(x=>x.g),y:points.map(x=>x.acc),marker:{size:11,color:points.map(r=>r.k===chosen?colors[2]:colors[0])},hovertemplate:'%{text} · %{x:.2f}% / %{y:.2f}pp<extra></extra>'}];
 if(chosen!=='biosimilars')traces.unshift({type:'scatter',mode:'lines+markers',text:line.map(r=>label(r.i)),x:line.map(r=>r.g),y:line.map(r=>r.acc),line:{color:colors[2]},hovertemplate:'%{text} · %{x:.2f}% / %{y:.2f}pp<extra></extra>'});
 layout.showlegend=false;
 const graph=$('graph');graph.hidden=!points.length;
 if(points.length)plot(graph,traces,layout).then(()=>{graph.removeAllListeners('plotly_click');graph.on('plotly_click',e=>{const k=e.points[0].customdata;if(k)pick(k)})});
 $('note').textContent=(points.length?points.length+' 个行业有样本 · 橙线追踪所选行业最近四季':'该窗口缺少足够的可比公司，请切换动态样本或较晚季度')+'。金额为人民币百万元，行业现金流为每家公司平均值。括号内为有效公司数。';
 const aggregate=r=>[r.n,r.n?fmt(100*r.up/r.n)+'% ('+r.up+'/'+r.n+')':'—',...fields.map(m=>r[m+'Count']?fmt(r[m])+' ('+r[m+'Count']+')':'—')];
 $('sectors').replaceChildren(table(['行业','样本','恢复广度',...head],latest.filter(x=>x.k!=='biosimilars').map(r=>[btn(sectors[r.k],()=>pick(r.k),r.k===chosen?'active':''),...aggregate(r)])));
 $('caption').textContent=sectors[chosen]+' · '+label(now);
 $('tracking').replaceChildren(chosen==='biosimilars'?el('p','仅列示公司原始数据，授权及里程碑收入无法剥离，暂不汇总。'):table(['季度','样本','恢复广度',...head],line.map(r=>[label(r.i),...aggregate(r)])));
 const totals=group=>{
  const valid=k=>group.rows.filter(x=>f(x[k])),sum=k=>valid(k).reduce((s,x)=>s+x[k],0);
  const money=k=>valid(k).length?fmt(sum(k))+' ('+valid(k).length+')':'—';
  const breadth=k=>{const n=valid(k).length,v=valid(k).filter(x=>x[k]>0).length;return n?fmt(100*v/n)+'% ('+v+'/'+n+')':'—'};
  return [label(group.i),money('rev'),fmt(growth(sum('rev'),sum('base')/1e6)),money('cash'),money('fcf'),breadth('gm'),breadth('op')]
 };
 if(chosen!=='biosimilars')$('tracking').append(el('h3','可比样本合计与利润率改善广度'),el('p','人民币百万元，括号为有效公司数。同比按同一批公司的合计收入计算。广度为同比提高的公司数除以有效数。缺失剔除，合计不受权重切换影响。'),table(['季度','收入','合计同比 %','经营现金流','自由现金流','毛利率改善','营业利润率改善'],line.map(totals)));
 const h=$('handoff');h.textContent=members.length?'下钻至公司与证据　':'本期没有可比公司。';
 for(const [key,name]of [['revenue','收入'],['cfo','经营现金流']]){
  const ids=members.map(r=>r[key]).filter(Boolean);
  if(ids.length&&ids.length<=8)h.append(link(name+'组加入比较 →','../explorer/?ids='+ids.join(',')),'　')
 }
 $('stocks').replaceChildren(table(['公司','收入','DSO 天','归母利润',...head,'披露','收入比较'],members.map(r=>[link(r.name,'../companies/?ticker='+r.ticker),fmt(r.rev),fmt(r.days),fmt(r.profit),...fields.map(m=>fmt(r[m])),r.opSource?link('利润表',r.opSource):link('披露',r.src),r.revenue?basket(r.revenue):'—'])));
 $('csv').onclick=()=>exportCsv('recovery-'+label(now)+'.csv',line.flatMap(r=>r.rows.map(x=>({季度:label(r.i),样本合计与广度:chosen==='biosimilars'?'':totals(r).join(' | '),行业:sectors[chosen],样本:$('sample').value,金额单位:'百万元 CNY',公司:x.name,代码:x.ticker,收入:x.rev,归母利润:x.profit,DSO:x.days,上年收入元:x.base,...Object.fromEntries(fields.map((f,i)=>[head[i],x[f]])),披露:x.src,营业利润依据:x.opSource}))))
 }
 for(const id of ['period','sample','sector','weight']){if([...$(id).options].some(o=>o.value===state.get(id)))$(id).value=state.get(id);$(id).onchange=render}
 render()
}
start().catch(e=>fail(e))
