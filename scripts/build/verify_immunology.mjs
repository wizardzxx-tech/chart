import {readFile} from 'node:fs/promises';

const assert=(condition,description)=>{if(!condition)throw Error(description);};
const path='innovative-drugs/immunology/';

export async function verifyImmunology(page,url,check){
  const data=await page.request.get(url(path+'research.json').href);
  const db=await data.json();
  await check('Immunology canonical evidence and provenance',async()=>{
    const target=await page.request.get(url('innovative-drugs/data/pathway_edges.json').href);
    const {records}=await target.json();
    assert(records.length===db.pathway_edges.length&&db.lanes.length===6,'Six lanes or canonical relations are missing');
    assert(db.pathway_edges.every(x=>db.sources[x.source_id]?.url&&x.locator&&x.context_id),'Untraceable relationship');
    assert(db.pathway_edges.some(x=>x.from_id==='innate17'&&x.to_id==='il17af'&&x.relation==='context'),'Independent IL-17 evidence absent');
    return `${records.length} curated relations`;
  },true);
  await check('Immunology map nodes, focus and lanes',async()=>{
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(url(path).href);
    await page.locator('#immune-map [data-node=il4ra]').click();
    assert(await page.locator('[data-node=il4ra]').getAttribute('aria-pressed')==='true','Node did not focus');
    assert((await page.locator('#node-evidence').textContent()).includes('Dupilumab'),'Target drug evidence not rendered');
    assert(await page.locator('[data-edge="il4ra--il4-type2"]').count()===1,'Shared receptor not highlighted');
    await page.selectOption('#map-lane','th17');
    assert(!await page.locator('#immune-map [data-node=il4ra]').count(),'Mechanism filter did not apply');
    assert(await page.locator('#immune-map [data-node=il17af]').count()===1,'IL-17 pathway absent');
    await page.selectOption('#map-lane','');
    await page.click('#map-reset');
    return 'Two lanes and IL-4Rα detail';
  },true);
  await check('Immunology map SVG and PNG',async()=>{
    for(const [id,ext] of [['map-svg','svg'],['map-png','png']]){
      const downloading=page.waitForEvent('download');
      await page.click('#'+id);
      const dl=await downloading;
      const bytes=await readFile(await dl.path());
      assert(dl.suggestedFilename().endsWith(ext)&&bytes.length>2000,'Empty or incorrect map export');
      assert(ext==='svg'?bytes.includes('IL-4R')&&bytes.includes('marker-end'):bytes.subarray(1,4).toString()==='PNG','Invalid export data');
    }
    return 'SVG and raster downloads validated';
  },true);
  await check('Immunology disease matrix and discordant evidence',async()=>{
    await page.selectOption('#matrix-region','CN');
    await page.locator('[data-cell="il4ra|ad"]').first().click();
    assert((await page.locator('#matrix-evidence').textContent()).includes('Stapokibart'),'Chinese regulatory result absent');
    await page.locator('[data-cell="il23p19|axspa"]').first().click();
    assert((await page.locator('#matrix-evidence').textContent()).includes('未达第12周'),'Failure evidence hidden');
    await page.locator('[data-cell="il17af|crohns"]').first().click();
    assert((await page.locator('#matrix-evidence').textContent()).includes('病情恶化'),'Crohn safety evidence hidden');
    return 'China approval and both contrary clinical examples';
  },true);
  await check('Immunology AD placebo comparison and source',async()=>{
    const r=page.locator('#readout-table [data-comparison="NCT02277743/drug-vs-pbo/easi75/16"]');
    const rendered=await r.textContent();
    assert(rendered.includes('51.3% vs 14.7%')&&rendered.includes('+36.6 pp'),'AD paired numerical values differ');
    await r.getByRole('button',{name:'SOLO 1'}).click();
    assert((await page.locator('#readout-detail').getByRole('link',{name:'NCT02277743'}).getAttribute('href')).endsWith('NCT02277743'),'Wrong trial source');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot')._fullLayout?.annotations.length>3);
    const shared=await page.locator('#benchmark-plot').evaluate(node=>node.data.some(t=>t.name.includes('SOLO 1')&&t.y.at(-1)===36.6));
    assert(shared,'Placebo-adjusted reference is not the published endpoint');
    return 'SOLO 1 at 16 weeks: 51.3% vs 14.7%';
  },true);
  await check('Immunology corrected Heads Up analysis and version history',async()=>{
    const identifier='NCT03738397/drug-vs-dup/easi75/16';
    const readout=page.locator(`#readout-table [data-comparison="${identifier}"]`);
    const contents=await readout.textContent();
    assert(contents.includes('342 / 331')&&contents.includes('72.4% vs 62.6%')&&contents.includes('+9.7 pp'),
      'The table does not use the corrected analysis population and adjusted difference');
    assert(!contents.includes('348 / 344'),'Superseded analysis population entered the main table');
    await readout.getByRole('button',{name:'Heads Up'}).click();
    const detail=page.locator('#readout-detail');
    const current=await detail.locator('.detail > p').allTextContents();
    assert(current.some(t=>t.includes('673 人')&&t.includes('19 名'))&&
           current.some(t=>t.includes('95% CI 2.6 至 16.7 pp')&&t.includes('P = 0.007')),
           'Current formal inference or cohort revision missing');
    const old=detail.locator('details');
    assert(!await old.locator('li').first().isVisible(),'Historical analysis is visible by default');
    await old.locator('summary').click();
    assert((await old.textContent()).includes('692 人 · P = 0.006'),'Superseded result not preserved');
    assert(await detail.getByRole('link',{name:'期刊更正'}).getAttribute('href')==='https://pubmed.ncbi.nlm.nih.gov/38353964/',
      'Corrigendum link differs');
    const present=()=>page.locator('#benchmark-plot').evaluate((plot,key)=>
      plot.data?.some(series=>series.customdata?.includes(key)),identifier);
    assert(!await present(),'Active comparator appears in placebo-adjusted graph');
    await page.selectOption('#bench-scale','absolute');
    await page.waitForFunction(key=>document.querySelector('#benchmark-plot').data?.some(series=>series.customdata?.includes(key)),identifier);
    await page.selectOption('#bench-scale','pp');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot')._fullLayout?.yaxis?.title?.text?.includes('百分点'));
    assert(!await present(),'Active comparison persisted after switching back to placebo-adjusted graph');
    return 'N=673 corrected primary analysis retained; superseded result is historical only';
  },true);
  await check('Immunology independent curves, filtered CSV and plot PNG',async()=>{
    await page.selectOption('#bench-route','口服');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot').data?.every(t=>t.name!=='注射'));
    const download=page.waitForEvent('download');
    await page.click('#bench-csv');
    const csv=await readFile(await (await download).path(),'utf8');
    assert(csv.includes('solo-1/active')&&csv.includes('Upadacitinib')&&csv.includes('digitized')&&csv.includes('reading_error_pp'),
      'Filtered export lost the reference, oral group or original evidence label');
    await page.selectOption('#bench-route','all');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot').data?.some(t=>t.name==='注射'));
    const raster=page.waitForEvent('download');
    await page.click('#bench-png');
    assert((await readFile(await (await raster).path())).subarray(1,4).toString()==='PNG','Invalid benchmark image');
    return 'Reference survives oral filter; CSV and PNG validated';
  },true);
  await check('Immunology psoriasis and active comparator statistics',async()=>{
    await page.click('[data-disease=pso]');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot').layout?.title?.text?.startsWith('PASI-90'));
    const comparison=page.locator('#head-to-head tbody tr').filter({hasText:'IMMerge'});
    const formal=await comparison.allTextContents();
    assert(formal.some(t=>t.includes('非劣效')&&t.includes('96.25% CI'))&&formal.some(t=>t.includes('优效')&&t.includes('86.6%')),
      'Formal test hierarchy or correct analysis version missing');
    assert((await page.locator('#readout-table [data-comparison="NCT03090100/drug-vs-sec/pasi90/48"]').textContent()).includes('84.5% vs 70%'),
      'ECLIPSE source values differ');
    await page.selectOption('#bench-scale','pp');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot')._fullLayout?.yaxis?.title?.text?.includes('百分点'));
    assert(await page.locator('#benchmark-plot').evaluate(node=>node.data.every(t=>!t.name.includes('IMMerge'))),
      'Active comparator incorrectly rendered as placebo-adjusted');
    return 'IMMerge prespecified tests and ECLIPSE visit values';
  },true);
  await check('Immunology product sales TTM and catalog deep link',async()=>{
    await page.goto(url(path+'?product=skyrizi#sales').href);
    const product=page.locator('#sales-brand');
    await product.locator('option[value=skyrizi]').waitFor({state:'attached'});
    assert(await product.inputValue()==='skyrizi','Catalog deep link did not select the product');
    await page.selectOption('#sales-metric','ttm');
    await page.waitForFunction(()=>document.querySelector('#sales-plot').data?.[0]?.y?.at(-1)===20770);
    const initial=await page.locator('#sales-plot').evaluate(node=>node.data[0].y[0]);
    assert(initial==null,'An incomplete TTM was displayed');
    return 'Skyrizi: four complete quarters sum to USD 20,770mn';
  },true);
  await check('Immunology mobile, regional sales and research deep link',async()=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto(url(path+'?disease=pso&target=il4ra').href);
    await page.locator('#immune-map [data-node=il4ra]').waitFor();
    assert(await page.locator('#map-lane').inputValue()==='type2','Mobile lane is not readable or target link lost');
    assert(await page.locator('[data-disease=pso]').getAttribute('aria-pressed')==='true','Disease query was ignored');
    const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
    assert(fits,'Mobile page overflows viewport');
    const dup=await page.locator('#sales-table tbody tr').filter({hasText:'Dupixent'}).first().textContent();
    assert(dup.includes('5,687 EUR')&&dup.includes('+36.8%')&&dup.includes('+34.8%'),'Sales or reporting currency differs');
    await page.setViewportSize({width:1280,height:850});
    return 'Single mobile lane and Sanofi Q3 2026 sales';
  },true);
}
