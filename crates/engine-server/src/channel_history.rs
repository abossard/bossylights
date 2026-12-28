//! The bytes of each channel in the last 60 s, and since when the programmer and Doctor have it
//! (WHY-SOURCES). The reader fills it from each snapshot that it takes, also while no window shows
//! Why, so the graph has its past at the first press. The tick has no part of it and never waits for
//! it.

use super::Moment;
use super::update::held_lights;
use engine::{ByHand, Snapshot};
use engine_core::{ADDRESSES, Levels, Universes};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use wire::HISTORY_SLOTS;

/// The time of one slot.
const SLOT: Duration = Duration::from_millis(250);

/// The history of each channel of the engine's universes, counted from 0 over the space. The reader
/// writes it, and the answers to `Why` and `ChannelHistory` read it.
pub(crate) struct ChannelHistory(Mutex<Rows>);

struct Rows {
    /// The last frame that came with its moment.
    frame: Option<u64>,
    held: Vec<Held>,
    past: Past,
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

/// The bytes of each channel in the last 60 s. All its memory is there from the start.
struct Past {
    /// The numbers of the first and of the open slot, `None` before the first snapshot.
    slots: Option<(u64, u64)>,
    /// The bytes of the newest snapshot.
    now: Vec<u8>,
    /// A ring of [`HISTORY_SLOTS`] slots, each with the band of each channel.
    bands: Vec<Vec<Band>>,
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
    fn new(channels: usize) -> Self {
        Self {
            slots: None,
            now: vec![0; channels],
            bands: (0..HISTORY_SLOTS).map(|_| vec![[0; 2]; channels]).collect(),
        }
    }

    /// The bytes of a snapshot in `slot`: the open slot grows by them, and a later slot opens with
    /// them. The slots between have the bytes from before.
    fn fill(&mut self, slot: u64, bytes: &[Levels]) {
        let (first, open) = self.slots.unwrap_or((slot, slot));
        let opens = self.slots.is_none() || slot > open;
        for n in (open + 1).max(oldest(slot))..slot {
            for (band, now) in self.bands[place(n)].iter_mut().zip(&self.now) {
                *band = [*now; 2];
            }
        }
        let open = open.max(slot);
        let bands = self.bands[place(open)].chunks_mut(ADDRESSES);
        let universes = bands.zip(self.now.chunks_mut(ADDRESSES)).zip(bytes);
        for ((bands, now), levels) in universes {
            for ((band, now), &byte) in bands.iter_mut().zip(now).zip(&levels.0) {
                let [lowest, highest] = if opens { [byte; 2] } else { *band };
                *band = [lowest.min(byte), highest.max(byte)];
                *now = byte;
            }
        }
        self.slots = Some((first, open));
    }

    /// The band of the channel `at` in each slot, the newest last, and its byte now.
    fn of(&self, at: usize) -> Option<(Vec<Band>, u8)> {
        let (first, open) = self.slots?;
        let bands = (first.max(oldest(open))..=open)
            .map(|n| self.bands.get(place(n))?.get(at).copied())
            .collect::<Option<_>>()?;
        Some((bands, *self.now.get(at)?))
    }
}

impl ChannelHistory {
    pub(crate) fn new(universes: Universes) -> Self {
        let channels = usize::from(universes.count()) * ADDRESSES;
        Self(Mutex::new(Rows {
            frame: None,
            held: vec![Held::default(); channels],
            past: Past::new(channels),
        }))
    }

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
        rows.past.fill(slot(now), snapshot.bytes());
        for (at, row) in rows.held.iter_mut().enumerate() {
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

    /// Since when the programmer and Doctor have the channel `at`.
    pub(crate) fn held(&self, at: usize) -> Held {
        self.rows().held.get(at).copied().unwrap_or_default()
    }

    /// The lowest and the highest byte of the channel `at` in each slot of the last 60 s, the newest
    /// last, and its byte now.
    pub(crate) fn past(&self, at: usize) -> Option<(Vec<[u8; 2]>, u8)> {
        self.rows().past.of(at)
    }
}
