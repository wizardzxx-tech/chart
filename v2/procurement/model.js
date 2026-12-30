import {forms,directed} from './evidence.js';
const formBook=new Map(forms.map(d=>[d.canonical_brand+'|'+d.canonical_model,d]));
const pinned=new Set(directed);
export const catalogued=r=>!!(r.catalog_url?.startsWith('https://')&&/^[a-f0-9]{64}$/.test(r.catalog_sha256)&&
 r.catalog_page>0&&Number.isFinite(Date.parse(r.catalog_captured))&&r.catalog_notice_hash===r.sha256&&!!r.sha256);
export const marketSource=r=>!targeted(r)&&!r.source_shadow;
const norm=s=>String(s??'').normalize('NFKC').toUpperCase().replace(/[⻜⻔⻢⻓]/g,c=>({'⻜':'飞','⻔':'门','⻢':'马','⻓':'长'})[c]).replace(/\s/g,'').replace(/[‐‑–—−﹣]/g,'-');
const brands={'深圳迈瑞':'迈瑞','迈瑞/深圳':'迈瑞','迈瑞WATOEX-65':'迈瑞','MINDRAY':'迈瑞','上海联影':'联影','UNITEDIMAGING':'联影','通用电气':'GE','西门子医疗':'西门子','SIEMENS':'西门子','飞利浦(苏州)':'飞利浦','PHILIPS':'飞利浦','深圳开立':'开立','东软医疗':'东软','中国佳能':'佳能','北京万东医疗科技股份有限公司':'万东'};
Object.assign(brands,{'上海.上海西门子医疗器械有限公司':'西门子','GEHEALTHCARE':'GE','联影/上海':'联影','南京迈瑞':'迈瑞','美亚':'美亚光电','通用电气GE':'GE','SIUI':'汕超','西门子医疗系统':'西门子','SIEMENSHEALTHINEERS':'西门子','CANON':'佳能','富士胶片':'富士','FUJIFILM':'富士','SAMSUNG':'三星','OLYMPUS':'奥林巴斯','VARIAN':'瓦里安','ELEKTA':'医科达','深圳新产业':'新产业','SONOSCAPE':'开立','NEUSOFT':'东软'});
const aliases={
 '迈瑞':['迈瑞生物','深圳迈瑞生物','深圳迈瑞生物医疗电子股份有限公司','迈瑞/深圳迈瑞生物电子股份有限公司','迈瑞MINDRAY','MINDRAY迈瑞'],
 '万东':['万东医疗','北京万东'],'德尔格':['上海德尔格'],'开立':['开立生物','深圳开立生物医疗科技股份有限公司'],
 '飞利浦':['飞利浦医疗(苏州)有限公司','飞利浦/苏州'],'西门子':['西门子(深圳)磁共振有限公司'],'东软':['东软医疗系统股份有限公司'],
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
Object.assign(references,{
 "普美康": "https://static.cninfo.com.cn/finalpage/2026-04-25/1225185114.PDF#page=167",
 "MSD": "https://www.mesoscale.com/~/media/files/manuals/meso-quickplex-sq-120mm-user-guide.pdf#page=6",
 "西安大医": "https://www.ccgp.gov.cn/cggg/dfgg/zbgg/202604/t20260410_26389099.htm",
 "赛诺联合": "https://www.sinounion.com/newsinfo/10919728.html",
 "中科福晴": "https://www.ustcfq.cn/",
 "盈纬达": "https://www.envistaco.com.cn/",
 "微创踪影": "https://www.microport.com.cn/news/xinwendongtai/1775.html",
 "宽腾": "https://www.kuanteng.com/",
 "大为": "https://www.daweimedical.com/",
 "国药新光": "https://guoyaoxinguang.com/",
 "锐珂": "https://www.carestream.com/zh/cn/newsandevents/news-releases/2026/carestream-health-completes-separation-into-two-companies-to-accelerate-growth",
 "普博": "https://www.prunusmedical.com/",
 "华声": "https://www.wisonic.com/",
 "蓝影": "https://lanmage.com/Concerning/index.aspx",
 "珠海普利德": "https://hbj.yueyang.gov.cn/uploadfiles/202604/2026043015083066408.pdf#page=76",
 "沃迩夫": "https://richard-wolf.cn/%E5%9B%BD%E4%BA%A7%E5%8C%96%E4%BA%A7%E5%93%81",
 "时空候": "https://ybj.fujian.gov.cn/ztzl/yxcg/xxgkl/202507/W020250722598199070661.pdf#page=17",
 "桐庐斯科": "https://obs.gcy.zfcg.gxzf.gov.cn/guangxi-gov-open-doc/1024FPA/10005531140/16705e63-9b19-42a0-aff0-42106f22a31-1767945857281.pdf#page=1",
 "艾瑞康": "https://ggzyjyzx.tl.gov.cn/tlsggzy/AttachStorage/27dd4ae6-40f3-48a1-a264-f970043cd92a/%E4%B8%AD%E5%B0%8F%E4%BC%81%E4%B8%9A%E5%A3%B0%E6%98%8E%E5%87%BD.pdf#page=6",
 "迈克": "https://www.csrc.gov.cn/csrc/c100090/c1519649/1519649/files/%E7%94%B3%E6%8A%A5%E4%BC%9A%E8%AE%A1%E5%B8%88%E5%85%B3%E4%BA%8E%E5%8F%91%E8%A1%8C%E6%B3%A8%E5%86%8C%E7%8E%AF%E8%8A%82%E5%8F%8D%E9%A6%88%E6%84%8F%E8%A7%81%E8%90%BD%E5%AE%9E%E5%87%BD%E4%B9%8B%E5%9B%9E%E5%A4%8D%EF%BC%88%E4%BA%8C%E8%BD%AE%EF%BC%89.pdf#page=71",
 "中元汇吉": "https://m.12371.gov.cn/content/2025-04/28/content_490017.html",
 "优利特": "https://mdx.gov.cn/info/1421/50664.htm",
 "海信智能": "https://www.sdxc.gov.cn/sy/jrywsy/202609/t20260927_18158721.htm",
 "斯百瑞": "https://gxt.hunan.gov.cn/gxt/ztzl/zzgdzt/zzgdkqy/202408/t20240826_33439053.html",
 "融昕": "https://mpa.hunan.gov.cn/mpa/zcgg/202404/t20240409_33713545.html",
 "瑞迈特": "https://xxcx.yjj.beijing.gov.cn/eportal/ui?exampleId=5affdee4113f49df8f7e9d0b063d1ece&pageId=723916",
 "好克": "https://obs.gcy.zfcg.gxzf.gov.cn/guangxi-gov-open-doc/1024FPA/10005455353/e2c1c6ca-6e10-442f-8445-1c32a2b1c5f-1770884469598.pdf#page=1",
 "优亿": "https://ggzy.qingdao.gov.cn/c/TradeDetals-ZtbShow/154320-5070-1-2-0/130b7029-5cf7-41df-8159-2ebfc37677b3-B03CE5B6FC1D2D3C2D5FCEBC39AA2406.html",
 "沈阳沈大": "https://www.ccgp.gov.cn/cggg/dfgg/zbgg/202311/t20231101_20992098.htm",
 "万东百胜": "https://obs.gcy.zfcg.gxzf.gov.cn/guangxi-gov-open-doc/1024FPA/459900/10007931703/20261/e0a74b31-5269-4ecd-b414-d3d137a0180b.pdf#page=1",
 "百胜": "https://www.esaote.com/esaote-group/who-we-are/at-a-glance/"
});
Object.assign(brands,{'上海联影医疗科技股份有限公司':'联影','上海联影医疗科技股份有限公司/中国':'联影','联影(常州)医疗科技有限公司':'联影','普美康(江苏)':'普美康',PRIMEDIC:'普美康','百胜医疗':'百胜','中元汇吉生物':'中元汇吉','浙江优亿':'优亿'});
for(const k of '西安大医 赛诺联合 中科福晴 微创踪影 宽腾 大为 国药新光 普博 华声 蓝影 时空候 桐庐斯科 艾瑞康 迈克 中元汇吉 优利特 海信智能 斯百瑞 融昕 瑞迈特 好克 优亿 沈阳沈大 万东百胜'.split(' '))local.add(k);
for(const k of '普美康 百胜 盈纬达 锐珂 沃迩夫'.split(' '))overseas.add(k);
// Corrections are scoped to the reviewed brand, category, award and exact raw token.
const orion = new Map([['UCT0RIONPRO','uCT Orion Pro'],['UCT0RIONPLUS','uCT Orion Plus']]);
const orionSource='https://www.united-imaging.com/-/media/uih/pdf/investor/20260618en/summary-of-shanghai-united-imaging-healthcare-co-ltd-2025-annual-report.pdf#page=41';

// Read the line item, never neighbouring items, project titles or award prices.
const exclusions=/(?:不包括|不包含|不含|不配备|不配置|不带|无须|无需)(?:任何|配套|另购)?(?:主机|探头|维保|软件|工作站|设备|附件|配件|耗材|维修)(?:[、及和与](?:主机|探头|维保|软件|工作站|设备|附件|配件|耗材|维修))*/g;
export function attributes(r){
 const raw=norm(r.item),excluded=raw.match(exclusions)||[];
 const partsOnly=/仅(?:采购|含)?(?:配件|附件|探头|耗材)|配件专用|^(?:配件|附件)$/.test(raw)||excluded.some(s=>/主机|设备/.test(s));
 const omit=raw.replace(exclusions,'');
 const negated=omit.match(/(?:并非|不是|非|不支持|不具备)(?:便携|手提|手持|掌上|移动|台式|推车|有创|无创|侵入|全自动|高端|高档|床旁|心脏|血管|全身|术中|妇产|腹部|肌骨|介入)式?/g)||[];
 let t=omit;
 for(const word of negated)t=t.replace(word,'');
 const denied=word=>negated.some(x=>x.includes(word));
 const limits=[...excluded,...negated];
 const invasive=/非侵入/.test(omit)||/无创|无侵入/.test(t),positive=/有创|侵入式/.test(t.replace(/无侵入式/g,''));
 const out={excluded_terms:limits.join(' / ')||null,parts_only:partsOnly,
  mobility:denied('移动')?'非移动式':/移动/.test(t)?'移动式':null,
  invasiveness:invasive&&positive?'有创及无创':invasive?'无创':positive?'有创':null,
  automation:denied('全自动')?'非全自动':t.match(/全自动|半自动/)?.[0]||null};
 if(r.category!=='超声')return {out,t};
 const negative=denied('便携')||denied('手提');
 const form=t.match(/掌上|手持|推车|台式|便携|手提/)?.[0];
 const affirmative=['便携','手提','掌上','手持'].includes(form);
 const conflict=negative&&affirmative;
 out.form_factor=conflict?'未知':form==='台式'?form:form==='手提'?'便携式':form?form+'式':negative?'非便携式（具体形态待核）':'未知';
 out.portable_flag=conflict?null:negative||form==='台式'||form==='推车'?false:affirmative?true:null;
 out.application_type=[...new Set(t.match(/心血管|心脏|妇产|妇科|全身|腹部|肌骨|儿科|血管|介入|术中|床旁|生殖|专科/g))].join(' / ')||'未知';
 out.product_tier=t.match(/超高端|超高档|高档|高端|中端|常规/)?.[0]||'未知';
 out.classification_confidence=conflict?'形态冲突待核':'品名明示，未辨识项留空或标未知';
 return {out,t};
}
// Optional matched-price sensitivity only. Never pass these projections to demand/shares.
export function withTargetedPrices(rows){
 return rows.flatMap(r=>r.model_sample_amount>0&&r.model_sample_eligible?
  [{...r,lineAmount:r.model_sample_amount,aspEligible:true}]:r.aspEligible?[r]:[]);
}
const targeted=r=>/定向|按品牌|按型号|单项核验补录/.test(r.collection_method)||r.collection_origin==='targeted'||
 (pinned.has(r.sha256)&&!catalogued(r));

function identify(r){
 const b=norm(r.brand),m=norm(r.model),t=norm(r.item);
 let k=brands[b]||b,model=m,source=references[k],manufacturer=r.manufacturer||null,parent=r.parentCompany||null;
 if(k==='福晴医疗'&&m==='CLIMBER035'){k='中科福晴';source=references[k]}
 if(k==='普美康'&&r.date>='2024-01-01'&&r.date<='2026-12-21')parent??='鱼跃医疗（集团）';
 if(k==='百胜'&&r.date>'2026-10-09'&&r.date<='2026-12-21'){
  parent??='美的集团（间接控制）'; source+=' | https://static.cninfo.com.cn/finalpage/2026-10-10/1225598567.PDF#page=1';
 }
 if(k==='普利德'&&m==='PLD5600'&&r.category==='DR'){k='珠海普利德';source=references[k]}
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
 const ocr=k==='联影'&&r.category==='CT'&&r.project==='HBCZ-2518051420-254292'&&orion.get(m);
 if(ocr)model=norm(ocr);
 const {out,t:scope}=attributes(r);
 const entry=r.category==='超声'&&!r.mixedModels&&!out.parts_only&&formBook.get(k+'|'+model);
 if(entry){
  out.form_source=entry.source_url;out.form_locator=entry.source_locator;
  out.form_source_date=entry.source_date;
  const clash=out.classification_confidence==='形态冲突待核'||out.portable_flag!=null&&out.portable_flag!==entry.portable_flag;
  if(clash){
   out.form_factor='未知';out.portable_flag=null;out.classification_confidence='公告与型号证据冲突，待核';
  }else if(out.portable_flag==null){
   out.portable_flag=entry.portable_flag;out.form_factor=entry.form_factor;
   out.classification_confidence=entry.review_status;
  }
 }
 const sub=r.category==='超声'?(out.form_factor==='未知'?'未披露':out.form_factor):subtype(r,scope)||'未披露';
 return {brandKey:k,modelKey:model,subtype:sub,brandOrigin:origin,manufacturer,parentCompany:parent,
  raw_brand:r.brand,canonical_brand:k,brand_origin:origin,raw_model:r.model,canonical_model:ocr||model,
  modelMethod:ocr?'型号目录受控纠错':m!==model?'品牌别名规则':'字符规范化',modelSource:ocr?orionSource:r.url,
  modelReview:ocr?'已核公告与年报，注册型号待核':'按原公告',modelConfidence:ocr?'高 · 商业型号':'未独立核注册型号', parent_company:parent,
  manufacturing_origin:r.manufacturePlace||null,device_category:r.category,device_subcategory:sub,
  classification_source:[r.url,source,out.form_source].filter(Boolean).join(' | '),classification_confidence:!origin?'归属待核':source?'品牌资料与公告':'公告及品牌字典',
  ...out,collection_method:r.collection_method||"历史样本（采集方式未标）",
  originBasis:origin?'品牌来源地，不代表当期控制人、制造地或采购资格':null};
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
export const categories='CT MRI PET/CT DSA 超声 LINAC DR PET/MR 监护仪 麻醉机 呼吸机 内窥镜 生化分析仪 化学发光免疫分析仪 CBCT 除颤仪 凝血分析仪 血球分析仪 检验流水线 科研检测设备 用途待核 工业检测设备 兽用设备 教学与模拟设备'.split(' ');
function subtype(x,t){
 const match=re=>t.match(re)?.[0];
 switch(x.category){
  case 'MRI':return match(/\d+(?:\.\d+)?T/);
  case 'CT':return t.match(/\d+(?:排|层)|双源|光子计数|能谱/g)?.join(' / ');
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
 const rows=input.map(raw=>{
  let r=raw;
  if(/QUICKPLEX|多因子.*(?:发光|检测)/i.test(norm(raw.item)+norm(raw.model))){
   r={...raw,category:'科研检测设备',rawCategory:raw.rawCategory||raw.category,purpose:raw.purpose||'科研检测设备',technology:raw.technology||'多因子检测平台'};
  }else if(/分析仪|检验流水线/.test(raw.category)){
   r={...raw,technology:raw.category,purpose:raw.purpose||(/医院|卫生|血站|保健院|医疗|健康|监狱|残疾人联合会/.test(raw.buyer)?'临床诊断设备':'用途待核')};
   if(r.purpose!=='临床诊断设备')r={...r,rawCategory:raw.category,category:r.purpose,holdForReview:true};
  }
  const noticeId=r.platformId||address(r),noticeVersionId=noticeId+'@'+(r.sha256||r.date);
  return {...r,recordId:r.recordId||[r.region,r.buyer,r.project||r.url,String(r.lot??'').replace(/^0+(?=\d)/,'')].map(norm).join('|')+'|'+[number(r),r.stage,r.date,r.sha256||r.url].join('|'),
   noticeId,noticeVersionId,projectId:project(r),packageId:key(r),detailId:line(r),buyerKey:clean(r.buyer),
   ...identify(r),
   institutionType:r.buyer.match(/卫生院|卫生健康委员会|卫生健康局|医院|保健院|血站/)?.[0]||null,
   revision:r.revision??1,firstSeen:r.firstSeen??null};
 });
 // A replacement changes the evidence used to balance a lot, not the lot's identity.
 // Separate old prices only when both notices explicitly point at each other.
 const balanceId=r=>r.replacedByNotice?key(r)+'@'+r.noticeVersionId:key(r);
 // A directionally selected row cannot balance or invalidate a regular lot.
 // Preserve it in the detail export even when it has stronger source material.
 const knownTargets=new Set(rows.filter(targeted).map(r=>r.sha256).filter(Boolean));
 for(const r of rows)if(knownTargets.has(r.sha256)&&!catalogued(r))r.collection_origin='targeted';
 const regular=new Set(rows.filter(r=>r.stage==='中标'&&!targeted(r)).map(key));
 const score=x=>8*!!x.sha256+4*!!x.verifiedLine+2*!!x.lineId+Number(!!x.locator);
 const stable=x=>[x.noticeVersionId,x.recordId,x.url,x.locator,x.firstSeen,JSON.stringify(x)].join('|');
 const ordered=rows.slice().sort((a,b)=>Number(targeted(a))-Number(targeted(b))||score(b)-score(a)||stable(a).localeCompare(stable(b)));
 const ledger=new Map(),supplements=new Map();
 const safety=new Map(),holds=new Set();
 for(const r of ordered){
  const id=line(r);
  if(!ledger.has(id))ledger.set(id,[]);
  ledger.get(id).push([r.recordId,r.noticeVersionId,r.collection_method,r.url]);
  r.source_shadow=targeted(r)&&regular.has(key(r));
  r.collection_origin=targeted(r)?'targeted':catalogued(r)?'catalog':'legacy';
  // Attach corroborating price/configuration references without importing a price into a regular lot.
  if(r.source_shadow&&r.stage==='中标'&&r.sha256&&r.verifiedLine&&!r.awardStatus&&!r.holdForReview&&!r.reviewBlocker){
   const fact=id+'|'+version(r);
   if(!supplements.has(fact))supplements.set(fact,[]);
   supplements.get(fact).push([r.url,r.sha256,r.locator,r.configurationReviewed?r.configuration_source:null]);
  }
  if(!targeted(r)&&r.stage==='中标'&&(r.holdForReview||r.reviewBlocker))holds.add(id+'|'+version(r));
  if(r.awardStatus&&/撤销|废标|解约|解除|已替换|取消/.test(r.awardStatus)&&
     (!safety.has(key(r))||safety.get(key(r))==='原结果已替换'))safety.set(key(r),r.awardStatus);
 }
 const replacements=new Map(ordered.filter(r=>r.originalNoticeURL&&r.awardStatus==='更正后有效').map(r=>[key(r),r]));
 for(const r of ordered){
  const next=replacements.get(key(r));
  if(next&&r.stage==='中标'&&r.awardStatus==='原结果已替换'&&r.url===next.originalNoticeURL&&r.sha256===next.originalNoticeSha256&&
     r.correctionURL===next.url&&r.correctionSha256===next.sha256&&r.revisedSupplier===next.supplier&&r.revisedPackageAmount===next.amount){
   r.replacedByNotice=next.noticeVersionId;
  }
  const k=balanceId(r);
  if(['废标','撤销','更正','终止','流标','解约','合同解除'].includes(r.stage))cancelled.set(k,r);
  if(r.source_shadow)continue;
  if(!dates.has(k))dates.set(k,{});
  for(const f of ['intentDate','tenderDate','contractDate'])if(r[f]&&!dates.get(k)[f])dates.get(k)[f]=r[f];
  if(r.stage!=='中标')continue;
  const prev=seen.get(k+"|"+number(r));
  if(prev&&version(prev)!==version(r))bad.add(k);

  if(!prev||score(r)>score(prev))seen.set(k+"|"+number(r),r);
 }
 for(const r of seen.values()){
  const k=balanceId(r),v=version(r);
  if(!lots.has(k))lots.set(k,[]);
  lots.get(k).push(r);
  if(r.replacedByNotice)continue;
  for(const p of peers.get(v)||[]){
   if(targeted(p)!==targeted(r))continue;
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
  const k=balanceId(r),d=dates.get(k),winner=seen.get(k+"|"+number(r)),pkg=packages.get(k)||{};
  const protectedStatus=safety.get(key(r));
  const invalid=(/^(原结果已|合同已解除)/.test(r.awardStatus))?r.awardStatus:r.stage!=='中标'?'阶段单列':
   protectedStatus&&!(protectedStatus==='原结果已替换'&&r.awardStatus==='更正后有效'&&r.originalNoticeURL&&r.originalNoticeSha256)?protectedStatus:
   r.source_shadow?(winner?'重复公告':'定向补充，未入常规包'):cancelled.has(k)?'撤销或更正待核':bad.has(k)?'跨版本冲突':winner!==r?'重复公告':r.suspect?'疑似转载待核':!r.sha256?'待取原件':r.parts_only||!['新装','更新','未披露'].includes(r.mode)||/维保|租赁|软件升级|耗材|维修/.test(norm(r.item).replace(exclusions,''))?'范围不符':!(r.qty>0&&Number.isInteger(r.qty)&&r.brandKey)?'缺明细':null;
  const relationPending=r.reviewBlocker==='project_relation';
  const blocked=invalid||(targeted(r)?'定向样本，默认统计排除':null)||(relationPending?'跨月关系待核':r.holdForReview||holds.has(line(r)+'|'+version(r))?'补充说明待核':null);
  const partial=!!pkg.mixed&&r.verifiedLine&&r.reportedLineAmount>0&&pkg.residual>0&&r.unitPrice>0;
  const priced=!!(!invalid&&!r.mixedModels&&(pkg.balanced||partial));
  const eligible=!blocked&&priced;
  const modelOnly=targeted(r)&&priced&&!relationPending&&!r.holdForReview&&exactModel(r);
  if(r.contract_id&&(r.qty!==r.contract_qty||r.unitPrice!==r.contract_unit_price||r.amount!==r.contract_amount||
   !r.contract_id.startsWith(r.project)||r.amount<r.qty*r.unitPrice))throw Error('合同与中标记录需重新核实');
  // A candidate must clear every other gate, including a fully reconciled price scope.
  const candidate=relationPending&&r.holdForReview===true&&r.category==='MRI'&&priced&&pkg.balanced&&r.verifiedLine===true&&
   r.priceScopeVerified===true&&exactModel(r)&&!r.awardStatus&&!!r.url&&!!r.locator;
  const candidateAmount=candidate?cents(r.qty*r.unitPrice)/100:null;
  const qtyEligible=!!(eligible||!blocked&&(r.quantityReviewed||r.mixedModels));
  const evidenceLevel=eligible?pkg.balanced?pkg.mixed?'B':'A':'C':qtyEligible?'D':'E';
  const decision=blocked||(eligible?'计入':qtyEligible?'仅数量':r.bundle?'混包待核':'量价不符');
  const exclusionReason=eligible?null:decision==='仅数量'?r.mixedModels?'配置混合':'未核完整分项金额':decision;
  return {...r,supplemental_evidence:eligible&&supplements.has(line(r)+'|'+version(r))?JSON.stringify(supplements.get(line(r)+'|'+version(r))):null,source_ledger:JSON.stringify(ledger.get(line(r))),relationPending,candidateAmount,rawPriceVerified:priced,companionEvidence:r.companionLines?JSON.stringify(r.companionLines):null,decision,evidenceLevel,qtyEligible,quantityEligible:qtyEligible,quantity:r.qty,exclusionReason,
   amountEligible:eligible,aspEligible:eligible,duplicateOf:decision==='重复公告'?winner.recordId:null,
   ...configuration(r,eligible||modelOnly),model_sample_eligible:eligible||modelOnly,
   model_sample_amount:modelOnly?cents(r.qty*r.unitPrice)/100:null,
   contract_residual:r.contract_id?cents(r.contract_amount-r.contract_qty*r.contract_unit_price)/100:null,
   packageAmount:r.stage==='中标'?r.amount:null,lineAmount:eligible?cents(r.qty*r.unitPrice)/100:null,
   priceSource:eligible?r.derivedUnit?'补充说明分项总价 ÷ 数量（推导）':r.reportedLineAmount?'原文单价及分项金额':'原文单价 × 数量与整包勾稽':null,
   packageReconciled:!!pkg.balanced,packageResidual:pkg.residual??null,allocationMethod:eligible?'直接计项，不分摊':'不分摊',
   ...d,intentToAwardDays:!blocked?gap(d.intentDate,r.awardDate):null,tenderToAwardDays:!blocked?gap(d.tenderDate,r.awardDate):null,
   awardToContractDays:!blocked?gap(r.awardDate,d.contractDate):null};
 });
}
export const sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
// Grades describe comparable scope, never the evidenceLevel of an award amount.
function configuration(r,eligible){
 if(r.category!=='超声')return {};
 const reviewed=r.configuration_source&&r.configuration_version&&r.configurationReviewed===true;
 const complete=reviewed&&Number.isInteger(r.probe_count)&&r.probe_count>=0&&r.warranty_years>=0&&['probe_count','probe_models','software_modules','warranty_years','service_scope','price_scope'].every(k=>r[k]!=null&&!/^(?:未知|未披露|不详|待核|N\/A)?$/i.test(String(r[k]).trim()));
 let grade='C';
 if(!eligible||!exactModel(r)||r.price_comparability==='E')grade='E';
 else if(reviewed&&r.price_comparability==='D')grade='D';
 else if(complete&&['A','B'].includes(r.price_comparability))grade=r.price_comparability;
 return {base_model:r.modelKey,commercial_model:r.model,cart_or_portable:r.form_factor,
  configuration_source:r.configuration_source||r.url,configuration_confidence:reviewed?'已核配置依据':'公告型号，配置待核',price_comparability:grade};
}
export const exactModel=x=>!!x.modelKey&&!/系列|详见|等$|未披露|混合|多种/.test(x.modelKey)&&!x.mixedModels;
export function stats(a){
 const valid=a.filter(x=>x.amountEligible),units=sum(valid,'qty'),amount=sum(valid,'lineAmount');
 const price=[...valid].sort((x,y)=>x.unitPrice-y.unitPrice);
 const nth=n=>price.find(x=>(n-=x.qty)<0)?.unitPrice;
 const unique=fn=>units&&valid.every(x=>fn(x)&&fn(x)===fn(valid[0]))?amount/units:null;
 const mean=unique(r=>r.category);
 const sameForm=unique(r=>r.form_factor&&r.form_factor!=='未知'&&r.form_factor);
 const sameSpec=unique(spec),sameModel=unique(model),strict=unique(configKey);
 return {台套:sum(a.filter(x=>x.qtyEligible),'qty')||null,量价齐全台套:units||null,金额元:amount||null,
  综合成交均价元:mean,同形态样本均价元:sameForm,同技术规格样本均价元:sameSpec,同品牌同型号均价元:sameModel,
  严格同配置均价元:strict,均价元:strict,
  P25元:mean?nth(Math.ceil(units*.25)-1):null,P75元:mean?nth(Math.ceil(units*.75)-1):null,
  中位数元:mean?(nth(Math.floor((units-1)/2))+nth(Math.floor(units/2)))/2:null};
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
 const fields='recordId projectId packageId noticeId noticeVersionId listingPlatform detailId duplicateOf suspect buyerKey reviewNote lineReview tenderDate tenderToAwardDays awardToContractDays parentCompany manufacturePlace date awardDate contractDate intentDate intentToAwardDays region city county buyer grade institutionType project projectName lot lineId stage method category subtype item brand brandKey brandOrigin originBasis manufacturer agent supplier model modelKey modelNote qty unit unitPrice lineAmount reportedLineAmount packageAmount quantity quantityEligible evidenceLevel priceSource packageReconciled packageResidual allocationMethod exclusionReason amount bundle mixedModels maintenance installation services budget mode importStatus url attachmentURL attachmentStatus locator sourceType sha256 firstSeen checked revision qtyEligible amountEligible aspEligible decision priceBoundary raw_brand canonical_brand parent_company brand_origin manufacturing_origin raw_model canonical_model device_category device_subcategory classification_source classification_confidence rawQty rawUnitPrice rawItem derivedUnit companionEvidence attachmentSha256 rawCategory purpose technology purposeSource awardStatus rawModel correctionReason correctionDate correctionURL correctionSha256 revisedSupplier revisedPackageAmount relatedProject riskLinks originalNoticeDate originalNoticeURL originalNoticeSha256 replacedByNotice reviewBlocker relationPending priceScopeVerified rawPriceVerified candidateAmount modelMethod modelSource modelReview modelConfidence base_model commercial_model configuration_version application_type cart_or_portable probe_count probe_models probe_types software_modules workstation warranty_years maintenance_included installation_included trade_in bundle_components configuration_source configuration_confidence price_comparability tenderURL tenderSha256 pauseURL resumeURL previousNotice previousSha256 form_factor portable_flag product_tier excluded_terms parts_only mobility invasiveness automation collection_method model_sample_eligible model_sample_amount contract_id contract_notice_date contract_source contract_pdf contract_qty contract_unit_price contract_amount contract_residual warranty_min_years contract_note sha256_scope source_excerpt price_scope service_scope catalog_url catalog_sha256 catalog_page catalog_section catalog_captured collection_origin source_shadow source_ledger supplemental_evidence form_source form_source_date form_locator added_version change_type contract_ref contract_price configuration_pages pdf_sha256 config_candidates accessories install_training oem_service trade_in bulk_buy host_price'.split(' ');
 return rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]??null])));
}
const buckets=(a,key)=>{
 const map=new Map();
 for(const r of a){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k).push(r)}
 return map;
};
export function selection(data,filters){
 const base=data.filter(x=>Object.entries(filters).every(([k,v])=>!v||k==='brandKey'||(k==='from'?x.date.slice(0,7)>=v:k==='to'?x.date.slice(0,7)<=v:k==='application_type'?x[k]?.split(' / ').includes(v):k==='portable_flag'?String(x[k])===v:x[k]===v)));
 return {base,selected:base.filter(x=>!filters.brandKey||x.brandKey===filters.brandKey)};
}
export function pricePanel(rows){
 const q=rows.filter(x=>x.qtyEligible),p=q.filter(x=>x.aspEligible).sort((a,b)=>a.unitPrice-b.unitPrice);
 const n=sum(p,'qty'),all=sum(q,'qty'),money=sum(p,'lineAmount');
 const metrics=stats(q);

 const asp=(m,k)=>k?m/k:null;
 const out={明细:p.length,可核台套:all||null,有价台套:n||null,覆盖率:all?n/all:null,金额元:money||null,...metrics,可比均价元:metrics.严格同配置均价元};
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
const spec=r=>['CT','MRI','DSA'].includes(r.category)&&r.subtype&&r.subtype!=='未披露'?r.category+'|'+r.subtype:null;
const configKey=r=>r.price_comparability==='A'&&r.configurationReviewed===true&&model(r)&&JSON.stringify([model(r),r.configuration_version,r.price_scope,r.probe_count,r.probe_models,r.probe_types,r.software_modules,r.workstation,r.warranty_years,r.service_scope,r.maintenance_included,r.installation_included,r.trade_in,r.bundle_components]);
const model=r=>exactModel(r)?r.category+'|'+r.brandKey+'|'+r.modelKey:null;
export function channel(x){
 if(!x.url)return null;
 const u=new URL(x.url,'https://invalid.local');
 return [x.listingPlatform||'',u.host,u.pathname.split('/').slice(1,-1).filter(s=>!/^20\d{2}(?:\d{2}){0,2}$/.test(s)).join('/'),u.searchParams.get('channelCode')||''].join('|');
}
export const currentMonth=()=>new Date(Date.now()+28800000).toISOString().slice(0,7);
export function paired(rows,cutoff=currentMonth()){
 const q=rows.filter(r=>r.qtyEligible),all=buckets(q,x=>x.date.slice(0,7)),out=[];
 for(const m of [...all.keys()].sort()){
  if(m>=cutoff)continue;
  const prev=all.get((+m.slice(0,4)-1)+m.slice(4));
  if(!prev)continue;
  const now=all.get(m);
  for(const [name,k] of [['全样本',()=>1],['同省',r=>r.region],['同来源',channel],['同规格',spec],['同型号',model],['同省同型号',r=>model(r)&&r.region+'|'+model(r)]]){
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

// Audit cross-project links separately. Similarity is not proof of cancellation.
export function reviewLinks(rows){
 for(const row of rows){delete row.highRisk;delete row.riskLinks}
 const byBuyer=buckets(rows.filter(x=>marketSource(x)&&!x.duplicateOf&&x.stage==='中标'&&x.buyerKey&&!x.replacedByNotice),x=>x.buyerKey),links=[];
 for(const group of byBuyer.values()){
  const projects=[...buckets(group,r=>r.projectId).values()].map(list=>{
   const lines=[...buckets(list,r=>r.detailId).values()].map(a=>a[0]);
   const r=lines[0],title=clean(r.projectName).replace(/重新招标|重新采购|更正|第?[一二三四五12345]次|重招|重采|采购项目/g,'');
   const bundle=[...buckets(lines,x=>x.category)].map(([c,g])=>c+':'+sum(g,'qty')).sort();
   const amount=sum([...buckets(lines,x=>x.packageId).values()].map(x=>x[0]),'amount');
   return {r,title,lines,bundle,amount};
  }).sort((a,b)=>a.r.date.localeCompare(b.r.date));
  for(const [i,a] of projects.entries())for(const b of projects.slice(i+1)){
   const same=a.bundle.filter(s=>b.bundle.includes(s));
   const sameModel=a.lines.some(x=>model(x)&&b.lines.some(y=>model(x)===model(y)));
   const title=!!a.title&&a.title===b.title;
   const tokens=s=>new Set([...s].slice(1).map((c,i)=>s[i]+c));
   const l=tokens(a.title),r=tokens(b.title),sim=[...l].filter(x=>r.has(x)).length/new Set([...l,...r]).size;
   const near=(x,y)=>x>0&&y>0&&Math.abs(x/y-1)<=.03;
   const price=near(a.amount,b.amount)||near(a.r.budget,b.r.budget);
   const repeat=/重招|重新|第?[二三23]次|更正/.test(a.r.projectName+b.r.projectName);
   if(!same.length&&!sameModel&&!title&&!(sim>=.7))continue;
   const risk=!!same.length&&(same.length>1||title||sim>=.7||sameModel&&price||repeat&&price);
   const statusOf=p=>[...new Set(p.lines.map(x=>x.awardStatus||'未标记撤销或解除'))].join(' / ');
   const inactive=p=>p.lines.every(x=>/^(原结果已|合同已解除)/.test(x.awardStatus));
   const separate=[a.r,b.r].map(x=>x.project).sort().join('/')==='2026ACCHZ00223/2026ACCHZ00224';
   const status=separate?'已确认独立采购':inactive(a)||inactive(b)?'关系待核（含失效项目）':risk?'高度疑似待核':'证据不足';
   links.push({firstStatus:statusOf(a),secondStatus:statusOf(b),firstProof:a.r.correctionURL,secondProof:b.r.correctionURL,
    replacement:'未证实',repurchase:'未证实',buyer:a.r.buyer,first:a.r.project,second:b.r.project,days:gap(a.r.date,b.r.date),same:same.join('/'),sameModel,title,similarity:sim||null,price,repeat,status,source:a.r.url,next:b.r.url,proof:a.r.correctionURL||b.r.correctionURL});
   for(const [x,y] of [[a,b],[b,a]])for(const row of x.lines){
    row.riskLinks=[row.riskLinks,y.r.project+' '+(status==='关系待核（含失效项目）'?'关系待核':status)].filter(Boolean).join(' / ');
    if(status==='高度疑似待核')row.highRisk=true;
   }
  }
 }
 return links;
}

const ym=(y,m)=>new Date(Date.UTC(y,m-1,1)).toISOString().slice(0,7);
export function fixedPrices(rows,from,to,period='YTD',cutoff=currentMonth()){
 const end=to||rows.map(x=>x.date.slice(0,7)).filter(m=>m<cutoff).sort().at(-1);
 if(!end||end>=cutoff||from>end)return [];
 const [year,month]=end.split('-').map(Number);
 const size={月度:1,季度:3,半年:6,年度:12,YTD:month,'滚动12月':12}[period];
 if(!size||(!['YTD','滚动12月'].includes(period)&&month%size))return [];
 const start=ym(year,month-size+1);
 if(from&&from>start)return [];
 const windows=[1,0].map(d=>rows.filter(x=>x.date.slice(0,7)>=ym(year-d,month-size+1)&&x.date.slice(0,7)<=ym(year-d,month)));
 const mri=rows.length>0&&rows.every(x=>x.category==='MRI');
 const candidates=mri?windows.flat().filter(x=>x.relationPending&&x.candidateAmount>0):[];
 const ids=[...new Set(candidates.map(x=>x.projectId))].sort();
 const result=[];
 // Baseline keeps the standard sensitivity variants. Hypotheses do not mutate eligibility.
 for(const include of [[],...ids.map(id=>[id]),...(ids.length>1?[ids]:[])]){
  const samples=windows.map(periodRows=>periodRows.flatMap(x=>{
   if(x.aspEligible)return [x];
   if(candidates.includes(x)&&include.includes(x.projectId))return [{...x,lineAmount:x.candidateAmount}];
   return [];
  }));
  const scenario=mri?{情景:include.length?'假设纳入待核':'仅确认',假设项目:include.map(id=>candidates.find(x=>x.projectId===id).project).join('、')||null}:{};
  if(mri)for(const [i,label]of [[1,'本年'],[0,'上年']]){
   const extra=samples[i].filter(x=>x.candidateAmount>0);
   scenario[label+'候选台套']=sum(extra,'qty')||null;
   scenario[label+'候选中标额元']=sum(extra,'candidateAmount')||null;
  }
  result.push(...priceComparisons(samples,scenario,include.length?['全部']:['全部','各期去最大金额包','剔除高风险项目'],start,end,ym(year-1,month-size+1),ym(year-1,month)));
 }
 // Keep confirmation and each hypothesis adjacent for the same comparison.
 const order=['同型号','同省同型号','同机构同型号'];
 if(candidates.length)result.sort((a,b)=>Number(b.敏感性==='全部')-Number(a.敏感性==='全部')||
  (a.敏感性==='全部'?order.indexOf(a.范围)-order.indexOf(b.范围):0));
 return result;
}

function priceComparisons(samples,scenario,variants,start,end,priorStart,priorEnd){
 const result=[];
 for(const variant of variants){
  const sets=samples.map(s=>{
   if(variant==='全部')return s;
   if(variant==='剔除高风险项目')return s.filter(x=>!x.highRisk);
   const top=[...buckets(s,x=>x.packageId)].sort((a,b)=>sum(b[1],'lineAmount')-sum(a[1],'lineAmount'))[0]?.[0];
   return s.filter(r=>r.packageId!==top);
  });
  for(const [name,field] of [['同型号',''],['同省同型号','region'],['同机构同型号','buyerKey']]){
   const [a,b]=sets.map(s=>buckets(s.filter(x=>model(x)&&(!field||x[field])),x=>[model(x),x[field]].join('|')));
   const keys=[...a.keys()].filter(k=>b.has(k));
   const dates={期间:start+' 至 '+end,基期:priorStart+' 至 '+priorEnd};
   const row=scenario.情景?{范围:name,匹配组:keys.length,...scenario,敏感性:variant,...dates}
    :{...dates,范围:name,敏感性:variant,匹配组:keys.length};
   const avg=s=>s.length?sum(s,'lineAmount')/sum(s,'qty'):null;
   let thin=keys.length<10;
   for(const [i,k] of ['上年','本年'].entries()){
    const s=sets[i],g=keys.flatMap(t=>[a,b][i].get(t)),n=sum(g,'qty'),v=sum(g,'lineAmount');
    const top=Math.max(0,...[...buckets(g,x=>x.projectId).values()].map(p=>sum(p,'lineAmount')));
    const coverage=n/sum(s,'qty'),regions=new Set(g.map(x=>x.region));
    thin||=coverage<.3||top/v>.4||regions.size<3;
    Object.assign(row,{[k+'原始ASP元']:avg(s),[k+'有价台套']:sum(s,'qty')||null,[k+'匹配台套']:n||null,[k+'匹配元']:v||null,[k+'匹配覆盖%']:s.length?100*coverage:null,[k+'匹配金额覆盖%']:s.length?100*v/sum(s,'lineAmount'):null,[k+'省份']:[...regions].sort().join('、')||null,[k+'最大项目金额%']:v?100*top/v:null});
   }
   const cost=(p,q)=>keys.reduce((v,k)=>v+avg(p.get(k))*sum(q.get(k),'qty'),0);
   const l=cost(b,a)/cost(a,a),p=cost(b,b)/cost(a,b),rates=keys.map(k=>avg(b.get(k))/avg(a.get(k))).sort((x,y)=>x-y);
   const n=rates.length,pc=x=>Number.isFinite(x)?(x-1)*100:null;
   result.push({...row,'Laspeyres%':pc(l),'Paasche%':pc(p),'Fisher%':pc(Math.sqrt(l*p)),'中位%':pc((rates[Math.floor((n-1)/2)]+rates[Math.floor(n/2)])/2),'等权%':pc(rates.reduce((x,y)=>x+y,0)/n),判断:!n?'无共同型号':thin?'样本不足':'限样本方向参考'});
  }
 }
 return result;
}

// Decompose a complete sample window. Never price a missing configuration.
export function ultrasoundPrices(rows,window){
 if(!window)return [];
 const period=(range)=>{
  const [start,end]=range.split(' 至 ');
  return rows.filter(r=>r.category==='超声'&&r.aspEligible&&model(r)&&r.date.slice(0,7)>=start&&r.date.slice(0,7)<=end);
 };
 const sets=[period(window.基期),period(window.期间)];
 const layers=[
  ['同型号',r=>model(r)],
  ['严格配置 A',configKey],
  ['配置不明 C',r=>r.price_comparability==='C'&&model(r)]
 ];
 const out=[],avg=g=>sum(g,'lineAmount')/sum(g,'qty');
 const list=(g,k)=>[...new Set(g.map(r=>r[k]))].sort().join('、');
 for(const [layer,key] of layers){
  const [a,b]=sets.map(s=>buckets(s.filter(key),key));
  const keys=[...a.keys()].filter(k=>b.has(k));
  const cost=sum(keys.flatMap(k=>a.get(k)),'lineAmount');
  const delta=keys.reduce((v,k)=>v+sum(a.get(k),'qty')*(avg(b.get(k))-avg(a.get(k))),0);
  for(const k of keys){
   const x=a.get(k),y=b.get(k),q=sum(x,'qty'),p=avg(x),p1=avg(y),g=[...x,...y];
   const effect=q*(p1-p);
   out.push({分层:layer,品牌:x[0].brandKey,型号:x[0].modelKey,'贡献百分点':effect/cost*100,'基期权重%':q*p/cost*100,
    '价格变化%':(p1/p-1)*100,'占净变化%':Math.abs(delta)>.000001?effect/delta*100:null,
    配置等级:list(g,'price_comparability'),基期台套:q,当期台套:sum(y,'qty'),基期均价元:p,当期均价元:p1,
    基期省份:list(x,'region'),当期省份:list(y,'region'),设备:'超声',基期:window.基期,期间:window.期间,
    基期公告:list(x,'url'),当期公告:list(y,'url')});
  }
 }
 return out;
}

// Match presence, not line counts. End users require a disclosed terminal identity.
export function reach(input){
 const rows=input.filter(r=>r.qtyEligible&&marketSource(r));
 const n=(a,k)=>new Set(a.map(x=>x[k]).filter(Boolean)).size;
 const share=(x,y)=>y?100*x/y:null;
 const q=a=>sum(a,'qty'),v=a=>sum(a.filter(x=>x.amountEligible),'lineAmount');
 const top=(a,k,j)=>share([...buckets(a,x=>x[k]).values()].map(q).sort((x,y)=>y-x).slice(0,j).reduce((x,y)=>x+y,0),q(a));
 const brands=[...buckets(rows,x=>x.brandKey)].sort((a,b)=>q(b[1])-q(a[1])||a[0].localeCompare(b[0]));
 return brands.map(([brand,g])=>({品牌:brand,台套:q(g),覆盖省份:n(g,'region'),成交月份:new Set(g.map(x=>x.date.slice(0,7))).size,数量比:share(q(g),q(rows)),金额比:share(v(g),v(rows)),
  项目:n(g,'projectId'),项目覆盖:share(n(g,'projectId'),n(rows,'projectId')),采购方:n(g,'buyerKey'),采购方覆盖:share(n(g,'buyerKey'),n(rows,'buyerKey')),
  终端覆盖:rows.every(r=>r.terminal_verified&&r.terminal_id)?share(n(g,'terminal_id'),n(rows,'terminal_id')):null,
  每项目台套:q(g)/n(g,'projectId'),最大项目:top(g,'projectId',1),前三项目:top(g,'projectId',3),
  最大省:top(g,'region',1),前五省:top(g,'region',5),项目总数:n(rows,'projectId'),采购方总数:n(rows,'buyerKey')}));
}
export function rankStress(input){
 const rows=input.filter(r=>r.qtyEligible&&marketSource(r));
 const baseline=reach(rows);
 if(!baseline.length)return [];
 const out=[];
 for(const [field,label] of [['projectId','项目'],['region','省份']]){
  for(const [key,group] of buckets(rows,x=>x[field])){
   const removed=buckets(group,x=>x.brandKey),total=sum(rows,'qty')-sum(group,'qty');
   if(!total)continue;
   const ranks=baseline.map(b=>[b.品牌,b.台套-sum(removed.get(b.品牌)||[],'qty')]).sort((a,b)=>b[1]-a[1]);
   const leader=ranks.filter(x=>x[1]===ranks[0][1]).map(x=>x[0]);
   out.push({剔除维度:label,剔除:key,剩余台套:total,原首位:baseline[0].品牌,剔除后首位:leader.join(' / '),
    首位反转:baseline[0].台套>baseline[1]?.台套&&!leader.includes(baseline[0].品牌),数量降序及占比:ranks.map(([b,n])=>b+' '+n+' ('+(n*100/total).toFixed(2)+'%)').join(' / ')});
  }
 }
 return out;
}
// Decompose changes between database vintages for an identical time pair.
export function revisionBridge(before,after){
 const book=xs=>new Map(xs.filter(x=>x.分层==='同型号').map(x=>[JSON.stringify([x.品牌,x.型号]),x]));
 const A=book(before),B=book(after),common=[...A.keys()].filter(k=>B.has(k));
 const idx=(prices,weights,keys)=>{let n=0,d=0;for(const k of keys){
  const p=prices.get(k),q=weights.get(k).基期台套;
  d+=p.基期均价元*q;n+=p.当期均价元*q;
 }return d?100*(n/d-1):null};
 const old=idx(A,A,A.keys()),now=idx(B,B,B.keys()),aa=idx(A,A,common),ba=idx(B,A,common),ab=idx(A,B,common),bb=idx(B,B,common);
 return {原指数:old,更新指数:now,共同型号:common.length,原价原量:aa,新价原量:ba,原价新量:ab,新价新量:bb,
  价格贡献:common.length?(ba-aa+bb-ab)/2:null,权重贡献:common.length?(ab-aa+bb-ba)/2:null,
  退出贡献:common.length?aa-old:null,进入贡献:common.length?now-bb:null,
  退出:[...A.keys()].filter(k=>!B.has(k)).join(' / '),进入:[...B.keys()].filter(k=>!A.has(k)).join(' / '),配置贡献:null};
}

// Replay a tagged backfill on the same two periods. Never use the directional price pool here.
export function backfillEffect(rows,window,version){
 const added=r=>r.added_version===version&&r.change_type==='历史样本补录';
 const pair=range=>{
  const [from,to]=range.split(' 至 ');
  const pool=rows.filter(r=>r.aspEligible&&marketSource(r)&&r.date.slice(0,7)>=from&&r.date.slice(0,7)<=to);
  const avg=a=>a.length?sum(a,'lineAmount')/sum(a,'qty'):null;
  return {before:avg(pool.filter(r=>!added(r))),after:avg(pool),added:sum(pool.filter(added),'qty')};
 };
 const b=pair(window.基期),c=pair(window.期间);
 if(!(b.added+c.added)||![b.before,b.after,c.before,c.after].every(Boolean))return null;
 return {版本:version,基期补录:b.added,当期补录:c.added,补录前同比:100*(c.before/b.before-1),补录后同比:100*(c.after/b.after-1)};
}

// Explicit RM6.3 cohort. Later backfills must not silently expand the five projects.
const e10Projects=['商财采招-2026-45','1408992025AGK00353','[350001]ZXFZ[GK]2025003','ZQ2025080007','0809-26411GJG101001601'];
export function priceScenarios(rows,window) {
 const totals=[],items=[];
 const periods=[window.基期,window.期间].map(s=>s.split(' 至 '));
 const selected=withTargetedPrices(rows.filter(r=>r.category==='超声')).filter(r=>
  periods.some(([a,b])=>r.date.slice(0,7)>=a&&r.date.slice(0,7)<=b));
 const regular=selected.filter(r=>!r.model_sample_amount);
 const extra=selected.filter(r=>r.model_sample_amount&&r.modelKey==='LOGIQE10S');
 const include=ids=>regular.concat(extra.filter(r=>ids.includes(r.project)));
 for(const [name,pool,strict] of [
  ['常规',regular],['加商丘',include(e10Projects.slice(0,1))],['加运城',include(e10Projects.slice(1,2))],
  ['加两地',include(e10Projects.slice(0,2))],['加五地 E10s',include(e10Projects)],
  ['含历次全部有效定向',selected],['常规可溯目录',regular.filter(r=>r.catalog_url)],
  ['常规严格同配置 A',regular.filter(configKey),true]
 ]){
  const group=strict?configKey:model;
  const [base,current]=periods.map(([a,b])=>pool.filter(r=>r.date.slice(0,7)>=a&&r.date.slice(0,7)<=b));
  const [x,y]=[base,current].map(s=>buckets(s.filter(group),group));
  const keys=[...x.keys()].filter(k=>y.has(k));
  const cost=(ks,map)=>ks.reduce((v,k)=>v+sum(x.get(k),'qty')*sum(map.get(k),'lineAmount')/sum(map.get(k),'qty'),0);
  const rate=ks=>cost(ks,x)>0?100*(cost(ks,y)/cost(ks,x)-1):null;
  const ge=keys.filter(k=>x.get(k)[0].brandKey==='GE');
  const result={情景:name,匹配组:keys.length,基期匹配:sum(keys.flatMap(k=>x.get(k)),'qty'),当期匹配:sum(keys.flatMap(k=>y.get(k)),'qty'),
   分母元:cost(keys,x)||null,'全品牌L%':rate(keys),'GE分母元':cost(ge,x)||null,'GE指数L%':rate(ge),基期:window.基期,期间:window.期间,有价记录:pool.length};
  totals.push(result);
  for(const r of pool)items.push({...result,记录:r.recordId,日期:r.date,地区:r.region,项目:r.project,包:r.lot,采购方:r.buyer,品牌:r.brandKey,型号:r.modelKey,
   台套:r.qty,金额元:r.lineAmount,匹配:keys.includes(group(r))?'计入指数':'未匹配',采集:r.collection_method,原件:r.url,目录:r.catalog_url});
 }
 return {totals,items};
}
