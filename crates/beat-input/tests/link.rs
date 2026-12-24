//! The link to VirtualDJ in real time: the Bonjour announcement ends with the link
//! (VDJ-OS2L-LINK), and after a lost link it goes away and comes back (SONG-LINK-LOST).

use beat_input::{Link, Sink, VirtualDj};
use engine_core::SourceBeat;
use std::io::{BufRead, BufReader, Read};
use std::net::{Ipv4Addr, TcpStream};
use std::process::{self, Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::Duration;

/// The longest wait for a line of `dns-sd`. Only a link that does not announce waits this long.
const HANG: Duration = Duration::from_secs(60);

/// A sink for a link that gets no connection.
struct Nothing;

impl Sink for Nothing {
    fn now(&self) -> i64 {
        0
    }

    fn send(&mut self, _: SourceBeat) {}
}

/// A `dns-sd` that runs and the lines that it prints. It shows what VirtualDJ sees of the desk.
struct DnsSd {
    process: Child,
    lines: Receiver<String>,
}

impl DnsSd {
    fn start(args: &[&str]) -> Self {
        let mut process = Command::new("dns-sd")
            .args(args)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let output = BufReader::new(process.stdout.take().unwrap());
        let (send, lines) = mpsc::channel();
        thread::spawn(move || {
            for line in output.lines().map_while(Result::ok) {
                let _ = send.send(line);
            }
        });
        Self { process, lines }
    }

    /// The lines up to the first one that has each of `words`.
    fn until(&self, words: &[&str]) -> Vec<String> {
        let mut lines = Vec::new();
        loop {
            let Ok(line) = self.lines.recv_timeout(HANG) else {
                panic!("no line with {words:?} after {lines:#?}");
            };
            let found = words.iter().all(|word| line.contains(word));
            lines.push(line);
            if found {
                return lines;
            }
        }
    }
}

impl Drop for DnsSd {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

/// Connects to the port of the service `name`, as VirtualDJ does, and gets the first byte of
/// the subscription: the link has the connection.
fn connect(name: &str) -> TcpStream {
    let found = DnsSd::start(&["-L", name, "_os2l._tcp", "local"]).until(&["can be reached at"]);
    let (_, address) = found.last().unwrap().rsplit_once(".:").unwrap();
    let port = address.split_whitespace().next().unwrap().parse().unwrap();
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
    stream.read_exact(&mut [0]).unwrap();
    stream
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

#[test]
fn a_lost_link_goes_away_and_comes_back_until_virtualdj_connects() {
    let browser = DnsSd::start(&["-B", "_os2l._tcp"]);
    let open = |state: &str| {
        let name = format!("Bossylights {state} {}", process::id());
        let address = "127.0.0.1:0".parse().unwrap();
        let link = Link::open(address, &name, Nothing, VirtualDj::default()).unwrap();
        browser.until(&["Add", &name]);
        (name, link)
    };
    let (waits, _waiting) = open("waits");
    let (returns, _returned) = open("returns");
    let (stays_lost, _lost) = open("stays lost");

    drop(connect(&returns));
    let _connected = connect(&returns);
    drop(connect(&stays_lost));

    let mut seen = Vec::new();
    for change in ["Rmv", "Add", "Rmv", "Add"] {
        seen.extend(browser.until(&[change, &stays_lost]));
    }
    for (name, state) in [
        (waits, "had no connection"),
        (returns, "has a new connection"),
    ] {
        let gone = |line: &&String| line.contains("Rmv") && line.contains(&name);
        assert_eq!(
            seen.iter().find(gone),
            None,
            "the record of a link that {state} stays"
        );
    }
}
