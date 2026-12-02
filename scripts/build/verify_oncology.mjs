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
    assert.match(await page.locator('#hr-note').innerText(),/1 个.*截止日不同/);
    assert.match((await chartData('#hr-chart'))[0].text.join(' '),/2024-01-29.*2026-08-20/);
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
    assert.match(await page.locator('#km-landmark').innerText(),/35\.3/);
    assert.equal((await chartData('#km-chart')).length,2);
    await curves.selectOption('NCT02578680/main/OS/us-label');
    await page.waitForFunction(()=>document.querySelector('#km-note a[href*="keytruda-03.jpg"]'));
    assert.ok(await page.locator('#km-note a').getAttribute('href').then(h=>h.includes('keytruda-03.jpg')));
    await curves.selectOption('NCT02578680/main/OS/5y');
    await page.waitForFunction(()=>document.querySelector('#km-note')?.textContent.includes('RMST 留空'));
    assert.equal((await chartData('#km-chart'))[0].mode,'markers');
    assert.ok(await page.locator('#km-tau').isDisabled());
  },true);
  await check('oncology/filter-exports-and-original',async()=>{
    await page.locator('#sales-product').selectOption('keytruda-qlex');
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
      await page.waitForFunction(()=>document.querySelector('#hr-chart')?.layout?.annotations?.length===1);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.match((await page.locator('#hr-chart').evaluate(g=>g.layout.annotations[0].text)),/HARMONi-2/);
    } finally {
      if(viewport)await page.setViewportSize(viewport);
    }
  },true);
}
