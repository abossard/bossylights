//! The reports that the desk asks VirtualDJ for with `subscribe`, and what each `subscribed`
//! message says (VDJ-DECKS).
//!
//! One table names each trigger and how its value reads: [`Subscribe`] writes the triggers of
//! the table, and the decoder finds a trigger in it. So the desk asks for no report that it
//! does not read.

use crate::json::Value;
use core::fmt;

/// What VirtualDJ says about one of its decks.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum DeckReport<'a> {
    /// The path of the song file on the computer of VirtualDJ. Empty when the deck ejects it.
    Path(&'a str),
    Title(&'a str),
    Artist(&'a str),
    /// The length of the song in seconds.
    Length(f64),
    /// The tempo in beats a minute, with the pitch in it.
    Bpm(f64),
    /// The speed in percent: 100 is the speed of the song file.
    Pitch(f64),
    /// The place of the first beat in the song, in ms.
    FirstBeat(f64),
    /// The place in the song, in ms at the speed of the song file.
    Elapsed(f64),
    /// The time to the end of the song, in ms at the pitch.
    Remains(f64),
    /// The place in the song in beats, from its first beat.
    Beat(f64),
    Playing(bool),
    /// Whether the deck has a song.
    Loaded(bool),
    Master(bool),
    /// The volume fader of the deck, from 0 to 1.
    Volume(f64),
    /// Whether the deck plays in a loop.
    Looping(bool),
    /// The start of the loop in the song, in ms.
    LoopIn(f64),
    /// The end of the loop in the song, in ms.
    LoopOut(f64),
    /// Whether the deck plays back.
    Reverse(bool),
    /// Whether a hand touches the jog wheel.
    Touched(bool),
}

/// One `subscribed` message.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Report<'a> {
    /// What VirtualDJ says about the deck with this number, counted from 1.
    Deck(u8, DeckReport<'a>),
    /// From 0, all the way to deck 1, to 1.
    Crossfader(f64),
    /// How many decks VirtualDJ has. For a deck above it VirtualDJ repeats another deck.
    Decks(u8),
}

/// The most decks that the desk asks for, as the QLC+ fork does.
const DECKS: u8 = 4;

/// Reads the value of a trigger. `None` when the value has the wrong type.
type ReadDeck = for<'a> fn(Value<'a>) -> Option<DeckReport<'a>>;
type ReadMixer = for<'a> fn(Value<'a>) -> Option<Report<'a>>;

/// Each trigger of a deck, after its `deck 1 `. VirtualDJ answers a `subscribe` in this order.
/// Later it sends each value that changed, and the BPM of a new song can come before its path.
const OF_A_DECK: [(&str, ReadDeck); 19] = [
    ("get_filepath", |value| value.text().map(DeckReport::Path)),
    ("loaded", |value| value.flag().map(DeckReport::Loaded)),
    ("play", |value| value.flag().map(DeckReport::Playing)),
    ("masterdeck", |value| value.flag().map(DeckReport::Master)),
    ("volume", |value| value.real().map(DeckReport::Volume)),
    ("get_title", |value| value.text().map(DeckReport::Title)),
    ("get_artist", |value| value.text().map(DeckReport::Artist)),
    ("get_bpm", |value| value.real().map(DeckReport::Bpm)),
    ("get_pitch_value", |value| {
        value.real().map(DeckReport::Pitch)
    }),
    ("get_firstbeat", |value| {
        value.real().map(DeckReport::FirstBeat)
    }),
    ("get_songlength", |value| {
        value.real().map(DeckReport::Length)
    }),
    ("loop", |value| value.flag().map(DeckReport::Looping)),
    ("get_loop_in_time", |value| {
        value.real().map(DeckReport::LoopIn)
    }),
    ("get_loop_out_time", |value| {
        value.real().map(DeckReport::LoopOut)
    }),
    ("reverse", |value| value.flag().map(DeckReport::Reverse)),
    ("touchwheel_touch", |value| {
        value.flag().map(DeckReport::Touched)
    }),
    ("get_time elapsed absolute", |value| {
        value.real().map(DeckReport::Elapsed)
    }),
    ("get_time", |value| value.real().map(DeckReport::Remains)),
    ("get_beatpos", |value| value.real().map(DeckReport::Beat)),
];

/// Each trigger that is not of a deck. The desk asks for them first: the number of decks says
/// which of the decks after it count.
const OF_THE_MIXER: [(&str, ReadMixer); 2] = [
    ("get_decks", |value| {
        let decks = u8::try_from(value.integer()?).ok()?;
        Some(Report::Decks(decks))
    }),
    ("crossfader", |value| value.real().map(Report::Crossfader)),
];

/// A trigger that the desk asks for.
#[derive(Clone, Copy)]
pub(crate) enum Trigger {
    Deck(u8, ReadDeck),
    Mixer(ReadMixer),
}

impl Trigger {
    /// The trigger with the text `name`. `None` when the desk does not ask for it.
    pub(crate) fn named(name: &str) -> Option<Self> {
        if let Some((deck, name)) = name
            .strip_prefix("deck ")
            .and_then(|deck| deck.split_once(' '))
        {
            let deck = deck
                .parse()
                .ok()
                .filter(|deck| (1..=DECKS).contains(deck))?;
            Some(Self::Deck(deck, reader(&OF_A_DECK, name)?))
        } else {
            reader(&OF_THE_MIXER, name).map(Self::Mixer)
        }
    }

    /// What VirtualDJ says with `value` for this trigger.
    pub(crate) fn report(self, value: Value<'_>) -> Option<Report<'_>> {
        match self {
            Self::Deck(deck, read) => read(value).map(|said| Report::Deck(deck, said)),
            Self::Mixer(read) => read(value),
        }
    }
}

/// The second value of the row `name` of `table`.
fn reader<Read: Copy>(table: &[(&str, Read)], name: &str) -> Option<Read> {
    let (_, read) = table.iter().find(|(trigger, _)| *trigger == name)?;
    Some(*read)
}

/// The message that asks VirtualDJ for each report of the table, with the time between two
/// reports in ms. VirtualDJ takes it again on the same connection, with another time. `Display`
/// writes it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Subscribe(pub u16);

impl fmt::Display for Subscribe {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        // VirtualDJ reads `frequency` as the time in ms, and takes it as a text.
        let Self(period) = self;
        write!(
            out,
            r#"{{"evt":"subscribe","frequency":"{period}","trigger":["#
        )?;
        let mut comma = "";
        for (name, _) in OF_THE_MIXER {
            write!(out, r#"{comma}"{name}""#)?;
            comma = ",";
        }
        for deck in 1..=DECKS {
            for (name, _) in OF_A_DECK {
                write!(out, r#"{comma}"deck {deck} {name}""#)?;
            }
        }
        out.write_str("]}")
    }
}
