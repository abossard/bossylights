//! Universe discovery: one thread per engine tells the network which universes its
//! multicast sACN outputs send, as `docs/design/outputs-sacn.md` reads ETC's library. Each
//! output stores what it sent into its place in a table of atomics every frame, so the
//! output thread never waits; the discovery thread reads the table and sends the list.
//!
//! The send machine, every cell walked by a test:
//!
//! | state \ tick | before `until` | due, list empty | due, list has universes |
//! |---|---|---|---|
//! | Due | (always due) | Due, nothing sent | Waiting{now + 10 s}, pages sent |
//! | Waiting{until} | Waiting{until} | Due, nothing sent | Waiting{now + 10 s}, pages sent |
//!
//! | Byte | Discovery packet field |
//! |---|---|
//! | 0 to 15 | preamble, as a data packet |
//! | 16 to 17 | root flags and length |
//! | 18 to 21 | root vector 8: extended |
//! | 22 to 37 | CID |
//! | 38 to 39 | framing flags and length |
//! | 40 to 43 | framing vector 2: universe discovery |
//! | 44 to 107 | source name, zero-padded |
//! | 108 to 111 | reserved, zeros |
//! | 112 to 113 | discovery flags and length |
//! | 114 to 117 | discovery vector 1: universe list |
//! | 118 | page, from 0 |
//! | 119 | last page |
//! | 120 on | universes, 2 bytes each, ascending, at most 512 |

use super::{
    Destination, FRAMING_AT, NAME, PORT, PREAMBLE, ROOT_AT, Universe, flags, opened, padded,
};
use crate::Device;
use engine_core::{MAX_OUTPUTS, OutputNumber};
use std::io;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

/// Where discovery goes on a network: universe 64,214's group, on port 5568.
pub const DISCOVERY: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::new(239, 255, 250, 214), PORT);

/// How often the list goes out.
const EVERY: Duration = Duration::from_secs(10);
/// How often the thread looks at the table while nothing is listed.
const LOOK: Duration = Duration::from_millis(100);
/// The most universes on one page.
const PAGE: usize = 512;
const HEADER: usize = 120;
const DISCOVERY_AT: usize = 112;
const ROOT_VECTOR: [u8; 4] = [0, 0, 0, 8];
const FRAMING_VECTOR: [u8; 4] = [0, 0, 0, 2];
const RESERVED: [u8; 4] = [0; 4];
const LIST_VECTOR: [u8; 4] = [0, 0, 0, 1];
/// The name of the discovery thread.
const THREAD: &str = "sacn-discovery";

/// Tells the network, while it lives, which universes the outputs it opened send. One per
/// engine: the engine is one source, with one CID.
pub struct Discovery {
    shared: Arc<Shared>,
    cid: [u8; 16],
    thread: Option<JoinHandle<()>>,
}

impl Discovery {
    /// Sends the list to `to` ([`DISCOVERY`] on a network) in packets named `Bossylights`
    /// with `cid`: first as soon as an output sends a universe, then every 10 s. Off the
    /// output thread.
    pub fn start(cid: [u8; 16], to: SocketAddrV4) -> io::Result<Self> {
        let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0))?;
        let shared = Arc::new(Shared {
            stop: AtomicBool::new(false),
            table: Default::default(),
        });
        let thread = {
            let shared = Arc::clone(&shared);
            thread::Builder::new()
                .name(THREAD.into())
                .spawn(move || run(&socket, to, &shared, cid))?
        };
        Ok(Self {
            shared,
            cid,
            thread: Some(thread),
        })
    }

    /// Opens an sACN output as [`super::open`] does, with this engine's CID. A multicast
    /// output is listed while it sends; a unicast one never. Off the output thread.
    pub fn open(
        &self,
        to: Destination,
        first: Universe,
        output: OutputNumber,
    ) -> io::Result<Box<dyn Device>> {
        let announce = match to {
            Destination::Multicast(_) => Some(Slot {
                shared: Arc::clone(&self.shared),
                at: output.slot(),
            }),
            Destination::Unicast(_) => None,
        };
        opened(to, first, self.cid, output, announce)
    }
}

impl Drop for Discovery {
    /// Stops the thread at once.
    fn drop(&mut self) {
        self.shared.stop.store(true, Ordering::Release);
        if let Some(thread) = self.thread.take() {
            thread.thread().unpark();
            let _ = thread.join();
        }
    }
}

struct Shared {
    stop: AtomicBool,
    /// Per output: its first universe in the high half, how many it sends in the low.
    table: [AtomicU32; MAX_OUTPUTS],
}

/// An output's place in the table. Cleared when the output is dropped.
pub(super) struct Slot {
    shared: Arc<Shared>,
    at: usize,
}

impl Slot {
    /// The output sends `count` universes from `first`. On the output thread: one store.
    pub(super) fn set(&self, first: Universe, count: usize) {
        if let Some(place) = self.shared.table.get(self.at) {
            place.store(entry(first, count), Ordering::Relaxed);
        }
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        if let Some(place) = self.shared.table.get(self.at) {
            place.store(0, Ordering::Relaxed);
        }
    }
}

/// One place of the table: `first` high, `count` low; 0 when nothing is sent.
fn entry(first: Universe, count: usize) -> u32 {
    if count == 0 {
        0
    } else {
        (u32::from(first.get()) << 16) + (count as u32 & 0xFFFF)
    }
}

/// Every universe the table holds, ascending, each once.
fn listed(entries: impl IntoIterator<Item = u32>) -> Vec<u16> {
    let mut universes: Vec<u16> = entries
        .into_iter()
        .flat_map(|entry| {
            let first = (entry >> 16) as u16;
            let count = (entry & 0xFFFF) as u16;
            (0..count).map(move |index| first.saturating_add(index))
        })
        .collect();
    universes.sort_unstable();
    universes.dedup();
    universes
}

/// The packets that list `universes`: pages of 512, from page 0, each naming the last.
fn pages(cid: &[u8; 16], name: &[u8; NAME], universes: &[u16]) -> Vec<Vec<u8>> {
    let last = u8::try_from(universes.len().saturating_sub(1) / PAGE).unwrap_or(u8::MAX);
    universes
        .chunks(PAGE)
        .zip(0..=u8::MAX)
        .map(|(list, page)| packet(cid, name, page, last, list))
        .collect()
}

/// One discovery packet: page `page` of `last`, listing `universes`.
fn packet(cid: &[u8; 16], name: &[u8; NAME], page: u8, last: u8, universes: &[u16]) -> Vec<u8> {
    let end = HEADER + 2 * universes.len();
    let fields: [&[u8]; 12] = [
        &PREAMBLE,
        &flags(end - ROOT_AT),
        &ROOT_VECTOR,
        cid,
        &flags(end - FRAMING_AT),
        &FRAMING_VECTOR,
        name,
        &RESERVED,
        &flags(end - DISCOVERY_AT),
        &LIST_VECTOR,
        &[page],
        &[last],
    ];
    let mut packet: Vec<u8> = fields.into_iter().flatten().copied().collect();
    packet.extend(universes.iter().flat_map(|universe| universe.to_be_bytes()));
    packet
}

/// Where the sender is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Sender {
    /// The list goes out as soon as it holds a universe.
    Due,
    /// The list went out; it goes again at `until`.
    Waiting { until: Instant },
}

/// The one transition function of the sender: whether it sends the list at `now`.
fn next(sender: Sender, now: Instant, empty: bool) -> (Sender, bool) {
    match sender {
        Sender::Waiting { until } if now < until => (sender, false),
        Sender::Due | Sender::Waiting { .. } if empty => (Sender::Due, false),
        Sender::Due | Sender::Waiting { .. } => (Sender::Waiting { until: now + EVERY }, true),
    }
}

/// How long the thread sleeps at `now`.
fn wait(sender: Sender, now: Instant) -> Duration {
    match sender {
        Sender::Due => LOOK,
        Sender::Waiting { until } => until.saturating_duration_since(now),
    }
}

/// The discovery thread.
fn run(socket: &UdpSocket, to: SocketAddrV4, shared: &Shared, cid: [u8; 16]) {
    let name = padded("Bossylights");
    let mut sender = Sender::Due;
    while !shared.stop.load(Ordering::Acquire) {
        let universes = listed(
            shared
                .table
                .iter()
                .map(|place| place.load(Ordering::Relaxed)),
        );
        let now = Instant::now();
        let (after, send) = next(sender, now, universes.is_empty());
        sender = after;
        if send {
            for page in pages(&cid, &name, &universes) {
                let _ = socket.send_to(&page, to);
            }
        }
        thread::park_timeout(wait(sender, now));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_state_and_tick_of_the_sender() {
        let now = Instant::now();
        let later = now + Duration::from_secs(1);
        let waiting = |until| Sender::Waiting { until };
        // ETC's kSacnUniverseDiscoveryInterval: 10 s.
        let sent = waiting(now + Duration::from_secs(10));
        // (sender, list empty, sender after, sends): one case per cell of the module table.
        let cases = [
            (Sender::Due, true, Sender::Due, false),
            (Sender::Due, false, sent, true),
            (waiting(later), true, waiting(later), false),
            (waiting(later), false, waiting(later), false),
            (waiting(now), true, Sender::Due, false),
            (waiting(now), false, sent, true),
        ];
        for (sender, empty, after, sends) in cases {
            assert_eq!(
                next(sender, now, empty),
                (after, sends),
                "{sender:?} {empty}"
            );
        }
    }

    #[test]
    fn discovery_goes_to_universe_64214() {
        // ETC: the group of universe u is 0xEFFF0000 | u.
        assert_eq!(*DISCOVERY.ip(), Ipv4Addr::from(0xEFFF_0000_u32 | 64_214));
        assert_eq!(DISCOVERY.port(), 5568);
    }
}
