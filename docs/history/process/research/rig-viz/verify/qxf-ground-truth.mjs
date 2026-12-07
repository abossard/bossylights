import fs from 'node:fs';
import path from 'node:path';

export const QLC_FIXTURES_ROOT = process.env.QLC_FIXTURES ?? 'qlcplus/resources/fixtures'; // a QLC+ checkout's fixture folder

export const RIG_SPEC = [
  {
    id: 'mover',
    name: 'Mover',
    qxfRelPath: 'Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf',
    mode: '23 Channel',
    universe: 1,
    address: 1,
  },
  {
    id: 'haze',
    name: 'Haze',
    qxfRelPath: 'Stairville/Stairville-Hz-200-DMX.qxf',
    mode: 'Default',
    universe: 1,
    address: 25,
  },
  {
    id: 'uv-wash',
    name: 'UV wash',
    qxfRelPath: 'Cameo/Cameo-Thunderwash-600-UV.qxf',
    mode: '4 Channel',
    universe: 1,
    address: 27,
  },
  {
    id: 'ball',
    name: 'Ball',
    qxfRelPath: 'Stairville/Stairville-Beam-Ball-100-Quad-LED.qxf',
    mode: '49-Channel',
    universe: 1,
    address: 31,
  },
  {
    id: 'strobe',
    name: 'Strobe',
    qxfRelPath: 'Eurolite/Eurolite-LED-IP-PIX-Strobe-Frost.qxf',
    mode: '7 Channel',
    universe: 1,
    address: 81,
  },
];

export const PIXEL_ROWS_SPEC = [
  { id: 'row-1', name: 'Row 1', universe: 2, address: 1, pixels: 80, channelsPerPixel: 4 },
  { id: 'row-2', name: 'Row 2', universe: 3, address: 1, pixels: 80, channelsPerPixel: 4 },
  { id: 'row-3', name: 'Row 3', universe: 4, address: 1, pixels: 80, channelsPerPixel: 4 },
  { id: 'row-4', name: 'Row 4', universe: 5, address: 1, pixels: 80, channelsPerPixel: 4 },
];

function decodeXml(str) {
  return str
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}

function parseAttrs(attrText) {
  const attrs = {};
  const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1]] = decodeXml(m[2]);
  }
  return attrs;
}

function parsePhysicalBlock(xmlBlock) {
  if (!xmlBlock) return null;
  const tag = (name) => {
    const m = xmlBlock.match(new RegExp(`<${name}\\s+([^/>]*)/?>`));
    return m ? parseAttrs(m[1]) : null;
  };
  return {
    bulb: tag('Bulb'),
    dimensions: tag('Dimensions'),
    lens: tag('Lens'),
    focus: tag('Focus'),
    layout: tag('Layout'),
    technical: tag('Technical'),
  };
}

export function parseQxfXml(xml) {
  const manufacturer = decodeXml(xml.match(/<Manufacturer>([\s\S]*?)<\/Manufacturer>/)?.[1]?.trim() ?? '');
  const model = decodeXml(xml.match(/<Model>([\s\S]*?)<\/Model>/)?.[1]?.trim() ?? '');
  const type = decodeXml(xml.match(/<Type>([\s\S]*?)<\/Type>/)?.[1]?.trim() ?? '');

  const xmlWithoutModes = xml.replace(/<Mode\b[\s\S]*?<\/Mode>/g, '');
  const rootPhysicalMatch = xmlWithoutModes.match(/<Physical>([\s\S]*?)<\/Physical>/);
  const rootPhysical = parsePhysicalBlock(rootPhysicalMatch?.[1]);

  const channelDefs = new Map();
  const selfClosingRe = /<Channel\s+([^>]*?)\/>/g;
  let m;
  while ((m = selfClosingRe.exec(xmlWithoutModes)) !== null) {
    const attrs = parseAttrs(m[1]);
    if (attrs.Name) {
      channelDefs.set(attrs.Name, {
        name: attrs.Name,
        preset: attrs.Preset ?? null,
        group: null,
        byte: 0,
        colour: null,
        capabilities: [],
      });
    }
  }

  const xmlBlockChannelsOnly = xmlWithoutModes.replace(selfClosingRe, '');
  const blockChRe = /<Channel\s+([^>]*?)>([\s\S]*?)<\/Channel>/g;
  while ((m = blockChRe.exec(xmlBlockChannelsOnly)) !== null) {
    const attrs = parseAttrs(m[1]);
    const body = m[2];
    const groupMatch = body.match(/<Group(?:\s+([^>]*))?>([\s\S]*?)<\/Group>/);
    const groupAttrs = groupMatch?.[1] ? parseAttrs(groupMatch[1]) : {};
    const colourMatch = body.match(/<Colour>([\s\S]*?)<\/Colour>/);
    const capabilities = [];
    const capRe = /<Capability\s+([^>]*?)>([\s\S]*?)<\/Capability>/g;
    let cm;
    while ((cm = capRe.exec(body)) !== null) {
      const ca = parseAttrs(cm[1]);
      capabilities.push({
        min: Number(ca.Min),
        max: Number(ca.Max),
        preset: ca.Preset ?? null,
        res1: ca.Res1 ?? null,
        res2: ca.Res2 ?? null,
        label: decodeXml(cm[2].trim()),
      });
    }
    if (attrs.Name) {
      channelDefs.set(attrs.Name, {
        name: attrs.Name,
        preset: attrs.Preset ?? null,
        group: groupMatch ? decodeXml(groupMatch[2].trim()) : null,
        byte: groupAttrs.Byte !== undefined ? Number(groupAttrs.Byte) : 0,
        colour: colourMatch ? decodeXml(colourMatch[1].trim()) : null,
        capabilities,
      });
    }
  }

  const modes = new Map();
  const modeRe = /<Mode\s+([^>]*?)>([\s\S]*?)<\/Mode>/g;
  while ((m = modeRe.exec(xml)) !== null) {
    const modeAttrs = parseAttrs(m[1]);
    const body = m[2];
    const modePhysicalMatch = body.match(/<Physical>([\s\S]*?)<\/Physical>/);
    const physical = modePhysicalMatch ? parsePhysicalBlock(modePhysicalMatch[1]) : rootPhysical;

    const modeChannels = [];
    const mchRe = /<Channel\s+([^>]*?)>([\s\S]*?)<\/Channel>/g;
    let mc;
    while ((mc = mchRe.exec(body)) !== null) {
      const ma = parseAttrs(mc[1]);
      const chName = decodeXml(mc[2].trim());
      const def = channelDefs.get(chName);
      if (!def) {
        throw new Error(`Channel "${chName}" referenced in mode "${modeAttrs.Name}" not found`);
      }
      modeChannels.push({
        number: Number(ma.Number),
        actsOn: ma.ActsOn !== undefined ? Number(ma.ActsOn) : null,
        ...def,
      });
    }
    modeChannels.sort((a, b) => a.number - b.number);

    const heads = [];
    const headRe = /<Head>([\s\S]*?)<\/Head>/g;
    let hm;
    while ((hm = headRe.exec(body)) !== null) {
      const chNums = [];
      const hchRe = /<Channel>(\d+)<\/Channel>/g;
      let hc;
      while ((hc = hchRe.exec(hm[1])) !== null) {
        chNums.push(Number(hc[1]));
      }
      heads.push(chNums);
    }

    modes.set(modeAttrs.Name, {
      name: modeAttrs.Name,
      physical,
      channels: modeChannels,
      heads,
    });
  }

  return { manufacturer, model, type, physical: rootPhysical, modes };
}

export function loadRigGroundTruth() {
  const fixtures = RIG_SPEC.map((spec) => {
    const absPath = path.join(QLC_FIXTURES_ROOT, spec.qxfRelPath);
    const xml = fs.readFileSync(absPath, 'utf8');
    const parsed = parseQxfXml(xml);
    const modeObj = parsed.modes.get(spec.mode);
    if (!modeObj) {
      throw new Error(`Mode "${spec.mode}" not found in ${absPath}`);
    }
    const channels = modeObj.channels.map((ch) => ({
      ...ch,
      channelIndex1: ch.number + 1,
      universe: spec.universe,
      dmxAddress: spec.address + ch.number,
      slot0: spec.address - 1 + ch.number,
    }));
    return {
      ...spec,
      absPath,
      manufacturer: parsed.manufacturer,
      model: parsed.model,
      type: parsed.type,
      physical: modeObj.physical,
      heads: modeObj.heads,
      channelCount: channels.length,
      endAddress: spec.address + channels.length - 1,
      channels,
    };
  });

  const usedSlots = new Map();
  for (const f of fixtures) {
    for (const ch of f.channels) {
      const key = `${ch.universe}:${ch.dmxAddress}`;
      if (usedSlots.has(key)) {
        throw new Error(`DMX overlap at ${key} between ${usedSlots.get(key)} and ${f.name}/${ch.name}`);
      }
      usedSlots.set(key, `${f.name}/${ch.name}`);
    }
  }

  return { fixtures, pixelRows: PIXEL_ROWS_SPEC };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const truth = loadRigGroundTruth();
  for (const f of truth.fixtures) {
    console.log(
      `${f.name} (${f.manufacturer} ${f.model} | ${f.mode}): U${f.universe}/${f.address}-${f.endAddress} (${f.channelCount} ch, ${f.heads.length} heads)`
    );
  }
  const totalU1 = truth.fixtures.reduce((acc, f) => acc + f.channelCount, 0);
  const totalPixels = truth.pixelRows.reduce((acc, r) => acc + r.pixels * r.channelsPerPixel, 0);
  console.log(`Total U1 channels: ${totalU1}, Pixel channels (U2-U5): ${totalPixels}, Grand total: ${totalU1 + totalPixels}`);
}
