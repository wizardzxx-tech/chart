import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function verifyOncology(page,url,check){
  const path='innovative-drugs/beyond-pd1/';
  const chartData=id=>page.locator(id).evaluate(el=>el.data);
  const waitTrace=(id,x)=>page.waitForFunction(([selector,expected])=>
    document.querySelector(selector)?.data?.some(d=>d.x.includes(expected)),[id,x]);
  async function showAdvanced(){
    const tools=page.locator('#advanced-research');
    if(!await tools.evaluate(e=>e.open))await tools.locator(':scope > summary').click();
  }
  await check('oncology/navigation-and-actual-sales',async()=>{
    await page.goto(url('innovative-drugs/').href);
    await page.locator('a[href="beyond-pd1/"]').click();
    await page.locator('html[data-oncology="ready"]').waitFor();
    const data=await page.evaluate(()=>fetch('research.json').then(r=>r.json()));
    const amount=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(data.sales_snapshot.USD.million/1000);
    assert.ok((await page.locator('#snapshot-stats').innerText()).includes(amount+' USD 十亿'));
    assert.ok(data.survival_analyses.some(r=>r.comparison_id==='NCT05899608/squamous'&&r.endpoint==='PFS'&&r.hr===.7));
    assert.equal(await page.locator('#sales-mode').inputValue(),'yoy');
    await page.locator('#sales-product').selectOption('keytruda-qlex');
    await page.locator('#sales-mode').selectOption('value');
    await page.waitForFunction(()=>document.querySelector('#sales-chart')?.data?.length===1&&document.querySelector('#sales-chart').data[0].y.includes(830));
    const [trace]=await chartData('#sales-chart');
    assert.equal(trace.y[trace.x.indexOf('2026Q3')],830);
    const old=trace.x.indexOf('2025Q3');
    assert.equal(trace.y[old],5);
    assert.ok(!trace.x.includes('2025Q1'));
  },true);
  await check('oncology/forest-and-reported-comparability',async()=>{
    await showAdvanced();
    await waitTrace('#hr-chart',.51);
    assert.match(await page.locator('#hr-note').innerText(),/[1-9]\d* 个.*截止日不同/);
    assert.match((await chartData('#hr-chart')).flatMap(r=>r.text).join(' '),/2024-01-29.*2026-08-20/);
    await page.locator('#hr-setting').selectOption('egfr');
    await waitTrace('#hr-chart',.46);
    assert.match(await page.locator('#pfs-only').innerText(),/HARMONi.*345/s);
    assert.ok(!(await chartData('#hr-chart')).flatMap(r=>r.x).includes(.52));
    await page.locator('#forest-controls summary').click();
    await page.locator('#forest-endpoint').selectOption('OS');
    await waitTrace('#forest-chart',.73);
    assert.match(await page.locator('#forest-table').innerText(),/替换 PD-\(L\)1/);
    await page.locator('[data-cell="sq/pd1-vegf"]').click();
    assert.match(await page.locator('#battlefield-detail').innerText(),/HARMONi-3/);
  },true);
  await check('oncology/km-official-curve-risk-and-landmarks',async()=>{
    const curves=page.locator('#km-curve');
    await curves.selectOption('NCT05184712/main/OS/final');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('2025-04-12'));
    assert.match(await page.locator('#km-note').innerText(),/RMST\(36月\)/);
    await page.locator('#km-landmark').locator('..').locator('summary').click();
    assert.match(await page.locator('#km-landmark').innerText(),/35\.3/);
    assert.equal((await chartData('#km-chart')).length,2);
    await curves.selectOption('NCT02578680/main/OS/us-label');
    await page.waitForFunction(()=>document.querySelector('#km-note a[href*="keytruda-03.jpg"]'));
    assert.ok(await page.locator('#km-note a').getAttribute('href').then(h=>h.includes('keytruda-03.jpg')));
    await curves.selectOption('NCT02578680/main/OS/5y');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('共同观察至'));
    assert.equal((await chartData('#km-chart'))[0].mode,'lines');
    assert.ok(!await page.locator('#km-tau').isDisabled());
    await curves.selectOption('NCT05499390/main/OS/wclc2026');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('2026-08-20'));
    assert.ok((await chartData('#km-chart')).every(r=>r.mode==='lines'&&r.x.at(-1)>42));
    await page.locator('#km-month').fill('36');
    await page.locator('#km-month').press('Tab');
    await page.waitForFunction(()=>document.querySelector('#km-summary')?.textContent.includes('33.1%'));
    assert.match(await page.locator('#km-landmark').innerText(),/57\.9/);
    await curves.selectOption('NCT05870319/main/OS/esmo26');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('RMST 留空'));
    assert.equal((await chartData('#km-chart'))[0].mode,'markers');
    assert.ok(await page.locator('#km-tau').isDisabled());
  },true);
  await check('oncology/optitrop-forest-immature-os-and-termination',async()=>{
    await page.goto(url(path).href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    assert.equal(await page.locator('#battlefield + #research > article').first().getAttribute('id'),'head-to-head');
    assert.equal(await page.locator('#forest-endpoint').inputValue(),'both');
    await waitTrace('#forest-chart',.35);
    await waitTrace('#forest-chart',.49);
    const table=page.locator('#forest-table');
    const lung05=table.locator('tr').filter({hasText:'OptiTROP-Lung05'}).first();
    const lung06=table.locator('tr').filter({hasText:'OptiTROP-Lung06'}).first();
    assert.match(await lung05.innerText(),/0\.35.*0\.26–0\.47.*0\.55.*尚不成熟/s);
    assert.match(await lung06.innerText(),/0\.49.*0\.36–0\.65.*0\.58.*尚不成熟/s);
    assert.match(await lung06.innerText(),/0\.76/);
    assert.match(await table.locator('tr').filter({hasText:'EVOKE-03'}).first().innerText(),/未达预设终点/);
  },true);
  await check('oncology/km-multi-trial-and-risk-truncation',async()=>{
    await showAdvanced();
    await page.locator('#km-curve').selectOption('NCT05499390/main/PFS/ia');
    await page.locator('#km-mode').selectOption('control');
    const addition=page.locator('#km-arm-picker input[data-km-analysis="NCT06448312/main/PFS/ia"]');
    await addition.check();
    await page.locator('#km-threshold').selectOption('20');
    await page.waitForFunction(()=>document.querySelector('#km-note').textContent.includes('截断于')&&document.querySelector('#km-chart')?.data?.length===2);
    const traces=await chartData('#km-chart');
    assert.ok(traces.every(t=>t.x.at(-1)===9));
    assert.ok(traces.every(t=>t.mode==='lines'));
    assert.match(await page.locator('#km-summary').innerText(),/HARMONi-2[\s\S]*OptiTROP-Lung05|OptiTROP-Lung05[\s\S]*HARMONi-2/);
    assert.equal(await page.locator('#km-tau').getAttribute('max'),'9');
    assert.equal(await page.locator('#km-arm-picker input[data-km-analysis="NCT06711900/main/PFS/ia"]').count(),0);
    await page.locator('#km-cross-setting').check();
    await page.locator('#km-arm-picker input[data-km-analysis="NCT06711900/main/PFS/ia"]').check();
    await page.waitForFunction(()=>document.querySelector('#km-note').textContent.includes('跨场景人群不可直接比较'));
    const dl=page.waitForEvent('download');
    await page.locator('#km-export button').filter({hasText:/CSV/}).click();
    const csv=await readFile(await (await dl).path(),'utf8');
    assert.match(csv,/OptiTROP-Lung06.*digitized/);
    assert.match(csv,/原件SHA-256/);
  },true);
  await check('oncology/safety-mapping-and-commercial-scope',async()=>{
    await page.locator('#safety-metric').selectOption('grade3plus_teae');
    await page.waitForFunction(()=>document.querySelector('#safety-table')?.textContent.includes('60.6%'));
    assert.match(await page.locator('#safety-table').innerText(),/OptiTROP-Lung06[\s\S]*47\.6%[\s\S]*60\.6%|OptiTROP-Lung06[\s\S]*60\.6%[\s\S]*47\.6%/);
    await page.locator('#safety-metric').selectOption('treatment_related_ild');
    await page.waitForFunction(()=>document.querySelector('#safety-table')?.textContent.includes('TROPION'));
    await page.locator('#sales-product').selectOption('trodelvy');
    await page.locator('#sales-mode').selectOption('value');
    await page.waitForFunction(()=>document.querySelector('#sales-chart')?.data?.some(t=>t.name==='Trodelvy'&&t.y.includes(506)));
    assert.equal((await chartData('#sales-chart'))[0].y.at(-1),506);
    await page.locator('#sales-window').selectOption('ttm');
    await page.waitForFunction(()=>document.querySelector('#sales-chart')?.data?.[0]?.y.includes(1749));
    await page.locator('#sales-income').selectOption('copromotion');
    await page.locator('#sales-product').selectOption('padcev');
    await page.locator('#sales-window').selectOption('quarter');
    await page.waitForFunction(()=>document.querySelector('#sales-chart')?.data?.some(t=>t.name==='Padcev'&&t.y.includes(47800)));
    assert.equal(await page.locator('#sales-region').inputValue(),'us');
    assert.equal(await page.locator('#sales-currency').inputValue(),'JPY');
  },true);
  await check('oncology/filter-exports-and-original',async()=>{
    await page.locator('#sales-income').selectOption('product');
    await page.locator('#sales-product').selectOption('keytruda-qlex');
    await page.locator('#sales-window').selectOption('quarter');
    await page.locator('#sales-mode').selectOption('value');
    await waitTrace('#sales-chart','2026Q3');
    const download=await Promise.all([page.waitForEvent('download'),page.locator('#sales-export button').filter({hasText:/CSV/}).click()]);
    const csv=await readFile(await download[0].path(),'utf8');
    assert.match(csv,/2026Q3.*830/);
    assert.match(csv,/https:\/\/www\.merck\.com/);
    assert.doesNotMatch(csv,/Tecentriq/);
    const png=await Promise.all([page.waitForEvent('download'),page.locator('#sales-export button').filter({hasText:/PNG/}).click()]);
    assert.equal((await readFile(await png[0].path())).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    const source=page.locator('#history-view a').filter({hasText:'原件'}).first();
    assert.match(await source.getAttribute('href'),/^https:\/\//);
    await page.goto(url('catalog/').href);
    const response=await page.request.get(url('catalog/data.json').href);
    assert.match(await response.text(),/beyond-pd1\/\?product=keytruda-qlex#sales/);
  },true);
  await check('oncology/mobile-report-no-page-overflow',async()=>{
    const viewport=page.viewportSize();
    try {
      await page.setViewportSize({width:390,height:840});
      await page.goto(url(path+'#comparisons').href);
      await waitTrace('#hr-chart',.51);
      await page.waitForFunction(()=>document.querySelector('#hr-chart')?.layout?.annotations?.some(a=>a.text.includes('HARMONi-2')));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await page.locator('#hr-chart').evaluate(g=>g.layout.annotations.some(a=>a.text.includes('HARMONi-2'))));
    } finally {
      if(viewport)await page.setViewportSize(viewport);
    }
  },true);
  await check('oncology/multi-tumor-cohort-and-approvals',async()=>{
    await page.goto(url(path).href);
    await page.locator('#tumor-nav a[href$="tumor=tnbc"]').click();
    await page.locator('html[data-oncology="ready"]').waitFor();
    assert.equal(await page.locator('#tumor-nav [aria-current="page"]').innerText(),'TNBC 三阴性乳腺癌');
    assert.match(await page.locator('#battlefield-matrix').innerText(),/CPS ≥10/);
    await showAdvanced();
    await page.locator('#km-curve').selectOption('NCT02819518/main/PFS/primary');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('2019-12-11'));
    assert.equal((await chartData('#km-chart')).length,2);
    assert.doesNotMatch(await page.locator('#battlefield-matrix').innerText(),/EGFR/);
    await page.locator('#standard-summary summary').click();
    assert.match(await page.locator('#standard-summary-table').innerText(),/2026-06-24/);
    await page.goto(url(path+'?tumor=urothelial#os-maturity').href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    await page.locator('#maturity-trial').selectOption('NCT04223856/main|ITT||ITT');
    await waitTrace('#maturity-chart','2023-08-08');
    assert.match(await page.locator('#maturity-table').innerText(),/359／489/);
    await page.locator('#km-curve').selectOption('NCT04223856/main/OS/ia');
    await page.waitForFunction(()=>document.querySelector('#km-chart')?.data?.length===2);
    assert.match(await page.locator('#km-summary').innerText(),/31\.51/);
    await page.goto(url(path+'?tumor=sclc#km').href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    await page.locator('#km-curve').selectOption('NCT02763579/main/OS/primary');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('2018-04-24'));
    assert.equal((await chartData('#km-chart')).length,2);
  },true);
  await check('oncology/os-test-history-and-audit',async()=>{
    await page.goto(url(path+'#os-maturity').href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    await page.locator('#maturity-trial').selectOption('NCT06396065/main|Full ITT||438');
    await waitTrace('#maturity-chart','2026-06-30');
    const os=(await chartData('#maturity-chart')).find(r=>r.name==='OS');
    assert.deepEqual(os.y,[.79,.78,.76]);
    assert.match(await page.locator('#maturity-table').innerText(),/正式检验 · 未达预设终点/);
    assert.match(await page.locator('#maturity-table').innerText(),/324／/);
    await page.locator('#survival-audit summary').click();
    await page.locator('#audit-table tbody tr').first().waitFor();
    assert.match(await page.locator('#audit-table').innerText(),/9\.11.*9\.82/);
    await page.locator('#km-curve').selectOption('NCT06396065/main/OS/june26');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('2026-06-30'));
    assert.equal((await chartData('#km-chart')).length,2);
  },true);
  await check('oncology/survival-lab-scope-export-and-sales-backfill',async()=>{
    await page.locator('#lab-analysis').selectOption('NCT05499390/main/PFS/ia');
    await page.waitForFunction(()=>document.querySelector('#lab-info')?.textContent.includes('0.53'));
    assert.equal((await chartData('#lab-chart')).length,4);
    const dl=Promise.all([page.waitForEvent('download'),page.locator('#lab-export button').filter({hasText:/CSV/}).click()]);
    const csv=await readFile(await (await dl)[0].path(),'utf8');
    assert.match(csv,/原图数字化/);
    assert.match(csv,/重构估算/);
    await page.locator('#lab-view').selectOption('hazard');
    await page.waitForFunction(()=>document.querySelector('#lab-chart')?.data?.some(t=>t.yaxis==='y2'));
    const res=await page.evaluate(()=>fetch('research.json').then(r=>r.json()));
    for(const [product,value] of [['opdivo',2693],['opdivo-qvantig',133],['yervoy',810]]){
      assert.equal(res.product_sales.find(r=>r.product_id===product&&r.period==='2025Q4'&&r.window==='quarter'&&r.region==='world').million,value);
    }
  },true);
  await check('oncology/table-first-report-and-cohort-integrity',async()=>{
    await page.goto(url(path).href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    const panel=page.locator('#key-readouts');
    assert.ok(await panel.evaluate(e=>e.nextElementSibling.id==='snapshot'));
    assert.equal(await panel.locator('#readout-content > table > thead th').count(),11);
    const rows=panel.locator('.readout-row');
    const initial=await rows.count();
    assert.ok(initial>=6&&initial<=12);
    assert.match(await rows.first().innerText(),/KEYNOTE-024/);
    const immature=rows.filter({hasText:'OptiTROP-Lung05'});
    assert.match(await immature.locator('.readout-pfs-hr').innerText(),/0\.35\s+95% CI 0\.26–0\.47/);
    assert.match(await immature.locator('.readout-os-hr').innerText(),/0\.55/);
    assert.match(await immature.locator('.readout-state').innerText(),/尚不成熟/);
    const global=rows.locator('xpath=self::tr[@data-comparison="NCT06396065/main"]');
    assert.equal(await global.count(),2);
    const pfs=global.filter({hasText:'PFS analysis set'}),os=global.filter({hasText:'Full ITT'});
    assert.match(await pfs.locator('.readout-n').innerText(),/^345$/);
    assert.match(await pfs.locator('.readout-pfs-hr').innerText(),/^0\.52/);
    assert.equal(await pfs.locator('.readout-os-hr').innerText(),'—');
    assert.match(await os.locator('.readout-n').innerText(),/^438/);
    assert.equal(await os.locator('.readout-pfs-hr .readout-value').innerText(),'—');
    assert.match(await os.locator('.readout-pfs-hr').innerText(),/未披露/);
    assert.match(await os.locator('.readout-os-hr').innerText(),/^0\.79/);
    assert.match(await os.locator('.readout-state').innerText(),/未达预设终点/);
    await page.locator('#readout-toggle-all').click();
    assert.ok(await rows.count()>initial);
    await page.locator('#readout-toggle-all').click();
    assert.equal(await rows.count(),initial);
  },true);
  await check('oncology/readout-source-drilldown-and-km-link',async()=>{
    const row=page.locator('#key-readouts tr[data-comparison="NCT06711900/main"]');
    const toggle=row.getByRole('button',{name:'OptiTROP-Lung06'});
    await toggle.focus();
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    const detail=page.locator('#'+await toggle.getAttribute('aria-controls'));
    assert.match(await detail.innerText(),/终点与随访[\s\S]*安全性[\s\S]*47\.6%[\s\S]*亚组/);
    assert.ok(await detail.getByRole('link',{name:'结果原件'}).count()>0);
    await detail.locator('a[data-km-analysis="NCT06711900/main/PFS/ia"]').click();
    assert.equal(await page.locator('#km-curve').inputValue(),'NCT06711900/main/PFS/ia');
    assert.ok(page.url().endsWith('#km'));
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  },true);
  await check('oncology/report-cards-on-mobile-and-tumor-coverage',async()=>{
    const viewport=page.viewportSize();
    try {
      await page.setViewportSize({width:390,height:840});
      for(const [tumor,expected,counts] of [['tnbc','KEYNOTE-355',6],['urothelial','EV-302',4],['sclc','IMpower133',7]]){
        await page.goto(url(path+'?tumor='+tumor).href);
        await page.locator('html[data-oncology="ready"]').waitFor();
        const rows=page.locator('#key-readouts .readout-row');
        assert.equal(await rows.count(),counts);
        assert.ok((await rows.first().innerText()).includes(expected));
        assert.ok(await rows.first().evaluate(e=>getComputedStyle(e).display==='grid'&&e.scrollWidth<=e.clientWidth));
        assert.equal(await rows.first().locator('.readout-arms').isVisible(),false);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
    } finally {
      if(viewport)await page.setViewportSize(viewport);
    }
  },true);
  await check('oncology/taishan-302-cn-after-platinum',async()=>{
    await page.goto(url(path+'?tumor=sclc').href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    await page.selectOption('#readout-region','中国');
    await page.selectOption('#readout-line','2L');
    const row=page.locator('#readout-content [data-comparison="NCT06612151/main"]');
    assert.match(await row.innerText(),/TAISHAN-302[\s\S]*期中分析[\s\S]*中国／铂后复发/);
    await row.locator('button').click();
    const detail=page.locator('.readout-detail-body').first();
    assert.match(await detail.innerText(),/拓扑替康[\s\S]*未与 tarlatamab[\s\S]*已受理/);
    const [book]=await Promise.all([page.waitForEvent('download'),page.click('#readout-xlsx')]);
    const sheet=(await readFile(await book.path())).toString().split('xl/worksheets/sheet2.xml')
      .find(part=>part.includes('NCT06612151')&&part.includes('PFS HR'));
    for(const field of ['拓扑替康','0.29','0.46','期中','https://www.medilinkthera.com/news-details/62'])
      assert.ok(sheet?.includes(field),field);
    await showAdvanced();
    await page.selectOption('#hr-setting','sclc-post-platinum-cn');
    await waitTrace('#hr-chart',0.29);
    assert.equal(await page.inputValue('#hr-control'),'拓扑替康');
    assert.deepEqual((await chartData('#hr-chart')).map(t=>[t.x,t.y]),[[[0.29],[0.46]]]);
    const data=await page.evaluate(()=>fetch('research.json').then(r=>r.json()));
    for(const id of ['NCT07739758','NCT07973901']){
      assert.equal(data.trials.filter(t=>t.id===id).length,1);
      assert.ok(!data.trial_comparisons.some(c=>c.trial_id===id));
      assert.ok(!data.trial_arms.some(a=>a.trial_id===id));
    }
    const event=data.regulatory_events.find(r=>r.application==='CXSS2600135');
    assert.equal(event?.action_kind,'application_accepted');
    assert.equal(event.trial_id,'NCT06612151');
  },true);
  await check('oncology/report-groupings-effect-colors-and-followup',async()=>{
    await page.goto(url(path).href);
    const report=page.locator('#key-readouts');
    await report.locator('.readout-row').first().waitFor();
    assert.equal(await report.locator('#readout-group').inputValue(),'setting');
    assert.match(await report.locator('.readout-group-heading').first().innerText(),/高表达/);
    const grouped=await report.locator('.readout-row').count();
    const failure=report.locator('tr[data-comparison="NCT05609968/main"]');
    assert.match(await failure.locator('.readout-pfs-hr').innerText(),/—\s*未达预设终点/);
    assert.equal(await failure.locator('.readout-pfs-hr').evaluate(e=>e.style.getPropertyValue('--hr-bg')),'');
    const h=report.locator('tr[data-comparison="NCT06396065/main"][data-population="Full ITT"]');
    assert.match(await h.locator('.readout-os-hr').innerText(),/0\.79[\s\S]*随访 0\.76 · 描述性/);
    const tinted=report.locator('tr[data-comparison="NCT06448312/main"] .readout-pfs-hr');
    assert.match(await tinted.evaluate(e=>e.style.getPropertyValue('--hr-bg')),/^rgb\(/);
    await report.locator('#readout-group').selectOption('asset');
    assert.match(await report.locator('.readout-group-heading').first().innerText(),/Pembrolizumab.*Merck/);
    assert.equal(await report.locator('.readout-row').count(),grouped);
  },true);
  await check('oncology/report-forest-displacement-and-review',async()=>{
    const forest=page.locator('#forest-chart');
    await page.waitForFunction(()=>document.querySelector('#forest-chart')?.data?.length===2);
    assert.deepEqual((await forest.evaluate(e=>e.data.map(t=>t.name))),['PFS','OS']);
    assert.equal(await page.locator('#forest-endpoint').inputValue(),'both');
    assert.match(await page.locator('#forest-table').innerText(),/EVOKE-03[\s\S]*未达预设终点/);
    await page.locator('#forest-controls summary').click();
    await page.locator('#forest-endpoint').selectOption('PFS');
    await page.waitForFunction(()=>document.querySelector('#forest-chart')?.data?.length===1);
    assert.equal((await forest.evaluate(e=>e.data[0].name)),'PFS');
    const matrix=page.locator('#displacement-view');
    assert.match(await matrix.innerText(),/替代 PD-\(L\)1/);
    assert.match(await matrix.locator('tr').filter({hasText:'OptiTROP-Lung06'}).innerText(),/保留/);
    const upcoming=await page.locator('#phase3-view').innerText();
    assert.match(upcoming,/公司读出指引[\s\S]*登记预计主要完成日[\s\S]*20[2-3]\d-/);
    await page.locator('#readout-review summary').click();
    assert.match(await page.locator('#readout-review-note').innerText(),/下次审核 \d{4}-\d{2}-\d{2}/);
  },true);
  await check('oncology/advanced-research-deeplinks-and-report-downloads',async()=>{
    const advanced=page.locator('#advanced-research');
    assert.equal(await advanced.evaluate(e=>e.open),false);
    await page.locator('.jump a[href="#km"]').click();
    await page.waitForFunction(()=>document.getElementById('advanced-research').open&&location.hash==='#km');
    await page.goto(url(path+'#survival-lab').href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    assert.equal(await advanced.evaluate(e=>e.open),true);
    await page.locator('#readout-group').selectOption('setting');
    const [xlsx]=await Promise.all([page.waitForEvent('download'),page.locator('#readout-xlsx').click()]);
    const file=await readFile(await xlsx.path());
    assert.match(xlsx.suggestedFilename(),/nsclc-setting-featured\.xlsx$/);
    assert.equal(file.subarray(0,4).toString('hex'),'504b0304');
    assert.match(file.toString(),/xl\/worksheets\/sheet2\.xml[\s\S]*NCT05609968/);
    assert.match(file.toString(),/https:\/\//);
    const [image]=await Promise.all([page.waitForEvent('download'),page.locator('#readout-png').click()]);
    const png=await readFile(await image.path());
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.ok(png.readUInt32BE(16)>=3000&&png.readUInt32BE(20)>=900);
  },true);
  await check('oncology/report-desktop-and-mobile-rendered-screenshots',async()=>{
    const viewport=page.viewportSize();
    try{
      for(const [width,height,tumor] of [[1440,920,'nsclc'],[390,844,'tnbc']]){
        await page.setViewportSize({width,height});
        await page.goto(url(path+'?tumor='+tumor+'#key-readouts').href);
        const report=page.locator('#key-readouts');
        await report.locator('.readout-row').first().waitFor();
        const layout=await report.evaluate(e=>({height:e.getBoundingClientRect().height,width:e.getBoundingClientRect().width,
          page:document.documentElement.scrollWidth,rows:e.querySelectorAll('.readout-group-heading').length}));
        assert.ok(layout.height>height/2&&layout.width<=width&&layout.page<=width&&layout.rows>1);
        if(width===390)await report.locator('.readout-row').first().getByRole('button').click();
        const png=await page.screenshot();
        assert.equal(png.readUInt32BE(16),width);
        assert.equal(png.readUInt32BE(20),height);
      }
    } finally {if(viewport)await page.setViewportSize(viewport);}
  },true);
  await check('oncology/optitrop-breast03-china-first-line',async()=>{
    await page.goto(url(path+'?tumor=tnbc#key-readouts').href);
    await page.locator('html[data-oncology="ready"]').waitFor();
    await page.locator('#readout-line').selectOption('1L');
    await page.locator('#readout-region').selectOption('中国');
    const row=page.locator('#readout-content .readout-row');
    assert.equal(await row.count(),1);
    assert.equal(await row.getAttribute('data-comparison'),'NCT06279364/main');
    assert.match(await row.locator('.readout-n').innerText(),/537/);
    assert.match(await row.locator('.readout-pfs-med').innerText(),/12\.1\s*\/\s*6/);
    assert.match(await row.locator('.readout-pfs-hr').innerText(),/0\.41[\s\S]*0\.32–0\.52/);
    assert.match(await row.locator('.readout-state').innerText(),/尚不成熟/);
    assert.doesNotMatch(await row.locator('.readout-arms').innerText(),/帕博利珠|Pembrolizumab/i);
    await row.locator('.readout-toggle').click();
    const detail=page.locator('#'+await row.locator('.readout-toggle').getAttribute('aria-controls'));
    assert.match(await detail.innerText(),/CTR20240413／NCT06279364/);
    assert.match(await detail.innerText(),/99\.8%[\s\S]*7 人[\s\S]*期中[\s\S]*2026-03-25/);
    assert.match(await detail.innerText(),/2026-07-30[\s\S]*已受理[\s\S]*优先审评/);
    assert.equal(await detail.getByRole('link',{name:/SABCS 2026/}).getAttribute('href'),'https://sabcs.org/events/2026/general-session-1-2/');
    assert.equal(await detail.locator('a[href="https://doi.org/10.1056/NEJMoa2611997"]').count(),1);
    assert.equal(await detail.locator('a[href*="2026073000762.pdf"]').count(),2);
    await page.locator('#readout-region').selectOption('全球');
    assert.equal(await page.locator('#readout-content [data-comparison="NCT06279364/main"]').count(),0);
    const dato=page.locator('#readout-content .readout-row[data-comparison="NCT05374512/main"]');
    assert.match(await dato.innerText(),/中国 · 适应症扩展获批/);
    const toggle=dato.locator('.readout-toggle');
    await toggle.click();
    const label=await page.locator('#'+await toggle.getAttribute('aria-controls')).innerText();
    assert.match(label,/2026-09-29[\s\S]*2026-10-08[\s\S]*标签未限定线次/);
    assert.match(label,/一线 TNBC 未列入支付范围/);
    assert.doesNotMatch(label,/CPS <10|HR\+\/HER2/);
    return 'One China first-line comparison, prespecified interim PFS, immature OS and separate CDE milestones';
  },true);
}
