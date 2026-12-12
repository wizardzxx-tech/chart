// Shared display settings. All Plotly coordinates, tooltips and CSVs keep source units.
export const palette = ['#086e67','#345ab4','#ad580e','#8546a0','#ae3a55','#247a98','#596637','#745241'];
export const plotFont = {family:'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif', size:12, color:'#425d68'};

// Plotly resizes its viewport, but explicit period labels also need to be thinned.
const axes = new WeakMap();
const resizeDates = new ResizeObserver(entries => {
  for (const {target} of entries) {
    const state=axes.get(target);
    if (!state || !target.data || target.clientWidth===state.width || !target.clientWidth) continue;
    state.width=target.clientWidth;
    const {tickvals,ticktext}=dateTicks(state.width,state.dates,state.labels);
    (globalThis.Plotly || globalThis.exports.Plotly).relayout(target,{
      'xaxis.tickvals':tickvals,'xaxis.ticktext':ticktext,
    });
  }
});

function dateTicks(width, dates, labels) {
  const periods = [...new Set(dates)].sort();
  const first=Date.parse(periods[0]), last=Date.parse(periods.at(-1));
  const span=last-first;
  // Label actual observation dates; reserve space for the final reporting period.
  const ticks = periods.slice(0,1);
  const count = Math.max(2,Math.min(10,Math.floor((width-95)/82)));
  for (let i=1;span>0 && i<count-1;i++) {
    const target=first+span*i/(count-1);
    const near=periods.reduce((a,b)=>Math.abs(Date.parse(a)-target)<=Math.abs(Date.parse(b)-target)?a:b);
    const minimum=span*.78/(count-1);
    if (Date.parse(near)-Date.parse(ticks.at(-1))>=minimum && last-Date.parse(near)>=minimum) ticks.push(near);
  }
  if (span>0) ticks.push(periods.at(-1));
  const yearOnly=periods.every(d=>d.endsWith('-12-31'));
  const label=d=>labels?.has(d) && !/^\d{4}-\d{2}-\d{2}$/.test(labels.get(d)) ? labels.get(d) : yearOnly ? d.slice(0,4) : span<86400000*90 ? d : d.slice(0,7);
  return {tickmode:'array',tickvals:ticks,ticktext:ticks.map(label)};
}

export function dateAxis(node,dates,labels) {
  const width=node.clientWidth;
  let settings={};
  if (dates.length) {
    axes.set(node,{dates,width,labels});
    resizeDates.observe(node);
    settings=dateTicks(width,dates,labels);
    const stamps=dates.map(Date.parse);
    const start=Math.min(...stamps), end=Math.max(...stamps);
    const pad=(end-start)*.04;
    if (pad>0) settings.range=[start-pad,end+pad];
  } else {
    resizeDates.unobserve(node);
    axes.delete(node);
  }
  return {
    type:'date', showgrid:false, automargin:true, tickangle:0,
    nticks:Math.max(3, Math.min(10, Math.floor((width-55)/85))),
    tickformatstops:[
      {dtickrange:[null, 86400000],value:'%m-%d'},
      {dtickrange:[86400000, 'M1'],value:'%m-%d\n%Y'},
      {dtickrange:['M1','M12'],value:'%Y-%m'},
      {dtickrange:['M12',null],value:'%Y'},
    ],
    ...settings
  };
}

export function valueAxis(unit, growth) {
  return {
    automargin:true, gridcolor:'#e3ebed', nticks:5, separatethousands:true, exponentformat:'none',
    ticksuffix:unit==='%'?'%':'', zeroline:true, zerolinecolor:'#839aa4', zerolinewidth:1.3,
    rangemode:growth?'tozero':'normal',
  };
}

// Keep isolated observations visible even in a dense monthly series.
export function stroke(y, color, width, dash='solid') {
  const last = y.findLastIndex(Number.isFinite);
  const dense = y.length * 14 > width - 80;
  const size = y.map((v,i) => {
    if (!Number.isFinite(v)) return 0;
    if (i===last) return 10;
    return dense && (Number.isFinite(y[i-1]) || Number.isFinite(y[i+1])) ? 0 : 6;
  });
  return {mode:'lines+markers', connectgaps:false, line:{color,width:2.4,dash},
    marker:{color,size,opacity:1,line:{color:'#fff',width:1}}};
}

export function endpoint(x,y,text,color=palette[0]) {
  if (!Number.isFinite(y) || text.length>16) return {};
  return {x, y, text:'<b>'+text+'</b>', showarrow:false, xanchor:'left', xshift:7,
    font:{color,size:13}, bgcolor:'rgba(255,255,255,.94)', borderpad:2};
}

export function endMargin(text) {
  return Math.max(49,Math.ceil(text.length*8.5+20));
}
