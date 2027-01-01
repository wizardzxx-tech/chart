import {licenseAnalysis} from '../assets/license-analysis.js';
import {exportCsv,download} from '../assets/research-export.js';
import {basket} from '../assets/basket.js';
import {$,el,btn,link,norm,table,json,readJSON,fail} from '../assets/workspace.js';
import {loadSeries,periodKey,exportRows} from '../assets/research-series.js';
import {theme,line,plot} from '../assets/chart.js';
const param=new URLSearchParams(location.search), ticker=param.get('ticker')||'300760.SZ';
const topics={pharmacy:'零售药房',vaccines:'疫苗','blood-products':'血制品',api:'原料药','medical-devices':'医疗器械',insulin:'胰岛素',biosimilars:'生物类似药',ophthalmology:'眼科',ivd:'体外诊断',icl:'第三方检验'};
const measures={revenue:'营业收入',net_profit:'净利润',growth:'收入同比',accel:'收入增速较上季变化',profitGrowth:'净利润同比',gross_margin:'毛利率',net:'净利率',selling:'销售费用率',admin:'管理费用率',sga:'销售与管理合并费用率',rd:'研发费用率',operating_cash_flow:'经营现金流',fcf:'自由现金流',dso:'应收周转天数',dpo:'应付周转天数',dio:'存货周转天数',ccc:'现金转换周期'};
const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
const unit=k=>['dso','dpo','dio','ccc'].includes(k)?'天':k==='accel'?'百分点':['revenue','net_profit','operating_cash_flow','fcf'].includes(k)?'原币':'%';
function values(history,basis){
 const rows={};
 for(const r of history){
   const x=r[basis]||{},d=r.period;
   const prev=rows[(+d.slice(0,4)-1)+d.slice(4)];
   const growth=k=>prev?.[k]>0&&x[k]!=null?100*(x[k]/prev[k]-1):null;
   const row=rows[d]={...x,source:r.filing.document_url||r.source,currency:r.currency,accounting:r.filing.accounting,
    growth:growth('revenue'),profitGrowth:growth('net_profit'),net:x.revenue>0&&x.net_profit!=null?100*x.net_profit/x.revenue:null,
    gross_margin:x.gross_margin==null?null:x.gross_margin*100,
    fcf:x.capex!=null&&x.operating_cash_flow!=null?x.operating_cash_flow-x.capex:null};
   for(const k of ['selling','admin','rd','sga'])row[k]=x.expenses?.[k]==null?null:100*x.expenses[k];
   const quarter=Number(d.slice(5,7))/3,prior=rows[quarter===1?(+d.slice(0,4)-1)+'-12-31':d.slice(0,4)+['','','-03-31','-06-30','-09-30'][quarter]];
   row.accel=row.growth!=null&&prior?.growth!=null?row.growth-prior.growth:null;
 }
 return rows
}
function disclosure(host,title,body){
 const d=el('details');d.append(el('summary',title),body);host.append(d)
}
const dataset=id=>json('data/'+id+'.json');
async function start(){
 const companies=await json('../search/companies.json'),by=new Map(companies.map(c=>[c.ticker,c])),c=by.get(ticker);
 function options(){
  const q=norm($('lookup').value),matches=companies.filter(x=>[x.name,x.ticker,...x.aliases].some(s=>norm(s).includes(q)));
  $('company').replaceChildren(new Option(matches.length?'请选择公司':'暂无匹配公司',''),...matches.map(x=>new Option(x.name+' · '+x.ticker,x.ticker)));
  if(!q)$('company').value=ticker
 }
 $('lookup').oninput=options;options();
 $('company').onchange=()=>{if($('company').value)location.search='?ticker='+$('company').value};
 $('lookup').onkeydown=e=>{if(e.key==='Enter'&&$('company').options.length>1)location.search='?ticker='+$('company').options[1].value};
 if(!c){$('note').textContent='名录中没有此代码，请重新选择。';return}
 document.title=c.name+' · 公司研究';document.querySelector('h1').textContent=c.name+' · '+ticker;
 const data=await dataset(ticker),last=data.history.at(-1);
 $('note').textContent=c.topics.map(x=>topics[x]||x).join(' / ')+'　'+(last?'合并报表截至 '+last.period+' · '+last.currency+' · '+data.history.length+' 期':'暂无标准财务序列，保留专题和公告入口。');
 const paths=[...new Set(c.topics.map(x=>['ivd','icl'].includes(x)?'ivd-icl':x))];
 for(const t of paths)$('links').append(link((topics[t]||'IVD / ICL')+'专题','../'+t+'/'));
 $('links').append(link('关联分子','../drugs/?view=drug&q='+encodeURIComponent(ticker)));
 const model=c.topics.find(t=>['ivd','icl','blood-products','ophthalmology','pharmacy','medical-devices'].includes(t));
 if(model)$('links').append(link('行业驱动模型','../models/?model='+model));
 $('links').append(link('经营指标矩阵','../metrics/?ticker='+ticker),link('披露入口 ↗',c.disclosure_url),link('行业总览','../dashboard/'),link('数据目录','../catalog/?q='+encodeURIComponent(c.name)));
 if(last){
  $('financial').hidden=false;
  const coverage=await json('coverage.json');
  const choices=companies.filter(x=>x.ticker!==ticker&&coverage[x.ticker].history&&x.topics.some(t=>c.topics.includes(t)));
  const ids=[ticker,...new Set((param.get('peers')||'').split(',').filter(k=>choices.some(x=>x.ticker===k)))].slice(0,6);
  for(const [k,v] of Object.entries(measures))$('metric').add(new Option(v,k));
  if(Object.hasOwn(measures,param.get('metric')))$('metric').value=param.get('metric');
  if(param.get('basis')==='ttm')$('basis').value='ttm';
  let seq=0;
  async function draw(){
   const tag=++seq,k=$('metric').value,basis=$('basis').value;
   const all=await Promise.all(ids.map(dataset));if(tag!==seq)return;
   const series=all.map(d=>values(d.history,basis)),dates=[...new Set(series.flatMap(x=>Object.keys(x)))].sort();
   const cash=unit(k)==='原币',mixed=cash&&new Set(all.flatMap(d=>d.history.map(x=>x.currency))).size>1;
   const u=cash?last.currency+' 百万':unit(k);
   $('peer').replaceChildren(new Option('选择同行',''),...choices.filter(x=>!ids.includes(x.ticker)).map(x=>new Option(x.name,x.ticker)));
   $('peer').disabled=ids.length>=6||$('peer').options.length===1;
   $('peers').replaceChildren(...ids.slice(1).map(id=>btn(by.get(id).name+' ×',()=>{ids.splice(ids.indexOf(id),1);refresh()})));
   const url=new URL(location);url.search=new URLSearchParams({ticker,metric:k,basis,peers:ids.slice(1).join(',')});history.replaceState(null,'',url);
   if(dates.length&&dates.every(d=>/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(d))){
    const end=dates.at(-1);
    for(let y=+dates[0].slice(0,4);y<=+end.slice(0,4);y++)for(const day of ['03-31','06-30','09-30','12-31']){
     const t=y+'-'+day;if(t>dates[0]&&t<end&&!dates.includes(t))dates.push(t)
    }
    dates.sort()
   }
   const traces=series.map((rs,i)=>line(by.get(ids[i]).name,dates,dates.map(d=>Number.isFinite(rs[d]?.[k])?rs[d][k]/(cash?1e6:1):null),i));
   const empty=!traces.some(t=>t.y.some(Number.isFinite));$('trend').hidden=mixed||empty;
   $('notice').textContent=mixed?'币种不同，暂停金额比较。':empty?'该口径暂无可用值。':'合并口径 · '+u+'。同比仅使用正的上年同期基数。空白表示缺失。';
   if(!mixed&&!empty)await plot($('trend'),traces,theme(u,measures[k]));
   if(tag!==seq)return;
   const metricLabel={revenue:'营业收入',net_profit:'归母净利润',gross_margin:'毛利率',operating_cash_flow:'经营现金流',ccc:'CCC',dso:'DSO',dio:'DIO',dpo:'DPO'}[k];
   const picks=all.map(d=>d.series.find(x=>x.kind==='series'&&x.title===metricLabel+' · '+(basis==='quarter'?'单季度':'TTM 方法 C')));
   if(picks.every(Boolean))$('notice').append(' ',link('在工作台比较这组序列','../explorer/?ids='+picks.map(x=>x.id).join(',')));
   const raw=[];
   dates.slice().reverse().forEach(d=>series.forEach((rs,i)=>{
     const r=rs[d];if(r)raw.push([by.get(ids[i]).name,d,r.currency,fmt(r[k]),fmt(r.revenue),fmt(r.net_profit),fmt(r.growth),fmt(r.accel),fmt(r.profitGrowth),r.accounting,link('原始披露 ↗',r.source)])
   }));
   $('raw').replaceChildren(el('small','底表金额为原币。增速变化按相邻季末收入同比相减。自由现金流为经营现金流减资本开支。营业利润及 EBIT 仅在已收录合并利润表的公司指标矩阵中提供。'));
   $('raw').append(table(['公司','期末','币种',measures[k]+'（'+unit(k)+'）','营业收入','净利润','收入同比 %','增速变化 pp','利润同比 %','准则','来源'],raw))
  }
  const refresh=()=>draw().catch(e=>fail(e,$('notice')));
  $('metric').onchange=$('basis').onchange=refresh;$('peer').onchange=()=>{if($('peer').value)ids.push($('peer').value);refresh()};refresh()
 }
 const news=$('updates');
 for(const a of data.notices)news.append(el('p','待审核 · '),link(a.name,a.url));
 for(const n of data.news.slice(0,8)){const p=el('p');p.append(link(n.event+' · '+n.title,'../whats-new/?record='+encodeURIComponent(n.id)));news.append(p)}
 if(!data.news.length&&!data.notices.length)news.append(el('p','暂无已关联动态或待审公告。'));
 licenseAnalysis($('business'),data.analysis);
 if(data.analysis?.length)$('links').append(link('许可及回款','../drugs/?view=trade&kind=交易与权益'));
 const rows=data.series.filter(r=>r.kind==='series');
 const business=rows.filter(r=>!r.scope.startsWith('公司合并报表'));
 const host=$('business');
 if(!business.length)host.append(el('p','暂无独立的经营指标序列。'));
 else {

  const series=await Promise.all(business.map(async r=>[r,await loadSeries(r)]));
  const latest=series.map(([r,pts])=>[r,pts.at(-1)]);
  const audited=series.filter(([,pts])=>pts.some(x=>x.evidence));
  if(audited.length){
   const records=audited.flatMap(([r,pts])=>exportRows(r,pts));
   const cutoff=el('input'),label=el('label','严格历史底表 · 研究日开盘前 '),count=el('span');
   cutoff.type='date';cutoff.id='asof';label.append(cutoff);
   const visible=()=>cutoff.value?records.filter(r=>r.point_in_time&&r.available_on&&r.available_on<cutoff.value&&
    (!r.revised_at||r.revised_at<cutoff.value)).map(r=>({...r,change:null,change_status:'历史导出仅含当时可用观测，未重算同比',change_basis:null})):records;
   host.append(el('p','合同负债包含多类业务，不代表设备新增订单。日期仅筛选下方披露明细和经营导出。只保留研究日前已公开且修订已可用的记录，公告当日不纳入。请选实际交易日。'),
    label,btn('全部期间',()=>{cutoff.value='';render()}),count,
    btn('经营底表 CSV',()=>exportCsv(ticker+'-operating.csv',visible())),
    btn('经营底表 Excel',async()=>{
      try{const {workbook}=await import('../explorer/book.js');download(ticker+'-operating.xlsx',workbook(visible()),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}
      catch(e){fail(e,host)}
    }));
   const panel=el('details');
   panel.id='filings';
   panel.append(el('summary','逐期披露与计算依据'));
   function render(){
    const rows=visible();count.textContent=' '+rows.length+' 条 ';
    panel.querySelector('.scroll')?.remove();
    if(panel.open)panel.append(table(['指标','期间','值','类型','公告','可用','页','修订或公式','来源'],rows.map(r=>[
     r.metric,r.period,(r.qualifier||'')+fmt(r.value)+' '+r.unit,r.origin,r.published,r.available_on||'待核',r.page,r.revision||r.formula,
     link('原表',r.source+'#page='+r.page)])));
   }
   panel.ontoggle=render;cutoff.onchange=render;render();
   host.append(panel);
  }
  host.append(table(['指标及原图','频率','最新期','最新值','来源','公告 / 可用日','比较'],latest.sort((a,b)=>periodKey(b[1].p).localeCompare(periodKey(a[1].p))).map(([r,x])=>[link(r.title,r.target),r.frequency,x.p,(x.qualifier||'')+fmt(x.v)+' '+r.unit,link('核对 ↗',x.source),x.evidence?[x.evidence.published||'待核',x.evidence.available_on||'待核'].join(' / '):x.updated,basket(r.id)])))
 }
 const other=$('special'),paths2={ivd:['试剂集采','ivd-icl/#vbp'],icl:['检验收费','ivd-icl/#pricing'],vaccines:['产品竞争格局','vaccines/#lot-competition'],insulin:['集采量价','insulin/#vbp-tracker'],pharmacy:['开关店与加盟结构','pharmacy/#pharmacy-network-quality'],ophthalmology:['门诊、手术与效率','ophthalmology/#company-activity']};
 for(const t of c.topics)if(paths2[t])other.append(link(paths2[t][0]+' ↗','../'+paths2[t][1]),'　');
 if(paths.includes('medical-devices'))other.append(el('p','设备销量、维保和国内外收入未形成完整可比序列。未列出项为暂无覆盖。'));
 if(c.topics.includes('ivd'))other.append(el('p','单机试剂产出仅在明确披露时展示，未用当期装机替代存量。'));
 if(paths.includes('vaccines')){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  window.addEventListener('pagehide',abort,{once:true});
  let a;
  try{a=await readJSON('../vaccines/release-doses.json',controller.signal)}
  catch(e){if(controller.signal.aborted)return;throw e}
  finally{window.removeEventListener('pagehide',abort)}
  const r=a.records.filter(x=>x.disclosure_company===c.name);
  if(r.length)disclosure(other,'公司披露的批签发剂数 · '+r.length+' 项',table(['期间','品种','角色','数量','披露'],r.map(x=>[x.year+x.period,x.product,x.commercial_role,fmt(x.release_doses)+x.unit,link('原件',a.sources[x.source].url)])))
 }
 if(paths.includes('insulin')){
  const a=await json('../insulin/data.json'),r=Object.values(a.companies).find(x=>x.ticker===ticker);
  for(const [title,url] of r?.business||[])other.append(el('p',title),link('披露来源',url));
  const offers=a.vbp.filter(x=>x[4].startsWith(c.name));
  if(offers.length)disclosure(other,'胰岛素集采中选价格',table(['年度','产品','规格','元','来源'],offers.map(x=>[x[0],x[2],x[3],x[5],link('原表',a.links[x[0]==='2024'?'vbp24':'vbp21'])])))
 }
 if(paths.includes('pharmacy')){
  const a=await json('../pharmacy/retail-research.json'),r=a.efficiency.filter(x=>x[0]===ticker.split('.')[0]);
  if(r.length)disclosure(other,'单店年收入',table(['季度','TTM 零售收入（元）','平均直营店','单店年收入（万元）','来源'],r.reverse().map(x=>[x[1],fmt(x[2]),fmt(x[3]),fmt(x[4]),link('明细','../pharmacy/#pharmacy-store-efficiency')])))
 }
 const catalog=$('catalog');
 const added=rows.filter(x=>['op','ebit','op_margin','pbt','interest','archive_revenue','archive_cost'].includes(x.metric));
 if(added.length)disclosure(catalog,'补充报表与专题历史 · '+added.length,table(['科目','覆盖期','原始口径','比较'],added.map(x=>[link(x.title,x.target),x.first+' – '+x.latest,x.scope,basket(x.id)])));
 if(rows.length)disclosure(catalog,'所有可定位序列 · '+rows.length,table(['指标','期间','口径','比较'],rows.map(x=>[link(x.title,x.target),x.first+' – '+x.latest,x.scope,basket(x.id)])));
 for(const r of data.series.filter(x=>x.kind==='unavailable'))catalog.append(el('p','暂无数据 · '+r.title));
}
start().catch(e=>fail(e));
