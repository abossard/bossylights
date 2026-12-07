import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Not a valid PNG buffer');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    const prevOut = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const xVal = raw[rowIn + x];
      const a = x >= bpp ? recon[rowOut + x - bpp] : 0;
      const b = y > 0 ? recon[prevOut + x] : 0;
      const c = x >= bpp && y > 0 ? recon[prevOut + x - bpp] : 0;
      let val;
      if (filter === 0) val = xVal;
      else if (filter === 1) val = (xVal + a) & 0xff;
      else if (filter === 2) val = (xVal + b) & 0xff;
      else if (filter === 3) val = (xVal + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (xVal + paeth(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG filter ${filter}`);
      recon[rowOut + x] = val;
    }
  }

  let rgba;
  if (bpp === 4) {
    rgba = recon;
  } else {
    rgba = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < recon.length; i += 3, j += 4) {
      rgba[j] = recon[i];
      rgba[j + 1] = recon[i + 1];
      rgba[j + 2] = recon[i + 2];
      rgba[j + 3] = 255;
    }
  }
  return { width, height, rgba };
}

export function imageStats(img, rect = null) {
  const x0 = rect ? Math.max(0, Math.floor(rect.x)) : 0;
  const y0 = rect ? Math.max(0, Math.floor(rect.y)) : 0;
  const x1 = rect ? Math.min(img.width, Math.floor(rect.x + rect.w)) : img.width;
  const y1 = rect ? Math.min(img.height, Math.floor(rect.y + rect.h)) : img.height;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLuma = 0;
  let maxLuma = 0;
  let brightCount = 0;
  let n = 0;
  let cx = 0;
  let cy = 0;
  let wSum = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const r = img.rgba[i];
      const g = img.rgba[i + 1];
      const b = img.rgba[i + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumR += r;
      sumG += g;
      sumB += b;
      sumLuma += luma;
      if (luma > maxLuma) maxLuma = luma;
      if (luma > 90) brightCount++;
      if (luma > 40) {
        const w = luma - 40;
        cx += x * w;
        cy += y * w;
        wSum += w;
      }
      n++;
    }
  }

  return {
    pixels: n,
    meanR: n ? sumR / n : 0,
    meanG: n ? sumG / n : 0,
    meanB: n ? sumB / n : 0,
    meanLuma: n ? sumLuma / n : 0,
    maxLuma,
    brightCount,
    brightCentroid: wSum > 0 ? { x: cx / wSum, y: cy / wSum } : null,
  };
}

export function diffImages(imgA, imgB, { threshold = 8, rect = null } = {}) {
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    throw new Error(`Dimension mismatch: ${imgA.width}x${imgA.height} vs ${imgB.width}x${imgB.height}`);
  }
  const x0 = rect ? Math.max(0, Math.floor(rect.x)) : 0;
  const y0 = rect ? Math.max(0, Math.floor(rect.y)) : 0;
  const x1 = rect ? Math.min(imgA.width, Math.floor(rect.x + rect.w)) : imgA.width;
  const y1 = rect ? Math.min(imgA.height, Math.floor(rect.y + rect.h)) : imgA.height;

  let sumAbs = 0;
  let sumSq = 0;
  let changed = 0;
  let maxDiff = 0;
  let sumDR = 0;
  let sumDG = 0;
  let sumDB = 0;
  let posDR = 0;
  let posDG = 0;
  let posDB = 0;
  let posCount = 0;
  let cx = 0;
  let cy = 0;
  let wSum = 0;
  let n = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * imgA.width + x) * 4;
      const dr = imgB.rgba[i] - imgA.rgba[i];
      const dg = imgB.rgba[i + 1] - imgA.rgba[i + 1];
      const db = imgB.rgba[i + 2] - imgA.rgba[i + 2];
      const ad = (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3;
      sumAbs += ad;
      sumSq += (dr * dr + dg * dg + db * db) / 3;
      if (ad > maxDiff) maxDiff = ad;
      sumDR += dr;
      sumDG += dg;
      sumDB += db;
      if (ad >= threshold) {
        changed++;
        cx += x * ad;
        cy += y * ad;
        wSum += ad;
        if (dr + dg + db > 0) {
          posDR += Math.max(0, dr);
          posDG += Math.max(0, dg);
          posDB += Math.max(0, db);
          posCount++;
        }
      }
      n++;
    }
  }

  const posTotal = posDR + posDG + posDB;
  return {
    pixels: n,
    meanAbsDiff: n ? sumAbs / n : 0,
    rmsDiff: n ? Math.sqrt(sumSq / n) : 0,
    changedPixels: changed,
    changedPct: n ? (changed / n) * 100 : 0,
    maxPixelDiff: maxDiff,
    meanDeltaR: n ? sumDR / n : 0,
    meanDeltaG: n ? sumDG / n : 0,
    meanDeltaB: n ? sumDB / n : 0,
    addedColorRatio: posTotal > 0
      ? { r: posDR / posTotal, g: posDG / posTotal, b: posDB / posTotal }
      : { r: 0, g: 0, b: 0 },
    addedPixels: posCount,
    diffCentroid: wSum > 0 ? { x: cx / wSum, y: cy / wSum } : null,
  };
}

export function lumaSeriesStats(images, rect = null) {
  const lumas = images.map((img) => imageStats(img, rect).meanLuma);
  const maxes = images.map((img) => imageStats(img, rect).maxLuma);
  const minL = Math.min(...lumas);
  const maxL = Math.max(...lumas);
  const meanL = lumas.reduce((a, b) => a + b, 0) / lumas.length;
  const rangeL = maxL - minL;
  let pairDiffSum = 0;
  let maxPairDiff = 0;
  let transitions = 0;
  const mid = (minL + maxL) / 2;
  for (let i = 1; i < images.length; i++) {
    const d = diffImages(images[i - 1], images[i], { rect });
    pairDiffSum += d.meanAbsDiff;
    if (d.meanAbsDiff > maxPairDiff) maxPairDiff = d.meanAbsDiff;
    if (rangeL > 0.3) {
      const prevHigh = lumas[i - 1] >= mid;
      const curHigh = lumas[i] >= mid;
      if (prevHigh !== curHigh) transitions++;
    }
  }
  return {
    lumas,
    maxes,
    minLuma: minL,
    maxLuma: maxL,
    meanLuma: meanL,
    lumaRange: rangeL,
    meanFrameToFrameDiff: images.length > 1 ? pairDiffSum / (images.length - 1) : 0,
    maxFrameToFrameDiff: maxPairDiff,
    transitions,
  };
}
