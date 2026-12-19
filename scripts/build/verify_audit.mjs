import assert from 'node:assert/strict';

export async function verifyAuditRepairs(page, url, check) {
  const jump = async (relative) => {
    const r = await page.goto(url(relative).href,{waitUntil:'domcontentloaded'});
    assert.ok(r?.ok(), relative);
  };
  await check('audit/vaccine-category-and-real-zero', async () => {
    await jump('dashboard/');
    await page.getByRole('combobox', {name:'经营指标专题'}).selectOption('vaccines');
    await page.getByRole('combobox', {name:'经营指标显示'}).selectOption('absolute');
    let row=page.locator('#operating-table tbody tr').filter({hasText:'流感疫苗批签发（中检院）'});
    await row.getByRole('button').click();
    const history=page.locator('dialog');
    assert.match(await history.locator('tr').filter({hasText:'2026-11-22'}).textContent(),/2026-11-2214批/);
    assert.match(await history.locator('tr').filter({hasText:'2026-12-13'}).textContent(),/2026-12-130批/);
    await page.keyboard.press('Escape');
    row=page.locator('#operating-table tbody tr').filter({hasText:'肺炎球菌疫苗批签发（中检院）'});
    await row.getByRole('button').click();
    const dlg=page.locator('dialog');
    assert.match(await dlg.locator('tr').filter({hasText:'2026-11-15'}).textContent(),/2026-11-150批/);
    await page.keyboard.press('Escape');
    return 'NIDC exact influenza classification and disclosed zero pneumonia release week';
  }, true);
  await check('audit/mobile-controls-and-route-isolation', async () => {
    try {
      for (const [name,width,control] of [
        ['dashboard/',1024,'最新快照商品'],['api/',390,'月度数据来源'],
        ['update-center/',390,'经营指标公告']
      ]) {
        await page.setViewportSize({width,height:900});
        await jump(name);
        const dropdown=page.getByRole('combobox',{name:control,exact:true});
        await dropdown.waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth+1),name+' page overflow');
      }
      await jump('');
      assert.equal(await page.locator('a[href*=linshi]').count(),0);
      await jump('linshi/');
      assert.match(await page.locator('meta[name=robots]').getAttribute('content'),/noindex/);
    } finally {
      await page.setViewportSize({width:1440,height:900});
    }
    return 'Three correctly constrained dropdowns; temporary route remains unlisted and unindexed';
  }, true);
  await check('audit/ophthalmology-scope-and-insulin-revenue', async () => {
    await page.addInitScript(() => {
      const c = CanvasRenderingContext2D.prototype;
      for (const method of ['setTransform','moveTo','lineTo','arc']) {
        const original = c[method];
        c[method] = function (...args) {
          if (this.canvas.closest('#company-network')) {
            const x = args[0];
            if (method === 'setTransform') window.__auditPaths = {points:[],edges:[]};
            if (method === 'moveTo') this.__auditStart = x;
            if (method === 'lineTo' && Math.abs(this.lineWidth-1.9)<.001) window.__auditPaths?.edges.push([this.__auditStart,x]);
            if (method === 'arc') window.__auditPaths?.points.push(x);
          }
          return original.apply(this,args);
        };
      }
    });
    await jump('ophthalmology/');
    await page.locator('#network-changes tr').first().waitFor();
    await page.locator('#network-metric').selectOption('heshi');
    const heshi = page.locator('#network-changes tr').filter({hasText:'何氏眼科'});
    await heshi.waitFor();
    const cells = await heshi.locator('td').allTextContents();
    assert.deepEqual(cells.slice(0,3),['2026-06-30','121','口径不同']);
    const {points,edges} = await page.evaluate(() => window.__auditPaths);
    const [a,b,c] = points.slice(-3);
    assert.ok(a < b && b < c && !edges.some(([f,t])=>f===a&&t===b) && edges.some(([f,t])=>f===b&&t===c));
    await jump('insulin/#ganlee');
    const reported = page.locator('#company-insulin tbody tr').filter({hasText:'2026 9M'});
    const total = reported.filter({hasText:'国际收入（含许可）'});
    await total.waitFor();
    assert.equal((await total.locator('th, td').allTextContents())[2],'5.72');
    assert.match(await total.textContent(),/60\.38%/);
    assert.equal((await reported.filter({hasText:'国际销售收入'}).locator('th, td').allTextContents())[2],'4.74');
    return 'Verified the real Canvas reporting break and two independent Gan & Lee revenue fields';
  }, true);
  await check('audit/financial-warmup-2024', async () => {
    const data=await (await page.request.get(url('pharmacy/public-data/financials.standard.json').href)).json();
    const row=data.records.find(r=>r.id==='603939.SH/2024-03-31');
    assert.ok(Math.abs(row.quarter.ccc-(-73.7729379038))<1e-7);
    assert.ok(Math.abs(row.ttm.ccc-(-58.4330903910))<1e-7);
    assert.equal(row.approved_revision?.kind,'calculation_window_repair');
    return 'Yifeng 2024 Q1 CCC values are present with an approval receipt';
  }, true);
}
