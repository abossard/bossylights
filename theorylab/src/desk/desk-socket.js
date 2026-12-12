// Runs in a desk page before its own script. The desk's WebSocket to the rig relay
// becomes a postMessage to the Lab that holds the page.
(() => {
  class DeskSocket extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    constructor(url) {
      super();
      this.url = String(url);
      this.readyState = DeskSocket.CONNECTING;
      this.bufferedAmount = 0;
      setTimeout(() => {
        if (this.readyState !== DeskSocket.CONNECTING) return;
        this.readyState = DeskSocket.OPEN;
        this.#emit(new Event("open"));
      });
    }
    send(text) {
      if (this.readyState !== DeskSocket.OPEN) return;
      const frame = JSON.parse(text);
      if (frame.type === "frame") window.parent.postMessage({ bossylightsFrame: frame }, location.origin === "null" ? "*" : location.origin);
    }
    close() {
      if (this.readyState === DeskSocket.CLOSED) return;
      this.readyState = DeskSocket.CLOSED;
      this.#emit(new CloseEvent("close", { code: 1000, wasClean: true }));
    }
    #emit(event) {
      this["on" + event.type]?.(event);
      this.dispatchEvent(event);
    }
  }
  window.WebSocket = DeskSocket;
})();
