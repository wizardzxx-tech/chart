import {chart,el,escape,fmt,option,rowTable} from '../components.js';
import {downloadControl,plotControl} from '../../assets/research-export.js';
import {cohortKey,restrictedMean} from './analytics.js';

const kinds={within_tolerance:'误差范围内',review:'需复核',outside_curve:'超出原图范围',no_reported_median:'原文未列中位数'};
const modeled='重构估算';
const eventTotal=r=>Array.isArray(r.event_count)?r.event_count.reduce((a,b)=>a+b,0):r.event_count_total??r.event_count??null;

function mountHistory(data,ui){
  const withHR=new Map([...Map.groupBy(data.survival_analyses.filter(x=>Number.isFinite(x.hr)&&!x.subgroup_id),cohortKey)]
    .filter(([,rows])=>data.comparison.get(rows[0].comparison_id).randomized));
  if(!withHR.size){el('os-maturity').hidden=true;return;}
  const choices=[...withHR].sort((a,b)=>{
    const versions=rows=>Math.max(...['OS','PFS'].map(ep=>rows.filter(r=>r.endpoint===ep&&r.cutoff).length));
    return versions(b[1])-versions(a[1]);
  });
  const title=rows=>{
    const r=rows[0],c=data.comparison.get(r.comparison_id);
    return `${ui.title(data,c)} · ${r.population}${r.analysis_n?(' · n='+r.analysis_n):''}`;
  };
  el('maturity-controls').innerHTML=option('maturity-trial','试验及同一分析集',choices.map(([id,rows])=>[id,title(rows)]),choices[0][0]);
  let queue=Promise.resolve();
  async function render(){
    const cohort=el('maturity-trial').value;
    const rows=data.survival_analyses.filter(r=>cohortKey(r)===cohort&&['OS','PFS'].includes(r.endpoint))
      .sort((a,b)=>(a.cutoff||'').localeCompare(b.cutoff||''));
    const active=rows.filter(r=>r.cutoff?.length>=7&&Number.isFinite(r.hr));
    const traces=[...Map.groupBy(active,r=>r.endpoint)].map(([ep,series])=>({
      type:'scatter',mode:'lines+markers',name:ep,x:series.map(r=>r.cutoff),y:series.map(r=>r.hr),
      marker:{symbol:series.map(r=>r.formal_test?'circle':'diamond-open'),size:9},
      error_y:{type:'data',symmetric:false,array:series.map(r=>r.ci_high==null?0:r.ci_high-r.hr),
        arrayminus:series.map(r=>r.ci_low==null?0:r.hr-r.ci_low)},
      text:series.map(r=>`${r.cutoff} · HR ${r.hr.toFixed(2)} · ${ui.ci(r)} · ${ui.states[r.result_status]}`),
      hovertemplate:'%{text}<extra>%{fullData.name}</extra>'
    }));
    const graph=await chart('maturity-chart',traces,{x:'数据截止日',y:'HR 及原文置信区间',height:360,
      shapes:[{type:'line',xref:'paper',x0:0,x1:1,y0:1,y1:1,line:{color:'#879699',dash:'dot'}}]});
    el('maturity-table').innerHTML=rowTable(['终点及分析','截止日','随访（月）','效应量','统计检验','事件／计划及成熟度','后续公开条件及来源'],
      rows.map(r=>{
        const events=eventTotal(r);
        const fraction=r.information_fraction??(events!=null&&r.planned_events?events/r.planned_events:null);
        const progress=fraction==null?'—':fmt(fraction*100)+'%';
        return [escape(r.endpoint+' · '+(ui.stage[r.analysis_stage]||r.analysis_stage)),escape(r.cutoff||'精确截止日未列明'),
          fmt(r.followup_months),r.hr==null?'未披露':escape(r.hr.toFixed(2)+' · '+ui.ci(r)),
          escape((r.formal_test?'正式检验 · ':'')+ui.states[r.result_status]),
          `${fmt(events)}／${fmt(r.planned_events)} · ${progress}`,
          [escape(r.next_analysis_trigger||r.company_readout_guidance||r.note||'未披露'),ui.link(data,r.source_id,'原件')].join(' ')];
      }));
    downloadControl(el('maturity-export'),'oncology-hr-history.csv',()=>rows.map(r=>({...ui.analysisExport(data,r),
      '计划事件':r.planned_events,'已发生事件':eventTotal(r),'信息成熟度':r.information_fraction,'未来公开条件':r.next_analysis_trigger||r.company_readout_guidance})));
    plotControl(el('maturity-export'),graph,'oncology-hr-history',Boolean(traces.length));
  }
  function update(){queue=queue.then(render).catch(e=>{el('maturity-table').textContent=e.message;});}
  el('maturity-trial').addEventListener('change',update);
  update();
}

function mountAudit(data,ui){
  const panel=el('survival-audit');
  const records=data.curve_audit.map(r=>{
    const result=data.analysis.get(r.analysis_id),c=data.comparison.get(result.comparison_id);
    return {...r,trial:ui.title(data,c),name:ui.armName(data,r.arm_id),endpoint:result.endpoint,cutoff:result.cutoff};
  });
  if(!records.length){panel.hidden=true;return;}
  const questionable=records.filter(r=>r.median_status==='review'||r.landmarks.some(l=>l.status!=='within_tolerance')).length;
  el('audit-summary').textContent=`独立复算 ${records.length} 条数字化曲线，${questionable} 条存在待核对的中位数或 Landmark。`;
  panel.addEventListener('toggle',()=>{
    if(!panel.open||el('audit-table').childElementCount)return;
    el('audit-table').innerHTML=rowTable(['试验／终点','治疗组','原文中位（月）','复算中位（月）','偏差（月）','旧版（月）','原文 Landmark 及复算（%）','核对状态／来源'],
      records.map(r=>[escape(`${r.trial} · ${r.endpoint} · ${r.cutoff||'日期未列明'}`),escape(r.name),fmt(r.reported_median),fmt(r.curve_median),
        fmt(r.delta_months),fmt(r.previous_digitization?.median),r.landmarks.map(o=>`${fmt(o.month)} 月 ${fmt(o.reported)}／${fmt(o.curve)}`).join('<br>')||'—',
        `${escape(kinds[r.median_status])} · ${ui.link(data,r.source_id,'原图')}${r.landmark_source_id!==r.source_id?` · ${ui.link(data,r.landmark_source_id,'生存率原件')}`:''}`]));
    downloadControl(el('audit-export'),'oncology-km-recalculation.csv',()=>records.flatMap(r=>(r.landmarks.length?r.landmarks:[{}]).map(obs=>({
      '试验':r.trial,'终点':r.endpoint,'组别':r.name,'日期':r.cutoff,'中位数原文':r.reported_median,'中位数复算':r.curve_median,
      '偏差（月）':r.delta_months,'中位数核对':kinds[r.median_status],'旧版复算':r.previous_digitization?.median,
      'Landmark（月）':obs.month,'原文（%）':obs.reported,'复算（%）':obs.curve,'误差百分点':obs.delta_pp,
      'Landmark核对':kinds[obs.status],'原件':data.source.get(r.source_id)?.url,
      'Landmark原件':data.source.get(r.landmark_source_id)?.url
    }))));
  });
}

function mountLab(data,ui){
  const rows=data.survival_lab;
  if(!rows.length){el('survival-lab').hidden=true;return;}
  const observed=data.survival_curves;
  const labels=['实验组','对照组'];
  const name=r=>{
    const a=data.analysis.get(r.analysis_id),c=data.comparison.get(a.comparison_id);
    return `${ui.title(data,c)} · ${a.endpoint} · ${a.cutoff||'日期未列明'}`;
  };
  el('lab-controls').innerHTML=option('lab-analysis','通过重构验证的原始分析',rows.map(r=>[r.analysis_id,name(r)]),rows[0].analysis_id)+
    option('lab-view','指标',[['curves','原图与重构叠加'],['hazard','分段风险率与 HR'],['ph','比例风险诊断'],['scenario','条件生存情景外推']],'curves')+
    '<label>RMST 截止月<input type="number" id="lab-month" min="0.5" step="0.5"></label>';
  const sourceURL='https://doi.org/10.1186/1471-2288-12-9';
  let queue=Promise.resolve();
  async function render(reset){
    const r=rows.find(x=>x.analysis_id===el('lab-analysis').value);
    const a=data.analysis.get(r.analysis_id),c=data.comparison.get(a.comparison_id);
    const curves=[c.experimental_arm_id,c.control_arm_id].map(arm=>observed.find(k=>k.analysis_id===a.id&&k.arm_id===arm&&k.origin==='digitized'));
    const view=el('lab-view').value;
    const month=el('lab-month');month.max=r.common_horizon;
    if(reset||Number(month.value)>r.common_horizon)month.value=r.common_horizon;
    const tau=Number(month.value);
    const rv=curves.map(curve=>tau<=r.common_horizon?restrictedMean(curve,tau):null);
    const names=['#146d5d','#355e93'];
    const series=(label,pairs,color,dash='solid',shape='linear')=>({type:'scatter',mode:'lines',name:label,
      x:pairs.map(p=>p[0]),y:pairs.map(p=>p[1]),line:{color,dash,shape,width:2}});
    let y='生存率（%）',traces,axis={};
    if(view==='curves'){
      traces=curves.flatMap((curve,i)=>[series(labels[i]+' · 原图数字化',curve.points,names[i],'solid','hv'),
        series(labels[i]+' · '+modeled,r.arms[i].km,names[i],'dash','hv')]);
    }else if(view==='hazard'){
      y='事件数／患者月';
      traces=['experimental','control','model_hr'].map((key,i)=>series(i<2?labels[i]+'风险率':'分段 HR',
        r.intervals.map(x=>[(x.start+x.end)/2,x[key]?.hazard??(i===2?x[key]:null)]),names[i]||'#996128','dot'));
      traces[2].yaxis='y2';
      axis={yaxis2:{title:'分段 HR', overlaying:'y', side:'right', showgrid:false},margin:{r:72}};
    }else if(view==='ph'){
      y='log(−log S) 差';
      traces=[series('原图曲线的组间差',r.ph.map(x=>[x.month,x.gap]),names[0])];
    }else{
      const recent=r.intervals.filter(x=>x.end<=r.common_horizon).slice(-2);
      traces=curves.flatMap((curve,i)=>{
        const key=i===0?'experimental':'control',anchor=r.common_horizon;
        const pooled=recent.reduce((sum,x)=>sum+x[key].events,0)/recent.reduce((sum,x)=>sum+x[key].exposure,0);
        const s=curve.points.findLast(x=>x[0]<=anchor)[1];
        return [series(labels[i]+' · 原图数字化',curve.points,names[i],'solid','hv'),
          ...[.75,1.25].map(f=>series(labels[i]+` · 假设风险率 × ${f}`,[0,1,2,3].map(t=>[anchor+t,s*Math.exp(-pooled*f*t)]),names[i],'dot'))];
      });
    }
    const graph=await chart('lab-chart',traces,{x:'月',y,height:390,...axis});
    el('lab-info').textContent=`共同观察窗至 ${fmt(r.common_horizon)} 月（两组实报风险集均 ≥20）。原图 RMST(${fmt(tau)}月) ${rv.map(fmt).join('／')} 月。原文 HR ${fmt(r.reported_hr)}，重构非分层 Cox HR ${fmt(r.model_hr)}。`;
    el('lab-table').innerHTML=rowTable(['治疗组','入组人数','事件数','原文中位（月）','重构中位（月）','重构与原图最大阶梯差（百分点）','证据'],
      r.arms.map((x,i)=>[labels[i],fmt(x.initial_n),fmt(x.events),fmt(r.reported_medians[i]),fmt(x.model_median),fmt(x.max_error_pp),
        ui.link(data,curves[i].source_id,'原图和风险集')]));
    el('lab-method').innerHTML='重构使用原图阶梯、实报风险集及区间累积事件数。用原图区间误差选择删失时间分布，事件分配保持原文区间计数。分段风险率和 HR 来自近似时点。比例风险图为描述性诊断。情景从共同风险窗口出发，采用最近两个区间平均风险率的 0.75／1.25 倍。' +
      ` <a href="${sourceURL}" target="_blank" rel="noopener noreferrer">方法背景</a>`;
    const exp=traces.flatMap(t=>t.x.map((x,i)=>({'试验':name(r),'图表类型':view,'组别或方案':t.name,'时间（月）':x,'数值':t.y[i],
      '原始或估算':view==='ph'?'原图派生诊断':t.name.includes('原图')?'原图数字化':view==='scenario'?'情景估算':modeled,
      '单位':view==='hazard'?(t.yaxis==='y2'?'比值':'事件／患者月'):view==='ph'?'无量纲':'%',
      '公开试验原件':data.source.get(a.source_id)?.url})));
    downloadControl(el('lab-export'),'oncology-survival-analysis.csv',()=>exp);
    plotControl(el('lab-export'),graph,'oncology-survival-analysis',Boolean(exp.length));
  }
  function update(e){queue=queue.then(()=>render(!e||e.target.id==='lab-analysis')).catch(error=>{
    el('lab-info').textContent=error.message;
  });}
  el('lab-controls').addEventListener('change',update);
  update();
}

export function mountSurvivalResearch(data,ui){
  mountHistory(data,ui);
  mountAudit(data,ui);
  mountLab(data,ui);
}
