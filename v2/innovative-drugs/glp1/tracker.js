import {growth,ratio,composition,productIncome} from '../../drugs/sales-calcs.js';
import {aligned,rolling,geography} from '../../drugs/sales-scope.js';
import {connectEndpointGuide} from '../endpoint-guide.js';
import {all,chart,colors,el,escape,fmt,handlePoint,index,openLazy,option,pct,readAsset,rowTable,sourceLink,table} from '../components.js';
import {mechanismNames,mountClinical} from '../clinical-benchmark.js';
import {downloadControl,plotControl} from '../../assets/research-export.js';

const matches=(v,x)=>v==='all'||v===x;
const active=new Set(['RECRUITING','ACTIVE_NOT_RECRUITING','NOT_YET_RECRUITING','ENROLLING_BY_INVITATION']);
const regions={world:'全球',us:'美国',intl:'国际业务', 'china-region':'Novo 中国区', 'north-america':'北美业务',
  emea:'EMEA',eucan:'EUCAN',apac:'APAC',emerging:'新兴市场','rest-of-world':'其余地区'};
const windows={quarter:'单季',ytd:'年内累计',fy:'全年',ttm:'TTM'};
const modeLabels={yoy:'报告币种同比',cer:'官方 CER 同比',value:'绝对值',structure:'产品收入结构（已覆盖产品）',geography:'地区收入结构'};
const periodOrdinal=p=>Number(p.slice(0,4))*4+Number(p.at(-1))-1;
const previous=p=>`${Number(p.slice(0,4))-1}${p.slice(4)}`;
const companyNames={novo:'诺和诺德',lilly:'礼来'};
const params=new URLSearchParams(location.search);
const displayError=(id,error)=>{el(id).textContent='数据载入失败 · '+error.message;};

function populateSnapshot(summary){
  for(const [key,row] of Object.entries(summary.sales_snapshot)){
    if(!row){el('snapshot-'+key).textContent='待补覆盖';continue;}
    el('snapshot-'+key).textContent=`${fmt(row.million/1000)} ${row.currency} 十亿`;
    el('snapshot-'+key+'-detail').textContent=`${row.period} · 同比 ${pct(row.yoy)} · ${row.comparable_products}/${row.product_count} 项可比`;
  }
  summary=summary.glp1||summary;
  el('snapshot-trials').textContent=`${fmt(summary.active_trials)} 项活跃试验`;
  el('snapshot-trials-detail').textContent=`样本 ${summary.active_molecules} 个分子关联活跃试验 · ${summary.active_china} 项含中国站点 · ${summary.next_catalyst?.period||'暂无可核实近期催化剂'}`;
}

function salesPeriods(source,window){
  if(window==='fy')return source.filter(r=>r.window==='ytd'&&r.period.endsWith('Q4'));
  if(window!=='ttm')return source.filter(r=>r.window===window);
  return rolling(source);
}

async function mountSales(summary){
  const products=index(summary.products);
  const raw=(await table('product_sales')).filter(r=>!['oncology','immunology','alzheimers'].includes(products.get(r.product_id)?.topic));
  const opts=[...new Set(raw.map(r=>r.product_id))].sort().map(id=>[id,products.get(id).name]);
  const selectedProduct=opts.some(([id])=>id===params.get('product'))?params.get('product'):'all';
  el('sales-filters').innerHTML=[
    option('sales-mode','展示',Object.entries(modeLabels),'yoy'),
    option('sales-company','公司',[all(),...Object.entries(companyNames)],'all'),
    option('sales-product','产品',[all('全部披露产品'),...opts],selectedProduct),
    option('sales-region','地区',Object.entries(regions),'world'),
    option('sales-window','报告期',Object.entries(windows),'quarter'),
    option('sales-currency','绝对值币种',[['native','原币'],['usd','美元']], 'native'),
    option('sales-basis','收入基础',[['reported','报告值'],['adjusted','调整后']],'reported'),
    option('sales-years','历史区间',[['5','近 5 年'],['all','全部历史']],'5')
  ].join('');
  const pick=k=>el('sales-'+k).value;
  let visible=[];
  const getExport=()=>visible.map(r=>({'公司':companyNames[r.company_id],'产品':products.get(r.product_id).name,
    '地区':regions[r.region],'地区定义':r.geo_scope,'报告期':r.period,'期间':windows[pick('window')],'收入基础':r.basis,
    '金额（百万）':r.million,'原币':r.currency,'美元（百万）':r.usd,'报告币种同比%':r.yoy,'同比状态':r.state,'公司披露同比%':r.reported_yoy,'结构分母（百万）':r.denominator,'结构说明':r.reason,'分母产品':r.components.join('|'),'CER同比%':r.cer_yoy,
    '基期类型':r.baseKind,'基期金额':r.before?.million,'原披露基期':r.before?.original,'同比增量':r.delta,'基期来源':r.before?.source,'基期定位':r.before?.locator,'区域/产品占比%':r.share,'拨备冲回（百万原币）':r.provision_reversal_million,'DKK/USD':r.fx_rate,'证据位置':r.locator,
    '来源':r.releases?.join(' | ')||r.source,'来源哈希':summary.sales_sources[r.source_id]?.sha256}));
  function drill(row){
    el('sales-detail').innerHTML=`<strong>${escape(companyNames[row.company_id])} · ${escape(products.get(row.product_id).name)} · ${row.period}</strong>
      <p>${escape(regions[row.region])} · ${fmt(row.million)} ${row.currency} 百万 · 同比 ${row.state==='可比'?pct(row.yoy):row.state} · 增量 ${fmt(row.delta)} · CER ${pct(row.cer_yoy)}</p>
      <p>${escape(row.reason)} · 分母 ${fmt(row.denominator)} 百万 · 占比 ${row.share==null?'—':row.share.toFixed(2)+'%'} · ${escape(row.components.join(' / '))}</p>
      <p class="muted">${row.before?.kind?'同比基期 '+row.before.kind+' · '+escape(row.before.locator)+' · ':''}${escape(row.locator)} ${row.geo_scope?'· '+escape(row.geo_scope):''}</p>
      ${(row.releases||[row.source]).map((u,i)=>sourceLink(u,'财报原件'+(row.releases?` ${i+1}`:''))).join('')}`;
  }
  async function render(){
    const mode=pick('mode'),company=pick('company'),product=pick('product'),basis=pick('basis');
    const tableRows=salesPeriods(raw,pick('window')).filter(r=>matches(company,r.company_id)&&r.basis===basis&&productIncome(r));
    const lookup=index(tableRows.map(x=>({...x,id:[x.company_id,x.product_id,x.region,x.period,x.currency].join('/')})));
    const latest=tableRows.reduce((p,r)=>r.period>p?r.period:p,'');
    const minDate=pick('years')==='all'?0:periodOrdinal(latest)-19;
    const relevant=tableRows.filter(r=>matches(product,r.product_id)&&periodOrdinal(r.period)>=minDate&&
      (mode==='geography'?['us','intl','north-america'].includes(r.region):r.region===pick('region')));
    // The product filter affects display only.
    const pools=composition(tableRows);
    visible=relevant.map(r=>{
      const prior=lookup.get([r.company_id,r.product_id,r.region,previous(r.period),r.currency].join('/'));
      const before=r.window==='ttm'?r.prior:aligned(r,prior);
      const change=growth(r,before,prior);
      const usd=r.usd??(r.currency==='USD'?r.million:r.fx_rate?r.million/r.fx_rate:null);
      const world=lookup.get([r.company_id,r.product_id,'world',r.period,r.currency].join('/'))?.million;
      const geo=geography(r)==null?null:ratio(r.million,world);
      const mix=mode==='structure'?pools.get(r):{denominator:world,components:[r.product_id],
        reason:geo==null?'地域分母缺失、非正或份额越界':'同产品全球销售',share:geo};
      return {...r,...change,...mix,usd,before,baseKind:before?(before.kind||'reported'):prior?'incomparable':'missing'};
    });
    if(mode==='geography'){
      // Use the non-overlapping market buckets in each source reporting period.
      visible=visible.filter(r=>geography(r)==='outside-NA'||r.geo_scope==='North America and International'?r.region!=='us':r.region!=='north-america');
    }
    const groups=Map.groupBy(visible,r=>r.product_id+(mode==='geography'?'/'+r.region:''));
    const absolute=mode==='value',native=pick('currency')==='native';
    const traces=[];
    for(const [i,v] of [...groups.values()].entries()){
      const batch=v.sort((a,b)=>a.period.localeCompare(b.period));
      const yOf=r=>mode==='yoy'?r.yoy:mode==='cer'?r.cer_yoy:mode==='structure'||mode==='geography'?r.share:native?r.million:r.usd;
      const built=[];
      for(const r of batch){
        const before=built.at(-1);
        const interval=pick('window')==='fy'?4:1;
        if(before&&periodOrdinal(r.period)-periodOrdinal(before.period)>interval)built.push({period:before.period,missing:true});
        built.push(r);
      }
      const first=batch[0];
      const title=`${products.get(first.product_id).name}${mode==='geography'?' · '+regions[first.region]:''}`;
      traces.push({type:'scatter',mode:'lines+markers',name:title,x:built.map(r=>r.period),
        y:built.map(r=>r.missing?null:yOf(r)),customdata:built.map(r=>r.missing?null:r.id),connectgaps:false,
        line:{color:colors[i%colors.length],width:2},marker:{size:5},
        hovertext:built.map(r=>r.missing?'':`${escape(title)} · ${r.period}<br>${escape(regions[r.region])} · ${['structure','geography'].includes(mode)&&r.share!=null?r.share.toFixed(2):fmt(yOf(r))} ${absolute?(native?r.currency:'USD')+' 百万':'%'}<br>${fmt(r.million)} ${r.currency} 百万${mode==='structure'||mode==='geography'?'<br>'+escape(r.reason)+' · 分母 '+fmt(r.denominator)+' 百万 · '+r.components.length+' 项':''}`),
        hovertemplate:'%{hovertext}<extra></extra>',yaxis:absolute&&native&&first.currency==='USD'&&company==='all'?'y2':'y'});
    }
    const both=absolute&&native&&company==='all';
    const y=absolute?(native?(company==='lilly'?'USD':'DKK')+' 百万':'USD 百万'):`${modeLabels[mode]}（%）`;
    const graph=await chart('sales-chart',traces,{x:'财报统计期',y,
      ...(both?{yaxis2:{title:'USD 百万',overlaying:'y',side:'right',showgrid:false},margin:{l:70,r:75,t:18,b:70}}:{})});
    handlePoint(graph,p=>{const row=visible.find(r=>r.id===p.customdata);if(row)drill(row);});
    const status=el('sales-status');
    const real=visible.filter(r=>mode==='yoy'?r.yoy!=null:mode==='cer'?r.cer_yoy!=null:mode==='value'?native||r.usd!=null:r.share!=null);
    status.textContent=`筛选后 ${real.length} / ${visible.length} 项可显示 · ${real.map(r=>r.period).sort().at(-1)||'暂无可比期间'}。空值保留。点选数据查看原件。`;
    if(mode==='structure'||mode==='geography'){
      const omit=visible.filter(r=>r.share==null);
      status.textContent+=(mode==='structure'?' 分母为同公司、同期、同地区、同币种、同基础下本站已覆盖产品净销售额，仅筛选显示项。覆盖随期间变化，不代表公司全部收入。':' 同一产品全球净销售额为分母，负值及超出 100% 的份额不展示。');
      if(omit.length)status.textContent+=' 未展示原因见 CSV · '+[...new Set(omit.map(r=>r.reason))].join('、');
    }
    if(mode==='yoy')status.textContent+=' NM '+visible.filter(r=>r.state==='NM').length+' 条（基期非正或当期为负），增量及官方同比见下载。';
    downloadControl(el('sales-export'),'glp1-sales-filtered.csv',getExport);
    plotControl(el('sales-export'),graph,'glp1-sales',real.length>0);
  }
  el('sales-filters').addEventListener('change',()=>{void render();});
  await render();
}

async function mountPipeline(summary){
  const mol=index(summary.molecules),companies=index(summary.companies),indications=index(summary.indications);
  const [registered,arms]=await Promise.all([table('trials'),table('trial_arms')]);
  const trials=registered.filter(r=>r.topic!=='alzheimers'&&r.molecule_ids.some(id=>!['oncology','immunology','alzheimers'].includes(mol.get(id)?.topic)));
  const controls=Map.groupBy(arms.filter(a=>a.role==='comparator'),a=>a.trial_id);
  const countryOptions=[['cn','含中国站点或 CTR'],['intl','其他或地区未披露']];
  const search=params.get('molecule')||'';
  el('pipeline-filters').innerHTML=[
    `<label>药物、候选代号、申办方及登记号<input id="pipeline-search" type="search" value="${escape(search)}"></label>`,
    option('pipeline-state','登记状态',[['active','活跃'],all(),['COMPLETED','已完成'],['TERMINATED','已终止']],'active'),
    option('pipeline-region','地区',[all(),...countryOptions],'all'),
    option('pipeline-phase','阶段',[all(),...['PHASE1','PHASE2','PHASE3','PHASE4'].map((p,i)=>[p,`Phase ${i+1}`])],'all'),
    option('pipeline-condition','适应症',[all(),...summary.indications.filter(r=>!['oncology','immunology','alzheimers'].includes(r.topic)).map(r=>[r.id,r.name])],'all'),
    option('pipeline-mechanism','机制',[all(),...mechanismNames],'all'),
    option('pipeline-route','分子给药形式',[all(),['oral','口服'],['injection','注射']],'all')
  ].join('');
  const pick=s=>el('pipeline-'+s).value;
  const body=el('pipeline-table').querySelector('tbody');
  let filtered=[],page=0,step=20;
  const names=r=>r.molecule_ids.map(id=>mol.get(id)).filter(Boolean);
  const comparators=r=>(r.active_comparator_molecule_ids||[]).map(id=>{
    const arm=controls.get(r.id)?.find(a=>a.molecule_id===id);
    const route=arm?.route==='oral'?'口服 ':arm?.route==='injection'?'注射 ':'';
    return route+(mol.get(id)?.name||id);
  }).join(' / ');
  const exportRows=()=>filtered.map(r=>({'分子':names(r).map(m=>m.name).join(' / '),'活性对照':comparators(r),'登记号':r.registry_ids.join(' / '),
    '方案号':r.protocol,'申办方':r.sponsor,'阶段':r.phases?.join(' / '),'适应症':r.indication_ids?.map(i=>indications.get(i)?.name).join(' / '),
    '国家与地区':r.countries?.join(' / '),'登记状态':r.status,'主要完成日':r.primary_completion,'完成日期性质':r.completion_basis,
    '首次公示':r.first_posted,'修订日期':r.updated,'版本SHA-256':r.version,'来源':`https://clinicaltrials.gov/study/${r.id}`}));
  el('pipeline-page').innerHTML='<button type="button" id="pipeline-prev">上一页</button><span id="pipeline-position"></span><button type="button" id="pipeline-next">下一页</button>';
  function show(){
    body.innerHTML=filtered.slice(page*step,(page+1)*step).map(r=>`<tr>
    <td>${escape(names(r).map(m=>m.name).join(' / '))}${comparators(r)?`<br><small>活性对照：${escape(comparators(r))}</small>`:''}</td><td>${sourceLink('https://clinicaltrials.gov/study/'+r.id,r.registry_ids.join(' / '))}<br>${escape(r.title)}<br><small>${escape(r.protocol)}</small></td>
    <td>${escape(r.sponsor||'—')}</td><td>${escape(r.phases?.join(' / ')||'未披露')}</td><td>${escape(r.indication_ids?.map(i=>indications.get(i)?.name).join(' / ')||'—')}</td>
    <td>${r.countries?.length?escape(r.countries.join(' / ')):'未披露'}</td><td>${escape(r.status||'见登记')}</td>
    <td>${escape(r.primary_completion||'—')} <small>${r.completion_basis==='ESTIMATED'?'预计':r.completion_basis==='ACTUAL'?'实际':''}</small></td></tr>`).join('');
    el('pipeline-prev').disabled=page===0;
    el('pipeline-next').disabled=(page+1)*step>=filtered.length;
    el('pipeline-position').textContent=filtered.length?`${page*step+1}–${Math.min((page+1)*step,filtered.length)} / ${filtered.length}`:'暂无匹配试验';
  }
  function filter(){
    const query=pick('search').trim().toLowerCase(),state=pick('state');
    filtered=trials.filter(r=>{
      const m=names(r), cn=r.countries?.includes('China')||r.registry_ids.some(id=>id.startsWith('CTR'));
      if(state==='active'?!active.has(r.status):!matches(state,r.status))return false;
      if(!matches(pick('region'),cn?'cn':'intl')||
      (pick('phase')!=='all'&&!r.phases?.includes(pick('phase')))||
      (pick('condition')!=='all'&&!r.indication_ids?.includes(pick('condition'))))return false;
      if(!m.some(x=>matches(pick('mechanism'),x.mechanism)&&(pick('route')==='all'||x.routes.includes(pick('route')))))return false;
      const text=[r.title,r.sponsor,r.protocol,...r.registry_ids,...m.flatMap(x=>[x.id,x.name,companies.get(x.company_id)?.name,...x.aliases])].join(' ').toLowerCase();
      return text.includes(query);
    }).sort((a,b)=>(b.first_posted||'').localeCompare(a.first_posted||'')||b.id.localeCompare(a.id));
    page=0;show();
    downloadControl(el('pipeline-export'),'glp1-pipeline-filtered.csv',exportRows);
    el('pipeline-status').textContent=`${filtered.length} 项符合筛选 · ${trials.length} 项已归一化样本。活跃状态采用登记原值。给药方式筛选按分子公开剂型，实际试验方案见原件。`;
  }
  el('pipeline-prev').onclick=()=>{page--;show();};
  el('pipeline-next').onclick=()=>{page++;show();};
  el('pipeline-filters').addEventListener('input',filter);
  filter();
}

const milestoneNames={initial:'首次获批',indication_expansion:'适应症扩展获批',
  application_accepted:'上市申请获受理',commercial_launch:'启动商业供货'};
async function mountEvents(summary){
  const [approval,catalysts,sources]=await Promise.all([table('regulatory_events'),table('catalysts'),table('sources')]);
  const found=index(sources),products=index(summary.products),molecules=index(summary.molecules);
  const events=approval.filter(r=>!['oncology','immunology','alzheimers'].includes(products.get(r.product_id)?.topic)&&
    !r.molecule_ids?.some(id=>molecules.get(id)?.topic==='oncology'))
    .sort((a,b)=>b.period.localeCompare(a.period));
  const rows=events=>rowTable(['日期','地区','药品','适应症或申请范围','类型','申请号','原件'],events.map(r=>[
    escape(r.period)+(r.announced?' · 公告 '+escape(r.announced):''),escape(r.region),escape(products.get(r.product_id)?.name||r.brand),
    escape(r.scope||summary.indications.find(i=>i.id===r.indication_id)?.name),
    escape(milestoneNames[r.action_kind]||r.action_kind),escape(r.application),sourceLink(found.get(r.source_id)?.url)
  ]));
  el('events-content').innerHTML='<h3>中国监管及商业化节点</h3>'+rows(events.filter(r=>r.region==='CN'))+
    '<h3>其他地区已核实监管动作</h3>'+rows(events.filter(r=>r.region!=='CN').slice(0,40))+
    '<h3>登记预计完成日期</h3>'+rowTable(['预计日期','分子','试验','依据'],catalysts.filter(r=>!['oncology','immunology','alzheimers'].includes(molecules.get(r.molecule_id)?.topic)).slice(0,40).map(r=>
    [escape(r.period),escape(molecules.get(r.molecule_id)?.name),escape(r.trial_id),sourceLink(found.get(r.source_id)?.url,'登记预计')]));
}
async function mountMarket(summary){
  const [spending,deals,sources,patents]=await Promise.all([table('utilization_pricing'),table('licensing_deals'),table('sources'),table('patent_exclusivity')]);
  const s=index(sources),p=index(summary.products),m=index(summary.molecules);
  el('market-content').innerHTML='<h3>CMS Part D 公共数据</h3>'+rowTable(['期间','产品','范围','总支出 USD','处方数','给药单位','来源'],
    spending.filter(r=>r.kind!=='formulary').sort((a,b)=>b.period.localeCompare(a.period)).slice(0,60).map(r=>
    [escape(r.period),escape(p.get(r.product_id)?.name),escape(r.scope),fmt(r.spending),fmt(r.claims),fmt(r.doses),sourceLink(s.get(r.source_id)?.url)]))+
    '<h3>中国医保目录</h3>'+rowTable(['产品','范围','支付条件','生效','到期','原件'],spending.filter(r=>r.kind==='formulary').map(r=>
      [escape(p.get(r.product_id)?.name),escape(r.scope),escape(r.coverage),escape(r.effective_from),escape(r.effective_to),sourceLink(s.get(r.source_id)?.url)]))+
    '<h3>授权交易</h3>'+rowTable(['公告','分子','区域','首付款','潜在总额','实收','原件'],deals.filter(r=>m.has(r.molecule_id)&&!['oncology','immunology','alzheimers'].includes(m.get(r.molecule_id).topic)).map(r=>
    [escape(r.period),escape(m.get(r.molecule_id)?.name),escape(r.territory),`${fmt(r.upfront_million)} ${escape(r.currency)} 百万`,
    fmt(r.potential_total_million),fmt(r.cash_received_million),sourceLink(s.get(r.source_id)?.url)]))+
    '<h3>专利及监管独占</h3><p class="muted">年份按公司定期报告所列保护类型及地区展示。</p>'+rowTable(['产品','地区','保护类型','到期年','原件'],patents.filter(r=>!['oncology','immunology','alzheimers'].includes(p.get(r.product_id)?.topic)).map(r=>
      [escape(p.get(r.product_id)?.name),escape(r.region),escape(r.type),fmt(r.expiry_year),sourceLink(s.get(r.source_id)?.url)]));
}

readAsset('summary.json').then(summary=>{
  populateSnapshot(summary);
  mountClinical(summary,summary.clinical_trials).catch(error=>displayError('clinical-count',error));
  mountSales(summary).catch(error=>displayError('sales-status',error));
  openLazy('pipeline-open',()=>mountPipeline(summary),'#pipeline');
  openLazy('events-open',()=>mountEvents(summary),'#events');
  openLazy('market-open',()=>mountMarket(summary),'#market');
}).catch(error=>displayError('snapshot-combined-detail',error));

connectEndpointGuide(el('glp-endpoint-guide'),el('glp-endpoint-guide')?.closest('section'),'glp1');
