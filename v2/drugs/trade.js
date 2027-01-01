import {licenseAnalysis} from '../assets/license-analysis.js';
import {el,link,btn,F,D,field,bind,box,details,raw,note,msg,unique,lookup,records,tables,json,fmt,exportCsv,section,q} from './core.js';
import {plot,theme,colors} from '../assets/chart.js';
import {buildIndex,compare,ledger,measures,periods,points,regionOf,scope,select,status,tick} from './trade-model.js';
export {approved} from './trade-model.js';
export const launches=()=>json('launches.json');
function agreements(K,A) {
 const rows=[...A.L.deals,...K.licensing_deals];
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw new Error('交易 ID 重复，请复核主表和关联表');
 return rows;
}
export const deals=(K,A)=>agreements(K,A).map(x=>{
 const {payment_events=[],...terms}=x;
 const acquisition=x.acquisition_million!=null;
 const name=x.program_label||x.title||(x.asset_ids||[x.molecule_id]).join(' / ');
 return {
  交易:x.id,分子:(x.asset_ids||[x.molecule_id]).join('|'),项目:name,日期:x.period,
  授权方:A.company(x.licensor_id),合作方:A.company(x.licensee_id),范围:x.territory,币种:x.currency,
  公告日:x.announced,签约日:x.signed,交易结构:x.deal_type,首付与近期合计:x.upfront_and_near_term_million,
  初始项目潜在上限:x.initial_programs_ceiling_million,扩展后潜在上限:x.expanded_ceiling_million,
  首付百万:x.upfront_million,扩区首付:x.expansion_upfront_million,潜在里程碑合计:x.combined_milestones_million,
  潜在开发:x.development_milestones_million,潜在监管:x.regulatory_milestones_million,潜在商业:x.commercial_milestones_million,
  潜在销售:x.sales_milestones_million,已收款:acquisition?null:x.cash_received_million,已实现里程碑:x.realized_milestones_million,
  股权:x.equity_million??x.equity_announced_million,收购:x.acquisition_million,销售提成:x.royalty,说明:x.note,来源ID:x.source_id,
  收款口径:acquisition?'收购单列':x.cash_basis||(x.cash_received_million!=null?'历史披露，见条款':'未核实完整收款'),
  买方已付:x.payer_paid_million,买方股权公允价值:x.equity_fair_value_million,事件数:payment_events.length, ...Object.fromEntries(Object.entries(terms).map(([k,v])=>[k,Array.isArray(v)?v.join('|'):v]))
 }
});
async function revenues(rows,A){
 const result={},selected=unique(rows.map(r=>r.company_id+'|'+r.currency));
 if(!selected.length)return result;
 const catalog=await json('../catalog/data.json');
 for(const key of selected){
  const [company,currency]=key.split('|'),ticker=A.tickers[company];
  if(!ticker)continue;
  const f=catalog.filter(x=>x.ticker===ticker&&x.metric==='revenue'&&x.basis==='Q'&&x.currency===currency&&x.unit===currency+' 原币');
  if(f.length!==1)continue;
  const data=await json('../catalog/series/'+f[0].topic+'.json');
  result[key]=ledger(data,f[0].id)
 }
 return result
}
export default async function(A){
 const [K,dates]=await Promise.all([tables('product_sales licensing_deals commercial_rights patent_exclusivity utilization_pricing'),launches()]);
 const index=buildIndex(K.product_sales),name=id=>A.productsBy[id]?.name||id;
 const ids=unique([...index.keys(),...A.products.map(x=>x.id)]).sort((a,b)=>Number(index.has(b))-Number(index.has(a))||a.localeCompare(b));
 const options=ids.map(i=>[name(i),i]);
 F.append(link('中国授权与首销依据','?view=china'));
 const view=field('kind','分析',['上市爬坡','销售与同比','交易与权益','准入与专利','情景模拟']);
 const a=field('a','产品 A',options,'mounjaro'),b=field('b','产品 B',[['仅看 A','none'],...options],'zepbound');
 if(!b.value)b.value='none';
 const extras=[],add=btn('＋ 产品',()=>{
  const id=ids.find(id=>!products().includes(id)&&select(index,dates,id,config()).code==='ok')||'none';
  extra(id);run()
 });
 function extra(value){
  const key='extra'+extras.length,x=field(key,'对比产品',[['移除此项','none'],...options],value);
  extras.push(x);F.insertBefore(x.parentNode,add);
  x.addEventListener('input',()=>{
   if(x.value!=='none')return;
   q.delete(x.id);x.parentNode.remove();extras.splice(extras.indexOf(x),1);
   extras.forEach((v,i)=>{q.delete(v.id);v.id='extra'+i})
  })
 }
 F.append(add);
 for(let i=0;i<ids.length&&q.has('extra'+i);i++)extra(q.get('extra'+i));
 const regions=unique(K.product_sales.map(regionOf)).sort();
 const region=field('region','销售区域',regions,'world');
 region.value=regions.includes(q.get('region')?.toLowerCase())?q.get('region').toLowerCase():'world';
 const win=field('period','期间',Object.entries(periods).map(([k,v])=>[v,k]));
 const currency=field('currency','币种',[['原币分图',''],...unique(K.product_sales.map(x=>x.currency)).sort()]);
 const measure=field('measure','展示',measures);
 const config=()=>({region:region.value,window:win.value,currency:currency.value,launch:view.value==='上市爬坡'});
 const products=()=>unique([a.value,b.value,...extras.map(x=>x.value)].filter(x=>x!=='none'));
 const src={...lookup(await records('sources',unique(Object.values(K).flat().map(r=>r.source_id)))),...A.L.evidence};
 const ref=r=>src[r.source_id]?link('原始证据 ↗',src[r.source_id].url):'待核';
 F.classList.add('trade-controls');
 const reset=()=>{view.value='销售与同比';region.value='world';win.value='quarter';currency.value='';measure.value=measures[0];run()};
 view.addEventListener('input',()=>{
  if(view.value==='上市爬坡'){win.value='quarter';if(!['us','world'].includes(region.value))region.value='world'}
 });
 function annotate(selected,o){
  for(const x of [a,b,...extras])for(const opt of x.options){
   const id=opt.value;
   if(id==='none')continue;
   const rows=index.get(id)?.sales||[],qs=rows.filter(r=>r.window==='quarter'),range=qs.length?qs:rows;
   const span=range.length?' · '+range[0].period+'–'+range.at(-1).period:'';
   const info=dates[id]?.us?'美国 '+dates[id].us:'美国待核';
   const count=select(index,dates,id,o).rows.length;
   opt.textContent=name(id)+' · '+info+' · '+rows.length+' 条'+span+' · 当前 '+count;
   if(x.value===id)x.title=opt.textContent
  }
  for(const [input,key] of [[region,'region'],[win,'window'],[currency,'currency']]){
   for(const option of input.options){
    const v=option.value,filter={...o,[key]:v};
    const available=selected.filter(id=>select(index,dates,id,filter).rows.length).length;
    const label=input===win?periods[v]:v||'原币分图';
    option.disabled=o.launch&&(input===win&&v!=='quarter'||input===region&&!['world','us'].includes(v));
    option.textContent=label+' · '+(option.disabled?'限自然期':available+'/'+selected.length)
   }
  }
 }
 let version=0;
 const run=bind(async()=>{
  const token=++version,kind=view.value,o=config(),launch=o.launch,scenario=kind==='情景模拟',sales=launch||kind==='销售与同比';
  const selected=scenario?[a.value]:products();
  const all=selected.flatMap(id=>index.get(id)?.all||[]),rawRows=scope(all,o);
  D.replaceChildren();msg('原币百万 · 单独列示授权与销售 · 无自动换汇');
  for(const x of [a,b,...extras,region,win,measure,currency])x.parentNode.hidden=kind==='交易与权益'||kind==='准入与专利'&&![a,b,...extras].includes(x)||scenario&&![a,region,win,currency].includes(x);
  b.options[0].textContent=extras.length?'不选 B':'仅看 A';
  add.hidden=!sales;add.disabled=extras.length>=ids.length-2;
  if(sales||scenario)annotate(selected,o);
  if(kind==='交易与权益'){
   const list=agreements(K,A),data=deals(K,A);
   const events=list.flatMap(r=>(r.payment_events||[]).map(e=>({项目:r.program_label,...e})));
   D.append(note('协议按 ID 计一次，金额均为原币百万。潜在里程碑、扩展上限和首付可能重叠。收购单列，历史收款可能含研发补偿。空白表示未核实。'),
    btn('交易 CSV',()=>exportCsv('deals.csv',data.map(x=>({...x,原文:src[x.来源ID]?.url})))),
    btn('付款事件 CSV',()=>exportCsv('payments.csv',events)));
   licenseAnalysis(D,A.L.license_analysis);
   const payer=data.filter(x=>x.payer_paid_million!=null);
   D.append(note('以下均为百万美元。双方核实同一笔只记一次。买方列仅含明确支付凭据，可能只覆盖部分事件。IDEAYA 的 2 为里程碑，卖方列的 75 为首付，均为百万美元。卖方确认收款与买方已付分别展示，股权、应计和费用不参与现金加总。'));
   section('对手方核验','项目 买方已付 卖方已核收款 合同股权 买方股权估值 付款条件 原文',payer.map(x=>[
    x.项目,x.payer_paid_million,x.cash_received_million,x.equity_million,x.equity_fair_value_million,x.note,link('SEC',x.counterparty_url)]));
   for(const d of data.filter(x=>x.note3_url)){
    D.append(box(el('b','联邦制药 · 2026 上半年收入拆解'),
     el('p',`合并收入同比 ${d.reported_growth_pct.toFixed(1)}%。扣除两期许可费后，对外收入 ${(d.ex_license_current_cny_k/1e5).toFixed(3)} 亿元，上年同期 ${(d.ex_license_prior_cny_k/1e5).toFixed(3)} 亿元，同比 ${d.ex_license_growth_pct.toFixed(2)}%。许可费减少占合并收入降幅的 ${d.license_decline_share_pct.toFixed(1)}%。各业务和利润率仍需分别核查。`),
     el('small','按人民币千元计算，许可费减少额除以合并收入减少额。7 月收款对应上半年已确认收入，不重复计入下半年。'),
     link('中报附注 3 · PDF 第 13 页',d.note3_url)));
   }
   section('付款与会计处理','项目 事项 日期或期间 币种 卖方收款 买方已付 买方应计 买方IPRD 许可收入 合同负债 口径 依据',events.map(x=>[
    x.项目,x.event_type,x.event_date||x.payment_month||x.payment_period||x.accounting_period||x.payer_expense_period||x.as_of||(x.paid_by?'截至 '+x.paid_by:x.due_year?'应付 '+x.due_year:'日期未披露'),x.currency,x.net_cash_received??x.received_amount,x.payer_paid,x.payer_accrued,x.payer_iprd,
    x.revenue_qualifier?x.revenue_qualifier+x.revenue_recognized:x.revenue_recognized,x.contract_liability,box(el('span',x.payment_status),el('small',x.source_excerpt),raw(x)),link('凭证 · '+x.source_page,x.source_url)]));
   section('协议与条款 · 原币百万','项目 双方 区域 首付（含约定股权） 扩区 潜在里程碑合计 收款 股权 条款与提成 依据',data.map((x,i)=>[
    box(el('b',x.项目),el('small',x.日期+' · '+x.币种),...unique(list[i].asset_ids||[list[i].molecule_id]).map(A.drug)),
    x.授权方+' → '+x.合作方,x.范围,x.首付百万,x.扩区首付,x.潜在里程碑合计,box(el('span',fmt(x.已收款)),el('small',x.收款口径)),x.股权,
    box(el('span',[x.说明,x.销售提成,x.asset_scope,x.obligation,x.receipt_reconciliation].filter(Boolean).join(' · ')),raw(list[i])),ref(list[i])]));
   section('直接披露权益及报告角色','分子 公司 地区 类型 生效或交割 原文',[...A.L.rights,...K.commercial_rights].map(x=>[A.drug(x.molecule_id),A.company(x.company_id),x.territory||x.region,x.role||x.scope,x.effective_from,ref(x)]));return
  }
  if(kind==='准入与专利'){
   section('专利与独占','产品 区域 年份 类型 范围 依据',K.patent_exclusivity.filter(x=>selected.includes(x.product_id)).map(x=>[x.product_id,x.region,x.expiry_year,x.type,x.note,ref(x)]));
   section('CMS 支付与利用','品牌 年 申报 受益人 支出 口径 证据',K.utilization_pricing.filter(x=>selected.includes(x.product_id)).map(x=>[x.brand,x.period,x.claims,x.beneficiaries,x.spending,x.scope,ref(x)]));
   D.append(box(link('生物类似药竞争','../biosimilars/'),link('医保支付','../medical-insurance/'),...selected.map(x=>A.drug(A.productsBy[x].molecule_id))));return
  }
  const graph=el('div','','graph65');
  if(kind==='情景模拟'){
   const result=select(index,dates,a.value,o),last=result.rows.at(-1);
   if(unique(result.rows.map(r=>r.currency)).length>1){msg('请选择单一基期币种');return}
   if(!last){msg(name(a.value)+' · '+result.reason);return}
   const host=el('div','','row'),g=el('input');g.type='number';g.min=-100;g.max=500;g.value='0';g.setAttribute('aria-label','假设增速');host.append('每期增长假设 %',g);
   D.append(note('情景 · 以 '+last.period+' 的 '+last.million+' 百万 '+last.currency+' 为基期。假设仅在当前页面计算，不进入公开链接或历史库。'),host,graph);
   g.oninput=()=>{if(!g.value||!g.checkValidity()){graph.replaceChildren();msg('请输入 −100 至 500 的数值');return}msg('用户假设 · '+g.value+'%');plot(graph,[{x:['基期','+1','+2','+3','+4'],y:[0,1,2,3,4].map(n=>last.million*(1+Number(g.value)/100)**n),name:'情景',mode:'lines+markers'}],theme(last.currency+' 百万','独立情景 · 非实际销售'))};g.oninput();return
  }
  const items=selected.map(id=>select(index,dates,id,o));
  let ledgers={},unavailable=false;
  if(o.region==='world'&&o.window==='quarter'){
   try{ledgers=await revenues(items.flatMap(x=>x.rows),A)}catch{unavailable=true}
  }
  if(token!==version)return;
  const results=compare(items,o,ledgers),metric=measure.value;
  const notes=[];
  for(const opt of measure.options){
   const n=results.filter(item=>status(item,opt.value)[0]==='ok').length;
   opt.disabled=!n;opt.textContent=opt.value+(n?' · '+n+'/'+selected.length:' · 不适用');
   if(!n&&[measures[3],measures[4]].includes(opt.value)){
    const item=results.find(x=>x.rows.length);
    if(item)notes.push(opt.value+' · '+status(item,opt.value)[1])
   }
  }
  const pack=[],charts=new Map(),warnings=[];
  if(unavailable)warnings.push('公司收入底表加载失败，请重试。产品销售仍可查看。');
  for(const [j,item] of results.entries()){
   const id=item.id,date=dates[id],[code,reason]=status(item,metric);
   if(code!=='ok')warnings.push(name(id)+' · '+reason);
   for(const r of item.rows){
    const t=r.r;
    pack.push({品牌:id,期间:t.period,美国上市依据:date?.source,起点:date?.us,全球首发:date?.global_first,财报首销:date?.first_report,
     区域:t.region,披露方:A.company(t.company_id),币种:t.currency,...Object.fromEntries(measures.map(k=>[k,r[k]])),
     同比状态:r.state,披露同比:t.reported_yoy,披露CER:t.cer_yoy,公司收入百万:r.revenue,公司证据:r.proof,两产品合计:r.total,另一产品来源:src[r.other?.source_id]?.url,
     横轴:launch?'Q'+r.x:t.period,范围:t.geo_scope||t.scope,来源:src[t.source_id]?.url,同比基期百万:r.prev?.million,原披露基期百万:r.prev?.original,基期类型:r.baseKind,基期定位:r.prev?.locator,基期来源:r.prev?.source||src[r.prev?.source_id]?.url,重列原件哈希:r.prev?.sha256,定位:t.locator,序列:t.id})
   }
   for(const c of unique(item.rows.map(x=>x.r.currency))){
    const rows=item.rows.filter(x=>x.r.currency===c);
    if(!rows.some(x=>Number.isFinite(x[metric])))continue;
    if(!charts.has(c))charts.set(c,[]);
    charts.get(c).push({...points(rows,o,metric),name:name(id),mode:'lines+markers',connectgaps:false,
      line:{color:colors[j%colors.length]},hovertemplate:'%{customdata} · %{y:,.2f}<extra>%{fullData.name}</extra>'})
   }
  }
  const count=pack.filter(x=>Number.isFinite(x[metric])).length;
  msg(count+' 个有效值 · '+(rawRows.length-pack.length)+' 条未纳入 · 原币百万 · 当期按披露，空白不插值');
  if(pack.some(x=>['derived','restated'].includes(x.基期类型)))D.append(note('诺和诺德 2025 年起加拿大归入国际业务。同比基期采用官方重列，半年和九个月累计由重列季度加总。历史销售额保留原披露，详见 CSV。'));
  if(warnings.length){
   D.append(note(warnings.join('。 ')));
   if(launch||!count)D.append(btn('切换至自然季度销售比较（全球 · 原币）',reset))
  }
  if(launch&&pack.length){
   const aligned=results.filter(x=>x.rows.length).map(x=>name(x.id)+' '+x.start+(x.rows[0].x?'（首条在 Q'+x.rows[0].x+'）':''));
   D.append(el('p','美国上市季 Q0 可能不完整 · '+aligned.join(' / ')+' · '+(o.region==='world'?'全球':'美国')+'销售','muted'))
  }
  if(charts.size>1)D.append(note('币种不同，按原币分别绘制，未换汇。'));
  if(metric===measures[3])D.append(note('按同一自然期两产品销售合计计算，分母需为正。各自上市后的同一季度序号可能对应不同自然期。'));
  for(const [c,traces] of charts){
   const host=el('div','','graph65');D.append(host);
   const layout=theme(metric.includes('%')?'%':c+' 百万',view.value+' · '+metric+' · '+c);
   layout.legend={orientation:'h',y:1.02,yanchor:'bottom',x:0};
   layout.title.x=0.5;layout.title.y=.98;layout.margin.t=85;
   const xs=traces.flatMap(t=>t.x),lo=Math.min(...xs),hi=Math.max(...xs),ticks=[];
   const step=Math.max(1,Math.ceil((hi-lo)/(innerWidth<600?6:14)));
   for(let k=lo;k<=hi;k+=step)ticks.push(k);
   layout.xaxis={...layout.xaxis,type:'linear',range:[lo-.35,hi+.35],tickmode:'array',tickvals:ticks,ticktext:ticks.map(n=>tick(n,o)),tickangle:-40};
   await plot(host,traces,layout);
   if(version!==token)return
  }
  if(pack.length)D.append(btn('销售底表 CSV',()=>exportCsv('sales.csv',pack)));
  if(launch&&pack.length&&!warnings.length)D.append(btn('查看自然季度（含美国上市前）',()=>{view.value='销售与同比';run()}));
  if(notes.length)D.append(el('p',notes.join('。 '),'muted'));
  D.append(el('p','NM 表示基期非正或当期为负，保留绝对增量。两产品结构仅比较所选两项，有负净额时不计算。同比使用同一产品、披露方、地区、期间类型和币种的上年同期。公司贡献仅使用有合并收入凭据的全球单季度。','muted'));
  const evidence=selected.map(id=>{
   const r=dates[id];
   if(!r?.us)return [name(id),r?.reason||'待核','待核','待核','—'];
   return [name(id),link(r.date+' · '+r.us,r.source),r.global_first?link(r.market+' · '+r.global_first,r.global_source):'待核',
    r.first_report?link(r.first_report,r.report_source):'待核',box(r.scope||'—',raw(r))]
  });
  section('上市与报告口径','产品 美国上市 全球首发 财报首销 范围及依据',evidence);
  section('原始披露','品牌 时间 对齐 区域 币种 百万 同比% 增量 两产品结构% 收入占比% 证据',pack.map(x=>[x.品牌,x.期间,x.横轴,x.区域,x.币种,x.销售额,x.同比状态==='可比'?fmt(x['同比 %']):x.同比状态,fmt(x.同比增量),fmt(x['两产品结构 %']),fmt(x['公司收入贡献 %']),box(link('财报',x.来源),raw(x))]));
  D.append(details('核对全部所选记录 · 含未纳入项',...rawRows.map(x=>raw(x))))
 });
 run()
}
