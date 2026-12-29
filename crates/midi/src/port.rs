//! The ports of the MIDI controllers. Actions.
//!
//! One thread waits for the cable. The LEDs have a thread of their own, so a slow controller holds
//! no other thread. The engine opens one controller at a time. The threads end with the process.

use crate::profile::{Input, Profile};
use crate::stream::Stream;
use measure::{Summary, Times};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, mpsc};
use std::time::{Duration, Instant};
use std::{fs, thread};

/// The profiles that are in the program.
const BUILT_IN: [&str; 2] = [
    include_str!("../profiles/apc-mini-mk2.json"),
    include_str!("../profiles/launchpad-mini-mk3.json"),
];

/// The folder of the MIDI ports of a test, for a debug build only.
#[cfg(debug_assertions)]
const TEST_MIDI: &str = "BOSSYLIGHTS_TEST_MIDI";

/// How often a thread looks for a controller while the system tells it nothing.
const LOOK_EVERY: Duration = Duration::from_millis(50);

/// What a port tells, on the thread that heard it.
pub enum Event {
    /// The controller has its cable, and the engine can set its LEDs.
    Plugged { profile: Arc<Profile>, leds: Leds },
    /// The operator used the control at the place `control` of the profile, with `message`.
    Input {
        control: usize,
        input: Input,
        message: [u8; 3],
    },
    /// The controller sent `message`, and no control of the profile sends it.
    Unknown { message: [u8; 3] },
    /// The cable went.
    Unplugged,
}

type Tell = Arc<dyn Fn(Event) + Send + Sync>;

/// Where the engine finds the controllers and the profiles of the operator.
#[derive(Debug)]
pub struct Ports {
    place: Place,
    /// The folder with the profiles of the operator.
    profiles: Option<PathBuf>,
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
    /// The ports of a test: each entry of this folder is a Unix socket with the name of its port.
    #[cfg(debug_assertions)]
    Test(PathBuf),
}

impl Ports {
    /// The ports of the test in a debug build that a test started, so that no test opens a real
    /// controller. Else the ports of the computer, when the engine may open them. A profile in
    /// the folder `profiles` replaces the built-in profile with its name.
    pub fn new(system: bool, profiles: Option<PathBuf>) -> Option<Self> {
        let work = Work::default();
        #[cfg(debug_assertions)]
        if let Some(folder) = std::env::var_os(TEST_MIDI) {
            let place = Place::Test(folder.into());
            return Some(Self {
                place,
                profiles,
                work,
            });
        }
        let place = Place::System;
        system.then_some(Self {
            place,
            profiles,
            work,
        })
    }

    /// The work of the controllers that [`Ports::open`] opens.
    pub fn work(&self) -> Work {
        self.work.clone()
    }

    /// Opens each controller that has its cable, from now on. `tell` hears each event at once.
    pub fn open(self, tell: impl Fn(Event) + Send + Sync + 'static) -> io::Result<()> {
        let built_in = BUILT_IN.iter().map(|text| Profile::read(text));
        let mut profiles = built_in.collect::<Result<Vec<_>, _>>()?;
        if let Some(folder) = self.profiles {
            own(&folder, &mut profiles);
        }
        let profiles: Vec<Arc<Profile>> = profiles.into_iter().map(Arc::new).collect();
        let tell: Tell = Arc::new(tell);
        let work = self.work;
        let wait = move || match self.place {
            Place::System => system::wait(&profiles, &tell, &work),
            #[cfg(debug_assertions)]
            Place::Test(folder) => test::wait(&folder, &profiles, &tell, &work),
        };
        thread::Builder::new().name("midi".into()).spawn(wait)?;
        Ok(())
    }
}

/// Puts each profile of the operator in the place of the built-in profile with its name: of the
/// JSON files in `folder`, the first one by the name of the file. The engine says which files it
/// does not use.
fn own(folder: &Path, profiles: &mut [Profile]) {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut files: Vec<PathBuf> = entries
        .map(|entry| entry.path())
        .filter(|file| file.extension().is_some_and(|kind| kind == "json"))
        .collect();
    files.sort();
    let names: Vec<&str> = profiles.iter().map(|each| each.name.as_str()).collect();
    let names = names.join(" or ");
    let mut replaced = vec![false; profiles.len()];
    for file in files {
        let read = fs::read_to_string(&file).and_then(|text| Ok(Profile::read(&text)?));
        let reason = match read {
            Ok(profile) => match profiles.iter().position(|each| each.name == profile.name) {
                None => format!("the engine uses only a profile with the name {names}"),
                Some(at) if replaced[at] => "a file before it has a profile with this name".into(),
                Some(at) => {
                    (profiles[at], replaced[at]) = (profile, true);
                    continue;
                }
            },
            Err(error) => error.to_string(),
        };
        eprintln!("the MIDI profile {} is not used: {reason}", file.display());
    }
}

/// Tells what the operator did in `bytes`, and counts the time of this work.
fn hear(profile: &Profile, stream: &mut Stream, bytes: &[u8], tell: &Tell, work: &Work) {
    let begun = Instant::now();
    for message in bytes.iter().filter_map(|byte| stream.next(*byte)) {
        tell(match profile.input(message) {
            Some((control, input)) => Event::Input {
                control,
                input,
                message,
            },
            None => Event::Unknown { message },
        });
    }
    let time = begun.elapsed();
    work.times().count(time);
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

/// The controller of a test: `e2e/controller.ts`.
#[cfg(debug_assertions)]
mod test {
    use super::{Event, LOOK_EVERY, Leds, Profile, Stream, Tell, Work, hear};
    use std::io::{self, Read, Write};
    use std::os::unix::net::UnixStream;
    use std::path::Path;
    use std::sync::Arc;
    use std::thread;

    /// Looks for the socket of each profile again and again: a test makes it when the operator
    /// plugs the cable.
    pub fn wait(folder: &Path, profiles: &[Arc<Profile>], tell: &Tell, work: &Work) {
        loop {
            for profile in profiles {
                let socket = UnixStream::connect(folder.join(&profile.port));
                let _ = socket.and_then(|socket| play(socket, profile, tell, work));
            }
            thread::sleep(LOOK_EVERY);
        }
    }

    /// Hears the controller until its cable goes.
    fn play(
        mut socket: UnixStream,
        profile: &Arc<Profile>,
        tell: &Tell,
        work: &Work,
    ) -> io::Result<()> {
        let mut out = socket.try_clone()?;
        let leds = Leds::new(profile, move |messages| {
            out.write_all(&messages.concat()).is_ok()
        })?;
        tell(Event::Plugged {
            profile: Arc::clone(profile),
            leds,
        });
        let mut stream = Stream::default();
        let mut bytes = [0; 256];
        while let Ok(read @ 1..) = socket.read(&mut bytes) {
            hear(
                profile,
                &mut stream,
                bytes.get(..read).unwrap_or_default(),
                tell,
                work,
            );
        }
        tell(Event::Unplugged);
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{Event, LOOK_EVERY, Leds, Profile, Stream, Tell, Work, hear};
    use core_foundation::runloop::CFRunLoop;
    use coremidi::{
        Client, Destination, Destinations, InputPort, Notification, Object, PacketBuffer,
        PacketList, Source, Sources,
    };
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::{io, thread};

    /// The system tells a process about a cable only on the run loop of the first thread that uses
    /// MIDI, and only while that loop runs. So no other thread asks for a port before, each news
    /// stops the loop, and this thread looks at the ports again.
    pub fn wait(profiles: &[Arc<Profile>], tell: &Tell, work: &Work) {
        let news = Arc::new(AtomicBool::new(false));
        let told = Arc::clone(&news);
        let client = Client::new_with_notifications("Bossylights", move |_: &Notification| {
            told.store(true, Ordering::Relaxed);
            CFRunLoop::get_current().stop();
        });
        let client = match client {
            Ok(client) => client,
            Err(status) => return eprintln!("{}", failed(status)),
        };
        let mut open: Option<(Source, InputPort)> = None;
        loop {
            if let Some((opened, _)) = &open
                && !Sources
                    .into_iter()
                    .any(|source| source.unique_id() == opened.unique_id())
            {
                open = None; // the port hears nothing more
                tell(Event::Unplugged);
            }
            // The first profile that has its ports.
            if open.is_none()
                && let Some((profile, source, destination)) = profiles.iter().find_map(|profile| {
                    let source = Sources
                        .into_iter()
                        .find(|source| is_port(source, &profile.port))?;
                    let destination = Destinations
                        .into_iter()
                        .find(|destination| is_port(destination, &profile.port))?;
                    Some((profile, source, destination))
                })
            {
                match play(&client, &source, destination, profile, tell, work) {
                    Ok(input) => open = Some((source, input)),
                    Err(problem) => eprintln!("{problem}"),
                }
            }
            CFRunLoop::run_current();
            if !news.swap(false, Ordering::Relaxed) {
                thread::sleep(LOOK_EVERY); // the loop ended with no news: it has nothing to wait for
            }
        }
    }

    fn is_port(endpoint: &Object, name: &str) -> bool {
        // macOS puts the name of the device before the name of a port, and can put In or Out after it.
        endpoint
            .display_name()
            .is_some_and(|shown| shown.contains(name))
    }

    /// Hears the controller until the caller drops the port.
    fn play(
        client: &Client,
        source: &Source,
        destination: Destination,
        profile: &Arc<Profile>,
        tell: &Tell,
        work: &Work,
    ) -> io::Result<InputPort> {
        let output = client.output_port("LEDs").map_err(failed)?;
        let leds = Leds::new(profile, move |messages| {
            // A packet holds one system exclusive message only.
            messages.iter().all(|message| {
                let sent = output.send(&destination, &PacketBuffer::new(0, message));
                sent.is_ok()
            })
        })?;
        let mut stream = Stream::default();
        let (heard, keys) = (Arc::clone(profile), Arc::clone(tell));
        let work = work.clone();
        let input = client
            .input_port("Keys", move |packets: &PacketList| {
                for packet in packets.iter() {
                    hear(&heard, &mut stream, packet.data(), &keys, &work);
                }
            })
            .map_err(failed)?;
        input.connect_source(source).map_err(failed)?;
        tell(Event::Plugged {
            profile: Arc::clone(profile),
            leds,
        });
        Ok(input)
    }

    fn failed(status: i32) -> io::Error {
        io::Error::other(format!("the MIDI system failed with {status}"))
    }
}

#[cfg(not(target_os = "macos"))]
mod system {
    use super::{Profile, Tell, Work};
    use std::sync::Arc;

    /// Only macOS has a MIDI port here.
    pub fn wait(_: &[Arc<Profile>], _: &Tell, _: &Work) {}
}
