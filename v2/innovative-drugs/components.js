export const tables=['molecules','targets','molecule_targets','products','companies','commercial_rights',
  'indications','trials','trial_arms','trial_results','regulatory_events','product_sales','utilization_pricing',
  'licensing_deals','patent_exclusivity','catalysts','sources'];
const pending=new Map();
export function readAsset(path){
  const url=new URL(path,import.meta.url);
  if(!pending.has(url.href))pending.set(url.href,fetch(url).then(response=>{
    if(!response.ok)throw Error(`HTTP ${response.status} · ${url.pathname}`);
    return response.json();
  }).catch(error=>{pending.delete(url.href);throw error;}));
  return pending.get(url.href);
}
export const table=name=>readAsset(`data/${name}.json`).then(data=>data.parts
  ?Promise.all(data.parts.map(part=>readAsset(`data/${part}`))).then(files=>files.flatMap(f=>f.records))
  :data.records);
export const index=rows=>new Map(rows.map(row=>[row.id,row]));
export const el=(id)=>document.getElementById(id);
const nf=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
export const fmt=x=>Number.isFinite(x)?nf.format(x):'—';
export const pct=x=>Number.isFinite(x)?`${x>=0?'+':''}${fmt(x)}%`:'缺少可比同期';
export const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeUrl=s=>typeof s==='string'&&s.startsWith('https://')?escape(s):'';
export const colors=['#116e65','#355e93','#9c552b','#8253a1','#28758d','#98692c','#42663b','#ba485d','#786358','#546d7b'];

export function option(id,label,options,selected){
  return `<label>${escape(label)}<select id="${id}">${options.map(([id,name])=>`<option value="${escape(id)}"${id===selected?' selected':''}>${escape(name)}</option>`).join('')}</select></label>`;
}
export const all=label=>['all',label||'全部'];
export const pairs=values=>values.map(x=>[x,x]);
export function checks(id,label,options){
  return `<details id="${id}"><summary>${escape(label)}</summary><div class="checks">${options.map(([k,name])=>
    `<label class="inline"><input type="checkbox" value="${escape(k)}">${escape(name)}</label>`).join('')}</div></details>`;
}
export const selected=id=>Array.from(el(id).querySelectorAll('input:checked'),x=>x.value);
export function sourceLink(url,label='原始来源'){
  return safeUrl(url)?`<a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`:'';
}
export function rowTable(headers,rows){
  if(!rows.length)return '<p class="muted">当前筛选下暂无已核实数据。</p>';
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${headers.map(x=>`<th>${escape(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${x??'—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
export async function chart(id,traces,{x='',y='',height=420,...extra}={}){
  // The local Plotly vendor script is shared with the main dashboard.
  const graph=el(id);
  if(!window.Plotly)await new Promise(resolve=>addEventListener('load',resolve,{once:true}));
  const sales=id==='sales-chart'||id==='ad-sales-chart';
  const axes={automargin:true,zerolinecolor:'#8da7a2',zerolinewidth:1.4,gridcolor:'#e7eeee'};
  const layout={height,margin:{l:72,r:18,t:18,b:70},paper_bgcolor:'#fff',plot_bgcolor:'#fff',showlegend:true,
    legend:{orientation:'h',y:-.19,font:{size:12}},font:{family:'system-ui, sans-serif',color:'#183542',size:13},
    xaxis:{...axes,title:x},yaxis:{...axes,title:y},hovermode:'closest',...extra};
  if(sales){
    layout.hovermode='x';
    layout.xaxis.showgrid=false;
    layout.xaxis.automargin=true;
    layout.yaxis.separatethousands=true;
    if(y.includes('%')) layout.yaxis.ticksuffix='%';
    if(!layout.title) layout.margin.t=24;
    else layout.margin.t=Math.max(layout.margin.t,48);
    traces=traces.map(t=>{
      if(t.type!=='scatter'||!t.mode?.includes('markers'))return t;
      const last=t.y.findLastIndex(Number.isFinite);
      return {...t,line:{...t.line,width:2.4},marker:{...t.marker,opacity:1,
        size:t.y.map((v,i)=>i===last?10:5),line:{width:1,color:'#fff'}}};
    });
  }
  if(!traces.length)layout.annotations=[{text:'当前筛选下暂无已核实数据',xref:'paper',yref:'paper',x:.5,y:.5,showarrow:false}];
  await window.Plotly.react(graph,traces,layout,{responsive:true,displayModeBar:false,displaylogo:false});
  return graph;
}
export function handlePoint(graph,callback){
  graph.removeAllListeners?.('plotly_click');
  graph.on('plotly_click',event=>{if(event.points[0])callback(event.points[0]);});
}
export function openLazy(detailsId,load,hash){
  const details=el(detailsId);
  let request;
  const run=()=>{
    if(details.open&&!request)request=load().catch(error=>{
      details.insertAdjacentHTML('beforeend',`<p role="alert">${escape(error.message)}。重新展开可重试。</p>`);
      request=null;
    });
  };
  details.addEventListener('toggle',run);
  if(location.hash===hash)details.open=true;
  run();
}
