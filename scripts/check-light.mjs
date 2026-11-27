import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.LAB_URL || 'http://127.0.0.1:5193/';
const out = process.argv[2];
if (!out) throw Error('Pass a directory for the screenshots and measurements.');
await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:'chrome',args:['--use-gl=angle','--use-angle=metal']});
const page = await browser.newPage({viewport:{width:1440,height:900}});
const button = name => page.getByRole('button',{name,exact:true});
const select = name => page.getByLabel(name,{exact:true});
const viewport = page.locator('.model-viewport');
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(15000);
const report={browser:browser.version(),host:new URL(url).hostname,cases:{},errors,result:'FAIL'};

async function stage(i) {
  await page.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',i);
}
async function transit(label) {
  await stage(0);
  for (let i=1;i<=6;i++) {
    await button('Next stage').click();
    await stage(i);
    if (label==='slow' && i===3) {
      await select('Camera view').selectOption('Flow cell');
      await viewport.screenshot({path:join(out,'flow-cell.png')});
    }
  }
  report.cases[label]={landing:await page.locator('.stage-note').innerText()};
}
async function repeat(key,value,label) {
  await select('Variable').selectOption(key);
  await select('New value').selectOption(value);
  await button('Start repeat').click();
  await transit(label);
}
async function readPair(channel) {
  await select('Detector channel').selectOption(channel);
  const articles=page.locator('.physics-compare article');
  const data=[];
  for (let i=0;i<2;i++) {
    const text=await articles.nth(i).innerText();
    const [,height,area,width]=text.match(/Height ([\d.]+) · Area ([\d.]+) · Width ([\d.]+)/);
    const [,interval]=text.match(/405 → 488 transit ([\d.]+) ms/);
    data.push({height:+height,area:+area,width:+width,interval:+interval});
  }
  return data;
}
try {
  await page.goto(url);
  await button('Setup').click();
  await page.getByRole('tab',{name:'Acquisition'}).click();
  await select('Matched transit preset').selectOption('1');
  await page.keyboard.press('Escape');
  await button('Follow one cell').click();
  await transit('slow');
  await repeat('transitSpeed','2','fast');
  const [slow,fast]=await readPair('FSC');
  Object.assign(report.cases.slow,slow);
  Object.assign(report.cases.fast,fast);
  assert.ok(Math.abs(fast.width-slow.width/2)<=.125 && Math.abs(fast.height/slow.height-1)<.05);
  assert.ok(Math.abs(fast.interval-slow.interval/2)<3.34);
  await page.locator('.physics-compare').screenshot({path:join(out,'transit-comparison.png')});
  await repeat('transitSpeed','1','restored');
  assert.deepEqual((await readPair('FSC'))[1],slow);
  await repeat('cartridge','1','filter');
  assert.deepEqual(...await readPair('FSC'));
  const [before,after]=await readPair('B530');
  assert.ok(after.area<before.area);
  report.cases.filter.signal=[before,after];
  await select('Camera view').selectOption('Optical bench');
  await viewport.screenshot({path:join(out,'optical-bench.png')});
  await select('Camera view').selectOption('Detector section');
  await page.getByText('Dynodes',{exact:true}).waitFor();
  await viewport.screenshot({path:join(out,'detector-section.png')});
  await repeat('cartridge','0','restoredFilter');
  assert.deepEqual((await readPair('B530'))[1],before);
  await select('Camera view').selectOption('Nozzle section');
  const camera=page.getByRole('region',{name:'Nozzle inspection camera'});
  await camera.getByRole('button',{name:/Inspect D\d+ breakoff/}).click();
  const frame=()=>camera.locator('p').first().innerText();
  const first=await frame();
  await button('Next phase').click();
  assert.match(await frame(),/Phase 90°/);
  await button('Next drop').click();
  const second=await frame();
  assert.equal(+second.match(/D(\d+)/)[1],+first.match(/D(\d+)/)[1]+1);
  report.jet=[first,second,await camera.locator('.jet-readout').innerText()];
  await viewport.screenshot({path:join(out,'nozzle-strobe.png')});
  await camera.screenshot({path:join(out,'strobe-readout.png')});
  assert.deepEqual(errors,[]);
  report.result='PASS';
} catch(error) {
  report.failure=String(error).split('\n')[0];
  report.lastState=(await page.locator('body').innerText()).slice(-2200);
  process.exitCode=1;
} finally {
  await writeFile(join(out,'light-browser.json'),JSON.stringify(report,null,2));
  console.log(report.result,report.failure||'');
  await browser.close();
}
