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
export const salesKey=r=>[r.company_id,r.product_id,r.region,r.currency,r.geo_scope,r.income_type||'product'].join('|');
export function salesSeries(rows,window){
  if(window!=='ttm')return rows.filter(r=>r.window===window);
  const groups=Map.groupBy(rows.filter(r=>r.window==='quarter'&&r.million!=null),salesKey);
  return [...groups.values()].flatMap(group=>{
    const byQuarter=new Map(group.map(r=>[ordinal(r.period),r]));
    return group.flatMap(row=>{
      const quarter=ordinal(row.period);
      const values=[quarter-3,quarter-2,quarter-1,quarter].map(i=>byQuarter.get(i));
      return values.every(Boolean)?[{...row,window:'ttm',million:values.reduce((sum,r)=>sum+r.million,0),
        component_sources:[...new Set(values.flatMap(r=>[r.source_id,r.baseline_source_id].filter(Boolean)))],
        cer_yoy:null,reported_yoy:null}]:[];
    });
  });
}

export const isKM=curve=>['digitized','reported_km'].includes(curve.origin);
export function landmark(curve,month){
  if(!Number.isFinite(month)||month<0)return null;
  const reported=curve.landmarks?.find(p=>p.month===month);
  if(reported)return {value:reported.survival,origin:'原文实报'};
  if(!isKM(curve)||month<curve.points[0][0]||month>curve.points.at(-1)[0])return null;
  return {value:curve.points.findLast(p=>p[0]<=month)[1],origin:'曲线阶梯值'};
}

export function kmMedian(curve){
  return isKM(curve)?curve.points.find(([,s])=>s<=50)?.[0]??null:null;
}

export function riskHorizon(curve,risk,threshold){
  if(!isKM(curve))return null;
  const end=curve.points.at(-1)[0];
  if(!threshold)return end;
  // Treat a risk count as an observation at its own time, without extending to the next tick.
  return risk?.points.findLast(p=>p.month<=end&&p.at_risk>=threshold)?.month??null;
}

export function effectRetention(pfs,os){
  if(!pfs||!os||cohortKey(pfs)!==cohortKey(os)||pfs.endpoint!=='PFS'||os.endpoint!=='OS'||
    !Number.isFinite(pfs.hr)||!Number.isFinite(os.hr)||pfs.hr<=0||os.hr<=0||Math.abs(pfs.hr-1)<.10-1e-12)return null;
  return Math.log(os.hr)/Math.log(pfs.hr);
}

export function chooseKMCurves(rows){
  const rank={reported_km:3,digitized:2,reported_landmark:1};
  return [...Map.groupBy(rows,r=>r.arm_id).values()].map(alternatives=>{
    const current=[...alternatives].filter(r=>rank[r.origin]).sort((a,b)=>
      rank[b.origin]-rank[a.origin]||(a.error_pp||0)-(b.error_pp||0)||b.points.length-a.points.length)[0];
    if(!current)return null;
    const obs=new Map((current.landmarks||[]).map(p=>[p.month,p]));
    for(const other of alternatives){
      for(const p of other.landmarks||[]){
        if(!obs.has(p.month))obs.set(p.month,{...p,source_id:other.source_id});
      }
    }
    return {...current,landmarks:[...obs.values()].sort((a,b)=>a.month-b.month)};
  }).filter(Boolean);
}
