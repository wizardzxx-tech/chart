import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildIndex,compare} from '../../v2/drugs/trade-model.js';
const root=resolve('v2');
const read=f=>JSON.parse(readFileSync(root+'/innovative-drugs/data/'+f,'utf8'));
const sales=read('product_sales.json').parts.flatMap(f=>read(f).records);
const index=buildIndex(sales);
// Novo Q1 2025 workbook, New sales split - comparatives. Keep historical disclosures.
const {aligned,rolling}=await import(pathToFileURL(root+'/drugs/sales-scope.js'));
const intl2025=[];
for(const id of ['ozempic','wegovy','saxenda','xultophy','victoza','rybelsus']){
 const rows=index.get(id).sales.filter(r=>r.region==='intl');
 const result=compare([{id,rows}],{region:'intl'})[0].rows.filter(x=>x.r.period.startsWith('2025'));
 assert.equal(result.length,7);
 for(const x of result){
  const old=rows.find(r=>r.period===x.prev.period&&r.window===x.r.window);
  assert.equal(old.million,x.prev.original);
  assert.equal(x.baseKind,x.r.window==='quarter'||x.r.period.endsWith('4')?'restated':'derived');
  assert.equal(x['同比增量'],x.r.million-x.prev.million);
  assert.equal(aligned(x.r,{...old,currency:'USD'}),null);
 }
 intl2025.push(...result)
}
assert.equal(intl2025.filter(x=>x.prev.original!==x.prev.million).length,41);
assert.equal(intl2025.filter(x=>100*(x.r.million/x.prev.original-x.r.million/x.prev.million)>10).length,13);
const ozQ3=intl2025.find(x=>x.r.period==='2025Q3'&&x.r.window==='quarter');
assert.deepEqual([ozQ3.prev.original,ozQ3.prev.million,ozQ3['同比增量'],ozQ3['同比 %'].toFixed(2)],[6963,8730,742,'8.50']);
const roll=rolling(index.get('ozempic').sales.filter(x=>x.region==='intl'));
assert.equal(roll.find(x=>x.period==='2025Q3').million,9117+29151);
assert.equal(roll.find(x=>x.period==='2025Q4').prior.million,36140);
assert.equal(index.get('ozempic').sales.find(x=>x.id==='novo/ozempic/us/2026Q3/quarter/reported').million,19205);
assert.equal(aligned({...ozQ3.r,geo_scope:'US and International excluding Canada'},ozQ3.prev),null);
assert.equal(aligned({...ozQ3.r,geo_scope:'U.S. and International'},ozQ3.prev).million,8730);
const regional=sales.filter(r=>r.company_id==='novo'&&r.period==='2026Q3'&&r.region!=='world'&&r.million);
assert.equal(regional.length,105);
assert(regional.every(x=>Math.abs(x.million)<200000));

const {growth,composition,ratio}=await import('../../v2/drugs/sales-calcs.js');
const novo=sales.filter(x=>x.company_id==='novo');
const mix=composition(novo);
const oz=novo.find(x=>x.id==='novo/ozempic/world/2026Q3/quarter/reported');
assert.deepEqual([mix.get(oz).components.length,mix.get(oz).denominator,mix.get(oz).share.toFixed(2)],[6,60895,'48.78']);
for(const [key,n] of [['wegovy/china-region/2025Q4',-154],['rybelsus/china-region/2026Q2',-25],['victoza/us/2026Q3',-81]]){
 const row=novo.find(x=>x.id==='novo/'+key+'/quarter/reported');
 const prev=novo.find(x=>x.id===row.id.replace(row.period.slice(0,4),Number(row.period.slice(0,4))-1));
 assert.equal(row.million,n);
 assert.equal(mix.get(row).share,null);
 if(prev){const c=growth(row,aligned(row,prev));assert.deepEqual([c.state,c.yoy,c.delta],['NM',null,n-aligned(row,prev).million])}
}
for(const [a,b,expected,state] of [[3,0,null,'NM'],[2,-1,null,'NM'],[2,2,0,'可比'],[0,2,-100,'可比'],[1,null,null,'缺失']]){
 const c=growth({million:a},{million:b});assert.deepEqual([c.yoy,c.state],[expected,state]);
}
assert.equal(ratio(120,100),null);
const clone=(product_id,million,fields)=>({...oz,product_id,million,...fields});
const partial=[clone('saxenda',2),clone('novo-obesity-combined',5),clone('alliance',200,{income_type:'royalty'}),clone('x',4)];
assert.equal(composition(partial).get(partial.at(-1)).denominator,9);
assert.equal(composition([...partial,clone('wegovy',6)]).get(partial.at(-1)).denominator,12);
for(const set of [novo,rolling(novo)]){
 const sums=new Map();
 for(const [row,x]of composition(set)){
  if(x.share==null)continue;
  assert(x.share>=0&&x.share<=100);
  const key=[row.company_id,row.region,row.basis,row.period,row.currency,row.window].join('/');
  sums.set(key,(sums.get(key)||0)+x.share);
 }
 assert(sums.size>10);
 for(const total of sums.values())assert(Math.abs(total-100)<1e-7);
}
