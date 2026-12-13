'use strict';
const get=id=>document.getElementById(id);
const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
const topics={'ivd-icl':'体外诊断与第三方检验',dashboard:'医药制造业',pharmacy:'零售药房',biosimilars:'生物类似药',insulin:'胰岛素','blood-products':'血液制品',ophthalmology:'眼科','innovative-drugs':'创新药','innovative-drugs/immunology':'自身免疫','innovative-drugs/glp1':'代谢疾病','innovative-drugs/alzheimers':'阿尔茨海默病','innovative-drugs/beyond-pd1':'肿瘤'};
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const today=Date.now()+8*3600000;
const lower=n=>iso(today-(n-1)*86400000);
let rows=[],days=30,tab='新增',limit=25;
const ranges=[...document.querySelectorAll('[data-days]')];
const facets=['category','topic','company','drug','disease'];
function choices(id,options) {
  const select=get(id);
  select.add(new Option('全部',''));
  for(const [key,label] of [...options].sort((a,b)=>a[1].localeCompare(b[1],'zh-CN')))select.add(new Option(label,key));
}
const params=new URLSearchParams(location.search);
const single=params.get('record');
function render(){
  const grouped=!single&&get('grouped').checked;
  if(!single){
   const state=new URLSearchParams({days,tab});
   for(const k of ['axis','start','end',...facets])if(get(k).value)state.set(k,get(k).value);
   for(const k of ['important','grouped'])state.set(k,+get(k).checked);
   history.replaceState(null,'','?'+state);
  }
  const axis=get('axis').value,from=days?lower(days):get('start').value,to=days?iso(today):get('end').value;
  const valid=from&&to&&from<=to;
  const [cat,topic,company,drug,disease]=facets.map(id=>get(id).value);
  const filter=valid?rows.filter(r=>(single||!get('important').checked||r.important)&&r[axis]>=from&&r[axis]<=to&&(!cat||r.category===cat)
    &&(!topic||r.topic===topic)&&(!company||r.company===company)&&(!drug||r.drugs?.includes(drug))
    &&(!disease||r.diseases?.[disease])):[];
  const matches=filter.filter(r=>r.kind===tab).sort((a,b)=>b[axis].localeCompare(a[axis]));
  const groups=new Map();
  for(const r of matches){
    const key=grouped?r.group:r.id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  const result=[...groups.values()].map(g=>g[0]);
  for(const [id,label,kind] of [['added','新增记录','新增'],['revised','历史修订','修订']]){
    get(id).textContent=label+' · '+filter.filter(x=>x.kind===kind).length;
    get(id).setAttribute('aria-pressed',kind===tab);
  }
  get('notice').textContent=!valid?'请填写有效起止日期，结束日期不能早于开始日期。':
    from+' 至 '+to+' · '+(result.length?'显示 '+Math.min(limit,result.length)+' / '+result.length+' 组 · '+matches.length+' 条':'没有匹配记录，请切换分组或放宽筛选条件。');
  const list=get('stream');list.replaceChildren();
  for(const r of result.slice(0,limit)){
    const card=node('article',''),dates=node('div',''),main=node('div',''),meta=node('div',''),links=node('footer','');
    if(r.kind==='修订')card.className='revision';
    dates.className='dates';meta.className='meta';
    for(const k of [axis,axis==='event'?'ingested':'event']){
      const label=node('time',(k==='event'?r.basis:'入库')+' '+r[k]);label.dateTime=r[k];dates.append(label);
    }
    meta.append(node('span',r.category),[...new Set([topics[r.topic]||r.topic,...Object.values(r.diseases||{})])].join(' · '));
    for(const [label,url] of [['原始来源',r.url],['修订前来源',r.previous],['相关专题','../'+r.topic+'/']]){
      if(!url||!(/^(https?:\/\/|\.\.\/)/.test(url)))continue;
      const a=node('a',label);a.href=url;links.append(a);
    }
    const cluster=groups.get(grouped?r.group:r.id);
    const jump=(parent,label,url)=>{const a=node('a',label);a.href=url;parent.append(a)};
    if(r.ticker)jump(links,'公司研究','../companies/?ticker='+r.ticker);
    if(r.chart)jump(links,'定位图表',r.chart);
    meta.append(node('span',r.timing));
    if(cluster.length===1)main.append(meta,node('h2',r.title),node('p',r.detail),links);
    else{
      const box=node('details','');
      box.append(node('summary','展开 '+cluster.length+' 条原始记录'));
      for(const item of cluster){
        const row=node('p',item.title+' · '+item.detail+' ');
        jump(row,'原文',item.url);
        if(item.chart)jump(row,' · 对应图表',item.chart);
        if(item.previous)jump(row,' · 旧版',item.previous);
        box.append(row);
      }
      main.append(meta,node('h2',(r.company||r.category)+' · '+r.report_period+' · '+cluster.length+' 项变化'),node('p',cluster.slice(0,3).map(x=>x.title.split(' · ').at(-1)).join('、')+'…'),links,box);
    }card.append(dates,main);list.append(card);
  }
  get('more').hidden=result.length<=limit;
}
function range(n){
  days=n;limit=25;get('custom').hidden=n!==0;
  ranges.forEach(b=>b.setAttribute('aria-pressed',+b.dataset.days===n));render();
}
async function init(){
 const reply=await fetch('feed.json');
 if(!reply.ok)throw Error();
 rows=await reply.json();
 const record=new URLSearchParams(location.search).get('record');
 if(record){
   const selected=rows.find(r=>r.id===record);
   if(selected){
     rows=[selected];tab=selected.kind;
     const exit=node('a','返回全部动态');exit.href='./';get('filters').hidden=true;get('filters').before(exit);
     days=0;get('start').value=selected.ingested;get('end').value=selected.ingested;render();return;
   }
   get('notice').textContent='未找到此动态，请返回全部动态。';return;
 }
 const sets=Object.fromEntries(facets.map(id=>[id,new Map()]));
 for(const r of rows){
   sets.category.set(r.category,r.category);sets.topic.set(r.topic,topics[r.topic]||r.topic);
   if(r.company)sets.company.set(r.company,r.company);
   for(const d of r.drugs||[])sets.drug.set(d,d);
   for(const [id,label] of Object.entries(r.diseases||{}))sets.disease.set(id,label);
 }
 for(const id of facets)choices(id,sets[id]);
 get('start').defaultValue=lower(30);get('end').defaultValue=iso(today);
 ranges.forEach(b=>b.onclick=()=>range(+b.dataset.days));
 for(const [id,kind] of [['added','新增'],['revised','修订']])get(id).onclick=()=>{
   if(get('category').value&&((kind==='修订')!==(get('category').value==='历史修订')))get('category').value='';
   tab=kind;limit=25;render();
 };
 get('filters').onchange=e=>{
   if(e.target.id==='category')tab=e.target.value==='历史修订'?'修订':'新增';
   limit=25;render();
 };
 get('filters').onreset=()=>setTimeout(()=>{tab='新增';range(30)},0);
 get('more').onclick=()=>{limit+=25;render()};
 for(const k of ['axis','start','end',...facets])if(params.has(k))get(k).value=params.get(k);
 for(const k of ['important','grouped'])if(params.has(k))get(k).checked=params.get(k)==='1';
 if(params.get('tab')==='修订')tab='修订';
 range(['0','7','30','90'].includes(params.get('days'))?+params.get('days'):30);
}
init().catch(()=>{get('notice').textContent='研究动态加载失败。';const b=node('button','重新加载');b.onclick=()=>location.reload();get('notice').append(b)});
