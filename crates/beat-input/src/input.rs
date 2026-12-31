//! The audio input that the operator chose (AUDIO-INPUT-DEVICE).
//!
//! [`Input`] holds the devices, the choice and the state for the desk. In real time [`listen`]
//! runs 2 threads: one lists the devices, and one owns the stream of the chosen device and its
//! [`Capture`]. The callback of the device only copies its samples into a ring and wakes the
//! second thread. The threads end with the process. Without `listen` a test gives the list, and
//! a chosen device in the list counts as open.
//!
//! A device with no sound gives samples of 0. So a device that gives no samples is lost, also
//! when the system tells no failure.

use crate::{Capture, Place, SILENT_DB, Sink};
use audio::{RATE, Values};
use engine_core::{InputState, Text};
use measure::{Summary, Times};
use microphone::Permission;
use rtrb::{Consumer, Producer, RingBuffer};
use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, Thread};
use std::time::{Duration, Instant};

/// The time between two lists of the devices.
const LIST: Duration = Duration::from_secs(2);
/// The time from a loss, or from an opening that failed, to the next opening.
const RETRY: Duration = Duration::from_millis(500);
/// An open device that gave no samples for 2 s is lost, in nanoseconds of the engine time.
const STOPPED: i64 = 2_000_000_000;
/// The levels of a block count for 250 ms after its end, in nanoseconds of the engine time.
const STALE: i64 = 250_000_000;
/// The ring of the stamps has room for 1 s when the device gives this many samples at a time,
/// or more.
const LEAST_PUSH: usize = 16;

/// The devices of the system.
pub trait Devices: Send + Sync + 'static {
    /// An open device. Dropping it closes the device.
    type Stream: Stream;
    /// The names of the devices that have an input.
    fn names(&self) -> Vec<Text>;
    /// Whether the system lets the desk hear them.
    fn permission(&self) -> Permission;
    /// Lets the system ask the operator for the permission. It does not wait for the answer.
    fn ask(&self);
    /// Opens the device `chosen`, only with the permission. `start` takes the samples a second of the device, and gives
    /// the way for its samples and for a failure of its stream. `None` when the device does
    /// not open.
    fn open(
        &self,
        chosen: &Text,
        start: impl FnOnce(u32) -> (Samples, Failed),
    ) -> Option<Self::Stream>;
}

/// An open device.
pub trait Stream {
    /// The time now of the clock that stamps its samples, in nanoseconds.
    fn now(&self) -> i64;
}

/// The devices and the state of the input, as the desk shows them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct InputView {
    pub devices: Arc<[Text]>,
    pub state: InputState,
    /// The level of the sound in dB, from [`SILENT_DB`] to 0. It rises at once and falls slowly.
    pub level: i8,
}

/// What the input hears at an engine time.
#[expect(
    clippy::large_enum_variant,
    reason = "a script reads the values in the same frame, so a box only allocates"
)]
#[derive(Clone, Copy, Debug)]
pub enum Hears {
    /// The values of the newest block that ended by then.
    Values(Values),
    /// The device is open, but no block ended in the last 250 ms.
    Stale,
    /// No device is open, or it gave no block yet.
    Lost,
}

/// What the open device gave since it opened: its first block ended.
pub struct Heard {
    /// The last blocks. Those that ended before `from` are of a device before this one.
    pub(crate) place: Place,
    /// The engine time at which its first block ended, in nanoseconds.
    pub(crate) from: i64,
    /// It has sound now.
    pub(crate) sound: bool,
    /// The level of its sound in dB, as [`InputView`] has it.
    pub(crate) level: i8,
}

/// The audio input: the devices, the choice of the operator, and the device that is open. Each
/// clone is the same input.
#[derive(Clone, Default)]
pub struct Input(Arc<Mutex<Held>>);

#[derive(Default)]
struct Held {
    /// `None` before the first list.
    devices: Option<Arc<[Text]>>,
    chosen: Option<Text>,
    /// Whether the system lets the desk hear the devices.
    permission: Permission,
    /// The thread that opens the devices. `None` without [`listen`].
    listener: Option<Listener>,
    /// `None` with no open device, and before its first block.
    heard: Option<Heard>,
}

struct Listener {
    thread: Thread,
    device: Device,
    /// The time of the work on each push of samples.
    work: Times,
}

/// The device of the thread of [`listen`].
#[derive(Clone, Copy, PartialEq, Eq)]
enum Device {
    None,
    Open(Text),
    /// The thread lost this device, or could not open it.
    Lost(Text),
}

impl Held {
    /// The chosen device, when it is in the list.
    fn listed(&self) -> Option<Text> {
        let devices = self.devices.as_ref()?;
        self.chosen.filter(|chosen| devices.contains(chosen))
    }

    /// The chosen device, when it is open.
    fn open(&self) -> Option<Text> {
        let Some(listener) = &self.listener else {
            return self.listed();
        };
        self.chosen
            .filter(|chosen| listener.device == Device::Open(*chosen))
    }

    /// True while the first opening of the device `chosen` after its choice is still to come:
    /// the device is in the list, or there is no list yet.
    fn opens(&self, chosen: Text) -> bool {
        self.listener
            .as_ref()
            .is_some_and(|listener| listener.device != Device::Lost(chosen))
            && (self.devices.is_none() || self.listed().is_some())
    }

    fn sounds(&self) -> bool {
        self.heard.as_ref().is_some_and(|heard| heard.sound)
    }

    fn state(&self) -> InputState {
        match (self.chosen, self.open()) {
            (None, _) => InputState::Off,
            (Some(_), _) if self.permission == Permission::Denied && !self.sounds() => {
                InputState::Refused
            }
            (Some(_), Some(_)) if self.sounds() => InputState::Sound,
            (Some(_), Some(_)) => InputState::Silent,
            (Some(chosen), None) if self.opens(chosen) => match self.permission {
                Permission::Undetermined => InputState::Asked,
                Permission::Denied | Permission::Granted => InputState::Silent,
            },
            (Some(_), None) => InputState::Lost,
        }
    }

    fn wake(&self) {
        if let Some(listener) = &self.listener {
            listener.thread.unpark();
        }
    }
}

impl Input {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Sets the names of the devices that have an input.
    pub fn list(&self, names: Vec<Text>) {
        let mut held = self.held();
        if held.devices.as_deref() == Some(&*names) {
            return;
        }
        held.devices = Some(names.into());
        if held.open().is_none() {
            held.heard = None;
        }
        held.wake();
    }

    /// Sets whether the system lets the desk hear the devices.
    fn permit(&self, permission: Permission) {
        let mut held = self.held();
        if held.permission != permission {
            held.permission = permission;
            held.wake();
        }
    }

    /// Sets the choice of the operator: a device, or no input.
    pub fn choose(&self, chosen: Option<Text>) {
        let mut held = self.held();
        if held.chosen == chosen {
            return;
        }
        held.chosen = chosen;
        held.heard = None;
        if let Some(listener) = &mut held.listener
            && let Device::Lost(_) = listener.device
        {
            listener.device = Device::None;
        }
        held.wake();
    }

    /// Tells the input what the open device gave. `None` before its first block.
    pub fn heard(&self, heard: Option<Heard>) {
        let mut held = self.held();
        held.heard = heard.filter(|_| held.open().is_some());
    }

    /// What a script hears in its frame at the engine time `time`, in nanoseconds. A frame before
    /// the first block of a device is lost, so between 2 devices each script has a lost frame.
    pub fn hears(&self, time: i64) -> Hears {
        let device = (self.held().heard.as_ref()).map(|heard| (heard.place.clone(), heard.from));
        let Some((place, _)) = device.filter(|(_, from)| *from <= time) else {
            return Hears::Lost;
        };
        match place.read_at(time) {
            Some((end, values)) if time - end <= STALE => Hears::Values(values),
            // a frame that comes too late has no block either: the place holds the last ones only
            Some(_) | None => Hears::Stale,
        }
    }

    /// The chosen device, when it is open.
    pub fn open(&self) -> Option<Text> {
        self.held().open()
    }

    /// The devices and the state, as the desk shows them.
    pub fn view(&self) -> InputView {
        let held = self.held();
        InputView {
            devices: held.devices.clone().unwrap_or_default(),
            state: held.state(),
            level: held.heard.as_ref().map_or(SILENT_DB, |heard| heard.level),
        }
    }

    /// The load of the audio input: the time of the resampler and the analysis for each push of
    /// samples of a device. `None` before the first one.
    pub fn load(&self) -> Option<Summary> {
        self.held().listener.as_ref()?.work.summary()
    }

    /// Sets the device of the thread of [`listen`].
    fn has(&self, device: Device) {
        let mut held = self.held();
        held.heard = None;
        if let Some(listener) = &mut held.listener {
            listener.device = device;
        }
    }

    /// Counts the time of the work on one push of samples.
    fn worked(&self, time: Duration) {
        if let Some(listener) = &mut self.held().listener {
            listener.work.count(time);
        }
    }
}

/// The device time of the first sample of a push, in nanoseconds, and the count of the samples.
struct Stamp {
    at: i64,
    count: usize,
}

/// The way of the samples from the callback of a device. It waits for nothing and allocates
/// nothing.
pub struct Samples {
    samples: Producer<f32>,
    stamps: Producer<Stamp>,
    failed: Failed,
}

impl Samples {
    /// Gives the next samples of the device, 1 channel. `at` is the time of the first of them on
    /// the clock of the device, in nanoseconds. When there is no room, the stream fails.
    pub fn push<I>(&mut self, at: i64, samples: I)
    where
        I: IntoIterator<Item = f32, IntoIter: ExactSizeIterator>,
    {
        let samples = samples.into_iter();
        let stamp = Stamp {
            at,
            count: samples.len(),
        };
        let Ok(room) = self.samples.write_chunk_uninit(stamp.count) else {
            return self.failed.tell();
        };
        room.fill_from_iter(samples);
        if self.stamps.push(stamp).is_err() {
            return self.failed.tell();
        }
        self.failed.thread.unpark();
    }
}

/// The way of a failure from the stream of a device.
#[derive(Clone)]
pub struct Failed {
    failed: Arc<AtomicBool>,
    thread: Thread,
}

impl Failed {
    /// Tells the input that the stream gives no more samples.
    pub fn tell(&self) {
        self.failed.store(true, Ordering::Release);
        self.thread.unpark();
    }
}

/// The device that is open.
struct Open<S> {
    name: Text,
    stream: S,
    samples: Consumer<f32>,
    stamps: Consumer<Stamp>,
    failed: Failed,
    /// The engine time at which its last samples came, or at which it opened, in nanoseconds.
    heard: i64,
}

/// Lists the devices, and hears the device that the operator chose, on threads of their own.
/// Each beat goes to `sink`.
pub fn listen(input: Input, devices: impl Devices, sink: impl Sink + 'static) -> io::Result<()> {
    let devices = Arc::new(devices);
    let listener = {
        let (input, devices) = (input.clone(), Arc::clone(&devices));
        thread::Builder::new()
            .name("audio input".into())
            .spawn(move || hear(&input, &*devices, sink))?
    };
    input.held().listener = Some(Listener {
        thread: listener.thread().clone(),
        device: Device::None,
        work: Times::ZERO,
    });
    thread::Builder::new()
        .name("audio devices".into())
        .spawn(move || {
            loop {
                // The permission is first: a device in the list can open at once.
                input.permit(devices.permission());
                input.list(devices.names());
                thread::sleep(LIST);
            }
        })?;
    Ok(())
}

/// Holds the chosen device open and hears it. The system asks the operator for the permission 1
/// time, when there is a device to open.
fn hear<D: Devices>(input: &Input, devices: &D, mut sink: impl Sink) {
    let Some(mut capture) = Capture::new(RATE) else {
        return;
    };
    let mut open: Option<Open<D::Stream>> = None;
    let mut next = Instant::now();
    let mut asked = false;
    let (mut samples, mut beats) = (Vec::new(), Vec::new());
    loop {
        let (chosen, listed, permission) = {
            let held = input.held();
            (held.chosen, held.listed(), held.permission)
        };
        if open.take_if(|open| chosen != Some(open.name)).is_some() {
            input.has(Device::None);
        }
        if let Some(lost) = open.take_if(|open| open.failed.failed.load(Ordering::Acquire)) {
            input.has(Device::Lost(lost.name));
            next = Instant::now() + RETRY;
        }
        if let (None, Some(name)) = (&open, listed)
            && Instant::now() >= next
        {
            match permission {
                Permission::Undetermined if !asked => {
                    devices.ask();
                    asked = true;
                }
                Permission::Undetermined | Permission::Denied => {}
                Permission::Granted => {
                    open = start(devices, name, &mut capture, &sink);
                    if open.is_some() {
                        input.has(Device::Open(name));
                    } else {
                        input.has(Device::Lost(name));
                        next = Instant::now() + RETRY;
                    }
                }
            }
        }
        if let Some(open) = &mut open {
            let now = sink.now();
            let ahead = now.saturating_sub(open.stream.now());
            while let Ok(Stamp { at, count }) = open.stamps.pop() {
                open.heard = now;
                samples.resize(count, 0.0);
                // The callback writes the samples before their stamp, so they are all there.
                let _ = open.samples.pop_entire_slice(&mut samples);
                let begun = Instant::now();
                let at = at.saturating_add(ahead);
                capture.push(at, &samples, &mut beats);
                input.worked(begun.elapsed());
                sink.sound(at);
                for beat in beats.drain(..) {
                    let found = sink.now();
                    sink.send(beat.detected(now, found));
                }
            }
            if now.saturating_sub(open.heard) > STOPPED {
                open.failed.tell();
            }
            input.heard(capture.heard(now));
        }
        thread::park_timeout(RETRY);
    }
}

/// Opens the device `name`, and begins the capture with its rate. `None` when the device does
/// not open, or when the capture cannot take its rate.
fn start<D: Devices>(
    devices: &D,
    name: Text,
    capture: &mut Capture,
    sink: &impl Sink,
) -> Option<Open<D::Stream>> {
    let failed = Failed {
        failed: Arc::new(AtomicBool::new(false)),
        thread: thread::current(),
    };
    let mut ways = None;
    let stream = devices.open(&name, |rate| {
        let second = rate as usize;
        let (to_samples, samples) = RingBuffer::new(second);
        let (to_stamps, stamps) = RingBuffer::new(second / LEAST_PUSH);
        ways = Some((rate, samples, stamps));
        let to = Samples {
            samples: to_samples,
            stamps: to_stamps,
            failed: failed.clone(),
        };
        (to, failed.clone())
    })?;
    let (rate, samples, stamps) = ways?;
    capture.begin(rate).then_some(Open {
        name,
        stream,
        samples,
        stamps,
        failed,
        heard: sink.now(),
    })
}
