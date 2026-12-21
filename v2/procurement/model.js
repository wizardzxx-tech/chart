const norm=s=>String(s??'').normalize('NFKC').toUpperCase().replace(/\s/g,'').replace(/[‐‑–—]/g,'-');
const brands={'深圳迈瑞':'迈瑞','迈瑞/深圳':'迈瑞','迈瑞WATOEX-65':'迈瑞','MINDRAY':'迈瑞','上海联影':'联影','UNITEDIMAGING':'联影','通用电气':'GE','西门子医疗':'西门子','SIEMENS':'西门子','飞利浦(苏州)':'飞利浦','PHILIPS':'飞利浦','深圳开立':'开立','东软医疗':'东软','中国佳能':'佳能','北京万东医疗科技股份有限公司':'万东'};
Object.assign(brands,{'上海.上海西门子医疗器械有限公司':'西门子','GEHEALTHCARE':'GE','联影/上海':'联影','南京迈瑞':'迈瑞','美亚':'美亚光电','通用电气GE':'GE','SIUI':'汕超','西门子医疗系统':'西门子','SIEMENSHEALTHINEERS':'西门子','CANON':'佳能','富士胶片':'富士','FUJIFILM':'富士','SAMSUNG':'三星','OLYMPUS':'奥林巴斯','VARIAN':'瓦里安','ELEKTA':'医科达','深圳新产业':'新产业','SONOSCAPE':'开立','NEUSOFT':'东软'});
const aliases={
 '迈瑞':['迈瑞生物','深圳迈瑞生物','深圳迈瑞生物医疗电子股份有限公司','迈瑞/深圳迈瑞生物电子股份有限公司','迈瑞MINDRAY','MINDRAY迈瑞'],
 '万东':['万东医疗','北京万东'],'德尔格':['上海德尔格'],'开立':['开立生物','深圳开立生物医疗科技股份有限公司'],
 '飞利浦':['飞利浦医疗(苏州)有限公司'],'西门子':['西门子(深圳)磁共振有限公司'],'东软':['东软医疗系统股份有限公司'],
 'GE':['通用电气医疗','GE医疗','GE(通用电气)','航卫通用电气(GE)'],'富士':['FUJIFILM(富士)'],
 '科曼':['深圳科曼','科曼医疗','科曼(COMEN)'],'理邦':['深圳理邦','理邦仪器'],'上海澳华':['澳华'],
 '富士索诺声':['索诺声','SONOSITE','FUJIFILMSONOSITE'],'史托斯':['KARLSTORZ','STORZ','卡尔史托斯'],
 '汕超':['SIUI(汕头彩超)','SIUI汕头超声','汕头超声(SIUI)'],'飞依诺':['VINNO'],'安科':['ANKE'],
 '迈柯唯':['MAQUET'],'科瑞康':['深圳科瑞康'],'科华':['上海科华'],'谊安':['AEONMED'],
 '安保':['深圳安保','安保医疗'],'中旗':['武汉中旗','武汉中旗生物医疗电子有限公司'],'朗润':['朗润医疗'],
 '大为':['大为医疗'],'久心':['久心医疗'],'宽腾':['宽腾(KUANTENG)品牌'],'有方':['有方医疗'],'视新':['珠海视新']
};
for(const [k,list] of Object.entries(aliases))for(const v of list)brands[norm(v)]=k;
const references={
 '富士索诺声':'https://www.sonosite.com/regional-office/united-states',
 '史托斯':'https://www.karlstorz.com/cn/zh/our-company.htm','汕超':'https://www.siui.com/ax0/a/lianxiwomen/',
 '飞依诺':'https://vinno.com/product-ultrasound/vinno-r750.html','安科':'https://anke.com/cn/about',
 '科瑞康':'https://cn.creative-sz.com/product.html','科华':'https://www.skhb.com/cn/product/newdetail_1849.html',
 '谊安':'https://www.heyerglobal.com/','迈柯唯':'https://www.getinge.com/dam/hospital/documents/english/servo-air-v4-en-non_us.pdf#page=3',
 '珠海普利德':'https://www.120shop.cn/b3299'
};
const local=new Set('联影 迈瑞 新产业 东软 开立 万东 理邦 科曼 美亚光电 英美达 欧谱曼迪 上海澳华 朗视 汕超 飞依诺 安科 谊安 科瑞康 科华 祥生 亚辉龙 安图 安保 中旗 迪瑞 朗润 宝莱特 视新 久心 有方 深圳市莱康宁 安健科技 赛诺威盛 珠海普利德'.split(' '));
const overseas=new Set('GE 飞利浦 西门子 瓦里安 富士 三星 佳能 奥林巴斯 德尔格 医科达 史托斯 富士索诺声 迈柯唯 罗氏 PENTAX 狼牌'.split(' '));
function identify(r){
 const b=norm(r.brand),m=norm(r.model),t=norm(r.item);
 let k=brands[b]||b,model=m,source=references[k],manufacturer=r.manufacturer||null,parent=r.parentCompany||null;
 if(k==='富士'&&r.category==='超声'&&/^(SONOSITE|M-?TURBO$|EDGEII$)/.test(m))k='富士索诺声';
 if(k==='富士索诺声'){
  model=m.replace(/^SONOSITE(?=.)/,'').replace(/^MTURBO$/,'M-TURBO');
  source=model==='M-TURBO'?'https://www.sonosite.com/support/userdocs/M-Turbo_UG_SCH_P08164-09B_e.pdf#page=2':model==='EDGEII'?'https://www.sonosite.com/cn/products/sonosite-edge-ii':references[k];
  parent??='FUJIFILM';if(model==='M-TURBO')manufacturer??='FUJIFILM SonoSite, Inc.';
 }
 if(k==='飞依诺')model=m.replace(/^VINNO(?=R\d)/,'');
 if(k==='迈柯唯')parent??='Getinge';
 if(k==='普利德'&&r.category==='DR'&&/^PLD(5900[A-D]|6500[A-G])$/.test(m)){k='珠海普利德';source=references[k]}
 const origin=local.has(k)?'境内品牌':overseas.has(k)?'境外品牌':null;
 const sub=subtype(r)||(k==='富士索诺声'&&model==='M-TURBO'?'便携式':'未披露');
 return {brandKey:k,modelKey:model,subtype:sub,brandOrigin:origin,manufacturer,parentCompany:parent,
  raw_brand:r.brand,canonical_brand:k,brand_origin:origin,raw_model:r.model,canonical_model:model,parent_company:parent,
  manufacturing_origin:r.manufacturePlace||null,device_category:r.category,device_subcategory:sub,
  classification_source:[r.url,source].filter(Boolean).join(' | '),classification_confidence:!origin?'归属待核':source?'品牌资料与公告':'公告及品牌字典',
  originBasis:origin?'品牌归属，不代表制造地或采购资格':null};
}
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
export const categories='CT MRI PET/CT DSA 超声 LINAC DR PET/MR 监护仪 麻醉机 呼吸机 内窥镜 生化分析仪 化学发光免疫分析仪 CBCT 除颤仪 凝血分析仪 血球分析仪 检验流水线'.split(' ');
function subtype(x){
 const t=norm(x.item),match=re=>t.match(re)?.[0];
 switch(x.category){
  case 'MRI':return match(/\d+(?:\.\d+)?T/);
  case 'CT':return t.match(/\d+(?:排|层)|双源|光子计数|能谱/g)?.join(' / ');
  case '超声':return [match(/便携|掌上|台式|推车|手持|床旁/)?.replace(/^(便携|掌上|推车|手持)$/,"$1式"),match(/心脏|心血管|妇产|妇科|全身|腹部|肌骨|儿科|血管|术中|生殖|专科/),match(/超高端|超高档|高档|高端|常规/)].filter(Boolean).join(' / ');
  case 'DSA':return match(/单板|双板|单平面|双平面|单臂|双臂/);
  case '除颤仪':return /自动体外|AED|体外自动/.test(t)?'AED':match(/除颤监护|监护除颤|手动/);
  case '呼吸机':return [match(/新生儿|小儿|成人|婴幼儿/),match(/有创带无创|无创|有创|高频|转运/)].filter(Boolean).join(' / ');
  case 'DR':return match(/移动|悬吊|双板|单板|立柱/);
  case '内窥镜':return /配件|附件|镜头/.test(t)?'配件':/主机|处理器|处理装置/.test(t)?'主机':/系统/.test(t)?'系统':/条|支|根/.test(x.unit)||/胃镜|肠镜|电子内窥镜/.test(t)?'镜体':null;
  case '监护仪':return match(/中央|中心|重症|普通|多参数|胎儿|转运|除颤|麻醉/);
 }
}
export function reconcile(input){
 const seen=new Map(),bad=new Set(),cancelled=new Map(),dates=new Map(),lots=new Map(),peers=new Map();
 const version=x=>[x.qty,x.unitPrice,x.amount,x.modelKey,x.category,x.brandKey].join('/');
 const rows=input.map(r=>{
  const noticeId=r.platformId||address(r),noticeVersionId=noticeId+'@'+(r.sha256||r.date);
  return {...r,recordId:r.recordId||[r.region,r.buyer,r.project||r.url,String(r.lot??'').replace(/^0+(?=\d)/,'')].map(norm).join('|')+'|'+[number(r),r.stage,r.date,r.sha256||r.url].join('|'),
   noticeId,noticeVersionId,projectId:project(r),packageId:key(r),detailId:line(r),buyerKey:clean(r.buyer),
   ...identify(r),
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
  // Only named, source-checked out-of-sample rows may close a lot. Never infer the gap.
  const proofs=items.filter(r=>r.companionLines);
  if(proofs.length>1)bad.add(k);
  for(const r of proofs){
   if(!r.verifiedLine||!r.lineReview||!r.bundle||!r.sha256||!Array.isArray(r.companionLines)){bad.add(k);continue}
   for(const [label,n,price] of r.companionLines){
    if(!label||!(n>0&&Number.isInteger(n)&&price>0&&Number.isFinite(price)))bad.add(k);
    else subtotal+=cents(n*price);
   }
  }
  for(const x of items){
   const calculated=cents(x.qty*x.unitPrice);
   if(x.derivedUnit&&!(x.reportedLineAmount>0&&x.rawQty&&x.reviewNote))bad.add(k);
   if(cents(x.amount)!==total||x.reportedLineAmount!=null&&cents(x.reportedLineAmount)!==calculated)bad.add(k);
   if(x.unitPrice>0&&Number.isInteger(x.qty)&&x.qty>0&&!x.mixedModels&&(!mixed||x.verifiedLine))subtotal+=calculated;
   else complete=false;
  }
  if(proofs.length&&(!complete||subtotal!==total))bad.add(k);
  if(mixed&&subtotal>total)bad.add(k);
  packages.set(k,{mixed,residual:total>0&&subtotal?(total-subtotal)/100:null,balanced:complete&&total>0&&total===subtotal&&!bad.has(k)});
 }
 return rows.map(r=>{
  const k=key(r),d=dates.get(k),winner=seen.get(line(r)),pkg=packages.get(k)||{};
  const blocked=r.holdForReview?'补充说明待核':r.stage!=='中标'?'阶段单列':cancelled.has(k)?'撤销或更正待核':bad.has(k)?'跨版本冲突':winner!==r?'重复公告':r.suspect?'疑似转载待核':!r.sha256?'待取原件':!['新装','更新','未披露'].includes(r.mode)||/维保|租赁|软件升级|耗材|维修/.test(r.item||'')?'范围不符':!(r.qty>0&&Number.isInteger(r.qty)&&r.brandKey)?'缺明细':null;
  const partial=!!pkg.mixed&&r.verifiedLine&&r.reportedLineAmount>0&&pkg.residual>0&&r.unitPrice>0;
  const eligible=!!(!blocked&&!r.mixedModels&&(pkg.balanced||partial));
  const qtyEligible=!!(eligible||!blocked&&(r.quantityReviewed||r.mixedModels));
  const evidenceLevel=eligible?pkg.balanced?pkg.mixed?'B':'A':'C':qtyEligible?'D':'E';
  const decision=blocked||(eligible?'计入':qtyEligible?'仅数量':r.bundle?'混包待核':'量价不符');
  const exclusionReason=eligible?null:decision==='仅数量'?r.mixedModels?'配置混合':'未核完整分项金额':decision;
  return {...r,companionEvidence:r.companionLines?JSON.stringify(r.companionLines):null,decision,evidenceLevel,qtyEligible,quantityEligible:qtyEligible,quantity:r.qty,exclusionReason,
   amountEligible:eligible,aspEligible:eligible,duplicateOf:decision==='重复公告'?winner.recordId:null,
   packageAmount:r.stage==='中标'?r.amount:null,lineAmount:eligible?cents(r.qty*r.unitPrice)/100:null,
   priceSource:eligible?r.derivedUnit?'补充说明分项总价 ÷ 数量（推导）':r.reportedLineAmount?'原文单价及分项金额':'原文单价 × 数量与整包勾稽':null,
   packageReconciled:!!pkg.balanced,packageResidual:pkg.residual??null,allocationMethod:eligible?'直接计项，不分摊':'不分摊',
   ...d,intentToAwardDays:!blocked?gap(d.intentDate,r.awardDate):null,tenderToAwardDays:!blocked?gap(d.tenderDate,r.awardDate):null,
   awardToContractDays:!blocked?gap(r.awardDate,d.contractDate):null};
 });
}
export const sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
export const exactModel=x=>!!x.modelKey&&!/系列|详见|等$|未披露|混合|多种/.test(x.modelKey)&&!x.mixedModels;
export function stats(a){
 const valid=a.filter(x=>x.amountEligible),units=sum(valid,'qty'),amount=sum(valid,'lineAmount');
 const price=[...valid].sort((x,y)=>x.unitPrice-y.unitPrice);
 const nth=n=>price.find(x=>(n-=x.qty)<0)?.unitPrice;
 const comparable=new Set(valid.map(x=>[x.category,x.subtype,x.subtype==='未披露'?x.brandKey+'|'+x.modelKey:''].join('|'))).size===1&&units&&valid.every(x=>x.subtype!=='未披露'||exactModel(x));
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
 const fields='recordId projectId packageId noticeId noticeVersionId listingPlatform detailId duplicateOf suspect buyerKey reviewNote lineReview tenderDate tenderToAwardDays awardToContractDays parentCompany manufacturePlace date awardDate contractDate intentDate intentToAwardDays region city county buyer grade institutionType project projectName lot lineId stage method category subtype item brand brandKey brandOrigin originBasis manufacturer agent supplier model modelKey modelNote qty unit unitPrice lineAmount reportedLineAmount packageAmount quantity quantityEligible evidenceLevel priceSource packageReconciled packageResidual allocationMethod exclusionReason amount bundle mixedModels maintenance installation services budget mode importStatus url attachmentURL attachmentStatus locator sourceType sha256 firstSeen checked revision qtyEligible amountEligible aspEligible decision priceBoundary raw_brand canonical_brand parent_company brand_origin manufacturing_origin raw_model canonical_model device_category device_subcategory classification_source classification_confidence rawQty rawUnitPrice rawItem derivedUnit companionEvidence'.split(' ');
 return rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]??null])));
}
const buckets=(a,key)=>{
 const map=new Map();
 for(const r of a){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k).push(r)}
 return map;
};
export function selection(data,filters){
 const base=data.filter(x=>Object.entries(filters).every(([k,v])=>!v||k==='brandKey'||(k==='from'?x.date.slice(0,7)>=v:k==='to'?x.date.slice(0,7)<=v:x[k]===v)));
 return {base,selected:base.filter(x=>!filters.brandKey||x.brandKey===filters.brandKey)};
}
export function pricePanel(rows){
 const q=rows.filter(x=>x.qtyEligible),p=q.filter(x=>x.aspEligible).sort((a,b)=>a.unitPrice-b.unitPrice);
 const n=sum(p,'qty'),all=sum(q,'qty'),money=sum(p,'lineAmount');
 const at=i=>p.find(x=>(i-=x.qty)<0)?.unitPrice;
 const asp=(m,k)=>k?m/k:null;
 const out={明细:p.length,可核台套:all||null,有价台套:n||null,覆盖率:all?n/all:null,金额元:money||null,综合成交均价元:asp(money,n),
  可比均价元:stats(q).均价元,P25元:n?at(Math.ceil(n/4)-1):null,中位数元:n?(at(Math.floor((n-1)/2))+at(Math.floor(n/2)))/2:null,P75元:n?at(Math.ceil(n*.75)-1):null};
 const leave=[];
 for(const [kind,k] of [['标包',x=>x.packageId],['省份',x=>x.region]]){
  const parts=[...buckets(p,k)].map(([name,a])=>({类型:kind,对象:name,台套:sum(a,'qty'),金额元:sum(a,'lineAmount')}));
  for(const f of ['台套','金额元']){
   parts.sort((x,y)=>y[f]-x[f]);
   for(const i of [1,3])out[kind+'前'+i+f+'占比']=parts.length>=i?sum(parts.slice(0,i),f)/(f==='台套'?n:money):null;
  }
  for(const x of parts)leave.push({...x,台套占比:x.台套/n,金额占比:x.金额元/money,剔除后台套:n-x.台套||null,剔除后均价元:asp(money-x.金额元,n-x.台套)});
 }
 return {out,leave};
}
const spec=r=>r.subtype==='未披露'?null:r.category+'|'+r.subtype;
const model=r=>exactModel(r)?r.category+'|'+r.brandKey+'|'+r.modelKey:null;
export function paired(rows){
 const q=rows.filter(r=>r.qtyEligible),all=buckets(q,x=>x.date.slice(0,7)),out=[];
 for(const m of [...all.keys()].sort()){
  const prev=all.get((+m.slice(0,4)-1)+m.slice(4));
  if(!prev)continue;
  const now=all.get(m);
  for(const [name,k] of [['全样本',()=>1],['同省',r=>r.region],['同来源',r=>r.url?.split('/')[2]],['同规格',spec],['同型号',model],['同省同型号',r=>model(r)&&r.region+'|'+model(r)]]){
   const filter=priced=>{
    const a=now.filter(r=>!priced||r.aspEligible),b=prev.filter(r=>!priced||r.aspEligible);
    const l=new Set(a.map(k)),r=new Set(b.map(k));
    const keep=x=>k(x)&&l.has(k(x))&&r.has(k(x));
    return [a.filter(keep),b.filter(keep)];
   };
   const [a,b]=filter(false),[p,t]=filter(true);
   if(!a.length)continue;
   const rate=(x,y)=>x&&y?(x/y-1)*100:null;
   const n=sum(p,'qty'),z=sum(t,'qty'),v=sum(p,'lineAmount'),w=sum(t,'lineAmount');
   let within=null,mix=null;
   if(n&&z&&name!=='全样本'){
    const prior=buckets(t,k);
    const baseline=sum(p.map(x=>{const h=prior.get(k(x));return {v:x.qty*sum(h,'lineAmount')/sum(h,'qty')}}),'v')/n;
    within=v/n-baseline;mix=baseline-w/z;
   }
   out.push({月份:m,范围:name,上年台套:sum(b,'qty'),本年台套:sum(a,'qty'),'台套同比%':rate(sum(a,'qty'),sum(b,'qty')),上年有价:z||null,本年有价:n||null,'金额同比%':rate(v,w),'样本均价同比%':rate(v/n,w/z),组内价差元:within,权重变化元:mix});
  }
 }
 return out;
}
