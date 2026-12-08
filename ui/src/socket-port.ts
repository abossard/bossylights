// The Rust engine behind the port: its WebSocket, as the desktop shell runs it.
import type { OpenPort } from "./port";

/** A port to the engine at `url`. */
export function socketPort(url: URL): OpenPort {
  return (events) => {
    const socket = new WebSocket(url);
    socket.onopen = () => events.opened();
    socket.onclose = () => events.lost();
    socket.onmessage = (message: MessageEvent<string>) => events.reply(message.data);
    return {
      send: (request) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(request));
      },
      close: () => {
        socket.onopen = socket.onclose = socket.onmessage = null;
        socket.close();
      },
    };
  };
}
