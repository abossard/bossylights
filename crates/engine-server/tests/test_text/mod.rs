//! The text of the Rust tests, for the checks that read the files of their own test target:
//! the names of the test functions, the text of one test, and the keys of a JSON literal
//! that a test must not compare.

#![allow(dead_code, reason = "each test target uses a part")]

/// The keys of the options of a fixture in a JSON literal, with their quotes: the key of
/// the options, and the fields that a patch leaves at their default. A patch changes no
/// option, so a patch test compares none of them.
pub const OPTIONS_KEYS: [&str; 5] = [
    "\"options\"",
    "\"exclude_grand_master\"",
    "\"exclude_blackout\"",
    "\"dimmer_curve\"",
    "\"maximum_intensity\"",
];

/// The keys of a play in a JSON literal, with their quotes: the level, the cue and the
/// start. The action of a play test changes none of them, so the test compares none of them.
pub const PLAY_KEYS: [&str; 3] = ["\"level\"", "\"cue\"", "\"start\""];

/// The state of a play that a play test still checks, with its quotes.
pub const PLAYING: &str = "\"waits\": false";

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// The words of a text: the runs of letters, digits and underscores.
pub fn words(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !is_word(c))
        .filter(|word| !word.is_empty())
}

/// The names of the test functions in a Rust source: each function after a `#[test]` or
/// `#[tokio::test]` attribute and the attributes below it.
pub fn test_names(source: &str) -> Vec<&str> {
    /// The text after a keyword and its spaces.
    fn word<'a>(text: &'a str, keyword: &str) -> Option<&'a str> {
        text.strip_prefix(keyword)
            .filter(|rest| rest.starts_with(char::is_whitespace))
            .map(str::trim_start)
    }
    let mut names = Vec::new();
    for marker in ["#[test", "#[tokio::test"] {
        for (at, _) in source.match_indices(marker) {
            let after = &source[at + marker.len()..];
            if after.starts_with(is_word) {
                continue;
            }
            let Some(close) = after.find(']') else {
                continue;
            };
            let mut rest = after[close + 1..].trim_start();
            while rest.starts_with("#[") {
                let Some(close) = rest.find(']') else {
                    break;
                };
                rest = rest[close + 1..].trim_start();
            }
            rest = word(rest, "pub").unwrap_or(rest);
            rest = word(rest, "async").unwrap_or(rest);
            if let Some(declared) = word(rest, "fn") {
                names.extend(declared.split(|c: char| !is_word(c)).next());
            }
        }
    }
    names
}

/// The constants of a source that a text uses: each definition from its `const` to the
/// semicolon.
fn constants_used<'a>(source: &'a str, used: &str) -> Vec<&'a str> {
    let mut found = Vec::new();
    let mut at = 0;
    for line in source.split_inclusive('\n') {
        let mut rest = line.trim_start();
        if let Some(visible) = rest.strip_prefix("pub") {
            let visible = visible
                .strip_prefix('(')
                .and_then(|inside| inside.split_once(')'))
                .map_or(visible, |(_, after)| after);
            rest = visible.trim_start();
        }
        let name = rest
            .strip_prefix("const")
            .filter(|named| named.starts_with(char::is_whitespace))
            .map(|named| {
                named
                    .trim_start()
                    .split(|c: char| !is_word(c))
                    .next()
                    .unwrap_or("")
            });
        if let Some(name) = name
            && name.starts_with(|c: char| c.is_ascii_uppercase())
            && name
                .chars()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
            && words(used).any(|word| word == name)
            && let Some(end) = source[at..].find(';')
        {
            found.push(&source[at..=at + end]);
        }
        at += line.len();
    }
    found
}

/// The text of one Rust test: its doc comment, its attributes and its body, with the
/// definitions of the constants of its file that it uses. The doc comment starts after
/// the blank line before the test. The body ends at the first closing brace at the indent
/// of the function. The text is empty if the source has no such function.
pub fn text_of(source: &str, name: &str) -> String {
    let declared = format!("fn {name}(");
    let Some(at) = source
        .match_indices(&declared)
        .map(|(at, _)| at)
        .find(|at| !source[..*at].ends_with(is_word))
    else {
        return String::new();
    };
    let line = source[..at].rfind('\n').map_or(0, |newline| newline + 1);
    let before = &source[line..at];
    let indent = &before[..before.len() - before.trim_start().len()];
    let start = source[..at].rfind("\n\n").map_or(0, |blank| blank + 2);
    let closing = format!("\n{indent}}}\n");
    let end = source[at..]
        .find(&closing)
        .map_or(source.len(), |found| at + found + closing.len());
    let body = &source[start..end];
    let mut parts = vec![body];
    parts.extend(constants_used(source, body));
    parts.join("\n")
}
