//! The decoder at its public interface: the forms of a message, a stream in pieces, and bytes that are not a message.

use os2l::{Beat, Decoder, Event};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

thread_local! {
    /// The allocations of this thread. Each test has its own thread, so a test counts only its own work.
    static ALLOCATIONS: Cell<usize> = const { Cell::new(0) };
}

struct Counting;

// SAFETY: each method gives its arguments to the allocator of the system with no change,
// and gives back what that allocator gives. So it keeps the contract of `GlobalAlloc`.
#[expect(
    unsafe_code,
    reason = "a test of allocations needs its own allocator, and the trait of an allocator is unsafe"
)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.with(|count| count.set(count.get() + 1));
        // SAFETY: the caller keeps the contract of `alloc` for `layout`.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        // SAFETY: the caller got `pointer` from `alloc` with `layout`, which came from `System`.
        unsafe { System.dealloc(pointer, layout) }
    }

    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        ALLOCATIONS.with(|count| count.set(count.get() + 1));
        // SAFETY: the caller got `pointer` from `alloc` with `layout`, which came from `System`.
        unsafe { System.realloc(pointer, layout, size) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

const BARE: Event = Event::Beat(Beat {
    change: false,
    pos: None,
    bpm: None,
});

fn beat(change: bool, pos: Option<i64>, bpm: Option<f32>) -> Event {
    Event::Beat(Beat { change, pos, bpm })
}

/// The events of the bytes, pushed in the given pieces.
fn events(pieces: &[&[u8]]) -> Vec<Event> {
    let mut decoder = Decoder::new();
    let mut found = Vec::new();
    for piece in pieces {
        decoder.push(piece, &mut |event| found.push(event));
    }
    found
}

/// A message with a string field `pad` first and then `fields`, so that the message has `len` bytes.
fn padded(fields: &str, len: usize) -> Vec<u8> {
    let frame = format!(r#"{{"pad":"",{fields}}}"#);
    format!(r#"{{"pad":"{}",{fields}}}"#, "x".repeat(len - frame.len())).into_bytes()
}

/// A beat message with an array nested `levels` deep in the object, so `levels + 1` containers.
fn nested(levels: usize) -> Vec<u8> {
    format!(
        r#"{{"evt":"beat","x":{}{}}}"#,
        "[".repeat(levels),
        "]".repeat(levels)
    )
    .into_bytes()
}

/// One message, its source and its events.
fn forms() -> Vec<(&'static str, Vec<u8>, Vec<Event>)> {
    let spec = "https://os2l.org";
    let fork = "qlcplus plugins/os2l";
    let none = Vec::new;
    let case = |source: &'static str, text: &str, found: Vec<Event>| {
        (source, text.as_bytes().to_vec(), found)
    };
    vec![
        // The forms of the specification and of the fork.
        case(
            spec,
            r#"{"evt":"beat","change":false,"pos":42,"bpm":120.0}"#,
            vec![beat(false, Some(42), Some(120.0))],
        ),
        case(
            spec,
            r#"{"evt":"beat","change":true,"pos":0,"bpm":128.5,"strength":75.5}"#,
            vec![beat(true, Some(0), Some(128.5))],
        ),
        case("os2lplugin.cpp:457", r#"{"evt":"beat"}"#, vec![BARE]),
        case(
            spec,
            r#"{"evt":"btn","name":"blackout","state":"on"}"#,
            none(),
        ),
        case(
            spec,
            r#"{"evt":"btn","name":"fog","page":"*","state":"off"}"#,
            none(),
        ),
        case(spec, r#"{"evt":"cmd","id":42,"param":100.0}"#, none()),
        case(
            "os2lplugin.cpp:465",
            r#"{"evt":"song","name":"Track","artist":"Artist","bpm":128,"deck":1}"#,
            vec![Event::Tempo(128.0)],
        ),
        case(
            "README.md:108-122",
            r#"{"evt":"song","name":"Track","status":"play","bpm":0}"#,
            none(),
        ),
        case(fork, r#"{"bpm":"124","evt":"song"}"#, none()),
        case(fork, r#"{"bpm":123.5,"evt":"song","bpm":-1}"#, none()),
        case(
            spec,
            r#"{"evt":"feedback","name":"program1","state":"on"}"#,
            none(),
        ),
        case("os2lplugin.cpp:514", r#"{"evt":"unknown"}"#, none()),
        case("os2lplugin.cpp:429", r#"{"bpm":120}"#, none()),
        case("os2lplugin.cpp:432", r#"{"evt":1}"#, none()),
        case(
            fork,
            r#"{"bpm":120,"evt":"beat"}"#,
            vec![beat(false, None, Some(120.0))],
        ),
        case(
            fork,
            r#"{"evt":"beat","change":"yes","pos":"42","bpm":null,"strength":true}"#,
            vec![BARE],
        ),
        case(
            fork,
            r#"{"evt":"beat","bpm":1,"bpm":2}"#,
            vec![beat(false, None, Some(2.0))],
        ),
        // Strings: escapes, an escaped quote, braces in a string.
        case(fork, r#"{"\u0065vt":"be\u0061t"}"#, vec![BARE]),
        case(fork, r#"{"evt":"be\"at"}"#, none()),
        case(
            fork,
            r#"{"evt":"beat","name":"a \"quoted\" } { text"}"#,
            vec![BARE],
        ),
        case(
            fork,
            r#"{"evt":"beat","x":"}{","pos":3}"#,
            vec![beat(false, Some(3), None)],
        ),
        case(
            fork,
            r#"{"evt":"beat","x":"\\","pos":4}"#,
            vec![beat(false, Some(4), None)],
        ),
        case(fork, r#"{"evt":"beat","x":"\b\f\n\r\t\/"}"#, vec![BARE]),
        case(fork, "{\"evt\":\"beat\",\"x\":\"tab\there\"}", none()),
        case(fork, r#"{"evt":"beat","x":"\q"}"#, none()),
        case(fork, r#"{"evt":"beat","x":"\u00g0"}"#, none()),
        // A nested value that the decoder steps over.
        case(
            fork,
            r#"{"evt":"beat","x":{"evt":"btn","y":[1,{"z":"}"}]},"pos":7}"#,
            vec![beat(false, Some(7), None)],
        ),
        case(
            fork,
            r#"{"evt":"beat","list":[1, 2, [3], [], {}],"bpm":99}"#,
            vec![beat(false, None, Some(99.0))],
        ),
        case(fork, r#"{"evt":"beat","x":[1}"#, none()),
        // A number in each JSON form.
        case(
            fork,
            r#"{"evt":"beat","pos":-1,"bpm":0}"#,
            vec![beat(false, Some(-1), Some(0.0))],
        ),
        case(
            fork,
            r#"{"evt":"beat","pos":4.2e1,"bpm":-0.5}"#,
            vec![beat(false, Some(42), Some(-0.5))],
        ),
        case(
            fork,
            r#"{"evt":"beat","pos":1E2,"bpm":1.25e2}"#,
            vec![beat(false, Some(100), Some(125.0))],
        ),
        case(
            fork,
            r#"{"evt":"beat","pos":1e+2,"bpm":125E-1}"#,
            vec![beat(false, Some(100), Some(12.5))],
        ),
        case(
            fork,
            r#"{"evt":"beat","pos":100.0,"bpm":1e400}"#,
            vec![beat(false, Some(100), None)],
        ),
        case(fork, r#"{"evt":"beat","pos":4.5}"#, vec![BARE]),
        case(
            fork,
            r#"{"evt":"beat","pos":99999999999999999999}"#,
            vec![BARE],
        ),
        case(
            fork,
            r#"{"evt":"beat","pos":-9223372036854775808}"#,
            vec![beat(false, Some(i64::MIN), None)],
        ),
        case(fork, r#"{"evt":"beat","bpm":01}"#, none()),
        case(fork, r#"{"evt":"beat","bpm":.5}"#, none()),
        case(fork, r#"{"evt":"beat","bpm":+1}"#, none()),
        case(fork, r#"{"evt":"beat","bpm":1.}"#, none()),
        case(fork, r#"{"evt":"beat","bpm":-}"#, none()),
        case(fork, r#"{"evt":"beat","bpm":1e}"#, none()),
        case(fork, r#"{"evt":"beat","bpm":tru}"#, none()),
        case(
            fork,
            r#"{"evt":"beat","pos":123456789012345678901234567890123}"#,
            vec![BARE],
        ),
        // A message of any length, and the depth of nesting.
        (
            "song of 2000 bytes",
            padded(
                r#""evt":"song","artist":"Artist","bpm":126.5,"deck":2"#,
                2000,
            ),
            vec![Event::Tempo(126.5)],
        ),
        (
            "song of 2000 bytes, no bpm",
            padded(r#""evt":"song","name":"Track","deck":2"#, 2000),
            none(),
        ),
        (
            "beat of 5000 bytes",
            padded(
                r#""deck":1,"list":[1,{"evt":"song","bpm":99}],"evt":"beat","name":"a \"b\" }","pos":7,"bpm":128"#,
                5000,
            ),
            vec![beat(false, Some(7), Some(128.0))],
        ),
        ("64 levels", nested(63), vec![BARE]),
        ("65 levels", nested(64), none()),
    ]
}

/// Bytes with many messages and bytes that are not a message, and their events.
fn streams() -> Vec<(&'static str, Vec<u8>, Vec<Event>)> {
    let beat_pos = |pos| beat(false, Some(pos), None);
    let mut all_bytes: Vec<u8> = (0..=255).collect();
    all_bytes.extend_from_slice(br#"{"evt":"beat","pos":1}"#);
    let mut deep = nested(200);
    deep.extend_from_slice(br#"{"evt":"beat","pos":3}"#);
    let case =
        |name: &'static str, text: &str, found: Vec<Event>| (name, text.as_bytes().to_vec(), found);
    vec![
        case(
            "joined",
            r#"{"evt":"beat","pos":1}{"evt":"beat","pos":2}"#,
            vec![beat_pos(1), beat_pos(2)],
        ),
        case(
            "white space",
            "\r\n {\"evt\":\"beat\",\"pos\":1} \n\t{ \"evt\" : \"beat\" ,\n\"pos\" : 2 }\n",
            vec![beat_pos(1), beat_pos(2)],
        ),
        case(
            "other events",
            r#"{"evt":"btn","name":"a","state":"on"}{"evt":"beat","pos":1}{"evt":"cmd","id":1,"param":5}{"evt":"beat","pos":2}"#,
            vec![beat_pos(1), beat_pos(2)],
        ),
        case(
            "text",
            r#"hello {"evt":"beat","pos":1} world} ] "x" {"evt":"beat","pos":2}"#,
            vec![beat_pos(1), beat_pos(2)],
        ),
        case(
            "open brace in text",
            r#"abc { xyz {"evt":"beat","pos":1}"#,
            vec![beat_pos(1)],
        ),
        case(
            "cut message",
            r#"{"evt":"beat"{"evt":"beat","pos":1}"#,
            vec![beat_pos(1)],
        ),
        case("cut string", r#"{"evt":"be{"evt":"beat","pos":1}"#, vec![]),
        case("array", r#"[{"evt":"beat","pos":1}]"#, vec![beat_pos(1)]),
        ("all byte values", all_bytes, vec![beat_pos(1)]),
        ("too deep", deep, vec![beat_pos(3)]),
    ]
}

#[test]
fn each_form_gives_its_events() {
    for (source, bytes, want) in forms().into_iter().chain(streams()) {
        assert_eq!(
            events(&[&bytes]),
            want,
            "{source}: {}",
            String::from_utf8_lossy(&bytes)
        );
    }
}

#[test]
fn each_cut_gives_the_same_events() {
    let (stream, whole): (Vec<Vec<u8>>, Vec<Vec<Event>>) = forms()
        .into_iter()
        .chain(streams())
        .map(|(_, bytes, want)| (bytes, want))
        .unzip();
    let (stream, whole) = (stream.concat(), whole.concat());
    assert_eq!(events(&[&stream]), whole, "all forms joined");
    for cut in 0..=stream.len() {
        let (head, tail) = stream.split_at(cut);
        assert_eq!(events(&[head, tail]), whole, "cut at byte {cut}");
    }
    let bytes: Vec<&[u8]> = stream.chunks(1).collect();
    assert_eq!(events(&bytes), whole, "one byte at a time");
}

/// The count of events and the count of allocations of this thread, while the decoder reads the bytes in pieces of 19 bytes.
fn count(bytes: &[u8]) -> (usize, usize) {
    let mut decoder = Decoder::new();
    let mut events = 0;
    let before = ALLOCATIONS.with(Cell::get);
    for piece in bytes.chunks(19) {
        decoder.push(piece, &mut |event| {
            std::hint::black_box(event);
            events += 1;
        });
    }
    (events, ALLOCATIONS.with(Cell::get) - before)
}

#[test]
fn a_longer_stream_allocates_as_often_as_a_short_stream() {
    let short: Vec<u8> = forms()
        .into_iter()
        .chain(streams())
        .flat_map(|(_, bytes, _)| bytes)
        .collect();
    let long = short.repeat(2);
    let before = ALLOCATIONS.with(Cell::get);
    let (events, allocations) = count(&short);
    let (events_twice, allocations_twice) = count(&long);
    println!(
        "size_of::<Decoder>() = {} bytes; {} bytes, {events} events: {allocations} allocations; {} bytes, {events_twice} events: {allocations_twice} allocations",
        core::mem::size_of::<Decoder>(),
        short.len(),
        long.len(),
    );
    assert!(events > 0, "the stream has events");
    assert_eq!(events_twice, 2 * events);
    assert_eq!(allocations_twice, allocations);
    assert!(before > 0, "the allocator counts: the streams allocate");
}
