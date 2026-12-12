import { parseQxf } from './qxf.mjs';

// qxfTexts maps a scene fixture's `file` to its QXF text.
export function buildFixtures(scene, qxfTexts) {
  const occupied = new Set();
  return scene.fixtures.map((spec) => {
    const parsed =
      spec.kind === 'pixels' ? pixelMode(spec) : parseQxf(qxfTexts.get(spec.file), spec.mode);
    if (
      !Number.isInteger(spec.address) ||
      spec.address < 1 ||
      !Number.isInteger(spec.universe) ||
      spec.universe < 1 ||
      spec.address + parsed.channels.length - 1 > 512
    )
      throw Error('Invalid patch for ' + spec.name);
    for (const channel of parsed.channels) {
      const key = [spec.universe, spec.address + channel.offset].join('.');
      if (occupied.has(key)) throw Error('Overlapping address ' + key);
      occupied.add(key);
    }
    return { ...parsed, ...spec };
  });
}

function pixelMode(spec) {
  if (!Number.isInteger(spec.pixels) || spec.pixels < 1 || spec.mode !== 'RGBW') {
    throw Error('Invalid pixel row ' + spec.name);
  }
  const colors = ['Red', 'Green', 'Blue', 'White'];
  return {
    manufacturer: 'WLED',
    model: spec.pixels + ' RGBW pixels',
    channels: Array.from({ length: spec.pixels * 4 }, (_, i) => ({
      offset: i,
      name: 'Pixel ' + (1 + Math.floor(i / 4)) + ' ' + colors[i % 4],
      preset: 'Intensity' + colors[i % 4],
    })),
  };
}
