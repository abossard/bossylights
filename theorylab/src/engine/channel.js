const RANK = Object.freeze({
  autopilot: 0,
  show: 1,
  manual: 2,
});

export function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
}

export function pairToWord(coarse, fine) {
  return (clampByte(coarse) << 8) | clampByte(fine);
}

export function splitWord(word) {
  const value = Math.max(0, Math.min(65_535, Math.round(Number(word) || 0)));
  return {
    coarse: value >>> 8,
    fine: value & 0xff,
  };
}

/**
 * Scale one byte or paired word toward dark. The modifiers multiply first so
 * the result is rounded once, exactly as the channel theory requires.
 */
export function applyModifiers(value, dark, levels, jump = false) {
  const normalizedDark = Number(dark) || 0;
  const modifiers = levels.map(clampByte);
  if (modifiers.length === 0) return Math.round(value);
  if (jump) return modifiers.every((level) => level > 0) ? value : dark;
  if (modifiers.some((level) => level === 0)) return normalizedDark;

  const range = value - normalizedDark;
  let scale = 1;
  for (const level of modifiers) scale *= level / 255;
  const distance = range * scale;
  return normalizedDark + Math.sign(distance) * Math.floor(Math.abs(distance) + 0.5);
}

/**
 * Pick one offer for one channel. A null value is a gap, not an offer.
 */
export function selectOffer(offers, tieBreaker = "latest", dark = 0) {
  const candidates = offers.filter(
    (offer) =>
      offer &&
      offer.value !== null &&
      offer.value !== undefined &&
      Object.hasOwn(RANK, offer.rank),
  );
  return (
    candidates.reduce((winner, candidate) => {
      if (!winner) return candidate;

      const rank = RANK[candidate.rank] - RANK[winner.rank];
      if (rank !== 0) return rank > 0 ? candidate : winner;

      const score =
        tieBreaker === "highest"
          ? Math.abs(candidate.value - dark) - Math.abs(winner.value - dark)
          : candidate.startedAt - winner.startedAt;
      if (score !== 0) return score > 0 ? candidate : winner;
      return candidate.startedAt > winner.startedAt ? candidate : winner;
    }, null) ?? null
  );
}
