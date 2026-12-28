//! No test of this crate waits for a time that no requirement gives. These tests read the source of each
//! Rust file under `tests/`: no sleep, no deadline from the clock of the computer, no `recv_timeout`, no read
//! time that is a limit, and each hardware check with `--wait 0`. A test waits for the event that it checks: a
//! frame, an answer, a signal of the fake port. The tests of the named files also run in virtual time. So a
//! slow run waits and does not fail.
//! This file passes its own rules: it builds each pattern from pieces, so it never matches its own text.
//! Each test target of this crate has this module. So a change of a file under `tests/` runs the scan.

use std::fs;
use std::path::{Path, PathBuf};

/// The folder of the tests of this crate.
const TESTS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests");
/// The longest read slice, in milliseconds: a time that only lets a loop look again.
const SLICE_MS: u64 = 100;

const HANG_NAME: &str = concat!("HANG_", "GUARD");
const ELAPSED_CALL: &str = concat!("ela", "psed()");
const ELAPSED_NAME: &str = concat!("ela", "psed");
const SINCE_START: &str = concat!(".ela", "psed()");
const NOW_OF_THE_COMPUTER: &str = concat!("Instant", "::now()");
const WAIT_ON_THE_CLOCK: &str = concat!("sl", "eep");
const SATURATING_SUB: &str = "saturating_sub(";
const TIMEOUT: &[&str] = &["timeout"];
const SET_TIMEOUT: &[&str] = &["set_timeout", "set_read_timeout", "set_write_timeout"];
const RECV_TIMEOUT: &[&str] = &[concat!("recv_", "timeout")];
const ENGINE_START: &[&str] = &[
    "Engine::start",
    "Engine::start_with",
    "Engine::start_measured",
];
const ENGINE_PROCESS: &str = concat!("CARGO_BIN_EXE_", "bossylights-engine");
const WAIT_FLAG: &str = concat!("\"--", "wait\"");
const CLOCK_FLAG: &str = concat!("\"--", "clock\"");
const CLOCK_IS_VIRTUAL: &str = concat!("\"--", "clock=virtual\"");
const SECONDS_FLAG: &str = concat!("\"--", "seconds\"");

/// One Rust file of the tests: its path from `tests/`, and its code with no comment.
struct Source {
    name: String,
    code: String,
}

/// The code of a Rust file with no comment: a comment that names a limit is no limit.
fn code_of(source: &str) -> String {
    let (open, close) = (concat!("/", "*"), concat!("*", "/"));
    let mut kept = String::new();
    let mut rest = source;
    while let Some(from) = rest.find(open) {
        let Some(length) = rest[from + open.len()..].find(close) else {
            break;
        };
        kept.push_str(&rest[..from]);
        rest = &rest[from + open.len() + length + close.len()..];
    }
    kept.push_str(rest);
    kept.split('\n')
        .map(without_line_comment)
        .collect::<Vec<_>>()
        .join("\n")
}

/// The line up to a line comment that starts at the start of the line or after a space.
fn without_line_comment(line: &str) -> &str {
    let marker = concat!("/", "/");
    if line.starts_with(marker) {
        return "";
    }
    for (at, c) in line.char_indices() {
        let end = at + c.len_utf8();
        if c.is_whitespace() && line[end..].starts_with(marker) {
            return &line[..end];
        }
    }
    line
}

/// Each Rust file under `dir`. A folder `target` has no source.
fn rust_files(dir: &Path, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name != "target") {
                rust_files(&path, found);
            }
        } else if path.extension().is_some_and(|extension| extension == "rs") {
            found.push(path);
        }
    }
}

/// The code of each Rust file in `tests/` of this crate, also in its folders.
fn sources() -> Vec<Source> {
    sources_in(Path::new(TESTS))
}

/// The code of each Rust file under `folder`, also in its folders.
fn sources_in(folder: &Path) -> Vec<Source> {
    let mut paths = Vec::new();
    rust_files(folder, &mut paths);
    paths.sort();
    assert!(!paths.is_empty(), "{} has Rust files", folder.display());
    paths
        .iter()
        .map(|path| Source {
            name: path
                .strip_prefix(folder)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/"),
            code: code_of(&fs::read_to_string(path).unwrap()),
        })
        .collect()
}

/// The code of the file `name` of `sources`. The file is there and it has code.
fn code_in<'a>(sources: &'a [Source], name: &str) -> &'a str {
    let source = sources.iter().find(|source| source.name == name);
    let code = source.map_or("", |source| source.code.as_str());
    assert!(!code.is_empty(), "{TESTS}/{name} is there and has code");
    code
}

/// The files that the item SERVER-TESTS-VIRTUAL names. `patch/` holds the modules of `patch.rs`.
fn is_named(name: &str) -> bool {
    matches!(
        name,
        "show.rs"
            | "patch.rs"
            | "linked_cue_stacks.rs"
            | "routes/cutover.rs"
            | "scenarios/performance/whole_performance.rs"
    ) || name.starts_with("patch/")
        || name.starts_with("scenarios/reroute/")
        || name.starts_with("scenarios/wire/")
}

fn is_word(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// True when no word character is before `at`.
fn starts_a_word(code: &str, at: usize) -> bool {
    at == 0 || !is_word(code.as_bytes()[at - 1])
}

/// The offset of the first character at or after `at` that is no space.
fn skip_space(code: &str, mut at: usize) -> usize {
    let bytes = code.as_bytes();
    while at < bytes.len() && bytes[at].is_ascii_whitespace() {
        at += 1;
    }
    at
}

/// The count of bytes from `at` that `keep` takes.
fn run(code: &str, at: usize, keep: impl Fn(u8) -> bool) -> usize {
    code.as_bytes()[at..]
        .iter()
        .take_while(|byte| keep(**byte))
        .count()
}

/// The start of each `word` that stands alone: no word character before it or after it.
fn words(code: &str, word: &str) -> Vec<usize> {
    code.match_indices(word)
        .map(|(at, _)| at)
        .filter(|&at| {
            starts_a_word(code, at)
                && code
                    .as_bytes()
                    .get(at + word.len())
                    .is_none_or(|byte| !is_word(*byte))
        })
        .collect()
}

/// The start of each call of `name`, with the offset after its `(`. No word character is before the name.
/// With `spaced`, a space can be between the name and the `(`.
fn calls(code: &str, names: &[&str], spaced: bool) -> Vec<(usize, usize)> {
    let mut found: Vec<(usize, usize)> = names
        .iter()
        .flat_map(|name| {
            code.match_indices(name)
                .filter(|(at, _)| starts_a_word(code, *at))
                .filter_map(|(at, _)| {
                    let after = at + name.len();
                    let open = if spaced {
                        skip_space(code, after)
                    } else {
                        after
                    };
                    (code.as_bytes().get(open) == Some(&b'(')).then_some((at, open + 1))
                })
                .collect::<Vec<_>>()
        })
        .collect();
    found.sort_unstable();
    found
}

/// The first argument of the call that has its `(` before `from`, with its spaces made single.
fn first_argument(code: &str, from: usize) -> String {
    let bytes = code.as_bytes();
    let mut depth = 0usize;
    for (at, byte) in bytes.iter().enumerate().skip(from) {
        match *byte {
            b'(' | b'[' | b'{' => depth += 1,
            b')' | b']' | b'}' => {
                if depth == 0 {
                    return single_spaces(&code[from..at]);
                }
                depth -= 1;
            }
            b',' if depth == 0 => return single_spaces(&code[from..at]),
            _ => {}
        }
    }
    single_spaces(&code[from..])
}

fn single_spaces(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The first argument of each call of one of the `names`.
fn arguments(code: &str, names: &[&str]) -> Vec<String> {
    calls(code, names, false)
        .into_iter()
        .map(|(_, after)| first_argument(code, after))
        .collect()
}

/// A time that only lets a loop look again: no time, or at most `SLICE_MS` milliseconds.
fn is_slice(argument: &str) -> bool {
    if argument == "None" {
        return true;
    }
    let inner = argument.strip_prefix("Some(").unwrap_or(argument);
    let Some(rest) = inner.strip_prefix("Duration::from_millis(") else {
        return false;
    };
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    let tail = &rest[digits..];
    digits > 0
        && (tail == ")" || tail == "))")
        && rest[..digits]
            .parse::<u64>()
            .is_ok_and(|milliseconds| milliseconds <= SLICE_MS)
}

/// Each `<` or `>` that is no part of `=>` or `->`: its offset, and the offset after it and after a `=` that follows it.
fn comparisons(code: &str) -> Vec<(usize, usize)> {
    let bytes = code.as_bytes();
    (0..bytes.len())
        .filter(|&at| matches!(bytes[at], b'<' | b'>'))
        .filter(|&at| at == 0 || !matches!(bytes[at - 1], b'=' | b'-'))
        .map(|at| {
            (
                at,
                at + if bytes.get(at + 1) == Some(&b'=') {
                    2
                } else {
                    1
                },
            )
        })
        .collect()
}

/// The text from `at`, as far as 40 characters in one line, for a message.
fn snippet(code: &str, at: usize) -> String {
    code[at..]
        .chars()
        .take(40)
        .collect::<String>()
        .replace('\n', " ")
}

/// A deadline from the clock of the computer: `HANG_GUARD`, a comparison with the time since a start, the time left until a limit, or a time in the future.
/// A division of the time since a start by the frames is no limit.
fn deadlines(code: &str) -> Vec<String> {
    let bytes = code.as_bytes();
    let mut at = words(code, HANG_NAME);
    // The time since a start on the left of a comparison.
    for (found, _) in code.match_indices(SINCE_START) {
        let after = skip_space(code, found + SINCE_START.len());
        if matches!(bytes.get(after), Some(b'<' | b'>')) {
            at.push(found);
        }
    }
    for (found, after_sign) in comparisons(code) {
        let start = skip_space(code, after_sign);
        // The time since a start on the right of a comparison.
        let name_end = start
            + run(code, start, |byte| {
                is_word(byte) || byte == b':' || byte == b'.'
            });
        if let Some(before) = code[start..name_end].strip_suffix(ELAPSED_NAME) {
            let own_word = before.as_bytes().last().is_none_or(|byte| !is_word(*byte));
            if own_word && code[name_end..].starts_with("()") {
                at.push(found);
            }
        }
        // A comparison with the time of the computer now.
        let now = code[start..]
            .strip_prefix("std::time::")
            .map_or(start, |_| start + "std::time::".len());
        if code[now..].starts_with(NOW_OF_THE_COMPUTER) {
            at.push(found);
        }
    }
    // The time left until a limit: `saturating_sub(` and the time since a start before the next `;`.
    for (found, _) in code.match_indices(SATURATING_SUB) {
        let from = found + SATURATING_SUB.len();
        let end = code[from..]
            .find(';')
            .map_or(code.len(), |length| from + length);
        if code[from..end]
            .match_indices(ELAPSED_CALL)
            .any(|(since, _)| starts_a_word(&code[from..end], since))
        {
            at.push(found);
        }
    }
    // A time in the future: the time of the computer now, and then `+`, `<` or `>`.
    for (found, _) in code.match_indices(NOW_OF_THE_COMPUTER) {
        let after = skip_space(code, found + NOW_OF_THE_COMPUTER.len());
        if starts_a_word(code, found) && matches!(bytes.get(after), Some(b'+' | b'<' | b'>')) {
            at.push(found);
        }
    }
    at.sort_unstable();
    at.dedup();
    at.into_iter().map(|found| snippet(code, found)).collect()
}

/// The value of each `--wait` that a test gives to a hardware check: `.args(["--wait", value])` or `.arg("--wait").arg(value)`.
fn wait_values(code: &str) -> Vec<String> {
    let bytes = code.as_bytes();
    code.match_indices(WAIT_FLAG)
        .filter_map(|(at, _)| {
            let mut from = skip_space(code, at + WAIT_FLAG.len());
            match bytes.get(from) {
                Some(b',') => from += 1,
                Some(b')') => from = eat(code, skip_space(code, from + 1), ".arg(")?,
                _ => return None,
            }
            let from = skip_space(code, from);
            let end = from + run(code, from, |byte| !matches!(byte, b']' | b')' | b','));
            let value = code[from..end].trim();
            (!value.is_empty()).then(|| value.to_string())
        })
        .collect()
}

/// True when the engine process of the code starts with the virtual clock: the arguments `"--clock", "virtual"`, or `"--clock=virtual"`.
fn runs_in_virtual_time(code: &str) -> bool {
    code.contains(CLOCK_IS_VIRTUAL)
        || code.match_indices(CLOCK_FLAG).any(|(at, _)| {
            let rest = &code[at + CLOCK_FLAG.len()..];
            let gap = rest.bytes().take_while(|byte| !is_word(*byte)).count();
            (1..=gap).any(|skip| {
                rest.get(skip..)
                    .is_some_and(|text| text.starts_with("\"virtual\""))
            })
        })
}

/// The end of a number from `at` that does not start with 0, or `None`.
fn nonzero_number(code: &str, at: usize) -> Option<usize> {
    matches!(code.as_bytes().get(at), Some(b'1'..=b'9'))
        .then(|| at + run(code, at, |byte| byte.is_ascii_digit()))
}

/// The offset after `text`, when the code has it at `at`.
fn eat(code: &str, at: usize, text: &str) -> Option<usize> {
    code.get(at..)?.starts_with(text).then_some(at + text.len())
}

/// The offset after at least one byte that `keep` takes, from `at`.
fn eat_run(code: &str, at: usize, keep: impl Fn(u8) -> bool) -> Option<usize> {
    let length = run(code, at, keep);
    (length > 0).then_some(at + length)
}

/// True when a loop `for name in 1..4` is at `at`: a count of passes that is a number.
fn is_counted_loop(code: &str, at: usize) -> bool {
    let (space, digit) = (
        |byte: u8| byte.is_ascii_whitespace(),
        |byte: u8| byte.is_ascii_digit(),
    );
    (|| {
        let mut at = eat_run(code, at + "for".len(), space)?;
        at = eat_run(code, at, is_word)?;
        at = eat_run(code, at, space)?;
        at = eat(code, at, "in")?;
        at = eat_run(code, at, space)?;
        at = eat_run(code, at, digit)?;
        at = eat(code, skip_space(code, at), "..")?;
        at = eat(code, at, "=").unwrap_or(at);
        at = eat_run(code, skip_space(code, at), digit)?;
        code.as_bytes()
            .get(at)
            .is_none_or(|byte| !is_word(*byte))
            .then_some(())
    })()
    .is_some()
}

/// The counted loops of the code: a loop `for name in 0..3`.
fn counted_loops(code: &str) -> Vec<String> {
    words(code, "for")
        .into_iter()
        .filter(|&at| is_counted_loop(code, at))
        .map(|at| snippet(code, at))
        .collect()
}

/// The checks that run for a number of seconds, and the count that ends with the same number: `"--seconds", "5"` and `failed in 5 s"`.
fn seconds_of_the_clock(code: &str) -> Vec<String> {
    let mut at: Vec<usize> = code
        .match_indices(SECONDS_FLAG)
        .filter_map(|(found, _)| {
            let comma = skip_space(code, found + SECONDS_FLAG.len());
            (code.as_bytes().get(comma) == Some(&b',')).then_some(())?;
            let quote = skip_space(code, comma + 1);
            (code.as_bytes().get(quote) == Some(&b'"')).then_some(())?;
            let end = nonzero_number(code, quote + 1)?;
            (code.as_bytes().get(end) == Some(&b'"')).then_some(found)
        })
        .collect();
    let count = "failed in ";
    at.extend(code.match_indices(count).filter_map(|(found, _)| {
        let end = nonzero_number(code, found + count.len())?;
        (starts_a_word(code, found) && code[end..].starts_with(" s\"")).then_some(found)
    }));
    at.sort_unstable();
    at.into_iter().map(|found| snippet(code, found)).collect()
}

/// Each call of a sleep in the code, a poll as well: the text from the call.
fn waits_on_the_clock(code: &str) -> Vec<String> {
    calls(code, &[WAIT_ON_THE_CLOCK], true)
        .into_iter()
        .map(|(at, _)| snippet(code, at))
        .collect()
}

/// Asserts that `findings` has no line. A finding is `file: text`.
fn assert_none(findings: Vec<String>, what: &str) {
    assert!(findings.is_empty(), "{what}:\n{}", findings.join("\n"));
}

/// The findings of `find` for each file of `sources`, as `file: finding`.
fn per_file(sources: &[Source], find: impl Fn(&Source) -> Vec<String>) -> Vec<String> {
    sources
        .iter()
        .flat_map(|source| {
            find(source)
                .into_iter()
                .map(|found| format!("{}: {found}", source.name))
        })
        .collect()
}

/// No file has `HANG_GUARD`, and no file has a deadline from the clock of the computer.
#[test]
fn no_test_has_a_deadline_from_the_clock_of_the_computer() {
    let findings = per_file(&sources(), |source| deadlines(&source.code));
    assert_none(findings, "a deadline that no requirement gives");
}

/// Each `timeout` and each read timeout is a short read slice of a loop, not a limit.
#[test]
fn each_timeout_and_read_timeout_is_a_short_read_slice() {
    let sources = sources();
    let timeouts = per_file(&sources, |source| {
        arguments(&source.code, TIMEOUT)
            .into_iter()
            .filter(|argument| !is_slice(argument))
            .collect()
    });
    assert_none(timeouts, "a timeout that is a limit and not a read slice");
    let read_times = per_file(&sources, |source| {
        arguments(&source.code, SET_TIMEOUT)
            .into_iter()
            .filter(|argument| !is_slice(argument))
            .collect()
    });
    assert_none(
        read_times,
        "a read timeout that is a limit and not a read slice",
    );
}

/// A window on the clock of the computer is no check: a test waits for the frame or the answer, in virtual time.
#[test]
fn no_test_has_a_recv_timeout() {
    let findings = per_file(&sources(), |source| arguments(&source.code, RECV_TIMEOUT));
    assert_none(
        findings,
        "a recv_timeout: it must wait for the frame or the answer",
    );
}

/// Each hardware check gets `--wait 0`: no limit. `hardware_checks.rs` gives the value 0 once, and no other value.
#[test]
fn each_hardware_check_gets_a_wait_of_0() {
    let sources = sources();
    let findings = per_file(&sources, |source| {
        wait_values(&source.code)
            .into_iter()
            .filter(|value| value != "\"0\"")
            .collect()
    });
    assert_none(findings, "a hardware check with a --wait that is a limit");
    let checks = code_in(&sources, "scenarios/wire/hardware_checks.rs");
    assert_eq!(
        wait_values(checks),
        ["\"0\""],
        "scenarios/wire/hardware_checks.rs gives the hardware checks --wait 0"
    );
}

/// No file waits on the clock of the computer with a sleep, and a poll is no exception: a test waits for the
/// event that it checks.
#[test]
fn no_test_waits_on_the_clock_of_the_computer() {
    let findings = per_file(&sources(), |source| waits_on_the_clock(&source.code));
    assert_none(
        findings,
        "a wait on the clock of the computer: it must wait for an event",
    );
}

/// The scan above fails on a test file with a sleep, also on a sleep that a comment calls a poll.
#[test]
fn the_scan_fails_on_a_test_file_with_a_sleep() {
    let folder = tempfile::tempdir().unwrap();
    let call = format!("{WAIT_ON_THE_CLOCK}(Duration::from_millis(1));");
    let text = format!("#[test]\nfn polls() {{\n    thread::{call} // poll\n}}\n");
    fs::write(folder.path().join("polls.rs"), text).unwrap();
    let findings = per_file(&sources_in(folder.path()), |source| {
        waits_on_the_clock(&source.code)
    });
    assert_eq!(findings.len(), 1, "{findings:?}");
    assert!(findings[0].starts_with("polls.rs: "), "{findings:?}");
}

/// A test in a file that the item names has no engine in real time.
/// An engine process that it starts has the virtual clock.
#[test]
fn a_test_of_the_named_files_runs_in_virtual_time() {
    let sources = sources();
    let named: Vec<&Source> = sources
        .iter()
        .filter(|source| is_named(&source.name))
        .collect();
    assert!(!named.is_empty(), "{TESTS} has the named files");
    let mut findings = Vec::new();
    for Source { name, code } in named {
        let mut found = |what: &str, at: Vec<(usize, usize)>| {
            findings.extend(
                at.into_iter()
                    .map(|(from, _)| format!("{name}: {what}: {}", snippet(code, from))),
            );
        };
        found(
            "starts an engine in real time",
            calls(code, ENGINE_START, true),
        );
        if !words(code, ENGINE_PROCESS).is_empty() && !runs_in_virtual_time(code) {
            findings.push(format!(
                "{name}: starts the engine process with no --clock virtual"
            ));
        }
    }
    assert_none(findings, "a test of a named file with a real time");
}

/// `show_outputs.rs` and `hardware_checks.rs` check deltas: no fixed count of frames, and no fixed count of seconds.
#[test]
fn the_shown_outputs_and_the_hardware_checks_check_deltas() {
    let sources = sources();
    assert_none(
        counted_loops(code_in(&sources, "scenarios/wire/show_outputs.rs")),
        "scenarios/wire/show_outputs.rs reads a fixed count of frames",
    );
    assert_none(
        seconds_of_the_clock(code_in(&sources, "scenarios/wire/hardware_checks.rs")),
        "scenarios/wire/hardware_checks.rs checks a fixed count of seconds",
    );
}

/// The short read slices of the PTY listener loops stay, and a file has only its read slices.
#[test]
fn the_short_read_slices_of_the_listener_loops_stay() {
    let sources = sources();
    for (file, slices) in [
        ("common/mod.rs", vec!["Duration::from_millis(20)"; 2]),
        (
            "scenarios/wire/dmx_usb_pro.rs",
            vec!["Duration::from_millis(10)"],
        ),
    ] {
        assert_eq!(
            arguments(code_in(&sources, file), SET_TIMEOUT),
            slices,
            "{file} keeps its read slices and has only its read slices"
        );
    }
}
