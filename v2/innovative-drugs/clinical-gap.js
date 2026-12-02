import {chart,el,escape,fmt,handlePoint,option,rowTable,sourceLink} from './components.js';
import {downloadControl} from '../assets/research-export.js';
import {benchmarkGaps,referenceMethod} from './clinical-research.js';

const methodLabels={visit:'同周数访视',linear:'相邻访视线性插值',outside:'超出参照访视范围',
  unavailable:'缺少同指标参照',same_arm:'与参照为同一试验组'};
const signed=value=>Number.isFinite(value)?`${value>0?'+':''}${fmt(value)}`:'—';

export function mountGap(rows,references,{sources,trialName,rowLabel,estimateLabel,groups,detail}){
  const panel=el('clinical-gap');
  const controls=el('clinical-gap-controls');
  controls.innerHTML=option('clinical-gap-view','视图',[['table','表格'],['scatter','散点图']],'table');
  const plot=el('clinical-gap-chart'),table=el('clinical-gap-table');
  let candidates=[];
  let request=Promise.resolve();
  const sourceFor=r=>sources[r?.source_id];
  const href=r=>sourceFor(r)?.url;
  const difference=r=>r.sampleDiffers?'筛选人群与参照范围不同':'同大类人群';
  const scope=r=>r.sameStudy?'同一试验来源':'跨试验';
  const formatRange=r=>r.reference.range?.join('–')||'—';
  const inputs=(p,side)=>({
    [`参照${side}记录ID`]:p?.id,[`参照${side}访视周`]:p?.week,[`参照${side}观测数值`]:p?.value,
    [`参照${side}数字化误差pt`]:p?.error_pp,[`参照${side}版本`]:p?.version,
    [`参照${side}原图位置`]:p?.locator,[`参照${side}原件`]:href(p)
  });
  const exportRows=results=>results.map(item=>{
    const {row,benchmark,reference,method,gap,referenceSample}=item;
    return {'候选药物':row.molecule.name,'剂量':row.arm.dose,'试验':trialName(row),'候选记录ID':row.id,
      '候选版本':row.version,'给药方式':row.arm.route,'候选人群':groups[row.group]||row.group,'候选估计策略':row.estimand,'治疗周数':row.week,
      '候选数值':row.value,'指标代码':row.metric,'原始单位':row.unit,'候选原件':href(row),
      '参照药物':references[benchmark].title,'参照试验':references[benchmark].study,
      '参照人群':groups[referenceSample?.group]||referenceSample?.group,'参照估计策略':referenceSample?.estimand,
      '试验来源关系':referenceSample?scope(item):null,
      '人群范围差异':referenceSample?difference(item):null,'参照原件':href(referenceSample),
      '参照起始周':reference.range?.[0],'参照终止周':reference.range?.[1],
      '参照同周数值':Number.isFinite(gap)?Number(reference.value.toFixed(4)):null,
      '差距（百分点，参照值减候选值）':Number.isFinite(gap)?Number(gap.toFixed(4)):null,
      '参照数字化误差上界（百分点）':Number.isFinite(gap)&&Number.isFinite(reference.error)?Number(reference.error.toFixed(4)):null,
      '计算状态':methodLabels[method],'计算方法版本':referenceMethod,'右侧权重':Number.isFinite(gap)?reference.fraction:null,
      '解释范围':'同周数的描述性差距。无头对头优效或非劣效推断。',
      ...inputs(reference.left,'左'),...inputs(reference.right,'右')};
  });
  async function render(){
    if(!panel.open)return;
    const results=benchmarkGaps(candidates,rows);
    const valid=results.filter(item=>Number.isFinite(item.gap));
    el('clinical-gap-status').textContent=`${valid.length} 个可计算比较 · ${results.length-valid.length} 个留空。参照使用各自无 T2D 试验的数字化访视。${valid.some(r=>r.sampleDiffers)?'当前包含与参照人群不同的试验。':''}`;
    downloadControl(el('clinical-gap-export'),'glp1-benchmark-efficacy-gap.csv',()=>exportRows(results));
    const showPlot=el('clinical-gap-view').value==='scatter';
    plot.hidden=!showPlot;
    table.hidden=showPlot;
    if(!showPlot){
      table.innerHTML=rowTable(['候选药物 · 剂量','治疗周数','候选估计策略','候选值','参照试验','参照值','差距（pp）','数字化误差（±pp）','计算状态 · 人群','原件'],
        results.map(item=>{
          const {row,benchmark,reference,method,gap,referenceSample}=item;
          return [escape(rowLabel(row)),fmt(row.week),escape(estimateLabel(row.estimand)),
            `${fmt(row.value)} ${row.unit==='%'?'%':'pp'}`,
            escape(`${references[benchmark].title} · ${references[benchmark].study}`),Number.isFinite(gap)?fmt(reference.value):'—',signed(gap),
            Number.isFinite(gap)?fmt(reference.error):'—',escape(`${methodLabels[method]} · 第 ${formatRange(item)} 周${referenceSample?' · '+scope(item)+' · '+difference(item):''}`),
            [sourceLink(href(row),'候选'),sourceLink(href(reference.left||referenceSample),'参照')].filter(Boolean).join(' · ')];
        }));
      return;
    }
    const traces=[...Map.groupBy(valid,item=>item.benchmark)].map(([id,points])=>({
      type:'scatter',mode:'markers',name:`${references[id].title} · ${references[id].study}`,
      marker:{color:references[id].color,size:8,symbol:points.map(p=>p.sampleDiffers?'diamond-open':'circle')},
      x:points.map(p=>p.row.week),y:points.map(p=>p.gap),customdata:points.map(p=>p.row.id),
      hovertext:points.map(p=>[
        `<b>${escape(rowLabel(p.row))}</b>`,escape(trialName(p.row)),escape(estimateLabel(p.row.estimand)),
        `第 ${fmt(p.row.week)} 周 · 候选 ${fmt(p.row.value)} · 参照 ${fmt(p.reference.value)}`,
        `差距 ${signed(p.gap)} pp · ${methodLabels[p.method]}`,
        `参照访视第 ${fmt(p.reference.left.week)}–${fmt(p.reference.right.week)} 周 · 读图误差 ±${fmt(p.reference.error)} pp`,
        `${scope(p)} · ${difference(p)}`
      ].join('<br>')),
      hovertemplate:'%{hovertext}<extra>%{fullData.name}</extra>'
    }));
    await chart('clinical-gap-chart',traces,{
      x:'治疗周数',y:'描述性减重差距（百分点）',
      yaxis:{title:'描述性减重差距（百分点）',automargin:true,gridcolor:'#e4e8ea',zeroline:true,zerolinecolor:'#8297a0'}
    });
    handlePoint(plot,p=>{const row=candidates.find(row=>row.id===p.customdata);if(row)void detail(row,true);});
  }
  function refresh(next){
    if(next)candidates=next;
    request=request.catch(()=>{}).then(render);
    return request;
  }
  panel.addEventListener('toggle',()=>void refresh());
  controls.addEventListener('change',()=>void refresh());
  return refresh;
}
