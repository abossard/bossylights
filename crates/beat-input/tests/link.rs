//! The link to VirtualDJ in real time: the Bonjour announcement ends with the link
//! (VDJ-OS2L-LINK).

use beat_input::{Link, Sink, VirtualDj};
use engine_core::SourceBeat;
use std::process::{self, Command};

/// A sink for a link that gets no connection.
struct Nothing;

impl Sink for Nothing {
    fn now(&self) -> i64 {
        0
    }

    fn send(&mut self, _: SourceBeat) {}
}

/// The ids of the child processes of this test whose command line has `name`.
fn children_named(name: &str) -> Vec<String> {
    let found = Command::new("pgrep")
        .args(["-P", &process::id().to_string(), "-f", name])
        .output()
        .unwrap();
    String::from_utf8(found.stdout)
        .unwrap()
        .split_whitespace()
        .map(str::to_owned)
        .collect()
}

/// Whether the system still knows the process `id`: also an ended process that its parent did
/// not collect.
fn known(id: &str) -> bool {
    Command::new("ps")
        .args(["-p", id])
        .output()
        .unwrap()
        .status
        .success()
}

#[test]
fn dropping_the_link_ends_and_collects_its_announcement() {
    let name = format!("Bossylights link test {}", process::id());
    let address = "127.0.0.1:0".parse().unwrap();
    let link = Link::open(address, &name, Nothing, VirtualDj::default()).unwrap();
    let announcing = children_named(&name);
    assert_eq!(
        announcing.len(),
        1,
        "one shell announces {name}: {announcing:?}"
    );
    drop(link);
    assert!(
        !known(&announcing[0]),
        "the announcement {announcing:?} is gone when the link is dropped"
    );
}
