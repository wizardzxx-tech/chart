import {coverageRows,franchiseSeries,quarterName,quarterOrdinal} from './commercial.js';

const names={world:'全球',US:'美国',ROW:'美国以外'};
const colors={humira:'#496b87',skyrizi:'#50836b',rinvoq:'#ac733d',total:'#183c53',successor:'#74668a'};

export function setupCommercial(api){
  const {el,safe,source,num,exportCsv,imageExport,plotConfig}=api;
  const db=api.data();
  const {Plotly}=globalThis;
  let franchise=[],coverage=[];
  const provenance=ids=>[...new Set(ids.map(id=>db.sources[id]?.url).filter(Boolean))].join(' | ');
  function drawFranchise(){
    const region=el('franchise-region').value, window=el('franchise-window').value, changes=el('franchise-mode').value==='changes';
    franchise=franchiseSeries(db,window,region);
    const labels=window==='annual'?franchise.map(x=>x.period):
      Array.from({length:(franchise.at(-1)?.ordinal??-1)-(franchise[0]?.ordinal??0)+1},(_,i)=>quarterName(franchise[0].ordinal+i));
    const byPeriod=new Map(franchise.map(r=>[r.period,r]));
    const series=changes?[
      ['humira_change','Humira 增减','bar',colors.humira],['successor_change','Skyrizi + Rinvoq 增减','bar',colors.skyrizi],
      ['total_change','组合净变化','scatter',colors.total],
    ]:[
      ['humira','Humira','scatter',colors.humira],['skyrizi','Skyrizi','scatter',colors.skyrizi],
      ['rinvoq','Rinvoq','scatter',colors.rinvoq],['successor','Skyrizi + Rinvoq','scatter',colors.successor],
      ['total','组合合计','scatter',colors.total],
    ];
    const traces=series.map(([key,name,type,color])=>({type,name,x:labels,y:labels.map(p=>byPeriod.get(p)?.[key]??null),
      ...(type==='bar'?{marker:{color}}:{mode:'lines+markers',connectgaps:false,line:{color,width:key.includes('total')?2.6:1.8},
        marker:{size:3}}),hovertemplate:'%{x} · %{y:,.0f} 百万美元<extra>%{fullData.name}</extra>'}));
    const events=(db.commercial.launch_events||[]).filter(e=>region==='world'||region===e.region||region==='ROW'&&e.region!=='US');
    function plottedPeriod(event){return window==='annual'?event.period.slice(0,4):event.period;}
    const marks=events.filter(e=>labels.includes(plottedPeriod(e)));
    const description=events.map(e=>`${safe(e.date)} ${safe(e.region)} · ${safe(e.brand)} 实际上市 ${source(e.source_id,'来源')}`).join('　');
    el('franchise-note').innerHTML=`${safe(names[region])} · 百万美元。${changes?'对照同期四个季前或上年。': '黑色组合线仅在三款药同期间均有可核实数据时显示。'} ${description}`;
    const host=el('franchise-plot');
    if(Plotly&&franchise.length){
      Plotly.react(host,traces,{height:415,barmode:'relative',margin:{l:66,r:20,b:75,t:36},font:{size:12,color:'#173143'},
        xaxis:{type:'category',nticks:11,tickangle:-35},yaxis:{title:'销售额（百万美元）',zeroline:true},legend:{orientation:'h',y:-.25},
        shapes:marks.map(e=>({type:'line',xref:'x',yref:'paper',x0:plottedPeriod(e),x1:plottedPeriod(e),y0:0,y1:1,line:{color:'#8d5a43',dash:'dot'}})),
        annotations:marks.map(e=>({xref:'x',x:plottedPeriod(e),yref:'paper',y:1.07,text:`${e.region} · ${e.brand}`,showarrow:false,font:{size:10}}))},plotConfig());
    }
    el('franchise-png').disabled=!Plotly||!franchise.length;
  }

  function drawCoverage(){
    const n=el('coverage-window').value;
    const region=el('coverage-region').value;
    const productIds=new Set(db.commercial.coverage_products);
    const periods=db.sales.filter(r=>r.window==='quarter'&&productIds.has(r.product_id)).map(r=>quarterOrdinal(r.period));
    const min=Math.min(...periods),max=Math.max(...periods);
    const first=n==='all'?min:Math.max(min,max-Number(n)+1);
    const quarters=Array.from({length:max-first+1},(_,i)=>quarterName(max-i));
    const rows=coverageRows(db,region,quarters);
    coverage=rows.flatMap(r=>quarters.map((p,i)=>{
      const x=r.cells[i];
      return {product:r.brand,period:p,region,amount_million:x?.million??null,currency:x?.currency??null,
        status:x?'available':r.first&&p>=r.first?'missing':'outside_confirmed_coverage',
        verified_at:x?.verified_at||r.years,formula:x?.derivation?.formula||null,
        source:x?provenance(x.source_ids||[x.source_id]):null};
    }));
    el('coverage-table').innerHTML=`<p class="muted">显示已核实的产品净销售。表中空白表示期内未取得该口径。各期原件可直接打开。</p>
      <div class="table-wrap"><table class="ii-table cover-matrix"><thead><tr>${['产品','已覆盖 / 缺口','最新核实',...quarters].map(x=>`<th>${safe(x)}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(r=>`<tr><th scope="row">${safe(r.brand)}</th><td>${r.count} 季 · ${r.missing.length} 缺口<small>${safe(r.first||'—')} 至 ${safe(r.latest||'—')}</small></td>
      <td>${safe(r.years||'—')}</td>${r.cells.map((x,i)=>x?`<td class="cover-ok" data-period="${quarters[i]}">${source(x.source_id,`${num(x.million,1)} ${x.currency}`)}${x.derivation?'<small>推导 Q4</small>':''}</td>`:
        `<td data-period="${quarters[i]}" class="cover-gap">${r.first&&quarters[i]>=r.first?'缺失':'—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  for(const field of ['franchise-region','franchise-window','franchise-mode'])el(field).addEventListener('change',drawFranchise);
  el('franchise-csv').addEventListener('click',()=>exportCsv('abbvie-franchise.csv',franchise.map(r=>({...r,source:provenance(r.source_ids)}))));
  el('franchise-png').addEventListener('click',()=>imageExport('franchise-plot','abbvie-franchise'));
  el('coverage').addEventListener('toggle',()=>{if(el('coverage').open)drawCoverage();});
  for(const field of ['coverage-region','coverage-window'])el(field).addEventListener('change',drawCoverage);
  el('coverage-csv').addEventListener('click',()=>exportCsv('immunology-quarter-coverage.csv',coverage));
  drawFranchise();
}

export function renderDevelopment(api){
  const {el,safe,source,num}=api;
  const db=api.data();
  const dealRows=db.deals||[], events=db.immunology_catalysts||[];
  const asset=id=>db.molecules[id]?.name||id;
  function table(head,rows){return '<div class="table-wrap"><table class="ii-table"><thead><tr>'+head.map(x=>'<th>'+safe(x)+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
  const amount=(r,key)=>r[key]==null?'—':safe(`${num(r[key],0)} ${r.currency}m`);
  el('ibd-deal-table').innerHTML=table(['药物','交易结构 / 地区','首付款','收购对价','收购净现金流出','认股权证公告值','潜在里程碑','已披露实付','分成 / 备注','原件'],
    dealRows.map(r=>[safe(r.program_label||(r.asset_ids||[r.molecule_id]).map(asset).join(' + ')),safe(r.structure+' · '+r.territory),
      amount(r,'upfront_million'),amount(r,'acquisition_million'),amount(r,'net_acquisition_cash_outflow_million'),
      amount(r,'equity_announced_million'),amount(r,'combined_milestones_million'),
      amount(r,'cash_received_million'),safe([r.note,r.royalty].filter(Boolean).join(' ')),source(r.source_id,'披露原件')]));
  el('ibd-catalyst-table').innerHTML=table(['药物 / 试验','事件','日期或期间','依据','来源'],events.map(r=>[
    safe((r.asset_ids||[r.molecule_id]).map(asset).join(' / ')+' · '+(r.trial_ids||[r.trial_id]).join(' / ')),safe(r.label||'登记主要完成'),safe(r.period),
    safe(r.date_basis==='registry estimated primary completion'?'登记预计完成；读出时间待公司确认':r.date_basis),source(r.source_id,'原件')]));
}
