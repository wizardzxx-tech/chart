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
    assert.equal(data.filter(r=>r.line?.dash==='dash').length,2);
    await page.locator('#clinical-route').selectOption('oral');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data?.some(r=>r.name==='Orforglipron')&&
      !document.querySelector('#efficacy-chart').data?.some(r=>r.name==='Tirzepatide'));
    await page.locator('#clinical-metric').selectOption('weight');
    await page.waitForFunction(()=>document.querySelector('#efficacy-chart').data?.some(r=>r.y.includes(-11.2)));
    await page.locator('#clinical-benchmark').selectOption('none');
    const download=page.waitForEvent('download');
    await page.locator('#clinical-export').getByRole('button',{name:'下载筛选 CSV'}).click();
    const file=await download;
    const csv=await readFile(await file.path(),'utf8');
    assert.match(csv,/NCT05869903/);
    assert.match(csv,/\-11\.2/);
    assert.doesNotMatch(csv,/NCT04184622/);
    await page.locator('#efficacy-chart').evaluate(node=>{
      const trace=node.data.find(r=>r.name==='Orforglipron');
      node.emit('plotly_click',{points:[{customdata:trace.customdata[0]}]});
    });
    await page.locator('#clinical-detail a[href*="NCT05869903"]').waitFor();
    assert.match(await page.locator('#clinical-detail').textContent(),/ATTAIN-1/);
    return 'STEP 1 −12.4 ppt, SURMOUNT-1 −17.8 ppt, 2 digitized traces, oral/absolute filters, CSV and source detail';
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
