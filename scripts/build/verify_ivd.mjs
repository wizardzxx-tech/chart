import assert from 'node:assert/strict';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} differs from ${b}`);

export async function verifyIVD(page, url, check) {
  const data = async (path) => {
    const endpoint = url(path);
    let failure;
    for (let i=0; i<3; i++) {
      if (i) endpoint.searchParams.set('verify-retry',i);
      try {
        const response = await page.request.get(endpoint.href,{timeout:12000});
        if (!response.ok()) throw new Error(`HTTP ${response.status()} loading ${path}`);
        return await response.json();
      } catch (error) { failure = error; }
    }
    throw failure;
  };
  await check('ivd-icl/research-and-source-prices', async () => {
    await page.goto(url('').href, {waitUntil: 'domcontentloaded'});
    await page.locator('#topic-ivd-icl').click();
    await page.waitForURL('**/ivd-icl/');
    await page.locator('body[data-ready=true]').waitFor();
    await page.locator('#pricing').scrollIntoViewIfNeeded();
    await page.locator('#pricing[data-loaded=true]').waitFor();
    await page.getByText('收费项目原表',{exact:true}).click();
    const [pricing, vbp] = await Promise.all([data('ivd-icl/public-data/service-prices.json'), data('ivd-icl/public-data/reagent-vbp.json')]);
    const row = pricing.regions.find((r) => r.province === '青海').records.find((p) => p.code === '012205002090000');
    assert.deepEqual([row.prior.prices[0], row.prices[0]], [55, 40]);
    await page.getByRole('searchbox', {name: '搜索收费项目'}).fill(row.code);
    const cells = await page.locator('#price-table tbody tr td').allTextContents();
    assert.deepEqual(cells.slice(3, 6), ['55', '40', '-27.27%']);
    assert.match(await page.locator('#price-summary').textContent(), /2026-12-01 起执行/);
    await page.getByRole('combobox', {name: '地区与状态'}).selectOption('xj-202611');
    assert.match(await page.locator('#price-summary').textContent(), /征求意见稿.*执行日期未定/);
    assert.equal((await page.locator('#price-table tbody tr td').allTextContents())[3], '—');
    assert.equal(pricing.coverage.length, 31);
    assert.ok(pricing.regions.length >= 10);
    const sx=pricing.regions.find(r=>r.id==='sx-202612');
    assert.equal(sx.records.length,783);
    assert.equal(sx.records.filter(r=>r.price_text[0]==='未定'&&r.prices.every(v=>v===null)).length,96);
    assert.equal(new Set(pricing.regions.map(r => r.province)).size, pricing.regions.length);
    const region = page.getByRole('combobox', {name: '地区与状态'});
    await page.getByRole('searchbox', {name: '搜索收费项目'}).fill('012206000750000');
    const tariff = () => page.locator('#price-table tbody tr td').nth(4).textContent();
    assert.equal(await tariff(), '34');
    await region.selectOption('xj-202612');
    assert.equal(await tariff(), '55');
    assert.match(await page.locator('#price-summary').textContent(), /2027-02-01 起执行/);
    assert.equal(await page.locator('#tariff-annexes button').count(), 2);
    for (const id of ['hn-202612','js-202612']) {
      await region.selectOption(id);
      assert.match(await page.locator('#price-summary').textContent(), /公示稿.*执行日期未定/);
    }
    assert.deepEqual(await page.locator('[aria-label="公布价格口径"] option').allTextContents(), ['统一拟定价格']);
    const jsBasket = page.locator('#basket-table tbody tr').filter({hasText: '江苏'});
    assert.deepEqual((await jsBasket.locator('td').allTextContents()).slice(1,3), ['200','160']);
    assert.match(await jsBasket.innerText(), /同一份样本、一次操作/);
    assert.equal(pricing.coverage.find((r) => r.province === '河北').prices, 658);
    await page.getByRole('combobox', {name: '跨省价格口径'}).selectOption('first');
    await page.getByRole('combobox', {name: '跨省比较指标'}).selectOption('change');
    assert.match(await page.locator('#price-heat').textContent(), /河北.*江西.*安徽/);
    const qhBasket = page.locator('#basket-table tbody tr').filter({hasText: '青海'});
    assert.deepEqual((await qhBasket.locator('td').allTextContents()).slice(1,7), ['220','176','230','-4.35%','N/A','N/A']);
    await page.getByRole('combobox', {name: '固定检验组合'}).selectOption('2');
    assert.deepEqual((await qhBasket.locator('td').allTextContents()).slice(1,3), ['252','176.4']);
    await page.locator('#vbp').scrollIntoViewIfNeeded();
    await page.locator('#vbp[data-loaded=true]').waitFor();
    await page.getByRole('combobox', {name: '协议量轮次'}).selectOption('ah28');
    assert.match(await page.locator('#vbp-caption').textContent(), /1,488.*未确认可加总协议量单位/);
    const history = await data('ivd-icl/public-data/reagent-vbp-history.json');
    await page.getByRole('combobox', {name: '协议量轮次'}).selectOption('ah25');
    const local = history.rounds.find((r) => r.id === 'ah25');
    assert.equal(local.contract_count, 1777);
    await page.waitForFunction(() => document.querySelector('#vbp-caption').textContent.includes('1,777'));
    const item = local.totals.find((r) => r.item === 'C-肽测定');
    await page.getByRole('combobox', {name: '协议量项目组'}).selectOption(item.group);
    await page.getByRole('combobox', {name: '协议量比较项目'}).selectOption(item.item);
    const plot = page.locator('#vbp-chart');
    assert.ok(await plot.evaluate((node) => node.data.every((trace) => trace.x[0] === 'C-肽测定')));
    close(await plot.evaluate((node) => node.data.reduce((sum,t) => sum+t.y[0],0)), 100);
    await page.getByRole('combobox', {name: '协议量分类'}).selectOption('registration');
    assert.ok(await plot.evaluate((node) => node.data.some((trace) => trace.name === '境内注册')));
    await page.locator('#vbp details').filter({hasText:'按机构、企业、注册证和包装查看'}).locator('summary').click();
    await page.locator('#vbp-contracts tbody tr a').first().waitFor();
    await page.getByText('中选供应价格',{exact:true}).click();
    await page.getByRole('combobox', {name: '集采轮次'}).selectOption('jxbiochem');
    await page.waitForFunction(() => document.querySelector('#vbp-supply-note').textContent.includes('陕西公布'));
    assert.ok(await page.locator('#vbp-table a').count() > 0);
    await page.getByRole('button', {name: '加载中选注册证'}).click();
    await page.getByRole('searchbox', {name: '查询检测项目、注册证或企业'}).fill('沪械注准20182400214');
    assert.equal(await page.locator('#reg-table tbody tr').count(), 1);
    return 'Verified a 55→40 yuan tariff, draft status, Qinghai contract mix and registration lookup';
  }, true);
  await check('ivd-icl/operating-evidence-and-mobile', async () => {
    await page.goto(url('ivd-icl/').href,{waitUntil:'domcontentloaded'});
    await page.locator('body[data-ready=true]').waitFor();
    await page.locator('#ivd').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('#ivd-plot').data?.length);
    await page.locator('#icl').scrollIntoViewIfNeeded();
    await page.locator('#icl[data-loaded=true]').waitFor();
    await page.locator('#ivd summary').first().click();
    await page.locator('#ivd summary').last().click();
    await page.locator('#icl summary').first().click();
    await page.locator('#icl summary').last().click();
    await page.locator('#icl-coverage table').waitFor();
    const original = await data('update-center/operating-metrics.json');
    const row = original.records.find((r) => r.ticker === '300832.SZ' && r.period === '2026-06-30' && r.metric === 'ivd_new_domestic');
    assert.equal(row.value, 672);
    const plot = page.locator('#ivd-plot');
    assert.equal(await page.getByRole('combobox', {name: 'IVD 图表显示'}).inputValue(), 'yoy');
    close(await plot.evaluate((node) => node.data.find((t) => t.name === '新产业').y.at(-1)), (672 / 774 - 1) * 100);
    await page.getByRole('combobox', {name: 'IVD 图表显示'}).selectOption('raw');
    close(await plot.evaluate((node) => node.data.find((t) => t.name === '新产业').y.at(-1)), row.value);
    await page.getByRole('combobox', {name: 'IVD 研究指标'}).selectOption('ivd_reagent_productivity_overseas');
    await page.getByRole('combobox', {name: 'IVD 图表显示'}).selectOption('raw');
    close(await plot.evaluate((node) => node.data[0].y.at(-1)), 648661000 * .4956 * 2 / ((15100 + 17400) / 2));
    await page.getByRole('combobox', {name: 'ICL 研究指标'}).selectOption('icl_non_covid_revenue');
    assert.match(await page.locator('#icl-table').textContent(), /2022FY.*4,635,000,000/);
    await page.getByRole('combobox', {name: 'ICL 研究指标'}).selectOption('icl_ar_gt3');
    assert.match(await page.locator('#icl-table').textContent(), /1,415,435,154\.98/);
    assert.match(await page.locator('#icl-coverage').textContent(), /2014FY/);
    await page.getByRole('combobox', {name: 'ICL 研究指标'}).selectOption('icl_ar_gross');
    await page.getByRole('combobox', {name: 'ICL 报告期'}).selectOption('annual');
    const audited = original.records.find((r) => r.ticker === '603882.SH' && r.period === '2015-12-31' && r.metric === 'icl_ar_gross');
    assert.equal(audited.value, 606975300);
    assert.match(audited.source, /1203881909\.PDF$/);
    await page.getByRole('combobox', {name: 'IVD 研究指标'}).selectOption('ivd_new_domestic');
    await page.getByRole('combobox', {name: 'IVD 报告期'}).selectOption('annual');
    await page.getByRole('checkbox', {name: '普门科技'}).check();
    const pumen = page.locator('#ivd-table tbody tr').filter({hasText: '普门科技'}).first();
    assert.match(await pumen.textContent(), /2025FY370 台-10.41%/);
    assert.match(await pumen.locator('a').getAttribute('href'), /1225386580\.PDF#page=7$/);
    await page.setViewportSize({width: 390, height: 844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.setViewportSize({width: 1440, height: 900});
    return 'Verified Snibe installations, same-period YoY and productivity proxy, DIAN ex-COVID revenue and KingMed receivables';
  }, true);
}
