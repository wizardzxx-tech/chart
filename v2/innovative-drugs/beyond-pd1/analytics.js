const stages={final:5,followup:4,primary:3,interim:2,topline:1};
export const rank=(a,b)=>(b.cutoff||'').localeCompare(a.cutoff||'')||(stages[b.analysis_stage]||0)-(stages[a.analysis_stage]||0);
export const cohortKey=a=>[a.comparison_id,a.population,a.subgroup_id||'',a.analysis_n??'ITT'].join('|');

export function matchEndpoints(rows){
  const cohorts=new Map();
  for(const row of rows.filter(r=>r.chart_default&&Number.isFinite(r.hr)).sort(rank)){
    const key=cohortKey(row);
    const found=cohorts.get(key)||{};
    found[row.endpoint]??=row;
    cohorts.set(key,found);
  }
  return [...cohorts.values()].filter(r=>r.PFS||r.OS);
}

export function restrictedMean(curve,tau){
  if(!['digitized','reported_km'].includes(curve.origin)||curve.points[0]?.[0]!==0||
    tau<=0||tau>curve.points.at(-1)[0])return null;
  let area=0;
  for(let i=1;i<curve.points.length;i++){
    const [t,y]=curve.points[i-1];
    if(t>=tau)break;
    area+=(Math.min(tau,curve.points[i][0])-t)*y/100;
  }
  return area;
}

const ordinal=period=>Number(period.slice(0,4))*4+Number(period.at(-1))-1;
export function salesSeries(rows,window){
  if(window!=='ttm')return rows.filter(r=>r.window===window);
  const groups=Map.groupBy(rows.filter(r=>r.window==='quarter'),r=>[r.company_id,r.product_id,r.region,r.currency,r.geo_scope].join('|'));
  return [...groups.values()].flatMap(group=>{
    const byQuarter=new Map(group.map(r=>[ordinal(r.period),r]));
    return group.flatMap(row=>{
      const quarter=ordinal(row.period);
      const values=[quarter-3,quarter-2,quarter-1,quarter].map(i=>byQuarter.get(i));
      return values.every(Boolean)?[{...row,window:'ttm',million:values.reduce((sum,r)=>sum+r.million,0),
        component_sources:values.map(r=>r.source_id),cer_yoy:null,reported_yoy:null}]:[];
    });
  });
}
