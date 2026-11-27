import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import {createHash} from 'node:crypto';
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--use-gl=angle','--use-angle=metal']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
page.setDefaultTimeout(10000);
const report={browser:browser.version(),errors:[]};
let phase='opening';
page.on('pageerror',e=>report.errors.push({phase,stack:e.stack}));
const button=name=>page.getByRole('button',{name,exact:true});
const entry=process.env.LAB_URL||'http://127.0.0.1:5187';
try{
 await page.goto(entry);
 report.productionAsset=await page.locator('script[src*="/assets/index-"]').getAttribute('src');
 await page.locator('canvas').first().waitFor();
 const scene=page.locator('.model-viewport');
 for(const name of ['Exterior','Exploded','Cutaway']){
  await button(name).click();await page.waitForTimeout(1100);
  await scene.screenshot({path:'evidence/view-'+name+'.png'});
  if(name==='Exterior'){
    const canvas=scene.locator('canvas').first();
    const closed=createHash('sha256').update(await canvas.screenshot()).digest('hex');
    await button('Open hatch').click();await page.waitForTimeout(650);
    const opened=createHash('sha256').update(await canvas.screenshot()).digest('hex');
    assert.notEqual(closed,opened);await button('Close hatch').click();
    await page.waitForTimeout(650);report.hatch='Opened and closed; 3D canvas changed.';
  }
  if(name==='Cutaway')await page.screenshot({path:'evidence/opening.png'});
 }
 const camera=page.getByLabel('Camera view');
 for(const preset of await camera.locator('option').allTextContents()){
  if(preset==='Overview')continue;
  await camera.selectOption({label:preset});await page.waitForTimeout(1100);
  await scene.screenshot({path:'evidence/view-'+preset.replace(/[^a-z0-9]+/ig,'-')+'.png'});
 }
 await camera.selectOption({label:'Overview'});
 await button('Follow one cell').click();
 report.stages=[];
 for(let i=0;i<7;i++){
  if(i)await button('Next stage').click();
  await page.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',i);
  report.stages.push(await page.locator('.trace-stages [aria-current]').innerText());
 }
 report.arrival=await page.locator('.stage-note').innerText();assert.match(report.arrival,/T1/);
 await button('Replay cell').click();
 await page.getByText(/Cell 0001.*Replay/).waitFor();
 for(let i=0;i<6;i++)await button('Next stage').click();
 phase='inspect point navigation';await button('Inspect point').click();
 await page.getByRole('heading',{name:'Event #1',exact:true}).waitFor();
 report.inspected=1;phase='mobile trace';
 await page.goto(entry);await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 await button('Follow one cell').focus();await page.keyboard.press('Enter');
 await button('Next stage').focus();await page.keyboard.press('Enter');
 await page.getByText('Sheath focus.',{exact:true}).waitFor();
 report.mobileStage=await page.locator('.trace-stages [aria-current]').innerText();
 report.mobileOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
 phase='context loss';await page.locator('.canvas-layer canvas').evaluate(canvas=>canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
 await page.getByText('Instrument process diagram').waitFor();await button('Next stage').click();
 await page.getByText('405 nm laser.',{exact:true}).waitFor();
 report.afterContextLoss=await page.locator('.stage-note').innerText();
 for(let i=3;i<7;i++){await button('Next stage').focus();await page.keyboard.press('Enter');await page.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',i);}
 assert.match(await page.locator('.stage-note').innerText(),/Arrived at T1/);
 await button('Finish run').focus();await page.keyboard.press('Enter');await page.getByText('Run complete',{exact:true}).waitFor();
 report.mobileKeyboardRun='Reduced motion, 390px. Completed collection and sealed the run with keyboard after WebGL context loss.';
 await page.goto(entry);await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:'no-preference'});
 await page.locator('.canvas-layer canvas').waitFor();await button('Run sample').click();
 phase='frame timing';report.frameTiming={};
 for(const mode of ['standard','reduced']){
  if(mode==='reduced'){await button('Display layers').click();await page.getByLabel('Reduced detail').check();await button('Display layers').click();}
  await page.waitForTimeout(800);
  report.frameTiming[mode]=await page.evaluate(()=>new Promise(resolve=>{
   const times=[];function tick(t){times.push(t);if(times.length<181){requestAnimationFrame(tick);return;}
    const dt=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    resolve({frames:180,meanFps:180000/(t-times[0]),p95Ms:dt[170]});}requestAnimationFrame(tick);
  }));
 }
 assert.equal(report.mobileOverflow,0);assert.deepEqual(report.errors,[]);report.result='PASS';
}catch(e){report.failure=e.message;process.exitCode=1}finally{
 await writeFile('evidence/instrument-browser.json',JSON.stringify(report,null,2));await browser.close();console.log(report);
}
