#!/usr/bin/env python3
"""Record one DDP journey with the external WLED simulator. stdout: completed GIF."""
import argparse
import hashlib
import json
import math
import socket
import subprocess
import sys
import time
import uuid
from contextlib import closing
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, Request, build_opener

HOST = '127.0.0.1'
DEFAULT_SIM = '/Users/abossard/Desktop/projects/wled-simulator/build/wled-sim'
LOCAL = build_opener(ProxyHandler({}))


def unused_port(kind, port=0):
    with socket.socket(socket.AF_INET, kind) as sock:
        sock.bind((HOST, port))
        return sock.getsockname()[1]


def api(port, path, action=None):
    body = json.dumps({'action': action}).encode() if action else None
    req = Request(f'http://{HOST}:{port}/{path}', body, {'Content-Type': 'application/json'})
    with LOCAL.open(req, timeout=5) as response:
        return json.load(response)


def replay_rows(path):
    rows = []
    with path.open() as source:
        for line in source:
            row = json.loads(line)
            stamp, packet = int(row['steadyNs']), bytes.fromhex(row['hex'])
            if not packet or (rows and stamp < rows[-1][0]):
                raise ValueError('empty datagram or backward steadyNs in the capture')
            rows.append((stamp, packet))
    if not rows:
        raise ValueError('empty DDP capture')
    return [((t - rows[0][0]) / 1e9, packet) for t, packet in rows]


def record(args):
    binary = args.sim.resolve(strict=True)
    out = args.output.resolve()
    rows = replay_rows(args.replay) if args.replay else []
    duration = rows[-1][0] + 0.6 if rows else args.seconds
    if not 0 < duration <= 120:
        raise ValueError('use a journey of at most 120 seconds, or select a shorter capture')
    if not 0 < args.rows * args.cols <= 1024 or min(args.rows, args.cols) < 1:
        raise ValueError('use between 1 and 1024 pixels')
    version = subprocess.check_output([binary, '-version'], text=True).strip()
    ddp, http = unused_port(socket.SOCK_DGRAM, args.port), unused_port(socket.SOCK_STREAM)
    out.mkdir(mode=0o700, parents=True, exist_ok=False)  # Never reuse another run's recording.
    name = f'Bossylights-{uuid.uuid4().hex}'
    cfg = {'name': name, 'rows': args.rows, 'cols': args.cols, 'wiring': 'row', 'headless': True,
           'http_address': f'{HOST}:{http}', 'ddp_port': ddp, 'rgbw': not args.rgb,
           'record_format': 'gif', 'record_fps': 10, 'record_duration': math.ceil(duration) + 15,
           'record_dir': str(out), 'init_color': '#000000'}
    config = out / 'config.yaml'
    config.write_text(''.join(f'{k}: {json.dumps(v)}\n' for k, v in cfg.items()))
    with (out / 'simulator.log').open('w') as log:
        sim = subprocess.Popen([binary, '-headless', '-config', config], cwd=out, stdout=log, stderr=log)
        try:
            deadline = time.monotonic() + 12
            while True:
                if sim.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f'simulator did not become ready; see {log.name}')
                try:
                    info = api(http, 'json/info')
                except URLError:
                    time.sleep(0.05)
                    continue
                if info.get('name') != name:
                    raise RuntimeError('HTTP port belongs to a different receiver')
                break
            if api(http, 'api/record', 'start').get('status') != 'recording':
                raise RuntimeError('simulator did not start recording')
            print(f'Recording: send DDP to {HOST}:{ddp} for {duration:.1f} s', file=sys.stderr, flush=True)
            start = time.monotonic()
            seen = False
            if rows:
                with closing(socket.socket(socket.AF_INET, socket.SOCK_DGRAM)) as sender:
                    for offset, packet in rows:
                        time.sleep(max(0, start + offset - time.monotonic()))
                        sender.sendto(packet, (HOST, ddp))
            while time.monotonic() < start + duration:
                seen = bool(api(http, 'json/info').get('live')) or seen
                time.sleep(0.1)
            result = api(http, 'api/record', 'stop')
            if result.get('status') != 'stopped' or not result.get('file'):
                raise RuntimeError('simulator did not return a finished recording')
            gif = (out / result['file']).resolve(strict=True)
            if gif.parent != out or gif.suffix.lower() != '.gif':
                raise RuntimeError('simulator returned a file outside this GIF run')
            with gif.open('rb') as media:
                header = media.read(6)
                media.seek(-1, 2)
                if header not in (b'GIF87a', b'GIF89a') or media.read(1) != b';':
                    raise RuntimeError('incomplete GIF')
            meta = {'mode': 'replay' if rows else 'live', 'simulator': str(binary), 'version': version,
                    'binarySha256': hashlib.sha256(binary.read_bytes()).hexdigest(), 'ddpPort': ddp,
                    'receiverReportedLive': seen, 'recording': str(gif), 'recordingFps': 10}
            if args.replay:
                meta.update(capture=str(args.replay.resolve()), captureSha256=hashlib.sha256(args.replay.read_bytes()).hexdigest(), packetsReplayed=len(rows))
            (out / 'run.json').write_text(json.dumps(meta, indent=2) + '\n')
            if not seen:
                raise RuntimeError('no live DDP observed by the simulator; do not use this GIF as evidence')
            return gif
        finally:
            if sim.poll() is None:
                sim.terminate()
                try:
                    sim.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    sim.kill()
                    sim.wait()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='new evidence directory outside the checkout')
    parser.add_argument('--sim', type=Path, default=Path(DEFAULT_SIM))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--replay', type=Path, help='replay a kit ddp.jsonl at its recorded gaps')
    mode.add_argument('--seconds', type=int, default=20, help='live recording duration (default 20)')
    parser.add_argument('--port', type=int, default=0, help='DDP port; default: an unused port')
    parser.add_argument('--rows', type=int, default=1)
    parser.add_argument('--cols', type=int, default=80)
    parser.add_argument('--rgb', action='store_true', help='use RGB instead of RGBW')
    try:
        print(record(parser.parse_args()))
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as exc:
        sys.exit(f'DDP recording failed: {exc}')
