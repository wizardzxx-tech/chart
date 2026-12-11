import {el, escape, sourceLink} from '../components.js';
import {loadEndpoints,mountEndpointGuide} from '../endpoint-guide.js';

const params=new URLSearchParams(location.search);
const data=await loadEndpoints();
const select=el('library-disease'),search=el('library-search');
for(const [id,profile] of Object.entries(data.disease_endpoint_profiles))select.add(new Option(profile.name,id));
select.add(new Option('全部疾病','all'),0);
select.value=data.disease_endpoint_profiles[params.get('disease')]?params.get('disease'):'all';
search.value=params.get('q')||'';
function render(){
  const profile=data.disease_endpoint_profiles[select.value];
  const query=search.value.trim().toLocaleLowerCase();
  const entries=Object.entries(data.endpoint_definitions).filter(([id,d])=>
    (!profile||profile.metrics.includes(id))&&[id,d.abbreviation,d.english,d.chinese].join(' ').toLocaleLowerCase().includes(query));
  if(profile)void mountEndpointGuide(el('library-guide'),select.value);
  else el('library-guide').replaceChildren();
  el('library-count').textContent=`${entries.length} 个匹配指标`;
  el('library-results').innerHTML=entries.map(([id,d])=>{
    const src=data.sources[d.source], t=d.threshold;
    return `<details id="${escape(id)}" class="endpoint-definition"><summary><strong>${escape(d.abbreviation)}</strong>　${escape(d.chinese)}</summary>
      <p>${escape(d.english)} · ${escape(d.kind)}</p>
      <p>${escape(d.definition)}</p><p>${escape([d.unit,d.range?.join('–'),d.direction,d.visit].filter(Boolean).join(' · '))}</p>
      ${t?`<p><b>${escape(data.threshold_types[t.type])}</b>　${escape([t.operator,t.value,t.unit,t.population].filter(x=>x!=null).join(' '))}</p>`:''}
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
select.addEventListener('change',render);
search.addEventListener('input',render);
addEventListener('hashchange',reveal);
render();
reveal();
