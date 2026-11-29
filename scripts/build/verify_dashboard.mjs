import assert from 'node:assert/strict';

const chinese = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const formatted = (x) => chinese.format(x);
const percent = (x) => (x > 0 ? '+' : '') + formatted(x) + '%';
const near = (left, right) => assert.ok(Math.abs(left - right) < 1e-7, `${left} != ${right}`);

async function json(page, url) {
  const result = await page.request.get(url.href);
  assert.equal(result.status(), 200, url.href);
  return result.json();
}

export async function verifyDashboard(page, base, check) {
  const url = (path) => new URL('v2/' + path, base.endsWith('/') ? base : base + '/');
  await check('dashboard/navigation', async () => {
    await page.goto(url('').href, {waitUntil: 'domcontentloaded'});
    assert.equal(await page.locator('.topic-grid > a[id^="topic-"]').count(), 10);
    assert.equal(await page.locator('main [data-update-center]').count(), 0);
    assert.equal(await page.locator('#data-updates').getAttribute('href'), 'update-center/');
    assert.equal(await page.locator('a[href^="mailto:"]').count(), 0);
    await page.locator('#topic-dashboard a').click();
    await page.waitForURL('**/v2/dashboard/');
    await page.locator('body[data-ready=true]').waitFor();
    assert.equal(await page.getByRole('heading', {level: 1}).textContent(), '中国医药行业基本面总览');
    await page.waitForFunction(() => Boolean(document.querySelector('#macro .js-plotly-plot')?.data));
    return '10 specialist links, separate Update Center, Plotly';
  }, true);

  const [insurance, financial, overview, nbs, ct] = await Promise.all([
    json(page, url('medical-insurance/trends.json')), json(page, url('pharmacy/public-data/financials.standard.json')),
    json(page, url('dashboard/dashboard.json')), json(page, url('dashboard/public-data/nbs.pharma-manufacturing.json')),
    json(page, url('medical-devices/public-data/devices.trade-summary.json')),
  ]);

  await check('dashboard/nhsa-month-and-ytd', async () => {
    const card = page.locator('#macro article').filter({has: page.getByRole('heading', {name: '医保统筹基金', exact: true})});
    const raw = insurance.pooled.find((r) => r.period === '2026-10');
    const previous = insurance.pooled.find((r) => r.period === '2026-09');
    const baseline = insurance.pooled.find((r) => r.period === '2025-10');
    const baselinePrevious = insurance.pooled.find((r) => r.period === '2025-09');
    const monthly = Number(raw.total_income) - Number(previous.total_income);
    const prior = Number(baseline.total_income) - Number(baselinePrevious.total_income);
    const monthGrowth = (monthly / prior - 1) * 100;
    const summary = card.locator('.series-legend');
    assert.ok((await summary.textContent()).includes(formatted(monthly) + ' 亿元'));
    assert.ok((await summary.textContent()).includes(percent(monthGrowth)));
    near(await card.locator('.plot').evaluate((n) => n.data[0].y.at(-1)), monthly);
    await card.getByRole('combobox', {name: '医保统筹基金口径'}).selectOption('累计');
    assert.ok((await summary.textContent()).includes(formatted(raw.total_income * 1) + ' 亿元'));
    assert.ok((await summary.textContent()).includes(formatted(raw.total_income - raw.total_spending) + ' 亿元'));
    assert.match(await card.locator('details').textContent(), /居民缴费确认方式调整/);
    return `2026-10 income ${formatted(monthly)} 亿元, ${percent(monthGrowth)}, cumulative scope separate`;
  }, true);

  await check('dashboard/nbs-distinct-periods', async () => {
    const recent = nbs.records.find((r) => r.id === 'finance/2026-10-01');
    const growth = nbs.records.find((r) => r.id === 'activity/2026-10-01');
    const janFeb = nbs.records.find((r) => r.id === 'activity/2026-02-01');
    assert.equal(janFeb.value_added_yoy, null);
    assert.ok(Number.isFinite(janFeb.value_added_ytd_yoy));
    const finance = page.locator('#macro article').filter({has: page.getByRole('heading', {name: '规上医药制造业财务'})});
    const production = page.locator('#macro article').filter({has: page.getByRole('heading', {name: '规上医药制造业产出'})});
    await finance.getByRole('combobox', {name: '规上医药制造业财务口径'}).selectOption('nbs/profit_margin');
    assert.ok((await finance.locator('.series-legend').textContent()).includes(formatted(recent.profit / recent.revenue * 100) + ' %'));
    near(await production.locator('.plot').evaluate((n) => n.data[0].y.at(-1)), growth.value_added_yoy);
    await production.getByRole('combobox', {name: '规上医药制造业产出口径'}).selectOption('nbs/value_added_ytd_yoy');
    near(await production.locator('.plot').evaluate((n) => n.data[0].y.at(-1)), growth.value_added_ytd_yoy);
    return 'NBS October single month and cumulative, Jan–Feb combined';
  }, true);

  await check('dashboard/momentum-fixed-cohort', async () => {
    const members = overview.sectors.find((s) => s.id === 'pharmacy').cohort;
    const total = (p) => financial.records.filter((r) => r.period === p && members.includes(r.ticker))
      .reduce((sum, r) => sum + r.quarter.revenue, 0);
    const expected = (total('2026-09-30') / total('2025-09-30') - 1) * 100;
    const row = page.getByRole('button', {name: '零售药房 2026Q3 营业收入同比', exact: true});
    assert.ok((await row.textContent()).includes(percent(expected)));
    await row.click();
    const dialog = page.locator('dialog[open]');
    assert.equal(await dialog.locator('tbody tr').count(), members.length);
    assert.equal(await dialog.locator('tbody a').count(), members.length * 2);
    await dialog.getByRole('button', {name: '关闭'}).click();
    assert.match(await page.getByRole('button', {name: '生物类似药 2026Q3 营业收入同比', exact: true}).textContent(), /样本不足/);
    return 'Same companies in both periods, aggregate YoY reconciled, direct source links';
  }, true);

  await check('dashboard/operating-and-sector-link', async () => {
    await page.getByRole('combobox', {name: '经营指标专题'}).selectOption('ophthalmology');
    const row = page.locator('#operating-table tbody tr').filter({hasText: '爱尔眼科门诊量'});
    assert.match(await row.textContent(), /10,019,500 人次.*2026H1.*\+8\.34%/);
    assert.equal(await row.getByRole('link', {name: '查看专题'}).getAttribute('href'), '../ophthalmology/');
    const source = await row.getByRole('link', {name: /Tier/}).getAttribute('href');
    assert.match(source, /^https:/);
    return 'Aier 2026H1 visits and comparable YoY';
  }, true);

  await check('dashboard/export-series-and-units', async () => {
    const source = page.getByRole('combobox', {name: '出口数据来源'});
    const product = page.getByRole('combobox', {name: '出口商品'});
    const measure = page.getByRole('combobox', {name: '出口指标'});
    const saved = ct.records.find((r) => r.code === '90221200' && r.flow === 'X' && r.period === '2026-10-01');
    await source.selectOption('国贸通公开月报');
    const code = overview.trade.find((g) => g.code === '90221200' && g.origin === '国贸通公开月报');
    await product.selectOption(code.id);
    await measure.selectOption('asp');
    const text = await page.locator('#export-content .series-legend').textContent();
    assert.ok(text.includes(formatted(saved.amount / saved.qty) + ' 美元／台'));
    assert.match(text, /Tier 3/);
    await page.locator('#export-history summary').click();
    const cells = await page.locator('#export-history tbody tr').first().locator('td').allTextContents();
    assert.deepEqual(cells.slice(0, 6), ['2026-10', formatted(saved.amount), '—', formatted(saved.qty), '—', formatted(saved.amount / saved.qty)]);
    assert.equal(cells[7], '—');
    await page.locator('#export-history summary').click();
    return 'China CT monthly amount, 551 units, ASP and blank comparable periods';
  }, true);

  if (overview.trade.some((s) => s.origin === 'UN Comtrade 标准 HS6' && s.code === '902212' && s.rows.length > 12)) {
    await check('dashboard/export-comparable-history', async () => {
      const raw = await json(page, url('medical-devices/public-data/devices.trade-hs6.json'));
      const values = new Map(raw.records.filter((r) => r.code === '902212' && r.flow === 'X')
        .map((r) => [r.period.slice(0, 7), r.amount]));
      const latest = [...values.keys()].sort().at(-1);
      const earlier = String(Number(latest.slice(0, 4)) - 1) + latest.slice(4);
      const expected = (values.get(latest) / values.get(earlier) - 1) * 100;
      assert.ok(Number.isFinite(expected), 'The official comparison period is absent');
      await page.getByRole('combobox', {name: '出口热力图来源'}).selectOption('UN Comtrade 标准 HS6');
      const cell = page.locator('#export-matrix tbody tr').filter({hasText: 'HS 902212'}).getByRole('button', {name: new RegExp(latest)});
      assert.equal((await cell.textContent()).trim(), percent(expected));
      assert.match(await page.locator('#export-heat-coverage').textContent(), /Tier 2/);
      await page.getByRole('combobox', {name: '出口数据来源', exact: true}).selectOption('UN Comtrade 标准 HS6');
      await page.getByRole('combobox', {name: '出口商品'}).selectOption(overview.trade.find((r) =>
        r.origin === 'UN Comtrade 标准 HS6' && r.code === '902212').id);
      await page.locator('#export-history summary').click();
      const month = (lag) => {const d = new Date(latest + '-01'); d.setUTCMonth(d.getUTCMonth() - lag); return d.toISOString().slice(0, 7);};
      const total = Array.from({length: 3}, (_, i) => values.get(month(i))).reduce((a, b) => a + b, 0);
      assert.equal(await page.locator('#export-history tbody tr').first().locator('td').nth(7).textContent(), formatted(total));
      await page.locator('#export-history summary').click();
      return `Official CT ${latest} YoY ${percent(expected)} and 3-month amount ${formatted(total)} USD`;
    }, true);
  }

  await check('dashboard/company-turnover-and-native-periods', async () => {
    const metric = page.getByRole('combobox', {name: '财务指标'});
    const mode = page.getByRole('combobox', {name: '财务期间'});
    await metric.selectOption('ccc');
    await mode.selectOption('ttm');
    const company = financial.records.find((r) => r.ticker === '603939.SH' && r.period === '2026-09-30');
    near(company.ttm.ccc, company.ttm.dso + company.ttm.dio - company.ttm.dpo);
    assert.ok((await page.locator('#company-content').textContent()).includes(formatted(company.ttm.ccc) + ' 天'));
    await mode.selectOption('ytd');
    assert.match(await page.locator('#company-content details').textContent(), /累计周转天数/);
    await page.getByRole('combobox', {name: '公司专题'}).selectOption('ophthalmology');
    await page.getByRole('checkbox', {name: '德视佳', exact: true}).check();
    await mode.selectOption('native');
    await metric.selectOption('revenue');
    assert.match(await page.locator('#company-content .series-legend').textContent(), /德视佳.*2026-06-30.*半年.*HKD/);
    return 'Reported quarterly/TTM and native Hong Kong half-year without quarter interpolation';
  }, true);

  await check('dashboard/mobile-and-time-range', async () => {
    await page.locator('#history-range').selectOption('0');
    const wide = await page.locator('#momentum-matrix thead th').count();
    await page.locator('#history-range').selectOption('1');
    assert.ok((await page.locator('#momentum-matrix thead th').count()) < wide);
    await page.setViewportSize({width: 390, height: 844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    assert.equal(await page.locator('#macro-grid').evaluate((n) => getComputedStyle(n).gridTemplateColumns.split(' ').length), 1);
    return 'Responsive layout and reporting-window change';
  }, true);
}
