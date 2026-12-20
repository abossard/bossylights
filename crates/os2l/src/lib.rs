//! Finds the beats and the tempo that VirtualDJ sends with OS2L in the bytes of one TCP connection.
//!
//! OS2L sends each message as one JSON object, with no frame around it (<https://os2l.org>).
//! The decoder finds where each object starts and ends, reads it, and gives each event in order.
//! A message can have any length: the decoder keeps only the state of the scan and the fields that it reads.
//! The decoder knows no socket and no time. It counts the messages that it reads to their end and
//! the messages that the grammar of JSON stops, and the caller times it (A 186).
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

mod json;

use json::{Scan, Step, Value};

/// One beat that VirtualDJ sent.
///
/// The fields come from the beat message of the specification (<https://os2l.org>):
/// `{"evt":"beat","change":false,"pos":42,"bpm":120.0}`.
/// Stock VirtualDJ sends only `{"evt":"beat"}`: all fields are then empty
/// (fork `plugins/os2l/os2lplugin.cpp:457`).
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Beat {
    /// The phase or the tempo changed since the last beat, for example after a jump in the song.
    /// False when the message has no `change`.
    pub change: bool,
    /// The number of the beat in the song, if the message has it.
    /// `pos` modulo 4 is 0 on the first beat of a 4/4 bar, and `pos` modulo 16 is 0 on the
    /// first beat of a phrase of 16 beats. The specification does not say the number of the first beat.
    pub pos: Option<i64>,
    /// The tempo in beats for each minute, if the message has it.
    pub bpm: Option<f32>,
}

/// One event that VirtualDJ sent.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Event {
    /// A `beat` message.
    Beat(Beat),
    /// The tempo of the song in beats for each minute, from a `song` message with a `bpm` above 0
    /// (fork `plugins/os2l/os2lplugin.cpp:465-476`, `plugins/os2l/README.md:108-122`).
    Tempo(f32),
}

/// The value of `evt` in the open message.
#[derive(Clone, Copy)]
enum Evt {
    Beat,
    Song,
    Other,
}

/// The fields that the decoder reads in the open message.
#[derive(Clone, Copy)]
struct Fields {
    evt: Evt,
    /// `change`, `pos` and `bpm`. A `song` message uses only `bpm`.
    beat: Beat,
}

impl Fields {
    const fn new() -> Fields {
        Fields {
            evt: Evt::Other,
            beat: Beat {
                change: false,
                pos: None,
                bpm: None,
            },
        }
    }

    /// Keeps one member of the top level. When a key occurs 2 times, the last value holds.
    /// A value of the wrong type gives `None`, or `false` for `change`.
    fn take(&mut self, key: &[u8], value: Value<'_>) {
        let number = match value {
            Value::Num(number) => Some(number),
            Value::Str(_) | Value::Bool(_) | Value::Other => None,
        };
        match key {
            b"evt" => {
                self.evt = match value {
                    Value::Str(b"beat") => Evt::Beat,
                    Value::Str(b"song") => Evt::Song,
                    Value::Str(_) | Value::Num(_) | Value::Bool(_) | Value::Other => Evt::Other,
                }
            }
            b"change" => self.beat.change = matches!(value, Value::Bool(true)),
            b"pos" => self.beat.pos = number.and_then(json::integer),
            b"bpm" => self.beat.bpm = number.and_then(json::real),
            _ => {}
        }
    }

    /// The event of the complete message, if it has one.
    fn event(&self) -> Option<Event> {
        match self.evt {
            Evt::Beat => Some(Event::Beat(self.beat)),
            Evt::Song => self.beat.bpm.filter(|bpm| *bpm > 0.0).map(Event::Tempo),
            Evt::Other => None,
        }
    }
}

/// What the decoder did with the bytes of one `push`, for the load of the link (A 186).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Read {
    /// The messages that it read to their end, also a message that gives no event.
    pub messages: u32,
    /// The messages that the grammar of JSON stopped before their end. A complete message that
    /// the desk ignores is not refused.
    pub refused: u32,
}

impl Read {
    /// One more message read to its end.
    fn ended_load(&mut self) {
        self.messages = self.messages.saturating_add(1);
    }
}

/// The bytes of one connection.
pub struct Decoder {
    /// Where the scan is in the JSON grammar.
    scan: Scan,
    /// The fields of the open message.
    fields: Fields,
}

impl Decoder {
    /// A decoder for a new connection.
    #[expect(
        clippy::new_without_default,
        reason = "the brief fixes the interface: `new` and `push` only"
    )]
    pub const fn new() -> Decoder {
        Decoder {
            scan: Scan::new(),
            fields: Fields::new(),
        }
    }

    /// Takes the next bytes of the connection, in pieces of any size, and gives each event in order.
    /// Says how many messages these bytes ended and how many the grammar stopped.
    pub fn push(&mut self, bytes: &[u8], event: &mut dyn FnMut(Event)) -> Read {
        let mut read = Read::default();
        let refused = self.scan.refused_load();
        for &byte in bytes {
            let fields = &mut self.fields;
            match self
                .scan
                .step(byte, &mut |key, value| fields.take(key, value))
            {
                Step::Outside | Step::Inside => {}
                Step::Start => self.fields = Fields::new(),
                Step::End => {
                    read.ended_load();
                    if let Some(found) = self.fields.event() {
                        event(found);
                    }
                }
            }
        }
        read.refused = self.scan.refused_load().wrapping_sub(refused);
        read
    }
}
