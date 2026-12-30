//! The reports of the decks and of the crossfader at the public interface: what the desk asks for with `subscribe`,
//! and what the decoder gives for each `subscribed` message (VDJ-DECKS).

use os2l::{Beat, DeckReport, Decoder, Event, Message, Report, Subscribe};

/// Each report of a deck: its trigger after `deck 1 `, a value as VirtualDJ writes it, and what the decoder gives.
/// The numbers and the texts come from recordings of the real VirtualDJ. A time is in ms, and the length in seconds.
const OF_A_DECK: &[(&str, &str, DeckReport<'static>)] = &[
    (
        "get_filepath",
        r#""/Music/Jamming.mp3""#,
        DeckReport::Path("/Music/Jamming.mp3"),
    ),
    ("get_title", r#""Jamming""#, DeckReport::Title("Jamming")),
    (
        "get_artist",
        r#""Bob Marley""#,
        DeckReport::Artist("Bob Marley"),
    ),
    ("get_songlength", "406", DeckReport::Length(406.0)),
    ("get_bpm", "125.996948", DeckReport::Bpm(125.996948)),
    ("get_pitch_value", "98.435921", DeckReport::Pitch(98.435921)),
    ("get_firstbeat", "8.276999", DeckReport::FirstBeat(8.276999)),
    (
        "get_time elapsed absolute",
        "30007",
        DeckReport::Elapsed(30007.0),
    ),
    ("get_time", "382207", DeckReport::Remains(382207.0)),
    ("loop", r#""on""#, DeckReport::Looping(true)),
    ("get_loop_in_time", "31882", DeckReport::LoopIn(31882.0)),
    ("get_loop_out_time", "33757", DeckReport::LoopOut(33757.0)),
    ("reverse", r#""on""#, DeckReport::Reverse(true)),
    ("touchwheel_touch", r#""off""#, DeckReport::Touched(false)),
    ("get_beatpos", "-0.007761", DeckReport::Beat(-0.007761)),
    ("play", r#""on""#, DeckReport::Playing(true)),
    ("loaded", r#""off""#, DeckReport::Loaded(false)),
    ("masterdeck", "true", DeckReport::Master(true)),
    ("volume", "0.75", DeckReport::Volume(0.75)),
];

/// Each report that is not of a deck, in the same form.
const OF_THE_MIXER: &[(&str, &str, Report<'static>)] = &[
    ("crossfader", "0.5", Report::Crossfader(0.5)),
    ("get_decks", "2", Report::Decks(2)),
];

/// A title as VirtualDJ writes it, and the text that the decoder gives.
const TITLES: &[(&str, &str)] = &[
    (r#""""#, ""),
    (r#""a\"b}{c\\d""#, r#"a"b}{c\d"#),
    (r#""Tiësto 東京 🎧""#, "Tiësto 東京 🎧"),
    (r#""Ti\u00ebsto \u6771""#, "Tiësto 東"),
    // Half of a pair of `\u` is no character.
    (r#""a\ud83db""#, "a\u{FFFD}b"),
];

/// A path of 1,000 bytes: the desk reads it in full.
static LONG_PATH: [u8; 1000] = [b'a'; 1000];

fn message(trigger: &str, value: &str) -> String {
    format!("{{\"evt\":\"subscribed\",\"trigger\":\"{trigger}\",\"value\":{value}}}\n")
}

/// The bytes of each message, and what the decoder gives for it.
fn rows() -> Vec<(String, Option<Message<'static>>)> {
    let decks = (1..=4).flat_map(|deck| {
        OF_A_DECK.iter().map(move |(trigger, value, said)| {
            let bytes = message(&format!("deck {deck} {trigger}"), value);
            (bytes, Some(Message::Report(Report::Deck(deck, *said))))
        })
    });
    let mixer = OF_THE_MIXER.iter().map(|(trigger, value, report)| {
        let bytes = message(trigger, value);
        (bytes, Some(Message::Report(*report)))
    });
    let titles = TITLES.iter().map(|(value, title)| {
        let said = DeckReport::Title(title);
        let bytes = message("deck 1 get_title", value);
        (bytes, Some(Message::Report(Report::Deck(1, said))))
    });
    let path = str::from_utf8(&LONG_PATH).unwrap();
    let beat = Beat {
        change: false,
        pos: Some(1),
        bpm: None,
    };
    let others = [
        (
            message("deck 1 get_filepath", &format!("\"{path}\"")),
            Some(Message::Report(Report::Deck(1, DeckReport::Path(path)))),
        ),
        // A path that is too long gives no report, and the messages after it do.
        (
            message("deck 1 get_filepath", &format!("\"{path}{path}\"")),
            None,
        ),
        // The desk did not ask for it.
        (message("deck 1 slip_mode", r#""on""#), None),
        (
            r#"{"evt":"beat","pos":1}"#.to_owned(),
            Some(Message::Event(Event::Beat(beat))),
        ),
    ];
    decks.chain(mixer).chain(titles).chain(others).collect()
}

/// The decoder gives the messages `want` for the bytes in the given pieces, in this order, and no other message.
fn gives(pieces: &[&[u8]], want: &[Message<'_>], why: &str) {
    let mut decoder = Decoder::new();
    let mut want = want.iter();
    for piece in pieces {
        decoder.read(piece, &mut |message| {
            assert_eq!(Some(&message), want.next(), "{why}");
        });
    }
    assert_eq!(want.next(), None, "{why}: a message did not come");
}

#[test]
fn each_message_gives_its_report() {
    for (bytes, want) in rows() {
        gives(&[bytes.as_bytes()], want.as_slice(), &bytes);
    }
}

#[test]
fn each_cut_gives_the_same_reports() {
    let (bytes, want): (Vec<String>, Vec<Option<Message<'_>>>) = rows().into_iter().unzip();
    let bytes = bytes.concat().into_bytes();
    let want: Vec<Message<'_>> = want.into_iter().flatten().collect();
    for cut in 0..=bytes.len() {
        let (head, tail) = bytes.split_at(cut);
        gives(&[head, tail], &want, &format!("cut at byte {cut}"));
    }
    let pieces: Vec<&[u8]> = bytes.chunks(1).collect();
    gives(&pieces, &want, "one byte at a time");
}

#[test]
fn the_desk_asks_for_each_report_that_it_reads_and_for_no_other() {
    // The `frequency` is the time between two reports in ms, as a text.
    let text = Subscribe(10).to_string();
    let mut asked: Vec<&str> = text
        .strip_prefix(r#"{"evt":"subscribe","frequency":"10","trigger":["#)
        .and_then(|rest| rest.strip_suffix("]}"))
        .unwrap_or_else(|| panic!("the form of subscribe: {text}"))
        .split(',')
        .map(|trigger| trigger.trim_matches('"'))
        .collect();
    let mut read: Vec<String> = (1..=4)
        .flat_map(|deck| {
            let of_a_deck = OF_A_DECK.iter();
            of_a_deck.map(move |(trigger, ..)| format!("deck {deck} {trigger}"))
        })
        .chain(
            OF_THE_MIXER
                .iter()
                .map(|(trigger, ..)| (*trigger).to_owned()),
        )
        .collect();
    asked.sort_unstable();
    read.sort_unstable();
    assert_eq!(asked, read);
}
