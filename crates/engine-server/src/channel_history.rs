//! The bytes of each channel in the last 60 s, and since when the programmer and Doctor have it
//! (WHY-SOURCES). The reader fills it from each snapshot that it takes, also while no window shows
//! Why, so the graph has its past at the first press. The tick has no part of it and never waits for
//! it.

use super::Moment;
use super::update::held_lights;
use engine::{ByHand, Snapshot};
use engine_core::{ADDRESSES, Levels};
use std::collections::BTreeMap;
use std::ops::Range;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use wire::HISTORY_SLOTS;

/// The time of one slot.
const SLOT: Duration = Duration::from_millis(250);

/// The history of each channel of the universes that the show used. The reader
/// writes it, and the answers to `Why` and `ChannelHistory` read it.
#[derive(Default)]
pub(crate) struct ChannelHistory(Mutex<Rows>);

#[derive(Default)]
struct Rows {
    /// The last frame that came with its moment.
    frame: Option<u64>,
    /// The numbers of the first and of the open slot, `None` before the first snapshot.
    slots: Option<(u64, u64)>,
    /// By universe, counted from 0: each one that had a channel in use since the start.
    universes: BTreeMap<usize, Past>,
}

/// The engine times since which the programmer and Doctor have a channel with no break. Both can have
/// it: Doctor is above the programmer.
#[derive(Clone, Copy, Default)]
pub(crate) struct Held {
    pub(crate) by_hand: Option<Duration>,
    pub(crate) by_doctor: Option<Duration>,
}

/// The state of a channel after a snapshot at `now`: a source that `has` the channel keeps the time at
/// which the channel came to it.
fn since(before: Option<Duration>, has: bool, now: Duration) -> Option<Duration> {
    has.then(|| before.unwrap_or(now))
}

/// The lowest and the highest byte of a channel in one slot.
type Band = [u8; 2];

/// The channels of a universe in the last 60 s.
struct Past {
    held: [Held; ADDRESSES],
    /// The bytes of the newest snapshot.
    now: Levels,
    /// A ring of [`HISTORY_SLOTS`] slots, each with the band of each channel.
    bands: Vec<[Band; ADDRESSES]>,
}

/// The number of the slot of the engine time `now`.
pub(crate) fn slot(now: Duration) -> u64 {
    u64::try_from(now.as_millis() / SLOT.as_millis()).unwrap_or(u64::MAX)
}

/// The place of slot `n` in the ring.
fn place(n: u64) -> usize {
    usize::try_from(n % HISTORY_SLOTS).unwrap_or_default()
}

/// The oldest slot that the ring has while slot `open` is open.
fn oldest(open: u64) -> u64 {
    open.saturating_sub(HISTORY_SLOTS - 1)
}

impl Past {
    fn new() -> Self {
        Self {
            held: [Held::default(); ADDRESSES],
            now: Levels::ZERO,
            bands: (0..HISTORY_SLOTS).map(|_| [[0; 2]; ADDRESSES]).collect(),
        }
    }

    /// The bytes of a snapshot in the slot `open`: the open slot grows by them, and a later slot opens with
    /// them, which `opens` says. The slots `between` have the bytes from before.
    fn fill(&mut self, between: Range<u64>, (open, opens): (u64, bool), bytes: &Levels) {
        for n in between {
            for (band, now) in self.bands[place(n)].iter_mut().zip(&self.now.0) {
                *band = [*now; 2];
            }
        }
        for (band, &byte) in self.bands[place(open)].iter_mut().zip(&bytes.0) {
            let [lowest, highest] = if opens { [byte; 2] } else { *band };
            *band = [lowest.min(byte), highest.max(byte)];
        }
        self.now = *bytes;
    }
}

impl ChannelHistory {
    fn rows(&self) -> MutexGuard<'_, Rows> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Takes `snapshot`, and the `moment` that it was taken under when the reader knows it. The same
    /// snapshot a second time changes nothing.
    pub(crate) fn fill(&self, snapshot: &Snapshot, moment: Option<&Moment>) {
        let now = snapshot.now();
        let mut rows = self.rows();
        if rows.frame == Some(snapshot.frame()) {
            return;
        }
        rows.frame = moment.map(|_| snapshot.frame());
        let below_doctor = moment.map(|moment| held_lights(&moment.patch, &moment.held));
        let slot = slot(now);
        let (first, last) = rows.slots.unwrap_or((slot, slot));
        let (open, opens) = (last.max(slot), rows.slots.is_none() || slot > last);
        rows.slots = Some((first, open));
        for (universe, bytes) in snapshot.used() {
            let past = rows.universes.entry(universe).or_insert_with(Past::new);
            past.fill((last + 1).max(oldest(slot))..slot, (open, opens), bytes);
            for (at, row) in (universe * ADDRESSES..).zip(&mut past.held) {
                let by_hand = match snapshot.by_hand(at) {
                    Some(ByHand::Hidden) => below_doctor.as_ref().map(|holds| holds(at)),
                    by_hand => Some(by_hand.is_some()),
                };
                // with no moment the state stays until the next look
                if let Some(by_hand) = by_hand {
                    row.by_hand = since(row.by_hand, by_hand, now);
                }
                row.by_doctor = since(row.by_doctor, snapshot.doctor(at).is_some(), now);
            }
        }
    }

    /// Since when the programmer and Doctor have the channel `at`.
    pub(crate) fn held(&self, at: usize) -> Held {
        let rows = self.rows();
        let past = rows.universes.get(&(at / ADDRESSES));
        past.map_or_else(Held::default, |past| past.held[at % ADDRESSES])
    }

    /// The lowest and the highest byte of the channel `at` in each slot of the last 60 s, the newest
    /// last, and its byte now. A channel that nothing uses is at 0.
    pub(crate) fn past(&self, at: usize) -> Option<(Vec<[u8; 2]>, u8)> {
        let rows = self.rows();
        let (first, open) = rows.slots?;
        let past = rows.universes.get(&(at / ADDRESSES));
        let band = |n| past.map_or([0; 2], |past| past.bands[place(n)][at % ADDRESSES]);
        let bands = (first.max(oldest(open))..=open).map(band).collect();
        Some((bands, past.map_or(0, |past| past.now.0[at % ADDRESSES])))
    }
}
