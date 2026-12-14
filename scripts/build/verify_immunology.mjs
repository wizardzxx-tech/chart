import {readFile} from 'node:fs/promises';

const assert=(condition,description)=>{if(!condition)throw Error(description);};
const path='innovative-drugs/immunology/';

export async function verifyImmunology(page,url,check){
  let db;
  for(let attempt=0;attempt<3;attempt++){
    const dest=url(path+'research.json');
    if(attempt)dest.searchParams.set('check',String(Date.now()));
    try{
      const data=await page.request.get(dest.href);
      assert(data.ok(),'Immunology research HTTP '+data.status()+' '+dest.pathname+' request='+ (data.headers()['x-github-request-id']||'unknown')+'; check for concurrent branch Pages deployment');
      db=await data.json();
      break;
    }catch(e){
      if(attempt===2)throw e;
      console.warn('Retrying immunology JSON',e.message.slice(0,120));
      await page.waitForTimeout(1500);
    }
  }
  await check('Immunology canonical evidence and provenance',async()=>{
    const target=await page.request.get(url('innovative-drugs/data/pathway_edges.json').href);
    const {records}=await target.json();
    assert(records.length===db.pathway_edges.length&&db.lanes.filter(r=>!r.local_only).length===7&&db.lanes.some(r=>r.id==='antibody'),'Seven base lanes, antibody lane or canonical relations are missing');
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
  await check('Immunology overview and detailed map geometry',async()=>{
    await page.setViewportSize({width:1480,height:1000});
    await page.goto(url(path).href);
    await page.locator('#immune-map [data-node=il4]').waitFor();
    const mustInclude=['il4','il13','il4ra','il4-type1','il4-type2','il12p35','il12p40','il23p19','il23r','tyk2','th17-cell','innate17','il17af','tnfa','il2r','treg-cell','costim-off'];
    assert(mustInclude.every(n=>db.overview.nodes.some(x=>x.id===n)),'Missing critical node');
    for(const [level,count,edges] of [['overview',43,40],['detail',102,109]]){
      await page.selectOption('#map-level',level);
      const report=await page.locator('#immune-map svg').evaluate(svg=>{
        const nodes=[...svg.querySelectorAll('[data-node]')];
        const edges=[...svg.querySelectorAll('[data-edge]')];
        const boxes=nodes.map(g=>g.querySelector('rect').getBBox());
        const overflow=nodes.flatMap((g,i)=>[...g.querySelectorAll('text')].filter(t=>{
          const box=boxes[i],b=t.getBBox(),pad=1;
          return b.x<box.x-pad||b.y<box.y-pad||b.x+b.width>box.x+box.width+pad||b.y+b.height>box.y+box.height+pad;
        }).map(t=>t.textContent));
        const bad=edges.filter(edge=>{
          const points=[...edge.getAttribute('d').matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(([,x,y])=>[Number(x),Number(y)]);
          if(points.length<2)return true;
          return points.slice(1).some(([x,y],i)=>{
            const [a,b]=points[i],e=.1;
            if(a===x)return boxes.some(r=>x>r.x+e&&x<r.x+r.width-e&&Math.max(y,b)>r.y+e&&Math.min(y,b)<r.y+r.height-e);
            if(b===y)return boxes.some(r=>y>r.y+e&&y<r.y+r.height-e&&Math.max(x,a)>r.x+e&&Math.min(x,a)<r.x+r.width-e);
            return true;
          });
        }).map(e=>e.dataset.edge);
        return {nodeCount:nodes.length,edgeCount:edges.length,overflow,bad};
      });
      assert(report.nodeCount===count&&report.edgeCount===edges&&report.overflow.length===0&&report.bad.length===0,
        'Map geometry differs: '+JSON.stringify(report));
    }
    await page.selectOption('#map-level','overview');
    assert(await page.locator('[data-edge="ctla4-immune--costim-off"][data-relation="suppression"]').count()===1,
      'CTLA-4 must inhibit positive CD28 costimulation');
    assert(await page.locator('[data-edge="il17af--tnfa"]:not([marker-end])').count()===1,'Synergy cannot imply activation direction');
    assert(await page.locator('[data-node=il4ra] [data-drug-label]').count()>0,'Representative therapies missing');
    return '43/40 and 102/109; zero intersections and overflowing labels';
  },true);
  await check('Immunology report visits, archived analysis and actual ECLIPSE arms',async()=>{
    await page.waitForFunction(()=>document.querySelector('#fixed-plot').data?.length>1);
    assert(await page.locator('#fixed-visit').inputValue()==='16','AD fixed report did not choose Week 16');
    assert(await page.locator('#fixed-endpoint').inputValue()==='easi75','AD fixed report default endpoint');
    assert((await page.locator('#fixed-numbers').textContent()).includes('+36.6 pp'),'Paired difference missing');
    const archived=db.comparisons.find(r=>r.trial==='Heads Up'&&r.endpoint_id==='easi75'&&r.week===16);
    assert(archived.formal_test.previous_versions[0].active_pct===71&&archived.formal_test.previous_versions[0].control_pct===61.1,
      'Superseded analysis arms were not retained');
    await page.click('[data-disease=pso]');
    await page.selectOption('#fixed-visit','long');
    await page.selectOption('#fixed-comparator','active_control');
    await page.waitForFunction(()=>document.querySelector('#fixed-plot').data?.some(t=>t.name==='主动对照组'));
    assert((await page.locator('#fixed-numbers').textContent()).includes('W52'),'Missing 52-week active result');
    await page.waitForFunction(()=>document.querySelector('#benchmark-plot').data?.filter(t=>t.name.includes('ECLIPSE')).length===2);
    const curves=await page.locator('#benchmark-plot').evaluate(p=>p.data.filter(t=>t.name.includes('ECLIPSE')||t.name.includes('IMMerge'))
      .map(t=>[t.name,t.mode,t.x]));
    assert(curves.filter(([n,,x])=>n.includes('ECLIPSE')&&x.length===15&&x.includes(32)).length===2,'ECLIPSE dual measured curves incomplete');
    assert(curves.filter(([n,m,x])=>n.includes('IMMerge')&&m==='markers'&&x.length===2).length===2,'IMMerge landmarks joined or missing');
    await page.click('[data-disease=uc]');
    await page.waitForFunction(()=>document.querySelector('#fixed-plot').data?.[0]?.x.length===3);
    return 'AD pair, both ECLIPSE arms, observed IMMerge landmarks and three week-12 UC comparisons';
  },true);
  await check('Immunology regional approvals and like-for-like market history',async()=>{
    assert(new Set(db.approvals.filter(r=>r.region==='CN').map(r=>r.product_id)).size>=10,'China coverage insufficient');
    const host=page.locator('#market-chart');
    await page.waitForFunction(()=>document.querySelector('#market-chart').data?.length>=5);
    const state=await host.evaluate(p=>p.data.map(t=>[t.name,t.x,t.y]));
    const [names,periods]=[state.map(x=>x[0]),state[0][1]];
    assert(new Set(names).size===5&&periods.at(-1)==='2026Q3','Unexpected core basket');
    assert(periods.length>=20&&periods.slice(1).every((q,i)=>Number(q.slice(0,4))*4+Number(q.slice(-1))-
      Number(periods[i].slice(0,4))*4-Number(periods[i].slice(-1))===1),'Quarter missing in core basket');
    await page.selectOption('#market-scope','type2');
    await page.waitForFunction(()=>document.querySelector('#market-chart').data?.length===2);
    assert(!await host.evaluate(p=>p.data.some(t=>t.name==='TSLP')),'Partial AZ Tezspire revenue incorrectly included');
    await page.selectOption('#market-scope','core');
    assert((await page.locator('#market-note').getByRole('link',{name:'ECB 汇率原件'}).getAttribute('href')).includes('ecb.europa.eu'),
      'Missing official exchange-rate source');
    return periods[0]+'–'+periods.at(-1)+' shared coverage and separate China approvals';
  },true);

  await check('Immunology IBD stratification, primary evidence and CSV',async()=>{
    await page.goto(url(path+'?disease=crohns#ibd-report').href);
    await page.locator('#ibd-report').waitFor();
    assert((await page.locator('#ibd-table').textContent()).includes('ADVANCE'),'Crohn induction results missing');
    await page.selectOption('#ibd-view','maintenance');
    const maintenance=await page.locator('#ibd-table').textContent();
    assert(maintenance.includes('FORTIFY')&&maintenance.includes('诱导应答者再随机')&&maintenance.includes('基线随机连续治疗'),
      'Withdrawal and treat-through evidence not presented in separate sections');
    await page.selectOption('#ibd-view','failure');
    const sequence=page.locator('#ibd-table tbody tr').filter({hasText:'SEQUENCE'}).first();
    assert((await sequence.textContent()).includes('58.6% vs 39.5%')&&(await sequence.textContent()).includes('主动药对照'),
      'SEQUENCE was omitted or treated as a placebo comparison');
    assert((await sequence.getByRole('link',{name:'结果原件'}).getAttribute('href')).includes('39018531'),
      'SEQUENCE missing primary source');
    const target=page.waitForEvent('download');
    await page.click('#ibd-csv');
    const csv=await readFile(await (await target).path(),'utf8');
    assert(csv.includes('NCT04524611')&&!csv.includes('FORTIFY')&&csv.includes('placebo_adjusted_pp'),
      'Clinical CSV does not reflect the failure cohort');
    await page.click('[data-disease=uc]');
    await page.selectOption('#ibd-week','all');
    assert((await page.locator('#ibd-table').textContent()).includes('LUCENT')&&
      (await page.locator('#ibd-table').textContent()).includes('ELEVATE'),'UC induction evidence missing');
    await page.selectOption('#ibd-view','failure');
    assert((await page.locator('#ibd-table').textContent()).includes('45% vs 15%'),'UC prior therapy failure cohort missing');
    await page.setViewportSize({width:390,height:844});
    assert(await page.locator('#ibd-table tr:not(.group) td:nth-child(4) .clinical-mobile-label').first().isVisible(),
      'Mobile IBD delta is outside the report card');
    await page.setViewportSize({width:1480,height:1000});
    return 'UC and Crohn, design strata, mobile cards, and exclusion of active controls from placebo deltas';
  },true);
  await check('Immunology TL1A sources and registry trial distinctions',async()=>{
    await page.selectOption('#map-lane','ibd');
    await page.locator('#immune-map [data-node=tl1a]').waitFor();
    assert(await page.locator('[data-edge="dcr3--available-tl1a"][data-relation="suppression"]').count()===1,'DcR3 direction lost');
    const fibrosis=db.pathway_edges.find(r=>r.id==='ibd-fibroblast--ibd-fibrosis');
    assert(fibrosis.evidence.includes('临床前')&&db.sources[fibrosis.source_id].url.includes('33097818'),'Preclinical tissue evidence mislabeled');
    const crohnTrial=db.trials.find(r=>r.id==='NCT06430801');
    assert(crohnTrial.indication_ids.includes('crohns')&&!crohnTrial.indication_ids.includes('uc'),'ATLAS trial indication merged incorrectly');
    assert(db.deals.filter(r=>r.asset_ids?.includes('hxn-1003')).length===1&&db.immunology_catalysts.every(e=>db.sources[e.source_id]),
      'Portfolio deal duplicated or catalyst missing source');
    assert(db.deals.find(r=>r.program_label?.includes('LEO Pharma'))?.cash_received_million===250&&
           db.deals.find(r=>r.asset_ids?.includes('ati-052'))?.warrant_shares===14281985&&
           db.immunology_catalysts.some(e=>e.molecule_id==='afimkibart'&&e.period==='2027'&&e.date_basis.startsWith('公司')),
      'Cash/warrants or company readout guidance misclassified');
    return 'DcR3, animal fibrosis, multi-asset deal grain and disclosed reading window';
  },true);
  await check('Immunology sales coverage, yearly composition and product attribution',async()=>{
    await page.selectOption('#market-scope','bcell');
    await page.waitForFunction(()=>document.querySelector('#market-chart').data?.some(t=>t.x.includes('2025')));
    assert(await page.locator('#market-window').inputValue()==='annual','Sparse quarterly B-cell basket did not default to annual');
    await page.selectOption('#market-scope','core');
    await page.selectOption('#market-window','quarter');
    const plot=page.locator('#franchise-plot');
    await page.waitForFunction(()=>document.querySelector('#franchise-plot').data?.some(x=>x.name==='组合合计'));
    const combination=await plot.evaluate(p=>{
      const t=p.data.find(s=>s.name==='组合合计');
      return t.y[t.x.indexOf('2026Q3')];
    });
    const reported=id=>db.sales.find(r=>r.product_id===id&&r.period==='2026Q3'&&r.region==='world').million;
    assert(combination===reported('humira')+reported('skyrizi')+reported('rinvoq'),'Combination does not reconcile');
    await page.selectOption('#franchise-mode','changes');
    assert((await page.locator('#franchise-note').textContent()).includes('Amjevita'),'Verified launch marker missing');
    const png=page.waitForEvent('download');
    await page.click('#franchise-png');
    assert((await readFile(await (await png).path())).subarray(1,4).toString()==='PNG','Franchise high-resolution export failed');
    const coverage=page.locator('#coverage');
    await coverage.locator('summary').click();
    const vyvgart=coverage.locator('tr').filter({hasText:'Vyvgart'}).first();
    assert((await vyvgart.textContent()).includes('19 季 · 0 缺口'),'Vyvgart continuous coverage incorrect');
    assert((await vyvgart.locator('[data-period="2024Q2"] a').getAttribute('href')).includes('argenx.com'),'Missing signed issuer link');
    return 'Net sales sum, annual B-cell fallback, actual launch, sales grid and PNG';
  },true);

  await check('Immunology IBD prespecified visits and multi-endoscopy pairing',async()=>{
    await page.goto(url(path+'?disease=uc#ibd-report').href);
    // The preceding scenario can leave the same URL with a different local selection.
    await page.reload();
    await page.locator('#ibd-report').waitFor();
    await page.waitForFunction(()=>document.querySelector('#ibd-week').value==='primary');
    const landscape=await page.locator('#tl1a-table').textContent();
    assert(landscape.includes('ARTEMIS')&&landscape.includes('RELIEVE')&&landscape.includes('TUSCANY')&&
      landscape.includes('总 Mayo')&&landscape.includes('未达显著性')&&landscape.includes('改良 Mayo'),'TL1A endpoint coverage is incomplete');
    assert((await page.locator('#ibd-table').textContent()).includes('第 14 周'),'Week 14 primary results did not render');
    await page.click('[data-disease=crohns]');
    const row=page.locator('#ibd-table tbody tr').filter({hasText:'ADVANCE'}).first();
    const content=await row.textContent();
    assert(content.includes('内镜应答')&&content.includes('内镜缓解'),'Other eligible endoscopy endpoint lost');
    assert(!(await page.locator('#ibd-table').textContent()).includes('TUSCANY'),'Cross-disease TL1A leaked');
    await page.click('#ibd-safety summary');
    assert((await page.locator('#ibd-safety-table').textContent()).includes('RELIEVE'),'Independent safety denominators missing');
    return 'Actual induction weeks, Mayo definitions and separate matched endoscopy outcomes';
  },true);
  await check('Antibody pathway keeps IgG recycling separate from IgA and B cell depletion',async()=>{
    await page.goto(url(path+'?target=ab-fcrn#signaling').href);
    await page.locator('#immune-map [data-node=ab-fcrn]').waitFor();
    assert(await page.locator('#immune-map [data-edge="ab-fcrn--ab-igg"]').count()===1,'FcRn salvage edge missing');
    assert(await page.locator('#immune-map [data-edge="ab-fcrn--ab-bcell"],#immune-map [data-edge="ab-april--ab-baffr"]').count()===0,'Incorrect FcRn or APRIL link');
    assert(await page.locator('#immune-map [data-edge="ab-april--ab-bcma"],#immune-map [data-edge="ab-iga1--ab-iga-deposition"]').count()===2,'Important receptor or IgA path missing');
    const sourceUrl=id=>db.sources[db.pathway_edges.find(edge=>edge.id===id)?.source_id]?.url;
    assert(sourceUrl('ab-iga1--ab-iga-deposition')==='https://www.jci.org/articles/view/38468','IgA deposition lacks the primary human IgA1 study');
    assert(sourceUrl('ab-iga-deposition--ab-c3')==='https://pubmed.ncbi.nlm.nih.gov/40854489/','Glomerular complement lacks the human biopsy source');
    return 'Receptor-specific approved mechanism and distinct IgA deposition branch';
  },true);
  await check('gMG fixed-visit benchmark, observed IgG and matched registry analysis',async()=>{
    await page.goto(url(path+'?disease=gmg#antibody-report').href);
    await page.locator('#ab-table tbody').waitFor();
    const table=await page.locator('#ab-table').textContent();
    assert(table.includes('REGAIN')&&table.includes('最差秩 MG-ADL')&&table.includes('AChR 阴性')&&table.includes('药效学非劣效'),'MG outcomes mixed or missing');
    const plot=page.locator('#ab-plot');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(t=>t.y.includes(-1.46)));
    assert(await plot.evaluate(p=>!p.data.some(t=>t.y.includes(-11.7)||t.text?.some(x=>x.includes('VIVACITY')))),'Ranks or visit-average entered fixed benchmark');
    await page.selectOption('#ab-chart-mode','igg');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(t=>t.x.includes(10)&&t.y.includes(7.8)));
    await page.selectOption('#ab-chart-mode','igg-clinical');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(t=>t.x.includes(-.30)));
    const download=page.waitForEvent('download');
    await page.click('#ab-chart-csv');
    const csv=await readFile(await (await download).path(),'utf8');
    assert(csv.includes('NCT03772587')&&csv.includes('mg_adl_per_10_pct_igg'),'Filtered paired analysis CSV missing evidence');
    return 'Fixed visit, excluded rank/average, real Week 10 recovery and matched D57 analysis';
  },true);
  await check('Renal endpoint grains, CIDP withdrawal, ITP negative and Immune Reset evidence',async()=>{
    await page.click('[data-disease=igan]');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(t=>t.y.some(y=>Math.abs(y-41.8)<.001)));
    assert(!await page.locator('#ab-plot').evaluate(p=>p.data.some(t=>t.text?.some(x=>x.includes('PROTECT')||x.includes('ADU-CL')))),'Active comparator or single arm entered placebo adjustment');
    const renal=await page.locator('#ab-additional').textContent();
    assert(renal.includes('总 eGFR 斜率')&&renal.includes('慢性 eGFR 斜率')&&renal.includes('3.55–6.45')&&renal.includes('3.6–5.4'),'Slope estimates or definitions missing');
    const png=page.waitForEvent('download');
    await page.click('#ab-png');
    assert((await readFile(await (await png).path())).subarray(1,4).toString()==='PNG','IgAN PNG export failed');
    await page.click('[data-disease=ln]');
    let txt=await page.locator('#ab-table').textContent();
    assert(txt.includes('PERR')&&txt.includes('UPCR≤0.5')&&txt.includes('85%'),'Trial-specific LN renal definitions not shown');
    await page.click('[data-disease=cidp]');
    txt=await page.locator('#ab-table').textContent();
    assert(txt.includes('322')&&txt.includes('111 vs 110')&&txt.includes('应答者随机撤药'),'CIDP stages or denominator collapsed');
    await page.click('[data-disease=itp]');
    assert((await page.locator('#ab-table').textContent()).includes('主要终点未达到'),'Negative ADVANCE SC absent');
    const reset=page.locator('#reset-table');
    assert((await reset.textContent()).includes('24/24')&&(await reset.textContent()).includes('B 细胞缺如中位 83 天'),'Immune reset endpoints lost');
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+1);
    assert(await page.locator('#ab-table .clinical-mobile-label').first().isVisible(),'Mobile antibody outcome labels are hidden');
    await page.setViewportSize({width:1480,height:1000});
    return 'Adjusted UPCR, separate eGFR and LN criteria, distinct trial stages, actual reset, mobile and PNG';
  },true);
  await check('Immunology final renal estimands and observed event denominators',async()=>{
    await page.goto(url(path+'?disease=igan#antibody-report').href);
    await page.locator('#ab-table tbody').waitFor();
    const table=await page.locator('#ab-additional').textContent();
    assert(table.includes('W4–W104')&&table.includes('+4.5')&&table.includes('+4.7')&&table.includes('事后分析'),
      'VISIONARY windows and tiers were not rendered separately');
    await page.click('#ab-kidney-events summary');
    const renal=await page.locator('#ab-kidney-table').textContent();
    assert(renal.includes('11 人 vs 38 人')&&renal.includes('HR 0.24')&&renal.includes('HR 0.029')&&renal.includes('RR 0.7'),
      'Missing actual renal event estimates');
    const downloading=page.waitForEvent('download');
    await page.click('#ab-csv');
    const csv=await readFile(await (await downloading).path(),'utf8');
    assert(csv.includes('egfr_prespecified_slope')&&csv.includes('egfr_post_hoc_slope')&&csv.includes('42911181'),
      'Export lacks endpoint provenance');
    return 'Confirmed VISIONARY windows, ORIGIN 3 event counts and PROTECT comparator';
  },true);
  await check('IgAN RAINIER readout and distinct FDA review dates',async()=>{
    await page.goto(url(path+'?disease=igan#antibody-report').href);
    const rainier=page.locator('#ab-table tbody tr').filter({has:page.locator('a[href$="/NCT06564142"]')});
    await rainier.waitFor();
    assert(await rainier.count()===1,'RAINIER must appear as one comparison');
    const row=await rainier.innerText();
    assert(row.includes('-52.0% vs -4.3%')&&row.includes('131 vs 68')&&row.includes('-49.8')&&row.includes('-58.6')&&row.includes('-39.2')&&row.includes('结果待公布'),
      'Missing RAINIER interim effects, denominators or pending kidney endpoint');
    assert(await rainier.locator('a[href*="42912669"]').count()>0,'RAINIER publication link missing from the report');
    await page.waitForFunction(()=>document.querySelector('#ab-plot')?.data?.length);
    const point=await page.locator('#ab-plot').evaluate(div=>{
      for(const trace of div.data){
        const i=trace.text.findIndex(value=>value.includes('RAINIER'));
        if(i>=0)return [trace.x[i],trace.y[i],trace.error_y.arrayminus[i],trace.error_y.array[i]];
      }
    });
    assert(point?.every((value,i)=>Math.abs(value-[36,49.8,10.6,8.8][i])<1e-8),'RAINIER graph recomputed or flipped the published contrast');
    const review=page.locator('#ab-review-table tbody tr');
    assert(await review.count()===2,'FDA review dates should use the separate schedule');
    assert((await review.nth(0).innerText()).includes('不晚于 2027-02-28')&&await review.nth(0).locator('a[href$="/35541"]').count()===1,'Wrong Vertex review date or source');
    assert((await review.nth(1).innerText()).includes('转常规批准')&&(await review.nth(1).innerText()).includes('2027-04-06')&&await review.nth(1).locator('a[href*="voyxact-sBLA"]').count()===1,
      'Wrong Voyxact review date or source');
    const approved=await page.locator('#ab-regimen').textContent();
    assert(approved.includes('2025-11-25')&&!approved.includes('2027-02-28')&&!approved.includes('2027-04-06'),'A FDA target date entered the approval table');
    assert(db.antibody_comparisons.filter(r=>r.trial_id==='NCT06564142').length===1,'RAINIER duplicate in research data');
    assert(db.approvals.every(r=>!['2027-02-28','2027-04-06'].includes(r.period)), 'FDA target dates cannot be approval events');
    return 'Verified single interim comparison, exact signed model effect and CI, pending W104 and distinct PDUFA dates';
  },true);
  await check('Immunology matched gMG filters and healthy pharmacodynamics',async()=>{
    await page.goto(url(path+'?disease=gmg#antibody-report').href);
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(t=>t.text?.some(x=>x.includes('D43'))));
    await page.selectOption('#ab-chart-mode','igg-clinical');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(s=>s.x.includes(-.3)));
    await page.selectOption('#ab-setting','连续给药');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').textContent.includes('暂无'));
    await page.selectOption('#ab-setting','all');
    await page.selectOption('#ab-chart-mode','albumin');
    await page.selectOption('#ab-pd-population','healthy');
    await page.waitForFunction(()=>document.querySelector('#ab-plot').data?.some(s=>s.y.includes(-14.64)));
    assert(await page.locator('#ab-chart-note').textContent().then(t=>t.includes('健康受试者')),'Healthy population label missing');
    await page.selectOption('#ab-scope','registered');
    const contents=await page.locator('#ab-table').textContent();
    assert(contents.includes('只有登记')&&!contents.includes('MycarinG'),'Registration and analyzed evidence mixed');
    return 'D43 fixed week, no cross-regimen coefficient, original healthy albumin visits and registration-only scope';
  },true);
  await check('Immunology CASTLE individual evidence, overlaps and filtered downloads',async()=>{
    await page.goto(url(path+'#immune-reset').href);
    await page.locator('#reset-table tbody').waitFor();
    await page.click('#reset-analytics summary');
    await page.waitForFunction(()=>document.querySelector('#reset-plot').data?.some(s=>s.name?.includes('重新检出')));
    assert(db.immune_reset_patient_tracks.length===24&&db.immune_reset_patient_tracks.every(t=>t.events.every(e=>e.day!==83)),
      'Cohort median misrepresented as individual follow-up');
    await page.selectOption('#reset-track-disease','sle');
    await page.waitForFunction(()=>document.querySelector('#reset-plot').data?.[0]?.y.length===30);
    const downloading=page.waitForEvent('download');
    await page.click('#reset-track-csv');
    const csv=await readFile(await (await downloading).path(),'utf8');
    assert(csv.includes('1-SLE')&&!csv.includes('2-SSC')&&csv.includes('individual_observation'),'Patient download did not follow filter');
    const timeline=db.immune_reset_cohorts.filter(c=>c.overlap_group==='YTB323-SLE');
    assert(timeline.some(c=>c.version_parent==='ytb323-sle')&&timeline.length===2,'Longitudinal cohort version missing');
    return '24 published track IDs, SLE-specific CSV, independently versioned disclosures';
  },true);
  await check('China immunology landscape, target filtering and region-safe sales',async()=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto(url(path+'#china-landscape').href);
    await page.locator('#china-table tbody').waitFor();
    await page.locator('#china-search').fill('科兴');
    const battle=await page.locator('#china-table').textContent();
    assert(battle.includes('GB20')&&!battle.includes('Picankibart'),'Company filter or GB20 owner incorrect');
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+1);
    const c=db.sales.find(r=>r.id==='immunology/telitacicept/CN/2025'),us=db.sales.find(r=>r.id==='immunology/trutakna/US/2026Q3');
    assert(c?.value_basis==='issuer_product_revenue'&&c.million===1420&&us?.region==='US'&&us.million===10.3,
      'Commercial basis mixed across Chinese issuers or U.S. launch');
    assert(db.sales.filter(r=>r.product_id==='ultomiris-voydeya').every(r=>r.value_basis==='family_net_product_sales'||r.scope.includes('Voydeya')),
      'Ultomiris/Voydeya family misclassified');
    await page.setViewportSize({width:1440,height:1000});
    return 'Mobile and company filter; original-currency issuer and product net sales';
  },true);
  await check('Respiratory table isolates asthma, COPD and OCS trial status',async()=>{
    await page.goto(url(path+'?disease=asthma#respiratory-report').href);
    await page.locator('#respiratory-report').waitFor();
    const asthma=await page.locator('#resp-table').textContent();
    assert(asthma.includes('NAVIGATOR')&&asthma.includes('SOURCE')&&!asthma.includes('BOREAS'),'Wrong respiratory disease cohort');
    const ocs=await page.locator('#resp-ocs-table').textContent();
    assert(ocs.includes('70.1% vs 41.9%')&&ocs.includes('OR 1.28')&&ocs.includes('主要终点未达到'),'OCS metrics lost or mixed');
    await page.click('[data-disease=copd]');
    const boreas=page.locator('#resp-table tbody tr').filter({hasText:'BOREAS'});
    const rendered=await boreas.textContent();
    assert(rendered.includes('0.78 vs 1.1')&&rendered.includes('+29%')&&rendered.includes('74 mL')&&rendered.includes('79 mL'),'Rendered BOREAS rates or FEV1 differ');
    assert(!await page.locator('#resp-ocs').isVisible()&&!(await page.locator('#resp-table').textContent()).includes('NAVIGATOR'),'Asthma data leaked into COPD');
    await page.click('#resp-table tr:has-text("BOREAS") details summary');
    assert((await boreas.textContent()).includes('0.8')&&(await boreas.textContent()).includes('HR'),'First event HR not displayed separately');
    return 'Randomized disease samples and rate, HR, FEV1 and steroid units';
  },true);
  await check('Respiratory safety links, arm denominators and distinct smoking cohorts',async()=>{
    const boreas=page.locator('#resp-table tbody tr').filter({hasText:'BOREAS'});
    const safety=boreas.locator('details');
    const raw=await safety.textContent();
    assert(raw.includes('至少一次 SAE')&&raw.includes('65人 vs 74人')&&raw.includes('n=469 vs 470')&&raw.includes('因 AE 退出研究'),
      'Registry safety denominator or dropout analysis is missing');
    assert((await safety.getByRole('link',{name:'安全性原件'}).first().getAttribute('href')).includes('NCT03930732?tab=results'),
      'Registry source does not match safety population');
    const pending=page.locator('#resp-table tbody tr').filter({hasText:'AERIFY-2'}).filter({hasText:'326 vs 324'});
    assert(await pending.count()===1,'Canonical registry import masked published primary analysis N');
    const smoker=page.locator('#resp-table tbody tr').filter({hasText:'AERIFY-2 · 当前吸烟'});
    assert((await smoker.textContent()).includes('0.65 vs 0.7')&&(await smoker.textContent()).includes('次要终点'),
      'Current smoker cohort was merged into the primary analysis');
    const course=page.locator('#resp-table tbody tr').filter({hasText:'COURSE'});
    assert((await course.textContent()).includes('SGRQ 总分变化')&&(await course.textContent()).includes('CAT 总分变化'),
      'Separate health status endpoints were not rendered');
    const download=page.waitForEvent('download');
    await page.click('#resp-csv');
    const csv=await readFile(await (await download).path(),'utf8');
    assert(csv.includes('因 TEAE 永久停药')&&csv.includes('因 AE 退出研究'),'Export lost distinct safety endpoints');
    return 'Separate SAE, discontinuation and dropout denominators and source, smoking cohort and both QoL measures';
  },true);
  await check('Respiratory Forest, biomarker strata, FEV1 pairing and exports',async()=>{
    const chart=page.locator('#resp-chart');
    await page.waitForFunction(()=>document.querySelector('#resp-chart').data?.some(t=>t.x.includes(.83)));
    assert(await chart.evaluate(p=>p.data.some(t=>t.customdata?.some(x=>x[0]===90))),'COURSE 90% CI relabeled');
    assert(await chart.evaluate(p=>{
      const ids=p.data.flatMap(t=>t.y);
      const labels=p.layout.yaxis.ticktext.filter(t=>t.includes('AERIFY-2'));
      return ids.length===new Set(ids).size&&labels.length===2&&labels.some(t=>t.includes('Q2W'))&&labels.some(t=>t.includes('Q4W'));
    }),'Two regimens with the same milligram dose overlapped in the forest chart');
    await page.selectOption('#resp-chart-kind','biomarkers');
    await page.waitForFunction(()=>document.querySelector('#resp-chart').data?.some(t=>t.x.includes('150–<300 cells/μL')));
    assert(await chart.evaluate(p=>p.data.some(t=>t.y.includes(-19)&&t.mode==='markers')),'Low eosinophil subgroup or direction missing');
    await page.selectOption('#resp-chart-kind','fev');
    await page.waitForFunction(()=>document.querySelector('#resp-chart').data?.some(t=>t.y.includes(79)));
    assert(!await chart.evaluate(p=>p.data.some(t=>t.y.includes(67)||t.y.includes(74))),'NOTUS subset or different FEV1 visit incorrectly joined');
    await page.click('[data-disease=asthma]');
    await page.selectOption('#resp-chart-kind','biomarkers');
    await page.selectOption('#resp-marker','feno');
    await page.waitForFunction(()=>document.querySelector('#resp-chart').data?.some(t=>t.x.includes('<25 ppb')));
    const csvReady=page.waitForEvent('download');
    await page.click('#resp-chart-csv');
    const csv=await readFile(await (await csvReady).path(),'utf8');
    assert(csv.includes('https://pmc.ncbi.nlm.nih.gov/articles/PMC10870853/')&&csv.includes('pooled_posthoc'),'Filtered biomarker CSV loses method or source');
    const pngReady=page.waitForEvent('download');
    await page.click('#resp-png');
    assert((await readFile(await (await pngReady).path())).subarray(1,4).toString()==='PNG','Invalid high resolution chart PNG');
    const errors=[];
    const capture=error=>errors.push(error.message);
    page.on('pageerror',capture);
    try{
      await page.goto(url(path+'?disease=asthma#respiratory-report').href);
      await page.reload();
      await page.locator('#resp-table tbody').waitFor();
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+1);
      assert(await page.locator('#resp-table td:nth-child(5) .clinical-mobile-label').first().isVisible()&&
        await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Respiratory cards exceed the mobile viewport');
      await page.setViewportSize({width:1480,height:1000});
      await page.waitForFunction(()=>document.querySelector('#resp-chart').data?.length);
      assert(errors.length===0,'Respiratory resize raised: '+errors.join(' | '));
    }finally{page.off('pageerror',capture);}
    return 'Forest, 90% vs 95% CI, real biomarker strata, cohort-matched FEV1, mobile, CSV and PNG';
  },true);
  await check('Respiratory curated readouts and named regimen evidence',async()=>{
    assert(await page.locator('#resp-scope').inputValue()==='key','Selected readouts are not the default');
    const head=page.locator('#resp-table tr.group');
    assert((await head.allTextContents()).some(x=>x.includes('口服激素减量')),'Treatment setting is not a visible grouping');
    await page.selectOption('#resp-group','asset');
    assert((await head.allTextContents()).some(x=>x==='Dupilumab'),'Drug grouping is missing');
    const dose=page.locator('#resp-dose tr').filter({hasText:'Depemokimab'});
    assert((await dose.textContent()).includes('SWIFT-1')&&(await dose.textContent()).includes('SWIFT-2')&&
      (await dose.textContent()).includes('100 mg Q26W SC'),'Depemokimab evidence linked to wrong regimen');
    const {regimenEvidence}=await page.evaluate(async()=>{
      const mod=await import('./respiratory.js');
      const data=await (await fetch('./research.json')).json();
      const record=data.respiratory_regimens.find(r=>r.molecule_id==='depemokimab');
      const bad={...record,evidence_links:[{...record.evidence_links[0],spacing_weeks:4}]};
      return {regimenEvidence:mod.regimenEvidence(bad,data.respiratory_comparisons).length};
    });
    assert(regimenEvidence===0,'Different regimen interval accepted');
    return 'Curated positive and negative evidence, alternate grouping, and strict regimen matches';
  },true);
}
