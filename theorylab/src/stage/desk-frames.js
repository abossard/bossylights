// A desk page sends the rig relay's JSON frame by postMessage: {type: "frame", source, universe, data}.
export function validFrame(frame) {
  return (
    frame?.type === "frame" &&
    typeof frame.source === "string" &&
    frame.source !== "" &&
    Number.isInteger(frame.universe) &&
    frame.universe >= 1 &&
    frame.universe <= 512 &&
    Array.isArray(frame.data) &&
    frame.data.length === 512 &&
    frame.data.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
  );
}

export function listenToDesks(onFrame) {
  const sources = new Map();
  function receive(event) {
    // Only a desk page that this Lab holds: in a sandbox the origin is "null" on both sides.
    if (event.origin !== window.location.origin) return;
    if (![...document.querySelectorAll("iframe.desk-frame")].some((frame) => frame.contentWindow === event.source)) return;
    const frame = event.data?.bossylightsFrame;
    if (!validFrame(frame)) return;
    if (!sources.has(frame.source)) sources.set(frame.source, new Map());
    const universes = sources.get(frame.source);
    universes.set(frame.universe, Uint8Array.from(frame.data));
    onFrame(frame.source, universes);
  }
  window.addEventListener("message", receive);
  return () => window.removeEventListener("message", receive);
}
