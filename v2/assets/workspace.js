export const $=id=>document.getElementById(id);
export function el(tag,text='',cls=''){const e=document.createElement(tag);e.textContent=text;e.className=cls;return e}
export function link(name,url){const a=el('a',name);const u=new URL(url,location.href);if(['http:','https:'].includes(u.protocol))a.href=u;return a}
export function btn(name,fn,cls=''){const b=el('button',name,cls);b.type='button';b.onclick=fn;return b}
const cache=new Map();
export async function readJSON(url,signal){
 for(let attempt=0;attempt<3;attempt++){
  let r;
  try{
   r=await fetch(url,{signal,cache:attempt?'reload':'default'});
   if(!r.ok)throw Error('HTTP '+r.status+' '+url);
   return await r.json()
  }catch(e){
   if(signal?.aborted||attempt===2||r&&r.status>=400&&r.status<500)throw e;
   await new Promise(resolve=>setTimeout(resolve,550*(attempt+1)))
  }
 }
}
export function json(url){
 if(!cache.has(url))cache.set(url,readJSON(url).catch(e=>{cache.delete(url);throw e}));
 return cache.get(url)
}
export function fail(e,host=$('note')){console.warn(e);host.replaceChildren('资源暂时无法加载。',btn('重试',()=>location.reload()))}
export const norm=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[\s·./&_-]/g,'');
export function table(labels,rows){
 const box=el('div','','scroll'),t=el('table'),h=t.createTHead().insertRow();
 labels.forEach(x=>h.append(el('th',x)));const body=t.createTBody();
 for(const r of rows){const tr=body.insertRow();for(const c of r)tr.insertCell().append(c??'—')}
 box.append(t);return box
}
