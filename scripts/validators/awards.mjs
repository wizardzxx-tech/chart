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
