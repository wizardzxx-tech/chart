// node scripts/validators/commercial.mjs <built site root> [audit directory]
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2],'v2'),dest=process.argv[3];
const {buildIndex,compare,ledger,measures,periods,points,regionOf,select,status,axis}=await import(pathToFileURL(root+'/drugs/trade-model.js'));
const read=k=>JSON.parse(readFileSync(root+'/'+k+'.json','utf8'));
const table=k=>{
 const file=x=>read('innovative-drugs/data/'+x),data=file(k);
 return data.records||data.parts.flatMap(p=>file(p.slice(0,-5)).records)
};
const dates=read('drugs/launches'),sales=table('product_sales'),index=buildIndex(sales);
const sources=new Map(table('sources').map(r=>[r.id,r.url])),products=table('products'),ids=products.map(p=>p.id);
const regions=[...new Set(sales.map(regionOf))],currencies=['',...new Set(sales.map(x=>x.currency))];
const catalog=read('catalog/data'),tickers=read('drugs/index').tickers,books={};
for(const [id,t] of Object.entries(tickers))for(const c of currencies){
 const fs=catalog.filter(x=>x.ticker===t&&x.metric==='revenue'&&x.basis==='Q'&&x.currency===c&&x.unit===c+' 原币');
 if(fs.length===1)books[id+'|'+c]=ledger(read('catalog/series/'+fs[0].topic),fs[0].id)
}
for(const r of sales){
 assert(ids.includes(r.product_id)&&sources.get(r.source_id)?.startsWith('http'),r.id);
 assert(Object.hasOwn(periods,r.window)&&Number.isInteger(axis(r.period,r.window)),r.id);
}
for(const [id,d] of Object.entries(dates)){
 assert(ids.includes(id));
 if(d.us)assert(/^\d{4}Q[1-4]$/.test(d.us)&&d.source.startsWith('https://'),id)
}
const defaults={launch:true,region:'world',window:'quarter',currency:''};
const focus=ids=>compare(ids.map(id=>select(index,dates,id,defaults)),defaults,books);
const [k,b,e,d]=focus(['keytruda','opdivo','enhertu','dupixent']);
for(const [item,x,value] of [[k,0,4],[b,0,5],[e,20,1086],[d,13,918]]){
 const series=points(item.rows,defaults,'销售额');
 assert.equal(series.y.findIndex(Number.isFinite),x);assert.equal(series.y[x],value)
}
assert.equal(b.rows.find(r=>r.r.period==='2023Q1')['同比增量'],2202-1923);
assert(!b.rows.some(r=>r.x<0));assert.equal(index.get('opdivo').sales.find(r=>r.period==='2014Q3').million,1);
assert.equal(status(k,measures[4])[0],'denominator');
assert.equal(status(focus(['mounjaro','zepbound'])[0],measures[4])[0],'ok');
assert.equal(status(focus(['mounjaro','zepbound','trulicity'])[0],measures[3])[0],'denominator');
assert.equal(select(new Map(),dates,'opdivo',defaults).code,'launch_only');
assert(!e.rows.some(r=>r.r.income_type==='copromotion'));
const stats={},pairs={},overview=[['分析','品牌ID','产品','原始记录','可用销售记录','美国上市','全球首发','财报首销','全球单季首条','全球单季末条','缺失季度（上市或最早记录至末条）',...measures,'限制','上市依据']];
const labels={ok:'正常',launch_only:'有上市依据但无销售',no_sales:'无销售记录',region:'地区不符',period:'期间不符',currency:'币种不符',excluded:'口径排除',conflict:'重复冲突',no_launch:'缺上市依据',denominator:'分母或结构不适用',base:'缺同比基期'};
function count(obj,key,n=1){obj[key]=(obj[key]||0)+n}
for(const launch of [true,false])for(const region of regions)for(const window of Object.keys(periods))for(const currency of currencies){
 const o={launch,region,window,currency},selected=ids.map(id=>select(index,dates,id,o));
 const active=selected.filter(s=>s.rows.length);
 for(const item of selected){
  const view=item.rows.length?compare([item],o,books)[0]:item;
  const states=measures.map(m=>status(view,m));
  for(const [i,[code]]of states.entries()){
   assert(labels[code]);count(stats,code);
   if(code!=='ok')continue;
   const metric=measures[i];
   for(const c of new Set(view.rows.map(x=>x.r.currency))){
    const sub=view.rows.filter(x=>x.r.currency===c),s=points(sub,o,metric);
    assert(s.x.length&&s.y.every(y=>y===null||Number.isFinite(y)));
    if(!currency&&region==='world'&&window==='quarter')assert.equal(s.x[0],launch?0:axis(sub[0].r.period,window))
   }
  }
  if(!currency&&region==='world'&&window==='quarter'){
   const id=item.id,info=dates[id],v=index.get(id),qs=v?.sales.filter(x=>x.window==='quarter'&&regionOf(x)==='world')||[];
   const missing=qs.length?points(qs.map(r=>({x:axis(r.period,window),r,s:r.million})),{launch:false},'s').x.filter(i=>!qs.some(r=>axis(r.period,window)===i)):[];
   if(qs.length&&info?.us)for(let i=axis(info.us,window);i<axis(qs[0].period,window);i++)missing.push(i);
   overview.push([launch?'上市爬坡':'自然季度',id,products.find(p=>p.id===id).name,v?.all.length||0,v?.sales.length||0,info?.us,info?.global_first,info?.first_report,qs[0]?.period,qs.at(-1)?.period,missing.sort((a,b)=>a-b).map(n=>Math.floor(n/4)+'Q'+(n%4+1)).join(' '),...states.map(([c])=>labels[c]),item.reason||info?.reason||info?.scope,info?.source])
  }
 }
 // Paired denominators require two eligible series. Test all such pairs, even across currencies.
 for(let i=0;i<active.length;i++)for(const other of active.slice(i+1)){
  const pair=compare([active[i],other],o,books);
  for(const m of measures){
   const n=pair.filter(x=>status(x,m)[0]==='ok').length;
   count(pairs,m+' · '+n);
   if(m===measures[3]&&n)for(const row of pair[0].rows.filter(x=>x.total>0)){
    const other=pair[1].rows.find(x=>x.r.period===row.r.period);
    assert.equal(row.r.currency,other.r.currency);assert.equal(row.r.company_id,other.r.company_id);
    assert(Math.abs(row[m]+other[m]-100)<1e-8)
   }
  }
 }
}
const checks={products:ids.length,withSales:index.size,usDates:Object.values(dates).filter(r=>r.us).length,regions,currencies,stats,labels,pairs};
console.log(JSON.stringify(checks));
if(dest){
 const csv=overview.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
 writeFileSync(dest+'/coverage.csv','\ufeff'+csv);
 writeFileSync(dest+'/checks.json',JSON.stringify(checks,null,2))
}

import './novo.mjs';

// Only the assembled ledger includes the historical backfills and supersessions.
const {priceScenarios,reconcile:reconcile64}=await import(pathToFileURL(root+'/procurement/model.js'));
const sensitivity64=priceScenarios(reconcile64(read('medical-devices/purchases')),{基期:'2025-01 至 2025-11',期间:'2026-01 至 2026-11'});
assert.deepEqual(sensitivity64.totals.map(r=>r['全品牌L%']?.toFixed(2)),['-21.93','-17.76','-17.52','-16.60','-17.62','-18.69','-15.51',undefined]);
assert.equal(sensitivity64.totals[5]['GE指数L%'].toFixed(2),'-27.38');
assert.equal(sensitivity64.totals[7].分母元,null);
for(const r of sensitivity64.totals){
 const base64=sensitivity64.items.filter(x=>x.情景===r.情景&&x.日期.startsWith('2025')&&x.匹配==='计入指数');
 assert(Math.abs(base64.reduce((s,x)=>s+x.金额元,0)-(r.分母元||0))<1e-4);
}
