import {el} from '../assets/workspace.js';
import {periodKey,loadSeries,evidenceFields} from '../assets/research-series.js';
import {line,plot,theme} from '../assets/chart.js';
export const label=r=>((r.company&&!r.title.includes(r.company)?r.company+' · ':'')+r.title);
const unique=a=>[...new Set(a)];
function periods(keys,freq){
 const a=unique(keys).sort(),step={'月度':1,'季度':3,'半年度':6,'半年':6,'年度':12}[freq];
 if(!a.length||!step)return a;
 const serial=p=>+p.slice(0,4)*12+Number(p.slice(5,7))-1;
 const min=serial(a[0]),max=serial(a.at(-1));
 const jump=freq==='半年'&&a.every(p=>p.endsWith('-06'))?12:step;
 for(let m=min;m<=max;m+=jump)a.push(Math.floor(m/12)+'-'+String(m%12+1).padStart(2,'0'));
 return unique(a).sort()
}

export async function chartModel(items,{mode,from,to,common,dual,consent,view=location.href}){
 const stop=(error,review=false)=>({error,review});
 if(!items.length||items.some(x=>!x))return stop('缺少固定样本，请核对序列。');
 if(from&&to&&from>to)return stop('结束时间不能早于开始时间。');
 const freq=items[0].frequency;
 const units=items.map(r=>mode==='index'?'指数':mode==='change'?r.change_unit||'%':r.unit);
 const kinds=unique(units),currencies=unique(items.map(x=>x.currency).filter(Boolean));
 const scopes=unique(items.map(x=>[x.scope,x.basis,x.origin,x.compare].join('/')));
 if(items.length>1&&items.some(x=>x.compare==='不可比'))return stop('存在下限或不可比披露，请单独查看。');
 if(items.some(x=>x.frequency!==freq))return stop('频率不一致。请选择相同频率，不自动重采样。');
 if(currencies.length>1&&mode==='value')return stop('币种不一致。请改用同比或基期指数，不自动换汇。');
 if(kinds.length>2||kinds.length===2&&!dual)return stop('单位不兼容。两种单位可启用双轴，三种以上请拆图。');
 if(mode==='index'&&dual)return stop('基期指数共用一个坐标轴，请切换单轴。');

 if(!consent&&(scopes.length>1||currencies.length>1))return stop('统计范围或币种不同，按原口径分别展示。',true);
 const series=await Promise.all(items.map(loadSeries));
 const dicts=series.map(rows=>new Map(rows.map(r=>[periodKey(r.p).slice(0,freq==='周度'?10:7),r])));
 if(dicts.some((m,i)=>m.size!==series[i].length))return stop('同一期有多条记录，请回原表核对。');
 const calendar=periods(dicts.flatMap(m=>[...m.keys()]),freq).filter(p=>(!from||p.slice(0,7)>=from)&&(!to||p.slice(0,7)<=to));
 const field=mode==='change'?'change':'v';
 const limited=p=>/[≥>]|超|以上|下限|估算|近|约/.test(p?.qualifier||'');
 const eligible=(m,p)=>!limited(m.get(p))&&!(mode==='change'&&limited(m.get(String(+p.slice(0,4)-1)+p.slice(4))));
 const base=mode==='index'?calendar.find(p=>dicts.every(m=>eligible(m,p)&&m.get(p)?.v>0)):null;
 if(mode==='index'&&!base)return stop('范围内没有共同正值基期。');
 const dates=calendar.filter(p=>!common||dicts.every(m=>eligible(m,p)&&Number.isFinite(m.get(p)?.[field])));
 if(!dates.length)return stop('该范围没有可比较的观测。请放宽日期或保留缺口。');
 const range=dates[0]+' 至 '+dates.at(-1),method=base?base+' = 100':mode==='change'?'原表同比或同比差额':'原始值';
 const rows=[],axes=items.map((_,i)=>dual&&(kinds.length===2?units[i]!==kinds[0]:i>0)?'y2':'y');
 const visible=new Set(dates);
 const traces=items.map((r,i)=>{
  const m=dicts[i],x=[],y=[];
  for(const p of calendar){
   const pt=m.get(p),show=visible.has(p),raw=eligible(m,p)?pt?.[field]:null;
   const v=Number.isFinite(raw)?base?raw/m.get(base).v*100:raw:null;
   rows.push({序列ID:r.id,指标:label(r),公司:r.company,代码:r.ticker,期间:pt?.p||p,频率:freq,范围:range,原值:pt?.v,原单位:r.unit,币种:r.currency,
    图示值:show?v:null,图示单位:units[i],坐标轴:axes[i]==='y'?'左':'右',口径类型:pt?.qualifier?.includes('估算')?'Estimated':pt?.evidence?.origin??r.origin,可比性:r.compare,计算:method,状态:!pt?'缺记录':!eligible(m,p)?'限定值排除':v===null?'缺可比值':!show?'非共同期排除':'有值',
    统计口径:r.scope,基期依据:pt?.change_basis,限定:pt?.qualifier,质量:pt?.quality,修订:pt?.revision??pt?.evidence?.revision,同比状态:pt?.change_state,来源:pt?.source,来源日期:pt?.updated,视图:view,...evidenceFields(pt)});
   if(show||p>dates[0]&&p<dates.at(-1)){x.push(p);y.push(show?v:null)}
  }
  const trace=line((axes[i]==='y2'?'右 · ':'')+label(r),x,y,i);
  trace.yaxis=axes[i];return trace
 });
 if(traces.some(t=>!t.y.some(Number.isFinite)))return stop('有序列缺少可显示的精确值。下限、约数与估算不参与精确比较，请核对原表或调整范围。');
 const layout=theme(kinds[0],method+'　·　'+freq);layout.xaxis.categoryorder='array';layout.xaxis.categoryarray=traces[0].x;
 if(axes.includes('y2'))layout.yaxis2={overlaying:'y',side:'right',showgrid:false,automargin:true,title:{text:kinds.at(-1)}};
 const gaps=rows.filter(r=>r.状态!=='有值').length;
 const desc=[range,method,common?'仅共同可比期':'缺口留空',gaps+' 个缺失或排除项'+(rows.some(r=>r.状态==='限定值排除')?'（含约数、下限或估算）':'')].join(' · ');

 return {rows,traces,layout,desc,items}
}
export async function chartImage({rows,traces,layout,desc,items},format){
 const sources=unique(rows.filter(r=>r.来源).map(r=>new URL(r.来源,location).hostname));
  const foot=[desc];
  for(let i=0;i<sources.length;i+=4)foot.push((i?'':'来源 ')+sources.slice(i,i+4).join(' / '));
  const extra=Math.max(0,items.length-3)*26+Math.max(0,foot.length-2)*30;
  const opts={...layout,width:1550,height:930+extra,margin:{l:100,t:86,b:220+extra,r:95},font:{...layout.font,size:17},
   legend:{orientation:'h',y:-.15},annotations:foot.map((text,i)=>({text,xref:'paper',yref:'paper',x:0,y:0,yshift:-155-Math.max(0,items.length-3)*26-i*30,showarrow:false,xanchor:'left',font:{size:15}}))};
  const tmp=el('div');tmp.style='position:absolute;left:-9999px;width:1550px;height:930px';document.body.append(tmp);
  try{
   await plot(tmp,traces,opts);
   const data=await Plotly.toImage(tmp,{format,width:1550,height:opts.height,scale:format==='png'?2:1});
   return data
  }finally{Plotly.purge(tmp);tmp.remove()}
}
