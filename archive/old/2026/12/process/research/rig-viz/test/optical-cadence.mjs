// Measure real rendered flashes in a fixed-duration window. PNG screenshot time
// would otherwise become part of the sampling interval and alias a fast strobe.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { privateServer, sender, evidence } from './capture.mjs';

const cases = [
  { name:'Hero spot slow', id:'hero', channels:{1:128,3:112,6:255,7:35}, hz:2.53125 },
  { name:'Hero spot fast', id:'hero', channels:{1:128,3:112,6:255,7:230}, hz:18.375 },
  { name:'Hero wash slow', id:'hero', channels:{1:128,3:112,14:255,15:35,19:255}, hz:2.53125 },
  { name:'Hero wash fast', id:'hero', channels:{1:128,3:112,14:255,15:230,19:255}, hz:18.375 },
  { name:'UV slow', id:'thunder', channels:{27:255,28:35,29:4}, hz:.5+29.5*29/249 },
  { name:'UV fast', id:'thunder', channels:{27:255,28:220,29:4}, hz:.5+29.5*214/249 },
  { name:'UV overlapping flashes', id:'thunder', channels:{27:255,28:220,29:20}, hz:0 },
];
const server = await privateServer();
let browser;
try {
  browser = await chromium.launch({channel:'chrome',args:process.platform==='darwin'?['--use-angle=metal']:[]});
  const page = await browser.newPage({ viewport:{width:1000,height:680} });
  await page.goto(server.origin);
  await page.waitForFunction(()=>Number(document.querySelector('#view').dataset.renderFrame)>2);
  const renderer=await page.locator('#view').getAttribute('data-engine');
  if (renderer!=='three.js r187') throw new Error('Unexpected renderer '+renderer);
  const source=await sender(server.origin,'cadence',page);
  const results=[];
  for (const c of cases) {
    await page.locator('button[data-fixture="'+c.id+'"]').click();
    const frame=new Uint8Array(512);
    for(const [address,byte] of Object.entries(c.channels)) frame[address-1]=byte;
    await source.send(1,frame);
    await page.waitForTimeout(350);
    const samples=await page.evaluate(()=>new Promise(resolve=>{
      const view=document.querySelector('#view'), tiny=document.createElement('canvas');
      tiny.width=96;tiny.height=54;
      const ctx=tiny.getContext('2d',{willReadFrequently:true}), out=[];
      let start=null;
      function sample(t) {
        if(start===null)start=t;
        ctx.drawImage(view,0,0,tiny.width,tiny.height);
        const a=ctx.getImageData(0,0,tiny.width,tiny.height).data;
        let sum=0;
        for(let i=0;i<a.length;i+=4)sum+=.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
        out.push([t-start,sum/(tiny.width*tiny.height)]);
        if(t-start>=3200)resolve(out);else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    }));
    const ys=samples.map(s=>s[1]), hi=Math.max(...ys),lo=Math.min(...ys),mid=(hi+lo)/2;
    const rise=[];
    for(let i=1;i<samples.length;i++) {
      if(ys[i]>=mid&&ys[i-1]<mid)rise.push(samples[i][0]);
    }
    const seconds=samples.at(-1)[0]/1000, fps=(samples.length-1)/seconds;
    const observed=hi-lo<.025||rise.length<2?0:1000*(rise.length-1)/(rise.at(-1)-rise[0]);
    const passed=c.hz===0 ? hi-lo<.025 : fps>2*c.hz && Math.abs(observed-c.hz)<Math.max(.5,.08*c.hz);
    console.log(c.name, {expected:c.hz,observed:+observed.toFixed(2),fps:+fps.toFixed(1),range:+(hi-lo).toFixed(3),passed});
    results.push({...c,renderer,observed,fps,range:hi-lo,passed,samples});
  }
  source.close();
  await mkdir(evidence,{recursive:true});await writeFile(path.join(evidence,'cadence.json'),JSON.stringify(results)+'\n');
  if(results.some(r=>!r.passed))process.exitCode=1;
} finally { await browser?.close();await server.stop(); }
