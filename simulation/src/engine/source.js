import { clampByte, splitWord } from "./channel.js";
import { evaluateMatrixEffect } from "./effects.js";

export function evaluateCurve(curve, absoluteBeat) {
  const knots = [...curve.knots].sort((a, b) => a.atBeat - b.atBeat);
  if (knots.length === 0) return null;
  const duration =
    curve.durationBeats ??
    Math.max(...knots.map((knot) => knot.atBeat), 0) + 1;
  const beat = positiveModulo(absoluteBeat, duration);
  const at = Math.max(
    0,
    knots.findLastIndex((knot) => knot.atBeat <= beat),
  );
  const knot = knots[at];
  if (knot.curve === "gap") return null;

  const next = knots[at + 1];
  if (knot.curve !== "linear" || !next) return clampToWord(knot.value);
  const distance = next.atBeat - knot.atBeat;
  if (distance <= 0) return clampToWord(next.value);
  const progress = Math.max(0, Math.min(1, (beat - knot.atBeat) / distance));
  return Math.round(knot.value + (next.value - knot.value) * progress);
}

export function evaluatePlan(plan, context) {
  switch (plan.kind) {
    case "step":
      return plan.values.map(({ channel, value, word }) => ({
        channel,
        value,
        ...(word ? { word } : {}),
      }));
    case "sequence":
      return plan.curves.flatMap((curve) => {
        const value = evaluateCurve(
          curve,
          context.beat - (context.startedBeat ?? 0),
        );
        if (
          curve.word !== true ||
          !Array.isArray(curve.channels) ||
          curve.channels.length !== 2
        ) {
          return [{ channel: curve.channel, value }];
        }
        const bytes = splitWord(value ?? 0);
        return [
          { channel: curve.channels[0], value: value === null ? null : bytes.coarse },
          { channel: curve.channels[1], value: value === null ? null : bytes.fine },
        ];
      });
    case "matrix":
      return matrixPlan({
        ...plan,
        beat: context.beat - (context.startedBeat ?? 0),
      });
    default:
      return [];
  }
}

export function matrixPlan(plan) {
  const {
    width,
    height = 1,
    startChannel,
    pattern = plan.effectKind ?? plan.effect?.kind,
    beat,
    speed = 1,
    color = [255, 255, 255],
  } = plan;
  if (
    ["wave", "stripes", "plasma", "sparkle"].includes(
      String(pattern).toLowerCase(),
    )
  ) {
    return evaluateMatrixEffect(plan, { beat });
  }
  const pixels = Math.max(1, Math.round(width)) * Math.max(1, Math.round(height));
  const activePixel = positiveModulo(Math.floor(beat * speed), pixels);
  const values = [];

  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const rgb =
      pattern === "chase"
        ? pixel === activePixel
          ? color
          : [0, 0, 0]
        : [0, 0, 0];

    const base = startChannel + pixel * 3;
    values.push(
      { channel: base, value: clampByte(rgb[0]) },
      { channel: base + 1, value: clampByte(rgb[1]) },
      { channel: base + 2, value: clampByte(rgb[2]) },
    );
  }
  return values;
}

function positiveModulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}

function clampToWord(value) {
  return Math.max(0, Math.min(65_535, Math.round(value)));
}
