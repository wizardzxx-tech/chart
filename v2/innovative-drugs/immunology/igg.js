const isObserved=curve=>curve.origin==='published_observed'||curve.origin==='registry_observed';

export function kineticsSummary(curves){
  const eligible=curves.filter(c=>isObserved(c)&&c.metric==='igg_total'&&c.points.length>=3);
  const start=Math.max(...eligible.map(c=>c.points[0].week));
  const end=Math.min(...eligible.map(c=>c.points.at(-1).week));
  const common=eligible.length>=2&&end>start;
  const suppression=value=>Math.max(0,-value);
  function auc(points){
    return points.slice(1).reduce((sum,p,i)=>{
      const q=points[i],lo=Math.max(start,q.week),hi=Math.min(end,p.week);
      if(hi<=lo)return sum;
      const slope=(p.value-q.value)/(p.week-q.week);
      const a=q.value+slope*(lo-q.week),b=q.value+slope*(hi-q.week);
      const width=(a*b>=0)?hi-lo:(hi-lo)*(a<0?-a:-b)/Math.abs(a-b);
      return sum+width*(suppression(a)+suppression(b))/2;
    },0);
  }
  return curves.filter(c=>isObserved(c)&&c.metric==='igg_total').map(curve=>{
    const index=curve.points.findIndex(p=>p.value<=-50);
    const first=index>=0?curve.points[index]:null;
    const recovery=first?curve.points.slice(index+1).find(p=>p.value>=-10):null;
    const sampled=common&&eligible.includes(curve)&&curve.points.filter(p=>p.week>=start&&p.week<=end).length>=2;
    return {curve,first,recovery,auc:sampled?auc(curve.points):null,start:sampled?start:null,end:sampled?end:null};
  });
}

export function matchingAssociation(rows,association){
  return rows.some(row=>row.id===association.comparison_id&&row.trial_id===association.trial_id&&
    row.molecule_id===association.molecule_id&&row.dose===association.regimens.join(' / ')&&
    row.metrics.some(p=>p.label===association.population&&p.window===association.window&&p.n?.[0]===association.n));
}
