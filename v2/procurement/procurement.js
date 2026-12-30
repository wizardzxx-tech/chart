import {$,json,table,link,el,fail} from '../assets/workspace.js';
import {loadSeries} from '../assets/research-series.js';
import {plot,theme,colors} from '../assets/chart.js';
import {exportCsv} from '../assets/research-export.js';
const fmt=x=>Number.isFinite(x)?x.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
import {priceScenarios,backfillEffect,marketSource,reach,rankStress,revisionBridge,withTargetedPrices,ultrasoundPrices,fixedPrices,reviewLinks,currentMonth,selection,pricePanel,paired,key,reconcile,stats,monthRows,concentration,exportRows,categories,sum} from './model.js';
export {reconcile};
const unique=a=>new Set(a.map(key)).size;
function coverage(region,period,category,rows){
 rows=rows.filter(marketSource);
 const eligible=rows.filter(x=>x.qtyEligible),ok=rows.filter(x=>x.amountEligible);
 const state=eligible.length?'已取得部分采购记录':rows.some(r=>r.attachmentStatus)?'附件未取得':rows.length?'数据待审核或仅阶段记录':'尚未完成采集';
 return {省份:region,月份:period,设备:category,采集:state,公告:rows.length?new Set(rows.map(x=>x.url)).size:null,
 阶段行:rows.length||null,可核数量标包:unique(eligible)||null,量价标包:unique(ok)||null,台套:sum(eligible,'qty')||null};
}
async function init(){
 const data=reconcile(await json('../medical-devices/purchases.json')),q=new URLSearchParams(location.search);
 reviewLinks(data);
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
 const periods=[...new Set(data.map(r=>r.date.slice(0,7)))].sort();
 for(const id of ['from','to'])for(const s of ['',...periods])$(id).add(new Option(s||'不限',s));
 const controls={form:'form_factor',application:'application_type',tier:'product_tier',quality:'price_comparability',spec:'subtype',model:'modelKey',device:'category',region:'region',stage:'stage',brand:'brandKey'};
 for(const [id,k] of Object.entries(controls)){
  $(id).add(new Option('全部',''));for(const s of new Set(data.flatMap(r=>k==='application_type'?r[k]?.split(' / '):[r[k]]).filter(Boolean)))$(id).add(new Option(s,s))
 }
 controls.sample='collection_origin';
 controls.portable='portable_flag';
 for(const id of [...Object.keys(controls),'group','from','to','cycle']){if([...$(id).options].some(o=>o.value===q.get(id)))$(id).value=q.get(id);$(id).onchange=render}
 function render(){
 const by=$('group').value;
 const filters=Object.fromEntries(Object.entries({...controls,from:'from',to:'to'}).map(([id,k])=>[k,$(id).value]));
 const {base,selected}=selection(data,filters);
 const historySelection=selection(data,{...filters,from:'',to:''}).selected;
 const historyRows=historySelection.filter(x=>x.qtyEligible);
 const mriOnly=selected.length>0&&selected.every(x=>x.category==='MRI');
 const pendingMRI=mriOnly&&selected.some(x=>x.candidateAmount>0);
 const visible=m=>(!filters.from||filters.from<=m)&&(!filters.to||filters.to>=m);
 const universe=base.filter(r=>r.qtyEligible),priced=universe.filter(r=>r.amountEligible);
 history.replaceState(null,'','?'+new URLSearchParams([...Object.keys(controls),'group','from','to','cycle'].map(id=>[id,$(id).value]))+location.hash);
 const a=selected.filter(r=>r.qtyEligible),ok=a.filter(r=>r.amountEligible),groups=new Map();
 const one=new Set(universe.map(x=>x.category)).size===1&&a.length>0;
 $('note').textContent=selected.length+' 条阶段记录 · '+unique(selected)+' 个项目标包 · '+unique(ok)+' 个计入量价 · '+unique(a)+' 个可核数量 · '+(sum(a,'qty')||'—')+' 台／套 · '+(ok.length?fmt(sum(ok,'lineAmount')/1e4):'—')+' 万元';
 const pct=(n,d)=>d?fmt(n/d*100)+'%':'—';
 const shares=(list,k)=>{
  if(!one||!list.length)return '—';
  const known=list.filter(x=>x.brandOrigin);
  const domestic=known.filter(x=>x.brandOrigin==='境内品牌');
  return pct(sum(domestic,k),sum(known,k))+'（已分类 '+pct(sum(known,k),sum(list,k))+'） / '+[3,5].map(n=>fmt(concentration(list,k,n))).join(' / ');
 };
 $('concentration').textContent=one?'同筛选全部品牌 · 境内品牌占已分类样本 / CR3 / CR5（%） · 数量 '+shares(universe,'qty')+' · 金额 '+shares(priced,'lineAmount'):'限定单一设备、全部品牌后计算样本集中度。';
 for(const r of a){
 const x=({季度:r.date.slice(0,4)+'Q'+Math.ceil(+r.date.slice(5,7)/3),月度:r.date.slice(0,7),品牌:r.brandKey,地区:r.region,设备:r.category,等级:r.grade||'未披露',型号:r.brandKey+" "+r.modelKey+" · "+r.date.slice(0,7),方式:r.mode,规格:r.category+' · '+r.subtype})[by];
 if(!groups.has(x))groups.set(x,[]);groups.get(x).push(r)}
 const g=[...groups].sort(([a],[b])=>a.localeCompare(b));
 const host=$('trend');host.hidden=!ok.length;
 if(ok.length)plot(host,[{type:'bar',x:g.map(x=>x[0]),y:g.map(x=>{const v=stats(x[1]).金额元;return v?v/1e4:null}),marker:{color:colors[0]}}],theme('万元','可核中标金额 · 按'+by));
 const values=g.map(([x,list])=>{
   const v=stats(list),display=t=>t?fmt(t/1e4):'—';
   return [x,unique(list),v.台套,v.量价齐全台套||'—',display(v.金额元),display(v.综合成交均价元),display(v.同形态样本均价元),display(v.同技术规格样本均价元),display(v.同品牌同型号均价元),display(v.严格同配置均价元),display(v.中位数元),display(v.P25元),display(v.P75元),
   one&&by==='品牌'?pct(v.台套,sum(universe,'qty')):'—',one&&by==='品牌'&&v.金额元?pct(v.金额元,sum(priced,'lineAmount')):'—'];
 });
 $('groups').replaceChildren(g.length?table([by,'可核数量标包','台／套','量价齐全台套','金额（万元）','综合均价（万元）','同形态','同技术规格','同品牌型号','严格同配置','中位数（万元）','P25','P75','数量占比','金额占比'],values):el('p','无可核中标量价。可查看下方阶段记录。'));
 $('rank-panel').hidden=!one;
 if(one){
  const spread=reach(universe),stress=rankStress(universe);
  const pctText=v=>v==null?'—':fmt(v)+'%';
  $('reach').replaceChildren(table(['品牌','台套','数量占比','金额占比','项目覆盖率','采购方覆盖率','终端覆盖率','每项目台套','品牌最大项目权重','最大省份权重','省份数','成交月份数'],spread.map(r=>[r.品牌,r.台套,...[r.数量比,r.金额比,r.项目覆盖,r.采购方覆盖,r.终端覆盖].map(pctText),fmt(r.每项目台套),pctText(r.最大项目),pctText(r.最大省),r.覆盖省份,r.成交月份])));
  const swings=stress.filter(r=>r.首位反转);
  $('rank-note').textContent=spread[0].项目总数+' 个项目，'+spread[0].采购方总数+' 家采购方。'+(swings.length?'排名敏感，剔除单一项目或省份后首位反转 '+swings.length+' 次。':'仅限当前采购样本，不能推断全国排名。');
  $('reach-export').onclick=()=>exportCsv('brand-reach.csv',spread);
  $('stress-export').disabled=!stress.length;
  $('stress-export').onclick=()=>exportCsv('brand-exclusions.csv',stress);
 }
 $('diagnosis').hidden=!one&&!pendingMRI;
 $('mriNote').hidden=!mriOnly;
 $('prices').textContent='';
 $('us-analysis').hidden=true;
 if(one||pendingMRI){
  const {out:v,leave}=pricePanel(a),pair=paired(historyRows).filter(r=>visible(r.月份));
  const comparison=mriOnly?historySelection.filter(x=>x.category==='MRI'&&(x.qtyEligible||x.candidateAmount>0)):historyRows;
  const indices=fixedPrices(comparison,filters.from,filters.to,$('cycle').value);
  if(one&&a[0].category==='超声'&&indices.length){
   const {totals,items}=priceScenarios(historySelection,indices[0]);
   const panel=el('details');
   const actions=['情景汇总','项目明细'].map((title,i)=>{
    const button=el('button',title+' CSV');
    button.onclick=()=>exportCsv(i?'scenario-projects.csv':'scenarios.csv',i?items:totals);
    return button;
   });
   const fields=Object.keys(totals[0]).slice(0,8);
   panel.append(el('summary','八种价格情景 · 查看项目与分母'),
    el('p',indices[0].基期+' 对比 '+indices[0].期间+'。在当前筛选内，以常规样本为起点。分母为共同型号基期数量 × 基期均价之和。定向样本仅用于价格敏感性。目录可溯不代表完整覆盖。无匹配时不计算。'),
    ...actions,table(fields,totals.map(r=>fields.map(k=>k==='情景'?r[k]:fmt(r[k])))));
   panel.id='price-cases';
   $('price-cases')?.remove();
   $('us-detail').before(panel);
   const detail=ultrasoundPrices(comparison,indices[0]);
   $('us-analysis').hidden=false;
   $('us-layers').textContent=['同型号','严格配置 A','配置不明 C'].map(layer=>{
    const g=detail.filter(r=>r.分层===layer);
    return layer+' · '+(g.length?g.length+' 组 '+fmt(sum(g,'贡献百分点'))+'%':'无匹配，不计算');
   }).join(' ／ ');
   $('revision').textContent='';$('bridge-export').hidden=true;
   const augmented=withTargetedPrices(historySelection);
   const sensitivity=fixedPrices(augmented,filters.from,filters.to,$('cycle').value)[0];
   if(sensitivity&&augmented.some(r=>r.model_sample_amount)){
    const extra=ultrasoundPrices(augmented,sensitivity).filter(d=>d.分层==='同型号');
    $('us-layers').textContent+=' ／ 含型号定向补录（仅价格情景） · '+(extra.length?extra.length+' 组 '+fmt(sum(extra,'贡献百分点'))+'%':'无匹配');
    const bridge=revisionBridge(detail,extra);
    if(bridge.共同型号){
     $('revision').textContent='同一比较期 · 补录引起的 L 指数修订，价格贡献 '+fmt(bridge.价格贡献)+'，基期数量权重贡献 '+fmt(bridge.权重贡献)+'，进入 '+fmt(bridge.进入贡献)+'，退出 '+fmt(bridge.退出贡献)+' 个百分点。共同型号取两种更新顺序均值，配置影响未识别。不能据此判断近期降价加速。';
     $('bridge-export').hidden=false;
     $('bridge-export').onclick=()=>exportCsv('sample-revision.csv',[{基期:indices[0].基期,期间:indices[0].期间,...bridge}]);
    }
    detail.push(...extra.map(d=>({...d,分层:'同型号含定向补录（情景）'})));
   }
   const backfill=backfillEffect(comparison,indices[0],'RM6.2');
   if(backfill)$('revision').textContent+=' RM6.2 历史补录 · 基期增加 '+backfill.基期补录+' 台，当期增加 '+backfill.当期补录+' 台。综合 ASP 同比 '+fmt(backfill.补录前同比)+'% → '+fmt(backfill.补录后同比)+'%。同一窗口重算，非近期价格变动。';
   $('us-download').disabled=!detail.length;
   $('us-download').onclick=()=>exportCsv('ultrasound-contributions.csv',detail);
   const cols=Object.keys(detail[0]||{}).slice(1,14);
   $('us-detail').replaceChildren(detail.length?table(cols,detail.filter(r=>r.分层==='同型号')
    .sort((x,y)=>x.贡献百分点-y.贡献百分点).map(r=>cols.map(k=>typeof r[k]==='number'?fmt(r[k]):r[k]??'—'))):el('p','两期无共同型号'));
  }
  $('fixedCSV').disabled=!indices.length;
  $('fixedCSV').onclick=()=>exportCsv('fixed.csv',indices);
  $('fixed').replaceChildren(indices.length?table(Object.keys(indices[0]),indices.map(row=>Object.values(row).map(x=>typeof x==='number'?fmt(x):x??'—'))):el('p','所选区间未包含完整周期，或末月尚未结束。请调整起止月份。'));
  const wan=n=>Number.isFinite(n)?fmt(n/1e4):'—';
  $('prices').textContent='有价 '+(v.有价台套||'—')+' 台套 · 覆盖 '+pct(v.有价台套||0,v.可核台套)+' · 综合成交均价 '+wan(v.综合成交均价元)+' · 同形态 '+wan(v.同形态样本均价元)+' · 同技术规格 '+wan(v.同技术规格样本均价元)+' · 同品牌型号 '+wan(v.同品牌同型号均价元)+' · 严格同配置 '+(v.严格同配置均价元?wan(v.严格同配置均价元):'—（缺一致的 A 级配置证据）')+' · P25 / 中位 / P75 '+[v.P25元,v.中位数元,v.P75元].map(wan).join(' / ')+' 万元';
  $('contrib').replaceChildren(table(['有价样本','最大数量 %','前三数量 %','最大金额 %','前三金额 %'],['标包','省份'].map(k=>[k,...['前1台套','前3台套','前1金额元','前3金额元'].map(f=>fmt(v[k+f+'占比']*100||null))])));
  for(const [id,list,button] of [['pairs',pair,'pairCSV'],['leave',leave,'leaveCSV']]){
   $(button).disabled=!list.length;
   $(button).onclick=()=>exportCsv(id+'.csv',list);
   $(id).replaceChildren(list.length?table(Object.keys(list[0]),list.map(r=>Object.entries(r).map(([k,x])=>typeof x==='number'?k.endsWith('占比')?pct(x,1):fmt(x):x??'—'))):el('p',id==='pairs'?'缺共同月份，暂不计算同比。':'无可核金额。'));
  }
 }
 const monthly=monthRows(historyRows).filter(r=>visible(r.公告月)).map(r=>{
  if(r.公告月>=currentMonth())for(const k in r)if(/同比|YTD|MMA/.test(k))r[k]=null;
  return r;
 });
 $('monthly').disabled=!monthly.length;
 $('monthly').onclick=()=>exportCsv('award-month.csv',monthly);
 $('rates').replaceChildren(...(monthly.length?[table(Object.keys(monthly[0]),monthly.map(x=>Object.values(x).map((v,i)=>i?fmt(v):v)))]:[]));
 const evidence=r=>{
  const cell=el('div');
  cell.append(link(r.originalNoticeURL?'更正后中标 ↗':r.stage+' ↗',r.url));
  if(r.contract_source)cell.append(el('br'),link('合同公告 ↗',r.contract_source),el('div','质保 ≥ '+r.warranty_min_years+' 年 · 余款待核 '+fmt(r.contract_residual)+' 元'));
  if(r.originalNoticeURL)cell.append(el('br'),link('原公告 '+r.originalNoticeDate+' ↗',r.originalNoticeURL));
  return cell;
 };
 $('lots').replaceChildren(table(['阶段及依据','采购单位','类别','品牌与型号','数量','单价（元）','分项计入（元）',...(pendingMRI?['候选中标额（元）']:[]),'原包 / 阶段总额（元）','分级','处理','地区','日期','编号 / 包','中标人','分项依据'],selected.map(r=>[evidence(r),r.buyer,r.form_factor?r.category+' · '+r.form_factor:r.category,[r.brand,r.model].join(' ')||'—',fmt(r.qty),fmt(r.unitPrice),fmt(r.lineAmount),...(pendingMRI?[fmt(r.candidateAmount)]:[]),fmt(r.amount),r.evidenceLevel,r.correctionURL?link(r.awardStatus+' ↗',r.correctionURL):[r.exclusionReason||r.decision,r.highRisk?'跨项目待核':'',r.purpose].filter(Boolean).join(' · '),r.region,r.date,r.project+' / '+r.lot,r.supplier||'—',r.locator||'—'])));
 $('csv').disabled=!selected.length;
 $('csv').onclick=()=>exportCsv('imaging-sample.csv',exportRows(selected))
 }
 render();
 const entries=(await json('../catalog/series/medical-devices-index.json')).filter(r=>['device_foreign','device_domestic','imaging','support','emerging','ct_sales','mr_sales','ct_sale_units','mr_sale_units','service','device_sales','service_cost','us_clearances'].includes(r.metric));
 const rows=await Promise.all(entries.map(async r=>{const a=await loadSeries(r),v=a.at(-1);return [r.company,link(r.title,r.target),r.unit,...['2024FY','2025FY'].map(p=>fmt(a.find(x=>x.p===p)?.v)),fmt(v.change),link('原表',v.source)]}));
 $('overseas').append(table(['公司','指标','单位','2024','2025','同比 %','依据'],rows),link('对比境外收入同比 →','../explorer/?mode=change&ids='+entries.filter(r=>r.metric==='device_foreign').map(x=>x.id).join(',')))
}
init().catch(e=>fail(e))
