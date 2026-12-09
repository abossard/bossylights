// Keep the publisher's original files in the private measurement cache.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';

const sources = await readFile(new URL('./SOURCES.md', import.meta.url), 'utf8');
const cache = new URL('./study/', import.meta.url);
await mkdir(cache, { recursive: true });

function matchesFormat(filename, bytes) {
  if (filename.endsWith('.pdf')) return bytes.toString('ascii', 0, 5) === '%PDF-';
  if (filename.endsWith('.webp')) return bytes.toString('ascii', 8, 12) === 'WEBP';
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

const downloads = sources.matchAll(/^\[([a-z-]+\.(?:jpg|webp|pdf))\]: (https:\/\/[^\s]+)$/gm);
for (const [, filename, address] of downloads) {
  const destination = new URL(filename, cache);
  try {
    const existing = await readFile(destination).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (existing && matchesFormat(filename, existing)) continue;
    const response = await fetch(address, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!matchesFormat(filename, bytes)) throw new Error('unexpected file format');
    const temporary = new URL(`.${filename}.${process.pid}.part`, cache);
    await writeFile(temporary, bytes);
    await rename(temporary, destination);
    console.info(filename);
  } catch (error) {
    console.error(`${filename}: ${error.message}`);
    process.exitCode = 1;
  }
}
