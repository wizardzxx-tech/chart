import {growth as salesGrowth} from '../../drugs/sales-calcs.js';
import {connectEndpointGuide} from '../endpoint-guide.js';
import {all,chart,colors,el,escape,fmt,handlePoint,index,option,pct,readAsset,rowTable,sourceLink} from '../components.js';
import {annotateReport} from '../clinical-report-layout.js';
import {downloadControl,plotControl} from '../../assets/research-export.js';
import {effectRetention,matchEndpoints,rank,salesKey,salesSeries} from './analytics.js';
import {mountSurvival} from './survival-view.js';
import {mountSurvivalResearch} from './survival-research.js';
import {groupReadouts,mountReadouts,regulatoryLabels} from './readouts.js';
import {initAdvancedResearch,mountReportContext} from './report-context.js';

const mechanism={
  pd1:'PD-1',pdl1:'PD-L1',ctla4:'CTLA-4','pd1-vegf':'PD-1／VEGF','pdl1-vegf':'PD-L1／VEGF',
  'trop2-adc':'TROP2 ADC','adc-io':'ADC＋IO','her3-adc':'HER3 ADC','her2-adc':'HER2 ADC','pd1-tigit':'PD-1／TIGIT',
  'nectin4-adc':'Nectin-4 ADC','b7h3-adc':'B7-H3 ADC','dll3-tce':'DLL3 T-cell engager','pdl1-antiangiogenic':'PD-L1＋抗血管生成'
};
const paths={io_baseline:'PD-(L)1 标准治疗基准',replace_pd1:'替换 PD-(L)1',replace_chemo:'替换化疗',keep_pd1_replace_chemo:'保留 PD-(L)1、替换化疗',
  add_io:'新增免疫治疗',add_adc:'在 PD-(L)1 方案中加入 ADC',earlier_line:'治疗前移',other:'其他方案改变',
  current_pd1:'现有 PD-(L)1 市场',replacement_io:'新一代 IO 替代',adc_replaces_chemo:'ADC 替代化疗',
  adc_addon:'ADC 联合增量',pd1vegf_adc:'PD-1/VEGF 与 ADC 联合',expanded_access:'免疫低敏感人群新增市场'};
const pathColors={replace_pd1:"#126b61",keep_pd1_replace_chemo:"#5462af",add_adc:"#ab571e",other:"#647782"};
const states={met:'达到预设终点',failed:'未达预设终点',descriptive:'描述性',immature:'尚不成熟',undisclosed:'未披露'};
const stage={final:'最终',interim:'期中',primary:'主要分析',followup:'随访更新',topline:'公司顶线'};
const status={COMPLETED:'已完成',RECRUITING:'入组中',ACTIVE_NOT_RECRUITING:'随访中',NOT_YET_RECRUITING:'尚未入组',
  ENROLLING_BY_INVITATION:'邀请入组',TERMINATED:'已终止',WITHDRAWN:'撤回',SUSPENDED:'暂停',UNKNOWN:'未知'};
const color={pd1:'#264670','pd1-vegf':'#146d5d','pdl1-vegf':'#5e4ca0','trop2-adc':'#a65631','adc-io':'#217c94','her3-adc':'#884c78'};
const region={world:'全球',us:'美国',intl:'国际',europe:'欧洲',japan:'日本','rest-of-world':'其余地区',emerging:'新兴市场',china:'中国',
  'us-eu':'美国及欧洲','established-row':'其他成熟市场',established:'成熟市场（包括欧洲及加拿大）'};
const income={product:'产品销售',copromotion:'联合推广或分成收入',mixed:'含联合推广收入的公司口径'};
const salesClasses={traditional:'传统 IO',nextio:'新一代 IO',adc:'ADC'};
const commercialClass=m=>m?.mechanism.includes('adc')?'adc':['pd1','pdl1','ctla4'].includes(m?.mechanism)?'traditional':'nextio';
const measures={grade3plus_trae:'Grade ≥3 TRAE',grade3plus_teae:'Grade ≥3 TEAE',discontinuation_trae:'因 TRAE 停药',
  serious_trae:'严重 TRAE',serious_teae:'严重 TEAE / SAE',discontinuation_teae:'因 TEAE 停药',
  discontinuation_ae:'因 AE 停药',fatal_trae:'治疗相关死亡',fatal_teae:'致死性 TEAE',ild_or_pneumonitis:'ILD／肺炎（原文定义）',
  treatment_related_ild:'治疗相关 ILD',stomatitis_trae:'口腔炎（TRAE）',stomatitis_teae:'口腔炎（TEAE）',
  neutropenia_trae:'中性粒细胞减少（TRAE）',neutropenia_teae:'中性粒细胞减少（TEAE）',
  anemia_trae:'贫血（TRAE）',grade3plus_stomatitis:'≥3 级口腔炎',hypertension_trae:'高血压（TRAE）',
  proteinuria_trae:'蛋白尿（TRAE）',bleeding_teae:'出血（TEAE）',all_grade_trae:'全部 TRAE',ORR:'ORR',DCR:'DCR',
  grade3plus_neutropenia:'≥3 级中性粒细胞减少',grade3plus_anemia:'≥3 级贫血',discontinuation_adc_teae:'因 TEAE 停用 ADC',
  deep_response:'深度缓解（靶病灶缩小 ≥50%）'};
const safetyKey=r=>r.metric==='drug_related_ild'?'treatment_related_ild':r.metric;
const scope=['high','positive','negative-nonsq','nonsq','sq','egfr','postio','early'];
const query=new URLSearchParams(location.search);
const pick=id=>el(id).value;
const pointKey=r=>[salesKey(r),r.period].join('|');
const trialStatus=t=>t?.disposition||t?.status;
const axis={gridcolor:'#e7eeee',zeroline:false,automargin:true};
const hr=v=>Number.isFinite(v)?Number(v).toFixed(2):'未披露';
const ci=r=>r.ci_low==null?'区间未披露':`${r.ci_level||95}% CI ${hr(r.ci_low)}–${hr(r.ci_high)}`;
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
const orderedFamilies=data=>data.tumor==='nsclc'?scope:[...new Set(data.treatment_settings.map(r=>r.family))];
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
    '检验层级':r.hierarchy,'已正式检验':r.formal_test?'是':'否','HR':r.hr,'CI 置信水平':r.ci_level||95,'CI 下限':r.ci_low,'CI 上限':r.ci_high,'P值':r.p_value,'单双侧':r.p_sidedness,'α界值':r.alpha_boundary,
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
    ${rowTable(['终点','分析集／阶段','截止日','HR 与原文 CI','中位数（月）','状态及原件'],rows.map(r=>[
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
    [`${data.tumors[data.tumor]} 样本`,`${data.trial_comparisons.length} 个试验比较`,`${data.trials.filter(r=>['RECRUITING','ACTIVE_NOT_RECRUITING','NOT_YET_RECRUITING','ENROLLING_BY_INVITATION'].includes(trialStatus(r))).length} 项活跃登记 · ${data.survival_analyses.length} 条生存分析`,[]]];
  el('snapshot-stats').innerHTML=metrics.map(([k,v,d,src])=>`<article class="stat"><span>${escape(k)}</span><strong>${escape(v)}</strong>
    <small>${escape(d)}</small>${src.length?`<small>${src.map((id,i)=>link(data,id,src.length===1?'披露原件':`原件 ${i+1}`)).join(' · ')}</small>`:''}</article>`).join('');
}

function renderBattlefield(data){
  const base=[['pd1','PD-(L)1 基准'],['pd1-vegf','PD-1／VEGF'],['pdl1-vegf','PD-L1／VEGF'],['trop2-adc','TROP2 ADC'],
    ['adc-io','ADC＋IO']];
  const buckets=data.tumor==='nsclc'?[...base,['other','其他路线']]:
    [['pd1','PD-(L)1 基准'],...Object.entries(mechanism).filter(([id])=>!['pd1','pdl1'].includes(id)&&data.trial_comparisons.some(c=>c.mechanism===id)),['other','其他路线']];
  const byFamily=(id,f)=>data.setting.get(id).family===f;
  const classOf=c=>{
    const m=c.mechanism==='pdl1'?'pd1':c.mechanism;
    return buckets.slice(0,-1).some(([id])=>id===m)?m:'other';
  };
  function cell(family,column){
    const cs=data.trial_comparisons.filter(c=>classOf(c)===column&&byFamily(c.setting_id,family));
    const approvals=data.regulatory_events.filter(r=>r.setting_id&&data.setting.has(r.setting_id)&&byFamily(r.setting_id,family)&&
      ['indication_expansion','initial','approval'].includes(r.action_kind)&&
      classOf({mechanism:r.mechanism||data.molecule.get(data.product.get(r.product_id)?.molecule_id)?.mechanism})===column);
    if(!cs.length&&!approvals.length)return '<span class="state-unknown">未知</span>';
    const lines=new Set();
    for(const a of approvals)lines.add(`已获批（${a.region}）`);
    for(const c of cs){
      const seen=data.resultsByComparison.get(c.id)||[];
      const t=data.trial.get(c.trial_id),p=t?.phases||[];
      if(seen.some(r=>r.result_status==='failed'))lines.add('未达终点');
      if(p.includes('PHASE3')){
        if(seen.some(r=>r.result_status==='met'))lines.add('III 期达预设终点');
        else if(!seen.some(r=>r.result_status==='failed')&&!['COMPLETED','TERMINATED','WITHDRAWN'].includes(trialStatus(t)))lines.add('III 期登记');
      }
      if(p.includes('PHASE2'))lines.add('II 期');
      if(['TERMINATED','WITHDRAWN'].includes(trialStatus(t)))lines.add(status[trialStatus(t)]);
    }
    const style=approvals.length?'approved':lines.has('III 期达预设终点')?'positive':lines.has('未达终点')?'failed':'active';
    return `<div class="battle-cell"><button type="button" class="state-${style}" data-cell="${family}/${column}">${escape([...lines].join(' · ')||'已登记')}</button><small>${cs.length} 个比较</small></div>`;
  }
  el('battlefield-matrix').innerHTML=rowTable(['治疗场景',...buckets.map(x=>x[1])],orderedFamilies(data).map(f=>[
    `<a href="#comparisons" data-scope="${f}">${escape(data.setting.get(f).name)}</a>`,...buckets.map(([m])=>cell(f,m))]));
  if(data.standard_of_care.length){
    el('standard-summary').hidden=false;
    el('standard-summary-table').innerHTML=rowTable(['治疗场景','治疗方案','地区及日期','依据'],data.standard_of_care.map(r=>[
      escape(data.setting.get(r.setting_id)?.name),escape(data.regimen.get(r.regimen_id)?.name),
      escape(`${r.region} · ${r.effective||'日期未披露'}`),link(data,r.source_id,r.basis||'原始来源')]));
  }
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
          escape(armName(data,c.experimental_arm_id)),escape(status[trialStatus(t)]||trialStatus(t)),
          [r.length?r.map(a=>`${escape(a.endpoint)} ${hr(a.hr)} · ${escape(states[a.result_status])}`).join('<br>'):link(data,t?.source_id,'登记原件'),
            t?.status_source_id?link(data,t.status_source_id,'申办方状态公告'):''].filter(Boolean).join('<br>')];
      }));
  });
  el('battlefield-detail').addEventListener('click',e=>{
    const c=data.comparison.get(e.target.closest('[data-comparison]')?.dataset.comparison);
    if(!c)return;
    el('hr-setting').value=c.setting_id;el('hr-setting').dispatchEvent(new Event('change',{bubbles:true}));
    showEvidence(data,'hr-detail',data.resultsByComparison.get(c.id)||[],c);
    el('advanced-research').open=true;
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
    option('sales-window','期间',[['quarter','单季'],['ttm','TTM'],['ytd','年内累计'],['half','上半年'],['half_fiscal','财年上半年（4–9月）'],['annual','年度']],'quarter'),
    option('sales-region','地区',Object.entries(region).filter(([id])=>raw.some(r=>r.region===id)),'world'),
    option('sales-currency','报告币种',currencies.map(c=>[c,c]),raw.find(r=>r.product_id===initial)?.currency||'USD'),
    option('sales-class','产品类别',[all(),...Object.entries(salesClasses)],'all'),
    option('sales-income','收入类别',Object.entries(income),'product')
  ].join('');
  const classFor=r=>commercialClass(data.molecule.get(data.product.get(r.product_id).molecule_id));
  const selection=r=>(pick('sales-class')==='all'||classFor(r)===pick('sales-class'))&&
    (r.income_type||'product')===pick('sales-income');
  function render(){
    const product=pick('sales-product'),where=pick('sales-region'),currency=pick('sales-currency'),
      window=pick('sales-window'),mode=pick('sales-mode');
    const rows=salesSeries(raw.filter(r=>selection(r)&&(product==='all'||product===r.product_id)&&r.region===where&&r.currency===currency),window);
    const lookup=new Map(rows.map(r=>[pointKey(r),r]));
    const detail=rows.map(r=>{
      const base=lookup.get(pointKey({...r,period:`${Number(r.period.slice(0,4))-1}${r.period.slice(4)}`}));
      return {...r,...salesGrowth(r,base)};
    }).sort((a,b)=>a.period.localeCompare(b.period));
    const groups=[...Map.groupBy(detail,salesKey).values()];
    const traces=groups.map((rs,i)=>({
      type:'scatter',mode:'lines+markers',name:data.product.get(rs[0].product_id).name+
        (groups.filter(g=>g[0].product_id===rs[0].product_id).length>1?` · ${data.company.get(rs[0].company_id)?.name} ${rs[0].geo_scope}`:''),
      connectgaps:false,line:{color:colors[i%colors.length]},
      x:rs.map(r=>r.period),y:rs.map(r=>mode==='value'?r.million:mode==='cer'?r.cer_yoy:r.yoy),customdata:rs,
      hovertemplate:'%{x} · %{y:.2f}<extra>%{fullData.name}</extra>'}));
    chart('sales-chart',traces,{x:'统计期',y:mode==='value'?`${currency} 百万`:'同比 %'}).then(graph=>{
      exportPlot('sales-export','beyond-pd1-product-sales',detail.map(r=>({
        '产品':data.product.get(r.product_id).name,'公司':data.company.get(r.company_id)?.name,'地区':region[r.region],'期间':r.period,'口径':r.window,
        '产品类别':salesClasses[classFor(r)],'收入类别':income[r.income_type||'product'],'披露范围':r.geo_scope,
        '报告币种':r.currency,'报告金额（百万）':r.million,'同比（%）':r.yoy,'同比状态':r.state,'同比增量':r.delta,'公司披露同比':r.reported_yoy,'CER（%）':r.cer_yoy,'原件':r.source,'原文位置':r.locator,
        '取数方法':r.calculation||'财报实报','基期原件':data.source.get(r.baseline_source_id)?.url,
        'TTM组成原件':r.component_sources?.map(id=>data.source.get(id)?.url).join(' | ')})),graph);
      handlePoint(graph,p=>{
        const r=p.customdata;
        if(r)el('sales-detail').innerHTML=`<strong>${escape(data.product.get(r.product_id).name)} · ${escape(r.period)}</strong>
          <p>${fmt(r.million)} ${escape(r.currency)} 百万 · 同比 ${escape(r.state==='可比'?pct(r.yoy):r.state)} · ${escape(income[r.income_type||'product'])}</p>
          <p>${escape(r.calculation||r.geo_scope)}</p>
          ${(r.component_sources||[r.source_id,r.baseline_source_id].filter(Boolean)).map(id=>link(data,id)).join(' · ')}`;
      });
    });
    el('sales-note').textContent=detail.length?`${detail.length} 条披露／TTM 记录 · 覆盖 ${detail[0].period}–${detail.at(-1).period} · 同期缺失的同比留空。`:'当前币种和地区暂无已核实记录。';
  }
  el('sales-controls').addEventListener('change',e=>{
    if(['sales-product','sales-class','sales-income'].includes(e.target.id)){
      if(e.target.id!=='sales-product'){
        const product=pick('sales-product');
        if(!raw.some(r=>r.product_id===product&&selection(r)))el('sales-product').value='all';
      }
      const matching=raw.filter(r=>selection(r)&&(pick('sales-product')==='all'||pick('sales-product')===r.product_id));
      if(!matching.some(r=>r.currency===pick('sales-currency')))el('sales-currency').value=matching[0]?.currency||pick('sales-currency');
      const scoped=matching.filter(r=>r.currency===pick('sales-currency'));
      if(!scoped.some(r=>r.region===pick('sales-region')))el('sales-region').value=scoped[0]?.region||pick('sales-region');
      const regional=scoped.filter(r=>r.region===pick('sales-region'));
      if(!salesSeries(regional,pick('sales-window')).length){
        el('sales-window').value=regional.find(r=>r.window==='quarter')?.window||regional[0]?.window||pick('sales-window');
      }
    }
    render();
  });
  render();
}

function mountEndpoints(data){
  const setting=data.setting.has(query.get('setting'))?query.get('setting'):
    data.tumor==='nsclc'?'positive':data.treatment_settings[0].id;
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
        return `${escape(title(data,c))} · ${escape(armName(data,c.experimental_arm_id))}<br>PFS ${hr(r.PFS.hr)} · ${ci(r.PFS)} · ${r.PFS.cutoff||'截止日未披露'}<br>OS ${hr(r.OS.hr)} · ${ci(r.OS)} · ${states[r.OS.result_status]} · ${r.OS.cutoff||'截止日未披露'}<br>随机 n=${fmt(n)}／${fmt(nn)}`;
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
  const eligible=data.trial_comparisons.filter(c=>c.randomized&&(data.tumor!=='nsclc'||isPD(c.control_arm_id)));
  el('forest-controls').innerHTML=[option('forest-setting','治疗场景',[all(),...settingOptions(data)],'all'),
    '<details><summary>高级终点筛选</summary>'+option('forest-endpoint','终点',[['both','PFS 与 OS'],['PFS','PFS'],['OS','OS'],['EFS','EFS']],'both')+'</details>'].join('');
  let queue=Promise.resolve();
  async function render(){
    const ep=pick('forest-endpoint'),setting=pick('forest-setting'),endpoints=ep==='both'?['PFS','OS']:[ep];
    const candidates=eligible.filter(c=>setting==='all'||c.setting_id===setting)
      .sort((a,b)=>orderedFamilies(data).indexOf(data.setting.get(a.setting_id).family)-orderedFamilies(data).indexOf(data.setting.get(b.setting_id).family)||
        title(data,a).localeCompare(title(data,b)));
    const reported=candidates.flatMap(c=>{
      if(ep==='EFS'){
        const efs=(data.resultsByComparison.get(c.id)||[]).filter(r=>r.endpoint==='EFS'&&r.chart_default&&!r.subgroup_id).sort(rank)[0];
        return efs?[{comparison:c,efs}]:[];
      }
      return groupReadouts(data,c).filter(r=>endpoints.some(key=>r[key.toLowerCase()]));
    });
    const displayed=reported.map(r=>({...r,ratio:effectRetention(r.pfs,r.os)}));
    const plotted=displayed.filter(row=>endpoints.some(key=>Number.isFinite(row[key.toLowerCase()]?.hr)));
    const marker={PFS:'circle',OS:'diamond',EFS:'square'};
    const traces=endpoints.map(key=>{
      const records=plotted.flatMap((r,i)=>Number.isFinite(r[key.toLowerCase()]?.hr)?[{result:r[key.toLowerCase()],row:r,i}]:[]);
      const results=records.map(r=>r.result);
      return {type:'scatter',mode:'markers',name:key,x:results.map(r=>r.hr),
        y:records.map(({i})=>i+(ep==='both'?(key==='PFS'?-.15:.15):0)),customdata:records.map(({i})=>i),
        text:records.map(({result:r,row})=>`${escape(title(data,row.comparison))} · ${escape(r.population)} · ${hr(r.hr)} · ${ci(r)} · ${states[r.result_status]}`),
        hovertemplate:'%{text}<extra>%{fullData.name}</extra>',marker:{size:9,symbol:results.map(r=>marker[key]+(r.formal_test?'':'-open')),
          color:records.map(({row})=>pathColors[row.comparison.displacement]||pathColors.other)},error_x:errorArray(results)};
    }).filter(t=>t.x.length);
    const shortState={met:'达标',failed:'未达标',descriptive:'描述性',immature:'未成熟',undisclosed:'未披露'};
    const labels=plotted.map(r=>{
      const population=(r.pfs||r.os||r.efs).population;
      const statuses=endpoints.map(key=>key+' '+shortState[r[key.toLowerCase()]?.result_status||'undisclosed']).join(' · ');
      return `${escape(title(data,r.comparison))}<br><sup>${escape(population)}</sup><br><sup>${escape(statuses)}</sup>`;
    });
    const maximum=Math.max(1.3,...plotted.flatMap(r=>endpoints.map(key=>r[key.toLowerCase()]).filter(Boolean).map(r=>r.ci_high??r.hr??0)));
    const g=await chart('forest-chart',traces,{height:Math.max(270,plotted.length*44+120),showlegend:ep==='both',
      margin:{l:116,r:25,t:20,b:70},xaxis:{...axis,title:ep==='both'?'HR':ep+' HR',range:[0,maximum+.08]},
      yaxis:{...axis,tickmode:'array',tickvals:plotted.map((_,i)=>i),ticktext:labels,range:[plotted.length-.5,-.5],tickfont:{size:10}},
      shapes:[{type:'line',x0:1,x1:1,y0:0,y1:1,yref:'paper',line:{color:'#8fa0a7',dash:'dot'}}]});
    const exportRows=displayed.flatMap(({comparison:c,pfs,os,efs,ratio})=>endpoints.map(key=>({PFS:pfs,OS:os,EFS:efs})[key]).filter(Boolean).map(r=>({
      ...analysisExport(data,r),'统计状态':states[r.result_status],'治疗路径':paths[c.displacement],
      'ln(OS HR) / ln(PFS HR)':ratio,'PFS 截止':pfs?.cutoff,'OS 截止':os?.cutoff
    })));
    exportPlot('forest-export','beyond-pd1-head-to-head',exportRows,g);
    handlePoint(g,p=>{
      const r=plotted[p.customdata];
      showEvidence(data,'forest-detail',[r.pfs,r.os,r.efs].filter(Boolean),r.comparison);
    });
    const outcome=r=>r?`${r.hr==null?'':`<strong>${hr(r.hr)}</strong> · ${ci(r)}<br>`}${states[r.result_status]}
      <small>${escape(r.cutoff||'截止日未披露')}</small> ${link(data,r.source_id,'原件')}`:'未披露';
    const forestHeaders=['场景','试验／分析人群','治疗路径','实验组','对照组',...endpoints.map(key=>key+' HR／状态')];
    if(ep==='both')forestHeaders.push('效应保留');
    el('forest-table').innerHTML=rowTable(forestHeaders,displayed.map(({comparison:c,pfs,os,efs,ratio})=>[
      escape(data.setting.get(c.setting_id).name),link(data,c.source_id,title(data,c))+`<small>${escape((pfs||os||efs).population)}</small>`,
      `<span class="path-badge" style="--path:${pathColors[c.displacement]||pathColors.other}">${escape(paths[c.displacement])}</span>`,
      escape(armName(data,c.experimental_arm_id)),escape(armName(data,c.control_arm_id)),...endpoints.map(key=>outcome({PFS:pfs,OS:os,EFS:efs}[key])),
      ...(ep==='both'?[ratio==null?'—':`${fmt(ratio)}${pfs.cutoff!==os.cutoff?'<small>截止日不同</small>':''}`]:[])]));
  }
  const update=()=>{queue=queue.then(render).catch(error=>{el('forest-table').textContent=error.message;});};
  el('forest-controls').addEventListener('change',update);update();
}

const mountKM=data=>mountSurvival(data,{title,armName,stage});

function mountSafety(data){
  const options=Object.entries(measures).filter(([id])=>data.trial_results.some(r=>safetyKey(r)===id));
  if(!options.length){el('safety').hidden=true;return;}
  const initial=options.some(([id])=>id==='grade3plus_trae')?'grade3plus_trae':options[0][0];
  el('safety-controls').innerHTML=option('safety-metric','指标',options,initial)+
    option('safety-setting','治疗场景',[all(),...settingOptions(data)],'all');
  async function render(){
    const m=pick('safety-metric'),setting=pick('safety-setting');
    const rows=data.trial_comparisons.flatMap(c=>{
      if(setting!=='all'&&c.setting_id!==setting)return [];
      const rs=data.trial_results.filter(r=>safetyKey(r)===m&&[c.experimental_arm_id,c.control_arm_id].includes(r.arm_id));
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
      '试验':title(data,c),'组别':armName(data,r.arm_id),'项目':measures[m],'原始指标':r.metric,'定义':r.estimand,'人群':r.group,'分母':r.analysis_n,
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
    el('history-view').innerHTML=rowTable(['试验','终点','分析集与阶段','截止日','HR 与原文 CI','统计结论','证据'],rows.map(r=>{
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
    escape(status[trialStatus(t)]||trialStatus(t)),[link(data,t.source_id,'登记原件'),t.status_source_id?link(data,t.status_source_id,'申办方公告'):''].filter(Boolean).join(' · ')]))+
    '<h3 class="section-title">ADC 技术属性</h3>'+rowTable(['分子','靶点','抗体','Payload','Linker','DAR','原件'],data.adc_properties.map(r=>[
      escape(data.molecule.get(r.molecule_id)?.name),escape(r.target_id?.toUpperCase()),escape(r.antibody),escape(r.payload),escape(r.linker||'未核实'),fmt(r.dar),link(data,r.source_id,'原件')]));
  el('catalysts').innerHTML=rowTable(['登记预计完成','试验','分子','依据'],data.catalysts.map(r=>[
    escape(r.period),escape(data.trial.get(r.trial_id)?.oncology_name||r.trial_id),escape(data.molecule.get(r.molecule_id).name),link(data,r.source_id,'登记预计')]));
}

function renderRaw(data){
  const segments=index(data.market_segments);
  el('market-view').innerHTML=rowTable(['可治疗人群','地区','可治疗患者','路径','有证据的净价／疗程','模型收入'],data.market_model.filter(r=>data.setting.has(segments.get(r.segment_id)?.setting_id)).map(r=>{
    const s=segments.get(r.segment_id);
    return [escape(data.setting.get(s.setting_id).name),escape(s.region),s.eligible_patients==null?'待核实':fmt(s.eligible_patients),escape(paths[r.path]),'待核实',fmt(r.modeled_revenue)];
  }));
  el('raw-tables').innerHTML='<h3>监管节点</h3>'+rowTable(['日期','区域','产品或申请','类型','范围','依据'],[...data.regulatory_events].sort((a,b)=>b.period.localeCompare(a.period)).map(r=>[
    escape(r.date_basis?`${r.period} · ${r.date_basis}`:r.period),escape(r.region),escape(data.product.get(r.product_id)?.name||r.brand||r.application),
    escape(regulatoryLabels[r.action_kind]||r.action_kind),escape(r.scope),link(data,r.source_id,'监管或披露原件')]))+
    (data.reimbursement.length?'<h3>中国医保支付范围 · 历史版本</h3>'+rowTable(['版本','产品','范围','生效至协议期末','来源'],data.reimbursement.map(r=>[
      r.version,escape(r.drug_name),escape(r.original_text),escape(r.effective_from+' 至 '+r.agreement_end),link(data,r.source_id,'第'+r.item_number+'项')])):'')+
    '<h3 class="section-title">专利及监管独占</h3>'+rowTable(['产品','地区','保护类型','到期年','来源'],data.patent_exclusivity.map(r=>[
      escape(data.product.get(r.product_id)?.name),escape(r.region),escape(r.type),fmt(r.expiry_year),link(data,r.source_id,'原件')]))+
    '<h3 class="section-title">标准治疗及地区标签</h3>'+rowTable(['治疗场景','生效','地区','方案','证据'],data.standard_of_care.map(r=>[
      escape(data.setting.get(r.setting_id).name),escape(r.effective),escape(r.region),escape(data.regimen.get(r.regimen_id)?.name),link(data,r.source_id,r.basis)]))+
    '<h3 class="section-title">可下载数据</h3><p><a href="research.json" download>当前已发布的多癌种与商业化样本 JSON</a> · <a href="../#datasets">创新药公共规范化数据</a></p>';
}

function byTumor(raw,tumor){
  const settings=raw.treatment_settings.filter(r=>r.indication_id===tumor);
  const settingIds=new Set(settings.map(r=>r.id));
  const comparisons=raw.trial_comparisons.filter(r=>settingIds.has(r.setting_id));
  const comparisonIds=new Set(comparisons.map(r=>r.id));
  const arms=new Set(comparisons.flatMap(r=>[r.experimental_arm_id,r.control_arm_id]));
  const trials=raw.trials.filter(r=>r.indication_ids.includes(tumor)||comparisons.some(c=>c.trial_id===r.id));
  const analyses=raw.survival_analyses.filter(r=>comparisonIds.has(r.comparison_id));
  const analysisIds=new Set(analyses.map(r=>r.id));
  const curves=raw.survival_curves.filter(r=>analysisIds.has(r.analysis_id));
  const curveIds=new Set(curves.map(r=>r.id));
  const trialIds=new Set(trials.map(r=>r.id));
  return {...raw,tumor,treatment_settings:settings,trial_comparisons:comparisons,trials,survival_analyses:analyses,
    trial_results:raw.trial_results.filter(r=>arms.has(r.arm_id)),survival_curves:curves,
    risk_tables:raw.risk_tables.filter(r=>curveIds.has(r.curve_id)),
    curve_audit:raw.curve_audit.filter(r=>analysisIds.has(r.analysis_id)),
    survival_lab:raw.survival_lab.filter(r=>analysisIds.has(r.analysis_id)),
    reimbursement:raw.reimbursement.filter(r=>r.indication_id===tumor),
    regulatory_events:raw.regulatory_events.filter(r=>settingIds.has(r.setting_id)||(!r.setting_id&&(r.indication_id===tumor||(!r.indication_id&&tumor==='nsclc')))),
    standard_of_care:raw.standard_of_care.filter(r=>settingIds.has(r.setting_id)),
    catalysts:raw.catalysts.filter(r=>trialIds.has(r.trial_id))};
}

readAsset('beyond-pd1/research.json').then(raw=>{
  const tumor=Object.hasOwn(raw.tumors,query.get('tumor'))?query.get('tumor'):'nsclc';
  connectEndpointGuide(el('onc-endpoint-guide'),el('key-readouts'),tumor==='nsclc'?'oncology':tumor);
  const abbreviations={tnbc:'TNBC',sclc:'SCLC'};
  el('tumor-nav').innerHTML=Object.entries(raw.tumors).map(([key,name])=>
    `<a href="?tumor=${key}"${key===tumor?' aria-current="page"':''}>${escape(abbreviations[key]||name)}${abbreviations[key]?` <span>${escape(name)}</span>`:''}</a>`).join('');
  const data=makeIndex(byTumor(raw,tumor));
  if(tumor!=='nsclc'){
    el('head-to-head').querySelector('h3').textContent='同一癌种内的随机治疗比较';
    el('market').hidden=true;
  }
  initAdvancedResearch();
  mountReadouts(data,{title,armName,labelFor,ci,link,stage,states,measures,safetyKey});
  mountReportContext(data,{title,armName,link});
  renderSnapshot(data);renderBattlefield(data);mountSales(data);mountEndpoints(data);
  for(const [label,mount] of [['forest',mountForest],['km',mountKM],['safety',mountSafety]]){
    Promise.resolve().then(()=>mount(data)).catch(e=>{el(label+'-chart').textContent=e.message;});
  }
  mountSurvivalResearch(data,{title,armName,states,stage,ci,link,analysisExport});
  mountHistory(data);renderRaw(data);
  document.documentElement.dataset.oncology='ready';
}).catch(e=>{el('readout-count').textContent='数据载入失败 · '+e.message;});
