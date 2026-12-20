const norm=s=>String(s??'').normalize('NFKC').toUpperCase().replace(/\s/g,'').replace(/[‐‑–—]/g,'-');
const brands={'深圳迈瑞':'迈瑞','迈瑞/深圳':'迈瑞','迈瑞WATOEX-65':'迈瑞','MINDRAY':'迈瑞','上海联影':'联影','UNITEDIMAGING':'联影','通用电气':'GE','西门子医疗':'西门子','SIEMENS':'西门子','飞利浦(苏州)':'飞利浦','PHILIPS':'飞利浦','深圳开立':'开立','东软医疗':'东软','中国佳能':'佳能','北京万东医疗科技股份有限公司':'万东'};
export const key=x=>[x.region,x.buyer,x.project||x.url,String(x.lot??'').replace(/^0+(?=\d)/,'')].map(norm).join('|');
const line=x=>key(x)+'|'+norm(x.lineId||'1').replace(/^\d+-/,'');
export const categories='CT MRI PET/CT DSA 超声 LINAC DR PET/MR 监护仪 麻醉机 呼吸机 内窥镜 生化分析仪 化学发光免疫分析仪 CBCT'.split(' ');
function subtype(x){
 const item=norm(x.item);
 if(x.category==='MRI')return item.match(/\d+(?:\.\d+)?T/)?.[0];
 if(x.category==='CT')return item.match(/\d+(?:排|层)/g)?.join(' / ');
 if(x.category==='超声')return item.match(/便携|掌上|台式/)?.[0];
}
export function reconcile(rows){
 const seen=new Map(),bad=new Set(),cancelled=new Set(),intent=new Map();
 const version=x=>[x.qty,x.unitPrice,x.amount,x.modelKey,x.category,x.brandKey].join('/');
 rows=rows.map(r=>{
  const brandKey=brands[norm(r.brand)]||norm(r.brand),modelKey=norm(r.model);
  const domestic=['联影','迈瑞','新产业','东软','开立','万东','理邦','科曼','美亚光电','英美达','欧谱曼迪','上海澳华','朗视'].includes(brandKey);
  const foreign=['GE','飞利浦','西门子','瓦里安','富士','三星','佳能','奥林巴斯','德尔格'].includes(brandKey);
  return {...r,recordId:r.recordId||[line(r),r.stage,r.date,r.sha256||r.url].join('|'),
   brandKey,modelKey,subtype:subtype(r)||'未披露',brandOrigin:domestic?'境内品牌':foreign?'境外品牌':null,
   originBasis:domestic||foreign?'公告品牌 × 品牌字典 v1，非设备制造地或报关属性':null,
   institutionType:r.buyer.match(/卫生院|卫生健康委员会|卫生健康局|医院|保健院|血站/)?.[0]||null,
   revision:r.revision??1,firstSeen:r.firstSeen??null};
 });
 for(const r of rows){
  const k=key(r);
  if(['废标','撤销','更正','终止'].includes(r.stage))cancelled.add(k);
  if(r.stage==='意向'&&r.intentDate)intent.set(k,r.intentDate);
  if(r.stage!=='中标')continue;
  const prev=seen.get(line(r));
  if(prev&&version(prev)!==version(r))bad.add(k);
  if(!prev||(!prev.sha256&&r.sha256)||prev.sha256&&r.sha256&&prev.date<r.date)seen.set(line(r),r);
 }
 return rows.map(r=>{
  const k=key(r),start=r.intentDate||intent.get(k);
  const lag=r.awardDate&&start?(Date.parse(r.awardDate)-Date.parse(start))/86400000:null;
  const blocked=r.stage!=='中标'?'阶段单列':cancelled.has(k)?'撤销或更正待核':bad.has(k)?'跨版本冲突':seen.get(line(r))!==r?'重复公告':!r.sha256?'待取原件':!['新装','更新','未披露'].includes(r.mode)||/维保|租赁|软件升级|耗材|维修/.test(r.item||'')?'范围不符':!(r.qty>0&&Number.isInteger(r.qty)&&r.brandKey)?'缺明细':null;
  const exact=r.unitPrice>0&&Math.round(r.qty*r.unitPrice*100)===Math.round(r.amount*100);
  const decision=blocked||(r.bundle||r.mixedModels||!exact?r.quantityReviewed||r.mixedModels?'仅数量':r.bundle?'混包待核':'量价不符':'计入');
  return {...r,decision,qtyEligible:['计入','仅数量'].includes(decision),amountEligible:decision==='计入',aspEligible:decision==='计入',
   lineAmount:r.qty>0&&r.unitPrice>0?Math.round(r.qty*r.unitPrice*100)/100:null,
   intentDate:start||null,intentToAwardDays:!blocked&&lag>=0?lag:null};
 });
}
export const sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
export function stats(a){
 const valid=a.filter(x=>x.amountEligible),units=sum(valid,'qty'),amount=sum(valid,'amount');
 const price=[...valid].sort((x,y)=>x.unitPrice-y.unitPrice);
 const nth=n=>price.find(x=>(n-=x.qty)<0)?.unitPrice;
 const comparable=new Set(a.map(x=>x.category)).size===1&&units;
 return {台套:sum(a,'qty')||null,量价齐全台套:units||null,金额元:amount||null,
  均价元:comparable?amount/units:null,中位数元:comparable?(nth(Math.floor((units-1)/2))+nth(Math.floor(units/2)))/2:null};
}
export function concentration(a,k,n){
 if(new Set(a.map(x=>x.category)).size!==1)return null;
 const hist=new Map();
 for(const x of a)hist.set(x.brandKey,(hist.get(x.brandKey)||0)+x[k]);
 return hist.size>=n?[...hist.values()].sort((x,y)=>y-x).slice(0,n).reduce((s,v)=>s+v,0)/sum(a,k)*100:null;
}
export function monthRows(rows){
 const groups=new Map();
 for(const r of rows){
  const k=r.date.slice(0,7);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(r);
 }
 const monthly=new Map([...groups].map(([k,v])=>[k,stats(v)]));
 return [...monthly.keys()].sort().map(m=>{
  const result={公告月:m,...monthly.get(m)};
  for(const col of ['台套','金额元']){
   const back=n=>new Date(Date.UTC(+m.slice(0,4),+m.slice(-2)-1-n,1)).toISOString().slice(0,7);
   const total=(n,d=0)=>{
    const v=Array.from({length:n},(_,i)=>monthly.get(back(i+d))?.[col]);
    return v.every(Number.isFinite)?v.reduce((s,x)=>s+x,0):null;
   };
   for(const [label,n] of [['同比%',1],['YTD同比%',+m.slice(-2)]]){
    const prev=total(n,12),val=total(n);
    result[col+label]=prev&&val?(val/prev-1)*100:null;
   }
   for(const n of [3,6,12])result[col+n+'MMA']=total(n)?total(n)/n:null;
  }
  return result;
 });
}
export function exportRows(rows){
 const fields='recordId date awardDate contractDate intentDate intentToAwardDays region city county buyer grade institutionType project projectName lot lineId stage method category subtype item brand brandKey brandOrigin originBasis manufacturer agent supplier model modelKey modelNote qty unit unitPrice lineAmount amount bundle mixedModels maintenance installation services budget mode importStatus url attachmentURL attachmentStatus locator sourceType sha256 firstSeen checked revision qtyEligible amountEligible aspEligible decision priceBoundary'.split(' ');
 return rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]??null])));
}
