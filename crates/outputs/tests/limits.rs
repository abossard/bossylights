//! What each output kind can send, through the public API: the route limits of `limits`
//! and of an opened device, the numbers each protocol allows, and `after_handoff`.
//! Expected values come from the specs (outputs-*.md), never from the code.

#![expect(clippy::unwrap_used, reason = "a test that cannot set itself up fails")]

use engine_core::OutputNumber;
use engine_core::Span;
use engine_core::health::{HandoffPart, HandoffSpan};
use outputs::artnet::{self, PortAddress};
use outputs::dmx_usb_pro::Settings;
use outputs::idn::{self, PointRate};
use outputs::sacn::{self, Destination, Universe};
use outputs::*;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};

/// A loopback address that nothing reads: the devices below are opened, never sent to.
fn nowhere() -> SocketAddrV4 {
    let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
    let std::net::SocketAddr::V4(address) = socket.local_addr().unwrap() else {
        panic!("IPv4");
    };
    address
}

#[test]
fn each_kind_checks_its_span_count_and_joined_length() {
    let ddp = OutputKind::Ddp {
        address: SocketAddrV4::new(Ipv4Addr::LOCALHOST, 4048),
        color: Color::Rgbw,
    };
    let usb = OutputKind::DmxUsbPro {
        adapter: Adapter::FIRST,
    };
    let span = |len| Span { start: 0, len };
    let cases = [
        (usb, vec![span(1); 2], None),
        (usb, vec![span(513)], None),
        (usb, vec![span(512)], Some(512)),
        (ddp, vec![span(319)], None),
        (ddp, vec![span(320)], Some(320)),
        (ddp, vec![span(64); 1_024], Some(65_536)),
        (ddp, vec![span(64); 1_025], None),
        (ddp, vec![span(16_385); 4], None),
    ];
    for (kind, spans, expected) in cases {
        assert_eq!(limits(kind).route(&spans).ok(), expected, "{kind:?}");
    }
}

/// Worked by hand (#318 P1c, P1c2). A message is 518 bytes x 11 bits at 500,000 baud:
/// 11,396 µs. Slot n ends at break + mark + (n + 1) x 44 µs, a break or mark step
/// 10.67 µs (DMX512, API p.3). The defaults, break 9 and mark 1 (106.7 µs): slot 1 at
/// 194.7, slot 48 at 2,262.7, slot 50 at 2,350.7, slot 512 at 22,678.7; 40 frames a
/// second, a frame every 25,000 µs. Break 20 and mark 4 (256.08 µs): slot 1 at 344.08,
/// slot 50 at 2,500.08, slot 512 at 22,828.08; rate 30, every 33,333.3 µs. Break and
/// mark 127 (2,710.18 µs): slot 1 at 2,798.18, slot 50 at 4,954.18; the frame on the
/// wire, 2,710.18 + 513 x 44 = 25,282.18 µs, is longer than 1 s / 40. Rate 0: the frame
/// on the wire only, 22,678.7 µs at the defaults. Rate 1: 1 s.
#[test]
fn each_kind_names_what_follows_its_handoff() {
    let ddp = |color| {
        Some(OutputKind::Ddp {
            address: SocketAddrV4::new(Ipv4Addr::LOCALHOST, 4048),
            color,
        })
    };
    let pro = Some(OutputKind::DmxUsbPro {
        adapter: Adapter::FIRST,
    });
    let part = |stage, span| HandoffPart { stage, span };
    let computed = |low_us, high_us, source| HandoffSpan::Computed {
        low_us,
        high_us,
        source,
    };
    let pro_parts = |(frame_high, frame), wire_low, wire_high, wire| {
        vec![
            part("HostToAdapter", HandoffSpan::NotKnown),
            part("SerialLink", computed(11_396, 11_396, "Baud")),
            part("AdapterFrame", computed(0, frame_high, frame)),
            part("DmxWire", computed(wire_low, wire_high, wire)),
            part("SlotGap", HandoffSpan::NotKnown),
        ]
    };
    let default = (25_000, "AdapterDefault");
    let read = |high| (high, "AdapterRead");
    let patched = "Dmx512AdapterDefault";
    let nothing = "Dmx512AdapterDefaultNothingPatched";
    let read_patched = "Dmx512AdapterRead";
    let settings = |break_steps, mark_steps, rate| Settings::new(break_steps, mark_steps, rate);
    let network = vec![part("NetworkAndController", HandoffSpan::NotKnown)];
    let cases = [
        (
            "usb, slots 1 to 50",
            pro,
            Some(1..=50),
            None,
            pro_parts(default, 194, 2_351, patched),
        ),
        (
            "usb, slots 48 to 50",
            pro,
            Some(48..=50),
            None,
            pro_parts(default, 2_262, 2_351, patched),
        ),
        (
            "usb, every slot",
            pro,
            Some(1..=512),
            None,
            pro_parts(default, 194, 22_679, patched),
        ),
        (
            "usb, the last slot",
            pro,
            Some(512..=512),
            None,
            pro_parts(default, 22_678, 22_679, patched),
        ),
        (
            "usb, nothing patched",
            pro,
            None,
            None,
            pro_parts(default, 194, 22_679, nothing),
        ),
        (
            "usb, read break 20, mark 4, rate 30, slots 1 to 50",
            pro,
            Some(1..=50),
            settings(20, 4, 30),
            pro_parts(read(33_334), 344, 2_501, read_patched),
        ),
        (
            "usb, read the defaults, slots 1 to 50",
            pro,
            Some(1..=50),
            settings(9, 1, 40),
            pro_parts(read(25_000), 194, 2_351, read_patched),
        ),
        (
            "usb, read break and mark 127, rate 40: the frame is longer than the period",
            pro,
            Some(1..=50),
            settings(127, 127, 40),
            pro_parts(read(25_283), 2_798, 4_955, read_patched),
        ),
        (
            "usb, read rate 0: as fast as it can",
            pro,
            Some(1..=50),
            settings(9, 1, 0),
            pro_parts(
                (22_679, "AdapterReadAsFastAsItCan"),
                194,
                2_351,
                read_patched,
            ),
        ),
        (
            "usb, read rate 1",
            pro,
            Some(1..=50),
            settings(9, 1, 1),
            pro_parts(read(1_000_000), 194, 2_351, read_patched),
        ),
        (
            "usb, read, nothing patched",
            pro,
            None,
            settings(20, 4, 30),
            pro_parts(read(33_334), 344, 22_829, "Dmx512AdapterReadNothingPatched"),
        ),
        (
            "ddp rgb",
            ddp(Color::Rgb),
            Some(1..=50),
            None,
            network.clone(),
        ),
        (
            "ddp rgbw, nothing patched",
            ddp(Color::Rgbw),
            None,
            None,
            network,
        ),
        (
            "a test's own device",
            None,
            Some(1..=50),
            None,
            vec![part("Device", HandoffSpan::NotKnown)],
        ),
    ];
    for (case, kind, patched, read, expected) in cases {
        assert_eq!(
            after_handoff(kind, patched, read).parts(),
            expected,
            "{case}"
        );
    }
}

#[test]
fn a_port_address_is_1_to_32767() {
    // (number, a Port-Address)
    let cases = [
        (0, false),
        (1, true),
        (2, true),
        (32_766, true),
        (32_767, true),
        (32_768, false),
        (u16::MAX, false),
    ];
    for (number, valid) in cases {
        assert_eq!(
            PortAddress::new(number).map(PortAddress::get),
            valid.then_some(number),
            "{number}"
        );
    }
}

#[test]
fn an_art_net_route_ends_at_port_address_32767() {
    // (first Port-Address, channels it can send: 128 universes of 512, fewer near the end)
    let cases = [
        (1, 65_536),
        (32_640, 65_536),
        (32_641, 127 * 512),
        (32_766, 1_024),
        (32_767, 512),
    ];
    for (first, channels) in cases {
        let device = artnet::open(nowhere(), PortAddress::new(first).unwrap()).unwrap();
        let limits = device.limits();
        assert_eq!(limits.channels, channels, "{first}");
        assert_eq!(limits.rate, Rate::FortyFour, "{first}");
        assert_eq!(limits.whole.get(), 1, "{first}");
    }
}

#[test]
fn a_universe_is_1_to_63999() {
    // (value, a universe)
    let cases = [
        (0, false),
        (1, true),
        (63_999, true),
        (64_000, false),
        (64_214, false),
        (u16::MAX, false),
    ];
    for (value, valid) in cases {
        assert_eq!(
            Universe::new(value).map(Universe::get),
            valid.then_some(value),
            "{value}"
        );
    }
}

#[test]
fn an_sacn_route_ends_at_universe_63999() {
    // (first universe, channels it can send)
    let cases = [
        (1, 65_536),
        (63_872, 65_536),
        (63_873, 65_024),
        (63_999, 512),
    ];
    for (first, channels) in cases {
        let device = sacn::open(
            Destination::Unicast(nowhere()),
            Universe::new(first).unwrap(),
            [7; 16],
            OutputNumber::try_from(1).unwrap(),
        )
        .unwrap();
        let limits = device.limits();
        assert_eq!(limits.channels, channels, "{first}");
        assert_eq!(limits.rate, Rate::FortyFour, "{first}");
    }
}

#[test]
fn a_point_rate_is_1000_to_100000() {
    // (value, a rate)
    let cases = [
        (0, false),
        (999, false),
        (1_000, true),
        (30_000, true),
        (100_000, true),
        (100_001, false),
        (u32::MAX, false),
    ];
    for (value, valid) in cases {
        assert_eq!(
            PointRate::new(value).map(PointRate::get),
            valid.then_some(value),
            "{value}"
        );
    }
    assert_eq!(PointRate::DEFAULT.get(), 30_000);
}

#[test]
fn an_idn_frame_holds_at_most_9321_points_in_whole_points() {
    // 32 bytes of header, config, tags and chunk, 7 a point, at most 65,280 (S 2.1):
    // 9,321 points of 7 bytes.
    let (device, _arm) = idn::open(nowhere(), PointRate::DEFAULT).unwrap();
    let limits = device.limits();
    assert_eq!(limits.channels, 65_247);
    assert_eq!(limits.whole.get(), 7);
    assert_eq!(limits.rate, Rate::Sixty);
}

#[test]
fn sacn_discovery_goes_to_universe_64214() {
    // ETC: the group of universe u is 0xEFFF0000 | u, on port 5568.
    assert_eq!(
        sacn::DISCOVERY,
        SocketAddrV4::new(Ipv4Addr::from(0xEFFF_0000_u32 | 64_214), 5568)
    );
}
