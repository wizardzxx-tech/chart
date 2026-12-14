import {$,el,btn,json,link,norm,fail} from '../assets/workspace.js';
const p=new URLSearchParams(location.search);
$('q').value=p.get('q')||'';
let mode=p.get('type')||'',limit=20;
async function start(){
 const index=await json('entities.json');
 const entity=index.find(x=>x.type+':'+x.id===p.get('entity'));
 const query=$('q');
 for(const x of index)x.words=[x.name,...x.tags,x.type==='政策'?'':x.id].map(norm);
 function matches(x){
   if(!entity)return false;
   const id=entity.id;
   if(entity.type==='药物')return x.drugs?.includes(id)||(x.type==='靶点'&&entity.targets.includes(x.id))||(x.type==='公司'&&x.id===entity.company);
   if(entity.type==='临床试验')return (x.type==='药物'&&entity.drugs.includes(x.id))||(x.type==='疾病'&&entity.diseases.includes(x.id));
   return x.targets?.includes(id)||x.diseases?.includes(id)||x.company===id
 }
 function render(){
  const q=norm(query.value);
  const rows=index.filter(x=>entity?matches(x):!q||x.words.some(w=>w.includes(q)));
  const score=x=>(x.words.includes(q)?20:0)+(x.type==='疾病'&&['ad','uc'].includes(q)?50:0)+(x.type==='公司'?4:0)+(x.words.some(w=>w.startsWith(q))?2:0);
  if(q)rows.sort((a,b)=>score(b)-score(a));
  const list=$('list'),types=$('types');types.replaceChildren();list.replaceChildren();
  if(entity){const card=el('article');card.append(el('small',entity.type+' · '+entity.status),el('h2',entity.name),el('p',[entity.info,...entity.tags].filter(Boolean).join(' · ')));
   if(['疾病','靶点'].includes(entity.type))card.append(link('查看竞争格局 →','../drugs/?view=land&'+(entity.type==='疾病'?'i':'target')+'='+encodeURIComponent(entity.id)));
   if(entity.type==='药物')card.append(link('分子研究中心 →','../drugs/?view=drug&m='+encodeURIComponent(entity.id)));
   if(/^NCT\d+$/.test(entity.id))card.append(link('ClinicalTrials.gov 原始登记','https://clinicaltrials.gov/study/'+entity.id));
   card.append(' ',link('创新药专题','../innovative-drugs/'));types.append(card)}
  if(!entity&&!q){for(const text of ['迈瑞','新产业','金域','甘李','PD-1','IL-23','CDR-SB','EASI-75','检验收费'])types.append(link(text,'?q='+encodeURIComponent(text)))}
  const counts={};for(const r of rows)counts[r.type]=(counts[r.type]||0)+1;
  if(!counts[mode])mode='';
  for(const k of ['',...Object.keys(counts)])types.append(btn((k||'全部')+' '+(counts[k]||rows.length),()=>{mode=k;limit=20;render()},mode===k?'active':''));
  const selected=rows.filter(x=>!mode||mode===x.type);
  $('note').textContent=(['ad','uc'].includes(q)?'缩写有歧义，请按疾病全名选择。 ':'')+(entity?'相关实体 · ':'')+(selected.length?selected.length+' 项':'暂无匹配记录，请尝试其他关键词。');
  for(const r of selected.slice(0,limit)){
    const card=el('article'),h=el('h2');h.append(link(r.name,r.url));
    card.append(el('span',r.type,'badge'),el('small',r.status+'　'+r.info),h);
    if(r.tags.length)card.append(el('small',r.tags.slice(0,6).join(' · ')));
    if(r.type==='药物')card.append(' ',link('分子','../drugs/?view=drug&m='+encodeURIComponent(r.id)),' · ',link('证据与缺口','../drugs/?view=depth&m='+encodeURIComponent(r.id)));
    if(r.source)card.append(' ',link('原始公告',r.source));
    list.append(card)
  }
  $('next').hidden=selected.length<=limit;
  const url=new URL(location);if(!entity)url.searchParams.set('q',query.value);
  if(mode)url.searchParams.set('type',mode);else url.searchParams.delete('type');
  history.replaceState(null,'',url);
 }
 $('next').onclick=()=>{limit+=25;render()};
 if(!entity){let timer;query.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{mode='';limit=20;render()},150)}}
 render()
}
start().catch(e=>fail(e));
