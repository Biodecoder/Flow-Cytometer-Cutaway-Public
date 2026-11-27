import {build} from 'esbuild';
import {strict as assert} from 'node:assert';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const fixture=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {AnalysisWorkspace} from './src/analysis/AnalysisWorkspace';
import {Cytometer} from './src/engine';
const model=new Cytometer(1812);model.command({type:'load',sample:'mixed'});model.command({type:'run'});model.advanceTicks(2300);model.command({type:'pause'});
function Lab(){const [sel,setSel]=useState(null),[rev,setRev]=useState(1);return <><output id="selection">{sel}</output><AnalysisWorkspace snapshot={model.state} events={model.events} selectedId={sel} onSelect={setSel} onApply={a=>{model.command({type:'apply',analysis:a});setRev(model.state.analysis.revision)}} sealed={false}/></>}
createRoot(document.getElementById('root')).render(<Lab/>);`},loader:{'.css':'empty'},jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({headless:true,...process.env.CHROME_PATH&&{executablePath:process.env.CHROME_PATH}});
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const issues=[];page.on('pageerror',e=>issues.push(e.message));
 await page.setContent('<!doctype html><div id="root"></div>');
 await page.addScriptTag({content:fixture.outputFiles[0].text});
 page.setDefaultTimeout(5000);
 const point=page.locator('.aw-plot svg circle').first();await point.waitFor();
 await point.click({force:true});const selection=await page.locator('#selection').innerText();
 assert.match(selection,/^[0-9]+$/);await page.getByRole('heading',{name:'Event #'+selection,exact:true}).waitFor();
 const parentText=await page.getByText(/in gate ·/).innerText();assert.match(parentText,/of \d+ recorded events/);assert.match(parentText,/Median V450/);
 await page.getByRole('button',{name:'Histogram',exact:true}).click();await page.getByText('-20',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'Add population',exact:true}).click();
 await page.getByLabel('Population name',{exact:true}).fill('Window');
 await page.getByLabel('Minimum',{exact:true}).fill('-12');
 await page.getByRole('button',{name:'Apply to future events'}).click();
 await page.getByText('Revision 2',{exact:true}).waitFor();
 await page.getByLabel('Population',{exact:true}).selectOption({label:'Window'});
 assert.equal(await page.getByLabel('Minimum',{exact:true}).inputValue(),'-12');
 await page.getByLabel('Find event ID').fill(selection);await page.getByRole('button',{name:'#'+selection,exact:true}).click();
 await page.getByRole('heading',{name:'Event #'+selection,exact:true}).waitFor();
 assert.deepEqual(issues,[]);
 console.log(JSON.stringify({result:'PASS',scope:'AnalysisWorkspace mounted with real Cytometer; independent component harness',browser:browser.version(),viewport:'1440x900',plot_selection:selection,gate_revision:2,compensated_negative_axis:true,full_run_statistics:parentText,pulse_and_ledger:true},null,2));
} finally {await browser.close();}
