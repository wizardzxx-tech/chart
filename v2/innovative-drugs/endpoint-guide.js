import {escape, readAsset, sourceLink} from './components.js';

let library;
export const loadEndpoints=()=>library??=readAsset('endpoints/library.json');
const root=new URL('./endpoints/',import.meta.url);
const mounts=new WeakMap();

export const endpointGroups={primary:"首要指标",supportive:"辅助指标",safety:"安全性指标",biomarkers:"生物标志物"};

function link(def,id,profile){
  const url=new URL(root);
  url.searchParams.set('disease',profile);
  url.hash=id;
  return `<a href="${escape(url.href)}" title="${escape(def.definition)}">指标词条</a>`;
}

export async function mountEndpointGuide(host,id){
  if(!host)return;
  host.dataset.endpointProfile=id;
  const data=await loadEndpoints();
  if(host.dataset.endpointProfile!==id)return;
  const profile=data.disease_endpoint_profiles[id];
  if(!profile)return;
  const source=data.sources[profile.source];
  const inline=key=>{
    const def=data.endpoint_definitions[key];
    return `<details class="endpoint-inline"><summary>${escape(def.abbreviation)}</summary>
      <p><strong>${escape(def.chinese)}</strong> · ${escape(def.english)}</p><p>${escape(def.definition)}</p>
      <p>${escape(def.unit)} · ${escape(def.direction)} · ${escape(def.visit)}</p>
      ${link(def,key,id)}</details>`;
  };
  host.innerHTML=`<h3>如何阅读临床结果</h3><p>${escape(profile.goal)}</p>
    <div class="endpoint-groups">${Object.entries(endpointGroups).map(([group,label])=>{
      const terms=profile.groups[group];
      const top=terms.slice(0,3).map(inline).join('');
      const more=terms.length>3?`<details class="endpoint-more"><summary>更多${label}（${terms.length-3}）</summary>${terms.slice(3).map(inline).join('')}</details>`:'';
      return `<section><h4>${label}</h4>${terms.length?top+more:'<p class="muted">本指南尚未收录专项指标。</p>'}</section>`;
    }).join('')}</div>
    <p><b>临床案例</b>　${escape(profile.benchmark)} ${sourceLink(source.url,'原文')}</p>
    <p><b>安全性</b>　${escape(profile.safety)}</p><p><b>可比性</b>　${escape(profile.pitfall)}</p>
    <a href="${escape(new URL('?disease='+encodeURIComponent(id),root).href)}">查看完整指标与定义</a>`;
}

export function connectEndpointGuide(host, scope, initial){
  if(!host||!scope)return ()=>{};
  const mounted=mounts.get(host);
  if(mounted){mounted(initial);return mounted;}
  let active=initial;
  let data;
  function annotate(){
    if(!data)return;
    const keys=data.disease_endpoint_profiles[active]?.metrics||[];
    const definitions=keys.map(key=>data.endpoint_definitions[key]);
    for(const element of scope.querySelectorAll('th, select option, .xtitle, .ytitle')){
      const matched=definitions.filter(d=>d.abbreviation.length>=2&&element.textContent.includes(d.abbreviation));
      if(matched.length)element.setAttribute('title',matched.map(d=>`${d.abbreviation} · ${d.chinese} · ${d.unit} · ${d.direction}`).join('\n'));
      else if(element.hasAttribute('data-endpoint-annotation'))element.removeAttribute('title');
      if(matched.length)element.setAttribute('data-endpoint-annotation','');
    }
  }
  const update=id=>{
    active=id;
    void mountEndpointGuide(host,id).catch(()=>{});
    annotate();
  };
  void loadEndpoints().then(payload=>{
    data=payload;
    annotate();
    new MutationObserver(annotate).observe(scope,{childList:true,subtree:true});
  }).catch(()=>{});
  mounts.set(host,update);
  update(initial);
  return update;
}
