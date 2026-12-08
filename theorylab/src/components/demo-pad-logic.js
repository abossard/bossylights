export const PAD_HYBRID_THRESHOLD_MS = 350;

export function padReleaseCommand(mode, elapsedMs, playId) {
  if (mode === "toggle") return null;
  if (mode === "hybrid" && Math.max(0, elapsedMs) < PAD_HYBRID_THRESHOLD_MS) {
    return { type: "KeepFlash", playId };
  }
  return { type: "EndFlash", playId };
}

export function padCancelCommand(play) {
  if (!play) return null;
  return play.flash
    ? { type: "EndFlash", playId: play.id }
    : { type: "StopLook", playId: play.id };
}

export function padPointerGestureMatches(interaction, kind, pointerId) {
  return (
    interaction?.kind === kind &&
    interaction.token === pointerId
  );
}

export function padStatus(play) {
  if (!play) return "Ready";
  if (play.state === "waiting" || play.state === "queued") return "Queued";
  return play.flash ? "Held" : "Latched";
}

