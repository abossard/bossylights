import { pairToWord } from "./channel.js";

const RANK_VALUE = Object.freeze({
  autopilot: 0,
  show: 1,
  manual: 2,
  rest: -1,
});

const RANK_NAME = Object.freeze({
  autopilot: "Autopilot",
  show: "Show",
  manual: "Manual",
  rest: "Rest",
});

export function getMixContext(state, channel, patch = {}) {
  const patchedRules = Array.isArray(patch.channels) ? patch.channels : [];
  const liveRules = Array.isArray(state?.project?.channels)
    ? state.project.channels
    : [];
  const patchedRule = patchedRules.find(
    (candidate) => candidate.channel === channel,
  );
  const liveRule = liveRules.find(
    (candidate) => candidate.channel === channel,
  );
  const rule = patchedRule || liveRule
    ? {
        ...patchedRule,
        ...liveRule,
        offset: patchedRule?.offset ?? liveRule?.offset,
        pixel: patchedRule?.pixel ?? liveRule?.pixel,
        fixture: patchedRule?.fixture ?? liveRule?.fixture,
        name: patchedRule?.name ?? liveRule?.name,
        type: patchedRule?.type ?? liveRule?.type,
      }
    : fallbackRule(channel);

  const patchPairs = Array.isArray(patch.pairs) ? patch.pairs : [];
  const livePairs = Array.isArray(state?.project?.pairs)
    ? state.project.pairs
    : [];
  const livePair = livePairs.find(
    (candidate) =>
      candidate.id === rule?.pair ||
      candidate.channels?.includes(channel),
  );
  const patchPair = patchPairs.find(
    (candidate) =>
      candidate.id === livePair?.id ||
      candidate.id === rule?.pair ||
      candidate.channels?.includes(channel),
  );
  const pair = livePair || patchPair
    ? { ...patchPair, ...livePair }
    : null;

  return {
    channel,
    pair,
    rule,
    policy: pair ?? rule,
    targetChannels: pair?.channels?.slice() ?? [channel],
  };
}

export function buildContributionRows(state, channel, patch = {}) {
  const frame = state?.frame ?? {};
  const winner = frame.winners?.[channel] ?? null;
  const context = getMixContext(state, channel, patch);
  const offers = Array.isArray(frame.offers) ? frame.offers : [];
  const rows = context.pair
    ? pairedRows(state, channel, offers, winner, context.pair)
    : singleRows(state, channel, offers, winner);

  if (!winner || winner.rank === "rest") {
    rows.push(restRow(winner, context));
  }

  const contributing = rows.filter(
    (row) => row.contributes && row.statusValue !== null && row.statusValue !== "gap",
  );

  return rows.map((row) => {
    if (row.status === "rest") {
      return {
        ...row,
        result: "Winning",
        reason: row.paired
          ? "No complete word; the paired rest value applies."
          : "No contributing offer; rest applies.",
      };
    }
    if (row.isWinning) {
      return {
        ...row,
        result: "Winning",
        reason: winningReason(row, winner, contributing, context),
      };
    }
    return {
      ...row,
      result: "Overridden",
      reason: overriddenReason(row, winner, context),
    };
  });
}

export function getAfterMixModifiers(state, channel, patch = {}) {
  const frame = state?.frame ?? {};
  const performance = state?.performance ?? {};
  const { pair, policy, targetChannels } = getMixContext(
    state,
    channel,
    patch,
  );
  const follows = Array.isArray(policy.follows) ? policy.follows : [];
  const jump = policy.jump === true;
  const modifiers = [];

  if (
    follows.includes("master") &&
    Number.isFinite(Number(performance.master)) &&
    (jump ? Number(performance.master) === 0 : Number(performance.master) !== 255)
  ) {
    const level = Number(performance.master);
    modifiers.push({
      id: "master",
      name: "Master",
      detail: jump
        ? "0 reaches dark"
        : `${level} / 255`,
    });
  }

  for (const modifier of performance.modifiers ?? []) {
    const level = Number(modifier.level);
    if (
      follows.includes(modifier.id) &&
      (jump ? level === 0 : level !== 255)
    ) {
      modifiers.push({
        id: modifier.id,
        name: modifier.name ?? humanize(modifier.id),
        detail: jump ? "0 reaches dark" : `${level} / 255`,
      });
    }
  }

  const identifyChannels = performance.identify?.channels ?? [];
  if (
    performance.identify?.active &&
    targetChannels.some((candidate) => identifyChannels.includes(candidate))
  ) {
    modifiers.push({
      id: "identify",
      name: "Identify",
      detail: "full output",
    });
  }

  if (frame.blackout === true && follows.includes("blackout")) {
    modifiers.push({
      id: "blackout",
      name: "Blackout",
      detail: `dark ${policy.dark ?? 0}`,
    });
  }

  return modifiers.map((modifier) => ({
    ...modifier,
    paired: pair !== null,
  }));
}

export function replaceLookChannelValue(look, channel, nextValue) {
  if (look?.plan?.kind !== "step") return [];
  const value = clampByte(nextValue);
  let replaced = false;
  const values = (look.plan.values ?? []).map((entry) => {
    if (entry.channel !== channel) return { ...entry };
    replaced = true;
    return { ...entry, value };
  });
  if (!replaced) values.push({ channel, value });
  return values;
}

export function removeLookChannelTarget(look, channel) {
  if (look?.plan?.kind !== "step") return [];
  return (look.plan.values ?? [])
    .filter((entry) => entry.channel !== channel)
    .map((entry) => ({ ...entry }));
}

export function findCurvePeak(look, targetChannels) {
  if (look?.plan?.kind !== "sequence") return null;
  const targets = new Set(
    (Array.isArray(targetChannels) ? targetChannels : [targetChannels]).filter(
      Number.isInteger,
    ),
  );

  for (let curveIndex = 0; curveIndex < look.plan.curves.length; curveIndex += 1) {
    const curve = look.plan.curves[curveIndex];
    const channels = Array.isArray(curve.channels)
      ? curve.channels
      : [curve.channel];
    if (!channels.some((candidate) => targets.has(candidate))) continue;

    const knots = curve.knots ?? [];
    let knotIndex = stableAuthoredPeakIndex(curve);
    if (knotIndex < 0) {
      let peak = -Infinity;
      for (let index = 0; index < knots.length; index += 1) {
        const knot = knots[index];
        if (knot.curve === "gap" || !Number.isFinite(knot.value)) continue;
        if (knot.value > peak) {
          peak = knot.value;
          knotIndex = index;
        }
      }
    }
    const knot = knots[knotIndex];
    if (
      knotIndex >= 0 &&
      knot?.curve !== "gap" &&
      Number.isFinite(knot?.value)
    ) {
      return {
        curve,
        curveIndex,
        knot,
        knotIndex,
      };
    }
  }
  return null;
}

function stableAuthoredPeakIndex(curve) {
  const knots = curve.knots ?? [];
  if (knots.length < 3) return -1;
  const namedPeak = String(curve.name ?? "")
    .toLowerCase()
    .includes("peak");
  if (curve.word === true && (namedPeak || knots.length === 3)) {
    const first = Number(knots[0]?.atBeat);
    const last = Number(knots.at(-1)?.atBeat);
    const midpoint = (first + last) / 2;
    if (Number.isFinite(midpoint)) {
      return knots.reduce((nearest, knot, index) => {
        if (index === 0 || index === knots.length - 1) return nearest;
        if (nearest < 0) return index;
        return Math.abs(Number(knot.atBeat) - midpoint) <
          Math.abs(Number(knots[nearest].atBeat) - midpoint)
          ? index
          : nearest;
      }, -1);
    }
  }
  return -1;
}

function singleRows(state, channel, offers, winner) {
  const exactWinner = offers.includes(winner);
  return offers
    .filter((offer) => offer.channel === channel)
    .map((offer) => {
      const isWinning = exactWinner
        ? winner === offer
        : sameOffer(winner, offer);
      return baseRow(state, offer, {
        contributes: offer.value !== null && offer.value !== undefined,
        isWinning,
        offeredValue: offer.value,
      });
    });
}

function pairedRows(state, channel, offers, winner, pair) {
  const [coarse, fine] = pair.channels;
  const relevant = offers.filter(
    (offer) =>
      (offer.channel === coarse || offer.channel === fine) &&
      (offer.rawHold || offer.channel === channel),
  );
  const groups = [];
  const groupByKey = new Map();
  const exactWinner = offers.includes(winner);

  for (const offer of relevant) {
    if (offer.rawHold) {
      if (offer.channel !== channel) continue;
      groups.push({
        key: `raw:${offer.offerKey ?? offer.source}:${groups.length}`,
        offers: [offer],
        raw: true,
      });
      continue;
    }
    const sourceKey = `${offer.offerKey ?? offer.source}:${offer.rank}`;
    let group = groupByKey.get(sourceKey);
    if (!group) {
      group = {
        key: sourceKey,
        offers: offers.filter(
          (candidate) =>
            !candidate.rawHold &&
            (candidate.channel === coarse || candidate.channel === fine) &&
            `${candidate.offerKey ?? candidate.source}:${candidate.rank}` ===
              sourceKey,
        ),
        raw: false,
      };
      groupByKey.set(sourceKey, group);
      groups.push(group);
    }
  }

  return groups.flatMap((group) => {
    const selected = group.offers.find(
      (offer) => offer.channel === channel,
    );
    if (!selected) return [];

    const coarseOffer = group.offers.find(
      (offer) => offer.channel === coarse,
    );
    const fineOffer = group.offers.find((offer) => offer.channel === fine);
    const complete =
      !group.raw &&
      coarseOffer?.value !== null &&
      coarseOffer?.value !== undefined &&
      fineOffer?.value !== null &&
      fineOffer?.value !== undefined;
    const wordValue = complete
      ? pairToWord(coarseOffer.value, fineOffer.value)
      : null;
    const isWinning = group.raw
      ? exactWinner
        ? winner === selected
        : sameOffer(winner, selected)
      : complete &&
        winner?.channel === pair.id &&
        sameSource(winner, selected);

    return [
      baseRow(state, selected, {
        contributes: group.raw || complete,
        isWinning,
        offeredValue: selected.value,
        paired: true,
        rawHold: group.raw,
        wordValue,
      }),
    ];
  });
}

function baseRow(state, offer, details) {
  const look = (state?.project?.looks ?? []).find(
    (candidate) => candidate.id === offer.look,
  );
  const play = (state?.performance?.plays ?? []).find(
    (candidate) => candidate.id === offer.source,
  );
  const cue = (state?.project?.cues ?? []).find(
    (candidate) => candidate.id === play?.cueId,
  );
  const cueLookName = cue &&
    look?.name?.toLowerCase() === `${cue.name} Base`.toLowerCase()
    ? cue.name
    : null;
  return {
    id: `${offer.offerKey ?? offer.source}:${offer.rank}:${offer.channel}:${details.rawHold ? "raw" : "offer"}`,
    lookId: look?.id ?? offer.look ?? null,
    name: cueLookName ?? look?.name ??
      (details.rawHold ? humanize(offer.source) : humanize(offer.source)),
    kind: look?.kind ?? (details.rawHold ? "manual hold" : "offer"),
    rank: Object.hasOwn(RANK_NAME, offer.rank) ? offer.rank : "manual",
    offer,
    status: "offer",
    statusValue: offer.value,
    ...details,
  };
}

function restRow(winner, context) {
  return {
    id: "rest",
    lookId: null,
    name: "Rest",
    kind: "rest",
    rank: "rest",
    offer: winner ?? null,
    offeredValue: winner?.value ?? context.rule.rest ?? context.pair?.rest ?? 0,
    contributes: true,
    isWinning: true,
    status: "rest",
    statusValue: 0,
    paired: Boolean(context.pair),
    wordValue: null,
    rawHold: false,
  };
}

function winningReason(row, winner, contributing, context) {
  if (row.rawHold) return "Latest raw hold replaces this byte.";
  if (!row.contributes) return "The sampled frame marks this as the winner.";
  const opponents = contributing.filter(
    (candidate) => candidate !== row && candidate.rank === row.rank,
  );
  if (opponents.length > 0) {
    return tieReason(context.policy, opponents, winner);
  }
  if (contributing.length > 1) {
    return `${rankName(row.rank)} wins its priority rank.`;
  }
  return row.paired
    ? "Only complete paired word."
    : `Only contributing ${row.rank} offer.`;
}

function overriddenReason(row, winner, context) {
  if (row.offeredValue === null || row.offeredValue === undefined) {
    return row.paired
      ? "Gap; no complete paired word."
      : "Gap; this frame offers no value.";
  }
  if (row.paired && !row.contributes && !row.rawHold) {
    return "Paired word is incomplete; no contribution.";
  }
  if (winner?.rawHold) {
    return row.rawHold
      ? "A newer raw hold replaces this byte."
      : "Raw hold replaces this byte after pairing.";
  }
  if (!winner || winner.rank === "rest") {
    return "The sampled frame uses rest instead.";
  }
  const winnerRank = RANK_VALUE[winner.rank] ?? -1;
  const rowRank = RANK_VALUE[row.rank] ?? -1;
  if (winnerRank > rowRank) {
    return `${rankName(winner.rank)} outranks ${row.rank}.`;
  }
  if (winnerRank < rowRank) {
    return "The sampled frame selected another source.";
  }
  return tieReason(context.policy, [row], winner);
}

function tieReason(policy, opponents, winner) {
  if ((policy?.tie ?? "latest") === "highest") {
    const dark = Number(policy?.dark) || 0;
    const winnerDistance = Math.abs(winner.value - dark);
    const equalDistance = opponents.filter((candidate) => {
      const value = candidate.paired ? candidate.wordValue : candidate.offeredValue;
      return Number.isFinite(value) && Math.abs(value - dark) === winnerDistance;
    });
    if (equalDistance.length === 0) {
      return "Same rank; greatest distance from dark wins.";
    }
    return equalDistance.some((candidate) => candidate.offer.startedAt === winner.startedAt)
      ? "Equal distance and start; first collected offer wins."
      : "Equal distance; latest start wins.";
  }
  return opponents.some((candidate) => candidate.offer.startedAt === winner.startedAt)
    ? "Same rank and start; first collected offer wins."
    : "Same rank; latest start wins.";
}

function sameOffer(winner, offer) {
  if (!winner || !offer) return false;
  if (winner === offer) return true;
  return (
    winner.channel === offer.channel &&
    sameSource(winner, offer) &&
    winner.value === offer.value
  );
}

function sameSource(winner, offer) {
  return (
    winner?.source === offer?.source &&
    (winner?.offerKey ?? winner?.source) ===
      (offer?.offerKey ?? offer?.source) &&
    winner?.rank === offer?.rank &&
    winner?.startedAt === offer?.startedAt
  );
}

function fallbackRule(channel) {
  return {
    channel,
    rest: 0,
    dark: 0,
    tie: "latest",
    jump: false,
    follows: [],
    pair: null,
  };
}

function rankName(rank) {
  return RANK_NAME[rank] ?? humanize(rank);
}

function humanize(value) {
  return String(value ?? "Offer")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
}
