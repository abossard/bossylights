/** The first `most` differences of 2 runs, each as one line: the frames byte by byte, their times, the bytes to the LEDs, and the first answer that is not the same. An answer is [request, reply]: the form of the request can change. A part can have an `allowed` difference: in its frames the channel `channel` (from 0) goes from `was` to `now`, and it must occur. */
export function differences(old, now, most = 5) {
  const found = [];
  const partOf = (frame) => old.parts.findLast((each) => each.frame <= frame);
  const partAt = (frame) => partOf(frame)?.part;
  const nameOf = (channel) => `${1 + Math.floor(channel / 512)}/${1 + (channel % 512)}`;
  const occurred = new Set();
  if (old.frames.length !== now.frames.length) found.push(`${old.frames.length} frames of the old engine, ${now.frames.length} of the new one`);
  let count = 0;
  for (let n = 0; n < Math.min(old.frames.length, now.frames.length); n += 1) {
    if (old.times[n] !== now.times[n]) { count += 1; if (found.length < most) found.push(`frame ${n} (${partAt(n)}): time ${old.times[n]} ms, now ${now.times[n]} ms`); }
    if (old.frames[n].equals(now.frames[n])) continue;
    const { allowed } = partOf(n) ?? {};
    const isAllowed = (channel) => channel === allowed?.channel && old.frames[n][channel] === allowed.was && now.frames[n][channel] === allowed.now;
    if (allowed && isAllowed(allowed.channel)) occurred.add(allowed);
    const at = old.frames[n].findIndex((value, channel) => value !== now.frames[n][channel] && !isAllowed(channel));
    if (at < 0) continue;
    count += 1;
    if (found.length < most) found.push(`frame ${n} at ${old.times[n]} ms (${partAt(n)}): ${nameOf(at)} was ${old.frames[n][at]}, now ${now.frames[n][at]}`);
  }
  if (count > found.length) found.push(`${count} frames differ`);
  for (const { part, allowed } of old.parts) if (allowed && !occurred.has(allowed)) found.push(`${part}: ${nameOf(allowed.channel)} never went from ${allowed.was} to ${allowed.now}`);
  if (Buffer.compare(Buffer.from(old.leds), Buffer.from(now.leds)) !== 0) found.push("the LEDs differ");
  const odd = old.answers.findIndex(([, reply], n) => JSON.stringify(reply) !== JSON.stringify(now.answers[n]?.[1]));
  if (odd >= 0) found.push(`answer ${odd} differs: ${JSON.stringify(old.answers[odd])} now ${JSON.stringify(now.answers[odd])}`);
  return found;
}
