import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const origin = process.env.LAB_URL || 'http://127.0.0.1:5187/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(10000);
const button = (name) => page.getByRole('button', { name, exact: true });
const tab = (name) => page.getByRole('tab', { name, exact: true });
const readCount = async () =>
  Number(
    (await page.locator('.instrument-readouts > div').nth(1).locator('strong').innerText()).replaceAll(
      ',',
      ''
    )
  );
const log = { browser: browser.version(), origin, steps: [], faults: [], errors: [] };
page.on('pageerror', (error) => log.errors.push(error.message));
try {
  await page.goto(origin, { waitUntil: 'networkidle' });
  assert(await page.locator('script[src*="/assets/index-"]').count());
  await button('Setup').click();
  await button('Fresh setup').click();
  await page.getByText('Bay empty', { exact: true }).waitFor();
  await button('Load tube').click();
  await button('Prime line').click();
  await tab('QC').click();
  await button('Run bead QC').click();
  for (const control of ['unstained', 'V450', 'V525', 'B530', 'B585'])
    await button('Acquire ' + control + ' control').click();
  await button('Estimate spillover').click();
  log.qc = await page.getByRole('tabpanel', { name: 'QC', exact: true }).innerText();
  assert(
    log.qc.includes('Peak') &&
      log.qc.includes('CV') &&
      log.qc.includes('V450') &&
      log.qc.includes('B585')
  );
  await tab('Sample').click();
  await page.getByLabel('Sample material').selectOption('mixed');
  await button('Load tube').click();
  await tab('Acquisition').click();
  await page.getByLabel(/Playback speed/).selectOption('4');
  await button('Done').click();
  await button('Run sample').click();
  await page.waitForFunction(
    () =>
      Number(
        document.querySelectorAll('.instrument-readouts strong')[1]?.textContent.replaceAll(',', '')
      ) >= 5
  );
  log.steps.push(
    'Fresh setup, bead QC, all five control acquisitions, compensation, mixed sample, run.'
  );
  for (const [fault, action] of [
    ['low sheath', 'Refill sheath'],
    ['full waste', 'Empty waste'],
    ['obstructed line', 'Rinse line'],
    ['empty sample', 'Replace sample tube'],
  ]) {
    await button('Setup').click();
    await tab('Service').click();
    await page.getByRole('tabpanel', { name: 'Service' }).locator('select').selectOption(fault);
    await button('Introduce fault').click();
    const alert = page.locator('.setup-fault');
    await alert.waitFor();
    const stopped = await readCount();
    await page.waitForTimeout(160);
    assert.equal(await readCount(), stopped);
    await alert.getByRole('button', { name: action }).click();
    await alert.waitFor({ state: 'hidden' });
    assert.equal(await readCount(), stopped);
    await button('Done').click();
    await button('Resume run').click();
    await page.waitForFunction(
      (n) =>
        Number(
          document.querySelectorAll('.instrument-readouts strong')[1]?.textContent.replaceAll(',', '')
        ) > n,
      stopped
    );
    log.faults.push({ fault, stoppedAt: stopped, recovered: true });
  }
  await button('Finish run').click();
  await page.getByText('Run complete', { exact: true }).waitFor();
  await button('Setup').click();
  await tab('Service').click();
  await button('Rinse and park').click();
  await button('Done').click();
  await page.getByText('Standby', { exact: true }).waitFor();
  await button('Runs').click();
  assert(await button('Save completed run').isEnabled());
  log.steps.push('Intake ended, all droplets drained, rinse and park, completed run remains saveable.');
  assert.equal(log.errors.length, 0);
  log.result = 'PASS';
} catch (error) {
  log.result = 'FAIL';
  log.failure = String(error);
  process.exitCode = 1;
} finally {
  await writeFile('evidence/operator-ui.json', JSON.stringify(log, null, 2) + '\n');
  await browser.close();
  console.log(log.result, log.failure || '');
}
