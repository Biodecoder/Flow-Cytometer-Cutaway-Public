import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.LAB_URL ?? 'http://127.0.0.1:5264/';
const dir = process.argv[2];
if (!dir) throw Error('Pass an evidence directory.');
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const proof = { host: new URL(url).hostname, browser: browser.version(), cases: [], errors: [] };
page.on('pageerror', (e) => proof.errors.push(e.message));
const button = (name) => page.getByRole('button', { name, exact: true });
async function trace(name) {
  for (let stage = 0; stage < 7; stage++) {
    if (stage) await button('Next stage').click();
    await page.waitForFunction(
      (s) => document.querySelectorAll('.trace-stages li')[s]?.getAttribute('aria-current') === 'step',
      stage
    );
  }
  const arrival = await page.locator('.stage-note').innerText();
  await page.getByLabel('Camera view').selectOption('Filter section');
  const manifold = page.locator('.fluid-readout:visible').first();
  await manifold.waitFor();
  const taps = await manifold.locator('dd').allTextContents();
  const facts = await page.locator('.physics-facts').first().innerText();
  const pair = (await page.locator('.physics-compare').count())
    ? await page.locator('.physics-compare article').last().innerText()
    : '';
  proof.cases.push({ name, arrival, taps, facts, pair });
  await page.locator('.model-viewport').screenshot({ path: join(dir, name + '-filter.png') });
  return taps.map(parseFloat);
}
async function repeat(value) {
  await page.getByLabel('Variable', { exact: true }).selectOption('sheathFilter');
  await page.getByLabel('New value', { exact: true }).selectOption(value);
  await button('Start repeat').click();
}
try {
  if (process.env.REFERENCE_GLB) {
    await page.route('**/models/cytometer.glb', (route) =>
      route.fulfill({ path: process.env.REFERENCE_GLB, contentType: 'model/gltf-binary' })
    );
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.locator('.model-viewport canvas').waitFor();
    await page.getByLabel('Camera view').selectOption('Fluidics bay');
    await page.getByRole('region', { name: 'Fluidics readings' }).waitFor();
    await page.waitForTimeout(750);
    await page.locator('.model-viewport').screenshot({ path: join(dir, '1.3-mesh-matched-pose.png') });
    await page.unroute('**/models/cytometer.glb');
  }
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.locator('.model-viewport canvas').waitFor();
  await button('Display layers').click();
  await page.getByLabel('Part labels').check();
  await page.keyboard.press('Escape');
  const camera = page.getByLabel('Camera view');
  for (const preset of ['Fluidics bay', 'Injector section', 'Filter section']) {
    await camera.selectOption(preset);
    await page.getByRole('region', { name: 'Fluidics readings' }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.world-label:not([hidden])').length >= 2);
    await page.locator('.model-viewport').screenshot({ path: join(dir, preset + '.png') });
  }
  await button('Follow one cell').click();
  const clean = await trace('clean');
  await repeat('1');
  const restricted = await trace('restricted');
  await repeat('0');
  const recovered = await trace('recovered');
  assert.deepEqual(clean, [9, 7.2, 9, 3]);
  assert.deepEqual(restricted, [9, 4.8, 6, 3]);
  assert.deepEqual(recovered, clean);
  assert.deepEqual(
    proof.cases.map((c) => c.arrival.match(/Arrived at (T1|WASTE)/)?.[1]),
    ['T1', 'WASTE', 'T1']
  );
  assert.match(proof.cases[1].pair, /Core diameter/);
  assert.deepEqual(proof.errors, []);
  proof.result = 'PASS';
} finally {
  await writeFile(join(dir, 'fluidics-browser.json'), JSON.stringify(proof, null, 2));
  await browser.close();
}
