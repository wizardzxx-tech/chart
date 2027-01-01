import {$,el,json,link,btn,fail} from '../assets/workspace.js';
import {download,csvText} from '../assets/research-export.js';
import {plot} from '../assets/chart.js';
import {label,chartImage,chartModel} from '../explorer/compare.js';
import {zip,sheets} from '../explorer/book.js';
const key='health64.templates',draft='health64.draft';
const read=(k,d=[])=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const notice=s=>$('note').textContent=s;
const write=(k,d)=>{try{localStorage.setItem(k,JSON.stringify(d));return true}catch{notice('存储不可用，可先导出模板 JSON。');return false}};
let catalog,defs,active,options=[],generation=0,buffer=[],busy=false,blobURL;
const reviewed=new Set(),today=()=>new Date().toISOString(),safe=x=>x.replace(/[^a-zA-Z0-9一-鿿_.-]/gu,'_').slice(0,48)||'research';
function month(s){if(!s)return '';if(typeof s!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(s))throw Error('日期应为 YYYY-MM');return s}
function clean(s){
 if(typeof s!=='string'||!s.trim()||s.length>60)throw Error('请输入 1–60 字标题');
 return s.trim()
}
function validate(t){
 if(!t||t.version!==1||!Array.isArray(t.charts)||!t.charts.length||t.charts.length>12)throw Error('请选择 1–12 张图，配置版本应为 1');
 return {version:1,name:clean(t.name),from:month(t.from),to:month(t.to),charts:t.charts.map(c=>{
  if(Array.isArray(c.ids)&&new Set(c.ids).size===c.ids.length)c.ids=[...new Set(c.ids.map(id=>catalog.get(id)?.id||id))];
  if(!Array.isArray(c.ids)||!c.ids.length||c.ids.length>8||new Set(c.ids).size!==c.ids.length||c.ids.some(id=>typeof id!=='string'||!catalog.has(id)))throw Error('存在重复、缺失或不可用的固定序列，未替换样本。');
  if(!['value','change','index'].includes(c.mode)||!['all','common'].includes(c.missing)||!['one','two'].includes(c.axes))throw Error('不支持的图表选项');
  return {title:clean(c.title),ids:c.ids.slice(),mode:c.mode,missing:c.missing,axes:c.axes,from:month(c.from),to:month(c.to)}
 })}
}
function fromQuery(raw,title){
 const p=new URLSearchParams(raw),ids=(p.get('ids')||'').split(',');
 return {title:title||catalog.get(ids[0])?.title||'自定义',ids,mode:p.get('mode')||'value',axes:p.get('axes')||'one',missing:p.get('missing')||'all',from:p.get('from'),to:p.get('to')}
}
function presets(){
 const make=(name,codes,metrics)=>({version:1,name,charts:metrics.map(([title,k,b,mode='value'])=>{
  const ids=codes.map(code=>[...catalog.values()].find(r=>r.ticker.startsWith(code)&&r.metric===k&&r.basis===b)?.id);
  return {title,ids,mode,missing:'common',axes:'one'}
 })});
 const sales=['单季度收入同比','revenue','Q','change'],profit=['净利润','net_profit','Q'],cash=['经营现金流','operating_cash_flow','Q'];
 return [
  make('医药行业季度跟踪',['300760','300832','603882','603939'],[sales,profit,cash]),
  make('IVD 试剂与仪器',['300832','603658'],[['试剂收入','ivd_reagent_revenue','FY'],['试剂毛利率','ivd_reagent_margin','FY'],['仪器收入','instrument','FY']]),
  make('ICL 回款与收入',['603882','300244'],[sales,['应收周转天数','dso','TTM'],cash]),
  make('连锁药房',['603939','603233'],[['开店','stores_open','TTM'],['关店','stores_close','TTM'],['单店效率','retail_unit','TTM']]),
  make('血制品',['600161','002880'],[['采浆量','plasma_volume','FY'],['吨浆收入代理','plasma_revenue','FY'],['吨浆毛利代理','plasma_profit','FY']]),
  make('器械全球化',['300760','688271'],[['境外收入增长','device_foreign','FY','change'],['境内收入','device_domestic','FY'],sales])
 ]
}
function choices(value=0){
 options=[...presets(),...read(key)];
 $('choose').replaceChildren(...options.map((t,i)=>new Option((i<6?'预设 · ':'本机 · ')+t.name,String(i))));
 $('choose').add(new Option('编辑中的本机草稿','draft'));$('choose').value=String(value)
}
function invalidate(){
 generation++;buffer=[];$('batch').disabled=true;$('ready').replaceChildren();
 if(blobURL)URL.revokeObjectURL(blobURL);
 notice('配置已更改，点击一键刷新以同步预览和导出。')
}
function protect(fn){return async(...args)=>{if(busy)return;try{await fn(...args)}catch(e){notice(e.message||'操作失败，请重试')}}}
function config(){
 return validate({...active,name:$('name').value,from:$('from').value,to:$('to').value})
}
function control(parent,title,c,k,opts){
 const lab=el('label',title),input=el(opts?'select':'input');input.className=k;
 if(opts)for(const [v,s] of Object.entries(opts))input.add(new Option(s,v));
 else{input.type='month';input.placeholder='YYYY-MM'}
 input.value=c[k]||'';input.oninput=()=>{c[k]=input.value;invalidate()};
 lab.append(input);parent.append(lab)
}
function change(list){
 const next=validate({...config(),charts:list});return apply(next)
}
function apply(t){
 active=validate(t);$('name').value=active.name;$('from').value=active.from;$('to').value=active.to;
 return refresh()
}
async function refresh(){
 const t=config();active=t;invalidate();const stamp=generation;
 for(const old of $('charts').querySelectorAll('.plot'))if(old.data)Plotly.purge(old);
 $('charts').replaceChildren();notice('按需读取固定序列…');write(draft,t);
 const result=[];
 for(const [i,c] of t.charts.entries()){
  const section=el('article'),head=el('div','','chartHead'),title=el('input'),fields=el('div','','tools'),host=el('div','','plot'),caption=el('p'),details=el('details');
  title.value=c.title;title.maxLength=60;title.setAttribute('aria-label','图表标题');title.oninput=()=>{c.title=title.value;invalidate()};
  head.append(el('small',String(i+1).padStart(2,'0')),title);
  const move=step=>{const arr=t.charts.slice();arr.splice(i,1);arr.splice(i+step,0,c);return change(arr)};
  if(i)head.append(btn('上移',protect(()=>move(-1))));
  if(i+1<t.charts.length)head.append(btn('下移',protect(()=>move(1))));
  head.append(btn('复制图',protect(()=>change([...t.charts,c]))),btn('移除图',protect(()=>change(t.charts.filter(x=>x!==c)))));
  control(fields,'口径',c,'mode',{value:'绝对值',change:'同比',index:'指数'});
  control(fields,'期间',c,'missing',{common:'共同期',all:'保留缺口'});control(fields,'轴',c,'axes',{one:'单轴',two:'双轴'});
  control(fields,'开始',c,'from');control(fields,'结束',c,'to');
  const members=c.ids.map(id=>catalog.get(id));details.append(el('summary','固定样本 · '+members.map(x=>x.company||x.title).join(' / ')));
  members.forEach(r=>{const p=el('p');p.append(link(label(r),r.target),' · '+r.scope+' · '+r.unit+' '+(r.compare||''));if(c.ids.length>1)p.append(btn('移除此序列',()=>{c.ids=c.ids.filter(id=>id!==r.id);refresh().catch(e=>notice(e.message))}));details.append(p)});
  const from=[t.from,c.from].sort().at(-1),to=[t.to,c.to].filter(Boolean).sort()[0]||'';
  const view=new URL('../explorer/?'+new URLSearchParams({ids:c.ids.join(','),from,to,mode:c.mode,missing:c.missing,axes:c.axes}),location).href;
  fields.append(link('工作台调整序列 ↗',view));
  section.append(head,fields,details,caption,host);$('charts').append(section);
  const group=c.ids.join(',');
  let model;
  try{model=await chartModel(members,{mode:c.mode,from,to,common:c.missing==='common',dual:c.axes==='two',consent:reviewed.has(group),view})}
  catch(e){model={error:'资源无法加载，请重新载入页面重试。'}}
  if(stamp!==generation)return;
  if(model.error){
   host.hidden=true;caption.textContent=model.error;
   if(model.review){details.open=true;caption.append(btn('已核对范围，分别比较',protect(()=>{reviewed.add(group);return refresh()})))}
   continue
  }
  const escaped=c.title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  model.layout.title.text=escaped+' · '+model.layout.title.text;
  await plot(host,model.traces,model.layout);if(stamp!==generation)return;
  caption.textContent=model.desc;result.push(model)
 }
 if(stamp!==generation)return;
 buffer=result;$('batch').disabled=result.length!==t.charts.length;
 notice('就绪 '+result.length+' / '+t.charts.length+' 图。'+($('batch').disabled?'请处理口径提示或调整区间，未就绪时不导出。':'按当前固定序列导出。'))
}
async function batch(){
 const t=config(),format=$('format').value,time=today(),n=safe(t.name)+'_'+time.slice(0,10),files={},tabs=[],definitions=[];
 if(buffer.length!==t.charts.length)throw Error('请刷新预览');
 const stamp=generation;busy=true;
 try{
 $('batch').disabled=true;
 for(const [i,m] of buffer.entries()){
  const c=t.charts[i],no=String(i+1).padStart(2,'0'),name=no+'_'+safe(c.title);
  notice('生成 '+(i+1)+' / '+buffer.length+' · '+c.title);
  const rows=m.rows.map(x=>({...x,生成时间UTC:time}));
  tabs.push({name:'图'+no,rows});
  for(const r of m.items)definitions.push({工作表:'图'+no,图表:c.title,指标:label(r),ID:r.id,口径:r.scope,单位:r.unit,频率:r.frequency,方法:m.desc,公式:defs[r.id]?.formula||'见逐期明细',类型:r.origin,来源:r.source,生成时间UTC:time});
  if(['all','csv'].includes(format))files[name+'.csv']=csvText(rows);
  for(const ext of ['png','svg'])if(format===ext||format==='all'){
   const uri=await chartImage(m,ext);
   files[name+'.'+ext]=new Uint8Array(await(await fetch(uri)).arrayBuffer())
  }
 }
 if(stamp!==generation)throw Error('配置已变化，刷新后重新导出。');
 let payload,filename;
 if(format==='xlsx'||format==='all'){
  const book=sheets([{name:'口径与来源',rows:definitions},...tabs]);
  if(format==='xlsx'){payload=book;filename=n+'.xlsx'}else files[n+'.xlsx']=new Uint8Array(await book.arrayBuffer())
 }
 if(!payload){
  if(format==='all')files['template.json']=JSON.stringify(t,null,2);
  payload=new Blob([zip(files)],{type:'application/zip'});filename=n+'_'+format+'.zip'
 }
 if(blobURL)URL.revokeObjectURL(blobURL);
 blobURL=URL.createObjectURL(payload);const a=el('a','再次下载 · '+filename);a.href=blobURL;a.download=filename;$('ready').replaceChildren(a);a.click();
 notice('已生成 '+filename+'。若浏览器未自动下载，请点击下方文件名。')
 }finally{busy=false;$('batch').disabled=stamp!==generation}
}
async function start(){
 const [list,map]=await Promise.all(['../catalog/data.json','../metrics/map.json'].map(json));
 catalog=new Map(list.filter(x=>x.kind==='series').map(r=>[r.id,r]));defs=map;
 for(const r of list)for(const id of r.aliases||[])catalog.set(id,r);
 const saved=read('health63.charts');
 $('single').replaceChildren(...saved.map((c,i)=>new Option(c.name,i)));$('append').disabled=!saved.length;if(!saved.length)$('single').add(new Option('尚无已保存图表',''));
 $('append').onclick=protect(()=>{const r=saved[+$('single').value];return change([...active.charts,fromQuery(r.query,r.name)])});
 $('choose').onchange=protect(()=>apply($('choose').value==='draft'?read(draft,options[0]):options[+$('choose').value]));
 for(const k of ['from','to','name'])$(k).oninput=invalidate;
 $('refresh').onclick=protect(refresh);$('batch').onclick=protect(batch);
 $('save').onclick=protect(()=>{const t=config(),list=read(key);if(list.some(r=>r.name===t.name)&&!confirm('覆盖本机同名模板？'))return;
 if(write(key,[t,...list.filter(x=>x.name!==t.name)])){choices(6);write(draft,t);notice('已保存在当前浏览器。')}});
 $('clone').onclick=protect(()=>{const t=config();t.name=t.name.slice(0,54)+' 副本';$('choose').value='draft';return apply(t)});
 $('remove').onclick=protect(()=>{const i=$('choose').selectedIndex-6;if(i>=0&&i<read(key).length&&confirm('删除所选本机模板？')&&write(key,read(key).filter((_,j)=>i!==j))){choices();return apply(options[0])}});
 $('json').onclick=protect(()=>{const t=config();download(safe(t.name)+'.json',JSON.stringify(t,null,2),'application/json')});
 $('import').onchange=protect(async e=>{const f=e.target.files[0];if(!f)return;e.target.value='';if(f.size>100000)throw Error('仅接受 100 KB 内的配置');
 const t=validate(JSON.parse(await f.text()));$('choose').value='draft';return apply(t)});
 choices();
 const q=new URLSearchParams(location.search),idx=Number(q.get('preset'));
 if(q.has('add')){
  const c=fromQuery(q.get('add')),existing=read(draft,null);
  const t=existing&&confirm('加入上次编辑的模板？取消将新建模板。')?existing:{version:1,name:'自定义研究',charts:[]};
  history.replaceState(null,'',location.pathname);$('choose').value='draft';
  return apply({...t,charts:[...t.charts,c]})
 }
 $('choose').value=String(options[idx]?idx:0);await apply(options[+$('choose').value])
}
start().catch(e=>fail(e))
