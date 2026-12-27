import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export async function verifyPostAudit(page, url, check) {
  const navigate = (path) => page.goto(url(path).href, {waitUntil:'domcontentloaded'});
  const activate = async (id) => {
    await page.locator('#'+id).scrollIntoViewIfNeeded();
    await page.locator(`#${id}[data-loaded=true]`).waitFor();
  };
  const downloadText = async (locator) => {
    const event = page.waitForEvent('download');
    await locator.click();
    const file = await event;
    return await readFile(await file.path(),'utf8');
  };
  await check('post-audit/review-queue-and-batches', async () => {
    await navigate('update-center/');
    await page.getByRole('searchbox',{name:'搜索',exact:true}).fill('financials.standard');
    const row = page.locator('[data-update-center] tbody tr');
    const response = await page.request.get(url('update-center/status.json').href);
    const published = (await response.json()).datasets.find((r) => r.dataset_id === 'financials.standard');
    assert.ok(Number.isInteger(published.pending_revision_tasks));
    assert.match(await row.innerText(),new RegExp(`当前开放 ${published.pending_review_tasks} 条`));
    assert.equal(published.coverage.pending_revision,published.subtasks.filter((r) => r.status === 'pending_revision').length);
    await page.locator('#trade-review summary').click();
    await page.locator('#trade-review tbody tr').first().waitFor();
    const batches = await (await page.request.get(url('update-center/trade-review.json').href)).json();
    assert.equal(await page.locator('#trade-review tbody tr').count(),batches.length);
    assert.ok(batches.every((r) => /^[a-f0-9]{64}$/.test(r.original_sha256) && r.event && r.source.startsWith('https://')));
    return `${published.pending_revision_tasks} actual financial tasks and ${batches.length} exact source-event groups`;
  }, true);
  await check('rm61/optional-historical-methods', async () => {
    const pattern='**/public-data/method-references.json*';
    let finish;
    const pending=new Promise(resolve=>{finish=resolve});
    const stall=async route=>{await pending;await route.abort().catch(()=>{});};
    await page.route(pattern,stall);
    try {
      await navigate('ivd-icl/?tariff=jx-202612&code=012205001950000#pricing');
      await page.locator('#price-table[data-revision="jx-202612"] tbody td').first().waitFor();
      assert.match(await page.locator('#price-table').innerText(),/原表名称与方法冲突/);
      await page.locator('#method-status button').waitFor({timeout:15000});
      const csv=await downloadText(page.locator('#price-download button').first());
      assert(csv.includes('250310015-2')&&csv.includes('排除比较'));
      assert.equal(await page.locator('#method-status').getAttribute('data-state'),'failed');
      await page.locator('#basket-controls select').first().scrollIntoViewIfNeeded();
      await page.locator('#basket-table[data-history=ready]').waitFor();
      await page.locator('#basket-controls select').first().selectOption('2');
      const fees=await downloadText(page.locator('#basket-download button'));
      assert(fees.includes('method_status')&&fees.includes('failed')&&fees.includes('141.4')&&!fees.includes('141.399999'));
      return 'Jiangxi current fee and export usable during and after optional resource timeout';
    } finally {finish();await page.unroute(pattern,stall);}
  },true);
  await check('rm61/basket-export-while-loading', async () => {
    const pattern='**/public-data/basket-prior.json*';
    let finish;
    const pending=new Promise(resolve=>{finish=resolve});
    const stall=async route=>{await pending;await route.continue().catch(()=>{});};
    await page.route(pattern,stall);
    try {
      await navigate('ivd-icl/?tariff=jx-202612#pricing');
      await page.locator('#basket-controls select').first().scrollIntoViewIfNeeded();
      await page.locator('#basket-table[data-history=loading]').waitFor();
      const button=page.locator('#basket-download button');
      assert(await button.isDisabled());
      finish();
      await page.locator('#basket-table[data-history=ready]').waitFor();
      const csv=await downloadText(button);
      assert(csv.includes('230')&&csv.includes('ready')&&csv.includes('9505a21aff8c4e8dacc0e97411ab0187'));
      return 'No silent partial download during delayed prior basket fetch';
    } finally {finish();await page.unroute(pattern,stall);}
  },true);
  await check('post-audit/strict-tariffs-and-old-basket', async () => {
    await navigate('ivd-icl/');
    await activate('pricing');
    assert.equal(await page.getByRole('combobox',{name:'跨省价格口径'}).inputValue(),'三级');
    const headers = await page.locator('#cross-prices th').allTextContents();
    assert.equal(headers.length,3);
    const todayCN = new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
    assert.ok(headers.some((s) => s.includes('新疆 · 2026-12-17') &&
      s.includes(todayCN < '2027-02-01' ? '已发布、未生效' : '正式执行')));
    await page.getByRole('combobox',{name:'跨省项目样本'}).selectOption('common');
    assert.ok(await page.locator('#cross-prices tbody tr td a').count() > 0);
    await page.getByRole('combobox',{name:'政策状态',exact:true}).selectOption('draft');
    assert.doesNotMatch(await page.locator('#cross-prices thead').textContent(),/青海/);
    await page.getByRole('combobox',{name:'政策状态',exact:true}).selectOption('missing');
    assert.match(await page.locator('#price-summary').textContent(),/暂无已核价表/);
    assert.ok(await page.locator('#province-matrix tbody tr').count() > 15);
    await page.getByRole('combobox',{name:'政策状态',exact:true}).selectOption('all');
    await page.locator('#basket-controls').scrollIntoViewIfNeeded();
    await page.locator('#basket-table[data-history=ready]').waitFor();
    const qh = page.locator('#basket-table tbody tr').filter({hasText:'青海'});
    assert.deepEqual((await qh.locator('td').allTextContents()).slice(1,7), ['220','176','230','-4.35%','N/A','N/A']);
    assert.match(await qh.innerText(),/固定组合单次检出不得拆分/);
    return 'Comparable hospital grades, common project sample, draft and missing attachment filters, and 230→220 separate-rate comparison';
  }, true);
  await check('post-audit/procurement-and-current-downloads', async () => {
    await navigate('ivd-icl/');
    await activate('vbp');
    const round = page.getByRole('combobox',{name:'协议量轮次'});
    assert.equal(await round.inputValue(),'ah25');
    await page.waitForFunction(() => document.querySelector('#vbp-chart').data?.some((s) => Number.isFinite(s.y[0])));
    const csv = await downloadText(page.locator('#vbp-mix-download').getByRole('button',{name:'下载筛选 CSV'}));
    assert.match(csv,/"revision"/);
    assert.match(csv,/"协议采购量明细"/);
    assert.match(csv,/"ah25"/);
    const pngEvent=page.waitForEvent('download');
    await page.locator('#vbp-mix-download').getByRole('button',{name:'导出图表 PNG'}).click();
    const png=await pngEvent;
    const pngBytes=await readFile(await png.path());
    assert.equal(pngBytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    await page.getByText('中选供应价格',{exact:true}).click();
    await page.getByRole('combobox',{name:'集采轮次',exact:true}).selectOption('ah25');
    await page.locator('#vbp-table tbody a').first().waitFor();
    assert.match(await page.locator('#vbp-supply-note').innerText(),/中选产品供应清单/);
    assert.equal(await round.inputValue(),'ah25');
    await page.getByRole('combobox',{name:'集采轮次',exact:true}).selectOption('jxbiochem');
    await page.waitForFunction(() => document.getElementById('vbp-supply-note').textContent.includes('陕西公布'));
    assert.equal(await round.inputValue(),'ah25');
    assert.match(await page.locator('#vbp-caption').textContent(),/协议采购量明细/);
    return 'Nonempty AH25 default with independent source views, current CSV and actual PNG bytes';
  }, true);
  await check('post-audit/lazy-modules-catalog-and-failure-isolation', async () => {
    const failed = '**/public-data/tariff-index.json*';
    const handler = (route) => route.abort();
    const requested = new Set();
    const listener = (request) => requested.add(new URL(request.url()).pathname.split('/').at(-1));
    page.on('request',listener);
    await page.route(failed,handler);
    try {
      await navigate('ivd-icl/');
      await page.locator('.snapshot-card').first().waitFor();
      assert.ok(!requested.has('reagent-vbp.json'));
      assert.ok(!requested.has('vbp-contracts-ah25.json'));
      assert.ok(!requested.has('financials.standard.json'));
      await page.locator('#pricing').scrollIntoViewIfNeeded();
      await page.locator('#price-summary').getByRole('button',{name:'重试'}).waitFor();
      await activate('ivd');
      assert.equal(await page.getByRole('combobox',{name:'IVD 图表显示'}).inputValue(),'yoy');
    } finally {
      await page.unroute(failed,handler);
      page.off('request',listener);
    }
    await navigate('catalog/?topic=ivd-icl');
    // The full production index can take longer than a compact sector payload to arrive.
    await page.locator('#catalog-rows tr').first().waitFor({timeout:60000});
    await page.getByRole('searchbox',{name:'指标或公司'}).fill('新产业 装机');
    assert.ok(await page.locator('#catalog-rows').getByText('新产业',{exact:true}).count() > 0);
    assert.match(await page.locator('#catalog-count').textContent(),/覆盖首末期/);
    return 'Price-source failure isolated, legacy bulk assets deferred, catalog filtered by IVD & issuer';
  }, true);
}
