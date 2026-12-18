//! Runs the listen loop of the example on a free local port and sends `tests/stream.txt` as a client.
//! The client sends the next line only after the loop gave the lines of the last one, so each line comes in its own read.

#[path = "../examples/listen/serve.rs"]
mod serve;

use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// The longest wait for a line of the loop. Only a hung loop waits this long.
const HANG: Duration = Duration::from_secs(5);

#[test]
fn listen_prints_one_line_for_each_event() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let (lines, received) = mpsc::channel();
    thread::spawn(move || {
        serve::serve(&listener, &mut |line| lines.send(line).unwrap());
    });

    // For each line of the stream: the fields of the lines that the loop gives for it.
    let sent: [&[&str]; 7] = [
        &["change=false pos=- bpm=-"],
        &["change=false pos=- bpm=-"],
        &["change=true pos=40 bpm=120"],
        &["tempo=120", "change=false pos=41 bpm=120"],
        &[],
        &["change=false pos=42 bpm=120"],
        &["change=false pos=- bpm=-"],
    ];
    let mut client = TcpStream::connect(address).unwrap();
    let mut index = 0;
    for (line, fields) in include_str!("stream.txt").split_inclusive('\n').zip(sent) {
        client.write_all(line.as_bytes()).unwrap();
        for want in fields {
            let line = received.recv_timeout(HANG).unwrap();
            println!("{line}");
            let (time, got) = line.split_once(" | ").unwrap();
            assert_eq!(got, *want, "line {index}: {line}");
            if got.starts_with("tempo") {
                assert_eq!(time.trim(), "song", "{line}");
            } else if index == 0 {
                assert!(time.contains("first beat"), "{line}");
            } else {
                let mut words = time.split_whitespace();
                let ms: f64 = words.next().unwrap().parse().unwrap();
                assert!(ms >= 0.0 && words.next() == Some("ms"), "{line}");
            }
            index += 1;
        }
    }
    drop(client);
    assert_eq!(index, 7, "the loop gives 7 lines");
    assert!(
        received.recv_timeout(Duration::from_secs(1)).is_err(),
        "no more lines"
    );
}
