import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { WebSocket } from '../vendor/ws/wrapper.mjs';

export const evidence = process.env.RIG_EVIDENCE ?? fileURLToPath(new URL('./evidence', import.meta.url));

export async function privateServer() {
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, RIG_PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      const origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin) return { origin, stop: async () => {
        const exited = once(server, 'exit'); server.kill(); await exited;
      }};
    }
    throw new Error('The private rig relay exited before listening.');
  } catch (error) { server.kill(); throw error; }
}

export async function sender(origin, source, page) {
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/dmx');
  await once(socket, 'open');
  let sent = 0;
  return {
    async send(universe, data) {
      const input = { type: 'frame', source, universe, data: [...data] };
      const echoed = new Promise((resolve, reject) => {
        const timer = setTimeout(() => { socket.off('message', receive); reject(Error('DMX echo timed out')); }, 10_000);
        function receive(message) {
          const f = JSON.parse(message);
          if (f.source === source && f.universe === universe && f.data.every((v, i) => v === input.data[i])) {
            clearTimeout(timer); socket.off('message', receive); resolve();
          }
        }
        socket.on('message', receive);
      });
      socket.send(JSON.stringify(input));
      await echoed; sent++;
      await page.waitForFunction(({source,sent}) => {
        const d = document.getElementById('view').dataset;
        return d.source === source && Number(d.inputFrame) >= sent;
      }, {source, sent});
    },
    close() { socket.close(); },
  };
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export async function writeRunIndex(fixtures) {
  await mkdir(evidence, {recursive:true});
  const rows=fixtures.map(f =>
    '<tr><td><a href="'+encodeURIComponent(f.id)+'/index.html">'+esc(f.name)+'</a></td><td>'+esc(f.mode)+'</td><td>U'+f.universe+' / '+f.address+'</td><td>'+f.channels.length+'</td></tr>'
  ).join('');
  await writeFile(path.join(evidence,'index.html'),
    '<!doctype html><meta charset="utf-8"><title>Garage channel sweeps</title><style>body{background:#151819;color:#eee;font:16px system-ui;max-width:68em;margin:4em auto;padding:0 2em}th,td{text-align:left;padding:.6em 2em .6em 0;border-bottom:1px solid #484d4b}a{color:#80dbdb}</style><h1>Garage channel sweeps</h1><table><tr><th>Fixture</th><th>Mode</th><th>Patch</th><th>Slots</th></tr>'+rows+'</table>');
}

export async function saveSummary(spec, entries) {
  const dir = path.join(evidence, spec.id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'channels.json'), JSON.stringify(entries, null, 2) + '\n');
  const rows = entries.map(entry => {
    const shots = entry.screenshots.map(s => '<figure><a href="'+esc(s.file)+'"><img loading="lazy" src="'+esc(s.file)+'" alt="'+esc(s.label)+'"></a><figcaption>'+esc(s.label)+'</figcaption></figure>').join('');
    return '<section id="ch-'+entry.slot+'"><h2>'+esc('U'+spec.universe+' / '+entry.address+' · '+entry.name)+'</h2><p>'+esc(entry.expected)+'</p><div>'+shots+'</div></section>';
  }).join('\n');
  await writeFile(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>'+esc(spec.name)+' channel sweep</title><style>body{background:#141617;color:#eee;font:14px system-ui;margin:24px}section{border-top:1px solid #555}section div{display:flex;flex-wrap:wrap;gap:9px}figure{margin:0 0 12px}figure img{max-width:300px}figcaption{max-width:300px}p{color:#ccd3d0}h2{font-size:18px}</style><h1>'+esc(spec.name)+' channel sweep</h1><p>Each picture captures the viewer after the relay echoed the specified bytes and the viewer rendered them. The captions record the input. Inspect the picture to judge the outcome.</p>'+rows);
}

// Find the optical response to one isolated pixel using the before and after
// screenshots. Crop the same location from all three real canvas screenshots.
// A missing response is retained in the record so a reviewer can investigate it.
export async function pixelSheet(editor, frames, name, lens = null) {
  return editor.evaluate(async ({ frames, name, lens }) => {
    const bitmaps = await Promise.all(frames.map(async data => {
      const blob = await (await fetch('data:image/'+(lens?'jpeg':'png')+';base64,' + data)).blob();
      return createImageBitmap(blob);
    }));
    const [width, height] = [bitmaps[0].width, bitmaps[0].height];
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    const pixels = bitmaps.map(img => { ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, width, height).data; });
    let best = 0, point = 0;
    const searchLeft = lens ? Math.max(0,Math.round(width*lens[0])-12) : 0;
    const topEdge = lens ? Math.max(0,Math.round(height*lens[1])-12) : 0;
    const right = lens ? Math.min(width,searchLeft+25) : width;
    const bottom = lens ? Math.min(height,topEdge+25) : height;
    for (let py=topEdge;py<bottom;py++) for (let px=searchLeft;px<right;px++) {
      const k=4*(py*width+px);
      const gain = [0,1,2].reduce((s,c) => s + Math.max(0, pixels[2][k+c] - pixels[0][k+c]), 0);
      if (gain > best) { best = gain; point = k / 4; }
    }
    const size = 26, x = Math.max(0, Math.min(width - size, point % width - size/2));
    const y = Math.max(0, Math.min(height - size, Math.floor(point / width) - size/2));
    const componentGain = [0,0,0], middleGain = [0,0,0];
    for (let py=y;py<y+size;py++) for (let px=x;px<x+size;px++) {
      const k=4*(py*width+px);
      for (let c=0;c<3;c++) {
        componentGain[c]+=Math.max(0,pixels[2][k+c]-pixels[0][k+c]);
        middleGain[c]+=Math.max(0,pixels[1][k+c]-pixels[0][k+c]);
      }
    }
    const board = document.createElement('canvas');
    board.width = 420; board.height = 128;
    const g = board.getContext('2d');
    g.fillStyle='#15181a';g.fillRect(0,0,420,128);
    g.font='13px sans-serif';g.fillStyle='#f6f6f6';g.fillText(name,8,16);
    for (let i = 0; i < 3; i++) {
      g.imageSmoothingEnabled=false;g.drawImage(bitmaps[i],x,y,size,size,8+i*91,23,77,77);
      g.fillText('DMX '+[0,128,255][i],8+i*91,118);
    }
    const scale=Math.min(135/width,84/height), left=278, top=33;
    g.imageSmoothingEnabled=true;g.drawImage(bitmaps[2],left,top,width*scale,height*scale);
    g.strokeStyle='#ffcc56';g.strokeRect(left+x*scale-2,top+y*scale-2,size*scale+4,size*scale+4);
    bitmaps.forEach(img => img.close());
    return { png: board.toDataURL('image/png').split(',')[1], gain:best, crop:[x,y,size,size], componentGain, middleGain };
  }, { frames, name, lens });
}

// Each emitter must be visible directly in the close view. Spill on a door track
// can change the image while completely concealing the actual addressed emitter.
export function inspectPixels(entries) {
  const findings=[];
  const count=entries.length/4;
  const median = xs => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
  for (let color=0;color<4;color++) {
    const lane=entries.filter((_,i)=>i%4===color);
    const normal=median(lane.map(e=>e.peakRgbGain));
    for (const e of lane) {
      if (e.peakRgbGain<normal*.2) findings.push(e.name+' has less than 20% of the typical direct light gain');
      if (color<3) {
        const other=e.componentGain.filter((_,i)=>i!==color);
        if (e.componentGain[color] < 1.05*Math.max(...other)) findings.push(e.name+' lacks its expected dominant colour');
      } else if (Math.min(...e.componentGain)<.65*Math.max(...e.componentGain)) findings.push(e.name+' is visibly tinted');
      const sum=rgb=>rgb.reduce((a,b)=>a+b,0);
      if (sum(e.componentGain)<.98*sum(e.middleGain)) findings.push(e.name+' darkened between 128 and 255');
    }
  }
  const centers=Array.from({length:count},(_,i)=>[0,1].map(c=>median(entries.slice(4*i,4*i+4).map(e=>e.crop[c]))));
  const dx=centers.at(-1)[0]-centers[0][0],dy=centers.at(-1)[1]-centers[0][1];
  if (dx<=0) findings.push('Pixel 1 must be at local negative X in the row inspection camera');
  for (let i=1;i<count;i++) {
    const advance=(centers[i][0]-centers[i-1][0])*dx+(centers[i][1]-centers[i-1][1])*dy;
    if (advance<=0) findings.push('Pixels '+i+' and '+(i+1)+' do not advance along the strip');
  }
  return findings;
}

