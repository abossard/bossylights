//! The bytes of one OS2L connection of VirtualDJ become beats of the source VirtualDJ
//! (VDJ-OS2L-LINK), and its reports become the mirror of the decks (VDJ-DECKS, `decks.rs`).
//!
//! The decoder of the crate `os2l` finds the events in the bytes. A beat message is a beat of
//! the source VirtualDJ with the stamp of its bytes as its own time, its `bpm` as its tempo,
//! and its `change` and `pos`. A song message is the tempo of the song, with no beat. The
//! stamp is the engine time at which the bytes arrive, so each event of one read has the same
//! stamp. The clock decides what a beat means (CLOCK-SOURCE).
//!
//! Each read also says what the decoder did with its bytes ([`Decoded`]): the messages that it
//! read to their end, the messages that the grammar stopped, and the time it took (A 186). The
//! clock of the computer times the decoder only, and no beat reads it.

use crate::decks::{Line, Reports, VirtualDj};
use engine_core::{Decoded, SourceBeat, TempoSource};
use os2l::{Beat, Decoder, Event, Message};
use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// The bytes of one connection of VirtualDJ. Dropping it ends the connection.
pub struct Connection {
    decoder: Decoder,
    reports: Reports,
    line: Line,
}

impl Connection {
    /// A connection of `virtualdj` that has sent no bytes yet.
    pub fn of(virtualdj: &VirtualDj) -> Self {
        Self {
            decoder: Decoder::new(),
            reports: Reports::default(),
            line: virtualdj.connect(),
        }
    }

    /// Takes the next bytes of the connection, which arrived at the engine time `time` in
    /// nanoseconds since the engine started, in pieces of any size. Adds the beat of each
    /// event that they complete to `beats`, in order, and shows the decks after their last
    /// report. Only the connection that counts gives beats and decks. Says what the decoder did
    /// with the bytes.
    pub fn push(&mut self, time: i64, bytes: &[u8], beats: &mut Vec<SourceBeat>) -> Decoded {
        self.line.heard(time, bytes);
        let (mut reported, before) = (false, beats.len());
        let begun = Instant::now();
        let read = self.decoder.read(bytes, &mut |message| match message {
            Message::Event(event) => beats.extend(beat_of(event, time)),
            Message::Report(report) => {
                self.reports.take(report);
                reported = true;
            }
        });
        let decoded = decoded_load(read, begun.elapsed());
        if !self.line.show(&mut self.reports, reported, time) {
            beats.truncate(before);
        }
        decoded
    }
}

/// What the decoder did with one read, and the `work` that it took.
fn decoded_load(read: os2l::Read, work: Duration) -> Decoded {
    Decoded {
        messages: read.messages,
        refused: read.refused,
        work,
    }
}

/// `first` and `second`, as if one read held both.
fn joined_load(first: Decoded, second: Decoded) -> Decoded {
    Decoded {
        messages: first.messages.saturating_add(second.messages),
        refused: first.refused.saturating_add(second.refused),
        work: first.work.saturating_add(second.work),
    }
}

/// The beat of `event` at the engine time `time`, in nanoseconds. A tempo outside the range
/// of the clock leaves a beat with no tempo, and a song message with no beat.
fn beat_of(event: Event, time: i64) -> Option<SourceBeat> {
    match event {
        Event::Beat(Beat { change, pos, bpm }) => {
            SourceBeat::new(TempoSource::VirtualDJ, time, bpm.map(milli))
                .or_else(|| SourceBeat::new(TempoSource::VirtualDJ, time, None))
                .map(|beat| beat.in_song(pos, change))
        }
        Event::Tempo(bpm) => SourceBeat::song(TempoSource::VirtualDJ, time, milli(bpm)),
    }
}

/// A tempo in thousandths of a beat a minute.
fn milli(bpm: f32) -> u32 {
    (f64::from(bpm) * 1000.0).round() as u32
}

/// The bytes of the connections in virtual time: each piece waits for its engine time. The first
/// piece starts a connection, and an empty piece ends it.
pub struct Replay {
    virtualdj: VirtualDj,
    connection: Option<Connection>,
    /// The engine time of each piece in nanoseconds, and its bytes, in the order they came.
    waiting: VecDeque<(i64, Vec<u8>)>,
}

impl Default for Replay {
    fn default() -> Self {
        Self::new()
    }
}

impl Replay {
    /// The connections of a VirtualDJ that no desk shows, with no bytes.
    pub fn new() -> Self {
        Self::of(&VirtualDj::default())
    }

    /// The connections of `virtualdj`, with no bytes.
    pub fn of(virtualdj: &VirtualDj) -> Self {
        Self {
            virtualdj: virtualdj.clone(),
            connection: None,
            waiting: VecDeque::new(),
        }
    }

    /// Adds a piece of bytes after the pieces that wait. `time` is the engine time at which
    /// it arrives, in nanoseconds since the engine started.
    pub fn give(&mut self, time: i64, bytes: &[u8]) {
        self.waiting.push_back((time, bytes.to_vec()));
    }

    /// Gives the decoder each piece that arrives by the engine time `until`, in nanoseconds,
    /// in the order they came, and adds the beat of each event to `beats`, in order. A piece
    /// that arrives later waits, and so does each piece after it. Says what the decoder did
    /// with all these pieces.
    pub fn arrive(&mut self, until: i64, beats: &mut Vec<SourceBeat>) -> Decoded {
        let mut decoded = Decoded::default();
        while let Some((time, bytes)) = self.waiting.front().filter(|(time, _)| *time <= until) {
            if bytes.is_empty() {
                self.connection = None;
            } else {
                let connection = self
                    .connection
                    .get_or_insert_with(|| Connection::of(&self.virtualdj));
                decoded = joined_load(decoded, connection.push(*time, bytes, beats));
            }
            self.waiting.pop_front();
        }
        decoded
    }
}
