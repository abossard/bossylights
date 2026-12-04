//! #547: two real sACN outputs send the same universe to one private receiver.

use crate::output_sacn as receiver;
use crate::output_stream as stream;
use crate::wire_common::HANG_GUARD;

use engine::{
    ChannelNumbers, Color, Command, Engine, OutputKind, OutputNumber, RunNumbers, Universes,
};
use outputs::sacn::{Destination, Discovery, Universe};
use std::collections::HashMap;
use std::io;
use std::net::{SocketAddr, UdpSocket};

const CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xC8,
];
const FIRST_CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xC9,
];
const SECOND_CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xCA,
];

fn read(socket: &UdpSocket) -> receiver::Data {
    let mut packet = [0; 1000];
    let size = socket.recv(&mut packet).expect("hang: no sACN packet came");
    receiver::decode(&packet[..size])
}

fn set_channel(value: u8) -> Command {
    Command::SetChannel {
        channel: ChannelNumbers {
            universe: 1,
            address: 1,
        },
        value,
    }
}

// proves: f-reroute
#[test]
fn two_outputs_on_one_universe() {
    let (data, first) = stream::receiver(Color::Rgbw);
    let (lists, second) = stream::receiver(Color::Rgbw);
    let OutputKind::Ddp {
        address: destination,
        ..
    } = first
    else {
        panic!("expected a DDP kind");
    };
    let SocketAddr::V4(list_address) = lists.local_addr().unwrap() else {
        panic!("expected an IPv4 socket");
    };
    data.set_read_timeout(Some(HANG_GUARD)).unwrap();
    let discovery = Discovery::start(CID, list_address).unwrap();
    let routes = [(1, first), (2, second)];
    let open = Box::new(move |kind| {
        // The opener receives only the kind: its DDP address identifies the output.
        let Some((number, _)) = routes.into_iter().find(|&(_, route)| kind == route) else {
            return Err(io::Error::other("unknown test address"));
        };
        discovery.open(
            Destination::Unicast(destination),
            Universe::new(1).unwrap(),
            OutputNumber::try_from(number).unwrap(),
        )
    });
    let (_engine, mut sender, wakes) = Engine::start_stepped(Universes::ONE, open).unwrap();
    wakes.hold().unwrap();
    for (number, kind) in routes {
        sender
            .send(Command::SetOutput {
                output: OutputNumber::try_from(number).unwrap(),
                kind,
                universes: RunNumbers { first: 1, count: 1 },
                rate: None,
            })
            .unwrap();
    }

    let mut last = HashMap::new();
    let mut discarded = 0;
    let mut seen_cids = Vec::new();
    for sequence in 0..20_u8 {
        // Change slot 1 at every wake so that neither device sends an unchanged frame.
        let value = sequence + 1;
        sender.send(set_channel(value)).unwrap();
        wakes.wake().unwrap();
        let mut pair = [read(&data), read(&data)];
        for packet in &pair {
            let key = (packet.cid, packet.universe);
            // E1.31-2025 6.7.2: don't change the last accepted sequence on a discard.
            if last.get(&key).is_some_and(|&previous| {
                (-19..=0).contains(&(packet.sequence.wrapping_sub(previous) as i8))
            }) {
                discarded += 1;
            } else {
                last.insert(key, packet.sequence);
            }
            assert_eq!(
                (packet.universe, packet.sequence, packet.options),
                (1, sequence, 0)
            );
            let mut expected = [0; 512];
            expected[0] = value;
            assert_eq!(packet.slots, expected);
        }
        pair.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(
            pair.each_ref().map(|p| p.name.as_str()),
            ["Bossylights 1", "Bossylights 2"]
        );
        seen_cids.push(pair.map(|p| p.cid));
    }
    assert_eq!(discarded, 0, "packets discarded by the 6.7.2 receiver");
    assert_eq!(seen_cids, [[FIRST_CID, SECOND_CID]; 20]);

    for (number, _) in routes {
        sender
            .send(Command::RemoveOutput {
                output: OutputNumber::try_from(number).unwrap(),
            })
            .unwrap();
    }
    wakes.wake().unwrap();
    let mut terminated: Vec<_> = (0..6).map(|_| read(&data)).collect();
    terminated.sort_by_key(|p| (p.cid, p.sequence));
    for (packet, (cid, sequence)) in terminated.into_iter().zip(
        [FIRST_CID, SECOND_CID]
            .into_iter()
            .flat_map(|cid| (20..23).map(move |sequence| (cid, sequence))),
    ) {
        assert_eq!(
            (packet.cid, packet.universe, packet.sequence, packet.options),
            (cid, 1, sequence, 0x40)
        );
        assert!(packet.slots.is_empty());
    }
}
