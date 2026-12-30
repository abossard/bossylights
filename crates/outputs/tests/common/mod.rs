//! A fake DMX USB Pro on pseudo terminals, for the tests of `outputs` and of the engine
//! (`crates/engine-server/tests` take this file by its path). Each time the port thread
//! looks for the adapter while it is plugged in, the finder makes a new pseudo terminal;
//! the test gets the other ends, in order. "Unplugging" drops an end.

#![allow(dead_code, reason = "each test file uses its own part")]
#![allow(
    clippy::disallowed_methods,
    reason = "the test polls for a port; it is not the output thread (only outputs bans sleep)"
)]
#![allow(
    clippy::disallowed_types,
    reason = "the widget's side hands each port's end over a channel, and a test starts programs: \
              all off the output thread"
)]

pub mod pseudo_terminal;

use outputs::Device;
use outputs::dmx_usb_pro::{DmxUsbPro, Find, MESSAGE, never_wait};
pub use pseudo_terminal::pseudo_terminal;
use serialport::{SerialPort, TTYPort};
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::thread;
use std::time::Duration;

/// The test's side of a fake adapter.
pub struct Fake {
    plugged: Arc<AtomicBool>,
    ends: mpsc::Receiver<TTYPort>,
    /// Its widget answers by itself: not a [`Fake::silent`].
    answers: bool,
}

impl Fake {
    /// The finder for a DMX USB Pro, and the test's side. Its widget answers the label 3
    /// request at each new port ([`answer_ask`]) before the test gets the port's end. A
    /// fake that is not `plugged` is not found until it is.
    pub fn new(plugged: bool) -> (Find, Self) {
        Self::with(plugged, true)
    }

    /// [`Fake::new`] with a widget that answers nothing: the test plays the widget.
    pub fn silent(plugged: bool) -> (Find, Self) {
        Self::with(plugged, false)
    }

    fn with(plugged: bool, answers: bool) -> (Find, Self) {
        let plugged = Arc::new(AtomicBool::new(plugged));
        let (give, ends) = mpsc::channel();
        let find: Find = {
            let plugged = Arc::clone(&plugged);
            Box::new(move || {
                if !plugged.load(Ordering::Relaxed) {
                    return Err(io::Error::from(io::ErrorKind::NotFound));
                }
                let (ours, port) = pseudo_terminal()?;
                never_wait(&port)?;
                let mut ours = end(ours)?;
                let give = give.clone();
                if answers {
                    // The port thread asks right after this find: answer it on the side.
                    thread::spawn(move || {
                        answer_ask(&mut ours);
                        let _ = give.send(ours);
                    });
                } else {
                    let _ = give.send(ours);
                }
                Ok(port)
            })
        };
        let fake = Self {
            plugged,
            ends,
            answers,
        };
        (find, fake)
    }

    /// Whether the adapter is plugged in, for the test to change.
    pub fn plugged(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.plugged)
    }

    /// The test's end of the next port the finder opens, once it did.
    pub fn next_end(&mut self) -> TTYPort {
        self.ends.recv().expect("the finder opened no port")
    }

    /// The test's end of a port the finder opened, if it opened one not handed out yet.
    /// Its widget answered label 3, also the widget of a [`Fake::silent`].
    pub fn answered_end(&mut self) -> Option<TTYPort> {
        let mut end = match self.ends.try_recv() {
            Ok(end) => end,
            Err(mpsc::TryRecvError::Empty) => return None,
            Err(mpsc::TryRecvError::Disconnected) => {
                panic!("the port thread dropped the finder: it never looks for the adapter again")
            }
        };
        if !self.answers {
            answer_ask(&mut end);
        }
        Some(end)
    }

    /// The first whole message on the next port that brings one. A port that the port
    /// thread closed before, because the answer came late, brings none.
    pub fn first_message(&mut self) -> [u8; MESSAGE] {
        loop {
            if let Ok(message) = next_message(&mut self.next_end()) {
                return message;
            }
        }
    }
}

/// Returns once the widget on `device`'s port answered label 3: until then `take` drops
/// every frame (#293), and a test that counts frames hands the device over after it.
pub fn until_answered(device: &DmxUsbPro) {
    while device.reading().settings().is_none() {
        thread::yield_now();
    }
}

/// The widget's side of a new port: reads the label 3 request and answers it with the
/// API's defaults, break 9, mark after break 1, rate 40 (API p.3). A port closed before
/// it asked is left as it is.
pub fn answer_ask(end: &mut TTYPort) {
    let mut asked = [0; ASKED.len()];
    if end.read_exact(&mut asked).is_ok() && asked == ASKED {
        let _ = end.write_all(&SETTINGS);
    }
}

/// The test's end of a pseudo terminal: a read has no limit. `TTYPort::pair` gives a limit of
/// 100 ms and `set_timeout` has no `None`, so the limit is the longest one.
pub fn end(mut ours: TTYPort) -> io::Result<TTYPort> {
    ours.set_timeout(Duration::MAX)?;
    Ok(ours)
}

/// Label 3, "get widget parameters", no user memory (API p.3): the port thread asks it
/// at each new port, before its first message.
pub const ASKED: [u8; 7] = [0x7E, 3, 2, 0, 0, 0, 0xE7];
/// The answer to [`ASKED`]: firmware 1.44, then break, mark after break, rate.
const SETTINGS: [u8; 10] = [0x7E, 3, 5, 0, 44, 1, 9, 1, 40, 0xE7];

/// The next whole message on the test's end, past any label 3 request.
pub fn read_message(end: &mut TTYPort) -> [u8; MESSAGE] {
    next_message(end).expect("hang: no whole message came")
}

/// [`read_message`] of a widget that answers each question, as a real one does: the engine closes the
/// port when an answer comes late, and asks again at the next one.
pub fn read_and_answer(end: &mut TTYPort) -> [u8; MESSAGE] {
    let mut message = [0; MESSAGE];
    let (head, rest) = message.split_at_mut(ASKED.len());
    loop {
        end.read_exact(head).expect("hang: no whole message came");
        if *head != ASKED {
            break;
        }
        end.write_all(&SETTINGS).expect("the engine has the port");
    }
    end.read_exact(rest).expect("hang: no whole message came");
    message
}

/// [`read_message`], or why the port brings no whole message.
fn next_message(end: &mut TTYPort) -> io::Result<[u8; MESSAGE]> {
    let mut message = [0; MESSAGE];
    let (head, rest) = message.split_at_mut(ASKED.len());
    loop {
        end.read_exact(head)?;
        if *head != ASKED {
            break;
        }
    }
    end.read_exact(rest)?;
    Ok(message)
}
