// Draw the reviewed relations on a deterministic lane/column grid.
const ns='http://www.w3.org/2000/svg';
const style={
  processing:['#337d7c','', 'arrow'],
  activation:['#667d8a','', 'arrow'], suppression:['#78527e','', 'stop'],
  feedback:['#876a36','6 3','arrow'], shared:['#2c6989','2 3','arrow'],
  context:['#806a4b','6 3 1 3','arrow'], association:['#89958e','2 4','arrow'],
  secretion:['#667d8a','', 'arrow'], binding:['#2c6989','', 'arrow'],
  differentiation:['#667d8a','', 'arrow'], synergy:['#876a36','5 3',''],
};
export const relations={processing:'加工／剪切',activation:'激活',suppression:'抑制',feedback:'反馈',shared:'共享亚基 / 受体',
  context:'间接调节 / 情境依赖',association:'疾病关联',secretion:'分泌或细胞因子来源',binding:'结合',
  differentiation:'分化或细胞调节',synergy:'协同'};
export const direct=new Set(['activation','binding','shared']);

function make(tag,attrs={},parent,label){
  const element=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))element.setAttribute(key,String(value));
  if(label!==undefined)element.textContent=label;
  if(parent)parent.append(element);
  return element;
}
const canvas=document.createElement('canvas').getContext('2d');
function linesFor(text,width,size,weight){
  canvas.font=`${weight} ${size}px Arial, "PingFang SC", "Microsoft YaHei", sans-serif`;
  const lines=[''];
  const chunks=text.match(/[\p{Script=Han}]|[^\s\p{Script=Han}]+|\s+/gu)||[];
  for(let chunk of chunks){
    if(canvas.measureText(chunk).width>width){
      for(const char of chunk){
        if(canvas.measureText(lines.at(-1)+char).width>width)lines.push('');
        lines[lines.length-1]+=char;
      }
      continue;
    }
    if(lines.at(-1)&&canvas.measureText(lines.at(-1)+chunk).width>width)lines.push('');
    if(lines.at(-1)||chunk.trim())lines[lines.length-1]+=chunk;
  }
  return lines.map(line=>line.trim()).filter(Boolean);
}

// Escape each box through a column gutter, then choose a clear horizontal corridor.
function crossesBox(a,b,n){
  if(a[0]===b[0]){
    return a[0]>n.x&&a[0]<n.x+n.w&&Math.max(a[1],b[1])>n.y&&Math.min(a[1],b[1])<n.y+n.h;
  }
  return a[1]>n.y&&a[1]<n.y+n.h&&Math.max(a[0],b[0])>n.x&&Math.min(a[0],b[0])<n.x+n.w;
}
function route(a,b,nodes,corridors,order){
  const forward=b.x>=a.x;
  const ay=a.y+a.h/2,by=b.y+b.h/2;
  const lane=9+(order%4)*5;
  const rectangles=[...nodes.values()];
  let best=null,cost=Infinity;
  for(const [out,enter] of [[forward?1:-1,a.x===b.x?1:forward?-1:1],[1,1],[-1,-1],[forward?-1:1,forward?1:-1]]){
    const start=a.x+(out===1?a.w:0),end=b.x+(enter===1?b.w:0);
    const from=start+lane*out,to=end+lane*enter;
    const around=[ay,by,...corridors];
    for(const via of around){
      const score=Math.abs(via-ay)+Math.abs(via-by)+Math.abs(from-to)+
        (out===(forward?1:-1)?0:11)+(a.x!==b.x&&enter===(forward?1:-1)?11:0);
      if(score>=cost)continue;
      const points=[[start,ay],[from,ay],[from,via],[to,via],[to,by],[end+enter,by]];
      if(points.slice(1).some((point,index)=>rectangles.some(n=>crossesBox(points[index],point,n))))continue;
      best=points;cost=score;
    }
  }
  return best || [];
}

export function pathway(host,db,options){
  const {mode,lane,selected,advanced,narrow,disease,onselect}=options;
  const expanded=advanced;
  const overview=db.overview;
  const positions=new Map(overview.nodes.map(n=>[n.id,n]));
  const nearby=new Set([selected]);
  const adjacent=db.pathway_edges.filter(e=>e.from_id===selected||e.to_id===selected);
  adjacent.forEach(e=>{nearby.add(e.from_id);nearby.add(e.to_id);});
  const marked=new Set(db.target_disease_evidence.filter(e=>e.indication_id===disease).map(e=>e.target_id));
  const drugNodes=new Map();
  for(const a of db.drug_target_actions){
    if(!drugNodes.has(a.node_id))drugNodes.set(a.node_id,[]);
    drugNodes.get(a.node_id).push(db.molecules[a.molecule_id].name);
  }
  const visibleLanes=new Set(db.pathway_nodes.filter(n=>expanded||positions.has(n.id)).map(n=>n.lane));
  const lanes=db.lanes.filter(l=>(lane?l.id===lane:!l.local_only)&&visibleLanes.has(l.id));
  const signalNode=n=>n.kind==='receptor'||n.layer===3||n.layer===4;
  const w=narrow?360:1410;
  const x0=narrow?30:31, step=narrow?0:230, cellW=narrow?298:177;
  const gap=expanded?10:11;
  function presentation(n){
    const position=positions.get(n.id);
    const reps=position?.drugs||lanes.find(l=>l.id===n.lane)?.drugs?.[n.id]||[];
    const drugs=(mode==='drug'&&!reps.length?(drugNodes.get(n.id)||[]).slice(0,2):reps)
      .map(name=>db.molecules[name]?.name||name);
    const label=expanded?n.label:position?.label||n.label;
    const lines=linesFor(label,cellW-19,13,650);
    const drugLines=linesFor(drugs.join(' · '),cellW-19,10,400);
    return {...n,label,lines,drugLines,visualColumn:expanded?n.layer:position?.column??n.layer};
  }
  const pos=new Map(), stripes=[];
  let lastY=narrow?11:47;
  for(const l of lanes){
    const nodes=db.pathway_nodes.filter(n=>n.lane===l.id&&(expanded||positions.has(n.id)))
      .map(presentation);
    const top=lastY;
    let bottom=top+36;
    for(let i=0;i<db.layers.length;i++){
      const column=nodes.filter(n=>n.visualColumn===i);
      if(!column.length)continue;
      let y=narrow?bottom:top+34;
      for(const n of column){
        const h=Math.max(30,9+n.lines.length*14+n.drugLines.length*13);
        pos.set(n.id,{...n,x:x0+i*step,y,w:cellW,h,color:l.color});
        y+=h+gap;
      }
      bottom=Math.max(bottom,y);
    }
    stripes.push({...l,type:'lane',top,bottom});
    lastY=bottom+13;
  }
  host.replaceChildren();
  const svg=make('svg',{xmlns:ns,viewBox:`0 0 ${w} ${lastY}`,width:w,height:lastY,role:'group',
    'aria-label':'六层免疫信号与治疗靶点图','font-family':'Arial, PingFang SC, Microsoft YaHei, sans-serif'},host);
  make('title',{},svg,'免疫信号与治疗靶点');
  make('rect',{x:0,y:0,width:w,height:lastY,fill:'#ffffff'},svg);
  const defs=make('defs',{},svg);
  for(const [name,[color,,marker]] of Object.entries(style)){
    if(!marker)continue;
    const element=make('marker',{id:`end-${name}`,markerWidth:7,markerHeight:8,refX:5,refY:4,orient:'auto',markerUnits:'userSpaceOnUse'},defs);
    if(marker==='stop')make('path',{d:'M5 0 L5 8',stroke:color,'stroke-width':1.7},element);
    else make('path',{d:'M0 0 L6 4 L0 8 Z',fill:color},element);
  }
  if(!narrow)(lanes.length===1&&lanes[0].columns?lanes[0].columns:expanded?db.layers:overview.columns).forEach((name,i)=>{
    const x=x0+i*step;
    make('text',{x,y:26,fill:'#274653','font-weight':700,'font-size':15},svg,name);
    if(i)make('line',{x1:x-11,x2:x-11,y1:42,y2:lastY-8,stroke:'#e4ecee','stroke-dasharray':'2 5'},svg);
  });
  for(const s of stripes.filter(s=>s.type==='lane')){
    make('rect',{x:4,y:s.top,width:w-8,height:s.bottom-s.top,rx:5,fill:s.color,'fill-opacity':.045},svg);
    make('text',{x:x0,y:s.top+20,fill:s.color,'font-size':15,'font-weight':700},svg,s.label);
    if(!narrow)make('text',{x:x0+cellW+50,y:s.top+20,fill:'#506676','font-size':12},svg,s.subtitle);
  }
  for(const s of stripes.filter(s=>s.type==='layer'))make('text',{x:x0,y:s.y,fill:'#536b7b','font-size':12,'font-weight':700},svg,s.label);
  const edgeIds=new Set(overview.edges);
  const edges=db.pathway_edges.filter(e=>pos.has(e.from_id)&&pos.has(e.to_id)&&(expanded||edgeIds.has(e.id)));
  const corridors=[...new Set([15,lastY-6,...[...pos.values()].flatMap(n=>[n.y-3,n.y+n.h+4])])].sort((a,b)=>a-b);
  for(const [index,e] of edges.entries()){
    const a=pos.get(e.from_id), b=pos.get(e.to_id);
    const [color,dash,marker]=style[e.relation];
    const selectedEdge=selected&&(a.id===selected||b.id===selected);
    const dim=(selected&&!selectedEdge)||(!selected&&mode==='signal'&&!(signalNode(a)&&signalNode(b)));
    const points=route(a,b,pos,corridors,index);
    const d=points.map(([x,y],i)=>(i?'L':'M')+`${x} ${y}`).join(' ');
    const wire=make('path',{d,fill:'none',stroke:color,'stroke-width':selectedEdge?2.1:1.2,
      'stroke-dasharray':dash,opacity:dim?.13:selectedEdge?1:.73,
      ...(marker?{'marker-end':`url(#end-${e.relation})`}:{}),'data-edge':e.id,'data-relation':e.relation,
      'data-from':a.id,'data-to':b.id},svg);
    make('title',{},wire,`${a.label} · ${relations[e.relation]} · ${b.label}`);
  }
  for(const n of pos.values()){
    const on=n.id===selected;
    const muted=selected&&!nearby.has(n.id)||mode==='disease'&&!selected&&!marked.has(n.target_id)&&n.kind!=='disease'||
      mode==='signal'&&!selected&&!signalNode(n);
    const linked=on||mode==='disease'&&marked.has(n.target_id);
    const g=make('g',{class:'node','data-node':n.id,tabindex:0,role:'button',
      'aria-label':n.label,'aria-pressed':on,opacity:muted?.31:1},svg);
    make('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:4,fill:linked?'#d9eef0':'#ffffff',
      stroke:n.kind==='target'||linked?n.color:'#c5d4da','stroke-width':linked?2:1.1},g);
    if(n.kind==='target')make('rect',{x:n.x+1,y:n.y+2,width:3,height:n.h-4,rx:1,fill:n.color},g);
    let y=n.y+((n.h-n.lines.length*14-n.drugLines.length*13)/2)+11;
    for(const part of n.lines){
      make('text',{x:n.x+9,y,fill:'#173143','font-weight':650,'font-size':13},g,part);
      y+=14;
    }
    for(const drug of n.drugLines){
      make('text',{x:n.x+9,y:y-2,fill:'#577081','font-size':10,'data-drug-label':''},g,drug);
      y+=13;
    }
    make('title',{},g,n.description);
    g.addEventListener('click',()=>onselect(n.id));
    g.addEventListener('keydown',ev=>{
      if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();onselect(n.id);requestAnimationFrame(()=>host.querySelector(`[data-node="${n.id}"]`)?.focus());}
    });
  }
  return {nodes:pos.size,edges:edges.length};
}

export function legend(host){
  host.replaceChildren();
  for(const k of ['activation','suppression','feedback','shared','context','association','synergy']){
    const item=document.createElement('span');
    const svg=make('svg',{width:24,height:11,'aria-hidden':true},item);
    const [color,dash,marker]=style[k];
    make('path',{d:'M1 5 L21 5',stroke:color,'stroke-width':1.5,'stroke-dasharray':dash},svg);
    if(marker==='arrow')make('path',{d:'M17 2 L23 5 L17 8 Z',fill:color},svg);
    if(marker==='stop')make('path',{d:'M21 1 L21 9',stroke:color,'stroke-width':1.6},svg);
    item.append(relations[k]);
    host.append(item);
  }
}
