import {$,el,link,btn,go,q,D,F,msg,json,init,section,details,note,table,exportCsv,fail} from './core.js';
const pages={drug:'分子中心',land:'疾病与靶点',clinical:'临床证据',trade:'商业化',events:'催化剂',packs:'研究模板',depth:'证据覆盖',china:'中国授权',registry:'实体台账'};
async function start(){
 const v=Object.hasOwn(pages,q.get('view'))?q.get('view'):Object.keys(pages)[0];
 for(const [k,label]of Object.entries(pages)){const a=go(label,k);if(k===v)a.className='on';$('tabs').append(a)}
 $('title').textContent=document.title=pages[v];
 const A=await init();
 if(['clinical','trade','packs'].includes(v))await new Promise((resolve,reject)=>{
  const script=el('script');script.src='../dashboard/vendor/plotly-basic-2.35.2.min.js';script.onload=resolve;script.onerror=reject;document.head.append(script)
 });
 if(v!=='registry')return (await import('./'+v+'.js')).default(A);
 const r=await json('registry.json');
 msg(r.asof+' · '+r.core.length+' 类公共表 · '+r.tables.molecules+' 个分子 · '+r.tables.trials+' 个独立试验 · '+r.multi+' 个试验已关联多登记号');
 const rows=Object.entries(A.drugs).map(([id,x])=>({分子:id,名称:A.moleculesBy[id].name,别名:[...A.moleculesBy[id].aliases,...x.aliases].join('|'),公司:x.companies.join('|'),品牌ID:x.brands.join('|'),靶点:x.targets.join('|'),疾病:x.diseases.map(k=>A.indicationsBy[k].disease_id).join('|'),试验:x.trials.join('|'),生物类似药:x.bio?'同ID':'—'}));
 F.append(btn('下载分子映射',()=>exportCsv('drug-map.csv',rows)),link('去重与缺口 JSON','registry.json'),link('权益来源','links.json'),link('试验组映射','arm-links.json'));
 D.append(note('相同证券代码保留各来源既有公司键，筛选时按证券代码关联。没有证券映射不表示没有公司。'),note('公司 ← 权益 / 交易 → 分子 → 制剂与品牌 → 销售、准入及专利。分子 ↔ 靶点，方案 → 组分 → 分子。疾病 → 场景 → 试验 → 试验组 → 人群、终点与版本 → 来源。仅用登记表已关联编号去重，别名只用于检索。'));
 section('公共表',['表','记录','原表或分片目录'].join(' '),r.core.map(k=>[k,r.tables[k],link('JSON ↗','../innovative-drugs/data/'+k+'.json')]));
 section('歧义键','类型 键 关联实体',r.conflicts,'当前未发现分子别名或登记编号跨 ID 冲突。');
 section('待映射','类型 ID 范围',r.missing);
}
start().catch(e=>fail(e));
