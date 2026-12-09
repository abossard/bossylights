import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseQxf } from '../qxf.mjs';
import { createFixtureRuntime } from '../fixture-runtime.mjs';

const root = new URL('../', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', root)));
const definitions = scene.fixtures.filter(f => f.file).map(f => ({
  ...f, ...parseQxf(readFileSync(new URL(f.file, root), 'utf8'), f.mode),
}));
function fixture(id) {
  const f = definitions.find(f => f.id === id), data = new Uint8Array(512);
  const runtime = createFixtureRuntime(f);
  return {
    set(slot, byte) { data[f.address + slot - 2] = byte; },
    read(seconds=0, mic=0) { return runtime.step(data, seconds, mic); },
  };
}
const near = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-8, actual+' ≠ '+expected);

test('the chosen QXF modes keep their wire offsets, declared axes and separate gobos', () => {
  assert.deepEqual(definitions.map(f => [f.universe,f.address,f.channels.length]), [[1,1,23],[1,25,2],[1,27,4],[1,31,49],[1,81,7]]);
  const hero = definitions[0];
  assert.deepEqual([hero.physical.panMax, hero.physical.tiltMax], [540,190]);
  assert.equal(hero.channels[10].actsOn,9);
  assert.equal(hero.channels[22].name,'Automatic Shows & Reset');
  assert.deepEqual(definitions[3].heads.at(-1),[43,44,45,46]);
});

test('Hero coarse and fine endpoints, directional gobo spin, stop and directed reset hold', () => {
  const f=fixture('hero');f.set(1,255);f.set(2,255);f.set(3,255);f.set(4,255);
  f.set(6,255);f.set(9,12);f.set(10,24);
  let s=f.read();near(s.pan,Math.PI*1.5);near(s.tilt,Math.PI*95/180);
  assert.equal(s.staticGobo,'ClayPaky/gobo00011.svg');assert.equal(s.gobo,'ClayPaky/gobo00012.svg');
  f.set(11,125);const cw=f.read(.1).goboAngle;assert.ok(cw>0);
  f.set(11,132);near(f.read(.3).goboAngle,cw);f.set(11,141);assert.ok(f.read(.03).goboAngle<cw);
  f.set(23,91);assert.equal(f.read(.05,1).soundEnabled,false);
  f.set(23,230);assert.equal(f.read(.05,1).soundEnabled,true);
  f.set(23,235);assert.equal(f.read(2.99).resetState,'holding');s=f.read(.011);assert.equal(s.resetting,true);assert.equal(s.spot.intensity,0);
  assert.equal(f.read(3).resetState,'held');f.set(23,0);assert.equal(f.read().resetState,'idle');
});

test('each of the ten Ball emitters has four independent dies and the white die adds radiant flux', () => {
  const f=fixture('ball');f.set(6,255);
  for (let i=0;i<10;i++) {
    for (const [j,expected] of [[0,[1,0,0]],[1,[0,1,0]],[2,[0,0,1]],[3,[1,1,1]]]) {
      const slot=8+4*i+j;f.set(slot,255);const e=f.read().emitters;
      assert.deepEqual(e[i].rgb,expected);
      assert.ok(e.every((v,j)=>j===i||v.rgb.every(x=>x===0)));
      f.set(slot,0);
    }
  }
  f.set(8,255);f.set(11,255);assert.deepEqual(f.read().emitters[0].rgb,[2,1,1]);
});

test('the Ball stops where it is and takes the short path back from four hours of endless tilt', () => {
  const f=fixture('ball');f.set(5,255);f.set(3,192);
  const running=f.read(4*3600).tilt;assert.ok(running>10000);
  f.set(3,223);near(f.read(4).tilt,running);
  f.set(3,255);assert.ok(f.read(.5).tilt<running);
  f.set(3,95);f.set(4,255);near(f.read(1).tilt,2*Math.PI*(24575/49151-.5));
});

test('Eurolite seven-channel shutter boundaries match the QXF and manufacturer rates', () => {
  const f=fixture('frost');
  for (const [value,expected] of [[0,0],[8,0],[9,1],[132,13],[255,25]]) {
    f.set(6,value);near(f.read().emitters[0].strobeHz,expected);
  }
  f.set(1,255);f.set(4,255);const e=f.read().emitters;
  assert.deepEqual(e[0].rgb,[1,0,0]);assert.ok(e[1].rgb[0]>e[1].rgb[2]);
});

test('Cameo integrates 30 one-millisecond flashes per second and sound overrides the strobe', () => {
  const f=fixture('thunder');f.set(1,255);f.set(2,5);
  assert.equal(f.read().emitters[0].strobeHz,0);
  f.set(2,255);const lit=f.read(1);near(lit.emitters[0].intensity,.03);near(lit.flashDuration,.001);
  f.set(3,255);near(f.read().flashDuration,.510);
  f.set(4,255);assert.equal(f.read(.1,0).emitters[0].intensity,0);
  assert.equal(f.read(.05,.1).emitters[0].intensity,1);
  assert.equal(f.read(1,.1).emitters[0].intensity,0);
  assert.equal(f.read(.1,0).emitters[0].strobeHz,0);
});

test('airborne haze builds with the fan and survives switching off the pump', () => {
  const slow=fixture('hazer'), fast=fixture('hazer');slow.set(1,255);fast.set(1,255);fast.set(2,255);
  const density=fast.read(12).density;assert.ok(density>slow.read(12).density);
  fast.set(1,0);near(fast.read(90).density,density*Math.exp(-1));
});

test('the Hero spot has a split colour filter and separate wash dies, focus and prism', () => {
  const f=fixture('hero');
  f.set(6,255);f.set(8,25);f.set(12,239);f.set(13,100);
  f.set(14,128);f.set(18,255);f.set(21,55);
  const s=f.read(.25);
  assert.deepEqual(s.spot.rgb,[1,0,0]);
  near(s.spot.rgb2[0],1);assert.ok(s.spot.rgb2[1]>.35&&s.spot.rgb2[1]<.4);near(s.spot.rgb2[2],0);
  assert.deepEqual(s.wash.rgb,[1,.5,.5]);
  near(s.wash.intensity,128/255);near(s.focus,239/255);
  assert.equal(s.prism,1);assert.equal(s.prismAngle,0);
  f.set(13,255);assert.ok(f.read(.1).prismAngle>0);
  f.set(13,0);assert.equal(f.read().prism,0);
  f.set(21,0);assert.deepEqual(f.read().wash.rgb,[0,0,1]);
});

test('a moderate attack advances the Ball sound programme at high microphone sensitivity', () => {
  const f=fixture('ball');f.set(6,255);f.set(48,252);
  const rest=f.read(.01,0).emitters[0].rgb;
  assert.deepEqual(f.read(.15,.38).emitters[0].rgb,rest);
  f.set(49,255);f.read(.35,0);
  const first=f.read(.01,.38).emitters[0].rgb;
  assert.notDeepEqual(first,rest);assert.deepEqual(f.read(.12,.38).emitters[0].rgb,first);
  f.read(.35,0);assert.notDeepEqual(f.read(.01,.38).emitters[0].rgb,first);
});
