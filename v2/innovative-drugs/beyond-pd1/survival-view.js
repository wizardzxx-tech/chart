import {chart,colors,el,escape,fmt,option,rowTable,sourceLink} from '../components.js';
import {downloadControl,plotControl} from '../../assets/research-export.js';
import {chooseKMCurves,isKM,kmMedian,landmark,restrictedMean,riskHorizon} from './analytics.js';

export function mountSurvival(data,{title,armName,stage}){
  const groups=new Map([...Map.groupBy(data.survival_curves,r=>r.analysis_id)].map(([k,rows])=>[k,chooseKMCurves(rows)]));
  if(!groups.size){el('km-note').textContent='暂无已核实的公开曲线或 Landmark。';return;}
  const riskByCurve=new Map(data.risk_tables.map(r=>[r.curve_id,r]));
  const analysis=id=>data.analysis.get(id);
  const compare=id=>data.comparison.get(analysis(id).comparison_id);
  const setting=id=>data.setting.get(compare(id).setting_id);
  const note=(id,label)=>sourceLink(data.source.get(id)?.url,label);
  const order=[...groups.keys()].sort((a,b)=>groups.get(b).filter(isKM).length-groups.get(a).filter(isKM).length||
    (analysis(b).endpoint==='OS')-(analysis(a).endpoint==='OS')||(analysis(b).cutoff||'').localeCompare(analysis(a).cutoff||'')||a.localeCompare(b));
  const label=id=>{
    const r=analysis(id),c=compare(id);
    return `${title(data,c)} · ${r.endpoint} · ${groups.get(id).some(isKM)?stage[r.analysis_stage]:'Landmark'} · ${r.cutoff||'截止日未列明'}`;
  };
  el('km-controls').innerHTML=[
    option('km-mode','比较模式',[['single','Single Trial'],['overlay','Cross-trial Overlay'],['control','Control Arm Benchmark']],'single'),
    option('km-curve','基准分析',order.map(id=>[id,label(id)]),order[0]),
    option('km-range','观察范围',[['common','共同观察范围'],['full','各曲线原文范围']],'common'),
    option('km-threshold','最低风险集',[['0','不限'],['5','≥ 5 人'],['10','≥ 10 人'],['20','≥ 20 人']],'0'),
    '<label>RMST 截止月<input type="number" id="km-tau" min="0.5" step="0.5"></label>',
    '<label>Landmark 月<input type="number" id="km-month" min="0" value="12" step="0.5"></label>',
    '<label class="inline" id="km-opt-in" hidden><input type="checkbox" id="km-cross-setting">允许跨治疗场景</label>'
  ].join('');
  const pick=id=>el('km-'+id).value;
  let overlaySelection=new Map(),chosenBaseline='',queue=Promise.resolve();
  function renderPicker(reset){
    const base=pick('curve'),head=analysis(base),anchor=setting(base),mode=pick('mode');
    const panel=el('km-arm-picker');
    el('km-opt-in').hidden=mode==='single';
    if(chosenBaseline!==base){
      overlaySelection=new Map();
      chosenBaseline=base;
    }
    if(reset==='mode')overlaySelection.delete(base);
    const other=mode==='single'?[]:order.filter(id=>id!==base&&analysis(id).endpoint===head.endpoint&&
      (el('km-cross-setting').checked||setting(id).id===anchor.id)&&groups.get(id).some(isKM));
    function selection(id){
      if(!overlaySelection.has(id))overlaySelection.set(id,new Set(id===base?groups.get(id).map(r=>r.id):[]));
      return overlaySelection.get(id);
    }
    const ids=[base,...other];
    panel.innerHTML=ids.map(id=>{
      const c=compare(id);
      const list=groups.get(id).filter(k=>mode!=='control'||k.arm_id===c.control_arm_id);
      return list.length?`<fieldset><legend>${escape(label(id))}</legend>${list.map(k=>
        `<label class="inline"><input type="checkbox" value="${escape(k.id)}" data-km-analysis="${escape(id)}"${selection(id).has(k.id)?' checked':''}> ${escape(k.arm_id===c.control_arm_id?'对照组':'实验组')} · ${escape(armName(data,k.arm_id))}</label>`).join('')}</fieldset>`:'';
    }).join('');
  }
  async function render(reset,updatePicker=true){
    if(updatePicker)renderPicker(reset);
    const threshold=Number(pick('threshold')),mode=pick('mode'),base=pick('curve'),month=Number(pick('month'));
    const r=analysis(base),selected=[...el('km-arm-picker').querySelectorAll('input:checked')].map(input=>{
      const id=input.dataset.kmAnalysis,k=groups.get(id).find(k=>k.id===input.value);
      const risk=riskByCurve.get(k.id);
      return {id,k,risk,limit:riskHorizon(k,risk,threshold)};
    });
    const curveRows=selected.filter(x=>isKM(x.k));
    const levels=curveRows.map(x=>x.limit);
    const shared=levels.length&&levels.every(v=>v!=null)?Math.min(...levels):null;
    const tp=el('km-tau');tp.disabled=shared==null||shared<=0;tp.max=shared??0;
    if(reset||Number(tp.value)>shared)tp.value=tp.disabled?'':String(Math.floor(shared/6)*6||Math.floor(shared)||shared);
    const tau=Number(tp.value);
    const plotted=selected.map(x=>{
      const limit=pick('range')==='common'?shared:x.limit;
      const supported=threshold===0||x.limit!=null;
      if(!supported||x.limit===0)return {...x,pts:[]};
      const cap=limit??x.limit??Infinity;
      const pts=x.k.points.filter(p=>p[0]<=cap);
      if(isKM(x.k)&&Number.isFinite(cap)&&pts.length&&pts.at(-1)[0]<cap&&cap<=x.k.points.at(-1)[0])pts.push([cap,pts.at(-1)[1]]);
      return {...x,pts};
    }).filter(x=>x.pts.length);
    const traces=plotted.map(({id,k,pts})=>{
      const exp=k.arm_id===compare(id).experimental_arm_id;
      const color=mode==='single'?(exp?'#146d5d':'#355e93'):colors[order.indexOf(id)%colors.length];
      return {type:'scatter',mode:isKM(k)?'lines':'markers',name:mode==='single'?armName(data,k.arm_id):
        `${title(data,compare(id))} · ${armName(data,k.arm_id)}`,
        x:pts.map(p=>p[0]),y:pts.map(p=>p[1]),line:{shape:'hv',width:2.35,color,dash:exp?'solid':'dash'},
        marker:{color,size:9},hovertemplate:'%{x:.2f} 月 · %{y:.2f}%<extra>%{fullData.name}</extra>'};
    });
    const graph=await chart('km-chart',traces,{x:'月',y:r.endpoint+'（%）',height:440,
      yaxis:{gridcolor:'#e7eeee',title:r.endpoint+'（%）',range:[0,103],automargin:true}});
    const csv=plotted.flatMap(({id,k,pts})=>pts.map(([t,v])=>({
      '试验':title(data,compare(id)),'场景':setting(id).name,'分析':analysis(id).endpoint,'截止日':analysis(id).cutoff,
      '治疗组':armName(data,k.arm_id),'月':t,'生存率（%）':v,'风险集下限':threshold,
      '来源类型':k.points.some(p=>p[0]===t)?k.origin:'共同截止月的阶梯值','图示误差百分点':k.error_pp,
      '方法':k.method,'图号／页码':k.locator,'原件':data.source.get(k.source_id)?.url,'原件SHA-256':data.source.get(k.source_id)?.sha256})));
    downloadControl(el('km-export'),'beyond-pd1-survival-curves.csv',()=>csv);
    plotControl(el('km-export'),graph,'beyond-pd1-survival-curves',csv.length>0);
    const cross=new Set(selected.map(x=>setting(x.id).id)).size>1;
    const crossNote=cross?'跨场景人群不可直接比较。':mode==='single'?'':'组间基线、治疗方案及随访差异仍适用。';
    const pointRisk=curveRows.filter(x=>x.risk?.points.some(p=>p.at_risk<10));
    const missingRisk=selected.filter(x=>threshold>0&&x.limit==null);
    const alphaWarnings=[crossNote,pointRisk.length?'原图尾部含风险集少于 10 人时点。':'',
      threshold>0?'截断于所选各组最后一个符合阈值的实报风险集时点。':'',
      missingRisk.length?`${missingRisk.length} 组无可核实的阈值覆盖。`:''].filter(Boolean).join(' ');
    const means=tp.disabled?[]:selected.map(({k})=>restrictedMean(k,tau));
    const expIndex=selected.findIndex(({id,k})=>compare(id).experimental_arm_id===k.arm_id);
    const ctlIndex=selected.findIndex(({id,k})=>compare(id).control_arm_id===k.arm_id);
    const m1=means[expIndex],m2=means[ctlIndex];
    const meanText=shared!=null&&shared>0?`共同观察至 ${fmt(shared)} 月 · RMST(${fmt(tau)}月)${mode==='single'&&m1!=null&&m2!=null?
      ` ${fmt(m1)} / ${fmt(m2)} 月，实验组减对照组 ${fmt(m1-m2)} 月（原图近似）`:' 见下表'}`:
      selected.length&&!curveRows.length?'原文仅保留已核实 Landmark，RMST 留空。':'暂无共同观察窗，RMST 留空。';
    el('km-note').innerHTML=`截止日 ${escape(r.cutoff||'未披露')} · ${escape(meanText)} `+
      [...new Set(selected.map(x=>x.k.source_id))].map(id=>note(id,'生存图原件')).join(' · ')+
      (alphaWarnings?`<p class="km-warnings">${escape(alphaWarnings)}</p>`:'');
    const within=x=>x.k.origin==='reported_landmark'?threshold===0:month<=(pick('range')==='common'&&shared!=null?shared:x.limit??-1);
    el('km-summary').innerHTML=rowTable(['分析','组别','曲线中位（月）',`${fmt(month)} 月生存率`,'风险集','RMST（月）'],selected.map((x,i)=>{
      const hit=x.risk?.points.find(p=>p.month===month),obs=within(x)?landmark(x.k,month):null;
      const median=kmMedian(x.k);
      const visibleMedian=median!=null&&(x.limit??-1)>=median&&(!threshold||pick('range')!=='common'||shared==null||median<=shared);
      return [escape(label(x.id)),escape(armName(data,x.k.arm_id)),visibleMedian?fmt(median):'—',
        obs?`${fmt(obs.value)}% · ${obs.origin}`:'—',hit?fmt(hit.at_risk):'—',means[i]==null?'—':fmt(means[i])];
    }));
    el('km-landmark').innerHTML=rowTable(['分析','组别','实报 Landmark（月）','生存率（%）','证据'],selected.flatMap(({id,k})=>
      k.landmarks.map(p=>[escape(label(id)),escape(armName(data,k.arm_id)),fmt(p.month),fmt(p.survival),
        note(p.source_id||k.source_id,k.error_pp?`原图 · 数字化误差 ±${fmt(k.error_pp)} pct`:'原文实报')])));
    el('km-risk').innerHTML=rowTable(['分析','组别','观察月','风险人数','累计事件数','累计删失数','原图'],selected.flatMap(({id,k,risk})=>
      (risk?.points||[]).map(p=>[escape(label(id)),escape(armName(data,k.arm_id)),fmt(p.month),fmt(p.at_risk),
        p.events==null?'未披露':fmt(p.events),p.censored==null?'未披露':fmt(p.censored),note(risk.source_id,'图表原件')])));
  }
  function schedule(reset='',picker=true){
    queue=queue.then(()=>render(reset,picker)).catch(error=>{el('km-note').textContent=error.message;});
    return queue;
  }
  el('km-controls').addEventListener('change',e=>{
    const reset=['km-curve','km-mode','km-threshold'].includes(e.target.id)?e.target.id.slice(3):'';
    schedule(reset,['km-curve','km-mode','km-cross-setting'].includes(e.target.id));
  });
  el('km-arm-picker').addEventListener('change',e=>{
    const selections=overlaySelection.get(e.target.dataset.kmAnalysis);
    if(e.target.checked)selections.add(e.target.value);else selections.delete(e.target.value);
    schedule('arms',false);
  });
  return schedule('initial');
}
