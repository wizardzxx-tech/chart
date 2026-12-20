import {geography} from './sales-scope.js';
export function growth(row,prev,prior=prev){
 const a=row?.million,b=prev?.million;
 if(!Number.isFinite(a)||!Number.isFinite(b))
  return {yoy:null,delta:null,state:prior&&!prev?'不可比':'缺失'};
 const nm=b<=0||a<0;
 return {yoy:nm?null:100*(a/b-1),delta:a-b,state:nm?'NM':'可比'};
}
export function ratio(amount,total){
 return Number.isFinite(amount)&&amount>=0&&Number.isFinite(total)&&total>0&&amount<=total?100*amount/total:null;
}
export function productIncome(r){
 return Number.isFinite(r.million)&&(!r.income_type||r.income_type==='product')&&
  (!r.value_basis||['net_product_sales','issuer_product_revenue','product_sales','product_family_revenue'].includes(r.value_basis));
}
const bucket=r=>[r.company_id,r.period,r.window,r.region.toLowerCase(),r.currency,r.basis,geography(r),r.fiscal_year_end].join('|');
const excluded=reason=>({share:null,reason,denominator:null,components:[]});
export function composition(rows){
 const groups=new Map(),result=new Map();
 for(const r of rows){
  if(!productIncome(r)||geography(r)==null){result.set(r,excluded('收入性质或地域待核'));continue}
  const k=bucket(r);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(r);
 }
 for(const all of groups.values()){
  const singles=['saxenda','wegovy'],bundle=all.some(x=>x.product_id==='novo-obesity-combined');
  const split=singles.every(id=>all.some(r=>r.product_id===id));
  const selected=all.filter(r=>{
   const omit=bundle&&(split?r.product_id==='novo-obesity-combined':singles.includes(r.product_id));
   if(omit)result.set(r,excluded('与合并口径重叠'));
   return !omit;
  });
  const components=selected.map(r=>r.product_id);
  const ambiguous=new Set(components).size!==selected.length||selected.some(r=>r.value_basis==='product_family_revenue'&&r.product_id!=='novo-obesity-combined');
  const denominator=ambiguous?null:selected.reduce((s,r)=>s+r.million,0);
  const reason=ambiguous?'重复或合并范围待核':selected.some(r=>r.million<0)?'含负净额，结构 NM':
    denominator<=0?'分母非正':selected.length<2?'仅覆盖一个产品':'已覆盖产品';
  for(const r of selected)result.set(r,{components,denominator,reason,share:reason==='已覆盖产品'?ratio(r.million,denominator):null});
 }
 return result;
}
