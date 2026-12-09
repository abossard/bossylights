export function connectDmx(onStatus, onLaser = () => {}, onLaserScene = () => {}) {
  const sources = new Map();
  let socket,
    selected = null,
    newest = null,
    status = 'Connecting',
    retry = 300;
  function open() {
    socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/dmx',
    );
    socket.onopen = () => {
      // Each connection starts a fresh replay, even after the relay restarts empty.
      sources.clear();
      newest = null;
      status = 'Listening';
      retry = 300;
      onLaserScene('auto');
      onStatus();
    };
    socket.onmessage = (event) => {
      const frame = JSON.parse(event.data);
      if (frame.type === 'laser-scene') {
        onLaserScene(frame.scene ?? 'auto');
        return;
      }
      if (frame.type === 'laser') {
        onLaser(frame.source, frame);
        return;
      }
      if (frame.type !== 'frame') return;
      const now = performance.now();
      let source = sources.get(frame.source);
      if (!source) {
        source = { name: frame.source, frames: new Map(), versions: new Map(), count: 0, last: now };
        sources.set(frame.source, source);
      }
      newest = frame.source;
      source.last = now;
      source.count++;
      source.frames.set(frame.universe, Uint8Array.from(frame.data));
      source.versions.set(frame.universe, source.count);
    };
    socket.onclose = () => {
      status = 'Reconnecting';
      onStatus();
      setTimeout(open, retry);
      retry = Math.min(5000, retry * 2);
    };
  }
  open();
  return {
    sources,
    get current() {
      return sources.get(selected ?? newest);
    },
    get status() {
      return status;
    },
    get selected() {
      return selected;
    },
    select(name) {
      selected = name || null;
      onStatus();
    },
    playLaserScene(scene) {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: 'laser-scene', scene }));
    },
  };
}
