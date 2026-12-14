import {$,el,link,btn,F,D,field,bind,box,details,raw,note,h,msg,unique,lookup,table,records,tables,json,fmt,exportCsv,download,section,sources,q} from './core.js';
import {plot,theme,colors} from '../assets/chart.js';
export const launches={
 ozempic:['2018Q1','2018-02','https://www.sec.gov/Archives/edgar/data/353278/000162828020001021/novo-b20xf12x31x19.htm'],
 rybelsus:['2019Q4','2019Q4 · 完整性待核','https://www.sec.gov/Archives/edgar/data/353278/000162828020001025/caq42019.htm'],
 wegovy:['2021Q2','2021-06','https://www.sec.gov/Archives/edgar/data/353278/000162828022001639/nvo-20211231.htm'],
 saxenda:['2015Q2','2015-04','https://www.sec.gov/Archives/edgar/data/353278/000162828022001639/nvo-20211231.htm'],
 dupixent:['2017Q2','2017-04','https://www.sec.gov/Archives/edgar/data/1121404/000119312518186212/d603261dex991.htm'],
 leqembi:['2023Q1','2023-01-18','https://www.eisai.com/news/2023/pdf/enews202343pdf.pdf#page=1'],
 enhertu:['2020Q1','2020-01','https://www.daiichisankyo.com/files/investors/library/materials/2020/pdf/20210113%E2%80%97JPM%20Conference.pdf#page=17'],
 vyvgart:['2022Q1','2022-01','https://reports.argenx.com/2022/argenx-group/our-products-and-product-candidates/vyvgart.html'],
 mounjaro:['2022Q2','2022 年 6 月','https://investor.lilly.com/news-releases/news-release-details/lilly-reports-second-quarter-2023-financial-results-highlights'],
 zepbound:['2023Q4','2023 年 11 月','https://investor.lilly.com/news-releases/news-release-details/lilly-reports-strong-fourth-quarter-2023-financial-results-and']
};
const ordinal=p=>Number(p.slice(0,4))*4+Number(p.slice(-1));
export const deals=(K,A)=>[...A.L.deals,...K.licensing_deals].map(x=>({交易:x.id,分子:(x.asset_ids||[x.molecule_id]).join('|'),项目:x.program_label||x.title,日期:x.period,授权方:A.company(x.licensor_id),合作方:A.company(x.licensee_id),范围:x.territory,币种:x.currency,首付百万:x.upfront_million,扩区首付:x.expansion_upfront_million,潜在合计:x.combined_milestones_million,潜在开发:x.development_milestones_million,潜在监管:x.regulatory_milestones_million,潜在商业:x.commercial_milestones_million,潜在销售:x.sales_milestones_million,已收款:x.cash_received_million,已实现里程碑:x.realized_milestones_million,股权:x.equity_million??x.equity_announced_million,收购:x.acquisition_million,销售提成:x.royalty,说明:x.note,来源ID:x.source_id}));
export function approved(rows){
 const map=new Map();
 for(const r of rows){
  const key=[r.product_id,r.region.toLowerCase(),r.window,r.period].join('|');
  if(!map.has(key))map.set(key,[]);
  if(r.basis==='reported'&&(!r.income_type||r.income_type==='product')&&Number.isFinite(r.million))map.get(key).push(r)
 }
 return [...map.values()].filter(x=>x.length===1).flat()
}
export default async function(A){
 const K=await tables('product_sales licensing_deals commercial_rights patent_exclusivity utilization_pricing'),valid=approved(K.product_sales);
 const ids=unique([...valid.map(x=>x.product_id),...A.products.map(x=>x.id)]).sort(),options=ids.map(i=>[A.productsBy[i]?.name||i,i]);
 F.append(link('中国授权与首销依据','?view=china'));
 const view=field('kind','分析',['上市爬坡','销售与同比','交易与权益','准入与专利','情景模拟']);
 const a=field('a','产品 A',options,'mounjaro'),b=field('b','产品 B',[['仅看 A',''],...options],'zepbound'),region=field('region','销售区域',unique(valid.map(r=>r.region)),'world'),win=field('period','期间',[['单季度','quarter'],['年度','annual'],['其他年报窗口','year']]),measure=field('measure','展示',['销售额','同比 %','同比增量','两产品结构 %','公司收入贡献 %']);
 const t=await json('../catalog/data.json'),src={...lookup(await records('sources',unique(Object.values(K).flat().map(r=>r.source_id)))),...A.L.evidence};
 const ref=r=>src[r.source_id]?link('原始证据 ↗',src[r.source_id].url):'待核';
 let version=0;
 bind(async()=>{
  const token=++version,kind=view.value,launch=kind==='上市爬坡',selected=unique([a.value,b.value]),match=r=>selected.includes(r.product_id)&&r.region===region.value&&r.window===win.value;
  const scope=K.product_sales.filter(match),values=valid.filter(match).sort((x,y)=>x.period.localeCompare(y.period));
  D.replaceChildren();msg('原币百万 · 单独列示授权与销售 · 无自动换汇');
  for(const x of [a,b,region,win,measure])x.parentNode.hidden=kind==='交易与权益'||kind==='准入与专利'&&![a,b].includes(x)||kind==='情景模拟'&&[b,measure].includes(x);
  if(kind==='交易与权益'){
   const list=[...A.L.deals,...K.licensing_deals],data=deals(K,A);
   D.append(note('每份协议只计一次。多资产包不拆金额。已收现金可能包含首付款，权益对价、收购及潜在里程碑分别列示，未列出已实现里程碑时留空。'),btn('交易 CSV',()=>exportCsv('deals.csv',data.map(x=>({...x,原文:src[x.来源ID]?.url})))));
   section('交易 · 原币百万','项目 双方 区域 首付 扩区 潜在里程碑 收款 股权 条款与提成 依据',data.map((x,i)=>[box(el('b',x.项目||x.交易),el('small',x.日期+' · '+x.币种),...unique(list[i].asset_ids||[list[i].molecule_id]).map(A.drug)),x.授权方+' → '+x.合作方,x.范围,x.首付百万,x.扩区首付,x.潜在合计,x.已收款,x.股权,raw(list[i]),ref(list[i])]));
   section('直接披露权益及报告角色','分子 公司 地区 类型 生效或交割 原文',[...A.L.rights,...K.commercial_rights].map(x=>[A.drug(x.molecule_id),A.company(x.company_id),x.territory||x.region,x.role||x.scope,x.effective_from,ref(x)]));return
  }
  if(kind==='准入与专利'){
   section('专利与独占','产品 区域 年份 类型 范围 依据',K.patent_exclusivity.filter(x=>selected.includes(x.product_id)).map(x=>[x.product_id,x.region,x.expiry_year,x.type,x.note,ref(x)]));
   section('CMS 支付与利用','品牌 年 申报 受益人 支出 口径 证据',K.utilization_pricing.filter(x=>selected.includes(x.product_id)).map(x=>[x.brand,x.period,x.claims,x.beneficiaries,x.spending,x.scope,ref(x)]));
   D.append(box(link('生物类似药竞争','../biosimilars/'),link('医保支付','../medical-insurance/'),...selected.map(x=>A.drug(A.productsBy[x].molecule_id))));return
  }
  const graph=el('div','','graph65');
  if(kind==='情景模拟'){
   const last=values.filter(r=>r.product_id===a.value).at(-1);
   if(!last){msg('产品 A 在当前范围没有可用基期');return}
   const host=el('div','','row'),g=el('input');g.type='number';g.min=-100;g.max=500;g.value='0';g.setAttribute('aria-label','假设增速');host.append('每期增长假设 %',g);
   D.append(note('情景 · 以 '+last.period+' 的 '+last.million+' 百万 '+last.currency+' 为基期。假设仅在当前页面计算，不进入公开链接或历史库。'),host,graph);
   g.oninput=()=>{if(!g.value||!g.checkValidity()){graph.replaceChildren();msg('请输入 −100 至 500 的数值');return}msg('用户假设 · '+g.value+'%');plot(graph,[{x:['基期','+1','+2','+3','+4'],y:[0,1,2,3,4].map(n=>last.million*(1+Number(g.value)/100)**n),name:'情景',mode:'lines+markers'}],theme(last.currency+' 百万','独立情景 · 非实际销售'))};g.oninput();return
  }
  const mixed=unique(values.map(x=>x.currency)).length>1;
  if(launch&&(win.value!=='quarter'||region.value!=='world'||selected.some(p=>!Object.hasOwn(launches,p)))){
   D.append(note('仅在全球季度序列且首次商业销售已有依据时启用。可选品牌见中国授权页的首销依据。禁止以库中首期替代上市季度。'));return
  }
  if(launch)D.append(note('Q0 为美国商业上市季，按可能不完整处理。Q1 为下一自然季。纵轴为全球品牌季度销售，非美国单区销售。首期缺报留空。'),box(...selected.map(k=>link(k+' · '+launches[k][1]+' 上市 ↗',launches[k][2]))));
  const ledgers={};
  for(const c of unique(values.map(r=>r.company_id))){
   const ticker=A.tickers[c];if(!ticker)continue;
   const f=t.find(x=>x.ticker===ticker&&x.metric==='revenue'&&x.basis==='Q'&&x.currency===values.find(z=>z.company_id===c).currency);
   if(f&&region.value==='world'&&win.value==='quarter'){
    const part=await json('../catalog/series/'+f.topic+'.json');
    ledgers[c]=Object.fromEntries(part.series[f.id].filter(([d])=>/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(d)).map(([d,v,_,i])=>[d.slice(0,4)+'Q'+Number(d.slice(5,7))/3,[v/1e6,part.sources[i]]]))
   }
  }
  if(version!==token)return;

  const pack=values.filter(r=>!launch||ordinal(r.period)>=ordinal(launches[r.product_id][0])).map(r=>{
   const period=String(Number(r.period.slice(0,4))-1)+r.period.slice(4),prev=values.find(x=>x.product_id===r.product_id&&x.company_id===r.company_id&&x.period===period&&x.currency===r.currency);
   const same=values.filter(x=>x.period===r.period&&x.company_id===r.company_id&&x.currency===r.currency);
   const total=same.length===2&&['mounjaro','zepbound'].every(k=>same.some(z=>z.product_id===k))?same[0].million+same[1].million:null;
   const [revenue,proof]=ledgers[r.company_id]?.[r.period]||[];
   return {品牌:r.product_id,期间:r.period,美国上市依据:launches[r.product_id]?.[2],起点:launches[r.product_id]?.[0],区域:r.region,披露方:A.company(r.company_id),币种:r.currency,销售额:r.million,'同比 %':prev?.million>0?(r.million/prev.million-1)*100:null,同比增量:prev?r.million-prev.million:null,'两产品结构 %':total>0?r.million/total*100:null,'公司收入贡献 %':revenue>0&&r.company_id==='lilly'&&r.currency==='USD'?r.million/revenue*100:null,公司收入百万:revenue,公司证据:proof,横轴:launch?'Q'+(ordinal(r.period)-ordinal(launches[r.product_id][0])):r.period,范围:r.geo_scope||r.scope,来源:src[r.source_id]?.url,基期来源:prev?src[prev.source_id]?.url:null,定位:r.locator,序列:r.id}
  });
  msg(pack.length+' 个可用值 · '+(scope.length-pack.length)+' 条调整、衍生、合作或冲突记录另列');
  D.append(el('p','金额为原币百万。仅用同产品、报告方、区域和币种的上年同期。结构仅按礼来两个所选品牌同期销售计算，公司贡献仅覆盖可核对的礼来全球季度收入。','muted'));
  if(mixed)D.append(note('检测到不同币种，暂停叠图。'));
  else if(pack.some(r=>win.value==='quarter'?!/^\d{4}Q[1-4]$/.test(r.期间):!/^\d{4}$/.test(r.期间)))D.append(note('特殊财年窗口仅按原始期间列示。'));
  else if(pack.some(r=>Number.isFinite(r[measure.value]))){
   const traces=selected.map((p,j)=>{
    const pts=pack.filter(x=>x.品牌===p),key=r=>launch?Number(r.横轴.slice(1)):win.value==='quarter'?ordinal(r.期间):Number(r.期间.slice(0,4));
    const x=[],y=[];let last;
    for(const r of pts){const k=key(r);if(last!=null&&k>last+1){x.push(last+1);y.push(null)}x.push(k);y.push(r[measure.value]);last=k}
    return {x,y,name:p,mode:'lines+markers',connectgaps:false,line:{color:colors[j]}}
   });
   D.append(graph);const layout=theme(measure.value.includes('%')?'%':pack[0].币种+' 百万',kind+' · '+measure.value);
   const ticks=unique(traces.flatMap(t=>t.x.map(String))).map(Number).sort((a,b)=>a-b);
   layout.xaxis={type:'linear',tickmode:'array',tickvals:ticks,ticktext:ticks.map(n=>launch?'Q'+n:win.value==='quarter'?Math.floor((n-1)/4)+'Q'+((n-1)%4+1):String(n)),tickangle:-40};
   await plot(graph,traces,layout)
  }else D.append(note('没有符合当前口径及分母要求的记录。'));
  if(version!==token)return;
  if(pack.length)D.append(btn('销售底表 CSV',()=>exportCsv('sales.csv',pack)));
  section('原始披露','品牌 时间 对齐 区域 币种 百万 同比% 增量 结构% 收入占比% 证据',pack.map(x=>[x.品牌,x.期间,x.横轴,x.区域,x.币种,x.销售额,fmt(x['同比 %']),fmt(x.同比增量),fmt(x['两产品结构 %']),fmt(x['公司收入贡献 %']),box(link('财报',x.来源),raw(x))]));
  D.append(details('核对全部所选记录 · 含未纳入项',...scope.map(x=>raw(x))))
 })()
}
