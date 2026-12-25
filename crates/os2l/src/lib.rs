//! Finds the beats, the tempo and the reports of the decks that VirtualDJ sends with OS2L in the
//! bytes of one TCP connection, and writes the message that asks for the reports ([`Subscribe`]).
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
mod reports;

pub use reports::{DeckReport, Report, Subscribe};

use json::{Kept, Scan, Step, Value};
use reports::Trigger;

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

/// What one message of VirtualDJ says.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Message<'a> {
    Event(Event),
    /// A `subscribed` message with a report that the desk asked for.
    Report(Report<'a>),
}

/// The value of `evt` in the open message.
#[derive(Clone, Copy)]
enum Evt {
    Beat,
    Song,
    Subscribed,
    Other,
}

/// A beat with no field.
const BARE: Beat = Beat {
    change: false,
    pos: None,
    bpm: None,
};

/// The fields that the decoder reads in the open message.
struct Fields {
    evt: Evt,
    /// `change`, `pos` and `bpm`. A `song` message uses only `bpm`.
    beat: Beat,
    /// `trigger` and `value` of a `subscribed` message. They can come in any order.
    trigger: Option<Trigger>,
    value: Kept,
}

impl Fields {
    const fn new() -> Fields {
        Fields {
            evt: Evt::Other,
            beat: BARE,
            trigger: None,
            value: Kept::new(),
        }
    }

    /// Forgets the fields of the message before.
    fn clear(&mut self) {
        // each field by its name, so a new one does not compile until it is here
        let Self {
            evt,
            beat,
            trigger,
            value,
        } = self;
        *evt = Evt::Other;
        *beat = BARE;
        *trigger = None;
        value.keep(Value::Other);
    }

    /// Keeps one member of the top level. When a key occurs 2 times, the last value holds.
    /// A value of the wrong type gives `None`, or `false` for `change`.
    fn take(&mut self, key: &[u8], value: Value<'_>) {
        match key {
            b"evt" => {
                self.evt = match value {
                    Value::Str(b"beat") => Evt::Beat,
                    Value::Str(b"song") => Evt::Song,
                    Value::Str(b"subscribed") => Evt::Subscribed,
                    Value::Str(_) | Value::Num(_) | Value::Bool(_) | Value::Other => Evt::Other,
                }
            }
            b"change" => self.beat.change = matches!(value, Value::Bool(true)),
            b"pos" => self.beat.pos = value.integer(),
            b"bpm" => self.beat.bpm = value.real(),
            b"trigger" => self.trigger = value.text().and_then(Trigger::named),
            b"value" => self.value.keep(value),
            _ => {}
        }
    }

    /// What the complete message says, if the desk reads it.
    fn message(&self) -> Option<Message<'_>> {
        match self.evt {
            Evt::Beat => Some(Message::Event(Event::Beat(self.beat))),
            Evt::Song => {
                let bpm = self.beat.bpm.filter(|bpm| *bpm > 0.0)?;
                Some(Message::Event(Event::Tempo(bpm)))
            }
            Evt::Subscribed => self
                .trigger?
                .report(self.value.value())
                .map(Message::Report),
            Evt::Other => None,
        }
    }
}

/// What the decoder did with the bytes of one read, for the load of the link (A 186).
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
        reason = "a connection starts with `new`, and no caller needs a default"
    )]
    pub const fn new() -> Decoder {
        Decoder {
            scan: Scan::new(),
            fields: Fields::new(),
        }
    }

    /// Takes the next bytes of the connection, in pieces of any size, and gives each message that
    /// the desk reads, in order. Says how many messages these bytes ended and how many the
    /// grammar stopped.
    pub fn read(&mut self, bytes: &[u8], message: &mut dyn FnMut(Message<'_>)) -> Read {
        let mut read = Read::default();
        let refused = self.scan.refused_load();
        for &byte in bytes {
            let fields = &mut self.fields;
            match self
                .scan
                .step(byte, &mut |key, value| fields.take(key, value))
            {
                Step::Outside | Step::Inside => {}
                Step::Start => self.fields.clear(),
                Step::End => {
                    read.ended_load();
                    if let Some(found) = self.fields.message() {
                        message(found);
                    }
                }
            }
        }
        read.refused = self.scan.refused_load().wrapping_sub(refused);
        read
    }

    /// [`Self::read`], with only the events.
    pub fn push(&mut self, bytes: &[u8], event: &mut dyn FnMut(Event)) -> Read {
        self.read(bytes, &mut |message| {
            if let Message::Event(found) = message {
                event(found);
            }
        })
    }
}
