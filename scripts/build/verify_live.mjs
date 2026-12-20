import {createHash} from 'node:crypto';
import {readFile,writeFile,appendFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {verifyAlzheimers} from './verify_alzheimers.mjs';
import {verifyInnovative} from './verify_innovative.mjs';
import {verifyImmunology} from './verify_immunology.mjs';
import {verifyOncology} from './verify_oncology.mjs';
import {verifyDashboard} from './verify_dashboard.mjs';
import {verifyIVD} from './verify_ivd.mjs';
import {verifyStandardization} from './verify_standardization.mjs';
import {verifyPostAudit} from './verify_post_audit.mjs';
import {verifyAuditRepairs} from './verify_audit.mjs';

const [base,manifestName,reportName]=process.argv.slice(2);
const manifest=JSON.parse(await readFile(manifestName,'utf8'));
const checks=[];
const url=path=>new URL('v2/'+path,base.endsWith('/')?base:base+'/');
async function check(id,run,required=false){
  try {
    const result=await run();
    checks.push({id,required,status:result?.skip?'skipped':'passed',detail:result?.skip||result||null});
  } catch(error){
    checks.push({id,status:'failed',detail:error.message});
  }
}
async function verifyHash(path,expected){
  for(let retry=0;retry<6;retry++){
    try{
      const target=new URL(path,base.endsWith('/')?base:base+'/');
      target.searchParams.set('verify',expected.slice(0,12));
      const r=await fetch(target,{signal:AbortSignal.timeout(15000)});
      if(r.ok&&createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex')===expected)return;
    }catch(error){if(retry===5)throw error;}
    if(retry<5)await delay(2500);
  }
  throw new Error('Online asset SHA-256 differs from deployed commit');
}
const queue=Object.entries(manifest.hashes);
await Promise.all(Array.from({length:12},async()=>{
 while(queue.length){
  const [path,hash]=queue.shift();
  await check(path,()=>verifyHash(path,hash));
 }
}));
const {chromium}=await import(process.env.CHART_PLAYWRIGHT||'playwright');
const browser=await chromium.launch(process.env.CHART_CHROME?{executablePath:process.env.CHART_CHROME}:{});
const page=await browser.newPage();
page.setDefaultTimeout(25000);
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
const cn=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const printed=v=>v==null?'—':cn.format(v);
const load=async(path)=>{
  const dest=url(path);
  const response=await page.goto(dest.href,{waitUntil:'domcontentloaded'});
  assert(response?.ok(),`Read ${dest.pathname}`);
};
try {
  await check('financials.standard',async()=>{
    if(!manifest.finance)return {skip:'No normalized financial series in this commit'};
    await load('pharmacy/');
    const panel=page.locator('[data-research-finance]');
    const picker=panel.getByRole('combobox',{name:'公司'});
    await picker.selectOption(manifest.finance.ticker);
    assert((await panel.textContent()).includes(manifest.finance.period),'Latest financial filing absent from chart panel');
    const revenues=await panel.locator('svg circle title').allTextContents();
    assert(revenues.at(-1)?.includes(printed(manifest.finance.quarter_revenue/1e6)+' CNY 百万'),
      'Rendered quarter revenue differs or is labelled with the wrong unit');
    await panel.getByRole('combobox',{name:'财务指标'}).selectOption('ccc');
    await panel.getByRole('combobox',{name:'财务口径'}).selectOption('ttm');
    assert(await panel.locator('svg circle').count()>1,'CCC history and TTM switch unavailable');
    return manifest.finance.period;
  },true);
  await check('cms.partb-values',async()=>{
    if(!manifest.cms)return {skip:'No automatically sourced current CMS cumulative period'};
    await load('biosimilars/#market');
    const metric=page.locator('#cms-metric');
    if(manifest.cms_value)await page.locator('#cms-molecule').selectOption('aflibercept');
    await metric.selectOption('quarterSpending');
    const period=page.locator('#market-period');
    await period.selectOption(manifest.cms);
    await page.locator('#market-table').locator('xpath=ancestor::details/summary').click();
    await page.locator('#market-table tbody tr').first().waitFor();
    assert(await period.locator('option[value="2026Q1"]').count()===1,'Legacy quarterly option missing');
    assert((await period.locator('option:checked').textContent()).includes('累计'),'Cumulative window mislabeled');
    if(manifest.cms_value){
      const code=manifest.cms_value.code;
      const value=page.locator('#market-table tbody tr').filter({hasText:code});
      const decimal=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
      assert((await value.textContent()).includes('$'+decimal.format(manifest.cms_value.spending)),'Part B rendered spending differs');
    }
    const annual=manifest.cms_full_year;
    if(annual){
      await period.selectOption('2025FY');
      const code=page.locator('#market-table tbody tr').filter({hasText:annual.code});
      const dollars=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
      assert((await period.locator('option:checked').textContent()).includes('全年'),'Full-year Part B scope mislabeled');
      assert((await code.textContent()).includes('$'+dollars.format(annual.spending)),'Approved full-year values did not replace the old version');
    }
    return manifest.cms;
  },true);
  for(const [topic,feed] of Object.entries({api:'api','medical-devices':'devices',vaccines:'vax'})){
    await check(feed+'.trade-monthly',async()=>{
      await load(topic+'/');
      const panel=page.locator('[data-monthly-trade]');
      await panel.waitFor();
      await panel.getByRole('combobox',{name:'月度数据来源'}).selectOption('original');
      const expected=manifest.monthly[topic];
      if(!expected)return {skip:'No accepted monthly observations published'};
      await panel.getByRole('combobox',{name:'月度商品'}).selectOption(expected.product);
      await panel.getByRole('combobox',{name:'月度贸易方向'}).selectOption(expected.flow);
      assert((await panel.textContent()).includes(expected.period.slice(0,7)),'Latest published period missing from month table');
      assert(await panel.locator('svg circle').count()>0,'Accepted observations did not render');
      const latest=panel.locator('tbody tr').first().locator('td');
      for(const [index,field] of [[1,'amount'],[2,'qty'],[3,'asp'],[4,'growth'],[6,'rolling']]){
        assert(await latest.nth(index).textContent()===printed(expected[field]),'Monthly original-series value differs: '+field);
      }
      return expected.period;
    });
  }
  for(const topic of ['api','medical-devices','vaccines']){
    await check(topic+' 近期海关摘要数值',async()=>{
      const expected=manifest.fresh_trade?.[topic];
      if(!expected)return {skip:'Coverage report lacks this required current reference observation'};
      await load(topic+'/');
      const panel=page.locator('[data-monthly-trade]');
      await panel.getByRole('combobox',{name:'月度数据来源'}).selectOption('summary');
      await panel.getByRole('combobox',{name:'月度商品'}).selectOption(expected.product);
      await panel.getByRole('combobox',{name:'月度贸易方向'}).selectOption('X');
      const cells=await panel.locator('tbody tr').first().locator('td').allTextContents();
      const expectedValues=[expected.period.slice(0,7),printed(expected.amount),printed(expected.qty),printed(expected.asp)];
      assert(cells.slice(0,4).join('|')===expectedValues.join('|'),'Current customs amount, unit quantity or rate differs');
      assert((await panel.textContent()).includes(expected.unit==='kg'?'千克':expected.unit||'待核实'),'Displayed quantity unit differs');
      return expected.period;
    },true);
    await check(topic+' HS10 历史对照数值',async()=>{
      const expected=manifest.reference_trade?.[topic];
      if(!expected)return {skip:'No HS10 source observation for the required reference code'};
      await load(topic+'/');
      const panel=page.locator('[data-monthly-trade]');
      await panel.waitFor();
      if(expected.isolated){
        assert(await panel.getAttribute('data-history-visible')==='0'&&await panel.locator('option[value="history"]').count()===0&&
          (await panel.textContent()).includes('跨税号重合'),'Unverified historical series exposed or isolation ledger unavailable');
        return {isolated:true};
      }
      await panel.getByRole('combobox',{name:'月度数据来源'}).selectOption('history');
      await panel.getByRole('combobox',{name:'月度商品'}).selectOption(expected.product);
      const cells=await panel.locator('tbody tr').first().locator('td').allTextContents();
      assert(cells.slice(0,4).join('|')===[expected.period.slice(0,7),printed(expected.amount),'—','—'].join('|'),
        'Independently reported HS10 amount differs or an unsupported quantity or ASP rendered');
      return expected.period;
    },true);
  }
  await check('经营指标核准值',async()=>{
    if(!manifest.operating)return {skip:'No reviewed operating value in this production snapshot'};
    await load('blood-products/');
    const row=page.locator('[data-operating-reviewed] tbody tr').filter({hasText:'采浆量'}).first();
    await row.waitFor();
    const cells=await row.locator('td').allTextContents();
    assert(cells[3]===printed(manifest.operating.value)&&cells[4]==='吨'&&cells[5]==='全年',
      'Approved collection volume or its scope differs');
    return manifest.operating.period;
  },true);
  await check('vax.agency-coverage',async()=>{
    if(!manifest.agency)return {skip:'Agency disclosure monitor has no snapshot'};
    await load('vaccines/');
    const panel=page.locator('[data-agency-coverage]');
    await panel.getByRole('combobox',{name:'批签发覆盖周'}).selectOption(manifest.agency.period);
    assert(await panel.locator('tbody tr').count()===manifest.agency.total,'Agency report did not render all institutions');
    return manifest.agency.period;
  });
  await check('update-center',async()=>{
    await load('update-center/');
    const filter=page.getByRole('combobox',{name:'状态'});
    await filter.selectOption('Partial success');
    await page.getByRole('searchbox',{name:'搜索'}).fill('cms.partb-values');
    assert(await page.locator('[data-update-center] tbody tr').count()<=1,'Dataset text and status filters did not combine');
    const fieldPanel=page.locator('[data-field-coverage]');
    await fieldPanel.getByRole('combobox',{name:'字段覆盖公司'}).selectOption('AMGN.US');
    assert((await fieldPanel.locator('tbody tr').filter({hasText:'销售及管理费用合计'}).textContent()).includes('有值'),
      'SEC combined SG&A is missing from the native financial evidence');
    const reviewPanel=page.locator('[data-operating-review]');
    if(manifest.operating){
      const options=await reviewPanel.getByRole('combobox').locator('option').allTextContents();
      assert(options.some(x=>x.includes('600161.SH')),'Cannot find the approved original filing in the operating review');
    }
    return 'Dataset filters, SEC combined SG&A, and operating approval accessible';
  });
  if (manifest.dashboard) await verifyDashboard(page, base, check);
  if (manifest.ivd) await verifyIVD(page, url, check);
  if (manifest.audit) await verifyAuditRepairs(page, url, check);
} finally {
  if (manifest.post_audit) await verifyPostAudit(page,url,check);
  if (manifest.innovative) await verifyInnovative(page,url,check);
  if(manifest.hashes["v2/innovative-drugs/alzheimers/research.json"])await verifyAlzheimers(page,url,check);
  if (manifest.oncology) await verifyOncology(page,url,check);
  if (manifest.immunology) {
    // A second Pages deployment can replace generated files after the initial hash sweep.
    // Keep the failed check and report, even when the bootstrap JSON is missing.
    await check('Immunology snapshot at browser verification',async()=>{
      await verifyImmunology(page,url,check);
      return 'Generated research snapshot available';
    },true);
  }
  if (manifest.research_standard) await verifyStandardization(page,url,check);
  if(Object.keys(manifest.hashes).some(p=>p.endsWith('explorer/index.html'))){
    await check('Search → company → chart explorer',async()=>{
      await page.setViewportSize({width:1320,height:880});
      await load('');
      await page.locator('.finder input').fill('Mindray');
      await page.locator('.finder button').click();
      await page.locator('#list h2 a').first().click();
      await page.locator('#notice a').click();
      await page.locator('#outputButtons button').first().waitFor();
      const trace=await page.locator('#canvas').evaluate(e=>e.data[0]);
      assert(trace.name.includes('迈瑞')&&trace.y.some(Number.isFinite),'Missing Mindray series');
      await page.selectOption('#mode','index');
      await page.waitForFunction(()=>document.querySelector('#caption').textContent.includes('= 100'));
      assert(await page.locator('#canvas').evaluate(e=>e.data[0].y.includes(100)),'No index base');
      return trace.name;
    },true);
  }
  if(manifest.hashes['v2/explorer/compare.js']){
    await check('Qualified plasma values and fixed peers',async()=>{
      await load('explorer/?ids=b9ac46aba5ee9fa556b5,910d5c1a08703b18db4f&missing=all');
      await page.locator('#outputButtons a').waitFor();
      const observation=await page.locator('#canvas').evaluate(host=>host.data.map(t=>t.y[t.x.indexOf('2025-12')]));
      assert(observation[0]===null&&observation[1]===2801,'Check 2025 collection evidence: bounds cannot enter exact comparisons');
      return '2025 lower bound excluded, exact peer retained';
    },true);
  }
  if(manifest.hashes['v2/models/models.js']){
    await check('Model peers require sector-specific evidence',async()=>{
      await load('models/?model=ophthalmology&year=2025&peer=603939.SH');
      await page.waitForSelector('#scenario table');
      const tickers=await page.locator('#peer option').evaluateAll(xs=>xs.map(x=>x.value));
      assert(tickers.includes('300015.SZ')&&!tickers.includes('603939.SH'),'Generic revenue crossed sectors');
      assert(await page.inputValue('#peer')==='300015.SZ','Unrelated peer persisted');
      assert(await page.locator('#scenario table').count()===2,'Missing sensitivity grid');
      return 'Outpatient evidence required'
    },true);
  }
  if(manifest.hashes['v2/drugs/app.js']){
    await check('Unified research aliases and disease keys',async()=>{
      await load('drugs/?view=drug&q=AK112');
      const first=page.locator('.grid65 h3 a').first();await first.waitFor();
      for(const name of ['AK112','ivonescimab','依沃西单抗']){
        await page.fill('#q',name);
        assert((await first.getAttribute('href')).endsWith('m=ivonescimab'),'Molecule alias '+name);
      }
      const unique=await page.evaluate(async()=>{
        const {init}=await import('./core.js');const a=await init();
        return new Set(['ad','alzheimers','uc','urothelial'].map(k=>a.indicationsBy[k].disease_id)).size
      });
      const dates=await page.evaluate(async()=>{
        const {calendarRows}=await import('./events.js');
        const r={trial_id:'study',date_basis:'registry estimate',period:'2028-01'};
        const a=calendarRows([{...r,id:'a',molecule_id:'A'},{...r,id:'b',molecule_id:'B'}],[],[],'2026-12-14');
        return a.length===1&&a[0].members.length===2&&a[0].records.length===2
      });
      assert(dates,'Multi-arm trial date duplicated');
      const shared=await page.evaluate(async()=>{
        const {groupLinks}=await import('./clinical.js');
        const groups=groupLinks([{a:1,c:3},{a:2,c:3},{a:4,c:4}],['a','c']);
        return groups.get(3).length===2&&groups.get(4).length===1
      });
      assert(shared,'Shared control comparisons lost or duplicated');
      assert(unique===4,'AD and UC must not collapse');
      return 'same molecule, four distinct disease IDs';
    },true);
  }
  if(manifest.hashes['v2/drugs/review-index.json'])await check('Reviewed trial versions and generated snapshot',async()=>{
    await load('drugs/?view=clinical&review=NCT03548935');
    const rows=page.locator('[data-review=NCT03548935][data-ready=yes] tr[data-key]');
    await rows.first().waitFor();
    assert(await rows.filter({hasText:'Treatment policy estimand'}).count()===2,'STEP 1 estimands missing');
    assert(await rows.filter({hasText:'Hypothetical estimand'}).count()===2,'Second estimand missing');
    await load('innovative-drugs/beyond-pd1/');
    const linked=page.locator('[data-review="NCT05840016"]');
    await linked.evaluate(x=>{x.parentElement.open=true;x.open=true});
    await linked.locator('tr[data-key$="/os"]').waitFor();
    const os=JSON.parse(await linked.locator('tr[data-key$="/os"] pre').textContent());
    assert(os.截止==='2026-02-27'&&os.治疗组.includes('依沃西')&&os.治疗组.includes('替雷利珠')&&os.区间类型==='95% CI'&&os.随访月===21.4,'OS interim arm, CI or cutoff unavailable from topic');
    for(const key of ['v2/drugs/review-index.json','v2/innovative-drugs/immunology/research.json']){
      await verifyHash(key,manifest.hashes[key]);
    }
    return 'STEP 1 strategies separated, final snapshot hashes verified';
  },true);
  await browser.close();
}
const counts=Object.fromEntries(['passed','failed','skipped'].map(s=>[s,checks.filter(x=>x.status===s).length]));
await writeFile(reportName,JSON.stringify({commit:manifest.commit,counts,checks},null,2)+'\n');
const lines=checks.map(x=>`| ${x.id} | ${x.status} | ${x.detail||'—'} |`);
if(process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
  `## 线上 JSON 与浏览器验证\n\n提交 ${manifest.commit}\n\n| 检查 | 结果 | 依据 |\n|---|---|---|\n${lines.join('\n')}\n`);
console.log(JSON.stringify({counts,checks},null,2));
if(counts.failed||checks.some(x=>x.required&&x.status==='skipped'))process.exitCode=1;
