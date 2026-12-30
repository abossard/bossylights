import { test, expect } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { privateServer, sender, evidence, pixelSheet, inspectPixels, saveSummary, writeRunIndex } from './capture.mjs';

const scene = JSON.parse(await readFile(new URL('../scene.json', import.meta.url)));
const all = scene.fixtures;
let relay;
test.beforeAll(async () => {
  relay = await privateServer();
  const rig = await (await fetch(relay.origin+'/rig')).json();
  await writeRunIndex(rig.fixtures);
});
test.afterAll(async () => { await relay?.stop(); });
const zeros = () => new Uint8Array(512);
const num = n => String(n).padStart(3, '0');

function controls(f, frame, table) {
  for (const [name, value] of Object.entries(table)) {
    const c = f.channels.find(c => c.name === name);
    if (c) frame[f.address - 1 + c.offset] = value;
  }
}

// White-light camera measurements at fixed DMX poses. The last two values
// locate the lens in the close view, so a spot on the ceiling cannot pass the test.
const ballPoses = [
  [128,96,69,117], [80,0,97,131], [80,48,97,131], [80,96,97,131],
  [128,160,50,132], [128,0,69,117], [128,24,105,103], [128,72,105,103],
  [128,128,102,90], [128,160,109,115],
];
function ballPose(channel) {
  const match=/^(Red|Green|Blue|White) LED (\d+)$/.exec(channel.name);
  if (!match) return null;
  const [pan,tilt,x,y]=ballPoses[Number(match[2])-1];
  return {pan,tilt,color:match[1], head:Number(match[2]), lens:[.5+(x-100)/1011,.38+y/519]};
}

// Known optical dependencies from the fixtures' charts. Only the tested channel
// varies within its sweep. The selected source owns this whole universe.
function baseline(rig, f, channel) {
  const data = zeros();
  const hazer = rig.fixtures.find(x => x.kind === 'haze');
  if (hazer) controls(hazer, data, { Haze:255, 'Fan Speed':255 });
  const name = channel.name;
  if (f.kind === 'mover') {
    controls(f,data,{ Pan:128, Tilt:95, 'Spot: Dimmer':210, 'Wash: Dimmer':215, White:170 });
    if (/^(Red|Green|Blue|White)$/.test(name)) controls(f,data,{'Spot: Dimmer':0,White:0});
    if (/gobo|prism|focus|color wheel|spot:/i.test(name)) {
      // Isolate the spot train so white wash light cannot fill in a gobo's apertures.
      controls(f,data,{'Wash: Dimmer':0,'Spot: Dimmer':65,Focus:112,Tilt:183});
    }
    if (/wash:|colour temperature|color macro/i.test(name)) controls(f,data,{'Spot: Dimmer':0});
    if (/gobo rotation/i.test(name)) controls(f,data,{'Gobo wheel':23});
    if (/focus|prism/i.test(name)) controls(f,data,{'Gobo wheel':55});
  }
  if (f.kind === 'ball') {
    controls(f,data,{ Pan:128,Tilt:90,'Pan/Tilt Speed':255,'Master Dimmer':240 });
    const pose=ballPose(channel);
    if (pose) {
      controls(f,data,{Pan:pose.pan,Tilt:pose.tilt});
      if (hazer) controls(hazer,data,{Haze:0,'Fan Speed':0});
    } else {
      for (const c of f.channels.filter(c=>c.name.startsWith('White LED '))) data[f.address-1+c.offset]=180;
    }
    if (/Microphone/.test(name)) controls(f,data,{'Scenes/Programmes':255});
  }
  if (f.kind === 'strobe') {
    if (/strobe|frost/i.test(name)) controls(f,data,{Red:185,Blue:80,'Cold white':128});
  }
  if (f.kind === 'uv') {
    controls(f,data,{Dimmer:240, Duration:85});
    if (name === 'Strobe') controls(f,data,{Duration:4});
    if (name === 'Duration') controls(f,data,{Strobe:45});
  }
  return data;
}

function probes(c) {
  const values = new Set([0,128,255]);
  for (const cap of c.capabilities) {
    // Test wheel slots, resets, internal programs and named modes, including bands
    // that would be missed by a simple 0 / 128 / 255 sweep.
    values.add(Math.round((cap.min+cap.max)/2));
    if (/Strobe|Rotation.*(Slow|Fast)/.test(cap.preset) || /sound control/i.test(cap.name)) { values.add(cap.min); values.add(cap.max); }
  }
  if (c.preset === 'ShutterStrobeSlowFast') [5,6,35,220].forEach(v=>values.add(v));
  return [...values].sort((a,b)=>a-b);
}

function expectation(c) {
  if (c.capabilities.length) return c.capabilities.map(r=>r.min+'–'+r.max+' '+r.name).join(' · ');
  return c.preset || c.group || c.name;
}

function describe(c, v) {
  return c.capabilities.find(r => v>=r.min && v<=r.max)?.name ?? c.preset ?? c.name;
}

async function installTone(page) {
  // Test-only acoustic input. It enters the same microphone analyser and threshold
  // detector as real audio. Changing the fixture sensitivity leaves this signal fixed.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const oscillator = ctx.createOscillator(), gain = ctx.createGain(), output = ctx.createMediaStreamDestination();
      gain.gain.value=0;oscillator.frequency.value=240;
      oscillator.connect(gain).connect(output);oscillator.start();
      window.evidenceTone = level => { gain.gain.value=level; };
      return output.stream;
    };
  });
}

async function pixels(page, capture, src, f, dir) {
  const editor = await page.context().newPage();
  // The offscreen editor only crops Playwright screenshots. The real viewer keeps
  // rendering in its own page, with the same WebGL and camera code used interactively.
  await page.bringToFront();
  const entries=[];
  try {
    await src.send(f.universe,zeros());
    const dark = (await capture('png')).toString('base64');
    await writeFile(path.join(dir,'black.png'),Buffer.from(dark,'base64'));
    for (const c of f.channels) {
      const frames=[dark], slot=c.offset+1, address=f.address+c.offset;
      for (const v of [128,255]) {
        const data=zeros(); data[address-1]=v;
        await src.send(f.universe,data);
        frames.push((await capture('png')).toString('base64'));
      }
      const sheet=await pixelSheet(editor,frames,f.name+' · '+c.name+' · U'+f.universe+'/'+address);
      const file='ch-'+num(slot)+'.png';
      await writeFile(path.join(dir,file),Buffer.from(sheet.png,'base64'));
      entries.push({slot,address,name:c.name,expected:c.preset,values:[0,128,255],peakRgbGain:sheet.gain,
        crop:sheet.crop,componentGain:sheet.componentGain,middleGain:sheet.middleGain,screenshots:[{file,label:'0, 128 and 255, same image coordinates'}]});
      if (slot%40===0) {
        await saveSummary(f,entries);
        console.log(f.name+': '+slot+' / '+f.channels.length+' channel sheets');
      }
    }
    expect(entries).toHaveLength(f.channels.length);
    expect(inspectPixels(entries),'Direct emitter, additive color, dimming and physical pixel order').toEqual([]);
  } finally { await saveSummary(f,entries); await editor.close(); }
}

// A screenshot requested after a flash can land in the next half-cycle.
// Copy the darkest and brightest real rendered frames while measuring the
// post-processing output at the display refresh rate.
async function captureFlash(page, milliseconds) {
  return page.evaluate(milliseconds=>new Promise(resolve=>{
    const view=document.querySelector('#view');
    const meters=document.createElement('canvas');meters.width=96;meters.height=54;
    const meter=meters.getContext('2d',{willReadFrequently:true});
    const records=[{luma:Infinity},{luma:-Infinity}];
    for (const r of records) {
      r.canvas=document.createElement('canvas');r.canvas.width=view.width;r.canvas.height=view.height;
      r.ctx=r.canvas.getContext('2d');
    }
    let start=null;
    function sample(now) {
      start??=now;
      meter.drawImage(view,0,0,96,54);
      const rgb=meter.getImageData(0,0,96,54).data;
      let total=0;for(let i=0;i<rgb.length;i+=4) total+=.2126*rgb[i]+.7152*rgb[i+1]+.0722*rgb[i+2];
      const luma=total/(96*54);
      records.forEach((r,i)=>{
        if(i===0?luma<r.luma:luma>r.luma){r.luma=luma;r.time=now;r.ctx.drawImage(view,0,0);}
      });
      if(now-start<milliseconds) requestAnimationFrame(sample);
      else resolve(records.map(r=>({luma:r.luma,time:r.time,jpeg:r.canvas.toDataURL('image/jpeg',.86).split(',')[1]})));
    }
    requestAnimationFrame(sample);
  }),milliseconds);
}

async function physical(page, capture, src, rig, f, dir) {
  const entries=[];
  let previousHead=null;
  for (const c of f.channels) {
    const data=baseline(rig,f,c), slot=c.offset+1, address=f.address+c.offset;
    const optical=/gobo|prism|focus|Color wheel/i.test(c.name);
    const btn=optical?'button[data-camera="top"]':'[data-fixture="'+f.id+'"]';
    await page.locator(btn).click();
    const pose=f.kind==='ball'?ballPose(c):null;
    const responseFrames=[], shots=[], values=probes(c);
    let opticalResponse=null;
    if (pose && pose.head!==previousHead) {
      await src.send(f.universe,data);await page.waitForTimeout(800);
      previousHead=pose.head;
    }
    const save=async(v,phase,seen=null)=>{
      const file='ch-'+num(slot)+'-'+num(v)+'-'+shots.length+'.jpg';
      const image=seen ? Buffer.from(seen.jpeg,'base64') : await capture('jpeg');
      if (pose) responseFrames.push(image.toString('base64'));
      await writeFile(path.join(dir,file),image);
      const telemetry=await page.locator('#telemetry').textContent();
      shots.push({file, value:v, phase, label:'DMX '+v+' · '+describe(c,v)+' · '+phase,
        telemetry:telemetry?.trim(), time:seen?.time??await page.evaluate(()=>performance.now()), ...(seen?{luma:seen.luma}:{})});
    };
    for (const v of values) {
      const description=describe(c,v);
      if (/pan\/tilt speed/i.test(c.name)) {
        controls(f,data,{Pan:80,[c.name]:/FastSlow/.test(c.preset)?0:255});
        await src.send(f.universe,data);await page.waitForTimeout(480);
        controls(f,data,{Pan:180});
      }
      const mic=/Microphone|^Sound$/.test(c.name) || /sound control/i.test(description);
      if (mic) {
        const button=page.locator('#mic');
        if(await button.getAttribute('aria-pressed')!=='true') await button.click();
        await page.waitForFunction(()=>typeof window.evidenceTone==='function');
        await page.evaluate(()=>window.evidenceTone(0));await page.waitForTimeout(120);
      }
      data[address-1]=v;
      await src.send(f.universe,data);
      if (/^(Pan|Tilt)( fine)?$/i.test(c.name)) await page.waitForTimeout(780);
      await save(v,mic?'Silence':'Input received');
      if (mic) {
        await page.evaluate(()=>window.evidenceTone(.18));
        await page.waitForTimeout(50);await save(v,'240 Hz tone, gain 0.18');
        await page.evaluate(()=>window.evidenceTone(0));
      } else if (f.kind==='uv' && c.name==='Strobe' && v>=6) {
        const [dark,bright]=await captureFlash(page, v===6 ? 2200 : 1000);
        await save(v,'Darkest display frame, duration 4 (9 ms)',dark);
        await save(v,'Brightest display frame, duration 4 (9 ms)',bright);
        if (v===220) expect(bright.luma-dark.luma,'Fast UV pulses are optically distinguishable').toBeGreaterThan(.04);
      } else if (/reset after/i.test(description)) {
        await page.waitForTimeout(3150);await save(v,'Held for 3.15 s');
      } else if (/strob|flash|rotat|shake|speed|sequence|show|programme|fan|haze/i.test(c.name+' '+description)) {
        await page.waitForTimeout(f.kind==='haze'?400:125);
        await save(v,'Later sample');
      }
    }
    if (pose) {
      const lens=await pixelSheet(page,responseFrames,f.name+' · '+c.name,pose.lens);
      const file='ch-'+num(slot)+'-lens.png';
      await writeFile(path.join(dir,file),Buffer.from(lens.png,'base64'));
      shots.push({file,label:'Direct lens at pan '+pose.pan+', tilt '+pose.tilt+' · 0 / 128 / 255'});
      opticalResponse={pan:pose.pan,tilt:pose.tilt,crop:lens.crop,peakRgbGain:lens.gain,componentGain:lens.componentGain,middleGain:lens.middleGain};
      const rgb=lens.componentGain, middle=lens.middleGain.reduce((a,b)=>a+b,0);
      expect(lens.gain,c.name+' must illuminate its own lens').toBeGreaterThan(60);
      expect(rgb.reduce((a,b)=>a+b,0),c.name+' must brighten from 128 to 255').toBeGreaterThan(middle);
      const k=['Red','Green','Blue','White'].indexOf(pose.color);
      if (k<3) expect(rgb[k],c.name+' must have the selected colour').toBeGreaterThan(1.05*Math.max(...rgb.filter((_,i)=>i!==k)));
      else expect(Math.min(...rgb),c.name+' white must illuminate RGB').toBeGreaterThan(.60*Math.max(...rgb));
    }
    entries.push({slot,address,name:c.name,expected:expectation(c),values,screenshots:shots,...(opticalResponse?{opticalResponse}:{})});
    await saveSummary(f,entries);
  }
  expect(entries).toHaveLength(f.channels.length);
}

for (const spec of all) {
  test('sweep '+spec.name, async ({ page }) => {
    await installTone(page);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const rig=await (await page.request.get(relay.origin+'/rig')).json();
    const f=rig.fixtures.find(s=>s.id===spec.id);
    const dir=path.join(evidence,f.id);await mkdir(dir,{recursive:true});
    await page.goto(relay.origin);
    await page.waitForFunction(()=>Number(document.getElementById('view')?.dataset.renderFrame)>2);
    await page.locator('[data-fixture="'+f.id+'"]').click();
    const renderer = await page.locator('#view').getAttribute('data-engine');
    expect(renderer).toBe('three.js r187');
    await writeFile(path.join(dir,'renderer.json'),JSON.stringify({ renderer, browser:page.context().browser().version(), date:new Date().toISOString(), source:'sweep-'+f.id, mode:f.mode, ...(f.kind==='pixels'?{pixelOptics:rig.pixelOptics}:{}) },null,2)+'\n');
    const box=await page.locator('#view').boundingBox();
    const clip={x:Math.ceil(box.x),y:Math.ceil(box.y),width:Math.floor(box.width)-1,height:Math.floor(box.height)-1};
    const capture=type=>page.screenshot({type, ...(type==='jpeg'?{quality:81}:{}),clip});
    const src=await sender(relay.origin,'sweep-'+f.id,page);
    try {
      if (f.kind==='pixels') await pixels(page,capture,src,f,dir);
      else await physical(page,capture,src,rig,f,dir);
      expect(errors).toEqual([]);
    } finally { src.close(); }
  });
}
