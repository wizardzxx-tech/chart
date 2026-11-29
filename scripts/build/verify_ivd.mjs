import assert from 'node:assert/strict';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} differs from ${b}`);

export async function verifyIVD(page, url, check) {
  const data = async (path) => (await page.request.get(url(path).href)).json();
  await check('ivd-icl/research-and-source-prices', async () => {
    await page.goto(url('').href, {waitUntil: 'domcontentloaded'});
    await page.locator('#topic-ivd-icl').click();
    await page.waitForURL('**/ivd-icl/');
    await page.locator('body[data-ready=true]').waitFor();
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
    const totals = vbp.groups['甲状腺功能检测'];
    const expected = 100 * totals['境内品牌'] / (totals['境内品牌'] + totals['境外品牌'] + totals['未核实']);
    const chart = page.locator('#vbp-chart');
    close(await chart.evaluate((node) => node.data[0].y[node.data[0].x.indexOf('甲状腺功能检测')]), expected);
    await page.getByRole('combobox', {name: '协议量分类'}).selectOption('registration');
    assert.equal(await chart.evaluate((node) => node.data[0].name), '境内注册');
    assert.match(await page.locator('#vbp-caption').textContent(), /青海省.*1,488/);
    await page.getByRole('searchbox', {name: '查询检测项目、注册证或企业'}).fill('沪械注准20182400214');
    assert.equal(await page.locator('#reg-table tbody tr').count(), 1);
    return 'Verified a 55→40 yuan tariff, draft status, Qinghai contract mix and registration lookup';
  }, true);
  await check('ivd-icl/operating-evidence-and-mobile', async () => {
    const original = await data('update-center/operating-metrics.json');
    const row = original.records.find((r) => r.ticker === '300832.SZ' && r.period === '2026-06-30' && r.metric === 'ivd_new_domestic');
    assert.equal(row.value, 672);
    const plot = page.locator('#ivd-plot');
    close(await plot.evaluate((node) => node.data.find((t) => t.name === '新产业').y.at(-1)), row.value);
    await page.getByRole('combobox', {name: 'IVD 图表显示'}).selectOption('yoy');
    close(await plot.evaluate((node) => node.data.find((t) => t.name === '新产业').y.at(-1)), (672 / 774 - 1) * 100);
    await page.getByRole('combobox', {name: 'IVD 研究指标'}).selectOption('ivd_reagent_productivity_overseas');
    await page.getByRole('combobox', {name: 'IVD 图表显示'}).selectOption('raw');
    close(await plot.evaluate((node) => node.data[0].y.at(-1)), 648661000 * .4956 * 2 / ((15100 + 17400) / 2));
    await page.getByRole('combobox', {name: 'ICL 研究指标'}).selectOption('icl_non_covid_revenue');
    assert.match(await page.locator('#icl-table').textContent(), /2022FY.*4,635,000,000/);
    await page.getByRole('combobox', {name: 'ICL 研究指标'}).selectOption('icl_ar_gt3');
    assert.match(await page.locator('#icl-table').textContent(), /1,415,435,154\.98/);
    await page.setViewportSize({width: 390, height: 844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.setViewportSize({width: 1440, height: 900});
    return 'Verified Snibe installations, same-period YoY and productivity proxy, DIAN ex-COVID revenue and KingMed receivables';
  }, true);
}
