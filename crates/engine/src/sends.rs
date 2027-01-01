//! The debug mode of each output (Q50): the last bytes that each open device took, by the
//! kind it was opened for. The output thread copies them into atomics as it hands them to
//! the device; the replies read them. Off the tick: the opening workers note.

use crate::Open;
use engine_core::{ADDRESSES, Outcome, OutputKind};
use outputs::{Device, Limits, Reading};
use std::sync::atomic::{AtomicU8, AtomicU64, AtomicUsize, Ordering, fence};
use std::sync::{Arc, PoisonError, Weak};

/// How often a reader tries again while the output thread writes a frame.
const TRIES: usize = 64;

/// Where a device opened for a kind notes its last bytes.
type Noted = (OutputKind, Weak<Last>);

/// Each open device's last bytes, by its kind. A device that is gone has none here.
#[derive(Clone, Default)]
#[expect(
    clippy::disallowed_types,
    reason = "the opening workers and the replies lock it, never the tick or an output thread"
)]
pub struct Sends(Arc<std::sync::Mutex<Vec<Noted>>>);

impl Sends {
    /// `open`, with each device it opens noting the bytes it takes.
    pub(crate) fn noting(mut open: Open) -> (Self, Open) {
        let sends = Self::default();
        let noted = sends.clone();
        let noting: Open = Box::new(move |kind| {
            let device = open(kind)?;
            let last = Arc::new(Last::new(
                usize::from(device.limits().universes) * ADDRESSES,
            ));
            noted.note(kind, Arc::downgrade(&last));
            Ok(Box::new(Noting { device, last }) as Box<dyn Device>)
        });
        (sends, noting)
    }

    fn note(&self, kind: OutputKind, last: Weak<Last>) {
        let mut sends = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // The newest device of a kind wins, as in `Readings`.
        sends.retain(|(noted, last)| *noted != kind && last.strong_count() > 0);
        sends.push((kind, last));
    }

    /// The last bytes that the device opened for `kind` took, in route order. Empty until
    /// it takes a frame; `None` when no device of that kind is open.
    pub fn last(&self, kind: OutputKind) -> Option<Vec<u8>> {
        let last = {
            let sends = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            sends
                .iter()
                .find(|(noted, _)| *noted == kind)
                .and_then(|(_, last)| last.upgrade())
        }?;
        Some(last.read())
    }
}

/// One device's last bytes. One writer, the output thread; a turn that is odd while it
/// writes tells a reader to try again.
struct Last {
    turn: AtomicU64,
    length: AtomicUsize,
    bytes: Box<[AtomicU8]>,
}

impl Last {
    fn new(most: usize) -> Self {
        Self {
            turn: AtomicU64::new(0),
            length: AtomicUsize::new(0),
            bytes: (0..most).map(|_| AtomicU8::new(0)).collect(),
        }
    }

    /// On the output thread: never waits, never allocates.
    fn write(&self, stream: &[u8]) {
        self.turn.fetch_add(1, Ordering::Relaxed);
        fence(Ordering::Release);
        for (to, byte) in self.bytes.iter().zip(stream) {
            to.store(*byte, Ordering::Relaxed);
        }
        self.length
            .store(stream.len().min(self.bytes.len()), Ordering::Relaxed);
        self.turn.fetch_add(1, Ordering::Release);
    }

    /// A whole frame, or after [`TRIES`] the last copy, which can mix two frames.
    fn read(&self) -> Vec<u8> {
        let mut copy = Vec::new();
        for _ in 0..TRIES {
            let before = self.turn.load(Ordering::Acquire);
            copy.clear();
            let length = self.length.load(Ordering::Relaxed);
            copy.extend(
                self.bytes
                    .iter()
                    .take(length)
                    .map(|byte| byte.load(Ordering::Relaxed)),
            );
            fence(Ordering::Acquire);
            if before.is_multiple_of(2) && self.turn.load(Ordering::Relaxed) == before {
                break;
            }
            std::thread::yield_now();
        }
        copy
    }
}

/// A device that notes each frame that it takes and does not drop.
struct Noting {
    device: Box<dyn Device>,
    last: Arc<Last>,
}

impl Device for Noting {
    fn limits(&self) -> Limits {
        self.device.limits()
    }

    fn reconnects_itself(&self) -> bool {
        self.device.reconnects_itself()
    }

    fn reading(&self) -> Reading {
        self.device.reading()
    }

    fn finish_route(&mut self) {
        self.device.finish_route();
    }

    fn wait_ready(&mut self) {
        self.device.wait_ready();
    }

    fn terminate(&mut self) {
        self.device.terminate();
    }

    fn take_last(&mut self, stream: &[u8]) {
        self.device.take_last(stream);
        self.last.write(stream);
    }

    fn take(&mut self, stream: &[u8]) -> Outcome {
        let outcome = self.device.take(stream);
        if outcome != Outcome::Dropped {
            self.last.write(stream);
        }
        outcome
    }
}
