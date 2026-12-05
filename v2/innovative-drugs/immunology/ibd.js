const remission={uc:'uc-remission',crohns:'crohns-cda'};
const endoscopy={uc:['uc-endo-improve','uc-endo-remission','uc-endo-response'],crohns:['crohns-endo-response','crohns-endo-remission']};
const heading={induction:'诱导疗效',maintenance:'维持疗效',failure:'既往生物制剂或先进治疗失败'};
const fallback={report_phase:'induction',design:'基线随机诱导',prior:'混合人群',cohort:'main'};

function scope(r){
  return r.ibd||fallback;
}
function groupKey(r){
  const {design,prior,cohort}=scope(r);
  return [r.trial_id,cohort,design,prior,r.week,r.molecule_id,r.active.dose,
    r.control.molecule_id||r.control.role,r.control.role==='placebo'?'placebo':r.control.label,r.active.n,r.control.n].join('|');
}
export function reportIBD(db,ind,view,week,design,metric){
  const full=db.comparisons.filter(r=>r.indication_id===ind).map(r=>({...r,...scope(r)}));
  const options=full.filter(r=>view==='failure'?r.prior.startsWith('既往生物制剂'):r.report_phase===view);
  const subsets=options.filter(r=>(week==='all'||Number(week)===r.week)&&(design==='all'||design===r.design));
  const ys=Map.groupBy(subsets,r=>groupKey(r));
  const selected=subsets.filter(r=>r.endpoint_id===(metric==='default'?remission[ind]:metric));
  const pairs=selected.map(r=>({...r,delta:r.control.role==='placebo'?r.difference_pp:null,
    endoscopic:(ys.get(groupKey(r))||[]).find(x=>endoscopy[ind].includes(x.endpoint_id))||null}));
  return {options,subsets,pairs,caption:heading[view]};
}

export function setupIBD(api){
  const {el,safe,source,num,signed,option,exportCsv,plotConfig,endpoints}=api;
  let disease,shown=[];
  function draw(change){
    const db=api.data();
    if(!disease)return;
    const view=el('ibd-view').value;
    const current=reportIBD(db,disease,view,'all','all','default');
    const weeks=[...new Set(current.options.map(r=>r.week))].sort((a,b)=>a-b);
    const primary=current.options.filter(r=>r.endpoint_id===remission[disease]);
    const defaultWeek=view==='induction'?(primary.some(r=>r.week===12)?'12':String(weeks[0]||'all')):'all';
    option('ibd-week',[['all','全部实际访视'],...weeks.map(w=>[String(w),`第 ${w} 周`])],change?defaultWeek:undefined);
    option('ibd-design',[['all','按设计分组'],...[...new Set(current.options.map(r=>r.design))].map(x=>[x,x])],change?'all':undefined);
    const metrics=[...new Set(current.options.map(r=>r.endpoint_id))].filter(x=>x!==remission[disease]);
    option('ibd-metric',[['default',endpoints().get(remission[disease]).name],...metrics.map(id=>[id,endpoints().get(id).name])],change?'default':undefined);
    const {pairs,caption}=reportIBD(db,disease,view,el('ibd-week').value,el('ibd-design').value,el('ibd-metric').value);
    shown=pairs;
    el('ibd-status').textContent=`${caption} · ${pairs.length} 组配对结果。同周数也可能采用不同终点定义。内镜列仅连接同一试验、方案、访视和分析分母。`;
    const grouped=Map.groupBy(pairs,r=>r.design+' · '+r.prior);
    el('ibd-table').innerHTML=pairs.length?`<div class="table-wrap"><table class="ii-table clinical-table ibd-table">
      <thead><tr>${['药物 / 靶点','试验 / 访视','实验 / 对照','安慰剂调整','内镜终点','试验设计及证据'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>
      ${[...grouped].map(([label,rows])=>`<tr class="group"><th colspan="6" scope="rowgroup">${safe(label)}</th></tr>${rows.map(r=>{
        const endo=r.endoscopic,phase=(r.phase||[]).map(x=>x.replace('PHASE','Phase ')).join(' / ');
        return `<tr><td><strong>${safe(r.molecule)}</strong><small>${safe(r.mechanism)} · ${safe(r.active.dose)}</small></td>
          <td>${safe(r.trial_label||r.trial)}<small>${safe(phase)} · 第 ${r.week} 周</small></td>
          <td><span class="clinical-mobile-label">实验组 / 对照组</span>${num(r.value,2)}% vs ${num(r.control_value,2)}%<small>${safe(r.control.label)} · n=${num(r.n_active??r.active.n,0)} / ${num(r.n_control??r.control.n,0)}</small></td>
          <td><span class="clinical-mobile-label">安慰剂调整</span>${r.delta==null?'主动药对照':signed(r.delta)+' pp'}${r.formal?`<small>${safe(r.formal)}</small>`:''}</td>
          <td><span class="clinical-mobile-label">内镜终点</span>${endo?`${num(endo.value,2)}% vs ${num(endo.control_value,2)}%<small>${safe(endpoints().get(endo.endpoint_id).name)}</small>`:'—'}</td>
          <td>${source(r.source_id,'结果原件')}<details><summary>定义与人群</summary>
            <p>${safe(r.analysis)}</p><p>${safe(r.locator)}</p>${endo?`<p>${safe(endo.analysis)} · ${source(endo.source_id,'内镜原件')}</p>`:''}</details></td></tr>`;
      }).join('')}`).join('')}</tbody></table></div>`:'<p class="muted">此条件目前无已入库的可比观测。</p>';
    const secondary=db.ibd_single_arm?.filter(r=>r.indication_id===disease)||[];
    const development=(db.ibd_development||[]).filter(r=>r.indications.includes(disease));
    el('ibd-context').innerHTML=[...secondary.map(r=>`<p><strong>${safe(r.trial)}</strong> · 单臂 · ${safe(r.endpoint)} · 第 ${r.week} 周 ${num(r.value,2)}%（n=${r.n}） · ${source(r.source_id,'登记原件')}</p>`),
      ...development.map(r=>`<p><strong>${safe(r.molecule)}</strong> · ${safe(r.geography)} · ${safe(r.status)}${r.date?' · '+safe(r.date):''}${r.note?' '+safe(r.note):''} ${source(r.source_id,'原件')}</p>`)].join('');
    const axes=pairs.filter(r=>r.delta!=null&&r.endoscopic?.control.role==='placebo');
    const host=el('ibd-plot');
    const P=globalThis.Plotly;
    el('ibd-csv').disabled=!pairs.length;
    el('ibd-png').disabled=!axes.length||!P;
    if(!el('ibd-plot-details').open)return;
    if(!P||!axes.length){
      if(P&&host.data)P.purge(host);
      host.textContent='当前筛选缺少同样本人群、同访视的双终点随机安慰剂比较。';
    }else{
      const traces=[...Map.groupBy(axes,r=>r.design)].map(([name,rows])=>({type:'scatter',mode:'markers',name,
        x:rows.map(r=>r.delta),y:rows.map(r=>r.endoscopic.difference_pp),
        text:rows.map(r=>safe(r.molecule+' · '+(r.trial_label||r.trial)+' · W'+r.week+' · '+r.prior)),
        hovertemplate:'%{text}<br>临床差值 %{x:.1f} pp<br>内镜差值 %{y:.1f} pp<extra>%{fullData.name}</extra>',marker:{size:9}}));
      P.react(host,traces,{height:410,margin:{l:60,r:16,t:35,b:62},font:{size:12,color:'#173143'},legend:{orientation:'h'},
        xaxis:{title:'所选临床终点 · 同试验差值（pp）',zeroline:true},yaxis:{title:'内镜终点 · 同试验差值（pp）',zeroline:true}},plotConfig());
    }
  }
  ['ibd-view','ibd-week','ibd-design','ibd-metric'].forEach(id=>el(id).addEventListener('change',()=>draw(id==='ibd-view')));
  el('ibd-plot-details').addEventListener('toggle',()=>{if(el('ibd-plot-details').open)draw(false);});
  el('ibd-csv').addEventListener('click',()=>exportCsv(`ibd-${disease}-${el('ibd-view').value}.csv`,shown.map(r=>({
    disease,trial:r.trial_label||r.trial,registration:r.registry_ids.join('; '),drug:r.molecule,dose:r.active.dose,
    mechanism:r.mechanism,phase:r.phase?.join('/'),control:r.control.label,week:r.week,design:r.design,prior:r.prior,
    endpoint:endpoints().get(r.endpoint_id).name,definition:r.analysis,active_pct:r.value,control_pct:r.control_value,
    n_active:r.n_active??r.active.n,n_control:r.n_control??r.control.n,placebo_adjusted_pp:r.delta,
    endoscopy_endpoint:r.endoscopic?endpoints().get(r.endoscopic.endpoint_id).name:null,endoscopy_active_pct:r.endoscopic?.value,
    endoscopy_control_pct:r.endoscopic?.control_value,formal:r.formal,source:api.data().sources[r.source_id].url
  }))));
  el('ibd-png').addEventListener('click',()=>api.imageExport('ibd-plot',`ibd-${disease}-clinical-endoscopy`));
  return ind=>{
    disease=ind in remission?ind:null;
    el('ibd-report').hidden=!disease;
    if(disease){el('ibd-view').value='induction';draw(true);}
  };
}
