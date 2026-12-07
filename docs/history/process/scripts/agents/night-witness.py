"""Read only UDP on loopback. Save intact datagrams and the receiver's clocks."""
import json
import socket
import struct
import sys
import time


# As in the #591 functional probe, macOS attaches a timeval to each received datagram.
DARWIN_SO_TIMESTAMP = 0x0400
DARWIN_SCM_TIMESTAMP = 2


def receive(receiver):
    if sys.platform != "darwin":
        packet, peer = receiver.recvfrom(65535)
        return packet, peer, time.time_ns()
    packet, ancillary, flags, peer = receiver.recvmsg(65535, socket.CMSG_SPACE(16))
    if flags & (socket.MSG_TRUNC | socket.MSG_CTRUNC):
        raise RuntimeError("Datagram or timestamp was truncated")
    stamp, = [data for level, kind, data in ancillary
              if (level, kind) == (socket.SOL_SOCKET, DARWIN_SCM_TIMESTAMP)]
    seconds, microseconds = struct.unpack("@qi4x", stamp)
    return packet, peer, seconds * 10**9 + microseconds * 1000


def main(path):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as receiver, open(path, "x", encoding="utf-8") as capture:
        kernel = sys.platform == "darwin"
        if kernel:
            receiver.setsockopt(socket.SOL_SOCKET, DARWIN_SO_TIMESTAMP, 1)
        receiver.bind(("127.0.0.1", 0))
        print(json.dumps({"port": receiver.getsockname()[1], "clock": "kernel receive" if kernel else "after recvfrom"}), flush=True)
        while True:
            packet, peer, unix_ns = receive(receiver)
            stamp = {"unixNs": str(unix_ns), "steadyNs": str(time.monotonic_ns())}
            line = json.dumps({**stamp, "peer": peer, "hex": packet.hex()})
            capture.write(line + "\n")
            capture.flush()
            print(line, flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
