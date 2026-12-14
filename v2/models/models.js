import {$,el,table,link,json,fail} from '../assets/workspace.js';
import {loadSeries,periodKey} from '../assets/research-series.js';
import {exportCsv} from '../assets/research-export.js';
const templates={
 ivd:['IVD · 新产业','试剂、仪器两项收入；毛利用试剂披露毛利率计算。缺少同口径平均活跃装机，单机产出仅做情景。','300832.SZ','ivd_reagent_revenue instrument ivd_reagent_margin','活跃装机增长 单机试剂产出增长 仪器收入增长'],
 icl:['ICL · 迪安诊断','诊断服务原披露口径，可含新冠。毛利按收入与毛利率拆解。需求、渗透率、外包率及检测价格仅做情景。','300244.SZ','icl_services_revenue icl_services_margin','医疗需求增长 检验渗透相对变化 外包率相对变化 检测价格变化 项目组合影响'],
 pharmacy:['零售药房 · 益丰','年末 TTM 零售收入 ÷ 加权平均直营店。单店收入为网络效率代理。加盟、同店与新店贡献无法从平均数直接识别。','603939.SH','retail_sales retail_avg retail_unit stores_open stores_close stores_acquire stores_direct','同店增速 新开占期初店数 新店爬坡至成熟店比例 闭店占比 并购占比'],
 'blood-products':['血制品 · 天坛生物','按专题口径使用上年采浆量 × 扣可识别进口吨浆收入或毛利。两项均为反推代理，未取得实际投浆量或库存变化。','600161.SH','plasma_volume plasma_revenue plasma_profit','可用浆量变化 投浆转化率变化 吨浆价格变化 产品结构影响'],
 'medical-devices':['影像 · 联影医疗','仅拆解 CT 设备与维修服务收入，不代表集团。ASP 为设备销售收入 ÷ 销量，含产品组合及验收时差。','688271.SH','ct_sales ct_sale_units ct_asp service','CT销量增长 ASP变化 维保收入增长 产品结构影响'],
 ophthalmology:['眼科 · 爱尔眼科','合并收入 ÷ 集团门诊人次为客单代理，含手术等收入。手术量单列，避免把手术患者加到门诊人数。','300015.SZ','archive_revenue archive_cost outpatients surgeries','门诊量增长 手术转化变化 客单价变化 业务结构影响'],
 consolidation:['药房整合 · 四家连锁','益丰、大参林、老百姓、一心堂期末门店合计 ÷ 全国药店数。为含加盟的网络覆盖代理，可能重叠，非销售额市占率。','603939.SH','stores_all','全国门店增速 自建净增率 并购占期初比例 单店效率增长']
};
const fmt=x=>Number.isFinite(x)?(Math.abs(x)<.0005?0:x).toLocaleString('zh-CN',{maximumFractionDigits:3}):'—';
const q=new URLSearchParams(location.search),multi=['603939.SH','603233.SH','603883.SH','002727.SZ'];
let catalog,version=0,record=[],historyRows=[],sim=[],scenarioRows=[],assumptions={},snapshot={};
const row=(label,x,y,unit,kind='Calculated')=>historyRows.push({项目:label,上年:x,本年:y,变化:y-x,单位:unit,类型:kind});
export function split(label,a,b,c,d,x,y,unit,kind){
 const v=(c-a)*(b+d)/2,w=(d-b)*(a+c)/2;
 row(label,x,y,unit,kind);row('　第一项贡献',0,v,unit,kind);row('　第二项贡献',0,w,unit,kind);row('　残差',0,y-x-v-w,unit,kind)
}
const factor=(a,b)=>a.map((v,i)=>v*b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),scale=(a,x)=>a.map(v=>v*x);
function buildHistory(m,y){
 historyRows=[];record=[];snapshot={};const million=1e6;
 function pair(id,lag=0,ticker=$('peer').value||templates[m][2]){
  const find=year=>r=>r.rows.find(p=>periodKey(p.p).startsWith(year+'-12')&&Number.isFinite(p.v)&&!/[≥>]|下限|超|约|近|估算/.test(p.qualifier||''));
  const entries=sim.filter(r=>r.ticker===ticker&&r.metric===id);
  const r=entries.find(x=>find(y-lag)(x)&&find(y-lag-1)(x));if(!r)return null;
  return [y-lag-1,y-lag].map(year=>{const pt=find(year)(r);record.push({公司:r.company,指标:r.title,期间:pt.p,原值:pt.v,单位:r.unit,类型:r.origin,限定:pt.qualifier,来源:pt.source,序列:r.id});return pt.v})
 }
 function bridge(name,a,b,total,u='百万元',origin='Calculated'){if(a&&b&&total)split(name,a[0],b[0],a[1],b[1],...total,u,origin)}
 function gross(s,g){if(!s||!g)return;g=scale(g,.01);bridge('毛利 · 收入 × 毛利率',s,g,factor(s,g));snapshot.margin=g[1]*100}
 const val=(id,n=million)=>{const p=pair(id);return p&&scale(p,1/n)};
 if(m==='ivd'||m==='medical-devices'){
  const iv=m==='ivd',s=val(iv?'ivd_reagent_revenue':'ct_sales',iv?million:100),z=val(iv?'instrument':'service');
  if(s&&z){const total=add(s,z);row('两项收入合计',...total,'百万元');row(iv?'　试剂':'　CT 设备',...s,'百万元','Reported');row(iv?'　仪器':'　维修服务',...z,'百万元','Reported');snapshot.weight=s[1]/total[1]}
  if(iv)gross(s,pair('ivd_reagent_margin'));
  else bridge('CT 收入 · 销量 × 单台收入',pair('ct_sale_units'),val('ct_asp',100),s,'百万元','Proxy')
 }else if(m==='icl'){
  const s=val('icl_services_revenue');if(s)row('诊断服务收入',...s,'百万元','Reported');gross(s,pair('icl_services_margin'))
 }else if(m==='pharmacy'){
  const s=val('retail_sales'),n=pair('retail_avg'),price=val('retail_unit',100);
  bridge('零售收入 · 平均店数 × 单店年收入',n,price,s,'百万元','Proxy');
  const stock=pair('stores_direct'),o=pair('stores_open'),c=pair('stores_close'),a=pair('stores_acquire');
  if(o&&c&&a&&stock){row('直营店数',...stock,'家');row('新开 − 关闭 + 并购',...o.map((v,i)=>v-c[i]+a[i]),'家');row('其他变动残差',0,stock[1]-stock[0]-o[1]+c[1]-a[1],'家')}
 }else if(m==='blood-products'){
  const vol=pair('plasma_volume',1);
  for(const [id,title]of [['revenue','收入'],['profit','毛利']]){
   const p=val('plasma_'+id,100);
   if(vol&&p)bridge('反推'+title+' · 上年采浆 × 吨浆'+title,vol,p,factor(vol,p),'百万元','Proxy')
  }
 }else if(m==='ophthalmology'){
  const s=val('archive_revenue'),c=val('archive_cost'),v=pair('outpatients'),ops=pair('surgeries');
  if(s&&v&&v.every(x=>x>0))bridge('收入 · 门诊量 × 每人次收入',v,s.map((x,i)=>x/v[i]),s,'百万元','Proxy');
  if(ops)row('手术量',...ops,'例','Reported');
  if(c&&s&&s.every(x=>x>0))gross(s,c.map((x,i)=>100*(1-x/s[i])))
 }else{
  const chains=multi.map(t=>pair('stores_all',0,t)),total=pair('national',0,'');
  if(chains.every(Boolean)&&total){const n=chains.reduce(add);row('四家公司期末门店合计',...n,'家');row('全国药店数',...total,'家','Reported');row('门店覆盖代理',...n.map((x,i)=>100*x/total[i]),'%','Proxy')}
  // Use the latest same-date cross-section even when the preceding year is absent.
  const rows=[...multi,''].map(t=>sim.find(r=>r.ticker===t)?.rows.find(p=>periodKey(p.p).startsWith(y+'-12')&&p.v>0&&!p.qualifier));
  if(rows.every(Boolean)){
   snapshot.share=rows.slice(0,4).reduce((sum,r)=>sum+r.v,0)/rows[4].v*100;
   for(const [i,r]of rows.entries())record.push({公司:multi[i]||'全国',指标:'期末门店',期间:r.p,原值:r.v,单位:'家',来源:r.source})
  }
 }
 const h=$('history');h.replaceChildren();
 if(historyRows.length)h.append(table(['项目 · '+(y-1)+' → '+y,'上年','本年','变化 / 贡献','单位','类型'],historyRows.map(r=>[r.项目,fmt(r.上年),fmt(r.本年),fmt(r.变化),r.单位,r.类型])));
 else h.append(el('p','缺少连续两期同口径数据，暂停历史归因。'));
 if(snapshot.share)h.append(el('p',y+' 年末四家网络覆盖代理 '+fmt(snapshot.share)+'%'));
 $('raw').replaceChildren(table(['公司','指标','期间','原值','单位','类型','证据'],record.map(x=>[x.公司,x.指标,x.期间,fmt(x.原值),x.单位,x.类型||'Reported',link('查看',x.来源)])))
}
function setup(values={}){
 const m=$('model').value,names=templates[m][4].split(' '),cons=m==='consolidation';
 if(['ivd','medical-devices'].includes(m))names.push('首项收入占比');
 if(cons)names.push('初始门店覆盖','模拟年数');
 names.push('确认时差与库存影响','汇率影响','合并范围影响','情景利润率');
 const defaults={'首项收入占比':(snapshot.weight??.5)*100,'初始门店覆盖':snapshot.share??5,'模拟年数':5,'新店爬坡至成熟店比例':50,'情景利润率':10};
 $('inputs').replaceChildren();assumptions={};
 for(const k of names){
  const lab=el('label',k+(k==='模拟年数'?'':' (%)')),input=el('input');input.type='number';input.step='any';input.value=Number.isFinite(values[k])?values[k]:+(defaults[k]||0).toFixed(4);
  input.oninput=draw;lab.append(input);$('inputs').append(lab);assumptions[k]=input
 }
 $('rule').textContent='起始收入指数 100。各增长率按 (1 + 变动率) 连乘，末三项调整独立相乘。利润为收入指数 × 假设利润率。默认 10% 仅为演算。'+({ivd:'按基期试剂占比加权试剂与仪器。','medical-devices':'先按设备占比加权量价和服务，再乘组合变化。',pharmacy:'同店系数 × (1 + 新开率 × 爬坡率 − 闭店率 + 并购率)。',consolidation:'连锁店数按自建净增与并购之和增长。覆盖按全国与连锁店数增长比推演。'}[m]||'');
 draw()
}
function params(){return Object.fromEntries(Object.entries(assumptions).map(([k,input])=>[k,input.valueAsNumber]))}
function draw(){
 const a=params(),m=$('model').value,host=$('scenario');scenarioRows=[];host.replaceChildren();
 const stop=()=>host.append(el('p','参数无效或覆盖率超出 0–100%，请调整假设。'));
 if(Object.values(a).some(x=>!Number.isFinite(x)||Math.abs(x)>1000)||Object.entries(a).some(([k,x])=>k!=='情景利润率'&&x< -100||/(占比|比例|爬坡|初始|新开)/.test(k)&&(x<0||x>100))||a.模拟年数!=null&&(!Number.isInteger(a.模拟年数)||a.模拟年数<1||a.模拟年数>30))return stop();
 const arr=Object.values(a).map(x=>x/100),[x,y,z,w,u]=arr,adjust=arr.slice(-4,-1).reduce((p,r)=>p*(1+r),1);
 const g=(dx=0,dy=0)=>{
  const first=1+x+dx;
  if(m==='ivd')return w*first*(1+y+dy)+(1-w)*(1+z);
  if(m==='medical-devices')return (u*first*(1+y+dy)+(1-u)*(1+z))*(1+w);
  if(m==='pharmacy')return first*(1+(y+dy)*z-w+u);
  if(m==='consolidation')return (1+y+dx+z)*(1+w+dy);
  return first*(1+y+dy)*arr.slice(2,-4).reduce((p,r)=>p*(1+r),1)
 };
 const cons=m==='consolidation',n=a.模拟年数||1;
 if(cons&&x<=-1||g()<0)return stop();
 for(let i=1;i<=n;i++){
  const share=cons?a.初始门店覆盖*((1+y+z)/(1+x))**i:null;
  if(cons&&(share<0||share>100)){scenarioRows=[];return stop()}
  const v=100*(g()*adjust)**i;
  scenarioRows.push({模拟年:i,收入指数:v,利润折合基期收入点数:v*arr.at(-1),门店覆盖百分比:share,敏感参数减1pp:(cons?y:x)>=-.99&&g(-.01)>=0?100*(g(-.01)*adjust)**i:null,敏感参数加1pp:100*(g(.01)*adjust)**i})
 }
 host.append(el('p','情景假设 · 敏感性仅改变'+(cons?'自建净增率':'首项参数')+' ±1 个百分点，其他保持不变。'),table(['模拟年','收入指数','利润点数','覆盖 %','−1pp 收入','+1pp 收入'],scenarioRows.map(x=>Object.values(x).map(fmt))))
 const keys=Object.keys(a),xk=keys[cons?1:0],yk=keys[cons?3:1],steps=[-1,0,1];
 const grid=steps.map(d=>{
  const values=steps.map(e=>{
   const amount=g(d/100,e/100);
   const invalid=amount<0||a[xk]+d< -100||a[yk]+e< -100||m==='pharmacy'&&(a[yk]+e<0||a[yk]+e>100)||cons&&a.初始门店覆盖*((1+y+d/100+z)/(1+x))**n>100;
   const v=invalid?null:100*(amount*adjust)**n;
   scenarioRows.push({模拟年:n,敏感性横轴:yk,敏感性纵轴:xk,行变化pp:d,列变化pp:e,敏感性收入指数:v});
   return fmt(v)
  });
  return [fmt(a[xk]+d)+'%',...values]
 });
 host.append(el('h3','双变量敏感性 · 第 '+n+' 年收入指数'),el('p','行按'+xk+'，列按'+yk+'，各变动一个百分点。中心为当前假设，越界留空。'),table([xk+' / '+yk,...steps.map(d=>fmt(a[yk]+d)+'%')],grid))
}
async function start(){
 catalog=(await json('../catalog/data.json')).filter(x=>x.kind==='series');
 for(const [k,[name]] of Object.entries(templates))$('model').add(new Option(name.split(' · ')[0],k));
 $('model').value=Object.hasOwn(templates,q.get('model'))?q.get('model'):'ivd';
 const y=new Date().getFullYear();for(let i=y;i>=2010;i--)$('year').add(new Option(i,i));$('year').value=+q.get('year')>=2010&&+q.get('year')<=y?q.get('year'):String(y-1);
 const id=()=>'health64.model.'+$('model').value+'.'+$('year').value+($('peer').value===templates[$('model').value][2]?'':'.'+$('peer').value);
 async function update(values){
  const tag=++version,m=$('model').value,[name,scope,primary,ids]=templates[m],peer=$('peer');
  const topic=({ivd:'ivd-icl',icl:'ivd-icl'})[m]||m;
  const anchor=m==='ophthalmology'?'outpatients':ids.split(' ')[0];
  const match=catalog.filter(r=>r.topic===topic&&r.metric===anchor&&r.basis!=='H1'&&r.ticker);
  const choices=new Map(match.map(r=>[r.ticker,r.company]));
  if(m==='consolidation'){choices.clear();choices.set(primary,'固定四家')}
  const wanted=peer.dataset.model===m?peer.value:q.get('peer');
  peer.replaceChildren(...[...choices].map(([t,c])=>new Option(c,t)));
  peer.dataset.model=m;peer.value=choices.has(wanted)?wanted:primary;
  const t=peer.value||primary;
  peer.disabled=choices.size<=1;
  history.replaceState(null,'','?model='+m+'&year='+$('year').value+'&peer='+encodeURIComponent(t));for(const k of ['history','raw','inputs','scenario'])$(k).replaceChildren();scenarioRows=[];record=[];historyRows=[];$('scope').textContent=scope;$('note').textContent='载入中…';
  const rows=catalog.filter(r=>m==='consolidation'?r.title==='全国药店数'||multi.includes(r.ticker)&&r.metric==='stores_all':r.topic===topic&&r.ticker===t&&ids.split(' ').includes(r.metric)&&r.basis!=='H1');
  const ready=await Promise.all(rows.map(async r=>({...r,metric:r.title==='全国药店数'?'national':r.metric,rows:await loadSeries(r)})));
  if(tag!==version)return;sim=ready;buildHistory(m,+$('year').value);setup(values);$('note').textContent=name.split(' · ')[0]+' · '+(choices.get(t)||name)+' · 历史值仅读。情景参数单独保存，不写入目录。';$('state').textContent=''
 }
 $('peer').onchange=$('model').onchange=$('year').onchange=()=>update().catch(e=>fail(e));
 $('reset').onclick=()=>{if($('inputs').childElementCount)setup()};
 for(const k of ['save','load','share','out'])$(k).onclick=async()=>{
  const say=t=>$('state').textContent=t;
  try{
   if(!$('inputs').childElementCount)return;if(k==='load'){const s=localStorage.getItem(id());if(s)setup(JSON.parse(s));return say(s?'已恢复':'本机未保存')}
   if(!scenarioRows.length)return say('请先修正参数');
   if(k==='save'){localStorage.setItem(id(),JSON.stringify(params()));return say('已保存至当前浏览器')}
   if(k==='share'){const u=location.href.split('#')[0]+'#scenario='+encodeURIComponent(JSON.stringify(params()));try{await navigator.clipboard.writeText(u);say('已复制包含本页假设的公开链接')}catch{prompt('公开假设链接',u)}return}
   exportCsv('drivers-'+$('model').value+'.csv',[...record,...historyRows,...Object.entries(params()).map(([参数,假设])=>({参数,假设})),...scenarioRows].map(r=>({模型:$('model').value,公司代码:$('peer').value,年度:$('year').value,方法:$('scope').textContent+' '+$('rule').textContent+' 中点分解，交叉项各半。'+($('model').value==='consolidation'?'敏感参数为自建净增率':'敏感参数为首项'),...r})))
  }catch{say('本地存储不可用')}
 };
 let shared={};try{shared=JSON.parse(new URLSearchParams(location.hash.slice(1)).get('scenario')||'{}')||{}}catch{}
 await update(shared)
}
start().catch(e=>fail(e))
