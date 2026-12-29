import {el} from './core.js';
import {colors,theme} from '../assets/chart.js';
const specs=[
 ['多发性骨髓瘤','NCT05396885','ORR','iMMagine-1 · 单臂 ORR · 单采集 129 人（95% CI）',null,129],
 ['多发性骨髓瘤','NCT05396885','ORR','iMMagine-1 · 单臂 ORR · 疗效集 113 人（95% CI）',null,113],
 ['GLP-1','NCT03548935','weight','STEP 1 · 68 周体重变化','68 周'],
 ['NSCLC','NCT05840016','OS','HARMONi-6 · 中期 OS 风险比'],
 ['自免','NCT02277743','easi75','SOLO 1 · 16 周 EASI-75','16 周'],
 ['阿尔茨海默病','NCT03887455','cdr-sb','Clarity AD · CDR-SB 变化'],
 ['阿尔茨海默病','NCT03887455','aria-e','Clarity AD · ARIA-E']
];
export async function figures(topics,rows,files){
 const manifest=[],div=el('div');
 div.style.cssText='position:absolute;left:-10000px;width:1344px;height:756px';document.body.append(div);
 try{
  for(const [topic,id,metric,title,visit,n] of specs){
   if(!topics.includes(topic))continue;
   const series=rows.filter(r=>r.t.id===id&&(!n||r.x.analysis_n===n)&&r.metric===metric&&(!visit||r.visit===visit)&&r.x.origin!=='digitized'&&!r.x.subgroup_id&&Number.isFinite(r.value));
   const r=series[0],key=x=>JSON.stringify([x.unit,x.pop,x.visit,x.est,x.bg,x.x.source_id,x.x.cutoff,x.comparison]);
   const single=id==='NCT05396885';
   if(!r||single&&(r.ctrl||r.x.analysis_n!==n||!r.design.includes('单臂')||![r.x.ci_low,r.x.ci_high].every(Number.isFinite))||series.length!==(r.hr||single?1:2)||series.some(a=>key(a)!==key(r))||new Set(series.map(a=>a.a.id)).size!==series.length){manifest.push({图:title,状态:'缺项或比较口径改变，待复核'});continue}
   const file=id+'-'+metric+(n===129?'-apheresis':''),labels=series.map(x=>x.label),values=series.map(x=>x.value);
   const layout=theme(r.unit,title);
   Object.assign(layout,{width:1344,height:756,showlegend:false,margin:{l:110,r:70,t:102,b:185},font:{...layout.font,size:20}});
   layout.title.font.size=28;
   const foot=[id,r.pop,r.visit,r.est,r.x.cutoff,r.x.analysis_stage].filter(x=>x&&x!=='未列访视').join(' · ');
   layout.annotations=[foot,'来源 '+r.x.source_id+' · 见同包图表索引及证据表 · 限单试验描述'].map((text,i)=>({text,showarrow:false,xref:'paper',yref:'paper',x:0,xanchor:'left',y:-.25-i*.09,font:{size:16,color:'#465967'}}));
   const trace={type:'bar',x:labels,y:values,marker:{color:colors.slice(0,2)},text:values.map(String),textposition:'auto'};
   layout.xaxis.tickangle=0;
   if(single){
    trace.error_y={type:'data',symmetric:false,array:[r.x.ci_high-r.value],arrayminus:[r.value-r.x.ci_low]};
    layout.yaxis.range=[0,105];
   }
   if(r.hr){
    if(!Number.isFinite(r.x.ci_low)||!Number.isFinite(r.x.ci_high))continue;
    Object.assign(trace,{type:'scatter',mode:'markers+text',textposition:'top center',x:['HR · 95% CI'],marker:{size:16,color:colors[0]},error_y:{type:'data',symmetric:false,array:[r.x.ci_high-r.value],arrayminus:[r.value-r.x.ci_low]}});
    layout.yaxis.range=[0,Math.max(1.2,r.x.ci_high+.2)];
    layout.shapes=[{type:'line',xref:'paper',x0:0,x1:1,y0:1,y1:1,line:{dash:'dot',color:'#607580'}}];
    layout.title.text+=' · 依沃西联合化疗 vs 替雷利珠联合化疗'
   }
   await Plotly.newPlot(div,[trace],layout,{staticPlot:true});
   const svg=await Plotly.toImage(div,{format:'svg',width:1344,height:756});
   files[file+'.svg']=decodeURIComponent(svg.slice(svg.indexOf(',')+1));
   const png=await Plotly.toImage(div,{format:'png',width:1344,height:756,scale:2});
   files[file+'.png']=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0));
   manifest.push({图:title,状态:'已生成',文件:file,口径:foot,单位:r.unit,来源:r.source.url,结果:series.map(a=>a.id).join('|')});
   Plotly.purge(div)
  }
 }finally{Plotly.purge(div);div.remove()}
 return manifest
}
