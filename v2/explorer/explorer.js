import {$,el,link,btn,norm,table,json,fail} from '../assets/workspace.js';
import {periodKey,loadSeries} from '../assets/research-series.js';
import {download,exportCsv} from '../assets/research-export.js';
import {line,plot,theme} from '../assets/chart.js';
import {selected,storeKey} from '../assets/basket.js';
const controls=['mode','from','to','missing','axes'],params=new URLSearchParams(location.search),bookKey='health63.charts';
const label=r=>((r.company&&!r.title.includes(r.company)?r.company+' · ':'')+r.title);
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
function periods(keys,freq){
 const a=unique(keys).sort(),step={'月度':1,'季度':3,'半年度':6,'半年':6,'年度':12}[freq];
 if(!a.length||!step)return a;
 const serial=p=>+p.slice(0,4)*12+Number(p.slice(5,7))-1;
 const min=serial(a[0]),max=serial(a.at(-1));
 const jump=freq==='半年'&&a.every(p=>p.endsWith('-06'))?12:step;
 for(let m=min;m<=max;m+=jump)a.push(Math.floor(m/12)+'-'+String(m%12+1).padStart(2,'0'));
 return unique(a).sort()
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
 if(from&&to&&from>to)return stop('结束时间不能早于开始时间。');
 const freq=items[0].frequency;
 const units=items.map(r=>mode==='index'?'指数':mode==='change'?r.change_unit||'%':r.unit);
 const kinds=unique(units),currencies=unique(items.map(x=>x.currency).filter(Boolean));
 const scopes=unique(items.map(x=>[x.scope,x.basis,x.origin,x.compare].join('/')));
 if(items.length>1&&items.some(x=>x.compare==='不可比'))return stop('存在下限或不可比披露，请单独查看。');
 const meta=el('details');meta.append(el('summary','统计范围与来源 · '+items.length+' 条'));
 for(const r of items)meta.append(el('p',label(r)+' · '+r.frequency+' · '+r.unit+' · '+r.scope+' · '+(r.origin||'')+' '+(r.compare||'')),link('原图及证据',r.target));
 $('data').append(meta);
 if(items.some(x=>x.frequency!==freq))return stop('频率不一致。请选择相同频率，不自动重采样。');
 if(currencies.length>1&&mode==='value')return stop('币种不一致。请改用同比或基期指数，不自动换汇。');
 if(kinds.length>2||kinds.length===2&&!dual)return stop('单位不兼容。两种单位可启用双轴，三种以上请拆图。');
 if(mode==='index'&&dual)return stop('基期指数共用一个坐标轴，请切换单轴。');
 if(scopes.length>1||currencies.length>1){
  meta.open=!consent;
  risk.append(el('p','各序列统计范围或币种不同，按原口径分别展示，不合并、不换算。'));
  if(!consent){risk.append(btn('已核对范围，分别比较',()=>{consent=true;refresh()}));return}
 }
 risk.append(el('small','读取所选数据…'));
 const series=await Promise.all(items.map(loadSeries));if(version!==ticket)return;
 risk.lastChild.remove();
 const dicts=series.map(rows=>new Map(rows.map(r=>[periodKey(r.p).slice(0,freq==='周度'?10:7),r])));
 if(dicts.some((m,i)=>m.size!==series[i].length))return stop('同一期有多条记录，请回原表核对。');
 const calendar=periods(dicts.flatMap(m=>[...m.keys()]),freq).filter(p=>(!from||p.slice(0,7)>=from)&&(!to||p.slice(0,7)<=to));
 const field=mode==='change'?'change':'v';
 const base=mode==='index'?calendar.find(p=>dicts.every(m=>m.get(p)?.v>0)):null;
 if(mode==='index'&&!base)return stop('范围内没有共同正值基期。');
 const dates=calendar.filter(p=>!common||dicts.every(m=>Number.isFinite(m.get(p)?.[field])));
 if(!dates.length)return stop('该范围没有可比较的观测。请放宽日期或保留缺口。');
 const range=dates[0]+' 至 '+dates.at(-1),method=base?base+' = 100':mode==='change'?'原表同比或同比差额':'原始值';
 const rows=[],axes=items.map((_,i)=>dual&&(kinds.length===2?units[i]!==kinds[0]:i>0)?'y2':'y');
 const visible=new Set(dates);
 const traces=items.map((r,i)=>{
  const m=dicts[i],x=[],y=[];
  for(const p of calendar){
   const pt=m.get(p),show=visible.has(p),raw=pt?.[field];
   const v=Number.isFinite(raw)?base?raw/m.get(base).v*100:raw:null;
   rows.push({序列ID:r.id,指标:label(r),公司:r.company,代码:r.ticker,期间:pt?.p||p,频率:freq,范围:range,原值:pt?.v,原单位:r.unit,币种:r.currency,
    图示值:show?v:null,图示单位:units[i],坐标轴:axes[i]==='y'?'左':'右',口径类型:r.origin,可比性:r.compare,计算:method,状态:!pt?'缺记录':v===null?'缺可比值':!show?'非共同期排除':'有值',
    统计口径:r.scope,基期依据:pt?.change_basis,限定:pt?.qualifier,质量:pt?.quality,修订:pt?.revision,同比状态:pt?.change_state,来源:pt?.source,来源日期:pt?.updated,视图:location.href});
   if(show||p>dates[0]&&p<dates.at(-1)){x.push(p);y.push(show?v:null)}
  }
  const trace=line((axes[i]==='y2'?'右 · ':'')+label(r),x,y,i);
  trace.yaxis=axes[i];return trace
 });
 if(!traces.some(t=>t.y.some(Number.isFinite)))return stop('所选口径暂无可展示数值。');
 const layout=theme(kinds[0],method+'　·　'+freq);layout.xaxis.categoryorder='array';layout.xaxis.categoryarray=traces[0].x;
 if(axes.includes('y2'))layout.yaxis2={overlaying:'y',side:'right',showgrid:false,automargin:true,title:{text:kinds.at(-1)}};
 const gaps=rows.filter(r=>r.状态!=='有值').length;
 const desc=[range,method,common?'仅共同可比期':'缺口留空',gaps+' 个缺失或排除项'].join(' · ');
 if(ticket!==version)return;host.hidden=false;await plot(host,traces,layout);if(ticket!==version)return;
 $('caption').textContent=desc;
 const sources=unique(rows.filter(r=>r.来源).map(r=>new URL(r.来源,location).hostname));
 async function image(format){
  const foot=[desc];
  for(let i=0;i<sources.length;i+=4)foot.push((i?'':'来源 ')+sources.slice(i,i+4).join(' / '));
  const extra=Math.max(0,items.length-3)*26+(foot.length-2)*30;
  const opts={...layout,width:1550,height:930+extra,margin:{l:100,t:86,b:220+extra,r:95},font:{...layout.font,size:17},
   legend:{orientation:'h',y:-.15},annotations:foot.map((text,i)=>({text,xref:'paper',yref:'paper',x:0,y:0,yshift:-155-Math.max(0,items.length-3)*26-i*30,showarrow:false,xanchor:'left',font:{size:15}}))};
  const tmp=el('div');tmp.style='position:absolute;left:-9999px;width:1550px;height:930px';document.body.append(tmp);
  try{
   await plot(tmp,traces,opts);
   const data=await Plotly.toImage(tmp,{format,width:1550,height:opts.height,scale:format==='png'?2:1});
   const a=link('','');a.href=data;a.download='research.'+format;a.click();
  }catch(e){fail(e,risk)}finally{Plotly.purge(tmp);tmp.remove()}
 }
 $('outputButtons').append(btn('CSV',()=>exportCsv('research.csv',rows)),btn('Excel',async()=>{
   try{const {workbook}=await import('./book.js');download('research.xlsx',workbook(rows),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}catch(e){fail(e,risk)}
 }),btn('高清 PNG',()=>image('png')),btn('SVG',()=>image('svg')));
 const details=el('details');details.append(el('summary','底层数据与缺失状态 · '+rows.length+' 行'),table(['期间','指标','显示值','单位','状态','来源'],rows.map(r=>[r.期间,r.指标,readable(r.图示值),r.图示单位,r.状态,r.来源?link('原文 ↗',r.来源):'—'])));$('data').append(details)
}
async function start(){
 catalog=(await json('../catalog/data.json')).filter(x=>x.kind==='series');
 for(const r of catalog)r.words=norm([r.title,r.company,r.ticker,r.source,r.scope,r.sector,r.id].join(' '));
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
 picked=ids.map(id=>catalog.find(r=>r.id===id)).filter(Boolean).slice(0,8);
 $('note').textContent=ids.length!==picked.length?'部分序列不存在或超过上限。':'从数据目录、公司和专题图表加入比较，共享同一组选择。';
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
