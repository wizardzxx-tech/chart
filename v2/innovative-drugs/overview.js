import {el,escape,fmt,readAsset} from './components.js';
readAsset('summary.json').then(data=>{
  el('sector-snapshot').innerHTML=[
    ['已识别分子',data.tracked_molecules,'研发代号及品牌按分子合并'],
    ['样本临床试验',data.trial_count,'ClinicalTrials.gov 及已核实登记'],
    ['活跃试验涉及分子',data.active_molecules,`活跃试验 ${fmt(data.active_trials)} 项`],
    ['美国首次批准申请',data.fda_initial,'独立 FDA 申请号']
  ].map(([label,n,note])=>`<article class="stat"><span>${escape(label)}</span><strong>${fmt(n)}</strong><small>${escape(note)}</small></article>`).join('');
  el('industry-activity').querySelector('tbody').innerHTML=data.years.map(r=>
    `<tr><th scope="row">${r.year}</th><td>${fmt(r.trials)}</td><td>${fmt(r.china)}</td><td>${fmt(r.fda)}</td></tr>`).join('');
  el('dataset-links').innerHTML=Object.keys(data.table_counts).map(t=>`<a href="data/${t}.json" download>${escape(t)}（${fmt(data.table_counts[t])}）</a>`).join(' · ');
}).catch(error=>{el('sector-snapshot').textContent='暂时无法读取数据 · '+error.message;});
