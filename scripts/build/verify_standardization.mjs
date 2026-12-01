import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const topicBatches = [
  ['pharmacy','blood-products','vaccines','ophthalmology','medical-insurance'],
  ['medical-services','api','medical-devices','biosimilars','insulin'],
];

export async function verifyStandardization(page,url,check) {
  const open = (path) => page.goto(url(path).href,{waitUntil:'domcontentloaded'});
  const rendered = () => page.locator('#research-analytics[data-rendered-series]');
  const chart = () => rendered().locator('.research-chart');
  async function download(button) {
    const event = page.waitForEvent('download');
    await button.click();
    const f = await event;
    return readFile(await f.path());
  }
  for (const [i,topics] of topicBatches.entries()) {
    await check(`standardization/topic-layers-${i+1}`,async () => {
      for (const t of topics) {
        await open(t+'/#research-analytics');
        await page.locator('#research-snapshot article').first().waitFor();
        assert.equal(await page.locator('#research-sources h2').textContent(),'原始数据与来源');
        const absoluteOrChange = await page.locator('#research-snapshot article').first().locator('strong').textContent();
        assert.match(absoluteOrChange,/\d/);
        assert.ok(await page.locator('#research-snapshot article a').count()>=6);
        await rendered().waitFor();
        assert.ok(await chart().evaluate((node) => node.data?.[0].y.some(Number.isFinite)));
        assert.ok(await rendered().locator('[data-research-scope]').getByRole('link',{name:'最新所选原始来源'}).count());
        assert.ok(await rendered().getByRole('button',{name:'导出图表 PNG'}).isEnabled());
      }
      return topics.join(', ');
    },true);
  }
  await check('standardization/catalog-exact-years-and-types',async () => {
    await open('catalog/?topic=pharmacy');
    await page.locator('#catalog-rows tr').first().waitFor();
    const query = page.getByRole('searchbox',{name:'指标或公司'});
    const year = page.getByRole('spinbutton',{name:'覆盖年份'});
    await query.fill('九州通期末门店');
    const rows = page.locator('#catalog-rows tr');
    assert.equal(await rows.count(),1);
    assert.match(await rows.innerText(),/2026Q3/);
    assert.ok(await rows.locator('summary').count());
    await year.fill('2021');
    assert.equal(await rows.count(),0);
    await year.fill('2022');
    assert.equal(await rows.count(),1);
    const target = new URL(await rows.getByRole('link',{name:'定位到指标'}).getAttribute('href'));
    assert.equal(target.searchParams.get('from'),'2022');
    assert.equal(target.searchParams.get('to'),'2022');
    assert.equal(target.hash,'#research-analytics');
    await query.fill(''); await year.fill('');
    const kind = page.getByRole('combobox',{name:'条目类型'});
    await kind.selectOption('dataset');
    assert.ok(await page.locator('#catalog-rows tr[data-kind=dataset]').count());
    assert.equal(await page.locator('#catalog-rows button').count(),0);
    await kind.selectOption('unavailable');
    assert.ok(await page.locator('#catalog-rows tr[data-kind=unavailable]').count());
    assert.equal(await page.locator('#catalog-rows button').count(),0);
    await open('catalog/?topic=dashboard&q='+encodeURIComponent('医药制造业利润率'));
    const macro = page.locator('#catalog-rows tr[data-kind=series]').first().getByRole('link',{name:'定位到指标'});
    const code = new URL(await macro.getAttribute('href')).searchParams.get('macro');
    await macro.click();
    assert.equal(await page.locator('#macro-selection').getByRole('combobox',{name:'规上医药制造业财务口径'}).inputValue(),code);
    return 'Actual-year gaps, three data categories, and exact destination period or macro metric';
  },true);
  await check('standardization/catalog-full-and-filtered-export',async () => {
    await open('catalog/?topic=pharmacy&year=2026&q='+encodeURIComponent('益丰药房期末门店'));
    const row = page.locator('#catalog-rows tr[data-kind=series]').first();
    await row.waitFor();
    const expected = await row.getAttribute('data-series');
    const all = (await download(row.getByRole('button',{name:'完整历史 CSV'}))).toString('utf8');
    assert.match(all,/"2012Q4","季度","599"/);
    assert.match(all,/"2026Q3","季度","15452"/);
    assert.match(all,/https:\/\//);
    await row.getByRole('link',{name:'定位到指标'}).click();
    await page.locator(`#research-analytics[data-rendered-series="${expected}"]`).waitFor();
    assert.equal(await page.getByRole('combobox',{name:'研究公司'}).inputValue(),'603939.SH');
    assert.equal(await page.getByRole('combobox',{name:'起始年份'}).inputValue(),'2026');
    await page.getByRole('combobox',{name:'历史指标显示'}).selectOption('absolute');
    await page.locator('#research-analytics[data-rendered-mode=absolute]').waitFor();
    assert.equal(await chart().evaluate((node)=>node.data[0].y.at(-1)),15452);
    const filtered = (await download(rendered().getByRole('button',{name:'下载筛选 CSV'}))).toString('utf8');
    assert.match(filtered,/"2026Q3","季度","15452"/);
    assert.doesNotMatch(filtered,/"2012Q4"/);
    const png = await download(rendered().getByRole('button',{name:'导出图表 PNG'}));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#research-analytics[data-rendered-mode=absolute]').waitFor();
    assert.equal(await page.getByRole('combobox',{name:'起始年份'}).inputValue(),'2026');
    return 'Full official Yifeng store history and 2026 selection matched published 15,452; PNG and reload restore verified';
  },true);
  await check('standardization/period-unit-and-native-canvas',async () => {
    await open('catalog/?topic=medical-services&q='+encodeURIComponent('医院病床使用率'));
    const row = page.locator('#catalog-rows tr').filter({hasText:'累计'}).first();
    await row.getByRole('link',{name:'定位到指标'}).click();
    await rendered().waitFor();
    assert.equal(await chart().evaluate((node)=>node.layout.yaxis.title.text),'百分点');
    assert.ok(Math.abs(await chart().evaluate((node)=>node.data[0].y.at(-1))+.1)<1e-8);
    await open('pharmacy/#company-stores');
    const canvas = page.locator('#company-store-trend');
    await canvas.getByRole('checkbox',{name:'大参林'}).check();
    const csv = (await download(canvas.getByRole('button',{name:'下载筛选 CSV'}))).toString('utf8');
    assert.match(csv,/"益丰药房","603939","2026Q3","15452"/);
    assert.match(csv,/"大参林","603233","2026Q3","19791"/);
    assert.doesNotMatch(csv,/"老百姓","603883"/);
    const png = await download(canvas.getByRole('button',{name:'导出图表 PNG'}));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    await page.setViewportSize({width:390,height:844});
    try {
      await open('pharmacy/#research-analytics');
      await rendered().waitFor();
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth+1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
    } finally {await page.setViewportSize({width:1440,height:900});}
    return 'Bed occupancy YoY in percentage points; native pharmacy Canvas exports selected companies; responsive at 390 px';
  },true);
}
