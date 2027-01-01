import {reviewed,panel} from './review.js';
import {$,el,link,btn,box,details,raw,go,q,F,D,field,bind,norm,h,note,msg,unique,table,section,records,tables,sources,json,download} from './core.js';
import {star,calendarRows} from './events.js';
const priority=['ivonescimab','cadonilimab','semaglutide','tirzepatide','dupilumab','lecanemab','donanemab'];
export default async function(A){
 const m=q.get('m'),molecule=A.moleculesBy[m],idx=A.drugs[m],search=field('q','分子、品牌、研发代号、公司或靶点',null);
 const card=id=>{
  const a=A.moleculesBy[id],x=A.drugs[id],c=el('article');
  c.append(el('span',A.company(a.company_id)+'　·　'+a.topic,'tag'),el('h3'),el('p',[...x.aliases,...a.aliases,...x.brands.map(k=>A.productsBy[k].name)].filter(Boolean).slice(0,7).join(' · ')),el('strong',x.targets.map(t=>A.targetsBy[t].name).join(' × ')||a.mechanism),el('p',(x.trials.length+(x.supplement?.length||0))+' 个关联试验　'+x.brands.length+' 个产品'));
  c.querySelector('h3').append(A.drug(id));return c
 };
 const list=unique([...priority,...Object.keys(A.drugs)]);
 function render(){
  const ids=list.filter(id=>A.matches(id,search.value));D.replaceChildren();msg(ids.length?ids.length+' 个分子 · 关联试验含对照组，不能据此判定自研管线。':'没有匹配分子，请调整关键词。');
  const grid=el('div','','grid65');D.append(grid);
  let n=0;const more=btn('继续显示',append);function append(){grid.append(...ids.slice(n,n+24).map(card));n+=24;if(n>=ids.length)more.remove()}
  D.append(more);append()
 }
 if(m&&!molecule){msg('当前分子未在名录中，请按名称重新查找。');D.append(go('返回分子中心','drug'));return}
 if(!molecule){
  const show=el('input');show.type='checkbox';const l=el('label','本机关注');l.append(show);F.after(l);
  bind(()=>{render();if(show.checked){let fav=[];try{fav=JSON.parse(localStorage.getItem('follow65')||'[]')}catch{}
   const filtered=list.filter(id=>fav.includes(id)&&A.matches(id,search.value));const grid=el('div','','grid65');grid.append(...filtered.map(card));D.replaceChildren(grid);msg('关注分子 · '+filtered.length)
  }})();show.onchange=()=>F.dispatchEvent(new Event('input'));return
 }
 search.onchange=()=>location.href='?view=drug&q='+encodeURIComponent(search.value);
 F.append(star(m),go('结果与缺口','depth',{m}),go('催化剂','events',{m}),go('全部分子','drug'),go('临床证据','clinical',{m,i:A.indicationsBy[({semaglutide:'obesity',tirzepatide:'obesity',dupilumab:'ad'})[m]||idx.diseases[0]]?.disease_id||'nsclc',mode:'matrix'}));$('title').textContent=molecule.name+'　'+(idx.aliases[0]||molecule.aliases.find(a=>/[一-龥]/.test(a))||'');
 const topic={oncology:'beyond-pd1',glp1:'glp1',immunology:'immunology',alzheimers:'alzheimers'}[molecule.topic];
 D.append(note([molecule.mechanism,...unique([...idx.aliases,...molecule.aliases]),...(molecule.routes||[molecule.route])].join(' · ')),box(...idx.targets.map(A.target),link('原始专题 ↗','../innovative-drugs/'+topic+'/'),link('全站关联','../search/?entity=药物:'+m),...idx.companies.filter(k=>A.tickers[k]).map(k=>link(A.company(k),'../companies/?ticker='+A.tickers[k]))));
 const [trials,T,edges]=await Promise.all([records('trials',idx.trials),tables('commercial_rights licensing_deals regulatory_events patent_exclusivity utilization_pricing catalysts adc_properties trial_comparisons treatment_settings clinical_china_evidence'),json('arm-links.json')]);
 const supplements=await Promise.all((idx.supplement||[]).map(id=>json(id+'.json')));
 const armLinks=edges.filter(x=>x.m===m);
 const mine=x=>x.molecule_id===m||x.asset_ids?.includes(m)||x.molecule_ids?.includes(m)||idx.brands.includes(x.product_id);
 const registry=await json('registry.json');
 const rights=T.commercial_rights.concat(A.L.rights).filter(mine),deals=T.licensing_deals.concat(A.L.deals).filter(mine),reg=T.regulatory_events.filter(mine),pat=T.patent_exclusivity.filter(mine),cms=T.utilization_pricing.filter(mine),cat=calendarRows(T.catalysts,trials,edges,registry.asof).filter(x=>x.members.includes(m)),china=T.clinical_china_evidence.filter(mine),adc=T.adc_properties.filter(mine);
 const access=(A.L.cn_access_products||[]).some(id=>idx.brands.includes(id))
   ?await tables('commercial_events reimbursement'):{commercial_events:[],reimbursement:[]};
 const arrivals=access.commercial_events.filter(mine);
 const coverage=access.reimbursement.filter(mine).sort((a,b)=>b.version-a.version||a.clause-b.clause);
 const all={arrivals,coverage,molecule,idx,armLinks,rights,deals,reg,pat,cms,cat,china,adc,trials};
 const supporting=[...reg.flatMap(x=>x.support_ids||[]),...coverage.map(x=>x.notice_source_id)];
 const rows=Object.values(all).flat().concat(supporting.map(source_id=>({source_id})),armLinks.map(x=>({source_id:x.source}))),ref=await sources(rows,A.L);
 F.append(btn('证据 JSON',async()=>download(m+'-evidence.json',JSON.stringify({...all,versions:await Promise.all((idx.versions||[]).map(id=>json(id+'.json'))),sources:[...await records('sources',unique(rows.map(x=>x.source_id))),...Object.values(A.L.evidence)]},null,2),'application/json')));
 msg('名录关联公司 · '+A.company(molecule.company_id)+'　｜　'+(trials.length+supplements.length)+' 个关联试验　｜　'+reg.length+' 条监管动作');
 D.append(box(...idx.diseases.map(A.disease)));
 if(idx.versions?.length)D.append(box(go('已核对的试验版本 · '+idx.versions.length,'depth',{m}),...idx.versions.map(k=>link(k,'https://clinicaltrials.gov/study/'+k+'?tab=results'))));
 if(idx.versions?.length){
  const slot=el('div');D.append(slot);
  reviewed().then(index=>slot.append(panel(idx.versions.map(k=>index[k]).filter(Boolean)))).catch(()=>slot.textContent='复核版本暂不可用');
 }
 if(A.combinations[m])D.append(note('固定组合 · 保留独立产品标识，不能拆成成分单药结果。'),box(...A.combinations[m].map(A.drug)));
 for(const [id,members]of Object.entries(A.combinations))if(members.includes(m))D.append(box(el('small','另见组合'),A.drug(id)));
 section('品牌及制剂','产品ID 商品名 剂型',idx.brands.map(id=>{let p=A.productsBy[id];return[id,p.name,p.form]}));
 if(arrivals.length||coverage.length){
  const cite=(x,extra=[])=>box(ref(x),...(extra.length?[details('其他依据',...extra.map(source_id=>ref({source_id})))]:[]));
  const actions={initial:'首次批准',indication_expansion:'适应症批准',priority_review:'优先审评',application_accepted:'已受理',first_commercial_arrival:'商业到货'};
  const dateCell=value=>{const node=el('span',value);node.style.whiteSpace='nowrap';return node};
  const timeline=[...reg.filter(x=>x.region==='CN'),...arrivals].sort((a,b)=>a.period.localeCompare(b.period));
  section('中国批准、审评与到货','日期 节点 适用范围 企业公告 证据',timeline.map(x=>[
   dateCell(x.period),actions[x.action_kind]||x.action_kind,x.scope,dateCell(x.announcement_date||(x.date_basis==='公司公告日'?x.period:'—')),
   cite(x,x.support_ids)]));
  section('中国基本医保 · 按目录版本','目录 适用范围 纳入类型 全国生效 协议期末 支付标准 依据',coverage.map(x=>[
   x.version+' 年第 '+x.item_number+' 项',x.original_text,x.category+' · '+x.inclusion_type,dateCell(x.effective_from),dateCell(x.agreement_end),
   x.payment_standard??'＊ 未公开',cite(x,[x.notice_source_id])]));
  if(coverage.some(x=>x.version===2026))D.append(note('2026 版未列一线 TNBC。HR+/HER2− 须经过内分泌治疗且晚期至少一线化疗。协议期末不代表退出医保。'));
 }
 if(adc.length)section('ADC','抗体 连接子 载荷 DAR 来源',adc.map(x=>[x.antibody,x.linker,x.payload,x.dar,ref(x)]));
 section('地区权益与报告角色','公司 区域 权利或报告口径 生效或交割 依据',rights.map(x=>[A.company(x.company_id),x.territory||x.region,x.scope||x.role,x.effective_from,ref(x)]));
 section('合作与交易','时间 双方 地域 内容 原文',deals.map(x=>[x.period,[x.licensor_id,x.licensee_id].map(A.company).join(' → '),x.territory,raw(x),ref(x)]));
 const lazy=btn('展开临床结果、安全性与产品销售',async()=>{
  lazy.disabled=true;
  try{
   const [allArms,comp,compounds]=await Promise.all(['trial_arms','trial_comparisons','regimen_components'].map(k=>records(k)));
   const arms=allArms.filter(a=>a.molecule_id===m||compounds.some(c=>c.regimen_id===a.regimen_id&&c.molecule_id===m));
   const armIds=arms.map(a=>a.id).concat(m==='talquetamab'?allArms.filter(a=>a.trial_id==='NCT05455320'&&a.role==='control').map(a=>a.id):[]),cx=comp.filter(c=>armIds.includes(c.experimental_arm_id)||armIds.includes(c.control_arm_id));
   const [results,hr,sales]=await Promise.all(['trial_results','survival_analyses','product_sales'].map(k=>records(k)));
   const data=results.filter(r=>armIds.includes(r.arm_id)),an=hr.filter(r=>cx.some(c=>c.id===r.comparison_id)),sal=sales.filter(r=>idx.brands.includes(r.product_id)).sort((a,b)=>b.period.localeCompare(a.period));
   const evidence=await sources([...data,...an,...sal],A.L);
   const list=(header,rows)=>rows.length?table(header.split(' '),rows):el('p','暂无同口径记录');
   lazy.replaceWith(note('按试验组逐条列出。HR 方向为试验原文实验组相对对照组，分子可能为对照或组合成分。销售分地区、报告方及期间，不合计。'),
    list('试验组 终点 人群 周数 结果 版本 证据',data.map(x=>[x.arm_id,x.metric,[x.group,x.analysis,x.analysis_n?'n='+x.analysis_n:null].filter(Boolean).join(' · '),x.week,x.value==null?x.value_status:x.value+' '+x.unit,raw(x),evidence(x)])),
    list('生存分析 HR 阶段 口径 证据',an.map(x=>[x.id,x.hr,x.analysis_stage,raw(x),evidence(x)])),
    list('期间 品牌 区域 报告方 百万 口径 依据',sal.map(x=>[x.period,x.product_id,x.region,A.company(x.company_id),x.million+' '+x.currency,raw(x),evidence(x)])))
  }catch(e){lazy.disabled=false;lazy.textContent='加载失败，重试'}
 });
 D.append(h('研究明细'),box(lazy,go('交易与权益','trade',{kind:'交易与权益'})));
 if(idx.brands.length)D.append(box(...idx.brands.map(a=>go(a+' 销售','trade',{kind:'销售与同比',a,b:''}))));
 const scenes=new Map(T.treatment_settings.map(x=>[x.id,x]));
 section('临床试验与人群','登记与名称 阶段 状态 人群及场景 版本 来源',trials.map(t=>{
  const roles=armLinks.filter(x=>x.trial===t.id);
  const x=tx=>[tx.name,tx.line,tx.histology,tx.biomarker,tx.prior_therapy].filter(Boolean).join(' · ');
  return [box(el('b',t.oncology_name||t.short_name||t.id),el('small',t.registry_ids.join(' / ')),roles.length?details(unique(roles.map(x=>x.role+(x.choice?' · '+x.choice:''))).join(' / '),raw(roles)):el('small','登记关联')),t.phases.join(' '),t.status,T.trial_comparisons.filter(c=>c.trial_id===t.id).map(c=>x(scenes.get(c.setting_id)||{})).join(' / ')||t.conditions?.join(' · ')||t.title,raw(t),ref(t)]
 }).concat(supplements.map(x=>[el('b',x.nct),x.phases.join(' '),x.status,x.study,go('结果与版本','depth',{m}),link('登记',x.url)])));
 section('监管动作与标签','日期 地区 动作 范围 原始字段 证据',reg.filter(x=>x.region!=='CN'||(!arrivals.length&&!coverage.length)).map(x=>[x.period,x.region,x.action_kind,x.scope,raw(x),ref(x)]));
 if(china.length)section('中国开发证据','状态 定位 来源',china.map(x=>[x.status,x.locator,ref(x)]));
 section('专利及独占期','地区 类型 年份 限定 证据',pat.map(x=>[x.region,x.type,x.expiry_year,x.note,ref(x)]));
 section('支付与利用','品牌 期间 范围 详情 证据',cms.map(x=>[x.brand,x.period,x.scope,raw(x),ref(x)]));
 section('催化剂与登记预计日期','试验 时间或区间 事件口径 证据',cat.map(x=>[go(x.trial_id,'events',{id:x.id}),x.date_basis.includes('1H27')?'2027 H1':(x.date_relation==='no_later_than'?'不晚于 ':'')+x.period,x.label||'登记预计主要完成 · 非读出',ref(x)]));
 for(const [key,label] of [['targets','同靶点关联'],['diseases','同适应症登记关联']]){
  const ids=list.filter(k=>k!==m&&A.drugs[k][key].some(t=>idx[key].includes(t)));
  D.append(details(label+' · '+ids.length,box(...ids.map(A.drug))))
 }
 if(idx.bio){const item=(await json('../biosimilars/data/market-research.json')).indexes[m];D.append(h('生物类似药参照'),note(item.scope),link('查看原研与类似药价格指数','../biosimilars/'))}
 D.append(el('p','登记包含联合与对照药物。仅凭登记不能判定疗效、适应症获批或权益范围。名录公司未必为原研。'));
}
