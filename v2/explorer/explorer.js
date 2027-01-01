import {$,el,link,btn,norm,table,json,fail} from '../assets/workspace.js';
import {label,chartModel,chartImage} from './compare.js';
import {download,exportCsv} from '../assets/research-export.js';
import {plot} from '../assets/chart.js';
import {selected,storeKey} from '../assets/basket.js';
const controls=['mode','from','to','missing','axes'],params=new URLSearchParams(location.search),bookKey='health63.charts';
const readable=x=>Number.isFinite(x)?x.toLocaleString('zh-CN',{maximumFractionDigits:3}):'—';
const unique=a=>[...new Set(a)];
let picked=[],catalog=[],version=0,limit=12,consent=false;
function saveBasket(){try{localStorage.setItem(storeKey,JSON.stringify(picked.map(x=>x.id)))}catch{$('note').textContent='本地存储不可用，请复制链接。'}}
function saveURL(){
 const q=new URLSearchParams({ids:picked.map(x=>x.id).join(',')});
 for(const id of [...controls,'query','sector','freq','year'])if($(id).value)q.set(id,$(id).value);
 history.replaceState(null,'','?'+q)
}
function charts(){try{return JSON.parse(localStorage.getItem(bookKey)||'[]')}catch{return []}}
function saved(){
 $('saved').replaceChildren(new Option('选择本地图表',''),...charts().map((v,i)=>new Option(v.name,String(i))));
}
function updateBooks(entries){
 try{localStorage.setItem(bookKey,JSON.stringify(entries));saved();$('note').textContent='已更新当前浏览器中的图表。'}catch{fail('storage')}
}
function change(list){
 if(list.length>8){$('note').textContent='已达 8 条上限，请先移除序列。';return}
 picked=list;consent=false;saveBasket();search();refresh()
}
function search(){
 const words=$('query').value.split(/\s+/).map(norm).filter(Boolean);
 const url=new URL(location);
 for(const id of ['query','sector','freq','year'])if($(id).value)url.searchParams.set(id,$(id).value);else url.searchParams.delete(id);
 history.replaceState(null,'',url);
 const rows=catalog.filter(r=>(!$('freq').value||r.frequency===$('freq').value)&&(!$('sector').value||r.topic===$('sector').value)
 &&(!$('year').value||r.years.includes(+$('year').value))&&words.every(w=>r.words.includes(w)));
 $('count').textContent=rows.length?'匹配 '+rows.length+' 条 · 按需加载选中的序列':'暂无匹配序列，请调整筛选条件。';
 $('results').replaceChildren(table(['操作','公司与指标','行业','频率','单位','首末期','来源'],rows.slice(0,limit).map(r=>[
  btn(picked.includes(r)?'移除':'添加',()=>change(picked.includes(r)?picked.filter(x=>x!==r):[...picked,r]),picked.includes(r)?'active':''),
  link(label(r),r.target),r.sector,r.frequency,r.unit,r.first+' 至 '+r.latest,r.source?link(new URL(r.source,location).hostname,r.source):'—'])));
 $('more').hidden=rows.length<=limit
}
function refresh(){
 const ticket=++version;draw(ticket).catch(e=>{if(ticket===version)fail(e,$('risk'))})
}
async function draw(ticket){
 saveURL();const items=picked.slice(),host=$('canvas'),risk=$('risk');
 $('picked').replaceChildren(...items.map(r=>btn(label(r)+' ×',()=>change(picked.filter(x=>x!==r)))));
 $('outputButtons').replaceChildren();$('data').replaceChildren();host.hidden=true;risk.replaceChildren();$('caption').textContent='';
 const stop=t=>{risk.textContent=t};
 if(!items.length){$('picker').open=true;return stop('请从目录添加序列，或从公司页面带入同行组合。')}
 const mode=$('mode').value,common=$('missing').value==='common',from=$('from').value,to=$('to').value,dual=$('axes').value==='two';
 const meta=el('details');meta.append(el('summary','统计范围与来源 · '+items.length+' 条'));
 for(const r of items)meta.append(el('p',label(r)+' · '+r.frequency+' · '+r.unit+' · '+r.scope+' · '+(r.origin||'')+' '+(r.compare||'')),link('原图及证据',r.target));
 $('data').append(meta);
 risk.append(el('small','读取所选数据…'));
 const model=await chartModel(items,{mode,from,to,common,dual,consent});
 if(ticket!==version)return;
 risk.replaceChildren();
 if(model.error){
  stop(model.error);
  if(model.review){meta.open=true;risk.append(btn('已核对范围，分别比较',()=>{consent=true;refresh()}))}
  return
 }
 const {rows,traces,layout,desc}=model;
 if(consent)risk.textContent='按各自统计口径独立展示。';
 host.hidden=false;await plot(host,traces,layout);if(ticket!==version)return;
 $('caption').textContent=desc;
 async function image(format){
  try{const a=link('','');a.href=await chartImage(model,format);a.download='research.'+format;a.click()}
  catch(e){fail(e,risk)}
 }

 $('outputButtons').append(btn('CSV',()=>exportCsv('research.csv',rows)),btn('Excel',async()=>{
   try{const {workbook}=await import('./book.js');download('research.xlsx',workbook(rows),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}catch(e){fail(e,risk)}
 }),btn('高清 PNG',()=>image('png')),btn('SVG',()=>image('svg')),link('加入研究模板','../templates/?add='+encodeURIComponent(location.search)));
 const details=el('details');details.append(el('summary','底层数据与缺失状态 · '+rows.length+' 行'),table(['期间','指标','显示值','单位','状态','来源'],rows.map(r=>[r.期间,r.指标,readable(r.图示值),r.图示单位,r.状态,r.来源?link('原文 ↗',r.来源):'—'])));$('data').append(details)
}
async function start(){
 catalog=(await json('../catalog/data.json')).filter(x=>x.kind==='series');
 for(const r of catalog)r.words=norm([r.title,r.company,r.ticker,r.source,r.scope,r.sector,r.id,...(r.aliases||[])].join(' '));
 for(const [id,key]of [['freq','frequency'],['sector','topic']]){
  $(id).add(new Option('全部',''));
  for(const [v,name]of new Map(catalog.map(x=>[x[key],id==='sector'?x.sector:x.frequency])))$(id).add(new Option(name,v));
 }
 for(const id of ['query','year','sector','freq'])$(id).oninput=()=>{limit=12;search()};
 $('more').onclick=()=>{limit+=24;search()};
 for(const id of [...controls,'query','sector','freq','year']){
  if(params.has(id)&&($(id).tagName==='INPUT'||[...$(id).options].some(o=>o.value===params.get(id))))$(id).value=params.get(id);
  if(controls.includes(id))$(id).onchange=()=>{consent=false;refresh()}
 }
 const ids=params.has('ids')?unique(params.get('ids').split(',').filter(Boolean)):selected();
 picked=[...new Set(ids.map(id=>catalog.find(r=>r.id===id||r.aliases?.includes(id))).filter(Boolean))].slice(0,8);
 if(!params.has('ids')&&picked.length&&picked.length<=ids.length&&ids.some(id=>picked.some(r=>r.aliases?.includes(id)))){
  try{localStorage.setItem(storeKey,JSON.stringify(picked.map(r=>r.id)))}catch{}
 }
 $('note').textContent=ids.some(id=>!picked.some(r=>r.id===id||r.aliases?.includes(id)))?'部分序列不存在或超过上限。':'从数据目录、公司和专题图表加入比较，共享同一组选择。';
 $('picker').open=!picked.length||(!params.has('ids')&&params.has('query'));
 $('clear').onclick=()=>change([]);
 saved();
 $('save').onclick=()=>{
  if(!picked.length)return;
  const name=prompt('给图表命名',label(picked[0]));if(!name?.trim())return;
  const list=charts();if(list.some(r=>r.name===name)&&!confirm('覆盖同名图表？'))return;
  updateBooks([{name,query:location.search},...list.filter(r=>r.name!==name)]);$('saved').value='0'
 };
 $('restore').onclick=()=>{if($('saved').value!=='')location.search=charts()[+$('saved').value].query};
 $('forget').onclick=()=>{if($('saved').value!==''&&confirm('删除所选本地图表？'))updateBooks(charts().filter((_,i)=>i!==+$('saved').value))};
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$('note').textContent='已复制公开视图链接，不含本地图表名称。'}catch{prompt('复制公开视图链接',location.href)}};
 search();refresh()
}
start().catch(e=>fail(e))
