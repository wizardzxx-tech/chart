const remission={uc:'uc-remission',crohns:'crohns-cda'};
const endoscopy={uc:['uc-endo-improve','uc-endo-remission','uc-endo-response'],crohns:['crohns-endo-response','crohns-endo-remission']};
const heading={induction:'诱导疗效',maintenance:'维持疗效',failure:'既往生物制剂或先进治疗失败'};
const fallback={report_phase:'induction',design:'基线随机诱导',prior:'混合人群',cohort:'main'};

function scope(r){
  return {...fallback,...r.ibd};
}
function groupKey(r){
  const {design,prior,cohort}=scope(r);
  return [r.trial_id,r.indication_id,cohort,design,prior,r.ibd?.analysis_population_key||r.population,r.ibd?.estimand||r.origin,r.week,r.molecule_id,r.active.dose,
    r.control.molecule_id||r.control.role,r.control.role==='placebo'?'placebo':r.control.label,r.active.n,r.control.n].join('|');
}
export function reportIBD(db,ind,view,week,design,metric){
  const full=db.comparisons.filter(r=>r.indication_id===ind).map(r=>({...r,...scope(r)}));
  const options=full.filter(r=>view==='failure'?r.prior.startsWith('既往生物制剂'):r.report_phase===view);
  const isPrimary=r=>(db.ibd_primary_weeks?.[r.trial_id+'/'+ind]||db.ibd_primary_weeks?.[r.trial_id]||[]).includes(r.week);
  const subsets=options.filter(r=>(week==='all'||(week==='primary'?isPrimary(r):Number(week)===r.week))&&(design==='all'||design===r.design));
  const ys=Map.groupBy(subsets,r=>groupKey(r));
  const selected=subsets.filter(r=>r.endpoint_id===(metric==='default'?remission[ind]:metric));
  const pairs=selected.map(r=>({...r,delta:r.control.role==='placebo'?r.difference_pp:null,
    endoscopic:(ys.get(groupKey(r))||[]).filter(x=>endoscopy[ind].includes(x.endpoint_id)&&x.endpoint_id!==r.endpoint_id)
      .sort((a,b)=>endoscopy[ind].indexOf(a.endpoint_id)-endoscopy[ind].indexOf(b.endpoint_id))}));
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
    const defaultWeek=view==='induction'?'primary':'all';
    const windowOptions=view==='induction'?[['primary','预设主要诱导访视']]:[];
    option('ibd-week',[...windowOptions,['all','全部实际访视'],...weeks.map(w=>[String(w),`第 ${w} 周`])],change?defaultWeek:undefined);
    option('ibd-design',[['all','按设计分组'],...[...new Set(current.options.map(r=>r.design))].map(x=>[x,x])],change?'all':undefined);
    const metrics=[...new Set(current.options.map(r=>r.endpoint_id))].filter(x=>x!==remission[disease]);
    option('ibd-metric',[['default',endpoints().get(remission[disease]).name],...metrics.map(id=>[id,endpoints().get(id).name])],change?'default':undefined);
    const {pairs,caption}=reportIBD(db,disease,view,el('ibd-week').value,el('ibd-design').value,el('ibd-metric').value);
    shown=pairs;
    const selectedWeek=el('ibd-week').value;
    const notes=selectedWeek==='primary'
      ?[...new Set(current.options.map(r=>r.trial_id))].map(id=>db.ibd_primary_display_notes?.[id]).filter(Boolean)
      :[];
    el('ibd-status').textContent=[
      `${caption} · ${pairs.length} 组配对结果。同周数也可能采用不同终点定义。内镜列仅连接同一试验、方案、访视和分析分母。`,
      ...notes
    ].join(' ');
    const ordered=[...pairs].sort((a,b)=>a.report_phase.localeCompare(b.report_phase)||a.week-b.week);
    const grouped=Map.groupBy(ordered,r=>{
      const phase=r.report_phase==='induction'?'诱导':'维持';
      return [phase,selectedWeek==='primary'?`第 ${r.week} 周`:null,r.design,r.prior].filter(Boolean).join(' · ');
    });
    el('ibd-table').innerHTML=pairs.length?`<div class="table-wrap"><table class="ii-table clinical-table ibd-table">
      <thead><tr>${['药物 / 靶点','试验 / 访视','实验 / 对照','安慰剂调整','内镜终点','试验设计及证据'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>
      ${[...grouped].map(([label,rows])=>`<tr class="group"><th colspan="6" scope="rowgroup">${safe(label)}</th></tr>${rows.map(r=>{
        const endo=r.endoscopic,phase=(r.phase||[]).map(x=>x.replace('PHASE','Phase ')).join(' / ');
        return `<tr><td><strong>${safe(r.molecule)}</strong><small>${safe(r.mechanism)} · ${safe(r.active.dose)}</small></td>
          <td>${safe(r.trial_label||r.trial)}<small>${safe(phase)} · 第 ${r.week} 周</small></td>
          <td><span class="clinical-mobile-label">实验组 / 对照组</span>${num(r.value,2)}% vs ${num(r.control_value,2)}%<small>${safe(r.control.label)} · n=${num(r.n_active??r.active.n,0)} / ${num(r.n_control??r.control.n,0)}</small></td>
          <td><span class="clinical-mobile-label">安慰剂调整</span>${r.delta==null?'主动药对照':signed(r.delta)+' pp'}${r.formal?`<small>${safe(r.formal)}</small>`:''}</td>
          <td><span class="clinical-mobile-label">内镜终点</span>${endo.length?endo.map(e=>`<div>${num(e.value,2)}% vs ${num(e.control_value,2)}%<small>${safe(endpoints().get(e.endpoint_id).name)}${e.formal?' · '+safe(e.formal):''}</small></div>`).join(''):'—'}</td>
          <td>${source(r.source_id,'结果原件')}<details><summary>定义与人群</summary>
            <p>${safe(r.analysis)}</p><p>${safe(r.locator)}</p>${endo.map(e=>`<p>${safe(e.analysis)} · ${source(e.source_id,'内镜原件')}</p>`).join('')}</details></td></tr>`;
      }).join('')}`).join('')}</tbody></table></div>`:'<p class="muted">此条件目前无已入库的可比观测。</p>';
    const tl=new Set(['tulisokibart','afimkibart','duvakitug']);
    const tlRows=reportIBD(db,disease,'induction','primary','all','default').pairs.filter(r=>tl.has(r.molecule_id));
    el('tl1a-table').innerHTML=clinicalTable(api,['药物 / 企业','试验 / 剂量','临床缓解（实验 vs 安慰剂）','匹配内镜终点','既往治疗 / 正式检验 / 原件'],
      tlRows.map(r=>[
        safe(r.molecule)+'<small>'+safe(r.company)+'</small>',
        safe(r.trial_label||r.trial)+'<small>'+safe(r.active.dose)+' · W'+r.week+' · '+safe(r.phase.join('/').replaceAll('PHASE','Phase '))+'</small>',
        num(r.value,2)+'% vs '+num(r.control_value,2)+'%<small>'+safe(r.trial_id==='NCT04090411'?'总 Mayo':disease==='uc'?'改良 Mayo':'CDAI')+'</small>',
        r.endoscopic.map(e=>safe(endpoints().get(e.endpoint_id).name)+' '+num(e.value,2)+'% vs '+num(e.control_value,2)+'%').join('<br>')||'—',
        safe(r.prior)+'<small>'+safe(r.formal||'分析口径及检验见原件')+'</small>'+source(r.source_id,'原始结果')
      ]));
    const events=(db.immunology_catalysts||[]).filter(r=>tl.has(r.molecule_id)&&db.trials.some(t=>
      (r.trial_ids||[r.trial_id]).includes(t.id)&&t.indication_ids.includes(disease)));
    if(events.length)el('tl1a-table').insertAdjacentHTML('beforeend','<p class="muted">'+events.map(r=>
      safe(db.molecules[r.molecule_id].name)+' '+safe(r.period)+' · '+safe(r.date_basis==='registry estimated primary completion'?'登记预计完成':r.date_basis)+' '+source(r.source_id,'原件')).join(' ｜ ')+'</p>');
    const safety=db.ibd_safety.filter(r=>r.indication_id===disease);
    el('ibd-safety-table').innerHTML=clinicalTable(api,['试验 / 疗效阶段','实际试验方案','SAE（实验 / 对照）','因 AE 停药或退出（实验 / 对照）','安全性分析期间及来源'],
      safety.map(r=>[safe(r.label)+'<small>'+safe(heading[r.phase])+'</small>',safe(r.regimen),
        `${safe(r.active.group)} ${num(r.active.a,0)}/${num(r.active.n,0)}<br>${safe(r.control.group)} ${num(r.control.a,0)}/${num(r.control.n,0)}`,
        r.withdrawal?`${num(r.withdrawal.active.pct,1)}% vs ${num(r.withdrawal.control.pct,1)}%<small>因 AE 停药 · ${safe(r.withdrawal.window)}</small>`:
          r.study_withdrawal?`${r.study_withdrawal.values.map((x,i)=>x+'/'+r.study_withdrawal.n[i]).join(' vs ')}<small>因 AE 退出 · ${safe(r.study_withdrawal.window)}</small>`:'—',
        safe(r.window)+'<small>按原安全性观察窗口统计</small> '+source(r.source_id,'安全性原件')]));
    const secondary=db.ibd_single_arm?.filter(r=>r.indication_id===disease)||[];
    const development=(db.ibd_development||[]).filter(r=>r.indications.includes(disease));
    el('ibd-context').innerHTML=[...secondary.map(r=>`<p><strong>${safe(r.trial)}</strong> · 单臂 · ${safe(r.endpoint)} · 第 ${r.week} 周 ${num(r.value,2)}%（n=${r.n}） · ${source(r.source_id,'登记原件')}</p>`),
      ...development.map(r=>`<p><strong>${safe(r.molecule)}</strong> · ${safe(r.geography)} · ${safe(r.status)}${r.date?' · '+safe(r.date):''}${r.note?' '+safe(r.note):''} ${source(r.source_id,'原件')}</p>`)].join('');
    const axes=pairs.flatMap(r=>r.delta==null?[]:r.endoscopic.filter(e=>e.control.role==='placebo').map(e=>({...r,paired:e})));
    const host=el('ibd-plot');
    const P=globalThis.Plotly;
    el('ibd-csv').disabled=!pairs.length;
    el('ibd-png').disabled=!axes.length||!P;
    if(!el('ibd-plot-details').open)return;
    if(!P||!axes.length){
      if(P&&host.data)P.purge(host);
      host.textContent='当前筛选缺少同样本人群、同访视的双终点随机安慰剂比较。';
    }else{
      const traces=[...Map.groupBy(axes,r=>endpoints().get(r.paired.endpoint_id).name)].map(([name,rows])=>({type:'scatter',mode:'markers',name,
        x:rows.map(r=>r.delta),y:rows.map(r=>r.paired.difference_pp),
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
    ...Object.fromEntries(endoscopy[disease].flatMap(id=>{
      const endpoint=r.endoscopic.find(e=>e.endpoint_id===id);
      return [[id+'_active_pct',endpoint?.value],[id+'_control_pct',endpoint?.control_value],
        [id+'_definition',endpoint?.analysis],[id+'_source',endpoint?api.data().sources[endpoint.source_id].url:null]];
    })),
    formal:r.formal,source:api.data().sources[r.source_id].url
  }))));
  el('ibd-png').addEventListener('click',()=>api.imageExport('ibd-plot',`ibd-${disease}-clinical-endoscopy`));
  return ind=>{
    disease=ind in remission?ind:null;
    el('ibd-report').hidden=!disease;
    if(disease){el('ibd-view').value='induction';draw(true);}
  };
}

function clinicalTable({safe},columns,rows){
  return '<div class="table-wrap"><table class="ii-table"><thead><tr>'+columns.map(c=>'<th>'+safe(c)+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
