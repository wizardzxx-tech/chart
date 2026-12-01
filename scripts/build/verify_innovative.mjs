import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function verifyInnovative(page,url,check){
  const go=async(path)=>{
    const response=await page.goto(url(path).href,{waitUntil:'domcontentloaded'});
    assert.ok(response?.ok());
  };
  const graph=async(id)=>page.waitForFunction(selector=>document.querySelector(selector)?.data?.length>0,id);
  await check('innovative/navigation-and-grain',async()=>{
    await go('');
    assert.equal(await page.locator('#topic-innovative-drugs').getAttribute('href'),'innovative-drugs/');
    assert.equal(await page.locator('.topic-grid a[href*="glp1"]').count(),0);
    await page.locator('#topic-innovative-drugs').click();
    await page.locator('#sector-snapshot strong').first().waitFor();
    assert.ok(Number(await page.locator('#sector-snapshot strong').first().textContent())>=30);
    const path=page.getByRole('link',{name:/GLP-1 与代谢药物/});
    await path.click();
    await graph('#efficacy-chart');
    const summary=await page.evaluate(()=>fetch('../summary.json').then(r=>r.json()));
    const format=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
    for(const [name,currency] of [['novo','DKK'],['lilly','USD']]){
      const value=summary.sales_snapshot[name];
      assert.ok(value.million>0);
      assert.equal(await page.locator('#snapshot-'+name).textContent(),format.format(value.million/1000)+' '+currency+' 十亿');
    }
    return 'One topic card, nested GLP-1, actual issuer revenue and separate currencies';
  },true);
  await check('innovative/clinical-efficacy-and-observed-curves',async()=>{
    await graph('#efficacy-chart');
    assert.equal(await page.locator('#clinical-metric').inputValue(),'placebo_adjusted_weight');
    const data=await page.locator('#efficacy-chart').evaluate(node=>node.data);
    assert.ok(data.some(r=>r.x.some((x,i)=>x===68&&r.y[i]===-12.4)));
    assert.ok(data.some(r=>r.x.some((x,i)=>x===72&&r.y[i]===-17.8)));
    assert.equal(data.filter(r=>r.line?.dash==='dash'&&r.mode==='lines').length,2);
    await page.locator('#clinical-route').selectOption('oral');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data?.some(r=>r.name==='Orforglipron')&&
      !document.querySelector('#efficacy-chart').data?.some(r=>r.name==='Tirzepatide'));
    assert.equal(await page.locator('#efficacy-chart').evaluate(g=>g.data.filter(r=>r.line?.dash==='dash').length),2);
    await page.locator('#clinical-metric').selectOption('weight');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data?.some(r=>r.y.includes(-11.2)));
    await page.locator('.clinical-advanced > summary').click();
    await page.locator('#clinical-benchmark').selectOption('none');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').dataset.reportReady==='true'&&
      !document.querySelector('#efficacy-chart').data?.some(r=>r.line?.dash==='dash'));
    const download=page.waitForEvent('download');
    await page.locator('#clinical-export').getByRole('button',{name:'下载筛选 CSV'}).click();
    const file=await download;
    const csv=await readFile(await file.path(),'utf8');
    assert.match(csv,/NCT05869903/);
    assert.match(csv,/\-11\.2/);
    assert.doesNotMatch(csv,/NCT04184622/);
    await page.locator('#efficacy-chart').evaluate(node=>{
      const trace=node.data.find(r=>r.name==='Orforglipron');
      node.emit('plotly_click',{points:[{customdata:trace.customdata.find(id=>id.startsWith('NCT05869903'))}]});
    });
    await page.locator('#clinical-detail a[href*="NCT05869903"]').waitFor();
    assert.match(await page.locator('#clinical-detail').textContent(),/ATTAIN-1/);
    return 'STEP 1 −12.4 ppt, SURMOUNT-1 −17.8 ppt, 2 digitized traces, oral/absolute filters, CSV and source detail';
  },true);
  await check('innovative/clinical-report-layout-and-export',async()=>{
    await go('innovative-drugs/glp1/');
    const chart=page.locator('#efficacy-chart');
    const ready=()=>page.waitForFunction(()=>document.querySelector('#efficacy-chart')?.dataset.reportReady==='true');
    await ready();
    assert.equal(await page.locator('#clinical-presentation').inputValue(),'report');
    const report=()=>chart.evaluate(g=>{
      const entries=[...g.querySelectorAll('.annotation')].slice(1);
      const boxes=entries.map(n=>n.querySelector('.annotation-text-g').getBoundingClientRect());
      const overlaps=boxes.filter((a,i)=>boxes.slice(i+1).some(b=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom));
      return {width:g.clientWidth,height:g.clientHeight,left:g.layout.xaxis.range[0],overlaps:overlaps.length,
        labels:Number(g.dataset.reportLabels), text:entries.map(n=>n.textContent).join('\n'),
        expected:g.data.filter(t=>t.mode==='markers'&&t.x[0]!=null).reduce((sum,t)=>sum+t.x.length,0)};
    });
    const desktop=await report();
    assert.equal(desktop.labels,desktop.expected);
    assert.equal(desktop.overlaps,0);
    assert.equal(desktop.left,0);
    assert.ok(desktop.height>=600);
    assert.match(desktop.text,/GSBR-1290\s*120 mg · Ph II · −11\.3 pp/);
    assert.match(desktop.text,/Orforglipron\s*36 mg · Ph III · −9\.1 pp/);
    assert.match(desktop.text,/terminated/);
    assert.match(desktop.text,/SURMOUNT-1 · 数字化访视均值/);
    const image=page.waitForEvent('download');
    await page.locator('#clinical-export').getByRole('button',{name:/PNG/}).click();
    const png=await readFile(await (await image).path());
    assert.equal(png.subarray(1,4).toString(),'PNG');
    assert.equal(png.readUInt32BE(16),desktop.width*2);
    assert.equal(png.readUInt32BE(20),desktop.height*2);
    await chart.evaluate(g=>window.Plotly.relayout(g,{'xaxis.range':[16,65]}));
    await page.waitForFunction(expected=>{
      const g=document.querySelector('#efficacy-chart');
      return g.dataset.reportReady==='true'&&Number(g.dataset.reportLabels)<expected;
    },desktop.expected);
    assert.equal((await report()).overlaps,0);
    await chart.evaluate(g=>window.Plotly.relayout(g,{'xaxis.range':[0,104]}));
    await page.waitForFunction(expected=>Number(document.querySelector('#efficacy-chart').dataset.reportLabels)===expected,desktop.expected);
    const originalSize=page.viewportSize();
    try{
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>{
        const graph=document.querySelector('#efficacy-chart');
        return Number(graph.dataset.reportWidth)===graph.clientWidth&&graph.clientWidth<390&&
          document.documentElement.scrollWidth<=innerWidth;
      });
      await ready();
      const mobile=await report();
      assert.equal(mobile.overlaps,0);
      assert.equal(mobile.labels,mobile.expected);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"mobile document overflows viewport");
    }finally{await page.setViewportSize(originalSize);}
    await chart.evaluate(g=>{
      const trace=g.data.find(t=>t.name==='HRS9531');
      const id=trace.customdata.find(v=>v.includes('NCT06841445/main-dose2')&&v.includes('/efficacy/'));
      g.emit('plotly_click',{points:[{customdata:id}]});
    });
    const coincident=page.locator('#clinical-detail').getByRole('button',{name:/50 mg/});
    await coincident.click();
    assert.match(await page.locator('#clinical-detail strong').textContent(),/50 mg/);
    await page.locator('#clinical-population').selectOption('obesity-t2d');
    await page.waitForFunction(()=>document.querySelector('#clinical-context').textContent.includes('当前筛选人群'));
    await page.locator('#clinical-population').selectOption('obesity-no-t2d');
    await page.locator('.clinical-advanced > summary').click();
    await page.locator('#clinical-comparison').selectOption('strict');
    await page.waitForFunction(()=>document.querySelector('#clinical-context').textContent.includes('严格可比')&&
      document.querySelector('#efficacy-chart').data.some(t=>t.name==='Orforglipron'&&t.y.includes(-11.5)));
    assert.equal(await chart.evaluate(g=>g.data.find(t=>t.name==='Orforglipron').y.includes(-11.5)),true);
    await page.locator('#clinical-comparison').selectOption('descriptive');
    await page.locator('#clinical-from').fill('');
    await page.locator('#clinical-from').dispatchEvent('change');
    await page.locator('#clinical-until').fill('');
    await page.locator('#clinical-until').dispatchEvent('change');
    await page.locator('#clinical-view').selectOption('curves');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data.some(t=>t.name.startsWith('VCT220')&&t.x.length===7));
    return 'Report labels, desktop/mobile collision check, original-sized PNG, population mismatch, estimand matching and VCT220 visits';
  },true);
  await check('innovative/sales-period-and-pipeline',async()=>{
    await go('innovative-drugs/glp1/?product=mounjaro#sales');
    await graph('#sales-chart');
    assert.equal(await page.locator('#sales-product').inputValue(),'mounjaro');
    assert.equal(await page.locator('#sales-mode').inputValue(),'yoy');
    await page.locator('#sales-mode').selectOption('value');
    await page.waitForFunction(()=>document.querySelector('#sales-chart').data?.some(r=>r.y.includes(10723)));
    await page.locator('#pipeline-open summary').click();
    await page.locator('#pipeline-search').fill('NCT04184622');
    await page.locator('#pipeline-state').selectOption('all');
    await page.locator('#pipeline-table tbody a[href*="NCT04184622"]').waitFor();
    assert.equal(await page.locator('#pipeline-table tbody tr').count(),1);
    await page.locator('#market-open summary').click();
    await page.locator('#market-content').getByRole('heading',{name:'CMS Part D 公共数据'}).waitFor();
    assert.match(await page.locator('#market-content').textContent(),/2024/);
    return 'Mounjaro USD 10,723 million, pipeline filter and separately reported CMS spending';
  },true);
}
