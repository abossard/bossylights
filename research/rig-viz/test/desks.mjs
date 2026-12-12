// Exercise the two #386 desks on the real local relay using their on-screen pads.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const origin = process.env.RIG_ORIGIN || 'http://127.0.0.1:7477';
const geminiOnly = process.argv.includes('--gemini-only');
const screenshot = process.argv.slice(2).find(arg => arg !== '--gemini-only');
const browser = await chromium.launch({ channel:'chrome', args:[
  '--use-angle=metal','--disable-backgrounding-occluded-windows',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding',
] });
const context = await browser.newContext({ viewport:{ width:1440,height:900 } });
const errors = [];
context.on('page', page => page.on('pageerror', error => errors.push(error.message)));

async function waitFor(probe, description) {
  const end = Date.now() + 15_000;
  do {
    if (await probe()) return;
    await delay(120);
  } while (Date.now() < end);
  throw Error(description);
}

async function desk(name) {
  const page = await context.newPage();
  const emitted = new Map();
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/dmx') return;
    socket.on('framesent', ({payload}) => {
      const frame = JSON.parse(payload);
      if (frame.type === 'frame' && frame.source === name) emitted.set(frame.universe, frame.data);
    });
  });
  await page.goto(origin+'/desks/'+name+'?dmx');
  await page.waitForFunction(() => window.apc?.state);
  return { page, emitted, pad:note => page.locator('[data-note="'+note+'"]').click() };
}

try {
  const viewer = await context.newPage();
  await viewer.goto(origin);
  await viewer.waitForFunction(() => Number(document.querySelector('#view')?.dataset.renderFrame) > 2);
  const pin = async name => {
    await viewer.selectOption('#source',name);
    await viewer.waitForFunction(source => document.querySelector('#view')?.dataset.source === source,name);
  };
  const state = async name => (await (await fetch(origin+'/state')).json()).sources[name];

  if (!geminiOnly) {
    const fable = await desk('fable');
    await waitFor(() => fable.emitted.size === 5, 'Fable did not publish all five universes');
    await pin('fable');
    await fable.page.getByRole('button',{ name:'Example show' }).click();
    await fable.pad(116);  // AUTO
    await fable.pad(47);   // Drop
    await waitFor(() => fable.emitted.get(1)?.[5] === 255 &&
      fable.emitted.get(1)?.[24] > 0 && fable.emitted.get(2)?.slice(0,320).some(Boolean),
      'The Fable Drop did not reach its WebSocket');
    await waitFor(async () => {
      const s = await state('fable');
      return s?.[1].data[5] === 255 && s[1].data[24] > 0 && s[2].data.slice(0,320).some(Boolean);
    }, 'The Fable Drop did not reach the relay');
    await viewer.locator('[data-fixture="strip1"]').click();
    await viewer.waitForFunction(() => /[1-9]\d* \/ 80 pixels lit/.test(document.querySelector('#telemetry').textContent));
    console.info('Fable Drop: spot dimmer 255, haze '+fable.emitted.get(1)[24]+', '+await viewer.locator('#telemetry').innerText()+'.');
    await fable.pad(55);   // Build
    await waitFor(() => {
      const levels = fable.emitted.get(1);
      return levels?.[7] === 18 && levels[26] === 255 && levels[80] === 0;
    }, 'The Fable Build did not switch to a red spot and UV wash');
    if (screenshot) {
      await viewer.locator('button[data-camera="audience"]').click();
      await viewer.waitForFunction(() => document.querySelector('#view').dataset.camera === 'audience');
      // Allow the real hazer command to disperse through the room.
      await delay(4_000);
      await viewer.screenshot({ path:screenshot, animations:'allow' });
    }
  }

  const gemini = await desk('gemini');
  await gemini.pad(100);  // Lock Mover.
  await gemini.pad(63);   // Red swatch.
  const red = await gemini.page.evaluate(() => window.apc.state().dmx.universe1);
  assert.equal(red[7],18);
  assert.equal(red[15],255);
  assert.ok(red[13] > 0);
  console.info('Gemini red pad: local wheel 18, wash red 255, wash dimmer '+red[13]+'.');
  await waitFor(() => gemini.emitted.size === 5 && gemini.emitted.get(1)?.[7] === 18 &&
    gemini.emitted.get(1)?.[15] === 255, 'Gemini red did not reach its /dmx WebSocket');
  await waitFor(async () => {
    const s = await state('gemini');
    return s?.[1]?.data[7] === 18 && s[1].data[15] === 255;
  }, 'Gemini red did not reach the relay');
  if (!geminiOnly) assert.equal(await viewer.locator('#source').inputValue(),'fable');
  await pin('gemini');
  await viewer.locator('[data-fixture="hero"]').click();
  await viewer.waitForFunction(() => /Wash [1-9]\d*%/.test(document.querySelector('#telemetry').textContent));
  const levels = await viewer.locator('#telemetry').innerText();
  console.info('Pinned Gemini in the garage: '+levels.replaceAll('\n',', ')+'.');

  await gemini.pad(103); // Lock Ball.
  await gemini.pad(45);  // Blue on all ten heads.
  await waitFor(async () => {
    const u = (await state('gemini'))[1].data;
    const heads = Array.from({length:10}, (_,h) => u.slice(37+4*h,41+4*h));
    return u[35] > 0 && heads.every(([r,g,b]) => b > r && b > g);
  }, 'Gemini blue did not reach the Ball master and ten RGBW heads at their patched addresses');

  console.info('Gemini Ball: master on, blue present on ten physical heads.');

  await gemini.pad(104); // Lock Strobe.
  await gemini.pad(63);  // Red swatch, default steady shutter.
  await waitFor(async () => {
    const u = (await state('gemini'))[1].data;
    return u[80] > 0 && u[80] > u[81] && u[80] > u[82] && u[85] === 0;
  }, 'Gemini red did not produce a steady red strobe at the seven-channel patch');

  console.info('Gemini strobe: red, steady shutter on U1.86.');

  // The four strip universes must arrive from the actual Gemini pattern editor as well.
  await gemini.pad(105);  // Lock Rows.
  await gemini.pad(59);   // Plasma.
  assert.equal(await gemini.page.evaluate(() => window.apc.state().params.rows.effect),'Plasma');
  await waitFor(async () => {
    const s = await state('gemini');
    return [2,3,4,5].every(u => gemini.emitted.get(u)?.slice(0,320).some(Boolean) &&
      s?.[u]?.data.slice(0,320).some(Boolean));
  }, 'Gemini Plasma did not light all four strip universes');
  await viewer.locator('[data-fixture="strip1"]').click();
  await viewer.waitForFunction(() => /[1-9]\d* \/ 80 pixels lit/.test(document.querySelector('#telemetry').textContent));
  console.info('Gemini Plasma: '+await viewer.locator('#telemetry').innerText()+'; all four rows received.');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
