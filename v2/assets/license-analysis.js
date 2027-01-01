import {el,link,btn,table} from './workspace.js';
import {exportCsv} from './research-export.js';

const display=(x,suffix='')=>x==null?'—':x.toLocaleString('zh-CN',{maximumFractionDigits:2})+suffix;
export function licenseAnalysis(host,rows){
 if(!rows?.length)return;
 const panel=el('section');
 panel.id='license-analysis';
 panel.append(el('h3','许可收入与合并经营增长 · 各行按原币百万列示'),
  el('p','调整收入 = 合并收入 − 当期确认许可收入，两期同法。现金按收款口径单列，缺失不等于零。不能由差额推定未确认收入。'),
  table(['公司与期间','单位','报表收入','同比','许可收入','占比','剔除后','调整同比','同期现金','财报','口径'],
   rows.map(x=>{
    const refs=el('span');
    refs.append(link('本期',x.source));
    if(x.prior_source)refs.append(' · ',link('上期',x.prior_source));
    return [link(x.name+' '+x.period,'../companies/?ticker='+x.ticker+'#license-analysis'),x.unit,display(x.revenue),display(x.reported_growth,'%'),
     display(x.license),display(x.license_share,'%'),display(x.adjusted),display(x.adjusted_growth,'%'),display(x.cash),refs,x.note];
   })),btn('授权调整 CSV',()=>exportCsv('license-analysis.csv',rows)));
 const pair=(x,k)=>[display(x['prior_'+k],'%'),display(x[k],'%')].join(' → ');
 panel.append(el('h3','收入结构与毛利率 · 上年同期 → 本期'),
  el('p','调整毛利率同步扣除许可收入和对应成本。缺少成本分拆时留空。贡献为授权增量除以合并增量。'),
  table(['公司','商品或药品','同比','研发服务','同比','许可成本','报表毛利率','剔除后毛利率','商品毛利率','授权对收入增量','授权对毛利增量'],
    rows.map(r=>[r.name+' '+r.period+' · '+r.unit,display(r.goods),display(r.goods_growth,'%'),display(r.services),display(r.services_growth,'%'),display(r.license_cost),
       pair(r,'margin'),pair(r,'adjusted_margin'),pair(r,'goods_margin'),display(r.license_revenue_contribution,'%'),display(r.license_profit_contribution,'%')])));
 host.append(panel);
}
