// Read the selected mode from a local QLC+ fixture file. Nothing here depends on
// the DMX address or the renderer. Offsets, head membership and ActsOn are zero-based.
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decoded(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code) => {
    if (code[0] !== '#') return entities[code];
    return String.fromCodePoint(code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
  });
}

function elements(xml) {
  const document = { tag: '', attrs: {}, children: [], text: '' };
  const stack = [document];
  // QXF uses plain elements, quoted attributes, a namespace and an optional bare DOCTYPE.
  // There is no entity resolution, network access, or XML document type substitution.
  for (const [token] of xml.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[^>"']|"[^"]*"|'[^']*')+>|[^<]+/g)) {
    const parent = stack.at(-1);
    if (token.startsWith('<![CDATA[')) parent.text += token.slice(9, -3);
    else if (token.startsWith('<!--') || token.startsWith('<?') || /^<!DOCTYPE\s+FixtureDefinition\s*>$/.test(token)) continue;
    else if (token.startsWith('<!')) throw new Error('Unsupported QXF declaration');
    else if (token.startsWith('</')) {
      if (stack.length === 1 || parent.tag !== token.slice(2, -1).trim()) throw new Error('Unbalanced QXF element');
      stack.pop();
    } else if (token[0] === '<') {
      const tag = token.match(/^<([^\s/>]+)/)?.[1];
      if (!tag) throw new Error('Missing QXF element name');
      const attrs = Object.create(null);
      for (const m of token.matchAll(/([^\s="<>'/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1]] = decoded(m[2] ?? m[3]);
      const node = { tag, attrs, children: [], text: '' };
      parent.children.push(node);
      if (!token.endsWith('/>')) stack.push(node);
    } else parent.text += decoded(token);
  }
  if (stack.length !== 1 || document.children.length !== 1 || document.children[0].tag !== 'FixtureDefinition') {
    throw new Error('Expected a complete QLC+ FixtureDefinition');
  }
  return document.children[0];
}

const children = (node, tag) => node?.children.filter(child => child.tag === tag) ?? [];
const child = (node, tag) => children(node, tag)[0];
const value = (node, tag) => child(node, tag)?.text.trim() ?? '';

function integer(text, max, context) {
  if (!/^\d+$/.test(text) || Number(text) > max) throw new Error('Invalid ' + context + ' in QXF: ' + text);
  return Number(text);
}

function channelData(node) {
  const capabilities = children(node, 'Capability').map(cap => {
    const min = integer(cap.attrs.Min, 255, 'capability minimum');
    const max = integer(cap.attrs.Max, 255, 'capability maximum');
    if (min > max) throw new Error('Reversed QXF capability range');
    return { min, max, name: cap.text.trim(), preset: cap.attrs.Preset ?? '', res1: cap.attrs.Res1 ?? '', res2: cap.attrs.Res2 ?? '' };
  });
  return {
    name: node.attrs.Name, preset: node.attrs.Preset ?? '', group: value(node, 'Group'),
    colour: value(node, 'Colour'), byte: Number(child(node, 'Group')?.attrs.Byte ?? 0),
    defaultValue: Number(node.attrs.Default ?? 0), capabilities,
  };
}

function physicalData(common, override) {
  const number = (tag, attr) => Number(child(override, tag)?.attrs[attr] ?? child(common, tag)?.attrs[attr] ?? 0);
  return {
    panMax: number('Focus', 'PanMax'), tiltMax: number('Focus', 'TiltMax'),
    degreesMin: number('Lens', 'DegreesMin'), degreesMax: number('Lens', 'DegreesMax'),
    lumens: number('Bulb', 'Lumens'), colourTemperature: number('Bulb', 'ColourTemperature'),
    widthMm: number('Dimensions', 'Width'), heightMm: number('Dimensions', 'Height'),
    depthMm: number('Dimensions', 'Depth'), weightKg: number('Dimensions', 'Weight'),
  };
}

export function parseQxf(xml, modeName) {
  const root = elements(xml);
  const mode = children(root, 'Mode').find(m => m.attrs.Name === modeName);
  if (!mode) throw new Error('Unknown QXF mode "' + modeName + '" on ' + value(root, 'Model'));
  const definitions = new Map(children(root, 'Channel').map(c => [c.attrs.Name, c]));
  const layout = children(mode, 'Channel');
  const heads = children(mode, 'Head').map(h => children(h, 'Channel').map(c => integer(c.text.trim(), 511, 'head offset')));
  const channels = layout.map(c => {
    const offset = integer(c.attrs.Number, 511, 'channel offset');
    const definition = definitions.get(c.text.trim());
    if (!definition) throw new Error('Undefined QXF channel "' + c.text.trim() + '"');
    return { ...channelData(definition), offset, head: heads.findIndex(h => h.includes(offset)),
      actsOn: c.attrs.ActsOn === undefined ? null : integer(c.attrs.ActsOn, 511, 'ActsOn') };
  }).sort((a, b) => a.offset - b.offset);
  if (channels.some((c, index) => c.offset !== index)) throw new Error('Duplicate or missing QXF channel offset');
  return {
    manufacturer: value(root, 'Manufacturer'), model: value(root, 'Model'), type: value(root, 'Type'),
    mode: modeName, channels, heads, physical: physicalData(child(root, 'Physical'), child(mode, 'Physical')),
  };
}
