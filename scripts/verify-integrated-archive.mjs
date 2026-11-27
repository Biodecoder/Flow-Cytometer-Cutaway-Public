import {strict as assert} from 'node:assert';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=process.argv[2],url=process.argv[3]||'http://127.0.0.1:5187';
const b=await chromium.launch({headless:true,...process.env.CHROME_PATH&&{executablePath:process.env.CHROME_PATH}});
const started=Date.now();
try {
 const ctx=await b.newContext({viewport:{width:1440,height:900}}),p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.stack || e.message));p.setDefaultTimeout(90000);
 const button=name=>p.getByRole('button',{name,exact:true});
 await p.goto(url,{waitUntil:'domcontentloaded'});await button('Setup').click();
 await p.getByLabel('Sample material').selectOption('mixed');await button('Load tube').click();
 await p.getByRole('tab',{name:'Acquisition'}).click();
 await p.getByRole('combobox',{name:/^Sample flow/}).selectOption('6');await p.getByLabel('Charge delay',{exact:true}).selectOption('1');await p.getByLabel(/Playback speed/).selectOption('128');await p.getByLabel(/Recording limit/).selectOption('10000');
 await button('Close instrument setup').click();await button('Analysis').click();
 await p.getByLabel('X minimum',{exact:true}).fill('23');await button('Apply to future events').click();await p.getByText('Revision 2',{exact:true}).waitFor();
 await button('Instrument').click();
 await button('Follow one cell').click();
 for(let stage=1; stage<=2; stage++) {
   await button('Next stage').click();
   await p.waitForFunction(i=>document.querySelectorAll('.trace-stages li')[i]?.getAttribute('aria-current')==='step', stage);
 }
 await button('Setup').click();await p.getByRole('tab',{name:'Service'}).click();
 await button('Restrict sheath filter').click();await button('Close instrument setup').click();
 await button('Runs').click();await button('Resume run').click();await p.getByText('Run complete',{exact:true}).waitFor({timeout:110000});
 await button('Save completed run').click();await p.getByText('Saved 10,000 events in this browser.').waitFor();
 for(const ext of ['fcs','csv','json']){const [d]=await Promise.all([p.waitForEvent('download',{timeout:90000}),button('Export '+ext.toUpperCase()).click()]);await d.saveAs(join(out,'ui.'+ext));}
 const run=JSON.parse(await readFile(join(out,'ui.json'),'utf8'));const lastId=run.events.at(-1).id;
 console.error('downloads complete');await p.reload({waitUntil:'domcontentloaded'});await button('Runs').click();await button('Reopen').click();console.error('reopened');
 await p.getByText('Reviewing saved mixed run',{exact:true}).waitFor();
 await p.getByLabel('Find event ID').fill(String(lastId));await button('#'+lastId).click();console.error('selected event');
 await p.getByRole('heading',{name:'Event #'+lastId,exact:true}).waitFor();assert.equal(await p.locator('svg[aria-label="FSC sampled pulse"]').count(),1);
 assert.equal(await p.getByLabel('X minimum',{exact:true}).inputValue(),'23');await p.getByText('Revision 2',{exact:true}).waitFor();
 assert.equal(run.version,7);
 assert.ok(run.snapshot.counts.emptyAddressed>0);
 assert.ok(run.droplets.some(d=>d.landed && d.occupants.length===0 && d.charge && d.requests.length));
 assert.equal(run.snapshot.counts.arrivals,run.snapshot.counts.input);
 assert.equal(run.events.length,10000);assert.equal(run.snapshot.pending,0);assert.equal(run.snapshot.status,'finished');
 assert.equal(run.events.at(-1).arrived,true);const csv=await readFile(join(out,'ui.csv'),'utf8');assert.equal(csv.trimEnd().split('\r\n').length-1,10000);
 assert.ok((await p.locator('.aw-plot .aw-bar').innerText()).includes('10,000 events'));assert.deepEqual(errors,[]);console.error('verified');
 const change=run.snapshot.hydraulics.epochs.find(e=>e.filter==='restricted');
 const transit=run.events.find(e=>e.violetAt<=change.at+1e-8 && change.at<e.blueAt);
 assert.ok(transit,'A recorded bead crossed the violet beam before the operator restricted the filter');
 await p.getByLabel('Find event ID').fill(String(transit.id));await button('#'+transit.id).click();
 await button('Replay archived cell').click();
 for(let i=0;i<6;i++) await button('Next recorded stage').click();
 await p.locator('.archived-trace').getByText(new RegExp('Arrived at '+transit.droplet.outlet.toUpperCase())).first().waitFor();
 console.log(JSON.stringify({result:'PASS',transitionBead:transit.id,transitionAt:change.at,transitionLanding:transit.droplet.outlet,browser:b.version(),viewport:'1440x900',sample:run.snapshot.sample,flow:6,playback:128,seconds:(Date.now()-started)/1000,actions:'Setup, edit gate, run, auto-seal, save, export FCS/CSV/JSON, reload, reopen, select event 10000',version:run.version,total:10000,emptyAddressed:run.snapshot.counts.emptyAddressed,physicalArrivals:run.snapshot.counts.arrivals,recorded_gate_revision:run.events.at(-1).record.revision,gate_x_min:23,pulse_verified:true,csv_rows:10000,arrivals:run.snapshot.tubeCounts,waste:run.snapshot.waste},null,2));
}finally{await b.close();}
