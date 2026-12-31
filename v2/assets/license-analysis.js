import {el,link,btn,table} from './workspace.js';
import {exportCsv} from './research-export.js';

const display=(x,suffix='')=>x==null?'—':x.toLocaleString('zh-CN',{maximumFractionDigits:2})+suffix;
export function licenseAnalysis(host,rows){
 if(!rows?.length)return;
 const panel=el('section');
 panel.id='license-analysis';
 panel.append(el('h3','许可收入与合并经营增长 · 人民币百万'),
  el('p','调整收入 = 合并收入 − 当期确认许可收入，两期同法。现金按收款口径单列，缺失不等于零。不能由差额推定未确认收入。'),
  table(['公司与期间','报表收入','同比','许可收入','占比','剔除后','调整同比','同期现金','财报','口径'],
   rows.map(x=>{
    const refs=el('span');
    refs.append(link('本期',x.source));
    if(x.prior_source)refs.append(' · ',link('上期',x.prior_source));
    return [link(x.name+' '+x.period,'../companies/?ticker='+x.ticker+'#license-analysis'),display(x.revenue),display(x.reported_growth,'%'),
     display(x.license),display(x.license_share,'%'),display(x.adjusted),display(x.adjusted_growth,'%'),display(x.cash),refs,x.note];
   })),btn('授权调整 CSV',()=>exportCsv('license-analysis.csv',rows)));
 host.append(panel);
}
