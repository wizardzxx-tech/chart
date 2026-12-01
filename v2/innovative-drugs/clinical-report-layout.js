// Plotly annotation offsets are CSS pixels. Measure in the embedded SVG font and
// place labels inside the current plot rectangle, including after a zoom.
export const reportFont='Arial, "Helvetica Neue", sans-serif';
const markerPadding=5;
const gap=3;

const intersects=(a,b)=>a.left<b.right+gap&&a.right+gap>b.left&&a.top<b.bottom+gap&&a.bottom+gap>b.top;
const pointIn=(rect,point)=>point.x>=rect.left-markerPadding&&point.x<=rect.right+markerPadding&&
  point.y>=rect.top-markerPadding&&point.y<=rect.bottom+markerPadding;
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const crosses=(a,b,c,d)=>cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0;

export function reportHeight(width,labels){
  return width<600?Math.max(700,375+labels*22):Math.max(650,390+labels*9);
}

// Assign narrow-screen labels to two columns together. A greedy assignment can
// send the last labels to the opposite end of a crowded plot.
function narrowLayout(points,bounds,measure,offsets){
  if(!points.length)return [];
  const subjects=points.filter(p=>p.marker!==false);
  const refs=points.some(p=>p.marker===false)?
    layoutLabels(points,bounds,measure,offsets).filter(p=>p.point.marker===false):[];
  if(!subjects.length)return refs;
  const sizes=subjects.map(measure);
  const rowHeight=Math.max(...sizes.map(s=>s.height))+gap+2;
  const columnWidth=(bounds.right-bounds.left-8)/2;
  const slots=[];
  for(let top=bounds.top+2;top+rowHeight<=bounds.bottom;top+=rowHeight){
    slots.push({top,left:bounds.left+2},{top,left:bounds.left+4+columnWidth});
  }
  if(slots.length<subjects.length)return refs;
  const blocked=1e9;
  const options=subjects.map((point,i)=>slots.map(slot=>{
    const {width,height}=sizes[i];
    const box={left:slot.left,right:slot.left+width,top:slot.top,bottom:slot.top+height};
    if(width>columnWidth||subjects.some(p=>pointIn(box,p))||refs.some(r=>intersects(box,r.box)))return null;
    const center={x:box.left+width/2,y:box.top+height/2};
    const [dx,dy]=offsets[point.id]||offsets[point.molecule]||point.offset||[0,0];
    const score=(center.x-point.x-dx)**2+3*(center.y-point.y-dy)**2;
    return {point,box,center,score};
  }));
  // Minimum-cost rectangular assignment. Each column index owns one label.
  const rowOffset=Array(subjects.length+1).fill(0);
  const columnOffset=Array(slots.length+1).fill(0);
  const owner=Array(slots.length+1).fill(0);
  for(let row=1;row<=subjects.length;row++){
    owner[0]=row;
    const costs=Array(slots.length+1).fill(Infinity);
    const cameFrom=Array(slots.length+1).fill(0);
    const visited=new Set();
    let column=0;
    do {
      visited.add(column);
      const current=owner[column];
      let delta=Infinity,next=0;
      for(let j=1;j<=slots.length;j++){
        if(visited.has(j))continue;
        const cost=(options[current-1][j-1]?.score??blocked)-rowOffset[current]-columnOffset[j];
        if(cost<costs[j]){costs[j]=cost;cameFrom[j]=column;}
        if(costs[j]<delta){delta=costs[j];next=j;}
      }
      for(let j=0;j<=slots.length;j++){
        if(visited.has(j)){rowOffset[owner[j]]+=delta;columnOffset[j]-=delta;}
        else costs[j]-=delta;
      }
      column=next;
    } while(owner[column]);
    do {
      const previous=cameFrom[column];
      owner[column]=owner[previous];
      column=previous;
    } while(column);
  }
  return [...refs,...owner.slice(1).flatMap((row,i)=>row&&options[row-1][i]?[options[row-1][i]]:[])];
}

export function layoutLabels(points,bounds,measure,offsets={}){
  const candidates=[];
  const sorted=[...points].sort((a,b)=>(b.priority??0)-(a.priority??0)||a.y-b.y||a.x-b.x||a.id.localeCompare(b.id));
  const positions=[];
  const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));
  for(const point of sorted){
    const {width,height}=measure(point);
    const left=bounds.left+2,right=bounds.right-width-2;
    const top=bounds.top+2,bottom=bounds.bottom-height-2;
    if(right<left||bottom<top)continue;
    const prefer=offsets[point.id]||offsets[point.molecule]||point.offset||[0,0];
    const desired={x:point.x+prefer[0],y:point.y+prefer[1]};
    function consider(x,y){
      const box={left:clamp(x,left,right),top:clamp(y,top,bottom)};
      box.right=box.left+width;
      box.bottom=box.top+height;
      if(positions.some(v=>intersects(v.box,box))||points.some(p=>p.marker!==false&&pointIn(box,p)))return;
      const center={x:box.left+width/2,y:box.top+height/2};
      const length=(center.x-desired.x)**2+2.5*(center.y-desired.y)**2;
      const crossings=positions.filter(v=>crosses(point,center,v.point,v.center)).length;
      const score=length+550*crossings;
      candidates.push({point,box,center,score});
    }
    candidates.length=0;
    // Try nearby placements before searching the rest of the screen.
    for(const dy of [-26,26,-44,44,0,-64,64]){
      for(const dx of [-width/2-14,width/2+14,0,-width-10,width+10]){
        consider(desired.x+dx-width/2,desired.y+dy-height/2);
      }
    }
    let best=candidates.reduce((a,b)=>!a||b.score<a.score?b:a,null);
    if(!best||best.score>11000){
      const nearby=positions.filter(v=>Math.abs(v.center.y-desired.y)<220);
      for(const v of nearby){
        for(const x of [left,right,v.box.left-width-gap,v.box.right+gap,desired.x-width/2]){
          for(const y of [desired.y-height/2,v.box.top-height-gap,v.box.bottom+gap]){
            consider(x,y);
          }
        }
      }
      best=candidates.reduce((a,b)=>!a||b.score<a.score?b:a,null);
    }
    if(!best||best.score>18000){
      for(let y=top;y<=bottom+1;y+=Math.max(8,height/2)){
        for(let x=left;x<=right+1;x+=Math.max(10,width/5)){
          consider(x,y);
        }
      }
      best=candidates.reduce((a,b)=>!a||b.score<a.score?b:a,null);
    }
    if(best)positions.push(best);
  }
  return positions;
}

export function annotateReport(graph,labelRows,offsets){
  const {xaxis:x,yaxis:y}=graph._fullLayout;
  const bounds={left:x._offset,right:x._offset+x._length,top:y._offset,bottom:y._offset+y._length};
  const font=graph.clientWidth<600?10:11;
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font=`${font}px ${reportFont}`;
  const limit=Math.max(74,Math.min(190,x._length*.43));
  const wrap=line=>{
    const lines=[''];
    for(const word of line.split(' ')){
      const index=lines.length-1;
      const next=[lines[index],word].filter(Boolean).join(' ');
      if(lines[index]&&ctx.measureText(next).width>limit)lines.push(word);
      else lines[index]=next;
    }
    return lines;
  };
  const escape=line=>line.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const points=labelRows.map(p=>({...p,lines:p.lines.flatMap(wrap),x:x._offset+x.d2p(p.week),y:y._offset+y.d2p(p.value)}))
    .filter(p=>p.x>=bounds.left-1&&p.x<=bounds.right+1&&p.y>=bounds.top-1&&p.y<=bounds.bottom+1);
  const measure=p=>({
    width:Math.ceil(Math.max(...p.lines.map(line=>ctx.measureText(line).width)))+9,
    height:Math.ceil(font*1.32*p.lines.length)+5
  });
  const packed=x._length<410?narrowLayout(points,bounds,measure,offsets):layoutLabels(points,bounds,measure,offsets);
  const placements=packed.map(({point,center,box})=>{
    const insideX=point.x>=box.left&&point.x<=box.right;
    const insideY=point.y>=box.top&&point.y<=box.bottom;
    return {
      name:point.id,x:point.week,y:point.value,
      xref:'x',yref:'y',axref:'pixel',ayref:'pixel',xanchor:insideX?'center':point.x<box.left?'left':'right',
      yanchor:insideY?'middle':point.y<box.top?'top':'bottom',
      text:point.lines.map(escape).join('<br>'),align:'left',showarrow:true,arrowhead:0,arrowsize:1,arrowwidth:.75,
      arrowcolor:'#9da6ab',standoff:point.marker===false?1:4,borderpad:2,bgcolor:'rgba(255,255,255,0.96)',
      font:{family:reportFont,size:font,color:point.color||'#172e45'},captureevents:false,
      // Plotly offsets are relative to the selected label anchor, not the box center.
      ax:(insideX?center.x:point.x<box.left?box.left:box.right)-point.x,
      ay:(insideY?center.y:point.y<box.top?box.top:box.bottom)-point.y
    };
  });
  return {placements,visible:points.length};
}
