const palette=['#256388','#79a0b5','#4b876a','#ac793d','#784975','#486b99','#9f6d53'];
export function convertUSD(row,config){
  if(row.currency==='USD')return row.million;
  const rate=config?.fx?.[row.period]?.[row.currency];
  return rate>0?row.million*rate:null;
}
export function marketSeries(db,scope,metric){
  const config=db.commercial;
  const brands=config.baskets[scope]||[];
  const rows=db.sales.filter(r=>brands.includes(r.product_id)&&r.window==='quarter'&&r.region==='world'&&r.value_basis==='net_product_sales');
  const byPeriod=Map.groupBy(rows,r=>r.period);
  const valid=[...byPeriod].filter(([,quarter])=>new Set(quarter.map(r=>r.product_id)).size===brands.length&&
    quarter.length===brands.length&&quarter.every(r=>convertUSD(r,config)!=null)).sort(([a],[b])=>a.localeCompare(b));
  const ordinal=period=>Number(period.slice(0,4))*4+Number(period.slice(-1));
  const runs=[];
  for(const observation of valid){
    const last=runs.at(-1)?.at(-1);
    if(!last||ordinal(observation[0])-ordinal(last[0])!==1)runs.push([]);
    runs.at(-1).push(observation);
  }
  const current=runs.at(-1)||[];
  const periods=current.map(([period])=>period);
  const names=brands.map(id=>rows.find(r=>r.product_id===id)?.brand).filter(Boolean);
  const points=current.flatMap(([period,quarter])=>{
    const total=quarter.reduce((sum,r)=>sum+convertUSD(r,config),0);
    return quarter.map(r=>{
      const usd=convertUSD(r,config);
      return {period,product:r.brand,mechanism:config.mechanisms[r.product_id],source_id:r.source_id,
        fx_source_id:r.currency==='USD'?null:config.fx_source_id,currency:r.currency,net_sales_million:r.million,
        net_sales_usd_million:usd,share_pct:total>0?100*usd/total:null};
    });
  });
  const group=Map.groupBy(points,r=>r.mechanism);
  const traces=[...group].map(([name,observations],i)=>{
    const values=Map.groupBy(observations,r=>r.period);
    return {type:'scatter',mode:'lines',stackgroup:'net-sales',name,x:periods,y:periods.map(period=>
      values.get(period).reduce((sum,r)=>sum+(metric==='share'?r.share_pct:r.net_sales_usd_million),0)),
      line:{color:palette[i%palette.length],width:1.6},
      hovertemplate:metric==='share'?'%{y:.1f}%<extra>%{fullData.name}</extra>':'$%{y:,.0f}mn<extra>%{fullData.name}</extra>'};
  });
  return {periods,points,traces,names};
}
