const { chromium } = await import(process.env.CHART_PLAYWRIGHT || 'playwright');
import { writeFile } from 'node:fs/promises';
const base=process.argv[2]||'http://127.0.0.1:8329/v2/';
const dest=process.argv[3]||'site-browser-observations.json';
const quick=process.argv.includes('--quick');
const routes=['','dashboard/','pharmacy/','blood-products/','vaccines/','ophthalmology/','medical-insurance/','medical-services/','api/','medical-devices/','biosimilars/','insulin/','ivd-icl/','update-center/','linshi/'];
const browser=await chromium.launch({headless:true,...(process.env.CHART_CHROME ? {executablePath:process.env.CHART_CHROME} : {})});
const signatures=()=>[...document.querySelectorAll('table,.js-plotly-plot,canvas,.sparkline,svg,[role="status"],output,.summary-card')].map((x)=>{
 if(x.classList.contains('js-plotly-plot'))return JSON.stringify((x.data||[]).map(s=>[s.name,s.x?.length,s.x?.[0],s.x?.at?.(-1),s.y?.[0],s.y?.at?.(-1),s.visible]));
 if(x.tagName==='TABLE'){
  const rr=[...x.rows];
  return [rr.length,...rr.slice(0,3).map(r=>r.innerText.slice(0,250)),rr.at(-1)?.innerText?.slice(0,160)].join('|');
 }
 return [x.textContent?.slice(0,130),x.childElementCount,x.getAttribute('viewBox'),x.getAttribute('d')].join('|');
}).join('\n');
const extract=()=> {
 const section=(el)=>el.closest('section,article,[id^="tab-"],[data-working-capital-panel]')?.querySelector('h1,h2,h3')?.textContent?.trim() ||
    el.closest('details')?.querySelector('summary')?.textContent?.trim() || document.title;
 const label=(el)=>el.getAttribute('aria-label')||el.getAttribute('title')||el.getAttribute('placeholder')||
   el.labels?.[0]?.innerText?.trim()?.slice(0,125)||el.textContent?.trim()?.slice(0,125)||el.id||el.name||el.tagName;
 const controls=[...document.querySelectorAll('select,input:not([type="hidden"]),button,summary')];
 const tables=[...document.querySelectorAll('table')].map((t,i)=>({n:i,section:section(t),head:t.querySelector('thead')?.textContent?.trim()?.slice(0,145)||t.rows[0]?.textContent?.trim()?.slice(0,145)||'',rows:t.rows.length}));
 const plots=[...document.querySelectorAll('.js-plotly-plot,canvas,[role="img"] svg,svg[role="img"],.sparkline')].filter((x,i,a)=>!a.some((p,j)=>j!==i&&p.contains(x))).map((x,i)=>({
  n:i,section:section(x),id:x.id,type:x.tagName, traces:(x.data||[]).map(d=>({name:d.name,type:d.type,x:d.x?.length,y:d.y?.length,yaxis:d.yaxis,connectgaps:d.connectgaps})),
  title:x.layout?.title?.text||x._fullLayout?.title?.text||'',unit:x.layout?.yaxis?.title?.text||x.layout?.yaxis?.title||'', latest:(x.data||[]).map(s=>[s.x?.at?.(-1),s.y?.at?.(-1)]),box:[x.getBoundingClientRect().width,x.getBoundingClientRect().height]
 }));
 return {tables,plots,controls:controls.map((el,i)=>({i,id:el.id,type:el.tagName==='INPUT'?(el.type||'text'):el.tagName.toLowerCase(),section:section(el),label:label(el),disabled:el.disabled||false,hidden:el.getClientRects().length===0,options:el.options?.length||0})),
 anchors:[...document.querySelectorAll('a[href]')].map(a=>[a.href,a.textContent.trim().slice(0,100),a.hasAttribute('download')]),
 loading:[...document.querySelectorAll('[role="status"]')].map(x=>x.innerText.trim()).filter(s=>s),
 heading:document.querySelector('h1')?.textContent||'', width:[document.documentElement.scrollWidth,window.innerWidth]};
};
const work=[...routes],out=[];
async function inspect(route) {
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 const page=await context.newPage(), rec={route,problems:[],operation:[],viewports:[],downloads:[]};
 function problem(type,info){ if(!rec.problems.some(x=>x.type===type&&x.info===info))rec.problems.push({type,info}); }
 page.on('pageerror',e=>problem('pageerror',e.message));
 page.on('console',m=>{if(m.type()==='error')problem('console',m.text().slice(0,350));});
 page.on('response',r=>{if(r.status()>=400)problem('http-'+r.status(),r.url());});
 page.on('requestfailed',r=>{if(!r.failure()?.errorText?.includes('ERR_ABORTED'))problem('request',r.url()+' '+r.failure()?.errorText);});
 page.on('download',d=>rec.downloads.push(d.suggestedFilename()));
 try {
  const get=await page.goto(new URL(route,base).href,{waitUntil:'domcontentloaded',timeout:30000});rec.status=get?.status();
  await page.waitForLoadState('networkidle',{timeout:9000}).catch(()=>{});
  await page.waitForTimeout(350);
  Object.assign(rec,route==='linshi/' ? {plots:[],tables:[],controls:[],anchors:[],loading:[]} : await page.evaluate(extract));
  if(!quick&&route!=='linshi/') {
   const mark='select,input:not([type="hidden"]),button,summary';
   for (const record of rec.controls) {
    const loc=record.id?page.locator('[id='+JSON.stringify(record.id)+']').first():page.locator(mark).nth(record.i);
    if(record.disabled||record.hidden){rec.operation.push({...record,outcome:record.disabled?'disabled':'hidden'});continue;}
    try {
     if(!(await loc.isVisible())){rec.operation.push({...record,outcome:'hidden after prior control'});continue;}
     const before=await page.evaluate(signatures);
     const actionable=await loc.evaluate(x=>({value:x.value,check:x.checked,options:[...(x.options||[])].filter(y=>!y.disabled&&y.value!==x.value&&y.value!=='').map(y=>y.value),type:x.type,open:x.closest('details')?.open,href:x.href}),null,{timeout:2500});
     let used;
     if(record.type==='select'&&actionable.options.length) {
      await loc.selectOption(actionable.options[0],{timeout:2600});used='select'; 
     } else if(['checkbox','radio'].includes(record.type)) {await loc.click({timeout:2600});used='check';
     } else if(['search','text','number'].includes(record.type)){
      const value=record.type==='number'?String((Number(actionable.value)||0)+1):'ZZZZ_AUDIT_NO_MATCH';
      await loc.fill(value,{timeout:2600});used='input';
     } else if(record.type==='range') {await loc.press('ArrowLeft',{timeout:2600});used='input';}
     else if(record.type==='summary'){await loc.click({timeout:2600});used='details';}
     else if(record.type==='button'&&/下载|导出|下一页|恢复默认|清除|全选|收起|排序|同比|绝对|月度|年度|取消选择/.test(record.label)){
      await loc.click({timeout:2600});used='button';
     }
     if(!used){rec.operation.push({...record,outcome:'catalogued'});continue;}
     const checks=await page.evaluate(signatures);
     if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
     const changed=before!==checks||rec.downloads.length>0;
     rec.operation.push({...record,outcome:changed?'observable change':used==='details'?'state changed':'no observed change'});
     if(used==='select'&&await loc.locator('option').filter({hasText:''}).count()&&actionable.value)await loc.selectOption(actionable.value,{timeout:1400}).catch(()=>{});
     if(used==='check'&&record.type==='checkbox')await loc.setChecked(actionable.check,{timeout:1400}).catch(()=>{});
     if(used==='input'&&record.type!=='range')await loc.fill(actionable.value??'',{timeout:1400}).catch(()=>{});
     if(used==='details')await loc.click({timeout:1300}).catch(()=>{});
    } catch (e) { rec.operation.push({...record,outcome:'error',detail:String(e).split('\n')[0]}); }
   }
  }
  for(const width of [1440,1024,390]) {
   await page.setViewportSize({width,height:900});
   await page.waitForTimeout(80);
   rec.viewports.push(await page.evaluate(()=>({width:innerWidth,actual:document.documentElement.scrollWidth,
    offenders:[...document.querySelectorAll('main section,main article,main nav,main h1,main table')].filter(x=>x.getBoundingClientRect().right>innerWidth+2&&!x.closest('.scroll-table,.table-scroll,.table-wrap,[style*="overflow"]')).slice(0,7).map(x=>x.id||x.className||x.tagName)})));
  }
  if (['dashboard/','pharmacy/','medical-insurance/','ivd-icl/','update-center/'].includes(route)) {
   if (process.env.CHART_SCREENSHOTS) await page.screenshot({path:process.env.CHART_SCREENSHOTS+'/'+(route.replace('/','')||'home')+'-mobile.png'});
  }
 } catch (e) { problem('navigation',String(e).split('\n')[0]); }
 await context.close();return rec;
}
await Promise.all(Array.from({length:3},async()=>{while(work.length){const route=work.shift();const result=await inspect(route);out.push(result);console.log(JSON.stringify([route,result.status,result.plots?.length,result.tables?.length,result.controls?.length,result.operation.length,result.problems.filter(x=>x.type!=='console').length,result.viewports.map(x=>[x.width,x.actual])]));}}));
await browser.close();
await writeFile(dest,JSON.stringify(out.sort((a,b)=>routes.indexOf(a.route)-routes.indexOf(b.route)),null,2)+'\n');
