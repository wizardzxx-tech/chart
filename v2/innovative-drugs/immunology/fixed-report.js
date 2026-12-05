export const fixedConfig={
  ad:{metrics:['easi75','easi90','iga','itch4','easi100'],visits:[['16','第 16 周'],['12','第 12 周'],['24','第 24 周'],['long','长期随访'],['maintenance','再随机维持']]},
  pso:{metrics:['pasi90','pasi100','pasi75','spga'],visits:[['early','第 12 / 16 周'],['12','第 12 周'],['16','第 16 周'],['long','第 48 / 52 周'],['maintenance','长期维持']]},
  crohns:{metrics:['crohns-cda'],visits:[['12','第 12 周']]},
  uc:{metrics:['uc-remission'],visits:[['12','第 12 周'],['8','第 8 周'],['10','第 10 周'],['6','第 6 周']]},
};
const percent=n=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:1})+'%';
const clean=t=>String(t).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));

export function renderFixed(host,comparisons,filters,{name,mobile,config,onselect}){
  const {metric,visit,context,comparator}=filters;
  const rows=comparisons.filter(r=>{
    if(r.endpoint_id!==metric||(context!=='all'&&r.background!==context)||(comparator!=='all'&&r.control.role!==comparator))return false;
    if(visit==='early')return [12,16].includes(r.week)&&r.plot;
    if(visit==='long')return [48,52].includes(r.week)&&(r.plot||r.selected);
    if(visit==='maintenance')return r.window.includes('维持')||r.window.includes('连续')&&r.week>=48;
    return r.week===Number(visit)&&(r.plot||r.selected);
  }).sort((a,b)=>a.background.localeCompare(b.background,'zh')||a.week-b.week||a.trial.localeCompare(b.trial)||a.active.dose.localeCompare(b.active.dose));
  const P=globalThis.Plotly;
  if(!P||!rows.length){
    if(P&&host.data)P.purge(host);
    host.replaceChildren();
    return rows;
  }
  const order=[];
  const tick=[];
  let previous;
  for(const r of rows){
    const group=visit==='early'?`${r.background} · 第 ${r.week} 周`:r.background;
    if(previous!==group){
      order.push(group);
      tick.push(`<b>${clean(group)}</b>`);
      previous=group;
    }
    order.push(r.id);
    tick.push(mobile?`${clean(r.molecule)} ${clean(r.active.dose)}<br>${clean(r.trial)} · W${r.week}`:
      `${clean(r.molecule)} ${clean(r.active.dose)} · ${clean(r.trial)} · W${r.week}`);
  }
  const traces=[['实验组','value','#246486',rows],['安慰剂','control_value','#a7bac5',rows.filter(r=>r.control.role==='placebo')],
    ['主动对照组','control_value','#a86d3a',rows.filter(r=>r.control.role==='active_control')]].filter(([, , , series])=>series.length)
    .map(([label,key,color,data])=>({type:'bar',orientation:'h',name:label,x:data.map(r=>r[key]),y:data.map(r=>r.id),
      text:data.map(r=>percent(r[key])),textposition:'outside',cliponaxis:false,marker:{color},
      textfont:{size:mobile?9:11},customdata:data.map(r=>r.id),
      hovertext:data.map(r=>`${clean(r.trial)} · ${clean(key==='value'?r.active.label:r.control.label)}<br>${clean(r.population)} · ${clean(r.analysis)}<br>${percent(r.value)} vs ${percent(r.control_value)} · 原始差值 ${r.difference_pp>0?'+':''}${r.difference_pp.toFixed(1)} pp`),
      hovertemplate:'%{hovertext}<br>%{x:.1f}%<extra>%{fullData.name}</extra>'}));
  P.react(host,traces,{barmode:'group',bargap:.25,height:Math.max(340,order.length*(mobile?43:36)+100),
    margin:{l:mobile?150:Math.min(405,Math.max(245,host.clientWidth*.31)),r:mobile?16:44,b:65,t:25},
    font:{color:'#173143',size:mobile?10:12},legend:{orientation:'h',y:-.1},
    xaxis:{title:`${name} 应答率（%）`,range:[0,112],dtick:20,gridcolor:'#e5edf0'},
    yaxis:{type:'category',categoryorder:'array',categoryarray:order,tickvals:order,ticktext:tick,autorange:'reversed',fixedrange:true}},config)
    .then(()=>{
      host.removeAllListeners('plotly_click');
      host.on('plotly_click',event=>{const r=rows.find(x=>x.id===event.points[0].customdata);if(r)onselect(r);});
    });
  return rows;
}
