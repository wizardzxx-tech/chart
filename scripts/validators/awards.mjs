import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reconcile,key,monthRows,stats,concentration,exportRows} from '../../v2/procurement/model.js';
const rows=JSON.parse(fs.readFileSync('v2/medical-devices/purchases.json','utf8'));
const a=reconcile(rows),ok=a.filter(x=>x.amountEligible);
assert.equal(a.slice(0,44).filter(x=>x.amountEligible).length,31);
assert.equal(a.find(r=>r.model.replace(/\s/g,'')==='uCT768'&&r.amount===3985000)?.decision,'量价不符');
assert.equal(new Set(ok.map(key)).size,ok.length);
for(const r of ok){
 assert.equal(r.amount,r.qty*r.unitPrice);
 assert(!r.bundle&&r.stage==='中标'&&r.sha256&&r.url.startsWith('https://'));
}
const x=a.find(x=>x.model==='MAGLUMI X8');
assert.equal(x.unitPrice,629800);
const mixed=a.filter(x=>x.project==='QTJT2026110301');
assert.equal(stats(mixed).台套,2);assert.equal(stats(mixed).金额元,null);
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
