import {el, escape, sourceLink} from '../components.js';
import {endpointGroups,loadEndpoints,mountEndpointGuide} from '../endpoint-guide.js';

const params=new URLSearchParams(location.search);
const data=await loadEndpoints();
const select=el('library-disease'),search=el('library-search'),group=el('library-group');
for(const [id,label] of Object.entries(endpointGroups))group.add(new Option(label,id));
for(const [id,profile] of Object.entries(data.disease_endpoint_profiles))select.add(new Option(profile.name,id));
select.add(new Option('全部疾病','all'),0);
select.value=data.disease_endpoint_profiles[params.get('disease')]?params.get('disease'):'all';
search.value=params.get('q')||'';
function render(){
  const profile=data.disease_endpoint_profiles[select.value];
  const query=search.value.trim().toLocaleLowerCase();
  group.disabled=!profile;
  const allowed=profile&&(group.value==='all'?profile.metrics:profile.groups[group.value]);
  const entries=Object.entries(data.endpoint_definitions).filter(([id,d])=>
    (!allowed||allowed.includes(id))&&[id,d.abbreviation,d.english,d.chinese].join(' ').toLocaleLowerCase().includes(query));
  if(profile)void mountEndpointGuide(el('library-guide'),select.value);
  else {delete el('library-guide').dataset.endpointProfile;el('library-guide').replaceChildren();}
  el('library-count').textContent=`${entries.length} 个匹配指标`;
  el('library-results').innerHTML=entries.map(([id,d])=>{
    const src=data.sources[d.source], t=d.threshold;
    return `<details id="${escape(id)}" class="endpoint-definition"><summary><strong>${escape(d.abbreviation)}</strong>　${escape(d.chinese)}</summary>
      <p>${escape(d.english)} · ${escape(d.kind)}</p>
      <p>${escape(d.definition)}</p><p>${escape([d.unit,d.range?.join('–')||'范围依定义或无固定量表上限',d.direction,d.visit].join(' · '))}</p>
      ${t?`<p><b>${escape(data.threshold_types[t.type])}</b>　${escape([t.operator,t.value,t.unit,t.population].filter(x=>x!=null).join(' '))}</p>`:''}
      ${d.case?`<p><b>临床案例</b>　${escape(d.case.text)} ${sourceLink(data.sources[d.case.source].url,'案例原文')}</p>`:'<p class="muted">已收录指标定义，临床案例待核验。</p>'}
      <p>${sourceLink(src.url,src.title)}</p></details>`;
  }).join('');
}
function reveal(){
  const name=decodeURIComponent(location.hash.slice(1));
  const node=el(name);
  if(node?.matches('.endpoint-definition')){
    node.open=true;
    node.scrollIntoView({block:'nearest'});
  }
}
select.addEventListener('change',()=>{group.value='all';render();});
group.addEventListener('change',render);
search.addEventListener('input',render);
addEventListener('hashchange',reveal);
render();
reveal();
