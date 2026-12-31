//! Which connection of VirtualDJ counts: table 1 of `design/round4/DJ-STATES.md`. A calculation.
//!
//! VirtualDJ can connect again before the end of its last connection arrives, and a second VirtualDJ can
//! come and go. The connection that counts keeps its place until it closes, or until another one sends
//! while it is silent.

use std::collections::BTreeMap;

/// A connection that sent nothing for this time is silent, in ns.
const SILENT: i64 = 1_000_000_000;

#[derive(Clone, Copy)]
pub(crate) enum Event {
    Opens,
    /// It sent bytes, at this engine time in ns.
    Sends(i64),
    Closes,
}

#[derive(Default)]
pub(crate) struct Connections {
    /// The number of each open connection, and the engine time at which it sent last.
    open: BTreeMap<u64, Option<i64>>,
    counts: Option<u64>,
}

impl Connections {
    /// The state after `event` of the connection `number`.
    pub(crate) fn step(mut self, number: u64, event: Event) -> Self {
        match event {
            Event::Opens => {
                self.open.insert(number, None);
                self.counts = self.counts.or(Some(number));
            }
            Event::Sends(time) => {
                if self.is_silent(time) {
                    self.counts = Some(number);
                }
                self.open.insert(number, Some(time));
            }
            Event::Closes => {
                self.open.remove(&number);
                if self.counts == Some(number) {
                    let last = (self.open.iter()).max_by_key(|(number, sent)| (**sent, **number));
                    self.counts = last.map(|(number, _)| *number);
                }
            }
        }
        self
    }

    /// The number of the connection that counts.
    pub(crate) fn counts(&self) -> Option<u64> {
        self.counts
    }

    /// When the connection that counts sent last.
    pub(crate) fn sent(&self) -> Option<i64> {
        *self.open.get(&self.counts?)?
    }

    /// Whether the connection that counts is silent at the engine time `time`. One that never sent is
    /// silent at once: it has no values to lose.
    fn is_silent(&self, time: i64) -> bool {
        self.sent().is_none_or(|sent| time - sent >= SILENT)
    }
}
