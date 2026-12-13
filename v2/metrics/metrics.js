import {$,el,json,fail,table,link,norm} from '../assets/workspace.js';
import {basket} from '../assets/basket.js';
import {exportCsv} from '../assets/research-export.js';
async function start(){
 const [all,companies,map,periods]=await Promise.all(['../catalog/data.json','../search/companies.json','map.json','periods.json'].map(json));
 const data=all.filter(x=>map[x.id]),q=new URLSearchParams(location.search);
 $('co').add(new Option('全部公司',''));
 for(const c of companies)$('co').add(new Option(c.name+' · '+c.ticker,c.ticker));
 let limit=30;
 function render(){
 const state=new URLSearchParams(),t=$('co').value,y=$('yr').value;
 for(const k of ['co','q','yr','grade'])if($(k).value)state.set(k==='co'?'ticker':k,$(k).value);
 history.replaceState(null,'','?'+state);
 const match=data.filter(r=>(!t||t===r.ticker)&&(!$('grade').value||r.compare===$('grade').value)&&(!y||r.years.includes(+y))&&$('q').value.split(/\s+/).every(w=>norm([r.title,r.company,r.metric,map[r.id].en,r.scope,r.ticker].join(' ')).includes(norm(w))));
 const rows=match.map(r=>{const d=map[r.id];return {公司:r.company,代码:r.ticker,指标:r.title,ID:r.metric,英文:d.en,口径:r.basis,单位:r.unit,币种:r.currency,频率:r.frequency,类型:r.measure,出处:r.origin,可比性:r.compare,范围:r.scope,地域:d.geo,产品:d.product,公式:d.formula,下限:d.lower.join(' '),约数:d.approx.join(' '),估算:d.estimated.join(' '),观测期:periods[r.ticker][r.id].filter(p=>p.startsWith(y)).join(' '),序列:r.id,最近来源:r.source,专题:new URL(r.target,location).href}});
 $('note').textContent=rows.length?new Set(rows.map(x=>x.代码)).size+' 家 · '+rows.length+' 条序列，按原系列 ID 分列':'暂无已绑定序列，未披露或证据不足。';
 $('items').replaceChildren(...rows.slice(0,limit).map(r=>{
 const a=el('article'),h=el('h2'),d=el('details');
 h.append(link(r.公司+' · '+r.指标,r.专题));d.append(el('summary','覆盖期、公式与范围'),el('p',r.观测期),el('p',[r.范围,r.地域,r.产品,r.公式,r.下限&&'下限期 '+r.下限,r.约数&&'约数期 '+r.约数,r.估算&&'估算期 '+r.估算].filter(Boolean).join(' · ')),link('最新来源 ↗',r.最近来源));
 a.append(el('span',r.可比性,'badge'),el('small',[r.出处,r.口径,r.类型,r.单位,r.币种].filter(Boolean).join(' · ')),h,el('small',r.ID+' / '+r.英文),d,basket(r.序列));return a
 }));
 $('out').disabled=!rows.length;$('out').onclick=()=>exportCsv('coverage.csv',rows);$('more').hidden=rows.length<=limit
 }
 for(const k of ['co','q','yr','grade']){$(k).value=q.get(k==='co'?'ticker':k)||'';$(k).oninput=()=>{limit=30;render()}}
 $('more').onclick=()=>{limit+=30;render()};render()
}
start().catch(e=>fail(e))
