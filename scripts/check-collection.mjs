import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [out,url] = process.argv.slice(2);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--use-gl=angle','--use-angle=metal']});
const p=await browser.newPage({viewport:{width:1440,height:920},deviceScaleFactor:1.5,reducedMotion:'reduce'});
const errors=[],runs=[];
p.on('pageerror',e=>errors.push(e.message));
const button=name=>p.getByRole('button',{name,exact:true});
try {
  await p.goto(url);await button('Follow one cell').click();
  for(const [label,depth,outlet] of [['center',null,'T1'],['miss','0.3','catch tray'],['reseated','0','T1']]) {
    if(depth!==null) {
      await p.getByLabel('Variable',{exact:true}).selectOption('holderDepth');
      await p.getByLabel('New value',{exact:true}).selectOption(depth);
      await button('Start repeat').click();
    }
    for(let stage=0;stage<7;stage++) {
      if(stage) await button('Next stage').click();
      await p.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',stage);
    }
    const note=await p.locator('.stage-note').innerText();
    assert.ok(note.includes('Arrived at '+outlet),note);
    await p.getByLabel('Camera view').selectOption('Side stream');
    await button('Freeze at tube lip').press('Enter');
    for(const camera of ['Side stream','Tube mouth']) {
      await p.getByLabel('Camera view').selectOption(camera);
      const inspector=p.getByRole('region',{name:'Nozzle inspection camera'});
      const reading=await inspector.innerText();
      assert.match(reading,/Frozen image/);assert.match(reading,/Selected D9.*charge -2/);
      assert.match(reading,/edge clearance/);
      const view=p.locator('.model-viewport');await view.scrollIntoViewIfNeeded();
      await p.waitForTimeout(450);
      await view.screenshot({path:join(out,label+'-'+camera+'.png')});
      runs.push({label,camera,note,reading});
    }
    await button('Track trace').click();
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'collection-browser.json'),JSON.stringify({browser:browser.version(),runs,errors},null,2));
} finally {await browser.close();}
