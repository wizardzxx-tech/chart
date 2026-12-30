import {link,btn,D,F,msg,json,section,note,field,box,raw,exportCsv,bind,tables,records,lookup,unique,all,go} from './core.js';
import {launches,deals} from './trade.js';
const tags={
 alveltamig:['肿瘤','三特异性抗体','临床后期','DLL3','选择权'],
 sr122:['多领域','siRNA','选择权','APOC3 / PCSK9 等','心代谢项目大中华区除外'],
 ibi355:['自免','抗体','II 期准备','CD40L','许可'],
 ibi363:['肿瘤','组合','多阶段','PD-1 / IL-2、CLDN18.2 等','许可、共研与选择权'],
 ibi3009:['肿瘤','ADC','临床','DLL3','许可'],
 hrs1596:['代谢','双激动剂','待核','GLP-1R / GIPR','许可'],
 'innovent/pfizer/2026-05':['肿瘤','组合','早期','多项目','共研及许可'],
 'innovent/lilly/7':['多领域','组合','早期','多项目','共研及许可'],
 'abbisko/lilly/2026-06':['多领域','组合','早期','多项目','研发合作'],
 'remegen/abbvie/rc148':['肿瘤','抗体','待核','RC148','许可'],
 'ssgj707':['肿瘤','双抗','临床','PD-1 × VEGF','完成'],
 'izalontamab-brengitecan':['肿瘤','双抗 ADC','I 期','EGFR × HER3','跨境共研'],
 'sac-tmt':['肿瘤','ADC','待核','TROP2','行权'],
 ivonescimab:['肿瘤','双抗','待核','PD-1 × VEGF','许可及扩区'],
 ubt251:['代谢','多靶点激动剂','待核','GLP-1 / GIP / GCG','许可'],
 telitacicept:['自免','融合蛋白','待核','BAFF / APRIL','许可'],
 'ati-052':['自免','抗体组合','待核','多资产','许可']
};
export default async function(A){
 const dates=await launches();
 const K=await tables('licensing_deals'),u=[...A.L.deals,...K.licensing_deals],e={...A.L.evidence,...lookup(await records('sources',K.licensing_deals.map(x=>x.source_id)))};
 const rows=deals(K,A).flatMap((x,i)=>{
  const t=u[i],m=t.molecule_id||t.asset_ids?.[0]||t.id;if(!Object.hasOwn(tags,m))return [];
  const [领域,类型,阶段,靶点,性质]=tags[m];
  return [{...x,年份:x.日期.slice(0,4),领域,类型,阶段,靶点,性质,行权款:t.option_exercise_million,原文:e[t.source_id]?.url,支付凭证:t.payment_events?.slice().reverse().find(p=>p.net_cash_received!=null||p.received_amount!=null)?.source_url||e[t.paid_source]?.url||(x.已收款!=null?e[t.source_id]?.url:null)}]
 });
 const fields=['年份','领域','类型','阶段','合作方'].map((k,i)=>[k,field('c'+i,k,all('全部',unique(rows.map(x=>x[k])).sort()))]);
 const group=field('group','汇总维度',fields.map(x=>x[0]));
 msg('中国研发体系对外授权及跨境共研 · 选样追踪 · 美元百万');
 D.append(note('按授权主体、原研关联及地域纳入。境外子公司合作单列性质，引进授权不计。阶段按交易时点，当前阶段不回填。一个协议计一次，行权、已付首款与潜在上限不能相加。'));
 const head=D.firstChild;
 bind(()=>{
  const list=rows.filter(x=>fields.every(([k,f])=>!f.value||x[k]===f.value));
  D.replaceChildren(head,btn('导出交易 CSV',()=>exportCsv('license-out.csv',list)));
  section('已披露首付','分组 协议数 有首付金额 首付合计',unique(list.map(x=>x[group.value])).map(k=>{
   const r=list.filter(x=>x[group.value]===k),known=r.filter(x=>Number.isFinite(x.首付百万)&&x.币种==='USD');
   return [k,r.length,known.length,known.length?known.reduce((a,x)=>a+x.首付百万,0):'—']
  }));
  section('协议与付款','日期 交易方 分子与研发 权益与靶点 首付 已收 股权或权证 潜在里程碑合计 证据',list.map(x=>[x.日期,box(x.授权方+' → '+x.合作方,x.性质),box(...x.分子?x.分子.split('|').map(A.drug):el('span',x.项目),x.阶段),box(x.范围,x.靶点),x.首付百万,x.已收款,x.股权,x.潜在里程碑合计,box(link('条款',x.原文),x.支付凭证?link('核对',x.支付凭证):el('small','支付待核'),raw(x))]));
  section('美国商业上市锚点','品牌 季度 依据 全球季度销售',Object.entries(dates).filter(([,r])=>r.us).map(([a,r])=>[a,r.us,link(r.date,r.source),go('查看爬坡','trade',{a,b:'none'})]));
  D.append(note('按已核实的美国商业上市时间对齐。首笔发票日与渠道备货时间未单独披露。只有年度数据或合作方口径冲突时不绘制。'))
 })()
}
