import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reconcile,key,monthRows,stats,concentration,exportRows} from '../../v2/procurement/model.js';
const rows=JSON.parse(fs.readFileSync('v2/medical-devices/purchases.json','utf8'));
const a=reconcile(rows),ok=a.filter(x=>x.amountEligible);
assert.equal(a.slice(0,44).filter(x=>x.amountEligible).length,29);
assert.equal(a.find(r=>r.model.replace(/\s/g,'')==='uCT768'&&r.amount===3985000)?.decision,'量价不符');
assert.equal(new Set(ok.map(r=>r.detailId)).size,ok.length);
for(const r of ok){
 assert.equal(r.lineAmount,r.qty*r.unitPrice);
 assert((!r.bundle||r.verifiedLine)&&r.stage==='中标'&&r.sha256&&r.url.startsWith('https://'));
}
const x=a.find(x=>x.model==='MAGLUMI X8');
assert.equal(x.unitPrice,629800);
const mixed=a.filter(x=>x.project==='QTJT2026110301');
assert.equal(stats(mixed).台套,2);assert.equal(stats(mixed).金额元,14458000);
assert.equal(mixed.reduce((n,r)=>n+r.lineAmount,0),14458000);
assert.equal(concentration(mixed,'qty',3),null);
assert.equal(exportRows(a)[0].lineAmount,2390000);
const base={...x,project:'AB-12',lot:'1',lineId:'1'};
const copy={...base,project:'Ａｂ－ 12',lot:'001',model:'maglumiX8',url:'https://example.org'};
assert.equal(reconcile([base,copy]).filter(x=>x.qtyEligible).length,1);
assert(reconcile([base,{...copy,amount:1}]).every(x=>!x.qtyEligible));
assert(reconcile([base,{...copy,stage:'废标'}]).every(x=>!x.qtyEligible));
assert.equal(reconcile([{...base,item:'维保'}])[0].qtyEligible,false);
const times=['2025-01','2025-03','2026-01','2026-02','2026-03'].map(m=>({...base,date:m+'-01'}));
const last=monthRows(times).at(-1);
assert.equal(last['台套同比%'],0);assert.equal(last['台套YTD同比%'],null);
assert.equal(last['台套3MMA'],1);assert.equal(last['台套6MMA'],null);
const initial=rows.slice(0,133).map(r=>({...r,verifiedLine:false}));
const funds=list=>stats(list.filter(r=>r.qtyEligible));
const initialOK=reconcile(initial).filter(r=>r.qtyEligible);
const countLots=list=>new Set(list.map(key)).size;
assert.deepEqual([countLots(initialOK.filter(x=>x.aspEligible)),countLots(initialOK),funds(initialOK).台套,funds(initialOK).量价齐全台套,funds(initialOK).金额元,countLots(initialOK.filter(x=>x.date.startsWith('2026')&&x.aspEligible))],[82,105,186,117,494013140,37]);
for(const [flag,expected] of [[false,[16,23192000,8,10191000]],[true,[36,31165100,19,12499600]]]){
 const items=reconcile(initial.map((r,i)=>({...r,verifiedLine:flag&&[123,124,126,127,130,131].includes(i)})))
 .filter(r=>r.category==='超声'&&r.date>='2026-01'&&r.date<'2026-12');
 assert.deepEqual([items,items.filter(x=>x.brandKey==='迈瑞')].flatMap(rs=>[funds(rs).量价齐全台套,funds(rs).金额元]),expected);
}
const alias={...copy,buyer:'其他名称',sha256:'mirror'};
assert.equal(funds(reconcile([base,alias])).台套,base.qty);
for(const second of [{...alias,lot:'2',url:base.url},{...base,lineId:'1-2',verifiedLine:true,amount:base.amount*2}]){
 const first=second.lot==='2'?base:{...base,verifiedLine:true,amount:second.amount};
 assert.equal(funds(reconcile([first,second])).台套,base.qty*2);
}
assert.deepEqual(reconcile([{...base,stage:'更正'},base,{...base,round:'2'}]).map(r=>r.amountEligible),[false,false,true]);
const part={...base,amount:base.amount+100,verifiedLine:true,quantityReviewed:true,bundle:true,reportedLineAmount:base.amount};
assert.equal(reconcile([part])[0].packageResidual,100);
assert.equal(reconcile([part])[0].evidenceLevel,'C');
assert.equal(reconcile([{...part,reportedLineAmount:null}])[0].evidenceLevel,'D');
assert.equal(reconcile([{...part,reportedLineAmount:1}])[0].evidenceLevel,'E');

// Frozen historical cohort: adding new lots must not silently alter the old basis.
const {pricePanel,selection,paired}=await import('../../v2/procurement/model.js');
const fixed=a.slice(0,290);
assert.deepEqual([countLots(fixed.filter(r=>r.amountEligible)),countLots(fixed.filter(r=>r.qtyEligible)),funds(fixed).金额元],[182,239,661827268]);
assert.equal(fixed.filter(r=>['2026ACCHZ00223','2026ACCHZ00224'].includes(r.project)&&r.modelKey==='R750'&&r.qtyEligible).length,2);
assert.equal(fixed.filter(r=>r.modelKey==='M-TURBO'&&r.brandKey==='富士索诺声').length,4);
assert(!fixed.some(r=>r.modelKey.includes('ARIETTA')&&r.brandKey==='富士索诺声'));
assert.deepEqual(['STORZ','KARL STORZ','史托斯','SIUI（汕头彩超）','VINNO'].map(brand=>reconcile([{...base,brand}])[0].brandKey),['史托斯','史托斯','史托斯','汕超','飞依诺']);
const us=selection(fixed,{category:'超声',from:'2026-01',to:'2026-11',brandKey:'迈瑞'});
for(const [i,sample]of [us.base,us.selected].entries()){
 const price=pricePanel(sample);
 assert.deepEqual([price.out.有价台套,price.out.金额元],[[52,45987998],[25,17455400]][i]);
 for(const [k,money,qty]of [['安徽',[33722398,11353600],[38,18]],['福建',[18213600,10651800],[19,11]],['[350722]MY[GK]2026001',[40988898,15840800],[36,16]]]){
  const item=price.leave.find(r=>r.对象===k||r.对象.includes(k+'||1'));
  assert.equal(item.剔除后均价元,money[i]/qty[i]);
 }
}
assert.equal(pricePanel(us.base).out.可比均价元,null);
assert.equal(reconcile([{...base,holdForReview:true}])[0].qtyEligible,false);
assert.equal(paired([{...base,qtyEligible:true}]).length,0);
const all=rows.concat(...fs.readdirSync('config/procurement').filter(f=>/^awards-.*\.json$/.test(f)).sort().map(f=>JSON.parse(fs.readFileSync('config/procurement/'+f))));
const receipts=JSON.parse(fs.readFileSync('config/procurement/line-checks.json'));
for(const r of all)if(receipts[r.recordId]){
 assert.equal(r.sha256,receipts[r.recordId].sha256);
 Object.assign(r,receipts[r.recordId]);
}
const checked=reconcile(all),added=checked.slice(rows.length);
assert.equal(new Set(checked.map(x=>x.recordId)).size,checked.length);
assert.equal(checked.filter(r=>r.amountEligible).length,new Set(checked.filter(r=>r.amountEligible).map(r=>r.detailId)).size);
for(const r of added){
 assert(r.sha256&&r.url.startsWith('https://')&&r.locator);
 if(r.aspEligible)assert.equal(r.lineAmount,Math.round(r.qty*r.unitPrice*100)/100);
 else assert.equal(r.lineAmount,null);
}
assert.deepEqual(added.filter(x=>x.project==='N5101892026000450'&&['4','5'].includes(x.lot)).map(x=>[x.qty,x.aspEligible]),[[19,false],[18,false]]);
assert.equal(added.find(r=>r.project==='N5107032026000094').lineAmount,944000);
assert.equal(added.find(r=>r.project==='N5101052025000046').lineAmount,178600);

const accelerator=checked.find(r=>r.project==='2022CGSH232');
assert.equal(accelerator.lineAmount,21480000);
assert.equal(accelerator.packageAmount,25480000);
assert.equal(reconcile([{...accelerator,companionLines:[['错误附件',1,3999999]]}])[0].qtyEligible,false);
assert(checked.filter(r=>receipts[r.recordId]).every(r=>r.evidenceLevel==='B'));
const overlap=paired(['2025-02','2026-02'].flatMap((m,i)=>['A','B'].map((modelKey,j)=>({...base,qtyEligible:true,aspEligible:true,modelKey,brandKey:'甲',date:m+'-01',qty:1+i*j,lineAmount:(1+i*j)*(10+10*j+i)})))).find(r=>r.范围==='同省同型号');
assert(Math.abs(overlap.组内价差元-1)<1e-8);
assert(Math.abs(overlap.权重变化元-5/3)<1e-8);

// Fixed RM5 evidence cohort, independent of later regional additions.
const {fixedPrices,reviewLinks,channel,sum}=await import('../../v2/procurement/model.js');
const cohort=reconcile(rows.concat(...fs.readdirSync('config/procurement').filter(f=>/^awards-20261221-(?:[1-4]|rm5)\.json$/.test(f)).sort().map(f=>JSON.parse(fs.readFileSync('config/procurement/'+f)))).map(r=>({...r,...receipts[r.recordId]})));
const links5=reviewLinks(cohort);
const match5=p=>cohort.find(r=>r.project===p);
assert.equal(match5('N5100012026002658').category,'科研检测设备');
assert.equal(match5('N5100012026002658').lineAmount,1469000);
assert(!cohort.some(x=>x.category==='化学发光免疫分析仪'&&x.aspEligible&&/^2026-(0\d|10|11)/.test(x.date)));
assert(links5.some(x=>x.first==='N5103012026000197'&&x.days>100&&x.firstStatus==='原结果已撤销'&&x.status==='关系待核（含失效项目）'&&x.secondStatus!==x.firstStatus));
assert(links5.some(x=>x.first==='N5116232025000049'&&x.second==='N5116232025000180'&&x.same.includes('超声:18')));
assert(links5.some(x=>x.first.startsWith('固财招标采购-2025-74')&&x.status==='高度疑似待核'));
assert(links5.some(x=>x.first.startsWith('2026ACCHZ0022')&&x.status==='已确认独立采购'));
assert.equal(match5('N5103012026000386').lineAmount,5920000);
assert.equal(match5('N5104012026000169').modelKey,'RESONAI9PRO');
assert.equal(cohort.find(x=>x.project==='N5109012026000185'&&x.lot==='2').lineAmount,1875000);
for(const x of cohort.filter(r=>['N5103012026000197','N5116232025000049','N5116232025000180','N5104012026000168'].includes(r.project)))assert(!x.qtyEligible&&!x.aspEligible&&x.correctionSha256);
assert.equal(cohort.find(r=>r.brand==='⻜利浦').brandKey,'飞利浦');
const valid5=cohort.filter(r=>r.qtyEligible);
assert.deepEqual([sum(valid5,'qty'),sum(valid5.filter(x=>x.brandOrigin),'qty')],[7233,7155]);
assert.notEqual(channel({url:'https://example.org/bid/20250501/a.html'}),channel({url:'https://example.org/result/20260501/b.html'}));
const use=selection(cohort,{category:'超声'}).selected;
const comp=fixedPrices(use,'2026-01','2026-11','YTD','2026-12');
assert.deepEqual(comp.slice(0,3).map(r=>r.匹配组),[16,7,0]);
assert.equal(comp[2]['Fisher%'],null);
assert.deepEqual(fixedPrices(use,'','2026-12','YTD','2026-12'),[]);
const synth=[['a',1,5],['b',3,10],['a',2,10],['b',1,8]].map(([modelKey,qty,v],i)=>({...base,modelKey,qty,lineAmount:qty*v,aspEligible:true,qtyEligible:true,date:i<2?'2025-02-01':'2026-03-01'}));
const ix=fixedPrices(synth,'','2026-03','季度','2026-04')[0];
for(const [k,val]of [['Laspeyres%',34/35],['Paasche%',28/20],['Fisher%',Math.sqrt(34/35*28/20)]])assert(Math.abs(ix[k]-100*(val-1))<1e-8);
assert.equal(paired(synth).length,0);
assert(!fixedPrices(synth,'','2026-02','季度','2026-04').length);
assert(paired(use,'2026-12').some(x=>x.月份==='2026-11'));

// One lot, two notice versions. Historical prices stay out even if input order changes.
const linshui=all.filter(x=>x.project==='N5116232025000180'&&x.lot==='1');
for(const versions of [linshui,[...linshui].reverse()]){
 const lotRows=reconcile(versions),active=lotRows.filter(x=>x.aspEligible);
 assert.equal(lotRows.length,4);
 assert.equal(new Set(lotRows.map(x=>x.projectId)).size,1);
 assert.equal(new Set(lotRows.map(x=>x.packageId)).size,1);
 assert.equal(new Set(lotRows.map(x=>x.noticeVersionId)).size,2);
 assert(lotRows.every(x=>x.packageReconciled&&x.packageResidual===0));
 assert.deepEqual(active.map(x=>[x.brand,x.model,x.qty,x.unitPrice,x.lineAmount]).sort(),
  [['开立','E1',18,121500,2187000],['科曼','S1A',14,33000,462000]].sort());
 assert(active.every(x=>x.date==='2026-02-24'&&x.originalNoticeDate==='2025-12-09'&&
  x.originalNoticeURL!==x.url&&x.attachmentSha256&&x.supplier==='成都践修医疗科技有限公司'&&!x.contractDate));
 const companions=active.flatMap(x=>x.companionLines||[]);
 assert.equal(companions.length,1);
 const [[label,n,price]]=companions;
 assert(label.includes('博美 E200A'));
 assert.equal(sum(active,'lineAmount')+n*price,2796000);
 assert(lotRows.filter(x=>x.brand==='迈瑞').every(x=>x.packageAmount===2384000&&x.replacedByNotice&&!x.qtyEligible&&x.lineAmount===null));
 assert(!reconcile(versions.map(x=>x.model==='S1A'?{...x,companionLines:[]}:x)).some(x=>x.aspEligible));
}

// Only the project relationship is open. No simulated row ever enters the dataset.
const heldMRI=all.filter(x=>['固财招标采购-2025-74','固财招标采购-2026-26'].includes(x.project));
assert.equal(heldMRI.length,2);
const synthetic={...heldMRI[0],date:'2025-03-01',project:'test-only',recordId:'test-only',holdForReview:false,
 reviewBlocker:null,reviewNote:null,amount:10000000,unitPrice:10000000};
const mriSample=reconcile([synthetic,...heldMRI]);
reviewLinks(mriSample);
const beforeMRI=structuredClone(mriSample);
assert(mriSample.slice(1).every(x=>x.rawPriceVerified&&!x.qtyEligible&&!x.aspEligible&&!x.amountEligible&&x.lineAmount===null));
const scenarioRows=x=>fixedPrices(x,'2026-01','2026-11','YTD','2026-12').filter(r=>r.范围==='同型号'&&r.敏感性==='全部');
const cases=scenarioRows(mriSample);
assert.deepEqual(cases.map(x=>[x.情景,x.假设项目,x.匹配组,x.本年匹配台套,x.本年候选中标额元,x.本年匹配元]),[
 ['仅确认',null,0,null,null,null],
 ['假设纳入待核','固财招标采购-2025-74',1,1,14360000,14360000],
 ['假设纳入待核','固财招标采购-2026-26',1,1,14350000,14350000],
 ['假设纳入待核','固财招标采购-2025-74、固财招标采购-2026-26',1,2,28710000,28710000]
]);
assert.equal(cases[3].本年原始ASP元,14355000);
assert(scenarioRows(mriSample.slice(1)).every(r=>!r.匹配组&&r['Laspeyres%']===null));
assert.deepEqual(mriSample,beforeMRI);
for(const invalid of [{awardStatus:'原结果已撤销'},{awardStatus:'原结果已替换'},{awardStatus:'合同已解除'},
 {stage:'撤销'},{priceScopeVerified:false},{verifiedLine:false},{mixedModels:true},{sha256:null},{amount:123},{reviewBlocker:'price'}]){
 const rec=reconcile([{...heldMRI[0],...invalid}])[0];
 assert(!rec.candidateAmount&&!rec.aspEligible&&!rec.qtyEligible);
 assert.equal(scenarioRows([synthetic,rec]).length,1);
}

// RM6 – re-run against the RM5 procurement window, without fabricated production pairs.
const {ultrasoundPrices}=await import('../../v2/procurement/model.js');
const orion5=cohort.filter(r=>r.project==='HBCZ-2518051420-254292');
assert.deepEqual(orion5.map(r=>r.modelKey).sort(),['UCTORIONPLUS','UCTORIONPRO']);
assert(orion5.every(r=>r.raw_model.includes('0rion')&&r.modelSource.endsWith('#page=41')));
for(const change of [{brand:'GE'},{project:'other'},{category:'MRI'},{model:'uCT 0rion S'}])
 assert(reconcile([{...orion5[0],...change}])[0].modelKey.includes('0RION'));
const pn='N5104012026000168';
assert.equal(links5.filter(l=>[l.first,l.second].includes(pn)&&l.buyer.includes('攀枝花市妇幼')).length,3);
assert(!links5.some(l=>l.status==='合同已解除'));
for(const l of links5.filter(l=>[l.first,l.second].includes(pn))){
 assert.equal(l.first===pn?l.firstStatus:l.secondStatus,'合同已解除');
 assert.notEqual(l.first===pn?l.secondStatus:l.firstStatus,'合同已解除');
}
const us5=cohort.filter(r=>r.category==='超声');
const calc6=rs=>fixedPrices(rs,'2026-01','2026-11','YTD','2026-12')[0];
const contrib6=ultrasoundPrices(us5,calc6(us5));
const layer6=contrib6.filter(r=>r.分层==='同型号');
assert.equal(layer6.length,16);
assert(Math.abs(sum(layer6,'贡献百分点')-calc6(us5)['Laspeyres%'])<1e-10);
assert.equal(sum(layer6.filter(x=>x.品牌==='GE'),'占净变化%').toFixed(2),'72.33');
assert.equal(calc6(us5.filter(x=>x.brandKey!=='GE'))['Laspeyres%'].toFixed(2),'-9.41');
assert.equal(calc6(us5.filter(x=>x.project!=='JSZC-320700-JZCG-G2026-0117'))['Laspeyres%'].toFixed(2),'-12.42');
assert(!contrib6.some(r=>r.分层==='严格配置 A'));
const usRaw={...base,category:'超声',model:'X1',brand:'GE',item:'彩超',price_comparability:'A'};
const configured={...usRaw,configurationReviewed:true,configuration_version:'a',probe_count:2,probe_models:'x,y',
 software_modules:'z',warranty_years:2,service_scope:'standard',price_scope:'整套',configuration_source:usRaw.url};
for(const [r,grade]of [[usRaw,'C'],[configured,'A'],[{...configured,price_comparability:'B'},'B'],[{...configured,price_comparability:'D'},'D'],[{...configured,model:'系列'},'E']])
 assert.equal(reconcile([r])[0].price_comparability,grade);
const duo=[{...configured,date:'2025-03-01'},{...configured,date:'2026-03-01',project:'new-synthetic',url:'https://example.org/new'}];
const strict6=xs=>ultrasoundPrices(reconcile(xs),calc6(reconcile(xs))).filter(r=>r.分层==='严格配置 A');
assert.equal(strict6(duo).length,1);
assert.equal(strict6([duo[0],{...duo[1],price_scope:'裸机'}]).length,0);
const scopes=JSON.parse(fs.readFileSync('config/procurement/scope-checks.json'));
const cq6=rows.find(r=>r.project==='CQS26A00117');
const cqRecord=reconcile([{...cq6,...scopes['legacy:CQS26A00117|1']}])[0];
assert.deepEqual([cqRecord.qtyEligible,cqRecord.aspEligible,cqRecord.lineAmount,cqRecord.qty],[true,false,null,1]);

// RM6.1: attributes are independent and model-directed retrieval is not a market sample.
const {attributes,withTargetedPrices}=await import('../../v2/procurement/model.js');
const classify61=item=>attributes({item,category:'超声'}).out;
for(const item of ['非手持式','床旁','非移动式'])assert.equal(classify61(item).portable_flag,null);
assert.equal(classify61('非全自动').automation,'非全自动');
assert.equal(classify61('非侵入式').invasiveness,'无创');
assert.equal(classify61('无创').invasiveness,'无创');
assert.equal(classify61('有创').invasiveness,'有创');
for(const item of ['不含主机','仅配件','不包括设备'])assert(!reconcile([{...usRaw,item}])[0].qtyEligible);
for(const term of ['探头','维保','软件','工作站']){
 const [line]=reconcile([{...usRaw,item:'高端床旁便携式彩超，不含'+term}]);
 assert(line.qtyEligible&&line.excluded_terms.includes(term));
 assert.deepEqual([line.form_factor,line.application_type,line.product_tier],['便携式','床旁','高端']);
}
const project61=all.filter(x=>x.project==='JSZC-320500-JZCG-G2026-0227').map(r=>({...r,...scopes[r.recordId]}));
const suzhou61=reconcile(project61.concat(project61.map(r=>({...r,stage:'合同'}))));
assert.equal(sum(suzhou61.filter(r=>r.qtyEligible),'qty'),9);
assert.equal(sum(suzhou61.filter(r=>r.stage==='中标'),'contract_residual'),2306000);
assert(suzhou61.every(r=>r.portable_flag===false&&!r.aspEligible&&r.form_factor==='非便携式（具体形态待核）'));
assert.throws(()=>reconcile([{...project61[0],contract_qty:50}]));
const scope61=selection(checked,{category:'超声',from:'2026-01',to:'2026-11',portable_flag:'true',brandKey:'迈瑞'});
const portable61=scope61.base.filter(r=>r.qtyEligible);
assert.deepEqual([sum(portable61,'qty'),sum(portable61.filter(r=>r.aspEligible),'qty'),sum(portable61.filter(r=>r.brandOrigin==='境内品牌'),'qty'),sum(scope61.selected.filter(r=>r.qtyEligible),'qty')],[79,75,70,38]);
assert.equal(sum(selection(portable61,{application_type:'床旁'}).selected,'qty'),6);
assert(stats(portable61).综合成交均价元>0);
assert.equal(stats(portable61).严格同配置均价元,null);
assert.equal(stats(reconcile([usRaw])).同品牌同型号均价元,usRaw.unitPrice);
assert.equal(stats(reconcile([usRaw])).均价元,null);
assert.equal(stats(reconcile([configured])).严格同配置均价元,configured.unitPrice);
assert.equal(stats(reconcile([{...configured,software_modules:'未知'}])).均价元,null);
const targeted61=checked.filter(r=>r.collection_method==='按型号定向补录'&&r.firstSeen?.startsWith('2026-12-27'));
assert(targeted61.length>=5&&targeted61.every(r=>!r.qtyEligible&&!r.aspEligible&&!r.amountEligible));
assert.equal(withTargetedPrices(targeted61).length,targeted61.length);
assert(targeted61.every(r=>!r.aspEligible));

// RM6.2. The same notice can be present in both feeds. Labels alone are not receipts.
{
 const {reach,rankStress,revisionBridge,catalogued}=await import('../../v2/procurement/model.js');
 const t=all.find(x=>x.project==='310117000250218176852-17224791');
 const c={...t,collection_method:'按设备品类检索',catalog_url:'https://example.org/index',catalog_sha256:'a'.repeat(64),
  catalog_page:1,catalog_captured:'2026-12-27',catalog_notice_hash:t.sha256};
 assert(catalogued(c));
 assert(reconcile([c,{...t,verifiedLine:true}])[0].supplemental_evidence.includes(t.url));
 assert(!reconcile([t,{...t,collection_method:'常规'}]).some(x=>x.qtyEligible));
 assert(!reconcile([{...c,catalog_notice_hash:null}])[0].qtyEligible);
 for(const id of [t.recordId,'A','Z'])for(const tag of ['2001-01-01','2030-01-01'])for(const grade of [true,false]){
  const regular={...c,recordId:id,firstSeen:tag,verifiedLine:grade,locator:grade?c.locator:null};
  const repost={...regular,url:'https://example.org/replica',recordId:'copy',listingPlatform:'转载'};
  for(const items of [[regular,t],[t,regular],[repost,t,regular],[regular,t,repost]]){
   const result=reconcile(items),hits=result.filter(x=>x.qtyEligible);
   assert.equal(hits.length,1);assert.equal(hits[0].lineAmount,1588000);
   assert.equal(hits[0].collection_origin,'catalog');
   assert.equal(JSON.parse(hits[0].source_ledger).length,items.length);
   assert.equal(withTargetedPrices(result).length,1);
   assert.equal(reach(result)[0].台套,1);
  }
 }
 for(const stage of ['更正','废标','撤销','合同解除']){
  const change={...t,stage,recordId:'later',date:'2025-05-03'};
  for(const a of [[c,t,change],[change,t,c]])assert(!reconcile(a).some(x=>x.model_sample_eligible||x.qtyEligible));
 }
 assert(!reconcile([c,{...c,holdForReview:true}]).some(x=>x.qtyEligible));
 assert(reconcile([c,{...t,holdForReview:true,qty:9}])[0].qtyEligible);
 assert.equal(reconcile([{...usRaw,item:'推车式彩超',brand:'迈瑞',model:'TE9'}])[0].portable_flag,null);
 const trial=reach(portable61);
 assert.equal(trial[0].台套,38);assert.equal(trial[0].终端覆盖,null);
 assert.equal(trial[0].项目,new Set(portable61.filter(x=>x.brandKey==='迈瑞').map(x=>x.projectId)).size);
 assert(rankStress(portable61).some(x=>x.剔除维度==='省份'));
 const point=(型号,基期台套,基期均价元,当期均价元)=>({分层:'同型号',品牌:'test',型号,基期台套,基期均价元,当期均价元});
 const bridge=revisionBridge([point('a',1,10,8),point('b',1,10,10),point('exit',2,5,4)],
  [point('a',2,11,8),point('b',1,10,10),point('new',1,8,9)]);
 assert.equal(bridge.共同型号,2);assert.match(bridge.进入,/new/);assert.match(bridge.退出,/exit/);
 assert(Math.abs(bridge.新价原量-100*(18/21-1))<1e-9);
 assert(Math.abs(bridge.更新指数-bridge.原指数-bridge.价格贡献-bridge.权重贡献-bridge.进入贡献-bridge.退出贡献)<1e-9);
}

{
 const {backfillEffect}=await import('../../v2/procurement/model.js');
 const lines=all.filter(x=>x.project==='商财采招-2026-45');
 const cancelled={...lines[0],lot:'3',stage:'废标',recordId:'cancel3'};
 for(const set of [[...lines,cancelled],[cancelled,...lines.slice().reverse()]]){
  const result=reconcile(set),prices=withTargetedPrices(result);
  assert(!result.some(x=>x.qtyEligible||x.amountEligible));
  assert.equal(prices.length,1);assert.equal(prices[0].lineAmount,5980000);
  assert.equal(prices[0].manufacturePlace,'中国');assert.equal(prices[0].brandOrigin,'境外品牌');
  assert.equal(prices[0].date,'2026-07-17');
  assert(!withTargetedPrices(reconcile([...set,{...cancelled,lot:'2'}])).length);
 }
 const raw63=checked.filter(x=>x.contract_ref?.startsWith('ZB26063'));
 assert.equal(sum(raw63,'model_sample_amount'),6260000);
 assert(raw63.every(x=>!x.aspEligible&&x.price_comparability!=='A'));
 const m=reach63(portable61);
 function reach63(g){return [new Set(g.filter(x=>x.brandKey==='迈瑞').map(x=>x.date.slice(0,7))).size,new Set(g.filter(x=>x.brandKey==='开立').map(x=>x.region)).size]}
 assert.deepEqual(m,[9,2]);
 const u=checked.filter(r=>r.category==='超声');
 const b=backfillEffect(u,{基期:'2025-01 至 2025-11',期间:'2026-01 至 2026-11'},'RM6.2');
 assert.equal(b.基期补录,3);assert.equal(b.当期补录,0);
 assert.equal(b.补录前同比.toFixed(2),'5.05');assert.equal(b.补录后同比.toFixed(2),'7.68');
}
