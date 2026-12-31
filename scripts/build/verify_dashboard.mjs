import assert from 'node:assert/strict';

const chinese = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
const formatted = (x) => chinese.format(x);
const signed = (x, unit = '%') => (x > 0 ? '+' : '') + formatted(x) + (unit === '%' ? '%' : ' ' + unit);
const percent = (x) => signed(x);
const chart = (page, title) => page.locator('#macro article').filter({has: page.getByRole('heading', {name: title, exact: true})});
const shown = (node, trace = 0) => node.evaluate((n, key) =>
  (typeof key === 'number' ? n.data[key] : n.data.find((t) => t.name === key)).y.at(-1), trace);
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
    assert.equal(await page.locator('.topic-grid > a[id^="topic-"]').count(), 12);
    assert.equal(await page.locator('main [data-update-center]').count(), 0);
    assert.equal(await page.locator('#data-updates').getAttribute('href'), 'update-center/');
    assert.equal(await page.locator('a[href^="mailto:"]').count(), 0);
    await page.locator('#topic-dashboard a').click();
    await page.waitForURL('**/v2/dashboard/');
    await page.locator('body[data-ready=true]').waitFor();
    assert.equal(await page.getByRole('heading', {level: 1}).textContent(), '中国医药行业基本面总览');
    await page.waitForFunction(() => Boolean(document.querySelector('#macro .js-plotly-plot')?.data));
    assert.equal(await page.locator('#display-mode').inputValue(), 'growth');
    assert.equal(await page.getByRole('combobox', {name: '财务指标'}).inputValue(), 'revenue');
    assert.equal(await page.getByRole('combobox', {name: '财务期间'}).inputValue(), 'quarter');
    assert.equal(await page.locator('#company-content .plot').getAttribute('data-display'), 'growth');
    assert.equal(await page.locator('#export-content .plot').getAttribute('data-display'), 'growth');
    assert.equal(await page.locator('#operating-table tbody tr').count(), (await json(page, url('dashboard/dashboard.json'))).operating.length);
    return '12 specialist links, independent Update Center, default growth and quarterly revenue';
  }, true);

  const [insurance, financial, overview, nbs, ct, nhc] = await Promise.all([
    json(page, url('medical-insurance/trends.json')), json(page, url('pharmacy/public-data/financials.standard.json')),
    json(page, url('dashboard/dashboard.json')), json(page, url('dashboard/public-data/nbs.pharma-manufacturing.json')),
    json(page, url('medical-devices/public-data/devices.trade-summary.json')), json(page, url('medical-services/activity.json')),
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
    near(await shown(card.locator('.plot')), monthGrowth);
    assert.equal(await card.locator('.plot').evaluate((n) => n.layout.yaxis.zeroline), true);
    assert.match(await card.locator('.chart-notice').textContent(), /缴费收入确认方式/);
    const split = chart(page, '职工及居民医保');
    assert.equal(await split.getByRole('combobox', {name: '职工及居民医保口径'}).inputValue(), 'fund/单月/employee_income');
    near(await shown(split.locator('.plot')), ((raw.employee_income - previous.employee_income) / (baseline.employee_income - baselinePrevious.employee_income) - 1) * 100);
    await split.getByRole('combobox', {name: '职工及居民医保口径'}).selectOption('fund/累计/resident_spending');
    near(await shown(split.locator('.plot')), (raw.resident_spending / baseline.resident_spending - 1) * 100);
    await card.getByRole('combobox', {name: '医保统筹基金口径'}).selectOption('累计');
    assert.ok((await summary.textContent()).includes(formatted(raw.total_income * 1) + ' 亿元'));
    assert.ok((await summary.textContent()).includes(formatted(raw.total_income - raw.total_spending) + ' 亿元'));
    const balanceChange = raw.total_income - raw.total_spending - (baseline.total_income - baseline.total_spending);
    near(await shown(card.locator('.plot'), 2), balanceChange);
    assert.match(await card.locator('.plot').evaluate((n) => n.layout.yaxis2.title.text), /亿元/);
    assert.ok((await summary.textContent()).includes(signed(balanceChange, '亿元')));
    await card.getByRole('combobox', {name: '医保统筹基金口径'}).selectOption('单月');
    return `2026-10 income ${formatted(monthly)} 亿元, ${percent(monthGrowth)}, cumulative scope separate`;
  }, true);

  await check('dashboard/nbs-distinct-periods', async () => {
    // Finance and production have different release dates. January–February has no standalone monthly rate.
    const latest = (kind, field) => {
      const row = nbs.records.filter((r) => r.kind === kind && Number.isFinite(r[field]))
        .sort((a, b) => b.period.localeCompare(a.period))[0];
      assert.ok(row, 'Missing published NBS series ' + field);
      return row;
    };
    const recent = latest('finance', 'revenue_yoy');
    const growth = latest('activity', 'value_added_yoy');
    const cumulative = latest('activity', 'value_added_ytd_yoy');
    const janFeb = nbs.records.find((r) => r.id === 'activity/2026-02-01');
    assert.equal(janFeb.value_added_yoy, null);
    assert.ok(Number.isFinite(janFeb.value_added_ytd_yoy));
    const finance = page.locator('#macro article').filter({has: page.getByRole('heading', {name: '规上医药制造业财务'})});
    const production = page.locator('#macro article').filter({has: page.getByRole('heading', {name: '规上医药制造业产出'})});
    near(await shown(finance.locator('.plot')), recent.revenue_yoy);
    await finance.getByRole('combobox', {name: '规上医药制造业财务口径'}).selectOption('nbs/profit_margin');
    const prior = String(Number(recent.period.slice(0, 4)) - 1) + recent.period.slice(4);
    const baseline = nbs.records.find((r) => r.kind === 'finance' && r.period === prior);
    assert.ok(baseline && baseline.revenue > 0 && recent.revenue > 0 &&
      Number.isFinite(baseline.profit) && Number.isFinite(recent.profit), 'Missing NBS profit margin inputs for ' + prior);
    const marginChange = 100 * (recent.profit / recent.revenue - baseline.profit / baseline.revenue);
    near(await shown(finance.locator('.plot')), marginChange);
    assert.ok((await finance.locator('.series-legend').textContent()).includes(signed(marginChange, '百分点')));
    assert.ok((await finance.locator('.series-legend').textContent()).includes(formatted(recent.profit / recent.revenue * 100) + '%'));
    assert.match(await production.locator('.chart-notice').textContent(), /1–2 月合并/);
    near(await production.locator('.plot').evaluate((n) => n.data[0].y.at(-1)), growth.value_added_yoy);
    await production.getByRole('combobox', {name: '规上医药制造业产出口径'}).selectOption('nbs/value_added_ytd_yoy');
    near(await production.locator('.plot').evaluate((n) => n.data[0].y.at(-1)), cumulative.value_added_ytd_yoy);
    const services = chart(page, '医疗服务需求');
    await services.getByRole('combobox', {name: '医疗服务需求口径'}).selectOption('services/cumulative/beds');
    const beds = nhc.cumulative.find((r) => r.period === '2026-03').data.hospital;
    near(await shown(services.locator('.plot')), beds.bedsYoy);
    assert.match(await services.locator('.plot').evaluate((n) => n.layout.yaxis.title.text), /百分点/);
    return 'NBS official revenue and production growth, computed margin pp, NHC bed utilization pp';
  }, true);

  await check('dashboard/global-display-and-preferences', async () => {
    const fund = chart(page, '医保统筹基金');
    const production = chart(page, '规上医药制造业产出');
    const company = page.locator('#company-content .plot');
    const exchanges = page.locator('#export-content .plot');
    const original = await shown(production.locator('.plot'));
    const global = page.locator('#display-mode');
    const f = financial.records.find((r) => r.period === '2026-09-30' && r.ticker === '603939.SH');
    const prior = financial.records.find((r) => r.period === '2025-09-30' && r.ticker === f.ticker);
    near(await shown(company, '益丰药房'), (f.quarter.revenue / prior.quarter.revenue - 1) * 100);
    await global.selectOption('absolute');
    for (const target of [fund.locator('.plot'), company, exchanges, page.locator('#operating-table')]) {
      assert.equal(await target.getAttribute('data-display'), 'absolute');
    }
    near(await shown(fund.locator('.plot')), 2225.98);
    near(await shown(company, '益丰药房'), f.quarter.revenue / 1e6);
    near(await shown(production.locator('.plot')), original);
    await fund.getByRole('combobox', {name: '医保统筹基金显示'}).selectOption('growth');
    assert.equal(await fund.locator('.plot').getAttribute('data-display'), 'growth');
    assert.equal(await company.getAttribute('data-display'), 'absolute');
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('body[data-ready=true]').waitFor();
    assert.equal(await global.inputValue(), 'absolute');
    assert.equal(await fund.locator('.plot').getAttribute('data-display'), 'growth');
    await Promise.all([page.waitForEvent('domcontentloaded'), page.getByRole('button', {name: '恢复默认设置'}).click()]);
    await page.locator('body[data-ready=true]').waitFor();
    assert.equal(await global.inputValue(), 'growth');
    assert.equal(await fund.getByRole('combobox', {name: '医保统筹基金显示'}).inputValue(), 'inherit');
    assert.equal(await company.getAttribute('data-display'), 'growth');
    return 'Global sync, independent override, persisted preferences and reset. Official growth stays unchanged';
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
    const cells = await row.locator('td').allTextContents();
    assert.deepEqual(cells.slice(2, 5), ['+8.34%', '+16.47%', '-8.13 百分点']);
    assert.equal(cells[6], '10,019,500 人次');
    assert.match(cells[7], /2026H1 · 上半年/);
    assert.equal(await row.getByRole('link', {name: '查看专题'}).getAttribute('href'), '../ophthalmology/');
    const source = await row.getByRole('link', {name: /Tier/}).getAttribute('href');
    assert.match(source, /^https:/);
    const sector = page.getByRole('combobox', {name: '经营指标专题'});
    await sector.selectOption('pharmacy');
    const findStores = (p) => overview.operating.find((x) => x.id === 'stores/603939').points.find((v) => v.p === p).v;
    const latest = (findStores('2026Q3') / findStores('2025Q3') - 1) * 100;
    const prev = (findStores('2026Q2') / findStores('2025Q2') - 1) * 100;
    const stores = page.locator('#operating-table tbody tr').filter({hasText: '益丰药房'});
    assert.deepEqual((await stores.locator('td').allTextContents()).slice(2, 5), [percent(latest), percent(prev), signed(latest - prev, '百分点')]);
    await page.getByRole('combobox', {name: '经营指标统计周期'}).selectOption('季度');
    await page.getByRole('combobox', {name: '最新同比筛选'}).selectOption('up');
    await page.getByRole('combobox', {name: '经营指标排序'}).selectOption('acceleration');
    const visible = page.locator('#operating-table tbody tr');
    const sorted = await visible.evaluateAll((rows) => rows.map((r) => parseFloat(r.cells[4].textContent)).filter(Number.isFinite));
    assert.ok(sorted.length > 1 && sorted.every((x, i) => i === 0 || x <= sorted[i - 1]));
    await sector.selectOption('biosimilars');
    await page.getByRole('combobox', {name: '最新同比筛选'}).selectOption('all');
    const asp = page.locator('#operating-table tbody tr').filter({hasText: 'Zirabev · CMS Part B 支付限额'});
    assert.ok(await asp.locator('svg circle').count() >= 1);
    assert.equal(await asp.locator('svg [data-segment]').count(), 0);
    return 'Comparable half-year and quarter YoY, adjacent acceleration, grouped sorting, missing trend gaps and source links';
  }, true);

  await check('dashboard/export-series-and-units', async () => {
    const source = page.getByRole('combobox', {name: '出口数据来源'});
    const product = page.getByRole('combobox', {name: '出口商品'});
    const measure = page.getByRole('combobox', {name: '出口指标'});
    const exports = ct.records.filter(r => r.code === '90221200' && r.flow === 'X')
      .sort((a,b) => b.period.localeCompare(a.period));
    const saved = exports[0];
    assert.ok(saved && Number.isFinite(saved.amount) && saved.qty > 0);
    assert.equal(new Set(exports.map(r=>r.period)).size,exports.length);
    const month = saved.period.slice(0,7);
    const snapshot = page.locator('#export-snapshot');
    assert.ok((await snapshot.textContent()).includes(formatted(saved.amount) + ' 美元'));
    assert.ok((await snapshot.textContent()).includes(month));
    assert.match(await snapshot.textContent(), /N\/A · 缺少同源同税号/);
    assert.equal(await measure.inputValue(), 'amount');
    await source.selectOption('国贸通公开月报');
    const code = overview.trade.find((g) => g.code === '90221200' && g.origin === '国贸通公开月报');
    await product.selectOption(code.id);
    assert.match(await page.locator('#export-content .plot').textContent(), /N\/A · 缺少同源同税号/);
    await measure.selectOption('asp');
    await page.getByRole('combobox', {name: '出口图表显示'}).selectOption('absolute');
    const text = await page.locator('#export-content .series-legend').textContent();
    assert.ok(text.includes(formatted(saved.amount / saved.qty) + ' 美元／台'));
    assert.match(text, /Tier 3/);
    await page.locator('#export-history summary').click();
    const cells = await page.locator('#export-history tbody tr').first().locator('td').allTextContents();
    assert.deepEqual(cells.slice(0, 6), [month, formatted(saved.amount), '—', formatted(saved.qty), '—', formatted(saved.amount / saved.qty)]);
    assert.equal(cells[7], '—');
    await page.locator('#export-history summary').click();
    return `China CT ${month} amount, ${saved.qty} units, ASP and blank comparable periods`;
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
      const metric = page.getByRole('combobox', {name: '出口指标'});
      await page.getByRole('combobox', {name: '出口图表显示'}).selectOption('growth');
      await metric.selectOption('amount');
      const figure = page.locator('#export-content .plot');
      near(await shown(figure), expected);
      assert.match(await page.locator('#export-content .series-legend').textContent(), new RegExp(latest));
      await page.locator('#export-history summary').click();
      const month = (lag) => {const d = new Date(latest + '-01'); d.setUTCMonth(d.getUTCMonth() - lag); return d.toISOString().slice(0, 7);};
      const sum = (count, lag) => Array.from({length: count}, (_, i) => values.get(month(i + lag))).reduce((a, b) => a + b, 0);
      const total = sum(3, 0);
      await metric.selectOption('r3');
      near(await shown(figure), (total / sum(3, 12) - 1) * 100);
      await metric.selectOption('ytd');
      const nMonths = Number(latest.slice(5));
      near(await shown(figure), (sum(nMonths, 0) / sum(nMonths, 12) - 1) * 100);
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
    const prior = financial.records.find((r) => r.ticker === company.ticker && r.period === '2025-09-30');
    const figure = page.locator('#company-content .plot');
    near(await shown(figure, '益丰药房'), company.ttm.ccc - prior.ttm.ccc);
    assert.equal(await figure.evaluate((n) => n.layout.yaxis.title.text), '天');
    assert.ok((await page.locator('#company-content').textContent()).includes(signed(company.ttm.ccc - prior.ttm.ccc, '天')));
    await mode.selectOption('quarter');
    const margins = [['gross_margin', (v) => 100 * (1 - v.cost / v.revenue)], ['net_margin', (v) => 100 * v.net_profit / v.revenue]];
    for (const [name, compute] of margins) {
      await metric.selectOption(name);
      near(await shown(figure, '益丰药房'), compute(company.quarter) - compute(prior.quarter));
      assert.equal(await figure.evaluate((n) => n.layout.yaxis.title.text), '百分点');
    }
    await page.getByRole('checkbox', {name: '漱玉平民', exact: true}).check();
    await metric.selectOption('net_profit');
    assert.match(await page.locator('#company-content .series-value').filter({hasText: '漱玉平民'}).textContent(), /转亏/);
    await metric.selectOption('ccc');
    await mode.selectOption('ytd');
    assert.match(await page.locator('#company-content details').textContent(), /累计周转天数/);
    await page.getByRole('combobox', {name: '公司专题'}).selectOption('ophthalmology');
    await page.getByRole('checkbox', {name: '德视佳', exact: true}).check();
    await mode.selectOption('native');
    await metric.selectOption('revenue');
    await page.getByRole('combobox', {name: '财务图表显示'}).selectOption('absolute');
    const euro = page.locator('#company-content .series-value').filter({hasText: '德视佳'});
    assert.match(await euro.textContent(), /HKD.*2026-06-30.*半年/);
    await page.getByRole('combobox', {name: '原报披露频率'}).selectOption('年度');
    assert.match(await euro.textContent(), /HKD.*2025-12-31.*年度/);
    return 'Reported quarterly/TTM and native Hong Kong half-year without quarter interpolation';
  }, true);

  await check('dashboard/ivd-icl-and-shared-reporting', async () => {
    const section = page.getByRole('combobox', {name: '经营指标专题'});
    await page.getByRole('combobox', {name: '经营指标统计周期'}).selectOption('all');
    for (const id of ['ivd', 'icl']) {
      assert.ok(overview.sectors.some((s) => s.id === id && s.cohort.length >= 3));
      await section.selectOption(id);
      assert.ok(await page.locator('#operating-table tbody a[href="../ivd-icl/#' + id + '"]').count() > 0);
    }
    await page.getByRole('combobox', {name: '公司专题'}).selectOption('ophthalmology');
    const mode = page.getByRole('combobox', {name: '财务期间'});
    await mode.selectOption('quarter');
    await page.getByRole('checkbox', {name: '爱尔眼科', exact: true}).check();
    await page.getByRole('checkbox', {name: '德视佳', exact: true}).check();
    assert.equal(await mode.inputValue(), 'quarter');
    await mode.selectOption('native');
    await page.getByRole('combobox', {name: '原报披露频率'}).selectOption('半年');
    await page.getByRole('combobox', {name: '财务图表显示'}).selectOption('growth');
    const reports = page.locator('#company-content .series-value');
    assert.match(await reports.filter({hasText: '爱尔眼科'}).textContent(), /CNY.*|2026-06-30.*半年/);
    assert.match(await reports.filter({hasText: '德视佳'}).textContent(), /2026-06-30.*半年/);
    const aier = financial.records.find((r) => r.ticker === '300015.SZ' && r.period === '2026-06-30');
    const before = financial.records.find((r) => r.ticker === '300015.SZ' && r.period === '2025-06-30');
    near(await shown(page.locator('#company-content .plot'), '爱尔眼科'), (aier.revenue / before.revenue - 1) * 100);
    await page.locator('#history-range').selectOption('1');
    await page.locator('#range-basis').selectOption('calendar');
    const output = page.locator('#export-content .series-legend');
    assert.match(await output.textContent(), /较久未更新|N\/A/);
    const windowFor = (node) => node.evaluate((n) => n.layout.xaxis.range);
    const fundWindow = await windowFor(chart(page, '医保统筹基金').locator('.plot'));
    const companyWindow = await windowFor(page.locator('#company-content .plot'));
    assert.deepEqual(fundWindow, companyWindow);
    assert.equal(fundWindow.length, 2);
    await page.locator('#range-basis').selectOption('series');
    return 'New distinct subsector cohorts and matched actual A/H half-year disclosures';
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
