// Reproducible microphone input for Chromium's --use-file-for-fake-audio-capture.
// A 150 ms moderate tone followed by 350 ms of silence crosses the fixture's
// high-sensitivity threshold on each beat and stays below its low-sensitivity threshold.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dest=path.resolve(process.argv[2] ?? fileURLToPath(new URL('./evidence/mic-pulse.wav',import.meta.url)));
const rate=48000, samples=rate*4;
const data=Buffer.alloc(44+samples*2);
data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);
data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);
data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(samples*2,40);
for (let i=0;i<samples;i++) {
  const amplitude=(i%24000)<7200 ? .18 : 0;
  data.writeInt16LE(Math.round(amplitude*32767*Math.sin(2*Math.PI*240*i/rate)),44+i*2);
}
await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,data);
console.log(dest);
