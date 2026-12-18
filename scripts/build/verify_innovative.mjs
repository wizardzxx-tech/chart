import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function verifyInnovative(page,url,check){
  const go=async(path)=>{
    const response=await page.goto(url(path).href,{waitUntil:'domcontentloaded'});
    assert.ok(response?.ok());
  };
  const graph=async(id)=>page.waitForFunction(selector=>document.querySelector(selector)?.data?.length>0,id);
  const preset=async(value)=>{
    await page.locator('#clinical-preset').selectOption(value);
    await page.waitForFunction(selected=>{
      const chart=document.querySelector('#efficacy-chart');
      return chart?.dataset.renderedPreset===selected&&chart.dataset.reportReady==='true';
    },value);
  };
  await check('innovative/navigation-and-grain',async()=>{
    await go('');
    assert.equal(await page.locator('#topic-innovative-drugs').getAttribute('href'),'innovative-drugs/');
    assert.equal(await page.locator('.topic-grid a[href*="glp1"]').count(),0);
    await page.locator('#topic-innovative-drugs').click();
    await page.locator('#sector-snapshot strong').first().waitFor();
    assert.ok(Number(await page.locator('#sector-snapshot strong').first().textContent())>=30);
    const path=page.getByRole('link',{name:/GLP-1 与代谢药物/});
    await path.click();
    await graph('#efficacy-chart');
    const summary=await page.evaluate(()=>fetch('../summary.json').then(r=>r.json()));
    const format=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
    for(const [name,currency] of [['novo','DKK'],['lilly','USD']]){
      const value=summary.sales_snapshot[name];
      assert.ok(value.million>0);
      assert.equal(await page.locator('#snapshot-'+name).textContent(),format.format(value.million/1000)+' '+currency+' 十亿');
    }
    return 'One topic card, nested GLP-1, actual issuer revenue and separate currencies';
  },true);
  await check('innovative/clinical-efficacy-and-observed-curves',async()=>{
    await graph('#efficacy-chart');
    await preset('all-modalities');
    assert.equal(await page.locator('#clinical-metric').inputValue(),'placebo_adjusted_weight');
    const data=await page.locator('#efficacy-chart').evaluate(node=>node.data);
    assert.ok(data.some(r=>r.x.some((x,i)=>x===68&&r.y[i]===-12.4)));
    assert.ok(data.some(r=>r.x.some((x,i)=>x===72&&r.y[i]===-17.8)));
    assert.equal(data.filter(r=>r.line?.dash==='dash'&&r.mode==='lines').length,2);
    await page.locator('#clinical-route').selectOption('oral');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data?.some(r=>r.name==='Orforglipron')&&
      !document.querySelector('#efficacy-chart').data?.some(r=>r.name==='Tirzepatide'));
    assert.equal(await page.locator('#efficacy-chart').evaluate(g=>g.data.filter(r=>r.line?.dash==='dash').length),2);
    await page.locator('#clinical-metric').selectOption('weight');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data?.some(r=>r.y.includes(-11.2)));
    await page.locator('.clinical-advanced > summary').click();
    await page.locator('#clinical-benchmark').selectOption('none');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').dataset.reportReady==='true'&&
      !document.querySelector('#efficacy-chart').data?.some(r=>r.line?.dash==='dash'));
    const download=page.waitForEvent('download');
    await page.locator('#clinical-export').getByRole('button',{name:'下载筛选 CSV'}).click();
    const file=await download;
    const csv=await readFile(await file.path(),'utf8');
    assert.match(csv,/NCT05869903/);
    assert.match(csv,/\-11\.2/);
    assert.doesNotMatch(csv,/NCT04184622/);
    await page.locator('#efficacy-chart').evaluate(node=>{
      const trace=node.data.find(r=>r.name==='Orforglipron');
      node.emit('plotly_click',{points:[{customdata:trace.customdata.find(id=>id.startsWith('NCT05869903'))}]});
    });
    await page.locator('#clinical-detail a[href*="NCT05869903"]').waitFor();
    assert.match(await page.locator('#clinical-detail').textContent(),/ATTAIN-1/);
    return 'STEP 1 −12.4 ppt, SURMOUNT-1 −17.8 ppt, 2 digitized traces, oral/absolute filters, CSV and source detail';
  },true);
  await check('innovative/clinical-report-layout-and-export',async()=>{
    await go('innovative-drugs/glp1/');
    const chart=page.locator('#efficacy-chart');
    const ready=()=>page.waitForFunction(()=>document.querySelector('#efficacy-chart')?.dataset.reportReady==='true');
    await ready();
    assert.equal(await page.locator('#clinical-presentation').inputValue(),'report');
    const report=()=>chart.evaluate(g=>{
      const entries=[...g.querySelectorAll('.annotation')].slice(1);
      const boxes=entries.map(n=>n.querySelector('.annotation-text-g').getBoundingClientRect());
      const overlaps=boxes.filter((a,i)=>boxes.slice(i+1).some(b=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom));
      return {width:g.clientWidth,height:g.clientHeight,left:g.layout.xaxis.range[0],overlaps:overlaps.length,
        labels:Number(g.dataset.reportLabels), text:entries.map(n=>n.textContent).join('\n'),
        expected:g.data.filter(t=>t.mode==='markers'&&t.x[0]!=null).reduce((sum,t)=>sum+t.x.length,0)};
    });
    const desktop=await report();
    assert.equal(desktop.labels,desktop.expected);
    assert.equal(desktop.overlaps,0);
    assert.equal(desktop.left,0);
    assert.ok(desktop.height>=600);
    assert.match(desktop.text,/GSBR-1290\s*120 mg · Ph II · −11\.3 pp/);
    assert.match(desktop.text,/Orforglipron\s*36 mg · Ph III · −9\.1 pp/);
    assert.match(desktop.text,/terminated/);
    assert.match(desktop.text,/SURMOUNT-1 · 数字化访视均值/);
    const image=page.waitForEvent('download');
    await page.locator('#clinical-export').getByRole('button',{name:'导出图表 PNG',exact:true}).click();
    const png=await readFile(await (await image).path());
    assert.equal(png.subarray(1,4).toString(),'PNG');
    assert.equal(png.readUInt32BE(16),desktop.width*2);
    assert.equal(png.readUInt32BE(20),desktop.height*2);
    await chart.evaluate(g=>window.Plotly.relayout(g,{'xaxis.range':[16,65]}));
    await page.waitForFunction(expected=>{
      const g=document.querySelector('#efficacy-chart');
      return g.dataset.reportReady==='true'&&Number(g.dataset.reportLabels)<expected;
    },desktop.expected);
    assert.equal((await report()).overlaps,0);
    await chart.evaluate(g=>window.Plotly.relayout(g,{'xaxis.range':[0,104]}));
    await page.waitForFunction(expected=>Number(document.querySelector('#efficacy-chart').dataset.reportLabels)===expected,desktop.expected);
    const originalSize=page.viewportSize();
    try{
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>{
        const graph=document.querySelector('#efficacy-chart');
        return Number(graph.dataset.reportWidth)===graph.clientWidth&&graph.clientWidth<390&&
          document.documentElement.scrollWidth<=innerWidth;
      });
      await ready();
      const mobile=await report();
      assert.equal(mobile.overlaps,0);
      assert.equal(mobile.labels,mobile.expected);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"mobile document overflows viewport");
    }finally{await page.setViewportSize(originalSize);}
    await preset('full-dataset');
    await chart.evaluate(g=>{
      const trace=g.data.find(t=>t.name==='HRS9531');
      const id=trace.customdata.find(v=>v.includes('NCT06841445/main-dose2')&&v.includes('/efficacy/'));
      g.emit('plotly_click',{points:[{customdata:id}]});
    });
    const coincident=page.locator('#clinical-detail').getByRole('button',{name:/50 mg/});
    await coincident.click();
    assert.match(await page.locator('#clinical-detail strong').textContent(),/50 mg/);
    await page.locator('#clinical-population').selectOption('obesity-t2d');
    await page.waitForFunction(()=>document.querySelector('#clinical-context').textContent.includes('当前筛选人群'));
    await page.locator('#clinical-population').selectOption('obesity-no-t2d');
    await page.locator('.clinical-advanced > summary').click();
    await page.locator('#clinical-comparison').selectOption('strict');
    await page.waitForFunction(()=>document.querySelector('#clinical-context').textContent.includes('严格可比')&&
      document.querySelector('#efficacy-chart').data.some(t=>t.name==='Orforglipron'&&t.y.includes(-11.5)));
    assert.equal(await chart.evaluate(g=>g.data.find(t=>t.name==='Orforglipron').y.includes(-11.5)),true);
    await page.locator('#clinical-comparison').selectOption('descriptive');
    await page.locator('#clinical-from').fill('');
    await page.locator('#clinical-from').dispatchEvent('change');
    await page.locator('#clinical-until').fill('');
    await page.locator('#clinical-until').dispatchEvent('change');
    await page.locator('#clinical-view').selectOption('curves');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data.some(t=>t.name.startsWith('VCT220')&&t.x.length===7));
    return 'Report labels, desktop/mobile collision check, original-sized PNG, population mismatch, estimand matching and VCT220 visits';
  },true);
  await check('innovative/clinical-research-selection',async()=>{
    await go('innovative-drugs/glp1/');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart')?.dataset.renderedPreset==='oral-landscape');
    const snapshot=()=>page.locator('#efficacy-chart').evaluate(g=>({
      refs:g.data.filter(t=>t.mode==='lines'&&t.line?.dash==='dash').map(t=>t.name),
      points:g.data.filter(t=>t.mode==='markers').flatMap(t=>t.customdata||[]),
      values:g.data.filter(t=>t.mode==='markers').flatMap(t=>t.y.filter(Number.isFinite)),
      annotations:g._fullLayout.annotations.filter(a=>a.name).map(a=>a.text)
    }));
    const oral=await snapshot();
    assert.equal(oral.refs.length,2);
    assert.ok(oral.points.length>=20&&oral.points.length<=35,JSON.stringify(oral.points));
    assert.equal(await page.locator('#clinical-route').inputValue(),'oral');
    assert.ok(oral.points.some(id=>id.startsWith('NCT05051579/main-dose3/')&&id.includes('/26/')));
    assert.ok(!oral.points.some(id=>id.startsWith('NCT05051579/main-dose4/')));
    assert.ok(oral.points.some(id=>id.startsWith('NCT05869903/o36/')&&id.includes('/treatment regimen/')));
    assert.ok(oral.annotations.some(s=>s.includes('−9.1 pp · TR')));
    assert.ok(oral.annotations.some(s=>s.includes('−11.4 pp · TP')));
    assert.ok(oral.annotations.some(s=>s.includes('−11.3 pp · Efficacy')));
    assert.ok(oral.annotations.some(s=>s.includes('· Obs')));
    const idsUnchanged=await page.evaluate(async()=>{
      const [library,arms,results,molecules,rules]=await Promise.all([
        import('../clinical-research.js'), ...['trial_arms','trial_results','molecules','clinical_report_selection']
          .map(key=>fetch('../data/'+key+'.json').then(r=>r.json()).then(r=>r.records))
      ]);
      const armBy=new Map(arms.map(row=>[row.id,row]));
      const molBy=new Map(molecules.map(row=>[row.id,row]));
      const sample=results.filter(row=>row.arm_id.startsWith('NCT05051579/')&&row.metric==='placebo_adjusted_weight')
        .map(row=>({...row,arm:armBy.get(row.arm_id),molecule:molBy.get(armBy.get(row.arm_id).molecule_id)}));
      const evidence=Map.groupBy(rules,r=>r.trial_id);
      return library.representativeResults(sample,evidence).map(r=>r.id).join(',')===
        library.representativeResults(sample.map(r=>({...r,value:-r.value})).reverse(),evidence).map(r=>r.id).join(',');
    });
    assert.equal(idsUnchanged,true);
    await preset('all-modalities');
    const all=await snapshot();
    assert.ok(all.points.length>oral.points.length&&all.points.length<=35);
    assert.ok(all.points.some(id=>id.startsWith('NCT04881760/r12/')&&id.includes('/24/')));
    assert.ok(!all.points.some(id=>id.startsWith('NCT04881760/r12/')&&id.includes('/48/')));
    await preset('full-dataset');
    const full=await snapshot();
    assert.ok(full.points.length>all.points.length);
    assert.ok(full.points.some(id=>id.startsWith('NCT05869903/o36/')&&id.includes('/efficacy/')));
    assert.ok(full.points.some(id=>id.startsWith('NCT05051579/main-dose4/')&&id.includes('/36/')));
    assert.ok(full.annotations.some(s=>s.includes('−11.5 pp · Efficacy')));
    const table=await page.evaluate(()=>fetch('../data/trial_results.json').then(d=>d.json()));
    assert.ok(table.records.length>=354);
    return `${oral.points.length} oral and ${all.points.length} all-modality selected points, ${full.points.length} fully scoped points, ${table.records.length} source rows`;
  },true);
  await check('innovative/benchmark-gap-values-and-provenance',async()=>{
    await go('innovative-drugs/glp1/');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart')?.dataset.renderedPreset==='oral-landscape');
    await page.locator('#clinical-gap > summary').click();
    const table=page.locator('#clinical-gap-table');
    const orfo=table.locator('tbody tr').filter({hasText:'Orforglipron'}).filter({hasText:'36 mg'});
    const checkRow=async(reference,week,gap,status)=>{
      const row=orfo.filter({hasText:reference}).filter({has:page.getByRole('cell',{name:week,exact:true})});
      await row.waitFor();
      assert.equal(await row.locator('td').nth(6).textContent(),gap);
      assert.match(await row.locator('td').nth(8).textContent(),status);
      assert.ok(await row.getByRole('link',{name:'参照'}).getAttribute('href'));
    };
    // Manually recomputed from the published digitized points. At week 26,
    // STEP 1 = -6.62 + 0.75 × (-8.86 + 6.62) = -8.30; candidate = -10.30.
    await checkRow('STEP 1','26','+2',/相邻访视线性插值/);
    await checkRow('STEP 1','72','—',/超出参照访视范围/);
    await checkRow('SURMOUNT-1','72','-9.67',/同周数访视/);
    const download=page.waitForEvent('download');
    await page.locator('#clinical-gap-export button').click();
    const csv=await readFile(await (await download).path(),'utf8');
    assert.match(csv,/候选估计策略/);
    assert.match(csv,/参照左记录ID/);
    assert.match(csv,/参照右数字化误差pt/);
    assert.match(csv,/glp1-linear-within-observed-visits-v1/);
    assert.match(csv,/"0\.75"/);
    assert.match(csv,/超出参照访视范围/);
    await page.locator('#clinical-gap-view').selectOption('scatter');
    await graph('#clinical-gap-chart');
    assert.ok(await page.locator('#clinical-gap-chart').evaluate(g=>g.data.every(t=>
      t.x.every(w=>w<=(t.name.includes('STEP 1')?68:72))&&t.y.every(Number.isFinite))));
    await page.locator('#clinical-metric').selectOption('weight');
    await page.waitForFunction(()=>document.querySelector('#clinical-gap-chart').data?.some(t=>
      t.hovertext.some(v=>v.includes('候选 -12.3'))));
    return 'Recomputed +2.00 pp and −9.67 pp, no extrapolation, filter-aware scatter and versioned CSV brackets';
  },true);
  await check('innovative/compact-mobile-and-complete-png',async()=>{
    const original=page.viewportSize();
    try{
      await page.setViewportSize({width:390,height:844});
      await go('innovative-drugs/glp1/');
      await page.waitForFunction(()=>document.querySelector('#efficacy-chart')?.dataset.renderedPreset==='oral-landscape');
      const chart=page.locator('#efficacy-chart');
      const before=await chart.evaluate(g=>({height:g.clientHeight,labels:g.dataset.reportLabels}));
      assert.ok(before.height<1500);
      const png=page.waitForEvent('download');
      await page.getByRole('button',{name:'导出完整剂量与时间点 PNG'}).click();
      const file=await png;
      assert.match(file.suggestedFilename(),/^glp1-clinical-complete\.png$/);
      const buffer=await readFile(await file.path());
      assert.equal(buffer.readUInt32BE(16),3120);
      assert.deepEqual(await chart.evaluate(g=>({height:g.clientHeight,labels:g.dataset.reportLabels})),before);
      assert.equal(await page.locator('#clinical-preset').inputValue(),'oral-landscape');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      return '390px initial view stays compact, exports a 3,120px full report without expanding the visible chart';
    }finally{await page.setViewportSize(original);}
  },true);
  await check('innovative/novo-regional-unit-reconciliation',async()=>{
    await go('innovative-drugs/glp1/?product=ozempic#sales');
    await graph('#sales-chart');
    await page.selectOption('#sales-mode','value');
    const amount=async(region,value)=>{
      await page.selectOption('#sales-region',region);
      await page.waitForFunction(v=>document.querySelector('#sales-chart').data.some(
        t=>t.y[t.x.indexOf('2026Q3')]===v),value);
    };
    await amount('us',19205);
    await amount('intl',10501);
    await amount('world',29706);
    await page.selectOption('#sales-mode','geography');
    await page.waitForFunction(()=>document.querySelector('#sales-chart').data.some(
      t=>Math.abs(t.y[t.x.indexOf('2026Q3')]-19205/29706*100)<1e-7));
    await go('drugs/?view=trade&kind=销售与同比&a=ozempic&b=none&period=quarter&region=us&currency=DKK');
    await page.waitForFunction(()=>document.querySelector('.graph65')?.data?.some(
      t=>t.y[t.customdata.indexOf('2026Q3')]===19205));
    return 'Novo Ozempic 2026Q3, million DKK: US 19205 + International 10501 = 29706';
  },true);
  await check('innovative/sales-period-and-pipeline',async()=>{
    await go('innovative-drugs/glp1/?product=mounjaro#sales');
    await graph('#sales-chart');
    assert.equal(await page.locator('#sales-product').inputValue(),'mounjaro');
    assert.equal(await page.locator('#sales-mode').inputValue(),'yoy');
    await page.locator('#sales-mode').selectOption('value');
    await page.waitForFunction(()=>document.querySelector('#sales-chart').data?.some(r=>r.y.includes(10723)));
    await page.locator('#pipeline-open summary').click();
    await page.locator('#pipeline-search').fill('NCT04184622');
    await page.locator('#pipeline-state').selectOption('all');
    await page.locator('#pipeline-table tbody a[href*="NCT04184622"]').waitFor();
    assert.equal(await page.locator('#pipeline-table tbody tr').count(),1);
    await page.locator('#market-open summary').click();
    await page.locator('#market-content').getByRole('heading',{name:'CMS Part D 公共数据'}).waitFor();
    assert.match(await page.locator('#market-content').textContent(),/2024/);
    return 'Mounjaro USD 10,723 million, pipeline filter and separately reported CMS spending';
  },true);
  await check('innovative/ibi3042-trial-and-china-milestones',async()=>{
    await go('innovative-drugs/glp1/?molecule=IBI3042#pipeline');
    const row=page.locator('#pipeline-table tbody tr').filter({hasText:'NCT07975344'});
    await row.waitFor();
    await page.locator('#pipeline-phase').selectOption('PHASE1');
    await page.locator('#pipeline-condition').selectOption('t2d');
    assert.equal(await row.count(),1);
    assert.match(await row.innerText(),/IBI3042[\s\S]*活性对照：口服 Semaglutide[\s\S]*PHASE1[\s\S]*糖尿病/);
    assert.equal(await row.locator('a').getAttribute('href'),'https://clinicaltrials.gov/study/NCT07975344');
    await page.locator('#pipeline-search').fill('Semaglutide');
    assert.equal(await row.count(),0);
    await page.locator('#events-open summary').click();
    const events=page.locator('#events-content table').first();
    await events.waitFor();
    for(const [date,drug,action,href] of [
      ['2026-11-10','奥氟格列隆','首次获批','https://www.prnasia.com/story/559357-1.shtml'],
      ['2026-12-04','奥氟格列隆','启动商业供货','https://www.prnasia.com/story/559357-1.shtml'],
      ['2026-11-02','HDM1002','上市申请获受理','https://static.cninfo.com.cn/finalpage/2026-11-04/1225656253.PDF#page=1'],
    ]){
      const event=events.locator('tbody tr').filter({hasText:date}).filter({hasText:drug});
      assert.equal(await event.count(),1);
      assert.match(await event.innerText(),new RegExp(action));
      assert.equal(await event.locator('a').getAttribute('href'),href);
    }
    return 'IBI3042 phase I T2D attribution and three sourced China milestones';
  },true);
}
