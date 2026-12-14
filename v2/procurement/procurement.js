import {$,json,table,link,el,fail} from '../assets/workspace.js';
import {loadSeries} from '../assets/research-series.js';
import {plot,theme,colors} from '../assets/chart.js';
import {exportCsv} from '../assets/research-export.js';
const fmt=x=>Number.isFinite(x)?x.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
const key=x=>[x.buyer,x.project,x.lot].join('|');
export function reconcile(rows){
 rows=rows.map(r=>({...r}));const seen=new Map(),bad=new Set();
 const version=x=>[x.qty,x.unitPrice,x.amount,x.model,x.category,x.brand].join('/');
 for(const r of rows){
  if(r.stage!=='中标')continue;
  const k=key(r),prev=seen.get(k);
  if(prev&&version(prev)!==version(r))bad.add(k);
  if(!prev||(!prev.sha256&&r.sha256)||prev.sha256&&r.sha256&&prev.date<r.date)seen.set(k,r)
 }
 return rows.map(r=>({...r,decision:r.stage!=='中标'?'阶段单列':bad.has(key(r))?'跨版本冲突':seen.get(key(r))!==r?'重复公告':!r.sha256?'待取原件':!['新装','更新','未披露'].includes(r.mode)?'范围不符':!(r.qty>0&&r.unitPrice>0)?'缺明细':Math.round(r.qty*r.unitPrice*100)!==Math.round(r.amount*100)?'量价不符':'计入'}))
}
async function init(){
 const data=reconcile(await json('../medical-devices/purchases.json')),q=new URLSearchParams(location.search);
 const months=[],regions='北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆'.split(' ');
 const until=data.map(x=>x.date.slice(0,7)).sort().at(-1);
 for(let i=0;i<1200;i++){
  const period=(2022+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0');if(period>until)break;
  for(const region of regions){
   const rows=data.filter(r=>r.region===region&&r.date.startsWith(period)),ok=rows.filter(x=>x.decision==='计入');
   months.push({省份:region,月份:period,采集:rows.length?'有样本':'未采到',公告:new Set(rows.map(x=>x.url)).size,阶段记录:rows.length,计入标包:ok.length,台套:ok.length?ok.reduce((n,x)=>n+x.qty,0):null})
  }
 }
 $('months').append(table(Object.keys(months[0]),months.filter(x=>x.公告).map(x=>Object.values(x))));
 $('coverage').onclick=()=>exportCsv('province-month.csv',months);
 const controls={device:'category',region:'region',stage:'stage'};
 for(const [id,k] of Object.entries(controls)){
  $(id).add(new Option('全部',''));for(const s of new Set(data.map(r=>r[k])))$(id).add(new Option(s,s))
 }
 for(const id of [...Object.keys(controls),'group']){if([...$(id).options].some(o=>o.value===q.get(id)))$(id).value=q.get(id);$(id).onchange=render}
 function render(){
 const by=$('group').value;
 const selected=data.filter(r=>Object.entries(controls).every(([id,k])=>!$(id).value||$(id).value===r[k]));
 history.replaceState(null,'','?'+new URLSearchParams([...Object.keys(controls),'group'].map(id=>[id,$(id).value]))+location.hash);
 const ok=selected.filter(r=>r.decision==='计入'),sum=(a,k)=>a.reduce((v,r)=>v+r[k],0),n=sum(ok,'qty'),groups=new Map();
 const domestic=sum(ok.filter(x=>['迈瑞','联影'].includes(x.brand)),'qty');
 $('note').textContent=selected.length+' 条阶段记录 · '+new Set(selected.map(key)).size+' 个项目标包 · '+ok.length+' 个计入 · '+n+' 台／套 · '+fmt(sum(ok,'amount')/1e4)+' 万元 · 其中迈瑞或联影 '+domestic+' 台／套';
 for(const r of ok){const x=({季度:r.date.slice(0,4)+'Q'+Math.ceil(+r.date.slice(5,7)/3),月度:r.date.slice(0,7),品牌:r.brand,地区:r.region,设备:r.category})[by];
 if(!groups.has(x))groups.set(x,[]);groups.get(x).push(r)}
 const g=[...groups].sort(([a],[b])=>a.localeCompare(b));
 const host=$('trend');host.hidden=!g.length;
 if(g.length)plot(host,[{type:'bar',x:g.map(x=>x[0]),y:g.map(x=>sum(x[1],'amount')/1e4),marker:{color:colors[0]}}],theme('万元','可核中标金额 · 按'+by));
 $('groups').replaceChildren(g.length?table([by,'标包','台／套','金额（万元）','加权均价（万元）'],g.map(([x,a])=>[x,a.length,sum(a,'qty'),fmt(sum(a,'amount')/1e4),new Set(a.map(r=>r.category)).size===1?fmt(sum(a,'amount')/1e4/sum(a,'qty')):'多品类不汇总'])):el('p','无可核中标量价。可查看下方阶段记录。'));
 $('lots').replaceChildren(table(['阶段及依据','采购单位','类别','品牌与型号','数量','单价（元）','阶段总额（元）','处理','地区','日期','编号 / 包'],selected.map(r=>[link(r.stage+' ↗',r.url),r.buyer,r.category,[r.brand,r.model].join(' ')||'—',fmt(r.qty),fmt(r.unitPrice),fmt(r.amount),r.decision,r.region,r.date,r.project+' / '+r.lot])));
 $('csv').onclick=()=>exportCsv('imaging-sample.csv',selected)
 }
 render();
 const entries=(await json('../catalog/series/medical-devices-index.json')).filter(r=>['device_foreign','device_domestic','imaging','support','emerging','ct_sales','mr_sales','ct_sale_units','mr_sale_units','service','device_sales','service_cost','us_clearances'].includes(r.metric));
 const rows=await Promise.all(entries.map(async r=>{const a=await loadSeries(r),v=a.at(-1);return [r.company,link(r.title,r.target),r.unit,...['2024FY','2025FY'].map(p=>fmt(a.find(x=>x.p===p)?.v)),fmt(v.change),link('原表',v.source)]}));
 $('overseas').append(table(['公司','指标','单位','2024','2025','同比 %','依据'],rows),link('对比境外收入同比 →','../explorer/?mode=change&ids='+entries.filter(r=>r.metric==='device_foreign').map(x=>x.id).join(',')))
}
init().catch(e=>fail(e))
