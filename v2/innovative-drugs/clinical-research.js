export const representativeLimit=35;

const estimandTags={
  'efficacy':'Efficacy','treatment policy':'TP','treatment regimen':'TR','trial product':'Trial product',
  'hypothetical':'Hyp','observed mean':'Obs','observed visit mean':'Obs','observed extension':'Obs',
  'published least-squares mean':'LSM','published ITT estimate':'ITT'
};
export const estimandTag=estimate=>estimandTags[estimate]||'Other';

const phases={EARLY_PHASE1:1,PHASE1:1,PHASE2:2,PHASE3:3,PHASE4:4};
const studyPhase=row=>phases[row.phase_code]||Math.max(0,...(row.trial?.phases||[]).map(phase=>phases[phase]||0));
const byId=(a,b)=>a.id.localeCompare(b.id);
const doseValue=arm=>{
  const match=String(arm.dose??'').match(/(?:(\d+)\s*×\s*)?(\d+(?:\.\d+)?)\s*mg/i);
  return match?Number(match[1]||1)*Number(match[2]):Infinity;
};
const doseOrder=(a,b)=>doseValue(a)-doseValue(b)||byId(a,b);
const evidenceRank={registered:0,development:1,'available-arm':2,primary:3,representative:4};
const annotated=(row,rule)=>({...row,selection:rule});

export function representativeResults(rows,rules,limit=representativeLimit){
  const selected=[];
  const byStudy=Map.groupBy(rows.filter(row=>Number.isFinite(row.week)),row=>
    JSON.stringify([row.arm.trial_id,row.molecule.id,row.arm.route,row.group]));
  for(const studyRows of byStudy.values()){
    const first=studyRows[0];
    const rule=rules.get(first.arm.trial_id)?.find(r=>r.group===first.group);
    const primary=rule?studyRows.filter(row=>row.week===rule.week):[];
    const eligible=primary.length?primary:studyRows;
    const named=primary.filter(row=>rule.arms?.includes(row.arm_id));
    if(named.length){
      for(const armRows of Map.groupBy(named,row=>row.arm_id).values()){
        selected.push(annotated(preferredEstimate(armRows),rule));
      }
      continue;
    }

    // Early signals and trials with unconfirmed target doses are represented transparently.
    // These tie-breakers use design fields only, never the observed treatment effect.
    const phase=Math.max(...eligible.map(studyPhase));
    const withinPhase=eligible.filter(row=>studyPhase(row)===phase);
    const arms=[...new Map(withinPhase.map(row=>[row.arm_id,row.arm])).values()].sort(doseOrder);
    const arm=arms[Math.floor((arms.length-1)/2)];
    const armRows=withinPhase.filter(row=>row.arm_id===arm.id);
    const firstWeek=Math.min(...armRows.map(row=>row.week));
    const result=preferredEstimate(armRows.filter(row=>row.week===firstWeek));
    const reason=arms.length===1?'该筛选范围内只有一个剂量组':'筛选范围内的中间剂量（偶数取较低中位组）';
    selected.push(annotated(result,{
      kind:primary.length?'primary':'representative',
      reason:reason+(primary.length?'，原文主要体重评估周。':'，取该组已收录的最早评估周。'),
      source:primary.length?rule.source:null
    }));
  }
  const ranked=selected.sort((a,b)=>evidenceRank[a.selection.kind]-evidenceRank[b.selection.kind]||
    studyPhase(b)-studyPhase(a)||byId(a,b));
  const molecules=[...Map.groupBy(ranked,r=>r.molecule.id+'/'+r.arm.route).values()];
  const balanced=[];
  for(let i=0;balanced.length<ranked.length&&balanced.length<limit;i++){
    for(const subset of molecules){
      if(subset[i])balanced.push(subset[i]);
      if(balanced.length===limit)break;
    }
  }
  return balanced;
}

function preferredEstimate(rows){
  return [...rows].sort((a,b)=>Number(!!a.secondary_estimand)-Number(!!b.secondary_estimand)||byId(a,b))[0];
}

export const benchmarkArms={
  semaglutide:'NCT03548935/sema24',
  tirzepatide:'NCT04184622/tirz15'
};
export const referenceMethod='glp1-linear-within-observed-visits-v1';

export function referenceAt(points,week){
  const series=points.filter(point=>Number.isFinite(point.week)&&Number.isFinite(point.value))
    .sort((a,b)=>a.week-b.week);
  if(!series.length||!Number.isFinite(week)||new Set(series.map(p=>p.week)).size!==series.length){
    return {method:'unavailable'};
  }
  const range=[series[0].week,series.at(-1).week];
  if(week<range[0]||week>range[1])return {method:'outside',range};
  const rightIndex=series.findIndex(p=>p.week>=week);
  const right=series[rightIndex],left=right.week===week?right:series[rightIndex-1];
  const fraction=left===right?0:(week-left.week)/(right.week-left.week);
  const value=left.value+fraction*(right.value-left.value);
  const error=Number.isFinite(left.error_pp)&&Number.isFinite(right.error_pp)
    ?(1-fraction)*left.error_pp+fraction*right.error_pp:null;
  return {value,error,method:left===right?'visit':'linear',left,right,fraction,range};
}

export function benchmarkGaps(candidates,rows){
  const series=Map.groupBy(rows.filter(row=>row.series_role==='benchmark'&&row.origin==='digitized'&&
    Object.values(benchmarkArms).includes(row.arm_id)),row=>row.arm_id+'/'+row.metric+'/'+row.unit);
  return candidates.flatMap(row=>Object.entries(benchmarkArms).map(([benchmark,arm])=>{
    const visits=series.get(arm+'/'+row.metric+'/'+row.unit)||[];
    const reference=referenceAt(visits,row.week);
    const method=row.arm_id===arm?'same_arm':reference.method;
    const delta=method==='visit'||method==='linear'?reference.value-row.value:null;
    return {row,benchmark,reference,method,gap:Number.isFinite(delta)?delta:null,
      referenceSample:visits[0],sampleDiffers:visits[0]?visits[0].group!==row.group:null,
      sameStudy:visits[0]?.arm.trial_id===row.arm.trial_id};
  }));
}
