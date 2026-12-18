//! The reference against the fork. The fork has no program that reads OS2L alone.
//! So each row gives the events that `OS2LPlugin::slotProcessTCPPackets` gives to the beat clock for the same reads,
//! from the code at `qlcplus/plugins/os2l/os2lplugin.cpp:382-520`, with its line.
//!
//! How the fork reads (os2lplugin.cpp):
//! - 392: it adds the bytes of each read of the socket to a left-over buffer.
//! - 394-404: a message is the left-over bytes up to the first `}`, also a `}` in a string or in a nested object.
//! - 405, 412: Qt parses the message. A message that is not a JSON object gives an empty object.
//! - 429-430: an object with no `evt` stops the read of the socket (`return`). The rest waits in the left-over buffer for the next read.
//! - 432, 455-463: a string `evt` with the value `beat` gives one beat. The fork reads no other field of a beat.
//! - 465-512: the fork reads the `bpm` of a `song` message only to write it in the log (474, 489, 502). It gives no tempo.

use os2l::Decoder;

struct Row {
    /// The reads of the socket, in order.
    reads: &'static [&'static str],
    /// The beats that the fork gives after these reads. The fork gives no other event to the beat clock.
    fork: usize,
    /// The line of the fork that sets this result.
    line: &'static str,
    /// Why the crate gives a different number of events, or `None` if it gives the same number.
    cause: Option<&'static str>,
}

const ROWS: &[Row] = &[
    Row {
        reads: &[r#"{"evt":"beat"}"#],
        fork: 1,
        line: "455-463",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"beat","change":false,"pos":42,"bpm":120.0}"#],
        fork: 1,
        line: "428-463",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"btn","name":"fog","state":"on"}"#],
        fork: 0,
        line: "434",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"cmd","id":1,"param":0.5}"#],
        fork: 0,
        line: "444",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"song","name":"Track"}"#],
        fork: 0,
        line: "465",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"song","name":"Track","bpm":128}"#],
        fork: 0,
        line: "474, 489",
        cause: Some("the crate gives the tempo of the song. The fork writes it only in the log"),
    },
    Row {
        reads: &[r#"{"evt":"unknown"}{"evt":"beat"}"#],
        fork: 1,
        line: "514-518",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":1}"#],
        fork: 0,
        line: "432",
        cause: None,
    },
    Row {
        reads: &[r#"{"\u0065vt":"beat"}"#],
        fork: 1,
        line: "405",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"beat","name":"a\"b"}"#],
        fork: 1,
        line: "394",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"beat"}{"evt":"beat"}"#],
        fork: 2,
        line: "390-404",
        cause: None,
    },
    Row {
        reads: &["{\"evt\":\"beat\"}\n{\"evt\":\"beat\"}\n"],
        fork: 2,
        line: "403-405",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"be"#, r#"at"}"#],
        fork: 1,
        line: "392-401",
        cause: None,
    },
    Row {
        reads: &[r#"{"evt":"beat","name":"a}b"}"#],
        fork: 0,
        line: "394",
        cause: Some("the fork ends a message at the first `}`, also in a string"),
    },
    Row {
        reads: &[r#"{"evt":"beat","x":{"y":1}}"#],
        fork: 0,
        line: "394",
        cause: Some("the fork ends a message at the first `}`, also in a nested object"),
    },
    Row {
        reads: &[r#"{"bpm":120}{"evt":"beat"}"#],
        fork: 0,
        line: "429-430",
        cause: Some(
            "a message with no `evt` stops the read: the next beat waits for the next read of the socket",
        ),
    },
    Row {
        reads: &[r#"hello}{"evt":"beat"}"#],
        fork: 0,
        line: "429-430",
        cause: Some(
            "text that is not JSON gives an object with no `evt`: the read stops and the beat waits",
        ),
    },
    Row {
        reads: &[r#"{"evt":"beat"} x{"evt":"beat"}"#],
        fork: 1,
        line: "403",
        cause: Some(
            "the fork parses the bytes before a message with the message: ` x{...}` is not JSON",
        ),
    },
    Row {
        reads: &[r#"[{"evt":"beat"}]"#],
        fork: 0,
        line: "394-412",
        cause: Some(
            "the crate starts a message at each `{` outside a message: it finds the object in the array",
        ),
    },
    Row {
        reads: &[concat!(
            r#"{"evt":"beat","pad":""#,
            "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
            r#""}"#
        )],
        fork: 1,
        line: "392",
        cause: None,
    },
];

#[test]
fn the_crate_and_the_fork_give_the_same_events_or_the_row_says_why() {
    for row in ROWS {
        let mut decoder = Decoder::new();
        let mut events = 0;
        for read in row.reads {
            decoder.push(read.as_bytes(), &mut |_| events += 1);
        }
        let same = events == row.fork;
        println!(
            "os2lplugin.cpp:{:<8} fork {} crate {} {:<5} {:?}",
            row.line,
            row.fork,
            events,
            if same { "same" } else { "other" },
            row.reads
        );
        assert_eq!(
            same,
            row.cause.is_none(),
            "{:?}: crate {events}, fork {}, cause {:?}",
            row.reads,
            row.fork,
            row.cause
        );
    }
}
