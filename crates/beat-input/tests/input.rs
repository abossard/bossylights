//! The thread of the audio input: it opens the device that the operator chose, hears its
//! beats, and opens it again after a loss (AUDIO-INPUT-DEVICE). Stand-ins give the devices: no
//! test opens a real input device.

#[allow(dead_code, reason = "this test uses only a part of the sounds")]
#[path = "../../audio/tests/sounds/mod.rs"]
mod sounds;

use audio::RATE;
use beat_input::{
    Devices, Failed, Hearing, Hears, Input, InputView, Permission, Samples, Sink, Stream, listen,
};
use engine_core::{InputState, SourceBeat, Text};
use std::cell::RefCell;
use std::mem;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};

const MS: i64 = 1_000_000;
/// The sound of the device when it opens: the first 0.9 s of `click_120`, with 1 kick.
const SOUND: usize = 150_000;
const SOUND_TIME: i64 = 5_000 * MS;
/// The device gives this many samples at a time: 0.5 s.
const PART: usize = 15_000;
/// The time now of the clock of the device and the engine time now, in nanoseconds, at the
/// first opening, after the device comes back, and long after its last sample.
const FIRST: Times = Times {
    device: 50_000 * MS,
    engine: 3_000 * MS,
};
const SECOND: Times = Times {
    device: 70_000 * MS,
    engine: 20_000 * MS,
};
const THIRD: Times = Times {
    device: 130_000 * MS,
    engine: 90_000 * MS,
};
/// The most that the time of a beat is off the engine time of the same sound, in nanoseconds.
const NEAR: i64 = MS / 1000;

/// After this time with no new block the input is stale, in nanoseconds: 250 ms, and 2 blocks more.
const STALE: i64 = 284 * MS;

/// The device thread and the thread of the list go round again and again. After this many lists
/// and reads of the clock of the device, the device thread did 2 whole rounds.
const ROUNDS: usize = 10;

struct Times {
    device: i64,
    engine: i64,
}

/// What the device thread and the thread of the list do, in order.
#[derive(Debug)]
enum Seen {
    /// The names of the devices, while the input shows this state: with the device in the
    /// list, or an empty list.
    Listed(bool, InputState),
    /// The device is to open, while the input shows this state.
    Asked(InputState),
    /// The device thread reads the clock of the open device.
    Read,
    Closed,
    Beat(SourceBeat),
}

fn name() -> Text {
    Text::new("BlackHole 2ch").unwrap()
}

/// A device that is never in the list.
fn other() -> Text {
    Text::new("Mixer").unwrap()
}

/// The stand-in for the devices of the system: 1 device that the test plugs and unplugs.
#[derive(Default)]
struct Plug {
    plugged: bool,
    permission: Permission,
    /// How many times the system asked the operator for the permission.
    dialogs: usize,
    /// The next opening fails, as after a device comes back.
    refuses: bool,
    failed: Option<Failed>,
    /// The time now of the clock of the device.
    now: i64,
}

struct Rack {
    plug: Arc<Mutex<Plug>>,
    input: Input,
    seen: Sender<Seen>,
}

impl Devices for Rack {
    type Stream = Cable;

    fn names(&self) -> Vec<Text> {
        let plugged = self.plug.lock().unwrap().plugged;
        let state = self.input.view().state;
        let _ = self.seen.send(Seen::Listed(plugged, state));
        if plugged { vec![name()] } else { Vec::new() }
    }

    fn permission(&self) -> Permission {
        self.plug.lock().unwrap().permission
    }

    fn ask(&self) {
        self.plug.lock().unwrap().dialogs += 1;
    }

    fn open(&self, chosen: &Text, start: impl FnOnce(u32) -> (Samples, Failed)) -> Option<Cable> {
        assert_eq!(*chosen, name(), "the device that the operator chose");
        let _ = self.seen.send(Seen::Asked(self.input.view().state));
        let mut plug = self.plug.lock().unwrap();
        assert_eq!(plug.permission, Permission::Granted, "the device opens");
        if !plug.plugged || mem::take(&mut plug.refuses) {
            return None;
        }
        let (samples, failed) = start(RATE);
        plug.failed = Some(failed);
        let mut sound = sounds::samples("click_120");
        sound.truncate(SOUND);
        Some(Cable {
            sound,
            given: RefCell::new((samples, 0)),
            plug: Arc::clone(&self.plug),
            seen: self.seen.clone(),
        })
    }
}

/// The open stream of the device. It gives the next part of its sound each time the input reads its
/// clock.
struct Cable {
    sound: Vec<f32>,
    /// The way of the samples, and how many samples the device gave.
    given: RefCell<(Samples, usize)>,
    plug: Arc<Mutex<Plug>>,
    seen: Sender<Seen>,
}

impl Stream for Cable {
    fn now(&self) -> i64 {
        let _ = self.seen.send(Seen::Read);
        let now = self.plug.lock().unwrap().now;
        let (samples, given) = &mut *self.given.borrow_mut();
        let part = self.sound[*given..].iter().copied().take(PART);
        if part.len() > 0 {
            let before =
                i64::try_from(*given).unwrap() * SOUND_TIME / i64::try_from(SOUND).unwrap();
            *given += part.len();
            samples.push(now - SOUND_TIME + before, part);
        }
        now
    }
}

impl Drop for Cable {
    fn drop(&mut self) {
        let _ = self.seen.send(Seen::Closed);
    }
}

/// The stand-in for the engine: its time, and its way to the clock.
struct Clock {
    now: i64,
    seen: Sender<Seen>,
}

impl Sink for Clock {
    fn now(&self) -> i64 {
        self.now
    }

    fn send(&mut self, beat: SourceBeat) {
        let _ = self.seen.send(Seen::Beat(beat));
    }
}

/// The clocks of the device and of the engine go to `times`.
fn go_to(times: &Times, plug: &Mutex<Plug>, clock: &Mutex<Clock>) {
    let (mut plug, mut clock) = (plug.lock().unwrap(), clock.lock().unwrap());
    (plug.now, clock.now) = (times.device, times.engine);
}

/// The input hears no device at any time.
fn assert_hears_nothing(input: &Input, why: &str) {
    for Times { engine, .. } in [FIRST, SECOND, THIRD] {
        assert!(matches!(input.hears(engine), Hears::Lost), "{why}");
    }
}

/// The next that the threads do. After a loss (`lost`) the input is lost until the device is
/// open again. Without a loss the input is not lost while the device opens.
fn next(seen: &Receiver<Seen>, lost: bool) -> Seen {
    let next = seen.recv().expect("the threads of the input run");
    if let Seen::Asked(state) = next {
        assert_eq!(
            state == InputState::Lost,
            lost,
            "the state while the device opens: {state:?}"
        );
    }
    next
}

/// Waits until the open device closes.
fn wait_for_close(seen: &Receiver<Seen>) {
    while !matches!(next(seen, true), Seen::Closed) {}
}

/// True when `done` is true in the next 2 rounds of the device thread.
fn in_2_rounds(seen: &Receiver<Seen>, lost: bool, done: impl Fn(Seen) -> bool) -> bool {
    let mut rounds = 0;
    while rounds < ROUNDS {
        let next = next(seen, lost);
        rounds += usize::from(matches!(next, Seen::Read | Seen::Listed(..)));
        if done(next) {
            return true;
        }
    }
    false
}

/// Waits for the beats of the sound. They have the times that the analysis gives for the same sound
/// when its last sample comes at the engine time `now`, and the input has the open device and its
/// sound.
fn wait_for_beats(seen: &Receiver<Seen>, input: &Input, now: i64, lost: bool) {
    let mut hearing = Hearing::new();
    let sound = sounds::bytes(&sounds::samples("click_120")[..SOUND]);
    hearing.give(now - SOUND_TIME, &sound).unwrap();
    let mut beats = Vec::new();
    hearing.hear(now, &mut beats);
    assert!(beats.len() > 1, "the sound has beats: {beats:?}");
    for expected in beats {
        let beat = loop {
            if let Seen::Beat(beat) = next(seen, lost) {
                break beat;
            }
        };
        assert_eq!(beat.source(), expected.source());
        assert!(
            (beat.time() - expected.time()).abs() <= NEAR,
            "the beat is at the engine time of the sound: {} ns, not {} ns",
            beat.time(),
            expected.time()
        );
    }
    assert_eq!(input.open(), Some(name()), "the open device");
    assert_eq!(*input.view().devices, [name()], "the list with the device");
    assert!(
        in_2_rounds(seen, lost, |_| input.view().state == InputState::Sound),
        "the device has sound: {:?}",
        input.view().state
    );
    // The last block of the sound ends by `now`, or one block before it.
    let Hears::Values(values) = input.hears(now) else {
        panic!("the input hears the last block of the sound");
    };
    let (_, expected) = hearing.place().read().unwrap();
    assert_eq!(
        values.events, expected.events,
        "the events of this sound alone"
    );
    assert!(values.volume.raw_rms > 0.0, "the block has sound");
    assert!(
        matches!(input.hears(now + STALE), Hears::Stale),
        "the device gives no new sound"
    );
}

/// The operator chose a device. While macOS has no answer, and after a no, the device stays in the
/// list and does not open, and the threads go on. macOS asks 1 time.
///
/// The operator allows it: the device opens, and its beats come at the engine time of the
/// sound. The input is not lost before the first list, or while the device opens. A script hears
/// the sound of the open device, and nothing without one.
///
/// The device fails and leaves the list: the input closes it and is lost. The device comes
/// back, and its first opening fails: the input opens it again, and the next beat comes.
///
/// The device gives no more samples, stays in the list and tells no failure: a device with no
/// sound gives samples of 0, so the input closes this one, is lost, and opens it again.
///
/// The operator chooses a device that is not in the list: the input is lost at once. The
/// operator chooses the first device again: the input is not lost, and the next beat comes. The
/// operator chooses no input: the input closes the device.
#[test]
fn a_device_that_comes_back_gives_beats_again() {
    let (tell, seen) = mpsc::channel();
    let input = Input::default();
    assert_eq!(input.view().state, InputState::Off, "no choice at first");
    assert_hears_nothing(&input, "no choice at first");
    input.choose(Some(name()));
    let plug = Arc::new(Mutex::new(Plug {
        plugged: true,
        permission: Permission::Undetermined,
        now: FIRST.device,
        ..Plug::default()
    }));
    let clock = Arc::new(Mutex::new(Clock {
        now: FIRST.engine,
        seen: tell.clone(),
    }));
    let rack = Rack {
        plug: Arc::clone(&plug),
        input: input.clone(),
        seen: tell,
    };
    listen(input.clone(), rack, Arc::clone(&clock)).unwrap();
    let Seen::Listed(true, state) = next(&seen, false) else {
        panic!("the input lists the devices first");
    };
    assert_ne!(state, InputState::Lost, "the state before the first list");
    for (permission, state) in [
        (Permission::Undetermined, InputState::Asked),
        (Permission::Denied, InputState::Refused),
    ] {
        plug.lock().unwrap().permission = permission;
        while !matches!(next(&seen, false), Seen::Listed(..)) {}
        let closed = InputView {
            devices: Arc::new([name()]),
            state,
            level: beat_input::SILENT_DB,
        };
        assert_eq!(input.view(), closed, "{permission:?}");
        assert_eq!(plug.lock().unwrap().dialogs, 1, "{permission:?}");
    }
    plug.lock().unwrap().permission = Permission::Granted;
    wait_for_beats(&seen, &input, FIRST.engine, false);

    let failed = {
        let mut plug = plug.lock().unwrap();
        plug.plugged = false;
        plug.refuses = true;
        plug.failed.take().unwrap()
    };
    failed.tell();
    wait_for_close(&seen);
    // The input has the first empty list when the thread asks for the next one.
    for _ in 0..2 {
        while !matches!(next(&seen, true), Seen::Listed(false, _)) {}
    }
    let lost = InputView {
        devices: Arc::new([]),
        state: InputState::Lost,
        level: beat_input::SILENT_DB,
    };
    assert_eq!(input.view(), lost, "the device is lost");
    assert_eq!(input.open(), None, "no device is open after the loss");
    assert_hears_nothing(&input, "no device is open after the loss");

    go_to(&SECOND, &plug, &clock);
    plug.lock().unwrap().plugged = true;
    wait_for_beats(&seen, &input, SECOND.engine, true);

    go_to(&THIRD, &plug, &clock);
    assert!(
        in_2_rounds(&seen, true, |next| matches!(next, Seen::Closed)),
        "the input closes a device that gives no more samples"
    );
    wait_for_beats(&seen, &input, THIRD.engine, true);

    input.choose(Some(other()));
    assert_eq!(input.view().state, InputState::Lost, "not in the list");
    wait_for_close(&seen);
    input.choose(Some(name()));
    assert_ne!(input.view().state, InputState::Lost, "in the list");
    wait_for_beats(&seen, &input, THIRD.engine, false);

    input.choose(None);
    wait_for_close(&seen);
    assert_eq!(input.view().state, InputState::Off, "no choice again");
    assert_eq!(input.open(), None, "no device is open with no choice");
    assert_hears_nothing(&input, "no device is open with no choice");
}
