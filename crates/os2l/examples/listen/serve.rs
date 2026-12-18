//! The listen loop of the example `listen`. The test `tests/listen.rs` runs the same loop.

use std::io::Read;
use std::net::TcpListener;
use std::time::Instant;

use os2l::{Beat, Decoder, Event};

/// Takes each connection on `listener` in turn, and gives one line to `line` for each event.
pub fn serve(listener: &TcpListener, line: &mut dyn FnMut(String)) {
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        let mut decoder = Decoder::new();
        let mut last: Option<Instant> = None;
        let mut bytes = [0_u8; 1024];
        while let Ok(count) = stream.read(&mut bytes) {
            if count == 0 {
                break;
            }
            let now = Instant::now();
            decoder.push(&bytes[..count], &mut |event| match event {
                Event::Beat(beat) => {
                    let ms = last.map(|last| (now - last).as_secs_f64() * 1000.0);
                    line(text(ms, beat));
                    last = Some(now);
                }
                Event::Tempo(bpm) => line(format!("{:>22} | tempo={bpm}", "song")),
            });
        }
    }
}

/// The time since the last beat in milliseconds, the tempo that this time gives, and the fields of the beat.
fn text(ms: Option<f64>, beat: Beat) -> String {
    let (ms, tempo) = match ms {
        Some(ms) if ms > 0.0 => (format!("{ms:.1} ms"), format!("{:.1} BPM", 60_000.0 / ms)),
        Some(ms) => (format!("{ms:.1} ms"), "- BPM".to_owned()),
        None => ("first beat".to_owned(), "- BPM".to_owned()),
    };
    let or_none = |field: Option<String>| field.unwrap_or_else(|| "-".to_owned());
    format!(
        "{ms:>10} {tempo:>11} | change={} pos={} bpm={}",
        beat.change,
        or_none(beat.pos.map(|pos| pos.to_string())),
        or_none(beat.bpm.map(|bpm| bpm.to_string())),
    )
}
