//! sACN discovery sends to a socket on this machine, not to its multicast group (a Mac
//! often loops no multicast back); every packet that arrives is decoded by the spec
//! receiver (`common/sacn.rs`) and checked. Multicast data uses a reserved private port,
//! not the sACN port on a rig. When we compare data with lists, data arrives by unicast.

#[path = "common/sacn.rs"]
mod receiver;

use engine_core::OutputNumber;
use outputs::sacn::{Destination, Discovery, Universe};
use outputs::{Device, Outcome};
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::time::{Duration, Instant};

const CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xC8,
];
const FIRST_CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xC9,
];
const SECOND_CID: [u8; 16] = [
    0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30, 0xCA,
];
/// Hang guard, longer than the discovery interval.
const HANG_GUARD: Duration = Duration::from_secs(30);

fn private_socket() -> (UdpSocket, SocketAddrV4) {
    let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
    socket.set_read_timeout(Some(HANG_GUARD)).unwrap();
    let SocketAddr::V4(address) = socket.local_addr().unwrap() else {
        panic!("IPv4");
    };
    assert_ne!(
        address.port(),
        outputs::sacn::PORT,
        "never send to the sACN port"
    );
    (socket, address)
}

/// A receiver on this machine and a discovery that sends to it.
fn discovery() -> (UdpSocket, Discovery) {
    let (socket, address) = private_socket();
    (socket, Discovery::start(CID, address).unwrap())
}

fn open(discovery: &Discovery, to: Destination, first: u16, output: u8) -> Box<dyn Device> {
    discovery
        .open(
            to,
            Universe::new(first).unwrap(),
            OutputNumber::try_from(output).unwrap(),
        )
        .unwrap()
}

/// The next discovery packet at the receiver, decoded and checked.
fn next(receiver: &UdpSocket) -> receiver::Listing {
    let mut packet = [0; 2_000];
    let size = receiver.recv(&mut packet).unwrap();
    receiver::decode_discovery(&packet[..size])
}

/// Reads one complete list. Pages from other CIDs stay separate if they interleave.
fn one_list(
    receiver: &UdpSocket,
    pending: &mut HashMap<[u8; 16], Vec<receiver::Listing>>,
) -> Vec<receiver::Listing> {
    let started = Instant::now();
    loop {
        let page = next(receiver);
        let (cid, number, last) = (page.cid, page.page, page.last_page);
        let pages = pending.entry(cid).or_default();
        assert_eq!(
            usize::from(number),
            pages.len(),
            "page order for {cid:02x?}"
        );
        pages.push(page);
        if number == last {
            return pending.remove(&cid).unwrap();
        }
        assert!(started.elapsed() < HANG_GUARD, "no complete list"); // guard
    }
}

fn listing(cid: [u8; 16], number: u8, universes: Vec<u16>) -> receiver::Listing {
    receiver::Listing {
        cid,
        name: format!("Bossylights {number}"),
        page: 0,
        last_page: 0,
        universes,
    }
}

#[test]
fn the_first_list_names_the_universes_an_output_sends() {
    let (receiver, discovery) = discovery();
    let (_reserved, address) = private_socket();
    let mut output = open(&discovery, Destination::Multicast(address.port()), 7, 3);
    let _ = output.take(&[1; 1_027]);
    let cid = [
        0x6B, 0xA7, 0xB8, 0x10, 0x9D, 0xAD, 0x11, 0xD1, 0x80, 0xB4, 0x00, 0xC0, 0x4F, 0xD4, 0x30,
        0xCB,
    ];
    assert_eq!(next(&receiver), listing(cid, 3, vec![7, 8, 9]));
}

#[test]
fn a_unicast_output_is_never_listed() {
    let (receiver, discovery) = discovery();
    let (_sink, address) = private_socket();
    let mut unicast = open(&discovery, Destination::Unicast(address), 1, 1);
    assert_eq!(unicast.take(&[1; 512]), Outcome::Accepted);
    let mut multicast = open(&discovery, Destination::Multicast(address.port()), 9, 2);
    let _ = multicast.take(&[1; 512]);
    assert_eq!(next(&receiver).universes, [9], "only the multicast output");
}

#[test]
fn ten_seconds_later_the_list_follows_the_outputs_in_pages() {
    let (receiver, discovery) = discovery();
    let (_reserved, address) = private_socket();
    let to = Destination::Multicast(address.port());
    let mut first = open(&discovery, to, 1, 1);
    let mut second = open(&discovery, to, 100, 2);
    let expected = [
        listing(FIRST_CID, 1, (1..=128).collect()),
        listing(SECOND_CID, 2, vec![100]),
    ];
    let mut pending = HashMap::new();
    let mut seen = [0; 2];
    let started = Instant::now();
    let _ = first.take(&vec![1; 65_536]);
    let _ = second.take(&[1; 512]);
    // Match sends by place, not by the end of a run of pages. Both outputs list
    // universe 100: each list belongs to its own source.
    while seen != [2, 2] {
        let pages = one_list(&receiver, &mut pending);
        let index = expected
            .iter()
            .position(|p| p.cid == pages[0].cid)
            .expect("one of the two CIDs");
        assert_eq!(pages, expected[index..=index]);
        if seen[index] == 1 {
            assert!(
                started.elapsed() >= Duration::from_secs(10),
                "second send was early"
            );
        }
        seen[index] = (seen[index] + 1).min(2);
        assert!(
            started.elapsed() < HANG_GUARD,
            "a second list did not arrive"
        ); // guard
    }
}

#[test]
fn a_second_output_is_listed_at_once() {
    let (receiver, discovery) = discovery();
    let (_reserved, address) = private_socket();
    let to = Destination::Multicast(address.port());
    let mut first = open(&discovery, to, 1, 1);
    let mut second = open(&discovery, to, 2, 2);
    let _ = first.take(&[1; 512]);
    assert_eq!(next(&receiver), listing(FIRST_CID, 1, vec![1]));
    let _ = second.take(&[2; 512]);
    assert_eq!(
        next(&receiver),
        listing(SECOND_CID, 2, vec![2]),
        "before the next list for output 1"
    );
}

#[test]
#[expect(
    clippy::disallowed_macros,
    reason = "show the receiver's wire capture in the test log"
)]
fn two_outputs_send_two_lists_and_a_dropped_one_leaves_its_own() {
    let (lists, discovery) = discovery(); // discovery packets go here
    let (data, address) = private_socket(); // data packets go here by unicast
    let mut kept = open(&discovery, Destination::Multicast(address.port()), 1, 1);
    let mut removed = open(&discovery, Destination::Multicast(address.port()), 7, 2);
    let _ = kept.take(&[1; 512]);
    let _ = removed.take(&[2; 512]);
    let expected = [
        listing(FIRST_CID, 1, vec![1]),
        listing(SECOND_CID, 2, vec![7]),
    ];
    let mut seen = [false; 2];
    let started = Instant::now();
    while seen != [true; 2] {
        let list = next(&lists);
        let index = expected
            .iter()
            .position(|p| p.cid == list.cid)
            .expect("one of the two CIDs");
        assert_eq!(list, expected[index]);
        if !seen[index] {
            // The same Discovery and output number identify the source in either mode.
            // Read a unicast packet so that the comparison needs no multicast loopback.
            let mut output = open(
                &discovery,
                Destination::Unicast(address),
                list.universes[0],
                index as u8 + 1,
            );
            assert_eq!(output.take(&[1; 512]), Outcome::Accepted);
            let mut packet = [0; 1000];
            let size = data.recv(&mut packet).unwrap();
            let frame = receiver::decode(&packet[..size]);
            assert_eq!(
                (frame.cid, frame.name.as_str(), frame.universe),
                (list.cid, list.name.as_str(), list.universes[0])
            );
            eprintln!(
                "CID {:02x?}, name {}, universes {:?}",
                list.cid, list.name, list.universes
            );
            seen[index] = true;
        }
        assert!(started.elapsed() < HANG_GUARD, "one source is missing"); // guard
    }

    drop(removed);
    let _ = kept.take(&[3; 1_024]);
    let kept = listing(FIRST_CID, 1, vec![1, 2]);
    // The changed list proves the send was after the drop, even if an earlier list was queued.
    let started = Instant::now();
    while next(&lists) != kept {
        assert!(started.elapsed() < HANG_GUARD, "no list after the drop"); // guard
    }
    assert_eq!(
        next(&lists),
        kept,
        "only the remaining output is still listed"
    );
}

#[test]
fn a_dropped_discovery_lists_nothing_more_and_its_outputs_go_on() {
    let (receiver, discovery) = discovery();
    let (_reserved, address) = private_socket();
    let mut output = open(&discovery, Destination::Multicast(address.port()), 1, 1);
    let _ = output.take(&[1; 512]);
    let mut packet = [0; 2_000];
    let (size, from) = receiver.recv_from(&mut packet).unwrap();
    let listing = receiver::decode_discovery(&packet[..size]);
    assert_eq!(listing.universes, [1], "a list went out");
    // The thread sends from its own socket: its port is taken until the thread ends.
    let socket = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, from.port());
    assert!(
        UdpSocket::bind(socket).is_err(),
        "the thread holds its socket"
    );
    let started = Instant::now();
    drop(discovery);
    assert!(started.elapsed() < HANG_GUARD, "drop never returned"); // guard
    assert!(UdpSocket::bind(socket).is_ok(), "the thread ended");
    let _ = output.take(&[1; 512]);
    output.terminate();
}
