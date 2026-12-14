import {$,el,link,btn,table,fail,json,norm} from '../assets/workspace.js';
import {exportCsv,download,csvText} from '../assets/research-export.js';
export {$,el,link,btn,table,fail,json,norm,download,csvText,exportCsv};
export const q=new URLSearchParams(location.search),D=$('out'),F=$('filters'),msg=t=>$('note').textContent=t;
export const url=(view,o={})=>'?'+new URLSearchParams({view,...o}),go=(label,v,o)=>link(label,url(v,o));
export const unique=a=>[...new Set(a.filter(Boolean))],fmt=(a,n=2)=>Number.isFinite(a)?a.toLocaleString('en-US',{maximumFractionDigits:n}):'—';
export function box(...items){const x=el('div','','pills');x.append(...items);return x}
export function details(label,...items){const x=el('details');x.append(el('summary',label),...items);return x}
export const raw=r=>details('原始字段',el('pre',JSON.stringify(r,null,2)));
export const note=t=>el('p',t,'hint'),h=t=>el('h2',t);
export function field(key,title,choices,value='',type='search',host=F){
 const l=el('label',title),x=el(choices?'select':'input');x.id=key;
 if(choices)for(const i of choices)x.add(new Option(...(Array.isArray(i)?i:[i,i])));
 else x.type=type;
 x.value=q.get(key)??value;if(choices&&!x.value&&![...x.options].some(o=>o.value===''))x.selectedIndex=0;
 l.append(x);host.append(l);return x
}
export function bind(fn,fields=F){
 const run=()=>{for(const x of fields.querySelectorAll('input,select'))if(x.id)x.value?q.set(x.id,x.value):q.delete(x.id);
 history.replaceState(null,'','?'+q);Promise.resolve().then(fn).catch(e=>fail(e))};
 fields.addEventListener('input',run);return run
}
export const all=(label,arr)=>[[label,''],...arr],lookup=rows=>Object.fromEntries(rows.map(x=>[x.id,x]));
export async function records(k,ids){
 const base='../innovative-drugs/data/',data=await json(base+k+'.json');
 if(!data.parts)return data.records;
 let paths=data.parts;
 if(ids){const map=await json(k+'-lookup.json');paths=unique(ids.map(i=>data.parts[map[i]]))}
 const rows=(await Promise.all(paths.map(p=>json(base+p)))).flatMap(x=>x.records);
 if(!ids)return rows;const wanted=new Set(ids);return rows.filter(x=>wanted.has(x.id))
}
export async function tables(keys){return Object.fromEntries(await Promise.all(keys.split(' ').map(async k=>[k,await records(k)])))}
export async function init(){
 const [I,L,t]=await Promise.all([json('../drugs/index.json'),json('../drugs/links.json'),tables('companies molecules indications targets products')]);
 const A={...I,...t,L};for(const k in t)A[k+'By']=lookup(t[k]);
 A.drug=m=>A.drugs[m]?go(A.moleculesBy[m].name,'drug',{m}):el('small',m||'未绑定');
 A.disease=i=>A.indicationsBy[i]?go(A.indicationsBy[i].name,'land',{i:A.indicationsBy[i].disease_id}):el('small',i||'未绑定');
 A.target=t=>go(A.targetsBy[t]?.name||t,'land',{target:t});
 A.company=c=>A.companiesBy[c]?.name||({'3sbio':'三生制药',systimmune:'SystImmune · 百利天恒体系'})[c]||c||'—';
 A.matches=(m,s)=>{let a=A.moleculesBy[m],b=A.drugs[m];return a&&[m,a.name,...a.aliases,...b.aliases,...b.brands.map(k=>A.productsBy[k].name),...b.companies.flatMap(k=>[A.company(k),k,A.tickers[k]]),...b.targets.map(k=>A.targetsBy[k].name)].some(x=>norm(x).includes(norm(s)))};
 return A
}
export async function sources(rows,L){
 const s={...lookup(await records('sources',unique(rows.flatMap(r=>[r.source_id,r.baseline_source_id])))),...L.evidence};
 return r=>{const a=s[r.source_id],u=a?.url||r.url;return u?box(link('原文 ↗',u),el('small',r.locator||r.source_locator||a?.locator||a.title||''),details('凭据',el('pre',JSON.stringify(a||r,null,2)))):'待核实'}
}
export const section=(title,header,rows,empty='暂无已关联披露')=>{D.append(h(title+' · '+rows.length),rows.length?table(header.split(' '),rows):el('p',empty))};
