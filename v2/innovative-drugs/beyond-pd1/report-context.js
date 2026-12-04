import {el,escape,rowTable,sourceLink} from '../components.js';

export function mountReportContext(data,ui){
  const report=data.report_review;
  if(!report)return;
  const candidates=report.candidates.filter(r=>r.tumors.includes(data.tumor));
  el('readout-review').querySelector('summary').textContent=`精选审核与候选${report.due?' · 审核到期':''}${candidates.length?` · ${candidates.length} 项候选`:''}`;
  el('readout-review-note').textContent=`上次精选审核 ${report.reviewed_on} · 下次审核 ${report.next_review_due}`+
    (report.due?'（到期）':'')+` · ${candidates.length} 项候选待编辑确认。`;
  el('readout-review-table').innerHTML=candidates.length?rowTable(['候选试验','披露日期','依据及审核状态'],candidates.map(r=>[
    escape(r.title),escape(r.date),sourceLink(r.url,r.status==='published_result'?'已入库结果 · 待选入':'登记结果待核实')
  ])):'<p class="muted">本癌种当前没有新增精选候选。</p>';
  const featured=report.selection[data.tumor].map(id=>data.comparison.get(id)).filter(Boolean);
  const related=new Set(['pd1','pdl1','pd1-vegf','pdl1-vegf','pd1-tigit']);
  const agents=arm=>data.regimen_components.filter(p=>p.regimen_id===data.arm.get(arm)?.regimen_id&&
    related.has(data.molecule.get(p.molecule_id)?.mechanism)).map(p=>p.molecule_id);
  const mark=(flag,label)=>flag?`<strong class="report-mark">${label}</strong>`:'—';
  el('displacement-view').innerHTML=rowTable(['试验／场景','实验组／对照组','替代 PD-(L)1','替代化疗','保留 PD-(L)1','扩大治疗场景'],
    featured.map(c=>{
      const old=agents(c.control_arm_id),test=agents(c.experimental_arm_id);
      return [ui.link(data,c.source_id,ui.title(data,c))+`<small>${escape(data.setting.get(c.setting_id).name)}</small>`,
        `${escape(ui.armName(data,c.experimental_arm_id))}<small>${escape(ui.armName(data,c.control_arm_id))}</small>`,
        mark(c.displacement==='replace_pd1','替代'),mark(['replace_chemo','keep_pd1_replace_chemo'].includes(c.displacement),'替代'),
        mark(old.some(id=>test.includes(id)),'保留'),mark(c.displacement==='earlier_line','治疗前移')];
    }));

  const active=new Set(['RECRUITING','ACTIVE_NOT_RECRUITING','NOT_YET_RECRUITING','ENROLLING_BY_INVITATION']);
  const limit=new Date(data.as_of);limit.setUTCFullYear(limit.getUTCFullYear()+2);
  const cutoff=limit.toISOString().slice(0,10);
  const within=stamp=>stamp&&stamp>=data.as_of&&stamp<=cutoff;
  const candidatesByTrial=Map.groupBy(data.catalysts,r=>r.trial_id);
  const results=data.trials.filter(t=>t.phases.includes('PHASE3')&&active.has(t.disposition||t.status)).flatMap(t=>{
    const catalysts=candidatesByTrial.get(t.id)||[];
    const guide=catalysts.filter(r=>r.date_basis.toLowerCase().startsWith('company')&&within(r.period));
    const registry=catalysts.find(r=>r.date_basis==='registry estimated primary completion'&&within(r.period));
    const records=data.trial_comparisons.filter(c=>c.trial_id===t.id);
    const results=records.flatMap(c=>data.resultsByComparison.get(c.id)||[]).filter(r=>r.company_readout_guidance);
    if(!guide.length&&!registry&&!results.length)return [];
    const stamp=[registry?.period,...guide.map(r=>r.period)].filter(Boolean).sort()[0]||'';
    const stage=[...new Set(records.map(c=>data.setting.get(c.setting_id).name))].join('／');
    const notes=[...new Map(results.map(r=>[r.company_readout_guidance,r])).values()];
    return [{stamp,row:[ui.link(data,t.source_id,t.oncology_name||t.title),escape(stage||'见注册方案'),escape(t.sponsor),
      [...guide.map(r=>ui.link(data,r.source_id,r.period)),...notes.map(r=>escape(r.company_readout_guidance)+' '+ui.link(data,r.source_id,'原件'))].join('<br>')||'未披露',
      registry?ui.link(data,registry.source_id,registry.period):'未列入两年窗口']}];
  }).sort((a,b)=>a.stamp.localeCompare(b.stamp));
  el('phase3-view').innerHTML=rowTable(['III 期试验','治疗场景','申办方','公司读出指引','登记预计主要完成日'],results.map(r=>r.row));
}

export function initAdvancedResearch(){
  const tools=el('advanced-research');
  function reveal(){
    const target=el(location.hash.slice(1));
    if(!target||!tools.contains(target))return;
    if(!tools.open){tools.open=true;requestAnimationFrame(()=>target.scrollIntoView());}
  }
  addEventListener('hashchange',reveal);
  document.addEventListener('click',event=>{
    const hash=event.target.closest('a[href^="#"]')?.hash;
    const target=hash&&el(hash.slice(1));
    if(target&&tools.contains(target))tools.open=true;
  });
  tools.addEventListener('toggle',()=>{
    if(tools.open)for(const graph of tools.querySelectorAll('.js-plotly-plot')){
      if(graph.offsetWidth)window.Plotly.Plots.resize(graph);
    }
  });
  reveal();
}
