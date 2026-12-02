import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function verifyOncology(page,url,check){
  const path='innovative-drugs/beyond-pd1/';
  const chartData=id=>page.locator(id).evaluate(el=>el.data);
  const waitTrace=(id,x)=>page.waitForFunction(([selector,expected])=>
    document.querySelector(selector)?.data?.some(d=>d.x.includes(expected)),[id,x]);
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
    await waitTrace('#hr-chart',.51);
    assert.match(await page.locator('#hr-note').innerText(),/[1-9]\d* 个.*截止日不同/);
    assert.match((await chartData('#hr-chart')).flatMap(r=>r.text).join(' '),/2024-01-29.*2026-08-20/);
    await page.locator('#hr-setting').selectOption('egfr');
    await waitTrace('#hr-chart',.46);
    assert.match(await page.locator('#pfs-only').innerText(),/HARMONi.*345/s);
    assert.ok(!(await chartData('#hr-chart')).flatMap(r=>r.x).includes(.52));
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
    await page.locator('#forest-endpoint').selectOption('PFS');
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
      await page.goto(url(path).href);
      await waitTrace('#hr-chart',.51);
      await page.waitForFunction(()=>document.querySelector('#hr-chart')?.layout?.annotations?.some(a=>a.text.includes('HARMONi-2')));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await page.locator('#hr-chart').evaluate(g=>g.layout.annotations.some(a=>a.text.includes('HARMONi-2'))));
    } finally {
      if(viewport)await page.setViewportSize(viewport);
    }
  },true);
}
