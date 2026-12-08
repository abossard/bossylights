import {
  applyModifiers,
  pairToWord,
  selectOffer,
  splitWord,
} from "./channel.js";
import { evaluatePlan } from "./source.js";

export function computeFrame(state) {
  const rawOffers = collectOffers(state);
  const byChannel = group(rawOffers, (offer) => offer.channel);
  const values = {};
  const winners = {};
  const channels = new Map(
    (state.project.channels ?? []).map((channel) => [
      channel.channel,
      channel,
    ]),
  );
  const pairedChannels = new Set();

  for (const pair of state.project.pairs ?? []) {
    const [coarse, fine] = pair.channels;
    pairedChannels.add(coarse);
    pairedChannels.add(fine);

    const rawHolds = (state.performance.manualOffers ?? []).filter(
      (offer) => pair.channels.includes(offer.channel),
    );
    const wordOffers = pairOffers(
      rawOffers.filter((offer) => !offer.rawHold),
      pair,
    );
    const winner = selectOffer(
      wordOffers,
      pair.tie ?? "latest",
      pair.dark ?? 0,
    );
    const rest = pair.rest ?? pairToWord(
      channels.get(coarse)?.rest ?? 0,
      channels.get(fine)?.rest ?? 0,
    );
    const mixedBytes = splitWord(winner?.value ?? rest);
    const coarseHold = latestRawHold(rawHolds, coarse);
    const fineHold = latestRawHold(rawHolds, fine);
    if (coarseHold) mixedBytes.coarse = coarseHold.value;
    if (fineHold) mixedBytes.fine = fineHold.value;
    const value = pairToWord(mixedBytes.coarse, mixedBytes.fine);
    const modified = modifyValue(
      value,
      pair.dark ?? 0,
      pair,
      state.performance,
      65_535,
    );
    const bytes = splitWord(modified);
    values[coarse] = bytes.coarse;
    values[fine] = bytes.fine;
    winners[coarse] =
      coarseHold ??
      winner ??
      restOffer(coarse, splitWord(rest).coarse, "rest pair");
    winners[fine] =
      fineHold ??
      winner ??
      restOffer(fine, splitWord(rest).fine, "rest pair");
  }

  const allChannels = new Set([
    ...channels.keys(),
    ...byChannel.keys(),
    ...((state.performance.identify?.channels ?? [])),
  ]);
  for (const channelNumber of allChannels) {
    if (pairedChannels.has(channelNumber)) continue;
    // A channel that no light uses follows Blackout only. Under Blackout, a raw hold on it goes dark.
    const rule = channels.get(channelNumber) ?? {
      channel: channelNumber,
      rest: 0,
      dark: 0,
      tie: "latest",
      jump: false,
      follows: ["blackout"],
    };
    const winner = selectOffer(
      byChannel.get(channelNumber) ?? [],
      rule.tie,
      rule.dark,
    );
    const value = winner?.value ?? rule.rest;
    values[channelNumber] = modifyValue(
      value,
      rule.dark,
      rule,
      state.performance,
      255,
    );
    winners[channelNumber] =
      winner ?? restOffer(channelNumber, rule.rest, "rest");
  }

  return {
    values,
    winners,
    offers: rawOffers,
    blackout: blackoutIsActive(state.performance.blackout),
  };
}

export function collectOffers(state) {
  const lookById = new Map(
    (state.project.looks ?? []).map((look) => [look.id, look]),
  );
  const offers = [];

  for (const play of state.performance.plays ?? []) {
    if (
      play.launchBeat !== undefined &&
      state.performance.beat < play.launchBeat
    ) {
      continue;
    }
    const look = lookById.get(play.lookId);
    if (!look) continue;
    const sampledBeat =
      play.state === "kept"
        ? (play.frozenBeat ?? state.performance.beat)
        : state.performance.beat;
    for (const value of evaluatePlan(look.plan, {
      beat: sampledBeat,
      timeMs: state.performance.timeMs ?? 0,
      startedBeat: play.startedBeat,
    })) {
      offers.push({
        ...value,
        offerKey: play.id,
        rank: play.rank,
        startedAt: play.startedAt,
        source: play.id,
        look: look.id,
      });
    }
  }

  for (const offer of state.performance.manualOffers ?? []) {
    offers.push({
      ...offer,
      offerKey: offer.source,
      rawHold: true,
    });
  }

  return offers;
}

function latestRawHold(offers, channel) {
  return offers
    .filter((offer) => offer.channel === channel)
    .reduce(
      (latest, offer) =>
        !latest || offer.startedAt >= latest.startedAt ? offer : latest,
      null,
    );
}

function pairOffers(rawOffers, pair) {
  const [coarse, fine] = pair.channels;
  const bySource = group(
    rawOffers.filter(
      (offer) => offer.channel === coarse || offer.channel === fine,
    ),
    (offer) => `${offer.offerKey}:${offer.rank}`,
  );
  const offers = [];
  for (const sourceOffers of bySource.values()) {
    const coarseOffer = sourceOffers.find((offer) => offer.channel === coarse);
    const fineOffer = sourceOffers.find((offer) => offer.channel === fine);
    if (!coarseOffer || !fineOffer) {
      offers.push(...sourceOffers);
      continue;
    }
    if (coarseOffer.value === null || fineOffer.value === null) {
      offers.push(...sourceOffers);
      continue;
    }
    offers.push({
      ...coarseOffer,
      channel: pair.id,
      value: pairToWord(coarseOffer.value, fineOffer.value),
    });
  }
  return offers.filter(
    (offer) =>
      offer.channel === pair.id ||
      (offer.channel !== coarse && offer.channel !== fine),
  );
}

function modifyValue(value, dark, rule, performance, maximum) {
  const levels = modifierLevels(rule.follows ?? [], performance);
  let result = applyModifiers(value, dark, levels, rule.jump);
  if (
    performance.identify?.active &&
    identifyMatches(rule, performance.identify.channels ?? [])
  ) {
    result = maximum;
  }
  if (
    blackoutIsActive(performance.blackout) &&
    (rule.follows ?? []).includes("blackout")
  ) {
    result = dark;
  }
  return Math.max(0, Math.min(maximum, Math.round(result)));
}

function modifierLevels(follows, performance) {
  const levels = [];
  if (follows.includes("master")) levels.push(performance.master ?? 255);
  for (const modifier of performance.modifiers ?? []) {
    if (follows.includes(modifier.id)) levels.push(modifier.level);
  }
  return levels;
}

function identifyMatches(rule, channels) {
  if (channels.includes(rule.channel)) return true;
  return (rule.channels ?? []).some((channel) => channels.includes(channel));
}

function blackoutIsActive(blackout = {}) {
  return blackout.latched === true || (blackout.holders?.length ?? 0) > 0;
}

function restOffer(channel, value, source) {
  return {
    channel,
    value,
    source,
    rank: "rest",
    startedAt: 0,
  };
}

function group(items, keyOf) {
  const result = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const values = result.get(key) ?? [];
    values.push(item);
    result.set(key, values);
  }
  return result;
}
