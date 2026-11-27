import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const out = process.argv[2];
const url = process.argv[3] || 'http://127.0.0.1:5288/';
await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:'chrome', args:['--use-gl=angle','--use-angle=metal']});
const page = await browser.newPage({viewport:{width:1440,height:920}, deviceScaleFactor:1.5, reducedMotion:'reduce'});
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const button = name => page.getByRole('button', {name,exact:true});
const receipt = [];
try {
  await page.goto(url);
  await page.locator('.model-viewport canvas').waitFor();
  await button('Follow one cell').click();
  for (const [name, value, outlet] of [['stable',null,'T1'],['weak','0.4','WASTE'],['recovered','1','T1']]) {
    if (value) {
      await page.getByLabel('Variable',{exact:true}).selectOption('drive');
      await page.getByLabel('New value',{exact:true}).selectOption(value);
      await button('Start repeat').click();
    }
    for (let stage=0; stage<7; stage++) {
      if (stage) await button('Next stage').click();
      await page.waitForFunction(i => document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',stage);
      if (stage < 5) continue;
      await page.getByLabel('Camera view').selectOption(stage===5?'Nozzle section':'Collection');
      const inspector=page.getByRole('region',{name:'Nozzle inspection camera'});
      await inspector.waitFor();
      const note=await page.locator('.stage-note').innerText();
      const reading=await inspector.innerText();
      assert.match(reading, value==='0.4' ? /Charge held/i : /Charge enabled/i);
      if(stage===6) assert.match(note,new RegExp('Arrived at '+outlet));
      receipt.push({name,stage,note,reading});
      const view=page.locator('.model-viewport');
      await view.scrollIntoViewIfNeeded();
      await page.waitForTimeout(450);
      await view.screenshot({path:join(out,name+'-'+stage+'.png')});
      if(stage===6) {
        await inspector.getByRole('button',{name:/Inspect D\d+ breakoff/}).click();
        for(let phase=0;phase<(process.env.FILM ? 19 : 4);phase++) {
          if(phase) await button('Next phase').press('Enter');
          await view.scrollIntoViewIfNeeded();
          await page.waitForTimeout(140);
          await view.screenshot({path:join(out,name+'-flight-'+phase+'.png')});
        }
        await button('Track trace').click();
        if (name==='weak' && process.env.FILM) {
          await page.locator('.physics-compare').screenshot({path:join(out,'pulse-comparison.png')});
          await inspector.screenshot({path:join(out,'monitor.png')});
        }
      }
    }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS · T1 → waste → T1');
} finally {
  await writeFile(join(out,'breakoff-browser.json'),JSON.stringify({url,browser:browser.version(),receipt,errors},null,2));
  await browser.close();
}
