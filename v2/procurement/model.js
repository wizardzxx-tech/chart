const norm=s=>String(s??'').normalize('NFKC').toUpperCase().replace(/\s/g,'').replace(/[‐‑–—]/g,'-');
const brands={'深圳迈瑞':'迈瑞','迈瑞/深圳':'迈瑞','迈瑞WATOEX-65':'迈瑞','MINDRAY':'迈瑞','上海联影':'联影','UNITEDIMAGING':'联影','通用电气':'GE','西门子医疗':'西门子','SIEMENS':'西门子','飞利浦(苏州)':'飞利浦','PHILIPS':'飞利浦','深圳开立':'开立','东软医疗':'东软','中国佳能':'佳能','北京万东医疗科技股份有限公司':'万东'};
Object.assign(brands,{'上海.上海西门子医疗器械有限公司':'西门子','GEHEALTHCARE':'GE','联影/上海':'联影','南京迈瑞':'迈瑞','美亚':'美亚光电','通用电气GE':'GE','SIUI':'汕超','西门子医疗系统':'西门子','SIEMENSHEALTHINEERS':'西门子','CANON':'佳能','富士胶片':'富士','FUJIFILM':'富士','SAMSUNG':'三星','OLYMPUS':'奥林巴斯','VARIAN':'瓦里安','ELEKTA':'医科达','深圳新产业':'新产业','SONOSCAPE':'开立','NEUSOFT':'东软'});
const id=s=>norm(s).replace(/[【〔]/g,'[').replace(/[】〕]/g,']');
const lot=s=>id(s).replace(/^(?:第|合同包|采购包|标包|包件|包|标段)[:：]?/,'').replace(/(标段|包)$/,'').replace(/^0+(?=\d)/,'')||'未列包号';
const address=x=>x.url?.split('#')[0].replace(/^http:/,'https:')||x.sha256;
const project=x=>[id(x.region),id(x.project)||address(x),id(x.round)].join('|');
export const key=x=>project(x)+'|'+lot(x.lot);
const number=x=>id(x.lineId||'1').replace(/^(\d+)-(?=\d+$)/,(_,n)=>lot(n)===lot(x.lot)?'':_).replace(/^0+(?=\d)/,'');
const line=x=>key(x)+'|'+number(x);
const clean=s=>norm(s).replace(/[()·、，,-]/g,'').replace(/^[\u4e00-\u9fff]{2,3}省/,'');
const gap=(a,b)=>a&&b&&Date.parse(b)>=Date.parse(a)?(Date.parse(b)-Date.parse(a))/86400000:null;
const cents=x=>Math.round(x*100);
export const categories='CT MRI PET/CT DSA 超声 LINAC DR PET/MR 监护仪 麻醉机 呼吸机 内窥镜 生化分析仪 化学发光免疫分析仪 CBCT'.split(' ');
function subtype(x){
 const t=norm(x.item),match=re=>t.match(re)?.[0];
 switch(x.category){
  case 'MRI':return match(/\d+(?:\.\d+)?T/);
  case 'CT':return t.match(/\d+(?:排|层)|双源|光子计数|能谱/g)?.join(' / ');
  case '超声':return [match(/便携|掌上|台式|推车式/),match(/心脏|妇产|全身|腹部/),match(/高端|常规/)].filter(Boolean).join(' / ');
  case 'DSA':return match(/单板|双板|单平面|双平面/);
  case '内窥镜':return /主机|处理器|处理装置/.test(t)?'主机':/系统/.test(t)?'系统':/条|支|根/.test(x.unit)||/胃镜|肠镜|电子内窥镜/.test(t)?'镜体':null;
  case '监护仪':return match(/中央|中心|重症|普通|多参数|胎儿|转运|除颤|麻醉/);
 }
}
export function reconcile(input){
 const seen=new Map(),bad=new Set(),cancelled=new Map(),dates=new Map(),lots=new Map(),peers=new Map();
 const version=x=>[x.qty,x.unitPrice,x.amount,x.modelKey,x.category,x.brandKey].join('/');
 const rows=input.map(r=>{
  const brandKey=brands[norm(r.brand)]||norm(r.brand),modelKey=norm(r.model);
  const domestic=['联影','迈瑞','新产业','东软','开立','万东','理邦','科曼','美亚光电','英美达','欧谱曼迪','上海澳华','朗视'].includes(brandKey);
  const foreign=['GE','飞利浦','西门子','瓦里安','富士','三星','佳能','奥林巴斯','德尔格','医科达'].includes(brandKey);
  const noticeId=r.platformId||address(r),noticeVersionId=noticeId+'@'+(r.sha256||r.date);
  return {...r,recordId:r.recordId||[r.region,r.buyer,r.project||r.url,String(r.lot??'').replace(/^0+(?=\d)/,'')].map(norm).join('|')+'|'+[number(r),r.stage,r.date,r.sha256||r.url].join('|'),
   noticeId,noticeVersionId,projectId:project(r),packageId:key(r),detailId:line(r),buyerKey:clean(r.buyer),
   brandKey,modelKey,subtype:subtype(r)||'未披露',brandOrigin:domestic?'境内品牌':foreign?'境外品牌':null,
   originBasis:domestic||foreign?'公告品牌 × 品牌字典 v2，非制造地或采购资格':null,
   institutionType:r.buyer.match(/卫生院|卫生健康委员会|卫生健康局|医院|保健院|血站/)?.[0]||null,
   revision:r.revision??1,firstSeen:r.firstSeen??null};
 });
 for(const r of rows){
  const k=key(r);
  if(['废标','撤销','更正','终止','流标'].includes(r.stage))cancelled.set(k,r);
  if(!dates.has(k))dates.set(k,{});
  for(const f of ['intentDate','tenderDate','contractDate'])if(r[f])dates.get(k)[f]=r[f];
  if(r.stage!=='中标')continue;
  const prev=seen.get(line(r));
  if(prev&&version(prev)!==version(r))bad.add(k);
  const score=x=>4*!!x.sha256+2*!!x.lineId+!!x.verifiedLine;
  if(!prev||score(r)>score(prev))seen.set(line(r),r);
 }
 for(const r of seen.values()){
  const k=key(r),v=version(r);
  if(!lots.has(k))lots.set(k,[]);
  lots.get(k).push(r);
  for(const p of peers.get(v)||[]){
   if(cancelled.has(p.packageId)||cancelled.has(k)||p.packageId===k||Math.abs(Date.parse(p.date)-Date.parse(r.date))>7*86400000)continue;
   if(p.projectId===r.projectId&&p.noticeId===r.noticeId&&lot(p.lot)!==lot(r.lot))continue;
   if(p.buyerKey===r.buyerKey||p.sha256&&p.sha256===r.sha256||p.projectName&&clean(p.projectName)===clean(r.projectName)){
    p.suspect=r.recordId;r.suspect=p.recordId;
   }
  }
  if(!peers.has(v))peers.set(v,[]);
  peers.get(v).push(r);
 }
 const packages=new Map();
 for(const [k,items] of lots){
  const total=cents(items[0].amount),mixed=items.length>1||items.some(x=>x.bundle);
  let subtotal=0,complete=true;
  for(const x of items){
   const calculated=cents(x.qty*x.unitPrice);
   if(cents(x.amount)!==total||x.reportedLineAmount!=null&&cents(x.reportedLineAmount)!==calculated)bad.add(k);
   if(x.unitPrice>0&&Number.isInteger(x.qty)&&x.qty>0&&!x.mixedModels&&(!mixed||x.verifiedLine))subtotal+=calculated;
   else complete=false;
  }
  if(mixed&&subtotal>total)bad.add(k);
  packages.set(k,{mixed,residual:total>0&&subtotal?(total-subtotal)/100:null,balanced:complete&&total>0&&total===subtotal&&!bad.has(k)});
 }
 return rows.map(r=>{
  const k=key(r),d=dates.get(k),winner=seen.get(line(r)),pkg=packages.get(k)||{};
  const blocked=r.stage!=='中标'?'阶段单列':cancelled.has(k)?'撤销或更正待核':bad.has(k)?'跨版本冲突':winner!==r?'重复公告':r.suspect?'疑似转载待核':!r.sha256?'待取原件':!['新装','更新','未披露'].includes(r.mode)||/维保|租赁|软件升级|耗材|维修/.test(r.item||'')?'范围不符':!(r.qty>0&&Number.isInteger(r.qty)&&r.brandKey)?'缺明细':null;
  const partial=!!pkg.mixed&&r.verifiedLine&&r.reportedLineAmount>0&&pkg.residual>0&&r.unitPrice>0;
  const eligible=!!(!blocked&&!r.mixedModels&&(pkg.balanced||partial));
  const qtyEligible=!!(eligible||!blocked&&(r.quantityReviewed||r.mixedModels));
  const evidenceLevel=eligible?pkg.balanced?pkg.mixed?'B':'A':'C':qtyEligible?'D':'E';
  const decision=blocked||(eligible?'计入':qtyEligible?'仅数量':r.bundle?'混包待核':'量价不符');
  const exclusionReason=eligible?null:decision==='仅数量'?r.mixedModels?'配置混合':'未核完整分项金额':decision;
  return {...r,decision,evidenceLevel,qtyEligible,quantityEligible:qtyEligible,quantity:r.qty,exclusionReason,
   amountEligible:eligible,aspEligible:eligible,duplicateOf:decision==='重复公告'?winner.recordId:null,
   packageAmount:r.stage==='中标'?r.amount:null,lineAmount:eligible?cents(r.qty*r.unitPrice)/100:null,
   priceSource:eligible?r.reportedLineAmount?'原文单价及分项金额':'原文单价 × 数量与整包勾稽':null,
   packageReconciled:!!pkg.balanced,packageResidual:pkg.residual??null,allocationMethod:eligible?'直接计项，不分摊':'不分摊',
   ...d,intentToAwardDays:!blocked?gap(d.intentDate,r.awardDate):null,tenderToAwardDays:!blocked?gap(d.tenderDate,r.awardDate):null,
   awardToContractDays:!blocked?gap(r.awardDate,d.contractDate):null};
 });
}
export const sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
export function stats(a){
 const valid=a.filter(x=>x.amountEligible),units=sum(valid,'qty'),amount=sum(valid,'lineAmount');
 const price=[...valid].sort((x,y)=>x.unitPrice-y.unitPrice);
 const nth=n=>price.find(x=>(n-=x.qty)<0)?.unitPrice;
 const comparable=new Set(valid.map(x=>[x.category,x.subtype,x.subtype==='未披露'?x.modelKey:''].join('|'))).size===1&&units;
 return {台套:sum(a,'qty')||null,量价齐全台套:units||null,金额元:amount||null,
  P25元:comparable?nth(Math.ceil(units*.25)-1):null,P75元:comparable?nth(Math.ceil(units*.75)-1):null,均价元:comparable?amount/units:null,中位数元:comparable?(nth(Math.floor((units-1)/2))+nth(Math.floor(units/2)))/2:null};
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
   result[col+'YTD']=total(+m.slice(-2));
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
 const fields='recordId projectId packageId noticeId noticeVersionId listingPlatform detailId duplicateOf suspect buyerKey reviewNote lineReview tenderDate tenderToAwardDays awardToContractDays parentCompany manufacturePlace date awardDate contractDate intentDate intentToAwardDays region city county buyer grade institutionType project projectName lot lineId stage method category subtype item brand brandKey brandOrigin originBasis manufacturer agent supplier model modelKey modelNote qty unit unitPrice lineAmount reportedLineAmount packageAmount quantity quantityEligible evidenceLevel priceSource packageReconciled packageResidual allocationMethod exclusionReason amount bundle mixedModels maintenance installation services budget mode importStatus url attachmentURL attachmentStatus locator sourceType sha256 firstSeen checked revision qtyEligible amountEligible aspEligible decision priceBoundary'.split(' ');
 return rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]??null])));
}
