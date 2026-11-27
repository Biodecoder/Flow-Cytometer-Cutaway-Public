import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
const url = process.env.LAB_URL || 'http://127.0.0.1:5191/',
  output = process.env.PROOF_DIR || 'evidence/v1.2';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=metal'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(14000);
const report = { browser: browser.version(), host: new URL(url).hostname, errors: [], stages: [] };
page.on('pageerror', (err) => report.errors.push(err.message));
const btn = (name) => page.getByRole('button', { name, exact: true });
async function stepToEnd(label) {
  for (let i = 0; i < 7; i++) {
    if (i) await btn('Next stage').click();
    await page.waitForFunction(
      (i) => document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current') === 'step',
      i
    );
    const note = await page.locator('.stage-note').innerText();
    report.stages.push([label, i, note]);
    if (i === 2) {
      await page.getByLabel('Track cell camera').check();
      await page.getByLabel('Detector channel').selectOption('V450');
      if (label === 'baseline')
        await page.locator('.model-viewport').screenshot({ path: output + '/cuvette.png' });
    }
    if (i === 5 && label === 'late') {
      assert.match(note, /D9 carries particle 1 · Charge 0/);
      assert.match(note, /D10 \(empty\) · Charge -2/);
      await page.locator('.model-viewport').screenshot({ path: output + '/late-breakoff.png' });
    }
    if (i === 5 && label === 'repeat') {
      assert.match(note, /M1 requested T1/);
      assert.match(note, /M2 requested T2/);
      assert.match(note, /Charge 0/);
      await page.locator('.model-viewport').screenshot({ path: output + '/breakoff.png' });
    }
  }
}
try {
  const response = await page.goto(url, { waitUntil: 'networkidle' });
  assert.equal(response.status(), 200);
  await btn('Follow one cell').click();
  await stepToEnd('baseline');
  assert.match(await page.locator('.stage-note').innerText(), /Arrived at T1/);
  for (const [name, value, expected] of [['late','1','WASTE'], ['restored','0','T1']]) {
    await page.getByLabel('Variable', { exact: true }).selectOption('delayPeriods');
    await page.getByLabel('New value', { exact: true }).selectOption(value);
    await btn('Start repeat').click();
    await page.waitForFunction(() => document.querySelector('.trace-stages li')?.getAttribute('aria-current') === 'step');
    await stepToEnd(name);
    assert.match(await page.locator('.stage-note').innerText(), new RegExp('Arrived at ' + expected));
    const cards = page.locator('.pair-columns article');
    const measurement = card => card.locator('p').filter({ hasText: /Height|^Plot|Gate request/ }).allTextContents();
    assert.deepEqual(await measurement(cards.nth(0)), await measurement(cards.nth(1)));
    if (name === 'late') {
      assert.match(await page.locator('.stage-note').innerText(), /D10 \(empty\) arrived at T1/);
      await page.locator('.model-viewport').screenshot({ path: output + '/late-landing.png' });
    }
  }
  await page.getByLabel('Variable', { exact: true }).selectOption('concentration');
  await btn('Start repeat').click();
  await page.locator('.physics-compare').waitFor();
  await stepToEnd('repeat');
  assert.match(await page.locator('.stage-note').innerText(), /Arrived at WASTE/);
  report.comparison = await page.locator('.physics-compare').innerText();
  assert.match(report.comparison, /Particles 1, 2/);
  await page.locator('.physics-compare').screenshot({ path: output + '/paired-result.png' });
  await btn('Inspect point').click();
  await page.getByRole('heading', { name: 'Event #1', exact: true }).waitFor();
  await btn('Runs').click();
  await page.locator('.aw-library-row').filter({hasText:'One period late'}).getByRole('button',{name:'Reopen'}).click();
  await page.getByText('Reviewing saved beads run', { exact: true }).waitFor();
  await btn('Replay archived cell').click();
  await btn('Next recorded stage').click();
  assert.match(await page.locator('.archived-trace').innerText(), /Sheath focus/);
  for (let i = 2; i <= 6; i++) await btn('Next recorded stage').click();
  assert.match(await page.locator('.archived-trace').innerText(), /Arrived at WASTE/);
  assert.match(await page.locator('.archived-trace').innerText(), /D10 · empty · charge -2/);
  await page.reload({waitUntil:'networkidle'});
  for (const name of ['Overview','Flow cell','Nozzle section','Optical bench','Collection']) {
    await page.getByLabel('Camera view').selectOption(name);
    await page.locator('.model-viewport canvas').first().waitFor();
    await page.waitForTimeout(450);
    await page.locator('.model-viewport').screenshot({path:output + '/view-' + name.replaceAll(' ','-') + '.png'});
  }
  assert.deepEqual(report.errors, []);
  report.result = 'PASS';
} catch (e) {
  report.result = 'FAIL';
  report.failure = String(e);
  report.context = (await page.locator('body').innerText()).slice(-2300);
  process.exitCode = 1;
} finally {
  await writeFile(output + '/paired-browser.json', JSON.stringify(report, null, 2) + '\n');
  await browser.close();
  console.log(report.result, report.failure || '', report.context || '');
}
