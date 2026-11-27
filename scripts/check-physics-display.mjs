import { chromium } from 'playwright';
import { tmpdir, cpus } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
const url = process.env.LAB_URL || 'http://127.0.0.1:5192/',
  out = process.env.PROOF_DIR || 'evidence/v1.2';
await mkdir(out, { recursive: true });
const result = {
  url,
  host: new URL(url).hostname,
  result: 'FAIL',
  hardware: cpus()[0].model,
  viewport: '1440x900',
  errors: [],
};
async function typography(page, name) {
  const findings = await page.evaluate(() => {
    const failures = [];
    let checked = 0;
    const controls = 'button,select,input,textarea,summary,[role="button"]';
    for (const el of document.querySelectorAll('#root *')) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
      const directText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!directText && !el.matches(controls)) continue;
      const minimum = el.closest(controls) ? 18 : 16;
      const size = parseFloat(getComputedStyle(el).fontSize);
      checked++;
      if (size < minimum) failures.push({ text: el.textContent.trim().slice(0, 60), size, minimum });
    }
    return { checked, failures, width: innerWidth, contentWidth: document.documentElement.scrollWidth };
  });
  (result.typography ??= {})[name] = findings;
}
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=metal'],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => result.errors.push(e.message));
  // Count only animation intervals containing a draw on the instrument WebGL canvas.
  await p.addInitScript(() => {
    let drawn = false;
    for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const original = WebGL2RenderingContext.prototype[fn];
      WebGL2RenderingContext.prototype[fn] = function (...args) {
        if (window.instrumentTimes && !drawn && this.canvas.closest('.canvas-layer')) drawn = true;
        return original.apply(this, args);
      };
    }
    function sample(time) {
      if (drawn && window.instrumentTimes) window.instrumentTimes.push(time);
      drawn = false;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  const response = await p.goto(url, { waitUntil: 'networkidle' });
  assert.ok(response?.ok(), 'Instrument page must load');
  assert.match(await p.title(), /Flow cytometer/);
  result.bundle = await p.locator('script[type="module"][src]').first().getAttribute('src');
  result.browser = browser.version();
  await p.getByRole('button', { name: 'Run sample', exact: true }).click();
  for (const quality of ['standard', 'reduced']) {
    if (quality === 'reduced') {
      await p.getByLabel('Display layers').click();
      await p.getByLabel('Reduced detail').check();
      await p.keyboard.press('Escape');
    }
    await p.waitForTimeout(900);
    await p.evaluate(() => { window.instrumentTimes = []; });
    await p.waitForFunction(() => window.instrumentTimes.length >= 181, null, { timeout: 45000 });
    result[quality] = await p.evaluate(() => {
      const ts = window.instrumentTimes;
      window.instrumentTimes = null;
      const times = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
      const frames = times.length;
      return { frames, fps: frames * 1000 / (ts.at(-1) - ts[0]), p95: times[Math.ceil(frames * .95) - 1] };
    });
  }
  await p.reload({ waitUntil: 'networkidle' });
  await typography(p, 'desktop');
  for (const width of [1024, 873, 850, 801, 800, 720, 641, 640, 390, 320]) {
    await p.setViewportSize({ width, height: 900 });
    await typography(p, 'instrument' + width);
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.getByRole('button', { name: 'Follow one cell', exact: true }).click();
  await p.setViewportSize({width:873,height:900});
  await p.getByLabel('Track cell camera').waitFor();
  await p.getByLabel('Camera view').selectOption('Detector section');
  result.compactCamera = await p.evaluate(() => {
    const camera = document.querySelector('.camera-select').getBoundingClientRect();
    const track = document.querySelector('.track-camera').getBoundingClientRect();
    const labels = [...document.querySelectorAll('.instrument-readouts > div > span')].map(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    });
    const overlaps = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return { cameraOverlap:overlaps(camera,track), labelOverlap: labels.some((a,i) => labels.slice(i+1).some(b=>overlaps(a,b))) };
  });
  assert.deepEqual(result.compactCamera,{cameraOverlap:false,labelOverlap:false});
  await p.setViewportSize({width:1440,height:900});
  for (let i = 1; i <= 5; i++) {
    await p.getByRole('button', { name: 'Next stage', exact: true }).click();
    await p.waitForFunction(i => document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current') === 'step', i);
    if (i !== 2 && i !== 5) continue;
    if (i === 2) await p.getByLabel('Detector channel').selectOption('V450');
    await p.getByLabel('Camera view').selectOption(i === 2 ? 'Flow cell' : 'Collection');
    await p.getByRole('heading', { name: i === 2 ? 'Cuvette section' : 'Droplet section' }).waitFor();
    await p.waitForTimeout(650);
    await p.locator('.model-viewport').screenshot({ path: join(out, i === 2 ? 'cuvette.png' : 'breakoff.png') });
  }

} finally {
  await browser.close();
  await writeFile(join(out, 'display.json'), JSON.stringify(result, null, 2) + '\n');
}
const dir = await mkdtemp(join(tmpdir(), 'physics-zoom-')),
  ext = join(dir, 'ext');
await mkdir(ext);
await writeFile(
  join(ext, 'manifest.json'),
  JSON.stringify({
    name: 'Cytometer zoom test',
    version: '1',
    manifest_version: 3,
    permissions: ['tabs'],
    background: { service_worker: 'worker.js' },
  })
);
await writeFile(join(ext, 'worker.js'), 'chrome.runtime.onInstalled.addListener(()=>{});');
const ctx = await chromium.launchPersistentContext(join(dir, 'profile'), {
  channel: 'chromium',
  headless: true,
  reducedMotion: 'reduce',
  viewport: null,
  args: ['--window-size=1440,900', '--disable-extensions-except=' + ext, '--load-extension=' + ext],
});
try {
  const w = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const p = ctx.pages()[0];
  p.on('pageerror', (e) => result.errors.push(e.message));
  await p.goto(url, { waitUntil: 'networkidle' });
  const zoom = await w.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true });
    await chrome.tabs.setZoom(t.id, 2);
    return chrome.tabs.getZoom(t.id);
  });
  await p.waitForTimeout(500);
  async function activate(name) {
    const b = p.getByRole('button', { name, exact: true });
    await b.waitFor();
    for (let i = 0; i < 180; i++) {
      if (await b.evaluate((el) => el === document.activeElement)) {
        await p.keyboard.press('Enter');
        return;
      }
      await p.keyboard.press('Tab');
    }
    throw Error('Unreachable ' + name);
  }
  await activate('Follow one cell');
  for (let i = 1; i < 7; i++) {
    await activate('Next stage');
    await p.waitForFunction(
      (i) => document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current') === 'step',
      i
    );
  }
  assert.match(await p.locator('.stage-note').innerText(), /T1/);
  await activate('Start repeat');
  await p.getByText('Paired experiment', { exact: true }).waitFor();
  for (let i = 1; i < 7; i++) {
    await activate('Next stage');
    await p.waitForFunction(
      (i) => document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current') === 'step',
      i
    );
  }
  result.keyboard = {
    zoom,
    ...(await p.evaluate(() => ({
      width: innerWidth,
      pageWidth: document.documentElement.scrollWidth,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    }))),
    arrival: await p.locator('.stage-note').innerText(),
  };
  await typography(p, 'zoom200');
  for (const [name, report] of Object.entries(result.typography)) {
    assert.ok(report.checked > 0, name);
    assert.deepEqual(report.failures, [], name);
    assert.equal(report.contentWidth, report.width, name);
  }
  assert.equal(result.keyboard.reduced, true);
  assert.match(result.keyboard.arrival, /WASTE/);
  assert.equal(result.keyboard.zoom, 2);
  assert.equal(result.keyboard.width, result.keyboard.pageWidth);
  async function choose(label, keys) {
    const control = p.getByLabel(label, {exact:true});
    for (let i=0; i<220; i++) {
      if (await control.evaluate(el => el === document.activeElement)) {
        for (const key of keys) await p.keyboard.press(key);
        return;
      }
      await p.keyboard.press('Tab');
    }
    throw Error('Unreachable ' + label);
  }
  await p.reload({waitUntil:'networkidle'});
  await activate('Follow one cell');
  for (let i=1;i<7;i++) {
    await activate('Next stage');
    await p.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',i);
  }
  await choose('Camera view',['t','u']);
  await p.waitForFunction(()=>document.querySelector('select[aria-label="Camera view"]')?.value==='Tube mouth');
  await activate('Freeze at tube lip');
  result.keyboard.collection = await p.locator('.jet-inspector').innerText();
  assert.match(result.keyboard.collection,/Frozen image/);
  assert.match(result.keyboard.collection,/edge clearance/);
  await choose('Camera view',['s','i']);
  await p.waitForFunction(()=>document.querySelector('select[aria-label="Camera view"]')?.value==='Side stream');
  assert.match(await p.locator('.jet-inspector').innerText(),/Frozen image/);
  await activate('Track trace');
  await p.waitForTimeout(1000);
  await choose('Camera view', ['f','i']);
  await choose('Variable', ['s','h']);
  for (const [option, expected] of [['p', '6.00 units'], ['f', '9.00 units']]) {
    await choose('New value',[option]);
    await activate('Start repeat');
    for (let i=1;i<7;i++) {
      await activate('Next stage');
      await p.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',i);
    }
    await choose('Camera view', ['f','i']);
    const readings=await p.locator('.fluid-readout:visible').first().innerText();
    assert.ok(readings.includes(expected),readings);
    (result.keyboard.filter ??= []).push({readings,arrival:await p.locator('.stage-note').innerText()});
  }
  assert.deepEqual(result.keyboard.filter.map(c=>c.arrival.match(/Arrived at (T1|WASTE)/)?.[1]),['WASTE','T1']);
  // Begin the independent nozzle check in a fresh tab state. The previous cases
  // have already verified keyboard repeats through both sheath filter settings.
  await p.reload({waitUntil:'networkidle'});
  await activate('Follow one cell');
  for(let stage=1;stage<=6;stage++) {
    await activate('Next stage');
    await p.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',stage);
  }
  await choose('Camera view',['n','o']);
  await p.waitForFunction(()=>document.querySelector('select[aria-label="Camera view"]')?.value==='Nozzle section');
  const inspect = p.getByRole('button',{name:/^Inspect D\d+ breakoff$/});
  await activate(await inspect.innerText());
  await activate('Next phase');
  assert.match(await p.locator('.jet-inspector p').first().innerText(),/Phase 90°/);
  await activate('Next drop');
  result.keyboard.strobe = await p.locator('.jet-inspector p').first().innerText();
  await choose('Variable',['b','5']);
  await activate('Start repeat');
  for (let i=1; i<7; i++) {
    await activate('Next stage');
    await p.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step',i);
  }
  assert.match(await p.locator('.physics-compare').innerText(),/515\/16 nm/);
  await p.evaluate(()=>document.querySelector('.canvas-layer canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await p.getByRole('heading',{name:'Instrument process diagram'}).waitFor();
  result.keyboard.fallback = await p.locator('.process-fallback').innerText();
  assert.match(result.keyboard.fallback,/515\/16 nm bandpass/);
  // Chromium shares a timed type-ahead buffer between successive choices on this select.
  await p.waitForTimeout(900);
  await choose('Camera view',['n','o']);
  await p.waitForFunction(()=>document.querySelector('select[aria-label="Camera view"]')?.value==='Nozzle section');
  await activate(await inspect.innerText());
  await activate('Next phase');
  assert.match(await p.locator('.jet-inspector p').first().innerText(),/Phase 90°/);
  assert.deepEqual(result.errors, []);
  for (const [quality, target] of [['standard', 60], ['reduced', 30]]) {
    assert.ok(result[quality].fps >= target, quality + ' ' + result[quality].fps + ' FPS below ' + target);
  }
  result.result = 'PASS';
} finally {
  await ctx.close();
  await rm(dir, { recursive: true, force: true });
  await writeFile(join(out, 'display.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(result);
}
