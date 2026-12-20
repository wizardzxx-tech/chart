import {growth,ratio} from './sales-calcs.js';
import {aligned,geography} from './sales-scope.js';
// Sales eligibility, time alignment and denominator checks shared with the coverage audit.
export const measures=['销售额','同比 %','同比增量','两产品结构 %','公司收入贡献 %'];
export const periods={quarter:'单季度',annual:'年度',year:'财年',half:'半年度',half_fiscal:'财年上半年',ytd:'年内累计'};
export const regionOf=r=>r.region.toLowerCase();
export const direct=r=>r.basis==='reported'&&(!r.income_type||r.income_type==='product')&&
 !['alliance_revenue','royalty','licensing'].includes(r.value_basis)&&Number.isFinite(r.million);
export function approved(rows){
 const groups=new Map();
 for(const r of rows.filter(direct)){
  const key=[r.product_id,regionOf(r),r.window,r.period,r.currency].join('|');
  groups.set(key,groups.has(key)?null:r)
 }
 return [...groups.values()].filter(Boolean)
}
export function buildIndex(rows){
 const index=new Map();
 for(const r of rows){
  if(!index.has(r.product_id))index.set(r.product_id,{all:[],sales:[]});
  index.get(r.product_id).all.push(r)
 }
 for(const v of index.values())v.sales=approved(v.all).sort((a,b)=>a.period.localeCompare(b.period));
 return index
}
export function axis(period,window){
 const y=Number(period.slice(0,4));
 if(window==='quarter'||window==='ytd'){
  const q=period.match(/^\d{4}Q([1-4])$/)?.[1]||Number(period.slice(-2))/3;
  return y*4+Number(q)-1
 }
 return y
}
export function tick(n,o){
 if(o.launch)return 'Q'+n;
 if(['quarter','ytd'].includes(o.window))return Math.floor(n/4)+'Q'+(n%4+1);
 return n+({year:'FY',half:'H1',half_fiscal:'H1'}[o.window]||'')
}
export function scope(rows,o){
 return rows.filter(r=>regionOf(r)===o.region&&r.window===o.window&&(!o.currency||r.currency===o.currency))
}
export function select(index,dates,id,o){
 const {all=[],sales=[]}=index.get(id)||{},date=dates[id],start=date?.us;
 const reject=(code,reason)=>({id,code,reason,rows:[]});
 if(!all.length)return reject(start?'launch_only':'no_sales',start?'上市季已核，尚无销售记录':'无销售记录');
 if(o.launch&&o.window!=='quarter')return reject('period','上市爬坡仅支持单季度');
 if(o.launch&&!['us','world'].includes(o.region))return reject('region','美国上市季仅用于美国或全球销售');
 const regional=all.filter(r=>regionOf(r)===o.region);
 if(!regional.length)return reject('region','缺少该地区记录，可选 '+[...new Set(all.map(regionOf))].join(' / '));
 const dated=regional.filter(r=>r.window===o.window);
 if(!dated.length)return reject('period','该地区仅有 '+[...new Set(regional.map(r=>periods[r.window]))].join(' / '));
 const raw=scope(dated,o);
 if(!raw.length)return reject('currency','当前范围仅有 '+[...new Set(dated.map(r=>r.currency))].join(' / '));
 const candidates=scope(sales,o);
 if(!candidates.length)return reject(raw.some(direct)?'conflict':'excluded',raw.some(direct)?'同一期间存在多条披露，暂不合并':'仅有衍生、调整、合作或混合口径，无直接披露的产品销售');
 if(o.launch&&!start)return reject('no_launch',date?.reason||'美国商业上市季待核');
 const rows=candidates.filter(r=>!o.launch||r.period>=start);
 if(!rows.length)return reject('launch_only','上市后无当前口径销售记录');
 return {id,rows,start,code:'ok'}
}
export function ledger(part,id){
 const out={};
 for(const [d,v,,i] of part.series[id]){
  if(!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(d)||!(v>0)||!part.sources[i])continue;
  const k=d.slice(0,4)+'Q'+Number(d.slice(5,7))/3;
  out[k]=Object.hasOwn(out,k)?null:[v/1e6,part.sources[i]]
 }
 return out
}
const group=r=>[r.company_id,r.currency,regionOf(r),r.window].join('|');
const bundle=r=>r.value_basis==='product_family_revenue'||r.product_id==='novo-obesity-combined'||/combined in-market/i.test(r.geo_scope);
export function compare(items,o,ledgers={}){
 const all=items.flatMap(x=>x.rows);
 const structure=items.length===2&&items.every(x=>x.rows.length)&&new Set(items.map(x=>x.id)).size===2&&
  new Set(all.map(group)).size===1&&!all.some(bundle);
 const pairs=new Map(),base=new Map();
 for(const r of all){
  base.set([r.product_id,group(r),r.period].join('|'),r);
  if(structure){
   const other=pairs.get(r.period);
   pairs.set(r.period,other?(other.million>=0&&r.million>=0&&geography(r)!=null&&geography(other)===geography(r)&&r.fiscal_year_end===other.fiscal_year_end?[other.million+r.million,other,r]:null):r)
  }
 }
 return items.map(item=>{
  const rows=item.rows.map(r=>{
   const yearAgo=String(Number(r.period.slice(0,4))-1)+r.period.slice(4);
   const prior=base.get([item.id,group(r),yearAgo].join('|'));
   const prev=aligned(r,prior);
   const pair=pairs.get(r.period),total=pair?.[0];
   const [revenue,proof]=o.region==='world'&&o.window==='quarter'&&!bundle(r)?
    ledgers[r.company_id+'|'+r.currency]?.[r.period]||[]:[];
   const change=growth(r,prev,prior);
   return {r,prev,state:change.state,baseKind:prev?(prev.kind||"reported"):prior?"incomparable":"missing",revenue,proof,total,other:total>0?(pair[1]===r?pair[2]:pair[1]):null,
    x:axis(r.period,r.window)-(o.launch?axis(item.start,'quarter'):0),
    '销售额':r.million,'同比 %':change.yoy,
    '同比增量':change.delta,'两产品结构 %':ratio(r.million,total),
    '公司收入贡献 %':ratio(r.million,revenue)}
  });
  return {...item,rows,structure}
 })
}
export function status(item,measure){
 if(item.code!=='ok')return [item.code,item.reason];
 if(item.rows.some(r=>Number.isFinite(r[measure])))return ['ok',''];
 if(measure===measures[3])return ['denominator',item.structure?'无同期可用合计或存在负净额':'结构需恰好两个同披露方、同币种的独立产品，且有同期销售'];
 if(measure===measures[4])return ['denominator','缺少同币种、同季公司合并收入或产品不能归属单一公司，仅支持全球单季度'];
 return ['base',measure===measures[1]?'缺少大于零的同口径上年同期销售':'缺少同口径上年同期销售']
}
export function points(rows,o,measure){
 const map=new Map(rows.map(x=>[x.x,x]));
 if(map.size!==rows.length)throw Error('重复期间，请核查披露范围');
 const x=[],y=[],customdata=[];
 for(let k=o.launch?0:Math.min(...map.keys());k<=Math.max(...map.keys());k++){
  const pt=map.get(k);
  x.push(k);y.push(pt?.[measure]??null);customdata.push(pt?.r.period||'未披露')
 }
 return {x,y,customdata}
}
