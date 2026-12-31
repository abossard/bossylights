//! The ports of the MIDI controllers. Actions.
//!
//! ```text
//! ports of the computer --> look() --> Event::Ports --> the server --> what the show uses
//!                            ^  |                                              |
//!                            |  +--> opens and closes the ports: Plugged, Unplugged
//!                            |  +--> hears each port that the show does not use: Heard
//!                            +-------------------- Opener::want <--------------+
//! ```
//!
//! One thread looks at the ports. The LEDs of each controller have a thread of their own, so a slow
//! controller holds no other thread. The threads end with the process.

use crate::profile::{Input, Profile};
use crate::profiles::Profiles;
use crate::stream::Stream;
use measure::{Summary, Times};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, mpsc};
use std::time::{Duration, Instant};
use std::{io, thread};

/// The folder of the MIDI ports of a test, for a debug build only.
#[cfg(debug_assertions)]
const TEST_MIDI: &str = "BOSSYLIGHTS_TEST_MIDI";

/// How often a thread looks at the ports while the system tells it nothing.
const LOOK_EVERY: Duration = Duration::from_millis(50);

/// A MIDI port that is there now.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Port {
    pub name: String,
    /// The number that the system gives it: 2 controllers of the same kind have the same name.
    pub id: i32,
}

/// A controller that the show uses.
#[derive(Clone, Debug)]
pub struct Want {
    /// Its id in the show.
    pub controller: u32,
    /// `None` for a port that fits the profile.
    pub port: Option<Port>,
    pub profile: Arc<Profile>,
}

impl PartialEq for Want {
    fn eq(&self, other: &Self) -> bool {
        self.controller == other.controller
            && self.port == other.port
            && Arc::ptr_eq(&self.profile, &other.profile)
    }
}

/// What the ports tell, on the thread that heard it.
pub enum Event {
    /// These ports are there now.
    Ports(Vec<Port>),
    /// The port of the controller is open, and the engine can set its LEDs.
    Plugged {
        controller: u32,
        port: Port,
        profile: Arc<Profile>,
        leds: Leds,
    },
    /// The operator used the control at the place `control` of the profile, with `message`.
    Input {
        controller: u32,
        control: usize,
        input: Input,
        message: [u8; 3],
    },
    /// The controller sent `message`, and no control of the profile sends it.
    Unknown { controller: u32, message: [u8; 3] },
    /// The cable went, or the show does not use the controller any more.
    Unplugged { controller: u32 },
    /// A message came from this port, and no controller of the show has the port.
    Heard(Port),
    /// A controller sent on the port of its other mode: what its profile says then.
    OtherMode(Arc<str>),
}

type Tell = Arc<dyn Fn(Event) + Send + Sync>;

/// Where the engine finds the controllers and the profiles of the operator.
#[derive(Debug)]
pub struct Ports {
    place: Place,
    profiles: Profiles,
    work: Work,
}

/// The work of the midi thread on each read of bytes of a controller, from the bytes to the last
/// message that it told. Each clone is the same work.
#[derive(Clone, Debug, Default)]
pub struct Work(Arc<Mutex<Times>>);

impl Work {
    /// The load of the controllers. `None` before the first read.
    pub fn load(&self) -> Option<Summary> {
        self.times().summary()
    }

    fn times(&self) -> MutexGuard<'_, Times> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[derive(Debug)]
enum Place {
    /// The MIDI ports of the computer.
    System,
    /// The ports of a test: each entry of this folder is a Unix socket with the name of its port, and
    /// with `#` and its number after it.
    #[cfg(debug_assertions)]
    Test(PathBuf),
}

/// Opens and closes the ports of the controllers.
#[derive(Clone, Default)]
pub struct Opener(Arc<Wanted>);

#[derive(Default)]
struct Wanted {
    now: Mutex<Vec<Want>>,
    /// Lets the thread look at once.
    #[cfg(target_os = "macos")]
    wake: std::sync::OnceLock<core_foundation::runloop::CFRunLoop>,
}

impl Opener {
    /// The show uses these controllers from now on, and no other one.
    pub fn want(&self, wants: Vec<Want>) {
        *self.0.now.lock().unwrap_or_else(PoisonError::into_inner) = wants;
        #[cfg(target_os = "macos")]
        if let Some(wake) = self.0.wake.get() {
            wake.stop();
        }
    }

    fn wants(&self) -> Vec<Want> {
        let now = self.0.now.lock();
        now.unwrap_or_else(PoisonError::into_inner).clone()
    }
}

impl Ports {
    /// The ports of the test in a debug build that a test started, so that no test opens a real
    /// controller. Else the ports of the computer, when the engine may open them. A profile in
    /// the folder `profiles` replaces the built-in profile with its name.
    pub fn new(system: bool, profiles: Option<PathBuf>) -> Option<Self> {
        let of = |place| Self {
            place,
            profiles: Profiles::new(profiles.as_deref()),
            work: Work::default(),
        };
        #[cfg(debug_assertions)]
        if let Some(folder) = std::env::var_os(TEST_MIDI) {
            return Some(of(Place::Test(folder.into())));
        }
        system.then(|| of(Place::System))
    }

    /// The work of the controllers that [`Ports::open`] opens.
    pub fn work(&self) -> Work {
        self.work.clone()
    }

    pub fn profiles(&self) -> Profiles {
        self.profiles.clone()
    }

    /// Looks at the ports from now on, and opens those that the [`Opener`] wants. `tell` hears each
    /// event at once.
    pub fn open(self, tell: impl Fn(Event) + Send + Sync + 'static) -> io::Result<Opener> {
        let opener = Opener::default();
        let wanted = opener.clone();
        let profiles = self.profiles.clone();
        let hears = Hears {
            tell: Arc::new(move |event| tell(other_mode(&profiles, event))),
            work: self.work,
        };
        let wait = move || match self.place {
            Place::System => system::wait(&self.profiles, &wanted, &hears),
            #[cfg(debug_assertions)]
            Place::Test(folder) => test::wait(&folder, &wanted, &hears),
        };
        thread::Builder::new().name("midi".into()).spawn(wait)?;
        Ok(opener)
    }
}

/// The port of the other mode of a controller is no port of the list, and what it sends tells what
/// the profile says.
fn other_mode(profiles: &Profiles, event: Event) -> Event {
    let says = |name: &str| {
        let of = profiles.iter().find(|each| each.fits_other_mode(name))?;
        of.other_mode.as_ref().map(|other| other.says.as_str())
    };
    match event {
        Event::Ports(mut ports) => {
            ports.retain(|port| says(&port.name).is_none());
            Event::Ports(ports)
        }
        Event::Heard(port) => match says(&port.name) {
            Some(says) => Event::OtherMode(says.into()),
            None => Event::Heard(port),
        },
        other => other,
    }
}

/// Who hears the controllers.
#[derive(Clone)]
struct Hears {
    tell: Tell,
    work: Work,
}

impl Hears {
    /// Tells what the operator did in `bytes`, and counts the time of this work.
    fn hear(&self, want: &Want, stream: &mut Stream, bytes: &[u8]) {
        let begun = Instant::now();
        let controller = want.controller;
        for message in bytes.iter().filter_map(|byte| stream.next(*byte)) {
            (self.tell)(match want.profile.input(message) {
                Some((control, input)) => Event::Input {
                    controller,
                    control,
                    input,
                    message,
                },
                None => Event::Unknown {
                    controller,
                    message,
                },
            });
        }
        let time = begun.elapsed();
        self.work.times().count(time);
    }

    /// Tells that `bytes` have a message of `port`, which no controller of the show has.
    fn heard(&self, port: &Port, stream: &mut Stream, bytes: &[u8]) {
        if bytes.iter().filter_map(|byte| stream.next(*byte)).count() > 0 {
            (self.tell)(Event::Heard(port.clone()));
        }
    }

    fn plugged(&self, want: &Want, port: &Port, leds: Leds) {
        (self.tell)(Event::Plugged {
            controller: want.controller,
            port: port.clone(),
            profile: Arc::clone(&want.profile),
            leds,
        });
    }
}

/// The ports that are open. `L` closes its port when it drops.
struct Desk<L> {
    ports: Vec<Port>,
    /// By the id of the controller in the show.
    open: BTreeMap<u32, Open<L>>,
    /// The ports that no controller of the show has, open only to hear them, by their number.
    free: BTreeMap<i32, (Port, L)>,
}

struct Open<L> {
    want: Want,
    port: Port,
    line: L,
}

impl<L> Desk<L> {
    const fn new() -> Self {
        Self {
            ports: Vec::new(),
            open: BTreeMap::new(),
            free: BTreeMap::new(),
        }
    }

    /// Follows the ports that are there now and what the show wants: a port stays open while its cable
    /// is there and the show wants the same of it. `start` opens a port.
    fn look(
        &mut self,
        ports: Vec<Port>,
        wants: &[Want],
        tell: &Tell,
        lives: impl Fn(&L) -> bool,
        start: impl Fn(&Want, &Port) -> io::Result<L>,
        listen: impl Fn(&Port) -> io::Result<L>,
    ) {
        self.open.retain(|controller, open| {
            let stays =
                lives(&open.line) && ports.contains(&open.port) && wants.contains(&open.want);
            if !stays {
                tell(Event::Unplugged {
                    controller: *controller,
                });
            }
            stays
        });
        if ports != self.ports {
            tell(Event::Ports(ports.clone()));
            self.ports = ports;
        }
        let is_used = |port: &&Port| self.open.values().any(|open| open.port == **port);
        let free = self.ports.iter().filter(|port| !is_used(port)).cloned();
        let left = wants
            .iter()
            .filter(|want| !self.open.contains_key(&want.controller));
        for (want, port) in assigned(left.collect(), free.collect()) {
            match start(want, &port) {
                Ok(line) => {
                    let want = want.clone();
                    self.open.insert(want.controller, Open { want, port, line });
                }
                Err(problem) => eprintln!("the MIDI port {} does not open: {problem}", port.name),
            }
        }
        let used: Vec<&Port> = self.open.values().map(|open| &open.port).collect();
        self.free.retain(|_, (port, line)| {
            let port = &*port;
            lives(line) && self.ports.contains(port) && !used.contains(&port)
        });
        for port in self.ports.iter().filter(|port| !used.contains(port)) {
            if !self.free.contains_key(&port.id)
                && let Ok(line) = listen(port)
            {
                self.free.insert(port.id, (port.clone(), line));
            }
        }
    }
}

/// The port of `free` that each of `wants` gets, and no port goes to 2 of them. First its own port,
/// then one with the same name, because a port can get a new number. A controller of an old show
/// names no port, and gets one that fits its profile.
pub fn assigned(mut wants: Vec<&Want>, mut free: Vec<Port>) -> Vec<(&Want, Port)> {
    let rules: [fn(&Want, &Port) -> bool; 3] = [
        |want, port| want.port.as_ref() == Some(port),
        |want, port| (want.port.as_ref()).is_some_and(|own| own.name == port.name),
        |want, port| want.port.is_none() && want.profile.fits_port(&port.name),
    ];
    let mut assigned = Vec::new();
    for rule in rules {
        wants.retain(|want| {
            let at = free.iter().position(|port| rule(want, port));
            assigned.extend(at.map(|at| (*want, free.remove(at))));
            at.is_none()
        });
    }
    assigned
}

/// The LEDs of a controller that has its cable.
pub struct Leds {
    writes: mpsc::Sender<Write>,
    /// The message that the controller gets after its last LED, empty with none.
    close: Vec<u8>,
}

enum Write {
    Messages(Vec<Vec<u8>>),
    Then(Box<dyn FnOnce() + Send>),
}

impl Leds {
    /// The message that opens the controller of `profile` goes first. Each write goes to
    /// `write`, on a thread of its own, until it gives `false`.
    fn new(
        profile: &Profile,
        mut write: impl FnMut(&[Vec<u8>]) -> bool + Send + 'static,
    ) -> io::Result<Self> {
        let (writes, next) = mpsc::channel();
        let each = move || {
            for next in next {
                match next {
                    Write::Messages(messages) if !write(&messages) => return,
                    Write::Messages(_) => {}
                    Write::Then(done) => done(),
                }
            }
        };
        thread::Builder::new()
            .name("midi leds".into())
            .spawn(each)?;
        let close = profile.close.0.clone();
        let leds = Self { writes, close };
        leds.send_one(&profile.open.0);
        Ok(leds)
    }

    /// Sends the MIDI messages `messages`. Nothing once the cable went.
    pub fn send(&self, messages: Vec<Vec<u8>>) {
        let _ = self.writes.send(Write::Messages(messages));
    }

    fn send_one(&self, message: &[u8]) {
        if !message.is_empty() {
            self.send(vec![message.to_vec()]);
        }
    }

    /// Gives the controller back after the messages before, and then calls `done`. It drops `done`
    /// when the cable went.
    pub fn close(&self, done: impl FnOnce() + Send + 'static) {
        self.send_one(&self.close);
        let _ = self.writes.send(Write::Then(Box::new(done)));
    }
}

/// The controllers of a test: `e2e/controller.ts`.
#[cfg(debug_assertions)]
mod test {
    use super::{Desk, Hears, LOOK_EVERY, Leds, Opener, Port, Stream, Want};
    use std::io::{self, Read, Write};
    use std::net::Shutdown;
    use std::os::unix::net::UnixStream;
    use std::path::Path;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::{fs, thread};

    /// The socket of a port. No more bytes come from it after the drop.
    struct Line {
        socket: UnixStream,
        ended: Arc<AtomicBool>,
    }

    impl Drop for Line {
        fn drop(&mut self) {
            let _ = self.socket.shutdown(Shutdown::Read); // the cable went
        }
    }

    /// Looks for the sockets again and again: a test makes one when the operator plugs the cable.
    pub fn wait(folder: &Path, opener: &Opener, hears: &Hears) {
        let mut desk = Desk::new();
        loop {
            desk.look(
                ports(folder),
                &opener.wants(),
                &hears.tell,
                |line: &Line| !line.ended.load(Ordering::Relaxed),
                |want, port| play(&folder.join(entry(port)), want, port, hears),
                |port| listen(&folder.join(entry(port)), port, hears),
            );
            thread::sleep(LOOK_EVERY);
        }
    }

    fn entry(port: &Port) -> String {
        format!("{}#{}", port.name, port.id)
    }

    fn ports(folder: &Path) -> Vec<Port> {
        let entries = fs::read_dir(folder).into_iter().flatten().flatten();
        let names = entries.filter_map(|entry| entry.file_name().into_string().ok());
        let mut ports: Vec<Port> = names
            .filter_map(|entry| {
                let (name, id) = entry.rsplit_once('#')?;
                let (name, id) = (name.to_owned(), id.parse().ok()?);
                Some(Port { name, id })
            })
            .collect();
        ports.sort_by_key(|port| port.id);
        ports
    }

    /// Hears the controller on a thread of its own until its cable goes.
    fn play(at: &Path, want: &Want, port: &Port, hears: &Hears) -> io::Result<Line> {
        let socket = UnixStream::connect(at)?;
        let mut out = socket.try_clone()?;
        let leds = Leds::new(&want.profile, move |messages| {
            out.write_all(&messages.concat()).is_ok()
        })?;
        hears.plugged(want, port, leds);
        let (want, hears) = (want.clone(), hears.clone());
        line(socket, move |stream, bytes| {
            hears.hear(&want, stream, bytes)
        })
    }

    /// Hears a port that no controller of the show has, and sends it nothing.
    fn listen(at: &Path, port: &Port, hears: &Hears) -> io::Result<Line> {
        let (port, hears) = (port.clone(), hears.clone());
        let socket = UnixStream::connect(at)?;
        line(socket, move |stream, bytes| {
            hears.heard(&port, stream, bytes)
        })
    }

    fn line(
        mut socket: UnixStream,
        mut hear: impl FnMut(&mut Stream, &[u8]) + Send + 'static,
    ) -> io::Result<Line> {
        let ended = Arc::new(AtomicBool::new(false));
        let line = Line {
            socket: socket.try_clone()?,
            ended: Arc::clone(&ended),
        };
        let each = move || {
            let mut stream = Stream::default();
            let mut bytes = [0; 256];
            while let Ok(read @ 1..) = socket.read(&mut bytes) {
                hear(&mut stream, bytes.get(..read).unwrap_or_default());
            }
            ended.store(true, Ordering::Relaxed);
        };
        thread::Builder::new()
            .name("midi test".into())
            .spawn(each)?;
        Ok(line)
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{Desk, Hears, LOOK_EVERY, Leds, Opener, Port, Profiles, Stream, Want};
    use core_foundation::base::TCFType;
    use core_foundation::runloop::{CFRunLoop, CFRunLoopRunResult};
    use core_foundation::string::CFString;
    use coremidi::{
        Client, Destination, Destinations, InputPort, Notification, Object, PacketBuffer,
        PacketList, Source, Sources,
    };
    use std::time::Duration;
    use std::{io, thread};

    /// The longest time before the thread looks at the ports again: [`Opener::want`] can come between 2
    /// runs of the loop, and then it does not stop it.
    const LOOK_AGAIN: Duration = Duration::from_millis(500);

    /// The system tells a process about a cable only on the run loop of the first thread that uses
    /// MIDI, and only while that loop runs. So no other thread asks for a port before, each news
    /// stops the loop, and this thread looks at the ports again.
    pub fn wait(profiles: &Profiles, opener: &Opener, hears: &Hears) {
        let _ = opener.0.wake.set(CFRunLoop::get_current());
        let client = Client::new_with_notifications("Bossylights", |_: &Notification| {
            CFRunLoop::get_current().stop();
        });
        let client = match client {
            Ok(client) => client,
            Err(status) => return eprintln!("{}", failed(status)),
        };
        let mode = CFString::from_static_string("kCFRunLoopDefaultMode");
        let mut desk = Desk::new();
        loop {
            desk.look(
                ports(profiles),
                &opener.wants(),
                &hears.tell,
                |_: &InputPort| true,
                |want, port| play(&client, want, port, hears),
                |port| listen(&client, port, hears),
            );
            let end = CFRunLoop::run_in_mode(mode.as_concrete_TypeRef(), LOOK_AGAIN, false);
            if end == CFRunLoopRunResult::Finished {
                thread::sleep(LOOK_EVERY); // the loop has nothing to wait for
            }
        }
    }

    fn port_of(source: &Source) -> Option<Port> {
        let name = source.display_name()?;
        let id = source.get_property_integer("uniqueID").ok()?;
        Some(Port { name, id })
    }

    /// The ports that send. A controller can have more than 1 port: when a profile names 1 of them, the
    /// others of the same device are not in the list.
    fn ports(profiles: &Profiles) -> Vec<Port> {
        let found = Sources.into_iter().filter_map(|source| {
            let port = port_of(&source)?;
            // macOS puts the name of the device before the name of a port.
            let own = source.name().unwrap_or_default();
            let device = port.name.strip_suffix(own.as_str()).unwrap_or_default();
            let fit = profiles.fit(&port.name);
            Some((device.to_owned(), fit, port))
        });
        let found: Vec<_> = found.collect();
        let best = |of: &str| {
            let same = found.iter().filter(|(device, ..)| device == of);
            same.map(|(_, fit, _)| *fit).max().unwrap_or(0)
        };
        let is_other = |name: &str| profiles.iter().any(|each| each.fits_other_mode(name));
        let shown = found.iter().filter(|(device, fit, port)| {
            device.is_empty() || *fit == best(device) || is_other(&port.name)
        });
        shown.map(|(.., port)| port.clone()).collect()
    }

    /// The name of a port with no In or Out at its end: macOS can put it there.
    fn bare(name: &str) -> &str {
        let end = [" In", " Out", " IN", " OUT"];
        end.iter()
            .find_map(|end| name.strip_suffix(end))
            .unwrap_or(name)
    }

    /// The destination of the LEDs of `source`. Of 2 controllers with the same name, the first source
    /// belongs to the first destination.
    fn destination(source: &Source) -> Option<Destination> {
        let name = source.display_name()?;
        let is_it = |object: &Object| {
            object
                .display_name()
                .is_some_and(|shown| bare(&shown) == bare(&name))
        };
        let same = Sources.into_iter().filter(|each| is_it(each));
        let at = same
            .map(|each| each.unique_id())
            .position(|id| id == source.unique_id())?;
        Destinations.into_iter().filter(|each| is_it(each)).nth(at)
    }

    fn source_of(port: &Port) -> io::Result<Source> {
        let source = Sources
            .into_iter()
            .find(|each| port_of(each).as_ref() == Some(port));
        source.ok_or_else(|| io::ErrorKind::NotFound.into())
    }

    /// Hears `source` until the caller drops the port.
    fn line(
        client: &Client,
        source: &Source,
        mut hear: impl FnMut(&mut Stream, &[u8]) + Send + 'static,
    ) -> io::Result<InputPort> {
        let mut stream = Stream::default();
        let input = client
            .input_port("Keys", move |packets: &PacketList| {
                for packet in packets.iter() {
                    hear(&mut stream, packet.data());
                }
            })
            .map_err(failed)?;
        input.connect_source(source).map_err(failed)?;
        Ok(input)
    }

    /// Hears the controller until the caller drops the port.
    fn play(client: &Client, want: &Want, port: &Port, hears: &Hears) -> io::Result<InputPort> {
        let source = source_of(port)?;
        let destination = destination(&source);
        let output = client.output_port("LEDs").map_err(failed)?;
        let leds = Leds::new(&want.profile, move |messages| {
            // A controller can have no LEDs. A packet holds one system exclusive message only.
            destination.as_ref().is_some_and(|destination| {
                messages.iter().all(|message| {
                    let sent = output.send(destination, &PacketBuffer::new(0, message));
                    sent.is_ok()
                })
            })
        })?;
        let (heard, hearer) = (want.clone(), hears.clone());
        let input = line(client, &source, move |stream, bytes| {
            hearer.hear(&heard, stream, bytes);
        })?;
        hears.plugged(want, port, leds);
        Ok(input)
    }

    /// Hears a port that no controller of the show has, and sends it nothing.
    fn listen(client: &Client, port: &Port, hears: &Hears) -> io::Result<InputPort> {
        let (heard, hearer) = (port.clone(), hears.clone());
        line(client, &source_of(port)?, move |stream, bytes| {
            hearer.heard(&heard, stream, bytes);
        })
    }

    fn failed(status: i32) -> io::Error {
        io::Error::other(format!("the MIDI system failed with {status}"))
    }
}

#[cfg(not(target_os = "macos"))]
mod system {
    use super::{Hears, Opener, Profiles};

    /// Only macOS has a MIDI port here.
    pub fn wait(_: &Profiles, _: &Opener, _: &Hears) {}
}
