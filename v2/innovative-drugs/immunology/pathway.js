// Draw the reviewed relations on a deterministic lane/column grid.
const ns='http://www.w3.org/2000/svg';
const style={
  activation:['#667d8a','', 'arrow'], suppression:['#78527e','', 'stop'],
  feedback:['#876a36','6 3','arrow'], shared:['#2c6989','2 3','arrow'],
  context:['#806a4b','6 3 1 3','arrow'], association:['#89958e','2 4','arrow'],
  secretion:['#667d8a','', 'arrow'], binding:['#2c6989','', 'arrow'],
  differentiation:['#667d8a','', 'arrow'], synergy:['#876a36','5 3',''],
};
export const relations={activation:'激活',suppression:'抑制',feedback:'反馈',shared:'共享亚基 / 受体',
  context:'情境依赖',association:'疾病关联',secretion:'分泌或细胞因子来源',binding:'结合',
  differentiation:'分化或细胞调节',synergy:'协同'};
export const direct=new Set(['activation','binding','shared']);

function make(tag,attrs={},parent,label){
  const element=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))element.setAttribute(key,String(value));
  if(label!==undefined)element.textContent=label;
  if(parent)parent.append(element);
  return element;
}
function words(label,width){
  if(label.length<=width)return [label];
  const words=label.split(/(?<=\s|\/|·|→|、)|(?=\s|\/|·|→|、)/u);
  const out=[];
  let line='';
  for(const word of words){
    if(line.length&&line.length+word.length>width){out.push(line.trim());line='';}
    if(word.length>width){
      for(const c of word){if(line.length===width){out.push(line);line='';}line+=c;}
    }else line+=word;
  }
  if(line.trim())out.push(line.trim());
  return out;
}

export function pathway(host,db,options){
  const {mode,lane,selected,advanced,narrow,disease,onselect}=options;
  const expanded=advanced||mode==='signal';
  const nearby=new Set([selected]);
  const adjacent=db.pathway_edges.filter(e=>e.from_id===selected||e.to_id===selected);
  adjacent.forEach(e=>{nearby.add(e.from_id);nearby.add(e.to_id);});
  const marked=new Set(db.target_disease_evidence.filter(e=>e.indication_id===disease).map(e=>e.target_id));
  const drugNodes=new Map();
  for(const a of db.drug_target_actions){
    if(!drugNodes.has(a.node_id))drugNodes.set(a.node_id,[]);
    drugNodes.get(a.node_id).push(db.molecules[a.molecule_id].name);
  }
  const lanes=db.lanes.filter(l=>!lane||l.id===lane);
  const signalNode=n=>n.kind==='receptor'||n.layer===3||n.layer===4;
  const w=narrow?360:1390;
  const x0=narrow?14:22, step=narrow?0:225, cellW=narrow?320:175;
  const height=mode==='drug'?47:35, gap=8;
  const pos=new Map(), stripes=[];
  let lastY=narrow?11:47;
  for(const l of lanes){
    const nodes=db.pathway_nodes.filter(n=>n.lane===l.id&&(n.main||expanded||nearby.has(n.id)));
    const top=lastY;
    let bottom=top+41;
    for(let i=0;i<db.layers.length;i++){
      const column=nodes.filter(n=>n.layer===i);
      if(narrow)bottom+=23;
      column.forEach((n,j)=>{
        const x=x0+i*step;
        const y=narrow?bottom+j*(height+gap):top+36+(height+gap)*j;
        pos.set(n.id,{...n,x,y,w:cellW,h:height,color:l.color});
      });
      if(narrow){stripes.push({type:'layer',label:db.layers[i],y:bottom-6});bottom+=column.length*(height+gap)+7;}
      else bottom=Math.max(bottom,top+39+column.length*(height+gap));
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
  if(!narrow)db.layers.forEach((name,i)=>{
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
  const edges=db.pathway_edges.filter(e=>pos.has(e.from_id)&&pos.has(e.to_id)&&(e.main||expanded||nearby.has(e.from_id)&&nearby.has(e.to_id)));
  for(const e of edges){
    const a=pos.get(e.from_id), b=pos.get(e.to_id);
    const [color,dash,marker]=style[e.relation];
    const selectedEdge=selected&&(a.id===selected||b.id===selected);
    const dim=(selected&&!selectedEdge)||(!selected&&mode==='signal'&&!(signalNode(a)&&signalNode(b)));
    let d;
    const ay=a.y+a.h/2, by=b.y+b.h/2;
    if(narrow){
      const offset=w-17+(a.layer+b.layer)%3*4;
      d=`M${a.x+a.w} ${ay} H${offset} V${by} H${b.x+b.w+1}`;
    }else if(b.x>a.x){
      const x=a.x+a.w, mid=x+(b.x-x)*.53;
      d=`M${x} ${ay} C${mid} ${ay},${mid} ${by},${b.x-1} ${by}`;
    }else{
      const edgeX=a.x+a.w+12+(b.layer%3)*6;
      if(a.x===b.x)d=`M${a.x+a.w} ${ay} H${edgeX} V${by} H${b.x+b.w+1}`;
      else {
        const y=Math.max(a.y,b.y)+a.h+5;
        d=`M${a.x+a.w} ${ay} H${edgeX} V${y} H${b.x+b.w+12} V${by} H${b.x+b.w+1}`;
      }
    }
    make('path',{d,fill:'none',stroke:color,'stroke-width':selectedEdge?2.1:1.15,
      'stroke-dasharray':dash,opacity:dim?.13:selectedEdge?1:.63,
      ...(marker?{'marker-end':`url(#end-${e.relation})`}:{}),'data-edge':e.id},svg);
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
    const drug=mode==='drug'?(drugNodes.get(n.id)||[]):[];
    const lines=words(n.label,narrow?38:21);
    const y=drug.length?n.y+16:n.y+n.h/2+4-(lines.length-1)*6.5;
    lines.forEach((part,i)=>make('text',{x:n.x+10,y:y+i*13,fill:'#173143','font-weight':650,'font-size':13},g,part));
    if(drug.length)make('text',{x:n.x+10,y:n.y+n.h-7,fill:'#4d6879','font-size':11},g,drug.slice(0,narrow?3:1).join(' · ')+(drug.length>(narrow?3:1)?` +${drug.length-(narrow?3:1)}`:''));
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
