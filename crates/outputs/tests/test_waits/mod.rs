//! A wait of a test in `crates/engine/tests/` and `crates/outputs/tests/` lasts until its event.
//! No wait has a deadline from the clock of the computer, no timeout is a limit, no test sleeps, and a test gate lets go when it drops.
//! A test reads each frame as a delta from the frame that it starts at, and it measures a room until the engine refuses.
//! A slow run waits and does not fail. The scan reads the folders as they are on disk, this file too.
//! Each test target of the 2 folders has this module, and a warning fails its build. So a change of a file of the 2 folders runs the scan.

#![allow(
    clippy::disallowed_methods,
    reason = "the scan reads the sources of the tests; it is not the tick thread (only the engine bans file reads)"
)]

use std::fs;
use std::path::{Path, PathBuf};

/// The folders of the tests, as paths from `crates/`.
const TREES: [&str; 2] = ["engine/tests", "outputs/tests"];

/// The read times that stay, with the file of each. The short read slice of the DMX USB Pro reader lets a loop look again.
/// The end of the fake DMX USB Pro has no limit for a read: `set_timeout` has no `None`, so it gets the longest time.
/// A file that is not here has no read time, or `None`.
const READ_TIMES: [(&str, &[&str]); 2] = [
    (
        "outputs/tests/dmx_usb_pro.rs",
        &["Duration::from_millis(5)"],
    ),
    ("outputs/tests/common/mod.rs", &["Duration::MAX"]),
];

/// The tests with a gate: a device that waits until the test lets it go.
/// Each test gate lets go when it drops, and it drops before the engine or the device does: its guard is made after the call that starts them.
/// The columns are the file, the test and the call that starts the engine or the device.
const GATES: [(&str, &str, &str); 4] = [
    (
        "engine/tests/health.rs",
        "a_returned_failure_counts_an_outage_only_in_its_own_generation",
        "Desk::with_open(",
    ),
    (
        "engine/tests/health.rs",
        "scorecard_stamps_the_admission_and_the_device_handoff",
        "Engine::start_stepped_measured(",
    ),
    (
        "engine/tests/lane.rs",
        "a_new_kind_sends_only_its_newest_frame_once_the_old_device_ended",
        "Engine::start_stepped(",
    ),
    (
        "outputs/tests/dmx_usb_pro.rs",
        "a_finish_the_opener_gave_up_on_still_ends_before_the_new_route_is_written",
        "DmxUsbPro::open(",
    ),
];

/// The code of one Rust file, with no comment: a comment that names a limit is no limit.
struct Source {
    name: String,
    code: String,
}

/// The kind of a call with the word `timeout` in its name.
#[derive(Clone, Copy, PartialEq)]
enum Wait {
    Plain,
    Receive,
    Read,
}

fn is_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn find_all(text: &str, needle: &str) -> Vec<usize> {
    text.match_indices(needle).map(|(at, _)| at).collect()
}

/// True when no letter, digit or underscore is before `at`.
fn bounded_before(text: &str, at: usize) -> bool {
    text[..at].chars().next_back().is_none_or(|c| !is_word(c))
}

/// The first place of `needle` that no letter, digit or underscore is before.
fn find_bounded(text: &str, needle: &str) -> Option<usize> {
    find_all(text, needle)
        .into_iter()
        .find(|&at| bounded_before(text, at))
}

/// The first place of `word` as a whole word.
fn find_word(text: &str, word: &str) -> Option<usize> {
    find_all(text, word).into_iter().find(|&at| {
        bounded_before(text, at)
            && text[at + word.len()..]
                .chars()
                .next()
                .is_none_or(|c| !is_word(c))
    })
}

/// The line of `at` from `at` on, shortened: the text that a message shows.
fn snippet(text: &str, at: usize) -> String {
    text[at..]
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .chars()
        .take(80)
        .collect()
}

/// Each Rust file under `dir`. A folder `target` has no source.
fn rust_files(dir: &Path) -> Vec<PathBuf> {
    let mut entries: Vec<PathBuf> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    entries.sort();
    entries
        .into_iter()
        .flat_map(|path| {
            if path.is_dir() {
                if path.file_name().is_some_and(|name| name == "target") {
                    vec![]
                } else {
                    rust_files(&path)
                }
            } else if path.extension().is_some_and(|extension| extension == "rs") {
                vec![path]
            } else {
                vec![]
            }
        })
        .collect()
}

/// The text of a line without its line comment. A comment starts at `//` at the start of the line or after a space.
fn without_line_comment(line: &str) -> &str {
    let mut from = 0;
    while let Some(found) = line[from..].find("//") {
        let at = from + found;
        if line[..at]
            .chars()
            .next_back()
            .is_none_or(char::is_whitespace)
        {
            return &line[..at];
        }
        from = at + 1;
    }
    line
}

/// The code of a Rust source with no comment.
fn code_of(source: &str) -> String {
    let (open, close) = (concat!("/", "*"), concat!("*", "/"));
    let mut text = String::new();
    let mut rest = source;
    while let Some(start) = rest.find(open) {
        let Some(end) = rest[start + open.len()..].find(close) else {
            break;
        };
        text.push_str(&rest[..start]);
        rest = &rest[start + open.len() + end + close.len()..];
    }
    text.push_str(rest);
    text.split('\n')
        .map(without_line_comment)
        .collect::<Vec<_>>()
        .join("\n")
}

/// The code of each Rust file of the folders of the tests, with its name from `crates/`.
fn sources() -> Vec<Source> {
    let crates = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let sources: Vec<Source> = TREES
        .iter()
        .flat_map(|tree| rust_files(&crates.join(tree)))
        .map(|path| Source {
            name: path
                .strip_prefix(crates)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/"),
            code: code_of(&fs::read_to_string(&path).unwrap()),
        })
        .collect();
    assert!(
        !sources.is_empty(),
        "{} have Rust files",
        TREES.join(" and ")
    );
    sources
}

/// A deadline from the clock of the computer: the guard of a hang, a comparison with the time since a start, the time left until a limit, or a time in the future.
/// A wait of a test lasts until its event.
fn deadlines(code: &str) -> Vec<String> {
    let mut found = Vec::new();
    let hang = concat!("HANG_", "GUARD");
    for at in find_all(code, hang) {
        if bounded_before(code, at)
            && code[at + hang.len()..]
                .chars()
                .next()
                .is_none_or(|c| !is_word(c))
        {
            found.push(snippet(code, at));
        }
    }
    // The time since a start, compared with a number: the call, then `<` or `>`.
    let since = concat!(".ela", "psed()");
    for at in find_all(code, since) {
        if code[at + since.len()..]
            .trim_start()
            .starts_with(['<', '>'])
        {
            found.push(snippet(code, at));
        }
    }
    // A comparison, not an arrow, then the time since a start: `<` or `>`, an optional `=`, then a path that ends with the call.
    let call = concat!("ela", "psed");
    let now = concat!("Instant", "::now()");
    for (at, c) in code.char_indices() {
        if !matches!(c, '<' | '>') || code[..at].ends_with(['=', '-']) {
            continue;
        }
        let rest = code[at + 1..]
            .strip_prefix('=')
            .unwrap_or(&code[at + 1..])
            .trim_start();
        let run = rest
            .find(|c: char| !(is_word(c) || c == ':' || c == '.'))
            .unwrap_or(rest.len());
        let (path, after) = rest.split_at(run);
        let since_start = after.starts_with("()")
            && path
                .strip_suffix(call)
                .is_some_and(|head| head.chars().next_back().is_none_or(|c| !is_word(c)));
        let from_now = rest
            .strip_prefix("std::time::")
            .unwrap_or(rest)
            .starts_with(now);
        if since_start || from_now {
            found.push(snippet(code, at));
        }
    }
    // The time left until a limit: `saturating_sub(` and the time since a start before the next `;`.
    let left = concat!("saturating_", "sub(");
    for at in find_all(code, left) {
        let segment = &code[at + left.len()..];
        let segment = &segment[..segment.find(';').unwrap_or(segment.len())];
        if find_all(segment, concat!("ela", "psed()"))
            .into_iter()
            .any(|inside| bounded_before(segment, inside))
        {
            found.push(snippet(code, at));
        }
    }
    // A time in the future: the time of now, then `+`, `<` or `>`.
    for at in find_all(code, now) {
        if bounded_before(code, at)
            && code[at + now.len()..]
                .trim_start()
                .starts_with(['+', '<', '>'])
        {
            found.push(snippet(code, at));
        }
    }
    found
}

/// A wait of 2 s or more. A time of 1 s is the time of the simulated clock: `health.rs` and `sequence_admission.rs`.
fn long_waits(code: &str) -> Vec<String> {
    let call = "Duration::from_secs(";
    find_all(code, call)
        .into_iter()
        .filter(|&at| bounded_before(code, at))
        .filter(|&at| {
            let mut digits = code[at + call.len()..].trim_start().chars();
            match (digits.next(), digits.next()) {
                (Some('2'..='9'), _) => true,
                (Some(first), Some(second)) => first.is_ascii_digit() && second.is_ascii_digit(),
                _ => false,
            }
        })
        .map(|at| snippet(code, at))
        .collect()
}

/// True when `text` starts with a number that is not 0, after spaces.
fn starts_with_count(text: &str) -> bool {
    text.trim_start()
        .starts_with(|c: char| ('1'..='9').contains(&c))
}

/// Each call of a function with the name `sleep`: `thread::sleep(`, `std::thread::sleep(` or `time::sleep(`.
/// A loop that looks again lets the other threads run, and a wait lasts until its event.
fn sleeps(code: &str) -> Vec<String> {
    let name = concat!("sle", "ep");
    find_all(code, name)
        .into_iter()
        .filter(|&at| {
            bounded_before(code, at) && code[at + name.len()..].trim_start().starts_with('(')
        })
        .map(|at| snippet(code, at))
        .collect()
}

/// A frame of a mock that a test names by its absolute count: the count of frames compared with a number,
/// or a number as the frame of `first_channel_of` or `lit_of`. The count of frames depends on the threads,
/// so a test names a frame as a delta from the frame that it starts at.
fn absolute_frames(code: &str) -> Vec<String> {
    let mut found = Vec::new();
    let count = concat!("frames", "()");
    for at in find_all(code, count) {
        let rest = code[at + count.len()..].trim_start();
        let compared = ["==", "!=", ">=", "<=", ">", "<"]
            .iter()
            .find_map(|operator| rest.strip_prefix(operator));
        if bounded_before(code, at) && compared.is_some_and(starts_with_count) {
            found.push(snippet(code, at));
        }
    }
    for call in [concat!("first_channel", "_of("), concat!("lit", "_of(")] {
        for at in find_all(code, call) {
            if bounded_before(code, at)
                && first_argument(code, at + call.len()).parse::<u64>().is_ok()
            {
                found.push(snippet(code, at));
            }
        }
    }
    found
}

/// A room that a test assumes its setup took: a limit of the engine or the count of the return entries, then `-` and a number.
/// A test measures a room: it sends until the engine refuses.
fn assumed_rooms(code: &str) -> Vec<String> {
    ["QUEUE", "MAX_OUTPUTS", "returns"]
        .iter()
        .flat_map(|name| {
            find_all(code, name).into_iter().filter(move |&at| {
                let rest = &code[at + name.len()..];
                bounded_before(code, at)
                    && !rest.starts_with(is_word)
                    && rest
                        .trim_start()
                        .strip_prefix('-')
                        .is_some_and(starts_with_count)
            })
        })
        .map(|at| snippet(code, at))
        .collect()
}

/// The kind of the call with `timeout(` at `at`: `timeout(`, `recv_timeout(`, `set_timeout(`, `set_read_timeout(` or `set_write_timeout(`. None for another name.
fn wait_at(code: &str, at: usize) -> Option<Wait> {
    let before = &code[..at];
    let named = |prefix: &str| {
        before
            .strip_suffix(prefix)
            .is_some_and(|head| head.chars().next_back().is_none_or(|c| !is_word(c)))
    };
    if bounded_before(code, at) {
        Some(Wait::Plain)
    } else if named("recv_") {
        Some(Wait::Receive)
    } else if named("set_") || named("set_read_") || named("set_write_") {
        Some(Wait::Read)
    } else {
        None
    }
}

/// The first argument of the call whose `(` is before `from`, with its spaces made single.
fn first_argument(code: &str, from: usize) -> String {
    let mut depth = 0usize;
    let mut end = code.len();
    for (at, c) in code[from..].char_indices() {
        match c {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' if depth == 0 => {
                end = from + at;
                break;
            }
            ')' | ']' | '}' => depth -= 1,
            ',' if depth == 0 => {
                end = from + at;
                break;
            }
            _ => {}
        }
    }
    code[from..end]
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// The first argument of each call of `kind` with the word `timeout` in its name.
fn timeout_arguments(code: &str, kind: Wait) -> Vec<String> {
    let call = concat!("time", "out(");
    find_all(code, call)
        .into_iter()
        .filter(|&at| wait_at(code, at) == Some(kind))
        .map(|at| first_argument(code, at + call.len()))
        .collect()
}

/// The body of the function `name`, with its braces. An empty text if the code has no such function.
fn body_of<'a>(code: &'a str, name: &str) -> &'a str {
    let Some(at) = find_all(code, "fn").into_iter().find_map(|at| {
        let rest = code[at + 2..].trim_start();
        let spaced = code[at + 2..].starts_with(char::is_whitespace);
        let after = rest.strip_prefix(name)?.trim_start();
        (bounded_before(code, at) && spaced && after.starts_with(['(', '<'])).then_some(at)
    }) else {
        return "";
    };
    let Some(open) = code[at..].find('{').map(|found| at + found) else {
        return "";
    };
    let mut depth = 0usize;
    for (offset, c) in code[open..].char_indices() {
        match c {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return &code[open..open + offset + 1];
                }
            }
            _ => {}
        }
    }
    &code[open..]
}

/// True when a body stores a value, sends one, drops one, takes one or swaps one: the call of a name that lets go.
fn lets_go(body: &str) -> bool {
    let call = |name: &str| {
        find_all(body, &format!("{name}("))
            .into_iter()
            .any(|at| bounded_before(body, at))
    };
    let fetch = find_all(body, "fetch_").into_iter().any(|at| {
        let word = &body[at + 6..];
        let length = word.find(|c: char| !is_word(c)).unwrap_or(word.len());
        bounded_before(body, at) && length > 0 && word[length..].starts_with('(')
    });
    ["store", "send", "drop", "take", "swap"]
        .iter()
        .any(|name| call(name))
        || fetch
}

/// The name of the type that the text after `impl` gives a `Drop` for, when the text is `Drop for Name` with optional generics before it.
fn drop_type(after_impl: &str) -> Option<&str> {
    let mut rest = after_impl;
    if rest.starts_with('<') {
        let end = rest.find(['>', '{'])?;
        rest = rest[end..].strip_prefix('>')?;
    }
    let rest = rest.trim_start();
    let rest = rest.strip_prefix("Drop")?;
    let rest = rest.strip_prefix(char::is_whitespace)?.trim_start();
    let rest = rest.strip_prefix("for")?;
    let rest = rest.strip_prefix(char::is_whitespace)?.trim_start();
    let length = rest.find(|c: char| !is_word(c)).unwrap_or(rest.len());
    (length > 0 && rest[length..].contains('{')).then(|| &rest[..length])
}

/// The types in `code` with a `Drop` that lets go of something: its `drop` stores a value, sends one, drops one or takes one.
fn guards_in(code: &str) -> Vec<String> {
    find_all(code, "impl")
        .into_iter()
        .filter(|&at| bounded_before(code, at))
        .filter(|&at| code[at + 4..].starts_with(|c: char| c.is_whitespace() || c == '<'))
        .filter_map(|at| {
            drop_type(&code[at + 4..])
                .filter(|_| lets_go(body_of(&code[at..], "drop")))
                .map(str::to_string)
        })
        .collect()
}

/// No test of the engine or of the outputs has a deadline from the clock of the computer or a wait of 2 s or more.
/// The guard of a hang is not a name that the files give any more.
#[test]
fn no_test_of_the_engine_or_the_outputs_waits_for_a_deadline_or_a_long_wait() {
    let sources = sources();
    let mut problems = Vec::new();
    for Source { name, code } in &sources {
        problems.extend(
            deadlines(code)
                .into_iter()
                .map(|found| format!("{name} has a deadline that no requirement gives: {found}")),
        );
        problems.extend(
            long_waits(code)
                .into_iter()
                .map(|found| format!("{name} has a wait of 2 s or more: {found}")),
        );
    }
    let common = sources
        .iter()
        .find(|source| source.name == "outputs/tests/common/mod.rs");
    assert!(
        common.is_some(),
        "outputs/tests/common/mod.rs is one of the files of the scan"
    );
    if common.is_some_and(|source| source.code.contains(concat!("HANG_", "GUARD"))) {
        problems.push("outputs/tests/common/mod.rs has the guard of a hang".to_string());
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// No test of the engine or of the outputs sleeps: a wait lasts until its event, and a loop that looks again lets the other threads run.
#[test]
fn no_test_of_the_engine_or_the_outputs_sleeps() {
    let problems: Vec<String> = sources()
        .iter()
        .flat_map(|Source { name, code }| {
            sleeps(code)
                .into_iter()
                .map(move |found| format!("{name} sleeps: {found}"))
        })
        .collect();
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// No test of the engine or of the outputs names a frame by an absolute count, or assumes the room that its setup took.
/// Each test reads a frame as a delta from the frame that it starts at, and it measures a room until the engine refuses.
#[test]
fn each_test_of_the_engine_or_the_outputs_counts_frames_from_the_frame_that_it_starts_at() {
    let mut problems = Vec::new();
    for Source { name, code } in sources() {
        problems.extend(
            absolute_frames(&code)
                .into_iter()
                .map(|found| format!("{name} names a frame by an absolute count: {found}")),
        );
        problems.extend(
            assumed_rooms(&code)
                .into_iter()
                .map(|found| format!("{name} assumes the room that its setup took: {found}")),
        );
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// No test of the engine or of the outputs has a `timeout` or a `recv_timeout`: it has no window that checks that something does not come.
/// The read times that stay are the short read slice and the end of the fake DMX USB Pro with no limit. Another read time is `None`.
#[test]
fn no_test_of_the_engine_or_the_outputs_has_a_timeout_or_a_read_time_that_is_a_limit() {
    let mut problems = Vec::new();
    for Source { name, code } in sources() {
        problems.extend(
            timeout_arguments(&code, Wait::Plain)
                .into_iter()
                .map(|found| format!("{name} has a timeout: {found}")),
        );
        problems.extend(
            timeout_arguments(&code, Wait::Receive)
                .into_iter()
                .map(|found| format!("{name} has a receive timeout: {found}")),
        );
        let stays = READ_TIMES
            .iter()
            .find(|(file, _)| *file == name)
            .map(|(_, times)| *times);
        let reads: Vec<String> = timeout_arguments(&code, Wait::Read)
            .into_iter()
            .filter(|argument| argument != "None" || stays.is_some())
            .collect();
        if reads != stays.unwrap_or(&[]) {
            problems.push(format!(
                "{name} has the read times {reads:?} and not {:?}",
                stays.unwrap_or(&[])
            ));
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// Each test gate lets go when it drops, and it drops before the engine or the device: its guard is made after the call that starts them.
/// Variables drop in the reverse order of their making. So a test that fails before the line that lets go does not wait for ever in the drop of the engine.
#[test]
fn each_test_gate_lets_go_when_it_drops_before_the_engine_or_the_device() {
    let sources = sources();
    let guards: Vec<String> = sources
        .iter()
        .flat_map(|source| guards_in(&source.code))
        .collect();
    let mut problems = Vec::new();
    for (file, test, opens) in GATES {
        let body = body_of(
            sources
                .iter()
                .find(|source| source.name == file)
                .map_or("", |source| source.code.as_str()),
            test,
        );
        if body.is_empty() {
            problems.push(format!("{file} has no test {test}"));
            continue;
        }
        let Some(started) = find_bounded(body, opens) else {
            problems.push(format!(
                "{file} {test} does not start the engine or the device with {opens}"
            ));
            continue;
        };
        if !guards
            .iter()
            .any(|guard| find_word(&body[started..], guard).is_some())
        {
            problems.push(format!("{file} {test} makes no guard after {opens}: the drop of the guard lets the gate go (types with a Drop: {})", guards.join(", ")));
        }
    }
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

/// The build of each test target of the engine and of the outputs fails on a warning: the
/// file of the target has `#![deny(warnings)]`. A target is a Rust file in a folder of the
/// tests, or the file `main.rs` in a folder in it.
#[test]
fn each_test_target_of_the_engine_and_the_outputs_fails_its_build_on_a_warning() {
    let targets: Vec<Source> = sources()
        .into_iter()
        .filter(|source| {
            let parts: Vec<&str> = source.name.split('/').collect();
            parts.len() == 3 || (parts.len() == 4 && parts[3] == "main.rs")
        })
        .collect();
    assert!(
        !targets.is_empty(),
        "{} have test targets",
        TREES.join(" and ")
    );
    let problems: Vec<String> = targets
        .iter()
        .filter(|source| {
            !source
                .code
                .lines()
                .any(|line| line.trim() == "#![deny(warnings)]")
        })
        .map(|source| format!("{} has no #![deny(warnings)]", source.name))
        .collect();
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}
