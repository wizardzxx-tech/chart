import {reviewed,project} from './review.js';
import {$,el,link,btn,F,D,field,box,note,h,msg,table,records,tables,json,lookup,download,csvText,fail} from './core.js';
import {sheets,zip} from '../explorer/book.js';
import {clinical,record} from './clinical.js';
import {deals,approved} from './trade.js';
const presets=['GLP-1','NSCLC','自免','阿尔茨海默病','BD 交易','多发性骨髓瘤'],storeKey='drug-packs-65';
export default async function(A){
 const name=field('name','本地模板名',null,'创新药跟踪'),checks=[];
 const blocks=el('div','','row');
 for(const p of presets){const l=el('label',p),x=el('input');x.type='checkbox';x.checked=true;l.append(x);blocks.append(l);checks.push(x)}
 D.append(note('按固定专题选择证据表组，刷新时读取公开数据。导出含分表 CSV、Excel、原始来源、口径与可迁移配置。另附同适应症复核版本，单列且不合计。附单试验预设临床图 PNG、SVG 和结果索引，原结果版本不一致时暂停出图。'),blocks);
 const config=()=>({version:1,name:name.value.slice(0,60),topics:presets.filter((_,j)=>checks[j].checked)});
 const apply=o=>{if(!o||o.version!==1||!Array.isArray(o.topics)||!o.topics.every(k=>presets.includes(k))||typeof o.name!=='string')throw Error();name.value=o.name.slice(0,60);checks.forEach((x,j)=>x.checked=o.topics.includes(presets[j]));msg('已恢复 · '+o.topics.join(' / '))};
 const input=el('input');input.type='file';input.accept='.json';input.onchange=async()=>{try{const f=input.files[0];if(f.size>50000)throw Error();apply(JSON.parse(await f.text()))}catch{msg('无效的模板文件')}};
 const saved=el('select'),list=()=>{try{return JSON.parse(localStorage.getItem(storeKey)||'[]')}catch{return []}};
 function refresh(){saved.replaceChildren(...list().map((o,i)=>new Option(o.name,i)))}
 refresh();
 const downloadAll=btn('刷新并批量导出 ZIP',async()=>{
  const cfg=config();if(!cfg.topics.length){msg('请至少选择一个专题');return}
  downloadAll.disabled=true;msg('正在匹配来源与试验组…');
  try{
   const [{rows},K]=await Promise.all([clinical(A),tables('licensing_deals product_sales regulatory_events sources')]);
   const src={...lookup(K.sources),...A.L.evidence},files={'template.json':JSON.stringify(cfg,null,2)},tabs=[],now=new Date().toISOString();
   const add=(name,rows)=>{if(!rows.length)return;tabs.push({name,rows});files[name+'.csv']=csvText(rows)};
   const groups=[['obesity','t2d'],['nsclc'],['ad','pso','uc','crohns'],['alzheimers'],[],['multiple-myeloma']];
   const refs=cfg.topics.some(k=>k!==presets[4])?Object.values(await reviewed()):[];
   for(const topic of cfg.topics){
    const j=presets.indexOf(topic);
    if(j===4){add(topic,deals(K,A).map(x=>({...x,来源:src[x.来源ID]?.url})));continue}
    add(topic+'证据',rows.filter(r=>r.ind.some(i=>groups[j].includes(i))).map(record));
    // Exact preset indication allowlist. No supplementary row enters figures().
    const appendix=refs.filter(r=>groups[j].includes(r.ind));
    add(topic+'版本核对',(await Promise.all(appendix.map(project))).flat());
    add(topic+'监管',K.regulatory_events.filter(x=>groups[j].includes(x.indication_id)).map(x=>({ID:x.id,动作:x.action_kind,日期:x.period,产品:x.product_id,地区:x.region,范围:x.scope,来源:src[x.source_id].url})));
    if(!j)add('GLP-1销售',approved(K.product_sales).filter(x=>x.region==='world'&&x.window==='quarter'&&['mounjaro','zepbound','wegovy','ozempic'].includes(x.product_id)).map(x=>({品牌:x.product_id,地区:x.region,季度:x.period,原币:x.currency,百万:x.million,来源:src[x.source_id].url})))
   }
   if(cfg.topics.some(k=>k!==presets[4])){
    const {figures}=await import('./figures.js');
    msg('正在生成临床图与来源索引…');
    add('图表索引',await figures(cfg.topics,rows,files))
   }
   const meta=tabs.map(t=>({表:t.name,记录:t.rows.length,生成UTC:now,说明:'同一试验可含多记录。跨试验仅描述。digitized 为估算。地区、币种与交易金额分列。'}));
   files['research.xlsx']=new Uint8Array(await sheets([{name:'口径',rows:meta},...tabs]).arrayBuffer());
   download('drug-research.zip',zip(files),'application/zip');msg('已导出 '+tabs.length+' 个数据表');
   $('preview').replaceChildren(table(['专题','记录'],meta.map(r=>[r.表,r.记录])))
  }catch(e){fail(e)}finally{downloadAll.disabled=false}
 });
 const preview=el('div');preview.id='preview';
 D.append(h('本机配置'),box(btn('保存模板',()=>{try{const o=config();localStorage.setItem(storeKey,JSON.stringify([o,...list().filter(x=>x.name!==o.name)]));refresh();msg('已保存至此浏览器')}catch{msg('存储不可用')}}),saved,btn('恢复',()=>{try{apply(list()[saved.value])}catch{msg('请先保存模板')}}),downloadAll),h('从 JSON 迁移'),input,preview);
 msg('个人关注与情景假设不随模板导出')
}
