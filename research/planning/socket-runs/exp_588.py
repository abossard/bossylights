"""Experiment for #588: idle raw TCP connections against an engine with 256 descriptors.

usage: python3 -I exp_588.py <port> <engine pid> <temp folder>
"""

import base64
import json
import os
import resource
import socket
import struct
import subprocess
import sys
import time

PORT, PID, TEMP = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
resource.setrlimit(resource.RLIMIT_NOFILE, (8192, 8192))


def log(*parts):
    print(time.strftime("%H:%M:%S"), *parts, flush=True)


def fds():
    """Numeric descriptors that the engine holds, and all lsof lines."""
    out = subprocess.run(["lsof", "-n", "-P", "-p", str(PID)], capture_output=True, text=True).stdout
    lines = out.splitlines()[1:]
    numeric = [l for l in lines if l.split()[3][:1].isdigit()]
    return len(numeric), len(lines)


def cpu():
    out = subprocess.run(["ps", "-o", "%cpu=,time=", "-p", str(PID)], capture_output=True, text=True).stdout
    return out.strip()


def cpu_seconds():
    t = subprocess.run(["ps", "-o", "time=", "-p", str(PID)], capture_output=True, text=True).stdout.strip()
    m, s = t.split(":")
    return int(m) * 60 + float(s)


class Ws:
    def __init__(self, timeout=5):
        self.s = socket.create_connection(("127.0.0.1", PORT), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(
            (
                f"GET /api HTTP/1.1\r\nHost: 127.0.0.1:{PORT}\r\nUpgrade: websocket\r\n"
                f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
            ).encode()
        )
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.s.recv(4096)
            if not chunk:
                raise ConnectionError(f"closed during handshake: {head!r}")
            head += chunk
        self.status, _, self.buf = head.partition(b"\r\n\r\n")
        self.status = self.status.split(b"\r\n")[0].decode()
        if " 101 " not in self.status:
            raise ConnectionError(self.status)

    def send(self, value):
        data = json.dumps(value).encode()
        mask = os.urandom(4)
        n = len(data)
        head = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack(">H", n))
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def _need(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(65536)
            if not chunk:
                raise ConnectionError("closed")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv(self):
        while True:
            b0, b1 = self._need(2)
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._need(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._need(8))[0]
            data = self._need(n)
            if b0 & 0x0F == 0x8:
                raise ConnectionError("close frame")
            if b0 & 0x0F == 0x1:
                reply = json.loads(data)
                if isinstance(reply, dict) and ("Changed" in reply or "Health" in reply):
                    continue
                return reply

    def ask(self, value):
        self.send(value)
        return self.recv()


def command(ws, cmd):
    return ws.ask({"Send": {"command": cmd}})


def ddp(output):
    return {"SetOutput": {"output": output, "kind": {"Ddp": {"address": "127.0.0.1:4048", "color": "Rgb"}},
                          "universes": {"first": 1, "count": 1}, "rate": None}}


def usb(output):
    return {"SetOutput": {"output": output, "kind": {"DmxUsbPro": {"adapter": 9}},
                          "universes": {"first": 1, "count": 1}, "rate": None}}


def try_ws(label):
    start = time.time()
    try:
        ws = Ws(timeout=10)
        log(f"{label}: WebSocket connected ({ws.status}) after {time.time() - start:.2f} s")
        return ws
    except Exception as error:
        log(f"{label}: WebSocket failed after {time.time() - start:.2f} s: {error!r}")
        return None


log("rest: numeric fds, lsof lines =", fds(), "cpu", cpu())
desk = Ws()
log("before flood: SaveShowAs", desk.ask({"SaveShowAs": {"path": f"{TEMP}/before.bossylights"}}))
log("before flood: SetOutput DDP 1", command(desk, ddp(1)))
log("before flood: SetOutput DmxUsbPro adapter 9 as 2", command(desk, usb(2)))
log("after client and outputs: fds", fds())
c0, t0 = cpu_seconds(), time.time()
time.sleep(10)
log(f"CPU over 10 s before flood: {100 * (cpu_seconds() - c0) / (time.time() - t0):.1f} %")
log("picture keys", list(desk.ask("Query")["Picture"].keys())); log("before flood: outputs in Query", json.dumps(desk.ask("Query")["Picture"].get("outputs"))[:1500])
idle = [socket.create_connection(("127.0.0.1", PORT)) for _ in range(5)]
time.sleep(1)
log("5 idle raw connections, fds", fds())
time.sleep(45)
closed_idle = 0
for s in idle:
    s.setblocking(False)
    try:
        if s.recv(1, socket.MSG_PEEK) == b"":
            closed_idle += 1
    except BlockingIOError:
        pass
    except Exception:
        closed_idle += 1
log(f"free fds, after 45 s idle: {closed_idle} of 5 raw connections closed by the engine; fds", fds())
for s in idle:
    s.close()

raw = []
full_at = None
while True:
    s = socket.socket()
    s.settimeout(2)
    try:
        s.connect(("127.0.0.1", PORT))
    except Exception as error:
        log(f"raw connect {len(raw) + 1} failed: {error!r}")
        break
    raw.append(s)
    if len(raw) % 10 == 0 or (full_at is not None):
        time.sleep(0.2)
        numeric, _ = fds()
        if full_at is None and numeric >= 250:
            log(f"raw {len(raw)}: engine numeric fds {numeric}")
        if full_at is None and numeric >= 256:
            full_at = len(raw)
            log(f"engine reached 256 fds after {full_at} raw connections")
        if full_at is not None and len(raw) >= full_at + 20:
            break
    if len(raw) > 2000:
        break
time.sleep(1)
log("after flood: raw connections open", len(raw), "fds", fds())
log("netstat listen queue:",
    [l for l in subprocess.run(["netstat", "-Lan", "-p", "tcp"], capture_output=True, text=True).stdout.splitlines()
     if l.rstrip().endswith(f".{PORT}")])

# 4. CPU over 10 s
c0, t0 = cpu_seconds(), time.time()
time.sleep(10)
log(f"CPU over 10 s: {100 * (cpu_seconds() - c0) / (time.time() - t0):.1f} % (ps now: {cpu()})")

# 2 and 3 from the client that connected before
try:
    log("full: SaveShowAs", desk.ask({"SaveShowAs": {"path": f"{TEMP}/during.bossylights"}}))
    log("full: SetOutput DDP 3", command(desk, ddp(3)))
    log("full: SetOutput DmxUsbPro adapter 9 as 4", command(desk, usb(4)))
    picture = desk.ask("Query")["Picture"]
    log("full: Query show field", picture.get("show"))
    log("full: outputs in Query", json.dumps(picture.get("outputs"))[:3000])
except Exception as error:
    log("full: desk client error", repr(error))

# 1. a new WebSocket client
w = try_ws("full: new client")
for k in (1, 5, 30):
    for s in raw[:k]:
        s.close()
    del raw[:k]
    time.sleep(1.5)
    log(f"closed {k} raw connection(s); fds", fds())
    w = try_ws(f"after closing {k} raw")
    if w:
        log("new client Query ok:", "Picture" in w.ask("Query"))
        break

# idle timeout
alive_before = len(raw)
time.sleep(30)
gone = 0
for s in raw:
    s.setblocking(False)
    try:
        if s.recv(1, socket.MSG_PEEK) == b"":
            gone += 1
    except BlockingIOError:
        pass
    except Exception:
        gone += 1
log(f"after 30 s idle: {gone} of {alive_before} raw connections closed by the engine; fds", fds())
try:
    log("process alive check, Query from desk:", "Picture" in desk.ask("Query"))
except Exception as error:
    log("desk after wait:", repr(error))

for s in raw:
    s.close()
time.sleep(2)
log("all raw closed: fds", fds())
try:
    log("after release: SaveShowAs", desk.ask({"SaveShowAs": {"path": f"{TEMP}/after.bossylights"}}))
    log("after release: SetOutput DDP 3", command(desk, ddp(3)))
    w = try_ws("after release: new client")
    log("Stop:", desk.ask("Stop"))
except Exception as error:
    log("after release error", repr(error))
