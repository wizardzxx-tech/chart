const palette=['#256388','#79a0b5','#4b876a','#ac793d','#784975','#486b99','#9f6d53','#5a6689'];
export const isNet=r=>r.value_basis==='net_product_sales';
export const quarterOrdinal=p=>/^\d{4}Q[1-4]$/.test(p)?Number(p.slice(0,4))*4+Number(p.at(-1))-1:null;
export const quarterName=n=>`${Math.floor(n/4)}Q${n%4+1}`;
export function convertUSD(row,config){
  if(row.currency==='USD')return row.million;
  const rate=config?.fx?.[row.period]?.[row.currency];
  return rate>0?row.million*rate:null;
}

function annualized(rows){
  const directlyReported=new Map(rows.filter(r=>r.window==='annual').map(r=>[r.period,r]));
  const byYear=Map.groupBy(rows.filter(r=>r.window==='quarter'),r=>r.period.slice(0,4));
  for(const [period,group] of byYear){
    if(directlyReported.has(period)||group.length!==4||new Set(group.map(r=>r.period)).size!==4||
       new Set(group.map(r=>[r.currency,r.company_id,r.value_basis,r.scope].join('|'))).size!==1)continue;
    const first=group[0];
    directlyReported.set(period,{...first,period,window:'annual',million:group.reduce((sum,r)=>sum+r.million,0),
      formula:'Q1 + Q2 + Q3 + Q4',source_ids:[...new Set(group.flatMap(r=>[r.source_id,...(r.source_ids||[])]))]});
  }
  return [...directlyReported.values()];
}

export function globalRows(db,brands,window){
  const grouped=Map.groupBy(db.sales.filter(r=>brands.includes(r.product_id)&&r.region==='world'&&isNet(r)),r=>r.product_id);
  return [...grouped.values()].flatMap(rows=>window==='annual'?annualized(rows):rows.filter(r=>r.window==='quarter'));
}

export function marketSeries(db,scope,metric,window='quarter'){
  const config=db.commercial, brands=config.baskets[scope]||[];
  const rowSets=globalRows(db,brands,window);
  const byPeriod=Map.groupBy(rowSets,r=>r.period);
  const valid=[...byPeriod].filter(([,rows])=>rows.length===brands.length&&
    new Set(rows.map(r=>r.product_id)).size===brands.length&&rows.every(r=>convertUSD(r,config)!=null))
    .sort(([a],[b])=>a.localeCompare(b));
  const ordinal=window==='annual'?Number:quarterOrdinal;
  const runs=[];
  for(const observation of valid){
    const last=runs.at(-1)?.at(-1);
    if(!last||ordinal(observation[0])-ordinal(last[0])!==1)runs.push([]);
    runs.at(-1).push(observation);
  }
  const current=runs.at(-1)||[];
  const periods=current.map(([period])=>period);
  const names=brands.map(id=>rowSets.find(r=>r.product_id===id)?.brand||id);
  const points=current.flatMap(([period,rows])=>{
    const total=rows.reduce((sum,r)=>sum+convertUSD(r,config),0);
    return rows.map(r=>{
      const usd=convertUSD(r,config);
      return {period,window,product:r.brand,mechanism:config.mechanisms[r.product_id],source_id:r.source_id,
        source_ids:r.source_ids||[r.source_id],formula:r.formula||r.derivation?.formula||null,
        fx_source_id:r.currency==='USD'?null:config.fx_source_id,currency:r.currency,net_sales_million:r.million,
        net_sales_usd_million:usd,share_pct:total>0?100*usd/total:null};
    });
  });
  const traces=[...Map.groupBy(points,r=>r.mechanism)].map(([name,observations],i)=>{
    const values=Map.groupBy(observations,r=>r.period);
    return {type:'scatter',mode:'lines',stackgroup:'net-sales',name,x:periods,y:periods.map(period=>
      values.get(period).reduce((sum,r)=>sum+(metric==='share'?r.share_pct:r.net_sales_usd_million),0)),
      line:{color:palette[i%palette.length],width:1.6},
      hovertemplate:metric==='share'?'%{y:.1f}%<extra>%{fullData.name}</extra>':'$%{y:,.0f}mn<extra>%{fullData.name}</extra>'};
  });
  return {periods,points,traces,names};
}

export function franchiseSeries(db,window,region){
  const ids=['humira','skyrizi','rinvoq'];
  const groups=Map.groupBy(db.sales.filter(r=>ids.includes(r.product_id)&&r.region===region&&isNet(r)&&r.currency==='USD'),r=>r.product_id);
  const products=ids.map(id=>new Map((window==='annual'?annualized(groups.get(id)||[]):(groups.get(id)||[]).filter(r=>r.window==='quarter')).map(r=>[r.period,r])));
  const out=[];
  const ordinal=window==='annual'?Number:quarterOrdinal;
  const previous=p=>window==='annual'?String(Number(p)-1):quarterName(quarterOrdinal(p)-4);
  for(const p of [...products[0].keys()].sort()){
    const values=products.map(reports=>reports.get(p));
    const base=products.map(reports=>reports.get(previous(p)));
    const observed=values.every(Boolean),compare=observed&&base.every(Boolean);
    const sum=data=>data.reduce((acc,r)=>acc+r.million,0);
    out.push({period:p,ordinal:ordinal(p),window,region,humira:values[0].million,skyrizi:values[1]?.million??null,rinvoq:values[2]?.million??null,
      successor:observed?sum(values.slice(1)):null,total:observed?sum(values):null,
      humira_change:compare?values[0].million-base[0].million:null,
      successor_change:compare?sum(values.slice(1))-sum(base.slice(1)):null,
      total_change:compare?sum(values)-sum(base):null,
      source_ids:[...new Set([...values,...base].filter(Boolean).flatMap(r=>r.source_ids||[r.source_id]))]});
  }
  return out;
}

export function coverageRows(db,region,start){
  const cutoff=db.sales.filter(r=>r.window==='quarter').map(r=>quarterOrdinal(r.period)).filter(n=>n!=null).sort((a,b)=>a-b).at(-1);
  const points=Map.groupBy(db.sales.filter(r=>r.region===region&&r.window==='quarter'&&isNet(r)),r=>r.product_id);
  return (db.commercial.coverage_products||[]).map(id=>{
    const rows=points.get(id)||[], brand=db.sales.find(r=>r.product_id===id)?.brand||id;
    const byQuarter=new Map(rows.map(r=>[r.period,r]));
    const first=Math.min(...[...byQuarter.keys()].map(quarterOrdinal));
    const last=Math.max(...[...byQuarter.keys()].map(quarterOrdinal));
    const dates=[...new Set(rows.map(r=>r.verified_at||db.commercial.verified_at).filter(Boolean))].sort();
    const observations=Number.isFinite(first)?Array.from({length:cutoff-first+1},(_,i)=>quarterName(first+i)):[];
    return {id,brand,first:observations[0]||null,latest:Number.isFinite(last)?quarterName(last):null,years:dates.at(-1)||null,
      missing:observations.filter(p=>!byQuarter.has(p)),count:rows.length,cells:start.map(p=>byQuarter.get(p)||null)};
  });
}
