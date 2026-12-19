import data from './novo-2024.js';
const area=r=>r.region.toLowerCase();
const normalize=s=>(s||'').toLowerCase().replace(/[\s.·,，/()-]/g,'');
const novo=r=>r.company_id==='novo'&&r.currency==='DKK'&&r.basis==='reported';
export function geography(r){
 const s=normalize(r.geo_scope);
 if(novo(r)){
  if(area(r)==='world')return area(r);
  if(['us','china-region'].includes(area(r)))return /^(northamericaandinternational|usandinternational|usoperations)$/.test(s)?area(r):null;
  if(area(r)==='intl'){
   if(/^(northamericaandinternational|exnao|outsidenorthamerica)$/.test(s))return 'outside-NA';
   if(/^(usandinternational|usoperations|exus|outsideus|usoperationsandinternationaloperations)$/.test(s))return 'outside-US';
   return null;
  }
 }
 if(r.company_id==='lilly'&&(!s||s==='usoutsideus'||/^礼来产品收入/.test(s)))return 'product';
 if(r.company_id==='eisai'&&/^卫材入账的/.test(s))return 'sell-out';
 if(r.company_id==='bms'&&(['companyproductsales','usoutsideus',''].includes(s)||s.startsWith('bmsworldwideproductrevenue')))return 'issuer-product';
 return s;
}
export function aligned(r,old){
 if(!old||!['company_id','product_id','currency','window','basis','fiscal_year_end'].every(k=>r[k]===old[k])||
  area(r)!==area(old)||(r.income_type||'product')!==(old.income_type||'product')||
  (r.value_basis||'product')!==(old.value_basis||'product')&&!(r.company_id==='bms'&&[r,old].every(x=>!x.value_basis||x.value_basis==='issuer_product_revenue')))return null;
 const g=geography(r);
 if(g==null||geography(old)==null)return null;
 if(novo(r)&&r.period>='2025Q1'&&/^2024Q[1-4]$/.test(old.period)&&
   (g==='outside-US'||area(r)==='us'||area(r)==='china-region')){
  const block=data.products[r.product_id],j=data.columns.indexOf(area(r)),q=+old.period.at(-1);
  if(!block||j<0||!['quarter','ytd'].includes(old.window))return null;
  const indexes=old.window==='quarter'?[q-1]:q===4?[4]:Array.from({length:q},(_,i)=>i);
  const million=indexes.reduce((v,i)=>v+block.values[i][j],0);
  return {...old,million,geo_scope:'US and International',original:old.million,
   kind:indexes.length===1?'restated':'derived',source:data.source,sha256:data.sha256,source_id:null,
   locator:data.sheet+'!'+indexes.map(i=>String.fromCharCode(68+j)+(block.row+42*i)).join('+')};
 }
 return g===geography(old)?old:null;
}
export function rolling(source){
 const groups=new Map();
 for(const r of source.filter(r=>r.window==='quarter')){
  const key=[r.company_id,r.product_id,area(r),r.basis,r.currency].join('/');
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 return [...groups.values()].flatMap(rows=>{
  const date=r=>Number(r.period.slice(0,4))*4+Number(r.period.at(-1));
  const map=new Map();
  for(const r of rows)map.set(date(r),map.has(date(r))?null:r);
  const sum=(r,n)=>{
   const a=[n-3,n-2,n-1,n].map(i=>aligned(r,map.get(i)));
   if(a.some(x=>!x))return null;
   return {...r,window:'ttm',million:a.reduce((v,x)=>v+x.million,0),kind:'derived',
    usd:a.every(x=>x.currency==='USD'||x.fx_rate)?a.reduce((s,x)=>s+x.million/(x.fx_rate||1),0):null,
    releases:a.map(x=>x.source),source:a.map(x=>x.source).join(' | '),locator:a.map(x=>x.period+' '+x.locator).join(' + '),
    geo_scope:r.geo_scope,fx_rate:null,cer_yoy:null,reported_yoy:null};
  };
  return rows.flatMap(r=>{
   const a=sum(r,date(r));
   return a?[{...a,prior:sum(r,date(r)-4)}]:[];
  });
 });
}
