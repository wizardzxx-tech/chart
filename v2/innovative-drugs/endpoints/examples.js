import {el, escape, fmt, sourceLink} from '../components.js';
import {loadEndpoints} from '../endpoint-guide.js';

const {sources}=await loadEndpoints();
const signed=x=>(x>0?'+':'')+fmt(x);
const skin=(active,control)=>`应答率差 ${signed(active-control)} 个百分点`;
const examples=[
  {id:'cdr-sb',name:'CDR-SB · 绝对差与相对减缓',labels:['治疗组恶化（分）','安慰剂组恶化（分）'],values:[1.21,1.66],max:18,source:'clarity',
    note:'CLARITY AD · 相对减缓用同访视安慰剂组的恶化幅度作分母。正式组间差以原文模型为准。',
    calc:(a,b)=>`变化差 ${signed(a-b)} 分 · ${b>0?`相对减缓 ${signed(100*(b-a)/b)}%`:'对照组无恶化，相对减缓无定义'}`},
  {id:'easi75',name:'EASI-75 · 应答率差',labels:['活性治疗组应答率（%）','活性对照组应答率（%）'],values:[72.4,62.6],max:100,source:'headsup',
    note:'Heads Up 更正主分析 · 这里相减的是表中四舍五入的应答率。原文调整后差值为 9.7 个百分点。',calc:skin},
  {id:'pasi90',name:'PASI-90 · 应答率差',labels:['治疗组应答率（%）','活性对照应答率（%）'],values:[84.5,70],max:100,source:'eclipse',
    note:'ECLIPSE 第 48 周 · 输入两组达到 PASI 改善至少 90% 的受试者比例。',calc:skin},
  {id:'aaer',name:'AAER · 绝对事件率与相对效应',labels:['治疗组（次／人年）','安慰剂组（次／人年）'],values:[0.93,2.10],source:'nav',
    note:'NAVIGATOR · 粗略相对差由展示值计算。原文正式模型 RR 为 0.44。',
    calc:(a,b)=>`事件率差 ${signed(a-b)} 次／人年 · ${b>0?`粗略相对下降 ${signed(100*(1-a/b))}%`:'对照率为零，相对效应无定义'}`},
  {id:'upcr',name:'UPCR · 由组间几何均值比解读',labels:['模型组间比值'],values:[0.502],source:'rainier',
    note:'RAINIER · 使用论文的 −49.8% 相对效应倒算示范比值 0.502。原文报告 CI −58.6% 至 −39.2%；两组较基线 −52.0% 与 −4.3% 可在原文查阅。',calc:a=>`相对安慰剂变化 ${signed(100*(a-1))}%`}
];
const host=el('endpoint-calculators');
for(const e of examples){
  const form=document.createElement('form');
  form.id=`interpret-${e.id}`;
  form.innerHTML=`<h3>${escape(e.name)}</h3><div class="endpoint-inputs">${e.values.map((v,i)=>
    `<label>${escape(e.labels[i])}<input type="number" value="${v}" min="${e.id==='upcr'?0.0001:0}" ${e.max?`max="${e.max}"`:''} step="any" required></label>`).join('')}</div>
    <output aria-live="polite"></output><p class="muted">${escape(e.note)} ${sourceLink(sources[e.source].url,'原文')}</p>`;
  form.addEventListener('submit',event=>event.preventDefault());
  const values=form.querySelectorAll('input'),output=form.querySelector('output');
  const update=()=>{output.value=form.checkValidity()?e.calc(...[...values].map(input=>input.valueAsNumber)):'请输入范围内的数值。';};
  form.addEventListener('input',update);update();host.append(form);
}
