// Run from the repository root. RIG_DESKS selects the real #386 prototypes.
// WEBKIT_EXECUTABLE_PATH can select a locally installed Playwright WebKit runner.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, webkit, expect } from '@playwright/test';
import { privateServer } from './capture.mjs';

const browserName = process.argv[2] ?? 'both';
assert.ok(['both','chrome','webkit'].includes(browserName), 'Choose chrome, webkit, or both.');

async function privateSocket(origin) {
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/dmx');
  await once(socket, 'open', { signal:AbortSignal.timeout(6_000) });
  return socket;
}

async function makeDeskInactive(desk) {
  if (await desk.evaluate(() => document.hidden)) return 'native hidden tab';
  // Playwright may keep every page visible after bringToFront(), even in a headed browser.
  // Reproduce the hidden document and paused animation callbacks. Workers, sockets,
  // DOM timers, and the foreground garage continue on the engine's normal clocks.
  await desk.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable:true, get:() => true });
    Object.defineProperty(document, 'visibilityState', { configurable:true, get:() => 'hidden' });
    window.requestAnimationFrame = () => 0;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  return 'simulated hidden document and suspended desk rAF';
}

function measurements() {
  return {
    pan:new Set(), tilt:new Set(), lens:new Set(),
    rows:Array.from({length:4}, () => new Set()),
  };
}

function observe(results, frame) {
  if (frame.source !== 'fable') return;
  if (frame.universe === 1) {
    results.pan.add(frame.data[0]*256 + frame.data[1]);
    results.tilt.add(frame.data[2]*256 + frame.data[3]);
  } else if (frame.universe >= 2 && frame.universe <= 5) {
    results.rows[frame.universe-2].add(Buffer.from(frame.data.slice(0,320)).toString('base64'));
  }
}

// The row-inspection camera looks straight at the middle of the LED strip.
// Sample a three-pixel-high band on its lens, clear of the canvas overlays.
async function rowChroma(garage,clip) {
  const png = await garage.screenshot({ clip });
  return garage.evaluate(async base64 => {
    const image = new Image();
    image.src = 'data:image/png;base64,'+base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    const buffer = ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const bins = Array.from({length:12}, () => [0,0,0]);
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const at = 4*(y*canvas.width+x);
        const bin = bins[Math.floor(x*12/canvas.width)];
        bin[0] += buffer[at]-buffer[at+1];
        bin[1] += buffer[at+2]-buffer[at+1];
        bin[2]++;
      }
    }
    return bins.map(([r,b,n]) => [r/n,b/n]);
  },png.toString('base64'));
}

async function assertRowChanges(garage,row) {
  const view = garage.locator('#view');
  const previous = Number(await view.getAttribute('data-render-frame'));
  await garage.waitForFunction(n => Number(document.querySelector('#view').dataset.renderFrame) > n+1,previous);
  const bounds = await view.boundingBox();
  const width = Math.floor(bounds.width*0.4);
  const clip = {x:Math.floor(bounds.x+(bounds.width-width)/2),
    y:Math.floor(bounds.y+bounds.height/2)-1, width, height:3};
  const samples = [];
  for (let i = 0; i < 5; i++) {
    samples.push(await rowChroma(garage,clip));
    await delay(130);
  }
  const changes = samples[0].map((_,bin) => Math.max(...[0,1].map(channel => {
    const series = samples.map(sample => sample[bin][channel]);
    return Math.max(...series)-Math.min(...series);
  })));
  const changed = changes.filter(v => v >= 14).length;
  console.log('Row '+row+': '+changed+'/12 lens regions changed colour, peak span '+Math.round(Math.max(...changes))+' in R−G or B−G');
  assert.ok(changed >= 3, 'The displayed lens colours of row '+row+' stayed still');
}

async function run(name) {
  const relay = await privateServer();
  let browser, socket;
  try {
    assert.notEqual(new URL(relay.origin).port, '7477');
    const rig = await (await fetch(relay.origin + '/rig')).json();
    assert.ok(rig.desks.includes('fable'), 'Set RIG_DESKS to the directory containing fable/prototype.html');
    browser = name === 'chrome'
      ? await chromium.launch({ channel:'chrome', ignoreDefaultArgs:[
        '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding',
      ] })
      : await webkit.launch({ executablePath:process.env.WEBKIT_EXECUTABLE_PATH });
    const context = await browser.newContext({ viewport:{width:1280,height:760} });
    const errors = [];
    context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
    await context.addInitScript(origin => {
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(url, protocols) {
          const destination = new URL(url, location.href);
          if (destination.href === 'ws://127.0.0.1:7477/dmx') {
            if (location.pathname !== '/desks/fable') throw Error('Unexpected connection to the live relay');
            super(origin.replace('http:', 'ws:') + '/dmx', protocols);
          } else {
            super(url, protocols);
          }
        }
      };
    }, relay.origin);
    const garage = await context.newPage();
    await garage.goto(relay.origin);
    const openDesk = garage.getByRole('link', { name:/Open fable/i });
    await expect(openDesk).toBeVisible({ timeout:20_000 });
    await expect(garage.locator('#source')).toHaveValue('');
    const open = async () => {
      const tab = garage.waitForEvent('popup');
      await openDesk.click();
      const desk = await tab;
      await expect(desk.getByRole('button', {name:'Example show'})).toBeVisible();
      return desk;
    };
    const desk = await open();
    await desk.getByRole('button', { name:'Example show' }).click();
    await desk.locator('[data-note="116"]').click(); // AUTO
    await desk.locator('[data-note="47"]').click();  // Drop: two moving-head positions and four animated Plasma strips.
    await expect.poll(async () => {
      const { sources } = await (await fetch(relay.origin+'/state')).json();
      return sources.fable?.[1]?.data[5];
    }).toBe(255);

    await garage.bringToFront();
    await garage.locator('[data-fixture="hero"]').click();
    const visibility = await makeDeskInactive(desk);
    await expect(garage.locator('#view')).toHaveAttribute('data-source','fable');
    console.log(name + ' ' + browser.version() + ': ' + visibility);

    const intervals = [measurements(),measurements()];
    socket = await privateSocket(relay.origin);
    let active = intervals[0];
    socket.addEventListener('message', e => observe(active, JSON.parse(e.data)));
    const telemetry = garage.locator('#telemetry');
    for (const interval of intervals) {
      active = interval;
      const until = Date.now()+4_800;
      do {
        // Read the rendered fixture inspector in the foreground tab.
        const match = (await telemetry.textContent()).match(/Pan ([\d.−-]+)°\s+Tilt ([\d.−-]+)°/);
        if (match) interval.lens.add(match[1] + '/' + match[2]);
        await delay(160);
      } while (Date.now()<until);
    }
    for (const [i,v] of intervals.entries()) {
      console.log(name+' interval '+(i+1)+': pan '+v.pan.size+', tilt '+v.tilt.size+', rendered positions '+v.lens.size+', distinct row payloads '+v.rows.map(row=>row.size).join('/'));
      assert.ok(v.pan.size >= 2 && v.tilt.size >= 2, 'Fable stopped sending moving-head positions in interval '+(i+1));
      assert.ok(v.lens.size >= 2, 'The rendered mover stayed still in interval '+(i+1));
      v.rows.forEach((row,index) => assert.ok(row.size >= 3, 'Row '+(index+1)+' stopped changing in interval '+(i+1)));
    }
    for (let row = 1; row <= 4; row++) {
      await garage.locator('[data-fixture="strip'+row+'"]').click();
      await expect(telemetry).toHaveText(/[1-9]\d* \/ 80 pixels lit/);
      await assertRowChanges(garage,row);
    }

    // Compete with the streaming desk. An explicit Open must have pinned Fable.
    const second = {type:'frame',source:'private-second-desk',universe:1,data:Array(512).fill(0)};
    const echo = new Promise(resolve => {
      const received = event => {
        if (JSON.parse(event.data).source === second.source) {
          socket.removeEventListener('message',received);
          resolve();
        }
      };
      socket.addEventListener('message',received);
    });
    socket.send(JSON.stringify(second));
    await Promise.race([echo,delay(4_000,null,{ref:false}).then(() => { throw Error('Missing private second desk echo'); })]);
    await expect(garage.locator('#source option[value="private-second-desk"]')).toHaveCount(1);
    await expect(garage.locator('#source')).toHaveValue('fable');
    await expect(garage.locator('#view')).toHaveAttribute('data-source','fable');
    await desk.close();
    await garage.locator('#source').selectOption('');
    const reopened = await open();
    await expect(garage.locator('#source')).toHaveValue('fable');
    await reopened.close();
    assert.deepEqual(errors,[]);
  } finally {
    socket?.close();
    await browser?.close();
    await relay.stop();
  }
}

for (const name of browserName === 'both' ? ['webkit','chrome'] : [browserName]) await run(name);
