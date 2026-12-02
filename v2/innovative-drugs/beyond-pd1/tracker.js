import {all,chart,colors,el,escape,fmt,handlePoint,index,option,pct,readAsset,rowTable,sourceLink} from '../components.js';
import {annotateReport} from '../clinical-report-layout.js';
import {downloadControl,plotControl} from '../../assets/research-export.js';
import {matchEndpoints,rank,restrictedMean,salesSeries} from './analytics.js';

const mechanism={
  pd1:'PD-1',pdl1:'PD-L1',ctla4:'CTLA-4','pd1-vegf':'PD-1／VEGF','pdl1-vegf':'PD-L1／VEGF',
  'trop2-adc':'TROP2 ADC','adc-io':'ADC＋IO','her3-adc':'HER3 ADC','her2-adc':'HER2 ADC','pd1-tigit':'PD-1／TIGIT'
};
const paths={io_baseline:'PD-(L)1 标准治疗基准',replace_pd1:'替换 PD-(L)1',replace_chemo:'替换化疗',keep_pd1_replace_chemo:'保留 PD-(L)1、替换化疗',
  add_io:'新增免疫治疗',add_adc:'在 PD-(L)1 方案中加入 ADC',earlier_line:'治疗前移',other:'其他方案改变',
  current_pd1:'现有 PD-(L)1 市场',replacement_io:'新一代 IO 替代',adc_replaces_chemo:'ADC 替代化疗',
  adc_addon:'ADC 联合增量',pd1vegf_adc:'PD-1/VEGF 与 ADC 联合',expanded_access:'免疫低敏感人群新增市场'};
const states={met:'达到预设终点',failed:'未达预设终点',descriptive:'描述性',immature:'尚不成熟',undisclosed:'未披露'};
const stage={final:'最终',interim:'期中',primary:'主要分析',followup:'随访更新',topline:'公司顶线'};
const status={COMPLETED:'已完成',RECRUITING:'入组中',ACTIVE_NOT_RECRUITING:'随访中',NOT_YET_RECRUITING:'尚未入组',
  ENROLLING_BY_INVITATION:'邀请入组',TERMINATED:'已终止',WITHDRAWN:'撤回',SUSPENDED:'暂停',UNKNOWN:'未知'};
const color={pd1:'#264670','pd1-vegf':'#146d5d','pdl1-vegf':'#5e4ca0','trop2-adc':'#a65631','adc-io':'#217c94','her3-adc':'#884c78'};
const region={world:'全球',us:'美国',intl:'国际',europe:'欧洲',japan:'日本','rest-of-world':'其余地区',emerging:'新兴市场',china:'中国'};
const measures={grade3plus_trae:'Grade ≥3 TRAE',grade3plus_teae:'Grade ≥3 TEAE',discontinuation_trae:'因 TRAE 停药',
  serious_trae:'严重 TRAE',treatment_related_ild:'治疗相关 ILD',all_grade_trae:'全部 TRAE',ORR:'ORR',DCR:'DCR'};
const scope=['high','positive','nonsq','sq','egfr','postio','early'];
const query=new URLSearchParams(location.search);
const pick=id=>el(id).value;
const pointKey=(r)=>[r.company_id,r.product_id,r.region,r.currency,r.geo_scope,r.period].join('|');
const axis={gridcolor:'#e7eeee',zeroline:false,automargin:true};
const hr=v=>Number.isFinite(v)?Number(v).toFixed(2):'未披露';
const ci=r=>r.ci_low==null?'区间未披露':`95% CI ${hr(r.ci_low)}–${hr(r.ci_high)}`;
const med=(r,a)=>r[`median_${a}_status`]==='not_reached'?'未达到':fmt(r[`median_${a}`]);
const labelFor=c=>mechanism[c.mechanism]||c.mechanism;
const link=(data,id,label)=>sourceLink(data.source.get(id)?.url,label||data.source.get(id)?.title);
const errorArray=(rows)=>({type:'data',symmetric:false,visible:true,
  array:rows.map(r=>r.ci_high==null?0:r.ci_high-r.hr),arrayminus:rows.map(r=>r.ci_low==null?0:r.hr-r.ci_low),
  color:'#859498',thickness:1.2,width:3});
function makeIndex(raw){
  return {...raw,source:index(raw.sources),trial:index(raw.trials),product:index(raw.products),arm:index(raw.trial_arms),
    setting:index(raw.treatment_settings),comparison:index(raw.trial_comparisons),analysis:index(raw.survival_analyses),
    regimen:index(raw.regimens),company:index(raw.companies),molecule:index(raw.molecules),
    resultsByComparison:Map.groupBy(raw.survival_analyses,r=>r.comparison_id)};
}
const settingOptions=data=>data.treatment_settings.map(r=>[r.id,r.name]);
const title=(data,c)=>data.trial.get(c.trial_id)?.oncology_name||c.trial_id;
const armName=(data,id)=>data.regimen.get(data.arm.get(id)?.regimen_id)?.name||'无对照组';
const marketRegion=c=>c.region||'见原文';

function exportPlot(id,name,records,graph){
  downloadControl(el(id),name+'.csv',()=>records);
  plotControl(el(id),graph,name,records.length>0);
}

function analysisExport(data,r){
  const c=data.comparison.get(r.comparison_id),s=data.source.get(r.source_id);
  return {'试验':title(data,c),'登记号':data.trial.get(c.trial_id)?.registry_ids.join(' / '),'治疗场景':data.setting.get(c.setting_id).name,
    '作用机制':labelFor(c),'实验组':armName(data,c.experimental_arm_id),'对照组':armName(data,c.control_arm_id),'样本地区':marketRegion(c),
    '实验组随机人数':data.arm.get(c.experimental_arm_id).n,'对照组随机人数':data.arm.get(c.control_arm_id)?.n,
    '分析集':r.population,'分析集人数':r.analysis_n,'截止日':r.cutoff,'随访（月）':r.followup_months,'终点':r.endpoint,
    '结果状态':states[r.result_status],'分析阶段':stage[r.analysis_stage]||r.analysis_stage,'评估方法':r.assessment,
    '检验层级':r.hierarchy,'HR':r.hr,'CI 下限':r.ci_low,'CI 上限':r.ci_high,'P值':r.p_value,'单双侧':r.p_sidedness,'α界值':r.alpha_boundary,
    '实验组中位数（月）':r.median_exp,'对照组中位数（月）':r.median_ctl,'实验组中位数状态':r.median_exp_status,
    '对照组中位数状态':r.median_ctl_status,'事件数':r.event_count?.join?.(' / ')??r.event_count,'原文说明':r.note,
    '来源类型':s?.kind,'原件':s?.url,'原件位置':s?.locator,'原件版本哈希':s?.sha256,'分析ID':r.id};
}

function showEvidence(data,id,rows,comparison){
  const c=comparison||data.comparison.get(rows[0]?.comparison_id);
  if(!c)return;
  const t=data.trial.get(c.trial_id),s=data.setting.get(c.setting_id);
  const expr=data.arm.get(c.experimental_arm_id),ctrl=data.arm.get(c.control_arm_id);
  el(id).innerHTML=`<strong>${escape(title(data,c))} · ${escape(s.name)} · ${escape(c.region)}</strong>
    <p>${escape(armName(data,c.experimental_arm_id))}（n=${fmt(expr.n)}） / ${escape(armName(data,c.control_arm_id))}${ctrl?`（n=${fmt(ctrl.n)}）`:''}</p>
    <small>${escape([s.stage,s.drivers,s.prior_therapy,s.biomarker?`${s.biomarker.score} ${s.biomarker.operator} ${s.biomarker.threshold}%`:null].filter(Boolean).join(' · '))}</small>
    <small>${escape(c.design)} · ${escape(t?.protocol)} · ${link(data,t?.source_id,t?.registry_ids.join(' / '))}</small>
    ${rowTable(['终点','分析集／阶段','截止日','HR（95% CI）','中位数（月）','状态及原件'],rows.map(r=>[
      escape(r.endpoint),escape(`${r.population} · ${stage[r.analysis_stage]||r.analysis_stage} · ${r.assessment||'原文定义'}`),escape(r.cutoff||'未披露'),
      `${hr(r.hr)} · ${ci(r)}`,`${med(r,'exp')} / ${med(r,'ctl')}`,`${escape(states[r.result_status])}
      ${r.p_value?`· p ${escape(r.p_value)}`:''} ${r.alpha_boundary!=null?`· α ${fmt(r.alpha_boundary)}`:''}
      <br>${escape(r.note||'')}${link(data,r.source_id)}`]))}`;
}

function renderSnapshot(data){
  const sales=Object.values(data.sales_snapshot);
  const newest=data.survival_analyses.filter(r=>r.formal_test).sort((a,b)=>(data.source.get(b.source_id)?.published||b.cutoff||'')
    .localeCompare(data.source.get(a.source_id)?.published||a.cutoff||''))[0];
  const date=newest&&(data.source.get(newest.source_id)?.published||newest.cutoff);
  const c=newest&&data.comparison.get(newest.comparison_id);
  const metrics=[
    ...sales.map(r=>[`样本产品销售 · ${r.period}`,`${fmt(r.million/1000)} ${r.currency} 十亿`,
      `可比产品同比 ${pct(r.yoy)} · ${r.comparable_products.length}/${r.product_ids.length} 品牌及剂型`,r.source_ids]),
    ['近期重大临床结果',c?`${title(data,c)} ${newest.endpoint} HR ${hr(newest.hr)}`:'待披露',c?`${date||''} · ${data.setting.get(c.setting_id).name} · ${states[newest.result_status]}`:'',newest?[newest.source_id]:[]],
    ['NSCLC 样本',`${data.trial_comparisons.length} 个试验比较`,`${data.active_trial_count} 项活跃登记 · ${data.survival_analyses.length} 条生存分析`,[]]];
  el('snapshot-stats').innerHTML=metrics.map(([k,v,d,src])=>`<article class="stat"><span>${escape(k)}</span><strong>${escape(v)}</strong>
    <small>${escape(d)}</small>${src.length?`<small>${src.map((id,i)=>link(data,id,src.length===1?'披露原件':`原件 ${i+1}`)).join(' · ')}</small>`:''}</article>`).join('');
}

function renderBattlefield(data){
  const buckets=[['pd1','PD-(L)1 基准'],['pd1-vegf','PD-1／VEGF'],['pdl1-vegf','PD-L1／VEGF'],['trop2-adc','TROP2 ADC'],
    ['adc-io','ADC＋IO'],['other','其他路线']];
  const byFamily=(id,f)=>data.setting.get(id).family===f;
  const classOf=c=>buckets.slice(0,-1).some(([m])=>m===c.mechanism)?c.mechanism:'other';
  function cell(family,column){
    const cs=data.trial_comparisons.filter(c=>classOf(c)===column&&byFamily(c.setting_id,family));
    const approvals=data.regulatory_events.filter(r=>r.setting_id&&byFamily(r.setting_id,family)&&
      (data.molecule.get(data.product.get(r.product_id)?.molecule_id)?.mechanism===column));
    if(!cs.length&&!approvals.length)return '<span class="state-unknown">未知</span>';
    const lines=new Set();
    for(const a of approvals)lines.add(`已获批（${a.region}）`);
    for(const c of cs){
      const seen=data.resultsByComparison.get(c.id)||[];
      const t=data.trial.get(c.trial_id),p=t?.phases||[];
      if(seen.some(r=>r.result_status==='failed'))lines.add('未达终点');
      if(p.includes('PHASE3')){
        if(seen.some(r=>r.result_status==='met'))lines.add('III 期达预设终点');
        else if(!seen.some(r=>r.result_status==='failed')&&t.status!=='COMPLETED')lines.add('III 期登记');
      }
      if(p.includes('PHASE2'))lines.add('II 期');
      if(['TERMINATED','WITHDRAWN'].includes(t?.status))lines.add(status[t.status]);
    }
    const style=approvals.length?'approved':lines.has('III 期达预设终点')?'positive':lines.has('未达终点')?'failed':'active';
    return `<div class="battle-cell"><button type="button" class="state-${style}" data-cell="${family}/${column}">${escape([...lines].join(' · ')||'已登记')}</button><small>${cs.length} 个比较</small></div>`;
  }
  el('battlefield-matrix').innerHTML=rowTable(['治疗场景',...buckets.map(x=>x[1])],scope.map(f=>[
    `<a href="#comparisons" data-scope="${f}">${escape(data.setting.get(f).name)}</a>`,...buckets.map(([m])=>cell(f,m))]));
  el('battlefield-matrix').addEventListener('click',e=>{
    const f=e.target.closest('[data-scope]')?.dataset.scope;
    if(f&&el('hr-setting')){
      el('hr-setting').value=f;
      el('hr-setting').dispatchEvent(new Event('change',{bubbles:true}));
    }
    const active=e.target.closest('[data-cell]')?.dataset.cell;
    if(!active)return;
    const [family,column]=active.split('/');
    const cs=data.trial_comparisons.filter(c=>classOf(c)===column&&byFamily(c.setting_id,family));
    el('battlefield-detail').innerHTML=`<strong>${escape(data.setting.get(family).name)} · ${escape(buckets.find(x=>x[0]===column)[1])}</strong>`+
      rowTable(['试验','实验方案','登记状态','结果及来源'],cs.map(c=>{
        const t=data.trial.get(c.trial_id),r=data.resultsByComparison.get(c.id)||[];
        return [`<button type="button" data-comparison="${escape(c.id)}">${escape(title(data,c))}</button>`,
          escape(armName(data,c.experimental_arm_id)),escape(status[t?.status]||t?.status),r.length?r.map(a=>`${escape(a.endpoint)} ${hr(a.hr)} · ${escape(states[a.result_status])}`).join('<br>'):link(data,t?.source_id,'登记原件')];
      }));
  });
  el('battlefield-detail').addEventListener('click',e=>{
    const c=data.comparison.get(e.target.closest('[data-comparison]')?.dataset.comparison);
    if(!c)return;
    el('hr-setting').value=c.setting_id;el('hr-setting').dispatchEvent(new Event('change',{bubbles:true}));
    showEvidence(data,'hr-detail',data.resultsByComparison.get(c.id)||[],c);
    el('comparisons').scrollIntoView();
  });
}

function mountSales(data){
  const raw=data.product_sales, ids=[...new Set(raw.map(r=>r.product_id))];
  if(!ids.length){el('sales-note').textContent='仍在回填公司原始财报。';return;}
  const initial=ids.includes(query.get('product'))?query.get('product'):'all';
  const currencies=[...new Set(raw.map(r=>r.currency))].sort();
  el('sales-controls').innerHTML=[
    option('sales-mode','指标',[['yoy','同比'],['value','报告金额'],['cer','官方 CER 同比']],'yoy'),
    option('sales-product','品牌及剂型',[all(),...ids.map(id=>[id,data.product.get(id).name])],initial),
    option('sales-window','期间',[['quarter','单季'],['ttm','TTM'],['ytd','原文累计／年度']],'quarter'),
    option('sales-region','地区',Object.entries(region).filter(([id])=>raw.some(r=>r.region===id)),'world'),
    option('sales-currency','报告币种',currencies.map(c=>[c,c]),raw.find(r=>r.product_id===initial)?.currency||'USD')
  ].join('');
  function render(){
    const product=pick('sales-product'),where=pick('sales-region'),currency=pick('sales-currency'),
      window=pick('sales-window'),mode=pick('sales-mode');
    const rows=salesSeries(raw.filter(r=>(product==='all'||product===r.product_id)&&r.region===where&&r.currency===currency),window);
    const lookup=new Map(rows.map(r=>[pointKey(r),r]));
    const detail=rows.map(r=>{
      const base=lookup.get(pointKey({...r,period:`${Number(r.period.slice(0,4))-1}${r.period.slice(4)}`}));
      return {...r,yoy:r.reported_yoy??(base?.million>0&&r.million!=null?(r.million/base.million-1)*100:null)};
    }).sort((a,b)=>a.period.localeCompare(b.period));
    const traces=[...Map.groupBy(detail,r=>r.product_id)].map(([p,rs],i)=>({
      type:'scatter',mode:'lines+markers',name:data.product.get(p).name,connectgaps:false,line:{color:colors[i%colors.length]},
      x:rs.map(r=>r.period),y:rs.map(r=>mode==='value'?r.million:mode==='cer'?r.cer_yoy:r.yoy),customdata:rs,
      hovertemplate:'%{x} · %{y:.2f}<extra>%{fullData.name}</extra>'}));
    chart('sales-chart',traces,{x:'统计期',y:mode==='value'?`${currency} 百万`:'同比 %'}).then(graph=>{
      exportPlot('sales-export','beyond-pd1-product-sales',detail.map(r=>({
        '产品':data.product.get(r.product_id).name,'公司':data.company.get(r.company_id)?.name,'地区':region[r.region],'期间':r.period,'口径':r.window,
        '报告币种':r.currency,'销售额（百万）':r.million,'同比（%）':r.yoy,'CER（%）':r.cer_yoy,'原件':r.source,'原文位置':r.locator,
        'TTM组成原件':r.component_sources?.map(id=>data.source.get(id)?.url).join(' | ')})),graph);
      handlePoint(graph,p=>{
        const r=p.customdata;
        if(r)el('sales-detail').innerHTML=`<strong>${escape(data.product.get(r.product_id).name)} · ${escape(r.period)}</strong>
          <p>${fmt(r.million)} ${escape(r.currency)} 百万 · 同比 ${escape(pct(r.yoy))}</p>
          ${(r.component_sources||[r.source_id]).map(id=>link(data,id)).join(' · ')}`;
      });
    });
    el('sales-note').textContent=detail.length?`${detail.length} 条披露／TTM 记录 · 覆盖 ${detail[0].period}–${detail.at(-1).period} · 同期缺失的同比留空。`:'当前币种和地区暂无已核实记录。';
  }
  el('sales-controls').addEventListener('change',e=>{
    if(e.target.id==='sales-product'&&e.target.value!=='all')el('sales-currency').value=raw.find(r=>r.product_id===e.target.value).currency;
    render();
  });
  render();
}

function mountEndpoints(data){
  const setting=data.setting.has(query.get('setting'))?query.get('setting'):'positive';
  el('hr-controls').innerHTML=[
    option('hr-setting','治疗场景',settingOptions(data),setting),
    option('hr-control','对照方案',[],null),
    option('hr-mode','展示',[['report','Report View'],['full','详细比较']],'report'),
    '<label class="inline"><input type="checkbox" id="hr-ci" checked>显示 95% CI</label>'
  ].join('');
  let labels=[],queue=Promise.resolve(),graph;
  function annotate(){
    if(!graph?._fullLayout)return;
    const items=annotateReport(graph,labels,{});
    window.Plotly.relayout(graph,{annotations:items.placements});
  }
  async function render(reset){
    const cs=data.trial_comparisons.filter(c=>c.setting_id===pick('hr-setting')&&c.randomized);
    const options=[...new Set(cs.filter(c=>c.control_class).map(c=>c.control_class))];
    if(reset){
      const withPair=options.find(k=>cs.some(c=>c.control_class===k&&matchEndpoints(data.resultsByComparison.get(c.id)||[]).some(r=>r.PFS&&r.OS)));
      el('hr-control').innerHTML=options.map(x=>`<option value="${escape(x)}">${escape(x)}</option>`).join('')+
        '<option value="all">全部对照 · 分组口径见原文</option>';
      if(withPair)el('hr-control').value=withPair;
    }
    const selected=cs.filter(c=>pick('hr-control')==='all'||c.control_class===pick('hr-control'));
    const chosen=new Set(selected.map(c=>c.id)),report=pick('hr-mode')==='report',ciEnabled=el('hr-ci').checked;
    const rows=data.survival_analyses.filter(r=>chosen.has(r.comparison_id));
    const paired=matchEndpoints(rows),both=paired.filter(r=>r.PFS&&r.OS);
    const allExports=report?paired.flatMap(r=>[r.PFS,r.OS].filter(Boolean)):rows;
    const traces=[...Map.groupBy(both,r=>data.comparison.get(r.PFS.comparison_id).mechanism)].map(([m,rs])=>({
      type:'scatter',mode:'markers',name:mechanism[m]||m,x:rs.map(r=>r.PFS.hr),y:rs.map(r=>r.OS.hr),
      xref:'x',yref:'y',marker:{color:color[m]||'#274661',size:rs.map(r=>Math.min(20,8+Math.sqrt(r.OS.analysis_n||
        (data.arm.get(data.comparison.get(r.OS.comparison_id).experimental_arm_id).n||0))/3)),
        symbol:rs.map(r=>r.OS.analysis_stage==='interim'?'diamond':r.OS.analysis_stage==='final'?'circle':'square')},
      error_x:ciEnabled?errorArray(rs.map(r=>r.PFS)):undefined,error_y:ciEnabled?errorArray(rs.map(r=>r.OS)):undefined,
      customdata:rs.map(r=>[r.PFS.id,r.OS.id]),text:rs.map(r=>{
        const c=data.comparison.get(r.PFS.comparison_id),n=data.arm.get(c.experimental_arm_id).n,nn=data.arm.get(c.control_arm_id)?.n;
        return `${escape(title(data,c))} · ${escape(armName(data,c.experimental_arm_id))}<br>PFS ${hr(r.PFS.hr)} · ${ci(r.PFS)} · ${r.PFS.cutoff||'截止日未披露'}<br>OS ${hr(r.OS.hr)} · ${ci(r.OS)} · ${r.OS.cutoff||'截止日未披露'}<br>随机 n=${fmt(n)}／${fmt(nn)}`;
      }),hovertemplate:'%{text}<extra></extra>'}));
    labels=report?both.map(({PFS,OS})=>{
      const c=data.comparison.get(PFS.comparison_id);
      return {id:PFS.id,week:PFS.hr,value:OS.hr,lines:[`${title(data,c)} · ${armName(data,c.experimental_arm_id).split(' + ')[0]}`,
        `PFS ${hr(PFS.hr)} / OS ${hr(OS.hr)}`],color:color[c.mechanism]};
    }):[];
    const references=[{type:'line',x0:1,x1:1,y0:0,y1:1,yref:'paper',line:{color:'#a6b0b5',width:1,dash:'dot'}},
      {type:'line',x0:0,x1:1,xref:'paper',y0:1,y1:1,line:{color:'#a6b0b5',width:1,dash:'dot'}}];
    const lower=Math.max(0,Math.min(.25,...both.flatMap(r=>[r.OS.ci_low??r.OS.hr,r.PFS.ci_low??r.PFS.hr]))-.04),
      upper=Math.max(1.12,...both.flatMap(r=>[r.OS.ci_high??r.OS.hr,r.PFS.ci_high??r.PFS.hr]))+.12;
    graph=await chart('hr-chart',traces,{height:435,xaxis:{...axis,title:'PFS HR',range:[lower,upper]},yaxis:{...axis,title:'OS HR',range:[lower,upper]},shapes:references});
    graph.removeAllListeners?.('plotly_relayout');
    if(labels.length)annotate();
    graph.on('plotly_relayout',event=>{if(!Object.keys(event).every(k=>k.startsWith('annotations')))requestAnimationFrame(annotate);});
    exportPlot('hr-export','beyond-pd1-pfs-os',allExports.map(r=>analysisExport(data,r)),graph);
    handlePoint(graph,p=>showEvidence(data,'hr-detail',p.customdata.map(i=>data.analysis.get(i))));
    const mixed=both.filter(r=>r.PFS.cutoff!==r.OS.cutoff).length;
    el('hr-note').textContent=`${both.length} 个配对观察 · ${mixed} 个 PFS／OS 截止日不同。菱形为 OS 期中、圆为最终、方形为其他分析。`;
    const missing=paired.filter(r=>!(r.PFS&&r.OS));
    el('pfs-only').innerHTML=rowTable(['试验','分析集','PFS HR','OS HR','截止日','证据'],missing.map(({PFS,OS})=>{
      const r=PFS||OS,c=data.comparison.get(r.comparison_id);
      return [escape(title(data,c)),escape(`${r.population}${r.analysis_n?' · n='+r.analysis_n:''}`),PFS?hr(PFS.hr):'无同组 PFS',
        OS?hr(OS.hr):'无同组 OS',escape(r.cutoff||'未披露'),link(data,r.source_id,'披露原件')];
    }));
    if(!report)el('pfs-only').innerHTML+=rowTable(['试验','终点','阶段','分析集','状态','截止日','HR','原件'],[...rows].sort(rank).map(r=>[
      escape(title(data,data.comparison.get(r.comparison_id))),escape(r.endpoint),escape(stage[r.analysis_stage]),escape(r.population),
      escape(states[r.result_status]),escape(r.cutoff||'未披露'),hr(r.hr),link(data,r.source_id,'原件')]));
  }
  const schedule=reset=>{queue=queue.then(()=>render(reset)).catch(e=>{el('hr-note').textContent=e.message;});};
  el('hr-controls').addEventListener('change',e=>schedule(e.target.id==='hr-setting'));
  let timer;
  new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(annotate,100);}).observe(el('hr-chart'));
  schedule(true);
}

function mountForest(data){
  const isPD=r=>data.regimen_components.some(part=>part.regimen_id===data.arm.get(r)?.regimen_id&&
    ['pd1','pdl1','pd1-vegf','pdl1-vegf','pd1-tigit'].includes(data.molecule.get(part.molecule_id)?.mechanism));
  const eligible=data.trial_comparisons.filter(c=>c.randomized&&isPD(c.control_arm_id));
  el('forest-controls').innerHTML=[
    option('forest-endpoint','终点',[['PFS','PFS'],['OS','OS'],['EFS','EFS']],'PFS'),
    option('forest-setting','治疗场景',[all(),...settingOptions(data)],'all')].join('');
  async function render(){
    const ep=pick('forest-endpoint'),setting=pick('forest-setting');
    const candidates=eligible.filter(c=>setting==='all'||c.setting_id===setting);
    const rows=candidates.flatMap(c=>{
      const r=(data.resultsByComparison.get(c.id)||[]).filter(x=>x.endpoint===ep&&x.chart_default&&x.hr!=null).sort(rank)[0];
      return r?[r]:[];
    });
    const labels=rows.map(r=>title(data,data.comparison.get(r.comparison_id)));
    const traces=rows.length?[{type:'scatter',mode:'markers',x:rows.map(r=>r.hr),y:rows.map((_,i)=>i),customdata:rows.map(r=>r.id),
      text:rows.map((r,i)=>`${labels[i]} · ${hr(r.hr)} · ${ci(r)}`),hovertemplate:'%{text}<extra></extra>',
      marker:{size:10,color:rows.map(r=>color[data.comparison.get(r.comparison_id).mechanism]||'#274661')},
      error_x:errorArray(rows)}]:[];
    const g=await chart('forest-chart',traces,{height:Math.max(270,rows.length*42+120),showlegend:false,
      margin:{l:120,r:30,t:22,b:64},xaxis:{...axis,title:ep+' HR',range:[0,Math.max(1.3,...rows.map(r=>r.ci_high??r.hr))+.1]},
      yaxis:{...axis,tickmode:'array',tickvals:rows.map((_,i)=>i),ticktext:labels,range:[rows.length-.5,-.5]},
      shapes:[{type:'line',x0:1,x1:1,y0:0,y1:1,yref:'paper',line:{color:'#8fa0a7',dash:'dot'}}]});
    exportPlot('forest-export','beyond-pd1-head-to-head',rows.map(r=>analysisExport(data,r)),g);
    handlePoint(g,p=>showEvidence(data,'forest-detail',[data.analysis.get(p.customdata)]));
    const shown=new Map(rows.map(r=>[r.comparison_id,r]));
    el('forest-table').innerHTML=rowTable(['试验','治疗路径','实验组','对照组',ep+' HR','证据'],candidates.map(c=>{
      const r=shown.get(c.id);
      return [escape(title(data,c)),escape(paths[c.displacement]),escape(armName(data,c.experimental_arm_id)),escape(armName(data,c.control_arm_id)),
        r?`${hr(r.hr)} · ${ci(r)}`:'未披露或待核实',link(data,r?.source_id||c.source_id,'原件')];
    }));
  }
  el('forest-controls').addEventListener('change',render);return render();
}

function mountKM(data){
  const groups=Map.groupBy(data.survival_curves,r=>r.analysis_id);
  if(!groups.size){el('km-note').textContent='暂无已核实的公开曲线或 Landmark。';return;}
  const order=[...groups.keys()].sort((a,b)=>(groups.get(b)[0].origin==='digitized')-(groups.get(a)[0].origin==='digitized')||
    (data.analysis.get(b).endpoint==='OS')-(data.analysis.get(a).endpoint==='OS')||a.localeCompare(b));
  const available=order.map(id=>{
    const r=data.analysis.get(id),c=data.comparison.get(r.comparison_id);
    return [id,`${title(data,c)} · ${r.endpoint} · ${groups.get(id)[0].origin==='reported_landmark'?'Landmark':stage[r.analysis_stage]}`];
  });
  el('km-controls').innerHTML=option('km-curve','试验及分析',available,order[0])+
    option('km-range','观察范围',[['common','共同观察范围'],['full','原文图完整范围']],'common')+
    '<label>RMST 截止月<input type="number" id="km-tau" min="0.5" step="0.5"></label>';
  async function render(reset){
    const rows=groups.get(pick('km-curve')),r=data.analysis.get(rows[0].analysis_id),c=data.comparison.get(r.comparison_id);
    const eligible=rows.length===2&&rows.every(k=>k.origin==='digitized'||k.origin==='reported_km');
    const limit=Math.min(...rows.map(k=>k.points.at(-1)[0]));
    const tauBox=el('km-tau');tauBox.disabled=!eligible;tauBox.max=limit;
    if(reset)tauBox.value=eligible?String(Math.floor(limit/6)*6||Math.floor(limit)):'';
    const tau=Number(tauBox.value);
    const cutoff=pick('km-range')==='common'&&eligible?limit:Infinity;
    const plotted=rows.map(k=>{
      const pts=k.points.filter(p=>p[0]<=cutoff);
      if(k.origin!=='reported_landmark'&&Number.isFinite(cutoff)&&pts.at(-1)[0]<cutoff)pts.push([cutoff,pts.at(-1)[1]]);
      return {k,pts};
    });
    const traces=plotted.map(({k,pts})=>{
      const exp=k.arm_id===c.experimental_arm_id;
      return {type:'scatter',mode:k.origin==='reported_landmark'?'markers':'lines',name:armName(data,k.arm_id),
        x:pts.map(p=>p[0]),y:pts.map(p=>p[1]),line:{shape:'hv',width:2.4,color:exp?'#146d5d':'#355e93'},
        marker:{color:exp?'#146d5d':'#355e93',size:10},hovertemplate:'%{x:.2f} 月 · %{y:.2f}%<extra>%{fullData.name}</extra>'};
    });
    const graph=await chart('km-chart',traces,{x:'月',y:r.endpoint+'（%）',height:440,yaxis:{...axis,title:r.endpoint+'（%）',range:[0,103]}});
    exportPlot('km-export','beyond-pd1-survival-curves',plotted.flatMap(({k,pts})=>pts.map(([t,v])=>({
      '试验':title(data,c),'分析':r.endpoint,'截止日':r.cutoff,'治疗组':armName(data,k.arm_id),'月':t,'生存率（%）':v,
      '来源类型':t===cutoff&&!k.points.some(p=>p[0]===t)?'共同截止月的阶梯值':k.origin,'图示误差百分点':k.error_pp,
      '方法':k.method,'图号／页码':k.locator,'原件':data.source.get(k.source_id)?.url,'原件SHA-256':data.source.get(k.source_id)?.sha256}))),graph);
    const exp=rows.find(k=>k.arm_id===c.experimental_arm_id),ctrl=rows.find(k=>k.arm_id===c.control_arm_id);
    const m1=eligible?restrictedMean(exp,tau):null,m2=eligible?restrictedMean(ctrl,tau):null;
    el('km-note').innerHTML=`截止日 ${escape(r.cutoff||'未披露')} · ${eligible?`共同观察至 ${fmt(limit)} 月 · ${m1==null||m2==null?'请选择有效的 RMST 截止月':`RMST(${fmt(tau)}月) ${fmt(m1)} / ${fmt(m2)} 月，实验组减对照组 ${fmt(m1-m2)} 月（原图近似）`}`:'原文仅保留已核实 Landmark，RMST 留空。'} `+
      [...new Set(rows.map(k=>k.source_id))].map(id=>link(data,id,'生存图原件')).join(' · ');
    el('km-landmark').innerHTML=rowTable(['组别','实报 Landmark（月）','生存率（%）','数字化说明'],rows.flatMap(k=>
      k.landmarks.map(p=>[escape(armName(data,k.arm_id)),fmt(p.month),fmt(p.survival),
        k.error_pp?`±${fmt(k.error_pp)} pct · ${escape(k.locator)}`:'原文实报值'])));
    const risk=data.risk_tables.filter(x=>rows.some(k=>k.id===x.curve_id));
    el('km-risk').innerHTML=rowTable(['组别','观察月','风险人数','分期事件数','原图'],risk.flatMap(x=>{
      const k=rows.find(row=>row.id===x.curve_id);
      return x.points.map(p=>[escape(armName(data,k.arm_id)),fmt(p.month),fmt(p.at_risk),p.events==null?'未披露':fmt(p.events),link(data,x.source_id,'图表原件')]);
    }));
  }
  el('km-controls').addEventListener('change',e=>render(e.target.id==='km-curve'));return render(true);
}

function mountSafety(data){
  const options=Object.entries(measures).filter(([id])=>data.trial_results.some(r=>r.metric===id));
  el('safety-controls').innerHTML=option('safety-metric','指标',options,'grade3plus_trae')+
    option('safety-setting','治疗场景',[all(),...settingOptions(data)],'all');
  async function render(){
    const m=pick('safety-metric'),setting=pick('safety-setting');
    const rows=data.trial_comparisons.flatMap(c=>{
      if(setting!=='all'&&c.setting_id!==setting)return [];
      const rs=data.trial_results.filter(r=>r.metric===m&&[c.experimental_arm_id,c.control_arm_id].includes(r.arm_id));
      return rs.map(r=>{
        const a=r.cutoff&&(data.resultsByComparison.get(c.id)||[]).filter(x=>x.endpoint==='PFS'&&x.hr!=null&&x.chart_default&&x.cutoff===r.cutoff).sort(rank)[0];
        return {r,c,a};
      });
    });
    const matched=rows.filter(x=>x.a&&x.r.arm_id===x.c.experimental_arm_id);
    const traces=matched.length?[{type:'scatter',mode:'markers+text',x:matched.map(x=>x.a.hr),y:matched.map(x=>x.r.value),
      text:matched.map(x=>title(data,x.c)),textposition:'top center',marker:{color:matched.map(x=>color[x.c.mechanism]||'#264670'),size:10},
      hovertemplate:'%{text} · PFS HR %{x} · %{y}%<extra></extra>'}]:[];
    const graph=await chart('safety-chart',traces,{x:'PFS HR',y:measures[m]+'（%）',height:340,showlegend:false});
    exportPlot('safety-export','beyond-pd1-safety',rows.map(({r,c,a})=>({
      '试验':title(data,c),'组别':armName(data,r.arm_id),'项目':measures[m],'定义':r.estimand,'人群':r.group,'分母':r.analysis_n,
      '截止日':r.cutoff,'治疗暴露（月）':r.exposure_months,'比例（%）':r.value,'同截止日的 PFS HR':a?.hr,'原件':data.source.get(r.source_id)?.url})),graph);
    el('safety-table').innerHTML=rowTable(['试验','组别','定义及人群','截止日','比例','原件'],rows.map(({r,c})=>[
      escape(title(data,c)),escape(armName(data,r.arm_id)),escape(`${r.estimand} · ${r.group}${r.analysis_n?' (n='+r.analysis_n+')':''}`),
      escape(r.cutoff||'未披露'),fmt(r.value)+'%',link(data,r.source_id,'披露原件')]));
  }
  el('safety-controls').addEventListener('change',render);return render();
}

function mountHistory(data){
  const scopes=[all(),...settingOptions(data)];
  el('history-controls').innerHTML=option('history-setting','治疗场景',scopes,'all')+
    option('history-state','统计状态',[all(),...Object.entries(states)],'all');
  function render(){
    const s=pick('history-setting'),k=pick('history-state');
    const rows=data.survival_analyses.filter(r=>(k==='all'||r.result_status===k)&&
      (s==='all'||data.comparison.get(r.comparison_id).setting_id===s)).sort(rank);
    downloadControl(el('history-export'),'beyond-pd1-analysis-history.csv',()=>rows.map(r=>analysisExport(data,r)));
    el('history-view').innerHTML=rowTable(['试验','终点','分析集与阶段','截止日','HR（95% CI）','统计结论','证据'],rows.map(r=>{
      const c=data.comparison.get(r.comparison_id);
      return [`<button type="button" data-analysis="${escape(r.id)}">${escape(title(data,c))}</button>`,escape(r.endpoint),
        escape(`${r.population} · ${stage[r.analysis_stage]}`),escape(r.cutoff||'未披露'),`${hr(r.hr)} · ${ci(r)}`,
        escape(states[r.result_status]),link(data,r.source_id,'原件')];
    }));
  }
  el('history-controls').addEventListener('change',render);
  el('history-view').addEventListener('click',e=>{
    const r=data.analysis.get(e.target.closest('[data-analysis]')?.dataset.analysis);
    if(r){showEvidence(data,'hr-detail',[r]);el('comparisons').scrollIntoView();}
  });
  render();
  el('pipeline').innerHTML=rowTable(['试验','登记号及方案','申办方','阶段','状态','原始登记'],data.trials.map(t=>[
    escape(t.oncology_name||t.title),escape(t.registry_ids.join(' / ')+' · '+(t.protocol||'')),escape(t.sponsor),escape(t.phases.join(' / ')),
    escape(status[t.status]||t.status),link(data,t.source_id,'登记原件')]))+
    '<h3 class="section-title">ADC 技术属性</h3>'+rowTable(['分子','靶点','抗体','Payload','Linker','DAR','原件'],data.adc_properties.map(r=>[
      escape(data.molecule.get(r.molecule_id)?.name),escape(r.target_id?.toUpperCase()),escape(r.antibody),escape(r.payload),escape(r.linker||'未核实'),fmt(r.dar),link(data,r.source_id,'原件')]));
  el('catalysts').innerHTML=rowTable(['登记预计完成','试验','分子','依据'],data.catalysts.map(r=>[
    escape(r.period),escape(data.trial.get(r.trial_id)?.oncology_name||r.trial_id),escape(data.molecule.get(r.molecule_id).name),link(data,r.source_id,'登记预计')]));
}

function renderRaw(data){
  const segments=index(data.market_segments);
  el('market-view').innerHTML=rowTable(['可治疗人群','地区','可治疗患者','路径','有证据的净价／疗程','模型收入'],data.market_model.map(r=>{
    const s=segments.get(r.segment_id);
    return [escape(data.setting.get(s.setting_id).name),escape(s.region),s.eligible_patients==null?'待核实':fmt(s.eligible_patients),escape(paths[r.path]),'待核实',fmt(r.modeled_revenue)];
  }));
  el('raw-tables').innerHTML='<h3>审批记录</h3>'+rowTable(['日期','区域','产品或申请','范围','依据'],[...data.regulatory_events].sort((a,b)=>b.period.localeCompare(a.period)).map(r=>[
    escape(r.period),escape(r.region),escape(data.product.get(r.product_id)?.name||r.brand||r.application),escape(r.scope||r.action_kind),link(data,r.source_id,'监管或披露原件')]))+
    '<h3 class="section-title">专利及监管独占</h3>'+rowTable(['产品','地区','保护类型','到期年','来源'],data.patent_exclusivity.map(r=>[
      escape(data.product.get(r.product_id)?.name),escape(r.region),escape(r.type),fmt(r.expiry_year),link(data,r.source_id,'原件')]))+
    '<h3 class="section-title">标准治疗及地区标签</h3>'+rowTable(['治疗场景','生效','地区','方案','证据'],data.standard_of_care.map(r=>[
      escape(data.setting.get(r.setting_id).name),escape(r.effective),escape(r.region),escape(data.regimen.get(r.regimen_id)?.name),link(data,r.source_id,r.basis)]))+
    '<h3 class="section-title">可下载数据</h3><p><a href="research.json" download>当前已发布 NSCLC 与商业化样本 JSON</a> · <a href="../#datasets">创新药公共规范化数据</a></p>';
}

readAsset('beyond-pd1/research.json').then(raw=>{
  const data=makeIndex(raw);
  renderSnapshot(data);renderBattlefield(data);mountSales(data);mountEndpoints(data);
  for(const [label,mount] of [['forest',mountForest],['km',mountKM],['safety',mountSafety]]){
    Promise.resolve().then(()=>mount(data)).catch(e=>{el(label+'-chart').textContent=e.message;});
  }
  mountHistory(data);renderRaw(data);
  document.documentElement.dataset.oncology='ready';
}).catch(e=>{el('snapshot-stats').textContent='数据载入失败 · '+e.message;});
