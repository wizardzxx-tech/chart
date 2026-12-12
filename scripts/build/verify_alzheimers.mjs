import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const root='innovative-drugs/';
const topic=root+'alzheimers/';
async function ready(page,url,hash=''){
  await page.goto(url(topic+hash).href);
  await page.locator('html[data-alzheimers="ready"]').waitFor();
}

export async function verifyAlzheimers(page,url,check){
  await check('endpoints/library-search-source-and-disease-context',async()=>{
    await page.goto(url(root+'endpoints/?disease=alzheimers#cdr-sb').href);
    const definition=page.locator('#cdr-sb');
    await definition.waitFor();
    assert.ok(await definition.evaluate(e=>e.open));
    assert.match(await definition.innerText(),/0–18.*越低越好/);
    await page.locator('#library-search').fill('iADRS');
    await page.locator('#iadrs summary').click();
    assert.match(await page.locator('#iadrs').innerText(),/0–144.*越高越好/);
    await page.locator('#library-disease').selectOption('gmg');
    await page.locator('#library-search').fill('MG-ADL');
    await page.locator('#mgadl summary').click();
    assert.match(await page.locator('#mgadl').innerText(),/个体临床重要变化/);
    assert.ok((await page.locator('#mgadl').getByRole('link',{name:'案例原文'}).getAttribute('href')).includes('34146511'));
    await page.locator('#endpoint-examples summary').click();
    assert.match(await page.locator('#interpret-cdr-sb output').innerText(),/-0\.45.*27\.11%/);
    await page.locator('#interpret-cdr-sb input').nth(1).fill('0');
    assert.match(await page.locator('#interpret-cdr-sb output').innerText(),/无定义/);
    await page.goto(url(root+'beyond-pd1/?tumor=tnbc').href);
    await page.locator('#onc-endpoint-guide').getByText(/KEYNOTE-355/).waitFor();
    const inline=page.locator('#onc-endpoint-guide details').filter({has:page.getByText('PFS',{exact:true})}).last();
    await inline.locator('summary').click();
    await inline.getByText(/Progression-Free Survival/i).waitFor();
    await page.goto(url(root+'immunology/').href);
    await page.locator('#ii-endpoint-guide').getByText(/Heads Up 更正主分析/).waitFor();
    await page.locator('button[data-disease="asthma"]').click();
    await page.locator('#ii-endpoint-guide').getByText(/0\.93 vs 2\.10/).waitFor();
    return 'Source-linked scales and disease-specific guides switch on live reports';
  },true);
  await check('alzheimers/readouts-failures-mobile-and-links',async()=>{
    const original=page.viewportSize();
    try{
      await page.setViewportSize({width:390,height:844});
      await ready(page,url,'#readouts');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const clarity=page.locator('tr[data-trial="NCT03887455"]');
      assert.match(await clarity.innerText(),/1\.21\s*\/\s*1\.66/);
      assert.match(await clarity.innerText(),/27\.11%/);
      assert.ok(await clarity.locator('a[href*="NEJMoa2212948"]').isVisible());
      await page.locator('#ad-mode').selectOption('failed');
      assert.equal(await clarity.count(),0);
      assert.ok(await page.locator('tr[data-trial="NCT03444870"]').isVisible());
      await page.locator('#ad-stage').selectOption('preclinical');
      assert.equal(await page.locator('#ad-readouts .ad-readout').count(),1);
      assert.match(await page.locator('#ad-readouts').innerText(),/A4.*PACC/s);
      return 'Nine pivot trials, failure and preclinical filters and 390px report cards';
    }finally{if(original)await page.setViewportSize(original);}
  },true);
  await check('alzheimers/actual-curves-pet-and-export',async()=>{
    await ready(page,url);
    const cdr=page.locator('#cdr-chart');
    assert.deepEqual(await cdr.evaluate(g=>g.data[0].x),[0,3,6,9,12,15,18]);
    await page.locator('#cdr-mode').selectOption('delta');
    await page.waitForFunction(()=>Math.abs(document.querySelector('#cdr-chart').data[0].y.at(-1)+.45)<1e-8);
    const plot=page.locator('#amyloid-chart');
    assert.equal(await plot.evaluate(g=>g.data[0].x.length),4);
    assert.equal(await plot.evaluate(g=>g.layout.annotations.length),4);
    assert.ok(await plot.evaluate(g=>g.data[0].marker.symbol.every(s=>s==='circle-open')));
    await page.locator('#pet-cohort').selectOption('matched');
    await page.waitForFunction(()=>document.querySelector('#amyloid-chart').data.length===0);
    await page.locator('#pet-cohort').selectOption('study');
    const pdf=page.locator('#amyloid-export').getByRole('button',{name:'导出图表 PNG'});
    await pdf.waitFor();
    const [csv]=await Promise.all([page.waitForEvent('download'), page.locator('#amyloid-export').getByRole('button',{name:'下载筛选 CSV'}).click()]);
    const text=await readFile(await csv.path(),'utf8');
    assert.match(text,/GRADUATE I.*66\.44/);
    assert.match(text,/TRAILBLAZER-ALZ 2.*86\.33.*figure/);
    const [image]=await Promise.all([page.waitForEvent('download'),pdf.click()]);
    const png=await readFile(await image.path());
    assert.ok(png.readUInt32BE(16)>=1600);
    return 'Exact final contrasts, trial-level PET scopes, selected CSV and 2× PNG';
  },true);
  await check('alzheimers/actual-progression-curves-and-risk-cutoff',async()=>{
    await ready(page,url,'#progression-events');
    const graph=page.locator('#progression-chart');
    await graph.locator('.main-svg').first().waitFor();
    await page.waitForFunction(()=>document.querySelector('#progression-chart').data?.length===2);
    assert.deepEqual(await graph.evaluate(g=>g.data.map(t=>t.y.at(-1))),[25.6,36.4]);
    assert.match(await page.locator('#progression-method').innerText(),/HR 0\.63.*0\.51.*0\.77/);
    assert.match(await page.locator('#progression-risk').innerText(),/474.*462/s);
    await page.locator('#progress-risk-floor').selectOption('500');
    await page.waitForFunction(()=>document.querySelector('#progression-chart').data.every(t=>t.x.at(-1)===360));
    await page.locator('#progress-cohort').selectOption('NCT04437511/low-tau');
    await page.waitForFunction(()=>document.querySelector('#progression-chart').data.every(t=>t.x.at(-1)===120));
    assert.match(await page.locator('#progression-method').innerText(),/HR 0\.61/);
    return 'Digitized CDR-G progression, exact published risk sets, cohort selection and no extrapolation past common risk horizon';
  },true);
  await check('alzheimers/pathway-safety-diagnostics-and-commerce',async()=>{
    await ready(page,url);
    await page.locator('#map-lane').selectOption('amyloid');
    await page.locator('#pathology-map [data-node="proto"]').click();
    assert.match(await page.locator('#map-detail').innerText(),/CLARITY AD/);
    assert.ok(await page.locator('#pathology-map [data-edge="gamma-ab"]').count());
    assert.match(await page.locator('#aria-compare').innerText(),/119\/497.*8\/476.*131 周.*128 周/s);
    assert.match(await page.locator('#aria-compare').innerText(),/205\/853\s*\(24%\)\s*\/\s*18\/874\s*\(2\.1%\)/);
    await page.locator('#diagnostics summary').click();
    assert.match(await page.locator('#ad-diagnostics').innerText(),/91\.8%.*97\.3%.*97\.6%.*90\.8%/s);
    assert.match(await page.locator('#diagnostics').innerText(),/湘械注准20242400296/);
    await page.locator('#sales summary').click();
    assert.match(await page.locator('#ad-commercial').innerText(),/202 USD/);
    return 'Source-backed mechanism node, MRI-event denominators, FDA reference standard and one global product revenue record';
  },true);
}
