export const storeKey='health63.basket';
export function selected(){
 try{return JSON.parse(localStorage.getItem(storeKey)||'[]').filter(s=>/^[a-f0-9]{20}$/.test(s)).slice(0,8)}catch{return []}
}
export function basket(id){
 const b=document.createElement('button');b.type='button';b.className='control-button';
 const refresh=()=>{b.textContent=selected().includes(id)?'打开比较 · '+selected().length:'加入比较'};
 b.onclick=()=>{
   const list=selected();
   const open=()=>location.href=new URL('../explorer/?ids='+list.join(','),import.meta.url);
   if(list.includes(id))return open();
   if(list.length>=8){b.textContent='已满 · 管理序列';b.onclick=open;return}
   list.push(id);
   try{localStorage.setItem(storeKey,JSON.stringify(list))}catch{return open()}
   window.dispatchEvent(new Event('health-basket'))
 };
 const watch=()=>{if(b.isConnected)refresh();else window.removeEventListener('health-basket',watch)};
 window.addEventListener('health-basket',watch);
 refresh();return b
}
