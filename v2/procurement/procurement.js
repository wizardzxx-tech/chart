import {$,json,table,link,el,fail} from '../assets/workspace.js';
import {loadSeries} from '../assets/research-series.js';
import {plot,theme,colors} from '../assets/chart.js';
import {exportCsv} from '../assets/research-export.js';
const fmt=x=>Number.isFinite(x)?x.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
import {key,reconcile,stats,monthRows,concentration,exportRows,categories,sum} from './model.js';
export {reconcile};
const unique=a=>new Set(a.map(key)).size;
function coverage(region,period,category,rows){
 const eligible=rows.filter(x=>x.qtyEligible),ok=rows.filter(x=>x.amountEligible);
 const state=eligible.length?'已取得部分采购记录':rows.some(r=>r.attachmentStatus)?'附件未取得':rows.length?'数据待审核或仅阶段记录':'尚未完成采集';
 return {省份:region,月份:period,设备:category,采集:state,公告:rows.length?new Set(rows.map(x=>x.url)).size:null,
 阶段行:rows.length||null,可核数量标包:unique(eligible)||null,量价标包:unique(ok)||null,台套:sum(eligible,'qty')||null};
}
async function init(){
 const data=reconcile(await json('../medical-devices/purchases.json')),q=new URLSearchParams(location.search);
 const months=[],regions='北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆'.split(' ');
 const until=[new Date().toISOString().slice(0,7),...data.map(x=>x.date.slice(0,7))].sort().at(-1);
 for(let i=0;i<1200;i++){
  const period=(2022+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0');if(period>until)break;
  for(const region of regions){
   const rows=data.filter(r=>r.region===region&&r.date.startsWith(period));
   months.push(coverage(region,period,'全部',rows))
  }
 }
 $('months').append(table(Object.keys(months[0]),months.filter(x=>x.公告).map(x=>Object.values(x))));
 $('coverage').onclick=()=>exportCsv('province-month.csv',months);
 $('matrix').onclick=()=>exportCsv('coverage.csv',months.flatMap(m=>{
  const a=data.filter(r=>r.region===m.省份&&r.date.startsWith(m.月份));
  return categories.map(c=>coverage(m.省份,m.月份,c,a.filter(r=>r.category===c)));
 }));
 const controls={device:'category',region:'region',stage:'stage',brand:'brandKey'};
 for(const [id,k] of Object.entries(controls)){
  $(id).add(new Option('全部',''));for(const s of new Set(data.map(r=>r[k]).filter(Boolean)))$(id).add(new Option(s,s))
 }
 for(const id of [...Object.keys(controls),'group']){if([...$(id).options].some(o=>o.value===q.get(id)))$(id).value=q.get(id);$(id).onchange=render}
 function render(){
 const by=$('group').value;
 const selected=data.filter(r=>Object.entries(controls).every(([id,k])=>!$(id).value||$(id).value===r[k]));
 history.replaceState(null,'','?'+new URLSearchParams([...Object.keys(controls),'group'].map(id=>[id,$(id).value]))+location.hash);
 const a=selected.filter(r=>r.qtyEligible),ok=a.filter(r=>r.amountEligible),groups=new Map();
 const one=new Set(a.map(x=>x.category)).size===1&&!$('brand').value;
 $('note').textContent=selected.length+' 条阶段记录 · '+unique(selected)+' 个项目标包 · '+unique(ok)+' 个计入量价 · '+unique(a)+' 个可核数量 · '+(sum(a,'qty')||'—')+' 台／套 · '+(ok.length?fmt(sum(ok,'lineAmount')/1e4):'—')+' 万元';
 const pct=(n,d)=>d?fmt(n/d*100)+'%':'—';
 const shares=(list,k)=>{
  if(!one||!list.length)return '—';
  const known=list.filter(x=>x.brandOrigin);
  const domestic=known.filter(x=>x.brandOrigin==='境内品牌');
  return pct(sum(domestic,k),sum(known,k))+'（已分类 '+pct(sum(known,k),sum(list,k))+'） / '+[3,5].map(n=>fmt(concentration(list,k,n))).join(' / ');
 };
 $('concentration').textContent=one?'境内品牌占已分类样本 / CR3 / CR5（%） · 数量 '+shares(a,'qty')+' · 金额 '+shares(ok,'lineAmount'):'限定单一设备、全部品牌后计算样本集中度。';
 for(const r of a){
 const x=({季度:r.date.slice(0,4)+'Q'+Math.ceil(+r.date.slice(5,7)/3),月度:r.date.slice(0,7),品牌:r.brandKey,地区:r.region,设备:r.category,等级:r.grade||'未披露',型号:r.brandKey+" "+r.modelKey+" · "+r.date.slice(0,7),方式:r.mode,规格:r.category+' · '+r.subtype})[by];
 if(!groups.has(x))groups.set(x,[]);groups.get(x).push(r)}
 const g=[...groups].sort(([a],[b])=>a.localeCompare(b));
 const host=$('trend');host.hidden=!ok.length;
 if(ok.length)plot(host,[{type:'bar',x:g.map(x=>x[0]),y:g.map(x=>{const v=stats(x[1]).金额元;return v?v/1e4:null}),marker:{color:colors[0]}}],theme('万元','可核中标金额 · 按'+by));
 const values=g.map(([x,list])=>{
   const v=stats(list),display=t=>t?fmt(t/1e4):'—';
   return [x,unique(list),v.台套,v.量价齐全台套||'—',display(v.金额元),display(v.均价元),display(v.中位数元),display(v.P25元),display(v.P75元),
   one&&by==='品牌'?pct(v.台套,sum(a,'qty')):'—',one&&by==='品牌'&&v.金额元?pct(v.金额元,sum(ok,'lineAmount')):'—'];
 });
 $('groups').replaceChildren(g.length?table([by,'可核数量标包','台／套','量价齐全台套','金额（万元）','均价（万元）','中位数（万元）','P25','P75','数量占比','金额占比'],values):el('p','无可核中标量价。可查看下方阶段记录。'));
 const monthly=monthRows(a);
 $('monthly').disabled=!monthly.length;
 $('monthly').onclick=()=>exportCsv('award-month.csv',monthly);
 $('rates').replaceChildren(...(monthly.length?[table(Object.keys(monthly[0]),monthly.map(x=>Object.values(x).map((v,i)=>i?fmt(v):v)))]:[]));
 $('lots').replaceChildren(table(['阶段及依据','采购单位','类别','品牌与型号','数量','单价（元）','分项计入（元）','原包 / 阶段总额（元）','分级','处理','地区','日期','编号 / 包'],selected.map(r=>[link(r.stage+' ↗',r.url),r.buyer,r.category,[r.brand,r.model].join(' ')||'—',fmt(r.qty),fmt(r.unitPrice),fmt(r.lineAmount),fmt(r.amount),r.evidenceLevel,r.exclusionReason||r.decision,r.region,r.date,r.project+' / '+r.lot])));
 $('csv').disabled=!selected.length;
 $('csv').onclick=()=>exportCsv('imaging-sample.csv',exportRows(selected))
 }
 render();
 const entries=(await json('../catalog/series/medical-devices-index.json')).filter(r=>['device_foreign','device_domestic','imaging','support','emerging','ct_sales','mr_sales','ct_sale_units','mr_sale_units','service','device_sales','service_cost','us_clearances'].includes(r.metric));
 const rows=await Promise.all(entries.map(async r=>{const a=await loadSeries(r),v=a.at(-1);return [r.company,link(r.title,r.target),r.unit,...['2024FY','2025FY'].map(p=>fmt(a.find(x=>x.p===p)?.v)),fmt(v.change),link('原表',v.source)]}));
 $('overseas').append(table(['公司','指标','单位','2024','2025','同比 %','依据'],rows),link('对比境外收入同比 →','../explorer/?mode=change&ids='+entries.filter(r=>r.metric==='device_foreign').map(x=>x.id).join(',')))
}
init().catch(e=>fail(e))
