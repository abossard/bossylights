#!/usr/bin/env python3
"""Drive a disposable VirtualDJ deck by OSC; print the timestamped evidence path."""
import argparse
import json
import socket
import struct
import sys
import time
import uuid
import wave
from pathlib import Path


def osc_string(value):
    data = value.encode() + b'\0'
    return data + b'\0' * (-len(data) % 4)


def decode(packet):
    def text(offset):
        end = packet.index(0, offset)
        return packet[offset:end].decode(), (end + 4) & ~3
    name, offset = text(0)
    tags, offset = text(offset)
    if tags == ',s':
        return name, text(offset)[0]
    if tags in (',f', ',i'):
        return name, struct.unpack_from('>' + tags[1], packet, offset)[0]
    if tags in (',T', ',F'):
        return name, tags == ',T'
    raise ValueError(f'unsupported OSC reply {tags}')


def on(value):
    if value in (True, 1, '1', 'on', 'yes', 'true'): return True
    if value in (False, 0, '0', '', 'off', 'no', 'false'): return False
    raise ValueError(f'unknown deck state {value!r}')


def run(args):
    dest = ('127.0.0.1', args.send_port)
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    evidence = out / 'virtualdj-osc.jsonl'
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock, evidence.open('x', buffering=1) as log:
        sock.bind(('127.0.0.1', args.reply_port))  # Never share or evict another OSC observer.
        def event(**data):
            print(json.dumps({'unixNs': str(time.time_ns()), 'steadyNs': str(time.monotonic_ns()), **data}), file=log)
        def send(address, arg=None):
            packet = osc_string(address) + osc_string(',' if arg is None else ',s')
            if arg is not None: packet += osc_string(arg)
            event(direction='send', address=address, value=arg)
            sock.sendto(packet, dest)
        def query(verb):
            base = f'/vdj/deck/{args.deck}/{verb}'
            send(base.replace('/vdj/', '/vdj/query/', 1))
            end = time.monotonic() + 1.5
            while time.monotonic() < end:
                sock.settimeout(max(.001, end - time.monotonic()))
                raw, peer = sock.recvfrom(65535)
                if peer != dest: continue
                addr, value = decode(raw)
                if addr == base:
                    event(direction='reply', address=addr, value=value)
                    return value
            raise TimeoutError(f'no reply for {base}')
        def action(verb, arg=None): send(f'/vdj/deck/{args.deck}/{verb}', arg)
        def expect(verb, matches):
            end = time.monotonic() + 4
            value = None
            while time.monotonic() < end:
                try: value = query(verb)
                except TimeoutError: continue  # File metadata can follow the loaded flag.
                if matches(value): return value
                time.sleep(.1)
            raise RuntimeError(f'{verb}: unexpected last value {value!r}; see {evidence}')
        # Bare play and loaded can both return an empty OSC string on a loaded deck.
        loaded = 'loaded/?/constant/1/:/constant/0'
        playing = 'play/?/constant/1/:/constant/0'
        clock = 'get_time/elapsed/absolute'
        initial = on(query(loaded))
        query(playing); query('get_bpm')
        if args.exercise:
            if initial: raise RuntimeError('selected deck has a track; use an empty deck')
            if args.track:
                track = args.track.resolve(strict=True)
                if not track.is_file(): raise ValueError('supply a local audio file')
            else:
                track = out / f'Bossylights-Witness-{uuid.uuid4().hex[:10]}.wav'
                with wave.open(str(track), 'wb') as wav:
                    wav.setparams((1, 2, 16000, 0, 'NONE', 'not compressed'))
                    wav.writeframes(b'\0' * (16000 * 2 * 12))
            def owns(value):
                return bool(value) and Path(value).is_file() and track.samefile(value)
            try:
                action('load', str(track))
                expect(loaded, on)
                expect('get_filepath', owns)
                query('get_title'); query('get_bpm')
                action('play'); expect(playing, on)
                p1 = query(clock); time.sleep(.8); p2 = query(clock)
                if not p2 > p1: raise RuntimeError('deck clock did not advance')
                action('pause'); expect(playing, lambda x: not on(x))
                p3 = query(clock); time.sleep(.35); p4 = query(clock)
                if p3 != p4: raise RuntimeError('paused deck clock changed')
            finally:
                if on(query(loaded)):
                    if not owns(query('get_filepath')):
                        raise RuntimeError('track changed; left the deck alone')
                    action('unload'); expect(loaded, lambda x: not on(x))
            event(result='load/play/advance/pause/unload observed', deck=args.deck)
        else:
            event(result='observed only', deck=args.deck)
    return evidence


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('output', type=Path, help='new directory outside the checkout')
    p.add_argument('--deck', type=int, choices=(1, 2), default=1)
    p.add_argument('--send-port', type=int, default=9009)
    p.add_argument('--reply-port', type=int, default=9010)
    p.add_argument('--exercise', action='store_true', help='load/play/pause/unload a test track on an EMPTY deck')
    p.add_argument('--track', type=Path, help='use this real library track instead of the silent WAV')
    args = p.parse_args()
    if args.track and not args.exercise: p.error('--track needs --exercise')
    try: print(run(args))
    except (OSError, RuntimeError, ValueError, struct.error) as e: sys.exit(f'VirtualDJ check failed: {e}')
