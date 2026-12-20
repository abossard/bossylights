//! The bytes of one OS2L connection of VirtualDJ become beats of the source VirtualDJ
//! (VDJ-OS2L-LINK).
//!
//! The decoder of the crate `os2l` finds the events in the bytes. A beat message is a beat of
//! the source VirtualDJ with the stamp of its bytes as its own time, its `bpm` as its tempo,
//! and its `change` and `pos`. A song message is the tempo of the song, with no beat. The
//! stamp is the engine time at which the bytes arrive, so each event of one read has the same
//! stamp. The clock decides what a beat means (CLOCK-SOURCE).

use engine_core::{SourceBeat, TempoSource};
use os2l::{Beat, Decoder, Event};
use std::collections::VecDeque;

/// The bytes of one connection of VirtualDJ.
pub struct Connection {
    decoder: Decoder,
}

impl Default for Connection {
    fn default() -> Self {
        Self::new()
    }
}

impl Connection {
    /// A connection that has sent no bytes yet.
    pub const fn new() -> Self {
        Self {
            decoder: Decoder::new(),
        }
    }

    /// Takes the next bytes of the connection, which arrived at the engine time `time` in
    /// nanoseconds since the engine started, in pieces of any size. Adds the beat of each
    /// event that they complete to `beats`, in order.
    pub fn push(&mut self, time: i64, bytes: &[u8], beats: &mut Vec<SourceBeat>) {
        self.decoder.push(bytes, &mut |event| {
            beats.extend(beat_of(event, time));
        });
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

/// The bytes of a connection in virtual time: each piece waits for its engine time.
pub struct Replay {
    connection: Connection,
    /// The engine time of each piece in nanoseconds, and its bytes, in the order they came.
    waiting: VecDeque<(i64, Vec<u8>)>,
}

impl Default for Replay {
    fn default() -> Self {
        Self::new()
    }
}

impl Replay {
    /// A connection with no bytes.
    pub const fn new() -> Self {
        Self {
            connection: Connection::new(),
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
    /// that arrives later waits, and so does each piece after it.
    pub fn arrive(&mut self, until: i64, beats: &mut Vec<SourceBeat>) {
        while let Some((time, bytes)) = self.waiting.front().filter(|(time, _)| *time <= until) {
            self.connection.push(*time, bytes, beats);
            self.waiting.pop_front();
        }
    }
}
