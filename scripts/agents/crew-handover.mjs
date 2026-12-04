// Calculate a hand-over verdict and the files in a compaction proposal. No I/O.
export const byteLimit = 15_000;
const labels = ['State', 'Done', 'Next', 'Decisions', 'Read so you need not', 'Pitfalls', 'Not checked'];
const names = new Map(labels.map((label) => [label.toLowerCase(), label]));
names.set('read', 'Read so you need not');
names.set('pitfall', 'Pitfalls');

function sectionName(text) {
  const name = text.trim().replace(/^\d+[.)]\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1').replace(/:$/, '');
  return names.get(name.toLowerCase());
}

function cells(line = '') {
  const row = line.trim();
  const parts = row.split(/(?<!\\)(?:\\\\)*\|/);
  if (parts.length === 1) return null;
  if (parts[0] === '') parts.shift();
  if (parts.at(-1) === '') parts.pop();
  return parts.map((cell) => cell.trim());
}

function start(lines, index) {
  const line = lines[index].content;
  if (!line.trim()) return { kind: 'space' };
  const fence = /^ {0,3}(`{3,}|~{3,}).*$/.exec(line);
  if (fence) return { kind: 'fence', marker: fence[1] };
  if (/^ {0,3}<!--/.test(line)) return { kind: 'comment' };
  const atx = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
  if (atx) return { kind: 'heading', depth: atx[1].length, name: atx[2].replace(/\s+#+$/, '') };
  const bold = /^ {0,3}\*\*([^*]+)\*\*:?\s*$/.exec(line);
  if (bold) return { kind: 'bold', name: bold[1] };
  const header = cells(line);
  const separator = cells(lines[index + 1]?.content);
  if (header && separator?.length === header.length && separator.every((cell) => /^:?-{3,}:?$/.test(cell))) {
    return { kind: 'table', columns: header.length };
  }
  return { kind: 'text' };
}

function* blocks(text) {
  const lines = (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((raw) => ({ raw, content: raw.replace(/\r?\n$/, '') }));
  if (lines.length) lines[0].content = lines[0].content.replace(/^\ufeff/, '');
  for (let index = 0; index < lines.length;) {
    const first = index;
    const block = start(lines, index++);
    if (block.kind === 'fence') {
      const close = new RegExp(`^ {0,3}${block.marker[0]}{${block.marker.length},}\\s*$`);
      while (index < lines.length && !close.test(lines[index].content)) index++;
      block.closed = index < lines.length;
      if (block.closed) index++;
    } else if (block.kind === 'comment') {
      while (!lines[index - 1].content.includes('-->') && index < lines.length) index++;
    } else if (block.kind === 'table') {
      index++; // The separator follows the header.
      while (index < lines.length && cells(lines[index].content)) index++;
    } else if (block.kind === 'text') {
      while (index < lines.length && start(lines, index).kind === 'text') index++;
    }
    const rows = lines.slice(first, index);
    yield { ...block, rows, raw: rows.map((line) => line.raw).join('') };
  }
}

function meaningful(text) {
  return text.replace(/<!--[^]*?-->/g, '').trim().replace(/^[-–•|\s]+$/, '').length > 0;
}

export function sectionFindings(text) {
  const entries = new Map(labels.map((label) => [label, []]));
  let pending;
  function add(name, hasContent, depth) {
    const entry = { hasContent, depth };
    entries.get(name).push(entry);
    return entry;
  }
  for (const block of blocks(text)) {
    if (block.kind === 'heading' || block.kind === 'bold') {
      const name = sectionName(block.name);
      if (name) pending = add(name, false, block.depth ?? 6);
      else if (block.kind === 'heading' && pending && block.depth <= pending.depth) pending = undefined;
      else if (block.kind === 'bold' && pending) pending.hasContent = true;
    } else if (block.kind === 'table') {
      for (const row of block.rows.slice(2)) {
        const fields = cells(row.content);
        const name = block.columns === 2 && fields.length === 2 ? sectionName(fields[0]) : undefined;
        if (name) {
          add(name, meaningful(fields[1]));
          pending = undefined;
        } else if (pending && fields.some(meaningful)) {
          pending.hasContent = true;
        }
      }
    } else if (pending) {
      const content = block.kind === 'fence' && block.closed
        ? block.rows.slice(1, -1).map((row) => row.raw).join('')
        : block.kind === 'text' ? block.raw : '';
      if (meaningful(content)) pending.hasContent = true;
    }
  }
  const problems = [
    ['Missing', (sections) => sections.length === 0],
    ['Empty', (sections) => sections.some((section) => !section.hasContent)],
    ['Repeated', (sections) => sections.length > 1],
  ];
  return problems.flatMap(([description, matches]) => {
    const found = labels.filter((label) => matches(entries.get(label)));
    return found.length ? [`${description} sections: ${found.join(', ')}.`] : [];
  });
}

export function ticketStates(value) {
  if (!Array.isArray(value)) throw new Error('Expected ticket states as a JSON array.');
  const states = new Map();
  for (const entry of value) {
    const { number, state } = entry ?? {};
    if (!Number.isSafeInteger(number) || number < 1 || !['OPEN', 'CLOSED', 'MERGED'].includes(state)) {
      throw new Error('Invalid ticket state: use a positive ticket number and OPEN, CLOSED or MERGED.');
    }
    if (states.has(number)) throw new Error(`Duplicate ticket number: ${number}.`);
    states.set(number, state);
  }
  return states;
}

function splitHistory(text) {
  let boundary;
  const starts = [];
  let offset = 0;
  for (const block of blocks(text)) {
    if (block.kind === 'fence' && !block.closed) throw new Error('The planner hand-over has an unclosed fence.');
    if (block.kind === 'heading' && block.depth === 2) {
      if (/^Start here\b/i.test(block.name)) starts.push(offset);
      if (boundary === undefined && /^(?:Earlier|Older)\b/i.test(block.name)) {
        boundary = offset;
      }
    }
    offset += block.raw.length;
  }
  if (starts.length !== 1) throw new Error('The planner hand-over must have one level-2 Start here heading.');
  if (boundary !== undefined && boundary < starts[0]) throw new Error('An older planner block precedes Start here.');
  const active = boundary === undefined ? text : text.slice(0, boundary);
  if (Buffer.byteLength(active) >= byteLimit) throw new Error(`Keep the current planner hand-over under ${byteLimit} bytes.`);
  return { active, older: boundary === undefined ? undefined : text.slice(boundary) };
}

function trimLanes(text, states) {
  function closedOnly(content) {
    const refs = [...content.matchAll(/https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/([1-9]\d*)\b|(?<![\w/#])#([1-9]\d*)\b/gi)];
    return refs.length > 0 && refs.every(([, repository, linked, bare]) => {
      if (repository && repository.toLowerCase() !== 'abossard/bossylights') return false;
      return ['CLOSED', 'MERGED'].includes(states.get(Number(linked ?? bare)));
    });
  }
  let result = '';
  for (const block of blocks(text)) {
    if (block.kind === 'table') {
      const [header, separator, ...rows] = block.rows;
      // Keep a nonstandard table intact rather than guess how its rows attach to its header.
      if (rows.some((row) => cells(row.content).length !== block.columns)) result += block.raw;
      else {
        const retained = rows.filter((row) => !closedOnly(row.content));
        if (retained.length) result += header.raw + separator.raw + retained.map((row) => row.raw).join('');
      }
    } else if (block.kind === 'fence') {
      if (!block.closed) throw new Error('The lane map has an unclosed fence.');
      if (!closedOnly(block.raw)) result += block.raw;
    } else if (block.kind === 'text') {
      if (block.rows.some((row) => cells(row.content)) || !closedOnly(block.raw)) result += block.raw;
    } else {
      result += block.raw;
    }
  }
  return result;
}

function append(prior, extra) {
  if (extra === undefined) return prior;
  if (!prior) return extra;
  return prior + (prior.endsWith('\n') ? '\n' : '\n\n') + extra;
}

export function compactPlanning({ handover, lanes, olderHandovers, olderLanes, lanesHash }, states) {
  const { active, older } = splitHistory(handover);
  const trimmed = trimLanes(lanes, states);
  return {
    'HANDOVER.md': active,
    'lanes.md': trimmed,
    'archive/HANDOVER.md': append(olderHandovers, older),
    'archive/lanes.md': append(olderLanes, trimmed === lanes ? undefined :
      `<!-- Source lanes.md SHA-256: ${lanesHash} -->\n\n${lanes}`),
  };
}
