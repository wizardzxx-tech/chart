import {el,btn,link,json} from './workspace.js';
const base=new URL('../',import.meta.url),home=document.getElementById('personal');
const section=location.pathname.slice(base.pathname.length).split('/')[0],here=location.href;
const style=el('style','.research-nav{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin:12px auto;max-width:1120px;padding:6px 12px;font:14px/1.6 sans-serif;color:#176d65}.research-nav a{color:inherit}.research-nav button{border:1px solid #b7d3cb;background:#f4faf8;color:inherit;border-radius:7px;cursor:pointer;font:inherit;padding:5px 9px}.home-work{margin:16px auto!important}.home-work .panel{margin:0}.home-work .row{gap:16px}#personal button{font-size:13px;min-height:30px;padding:3px 8px}#personal p,#brief p{font-size:15px}#personal a{overflow-wrap:anywhere}');
document.head.append(style);
function get(k){try{const v=JSON.parse(localStorage.getItem('health63.'+k)||'[]');return Array.isArray(v)?v.filter(r=>r&&typeof r.url==='string'&&r.url.startsWith(base.href)):[]}catch{return []}}
function save(k,items){try{localStorage.setItem('health63.'+k,JSON.stringify(items));return true}catch{return false}}
function title(){return document.title.split(' · ')[0]+' '+(new URL(location).searchParams.get('q')||'')}
function record(k,url=location.href){return save(k,[{url,name:title()},...get(k).filter(x=>x.url!==url)].slice(0,k==='recent'?12:100))}
function toggle(k,name,host){
 const url=()=>k==='follow'?new URL('companies/?ticker='+(new URL(location).searchParams.get('ticker')||'300760.SZ'),base).href:location.href;
 const active=()=>get(k).some(r=>r.url===url());
 const b=btn(name,()=>{const u=url();const ok=active()?save(k,get(k).filter(x=>x.url!==u)):record(k,u);b.textContent=ok?(active()?'取消'+name:name):'本地存储不可用'});
 if(active())b.textContent='取消'+name;host.append(b)
}
if(!home){
 const host=el('nav','','research-nav');host.setAttribute('aria-label','研究工作台');
 for(const [text,url]of [['工作台',''],['跨专题搜索','search/'],['研究公司','companies/'],['指标矩阵','metrics/'],['经营驱动','models/'],['图表工作台','explorer/'],['动态中心','whats-new/']])host.append(link(text,new URL(url,base)));
 toggle('star','收藏视图',host);
 if(section==='companies')toggle('follow','关注公司',host);
 const share=btn('分享链接',async()=>{try{await navigator.clipboard.writeText(location.href);share.textContent='已复制'}catch{prompt('复制公开视图链接',location.href)}});
 host.append(share);
 const nav=document.querySelector('nav.site-nav');
 if(nav)nav.after(host);else document.body.prepend(host);
 window.addEventListener('pagehide',()=>record('recent'));
}else{
 function render(){
  home.replaceChildren(el('small','仅保存在当前浏览器，不会同步。'));
  for(const [k,label]of [['follow','关注公司'],['star','收藏视图'],['recent','最近浏览']]){
   const items=get(k),group=el('details');group.open=k==='follow';group.append(el('summary',label+' · '+items.length));
   if(!items.length)group.append(el('p','暂无记录'));
   for(const item of items){const row=el('div','','row');row.append(link(item.name,item.url),btn('移除',()=>{save(k,items.filter(i=>i.url!==item.url));render()}));group.append(row)}
   home.append(group)
  }
 }
 render();window.addEventListener('pageshow',render);
 const brief=document.getElementById('brief');
 json('whats-new/feed.json').then(rows=>{
  const seen=new Set();brief.replaceChildren();
  const day=new Date(Date.now()+8*3600000-30*86400000).toISOString().slice(0,10);
  for(const r of rows.filter(r=>r.important&&r.ingested>=day)){
   if(seen.has(r.group)||seen.size===4)continue;
   const p=el('p');p.append(el('span',r.timing,'badge'),r.ingested.slice(5)+' ',link(r.title,'whats-new/?record='+encodeURIComponent(r.id)));
   brief.append(p);seen.add(r.group)
  }
  if(!seen.size)brief.append('近 30 天无重点收录。');
  brief.append(el('small','按入库日排序，分类规则见研究动态。'))
 }).catch(()=>brief.replaceChildren(link('动态暂未载入，打开研究动态重试','whats-new/')))
}
