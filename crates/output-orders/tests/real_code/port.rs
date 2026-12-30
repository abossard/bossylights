//! The cable, the port and the widget of a DMX USB Pro. A frame counts as taken when its
//! last byte is with the widget.

use super::computer::{cable, point, wait};
use super::sync::{Arc, Weak};
use output_orders::follow::Event;
use output_orders::light::Light;
use output_orders::path::PRO;
use output_orders::words::Seen;
use real::any::Any;
use real::collections::VecDeque;
use real::hash::{DefaultHasher, Hash, Hasher};
use real::io;
use real::os::fd::{AsRawFd, RawFd};
use real::sync::Mutex;
use real_nix::errno::Errno;
use real_serialport::ClearBuffer;

/// The length of one "send DMX" message, and where its first channel is.
const MESSAGE: usize = 518;
const FIRST: usize = 5;
/// What the lights show at the start. Press 2 gives them 2 more, so a lit frame says its press.
pub const LIT: u8 = 200;

/// The presses in a frame, by its first 2 channels. Press 1 turns Blackout on: that is the
/// only dark frame, and the last frame of a stop looks the same. Press 2 is the new level and
/// then the release, so between its 2 commands the frame is still dark.
pub fn presses(stream: &[u8]) -> u8 {
    assert_eq!(stream[0], stream[1], "one frame of two halves");
    stream[0].checked_sub(LIT).unwrap_or(Light::LAST)
}
const ASKED: usize = 7;
/// Firmware 1.44, break 9, mark after break 1, rate 40.
const ANSWER: [u8; 10] = [0x7E, 3, 5, 0, 44, 1, 9, 1, 40, 0xE7];

#[derive(Default)]
struct Line {
    dead: bool,
    closed: bool,
    asked: u8,
    heard: Vec<u8>,
    answers: VecDeque<u8>,
}

#[derive(Default)]
struct State {
    unplugged: bool,
    lines: Vec<Line>,
    seen: Vec<Event>,
    past: u64,
    /// The widget misses the first question at each port.
    deaf: bool,
    /// The adapter is pulled out right after its first port got question 2.
    pulled: bool,
    /// The devices that the engine opened for this adapter.
    opened: usize,
    /// The colour of the FX in the last frame.
    fx: [u8; 3],
    /// What must be freed at the end of the run.
    lent: Vec<Weak<dyn Any + Send + Sync>>,
}

impl State {
    fn unplug(&mut self) {
        self.unplugged = true;
        for line in &mut self.lines {
            line.dead = true;
        }
        self.show(Event::Now(Seen::Unplugged));
    }

    fn show(&mut self, event: Event) {
        self.seen.push(event);
        // The last 2 frames that were offered or taken say where the run is.
        let recent = self.seen.len().saturating_sub(4);
        if !self.seen[recent..self.seen.len() - 1].contains(&event) {
            let mut past = DefaultHasher::new();
            (self.past, event).hash(&mut past);
            self.past = past.finish();
        }
    }
}

/// One adapter on its cable.
#[derive(Clone, Default)]
pub struct Cable(Arc<Mutex<State>>);

impl Cable {
    /// An adapter that is lost while it is asked for its settings.
    pub fn lost_at_question() -> Self {
        Self(Arc::new(Mutex::new(State {
            deaf: true,
            pulled: true,
            ..State::default()
        })))
    }

    /// Waits until the events so far show this. The computer asks it with its lock held, so
    /// it calls no code of the product.
    #[track_caller]
    pub fn until(&self, shows: impl Fn(&[Event]) -> bool + Send + 'static) {
        let state = Arc::clone(&self.0);
        wait(move || shows(&state.lock().unwrap().seen), None);
    }

    pub fn note(&self, event: Event) {
        self.0.lock().unwrap().show(event);
    }

    /// What happened so far, as a number. A frame that is offered or taken again changes nothing.
    pub fn past(&self) -> u64 {
        self.0.lock().unwrap().past
    }

    pub fn shows(&self, fx: [u8; 3]) {
        self.0.lock().unwrap().fx = fx;
    }

    /// Waits until the FX have this colour in a frame, or the engine stops.
    #[track_caller]
    pub fn until_fx(&self, fx: [u8; 3]) {
        let state = Arc::clone(&self.0);
        let stops = Event::Begins(Seen::Stopped);
        wait(
            move || {
                let state = state.lock().unwrap();
                state.fx == fx || state.seen.contains(&stops)
            },
            None,
        );
    }

    /// The engine has a part of this memory.
    pub fn lends(&self, memory: &Arc<impl Any + Send + Sync>) {
        let memory: Weak<dyn Any + Send + Sync> = Arc::downgrade(memory) as _;
        self.0.lock().unwrap().lent.push(memory);
    }

    /// How many parts of the lent memory nobody freed.
    pub fn not_freed(&self) -> usize {
        let state = self.0.lock().unwrap();
        (state.lent.iter())
            .filter(|memory| memory.strong_count() > 0)
            .count()
    }

    pub fn opened(&self) -> usize {
        self.0.lock().unwrap().opened
    }

    /// Whether the port thread has the answer of the widget on port `number`.
    pub fn answered(&self, number: usize) -> bool {
        let state = self.0.lock().unwrap();
        let line = state.lines.get(number);
        line.is_some_and(|line| line.asked > 0 && line.answers.is_empty())
    }

    pub fn count(&self) -> usize {
        self.0.lock().unwrap().seen.len()
    }

    pub fn seen(&self) -> Vec<Event> {
        self.0.lock().unwrap().seen.clone()
    }

    pub fn unplug(&self) {
        self.0.lock().unwrap().unplug();
    }

    pub fn plug(&self) {
        let mut state = self.0.lock().unwrap();
        state.unplugged = false;
        state.show(Event::Now(Seen::Plugged));
    }

    /// The finder that the product calls for this adapter: first when it opens the device,
    /// then on the port thread, `again` and again.
    pub fn find(&self, again: bool) -> io::Result<TTYPort> {
        point();
        let mut state = self.0.lock().unwrap();
        state.opened += usize::from(!again);
        if state.unplugged {
            return Err(io::ErrorKind::NotFound.into());
        }
        // One program thread has the port at a time.
        if state.lines.iter().any(|line| !line.closed) {
            return Err(io::ErrorKind::ResourceBusy.into());
        }
        if again {
            state.show(Event::Now(Seen::Found));
        }
        state.lines.push(Line::default());
        let number = state.lines.len() - 1;
        Ok(TTYPort { number })
    }
}

fn line<T>(number: RawFd, with: impl FnOnce(&mut Line, &mut Option<Event>, bool) -> T) -> T {
    point();
    let cable = cable();
    let state = &mut *cable.0.lock().unwrap();
    let mut took = None;
    let answer = with(
        &mut state.lines[usize::try_from(number).unwrap()],
        &mut took,
        state.deaf,
    );
    if let Some(event) = took {
        state.show(event);
    }
    let asked = state.lines[usize::try_from(number).unwrap()].asked;
    if asked == 2 && real::mem::take(&mut state.pulled) {
        state.unplug();
    }
    answer
}

/// `nix::unistd::write`.
pub fn write(number: RawFd, bytes: &[u8]) -> Result<usize, Errno> {
    line(number, |line, took, deaf| {
        if line.dead {
            return Err(Errno::ENXIO);
        }
        line.heard.extend(bytes);
        while let Some(&[_, label]) = line.heard.first_chunk() {
            let length = if label == 6 { MESSAGE } else { ASKED };
            if line.heard.len() < length {
                break;
            }
            let message: Vec<u8> = line.heard.drain(..length).collect();
            if label == 6 {
                let presses = presses(&message[FIRST..]);
                *took = Some(Event::Now(Seen::Took {
                    light: PRO,
                    presses,
                }));
            } else {
                line.asked += 1;
                if line.asked > u8::from(deaf) {
                    line.answers.extend(ANSWER);
                }
            }
        }
        Ok(bytes.len())
    })
}

/// `nix::unistd::read`.
pub fn read(number: RawFd, into: &mut [u8]) -> Result<usize, Errno> {
    line(number, |line, _, _| {
        if line.dead {
            return Err(Errno::ENXIO);
        }
        let mut count = 0;
        while count < into.len()
            && let Some(byte) = line.answers.pop_front()
        {
            into[count] = byte;
            count += 1;
        }
        if count == 0 {
            Err(Errno::EAGAIN)
        } else {
            Ok(count)
        }
    })
}

pub struct TTYPort {
    number: usize,
}

impl AsRawFd for TTYPort {
    fn as_raw_fd(&self) -> RawFd {
        RawFd::try_from(self.number).unwrap()
    }
}

/// A closed port is free for the next one.
impl Drop for TTYPort {
    fn drop(&mut self) {
        let number = self.number;
        cable().0.lock().unwrap().lines[number].closed = true;
    }
}

pub trait SerialPort {
    fn clear(&self, _: ClearBuffer) -> io::Result<()>;
    fn bytes_to_write(&self) -> Result<u32, real_serialport::Error>;
}

impl SerialPort for TTYPort {
    fn clear(&self, _: ClearBuffer) -> io::Result<()> {
        Ok(())
    }
    /// The widget takes each byte at once.
    fn bytes_to_write(&self) -> Result<u32, real_serialport::Error> {
        Ok(0)
    }
}

/// `serialport::new`: the finder of the test opens the port, so nobody calls this.
pub fn new(_: &str, _: u32) -> Settings {
    Settings
}

pub struct Settings;

macro_rules! settings {
    ($($name:ident $value:ty),*) => {
        impl Settings {
            $(pub fn $name(self, _: $value) -> Self { self })*
            pub fn open_native(self) -> io::Result<TTYPort> {
                Err(io::ErrorKind::Unsupported.into())
            }
        }
    };
}
settings!(data_bits real_serialport::DataBits, stop_bits real_serialport::StopBits, parity real_serialport::Parity,
    flow_control real_serialport::FlowControl, timeout real::time::Duration);
