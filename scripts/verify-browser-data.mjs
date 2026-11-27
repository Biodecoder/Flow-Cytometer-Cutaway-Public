// Run from the project root. Supply PLAYWRIGHT_MODULE when Playwright is installed elsewhere.
import {createServer} from 'node:http';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const out=process.argv[2]||await mkdtemp(join(tmpdir(),'cytometer-run-'));
const browserPart=await build({stdin:{resolveDir:process.cwd(),contents:`
 import {Cytometer} from './src/engine';
 import {makeRun,parseRun} from './src/data/session';
 import {storeRun,loadRun,listRuns} from './src/data/archive';
 import {encodeFcs,encodeCsv} from './src/data/files';
 window.acquire=async()=>{
   const m=new Cytometer(382911);
   m.command({type:'load',sample:'mixed'}); m.command({type:'limit',value:10000});
   m.command({type:'run'});m.advanceTicks(4000);
   const a=structuredClone(m.state.analysis);a.gates[2].geometry.xMin=70;
   m.command({type:'apply',analysis:a});
   for(let i=0;i<2000&&m.state.status!=='finished';i++)m.advanceTicks(300);
   if(m.state.detected!==10000||m.state.pending!==0||m.state.status!=='finished')throw Error('Acquisition did not seal');
   const run=makeRun(m.state,m.particles); const json=JSON.stringify(run);
   if(JSON.stringify(parseRun(json))!==json)throw Error('JSON round trip failed');
   if(new Set(run.events.map(e=>e.record.revision)).size!==2)throw Error('Expected two historical revisions');
   const sig=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))).join('.');
   await storeRun(run);return {id:run.id,digest:await sig(json)};
 };
 window.reopen=async(id)=>{
   const run=await loadRun(id),json=JSON.stringify(run);
   const list=await listRuns(),csv=encodeCsv(run),binary=encodeFcs(run);
   let b64='';for(let i=0;i<binary.length;i+=16384)b64+=String.fromCharCode(...binary.subarray(i,i+16384));
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json)))).join('.');
   return {id,digest,json,fcs:btoa(b64),summary:{events:run.events.length,seed:run.snapshot.seed,
     csv_rows:csv.trimEnd().split('\\r\\n').length-1,archive_count:list.length,historical_revisions:run.snapshot.revisions.map(r=>r.revision),
     arrivals:run.snapshot.tubeCounts,waste:run.snapshot.waste,recorded_conflicts:run.snapshot.conflicts}};
 };`},bundle:true,write:false});
const server=createServer((req,res)=>{if(req.url==='/app.js'){res.setHeader('content-type','text/javascript');res.end(browserPart.outputFiles[0].contents);}else res.end('<!doctype html><script src="/app.js"></script>');});
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
let browser;
try {
 browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 const context=await browser.newContext(),page=await context.newPage(),url='http://127.0.0.1:'+server.address().port;
 await page.goto(url);const first=await page.evaluate(()=>window.acquire());await page.close();
 const again=await context.newPage();await again.goto(url);const r=await again.evaluate(id=>window.reopen(id),first.id);
 if(first.digest!==r.digest||r.summary.csv_rows!==10000)throw Error('Archive or CSV changed');
 await writeFile(join(out,'run.json'),r.json);await writeFile(join(out,'run.fcs'),Buffer.from(r.fcs,'base64'));
 console.log(JSON.stringify({result:'PASS',browser:browser.version(),verification:'Real Chromium IndexedDB close page and reopen, exact JSON hash, full CSV row count',...r.summary},null,2));
} finally {await browser?.close();await new Promise(ok=>server.close(ok));}
