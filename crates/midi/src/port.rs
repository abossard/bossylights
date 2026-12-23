//! The ports of the MIDI controllers. Actions.
//!
//! One thread waits for the cable. The LEDs have a thread of their own, so a slow controller holds
//! no other thread. The engine opens one controller at a time. The threads end with the process.

use crate::profile::{Input, Profile};
use crate::stream::Stream;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};
use std::time::Duration;
use std::{fs, thread};

/// The profiles that are in the program.
const PROFILE: &str = include_str!("../profiles/apc-mini-mk2.json");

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
        #[cfg(debug_assertions)]
        if let Some(folder) = std::env::var_os(TEST_MIDI) {
            let place = Place::Test(folder.into());
            return Some(Self { place, profiles });
        }
        let place = Place::System;
        system.then_some(Self { place, profiles })
    }

    /// Opens each controller that has its cable, from now on. `tell` hears each event at once.
    pub fn open(self, tell: impl Fn(Event) + Send + Sync + 'static) -> io::Result<()> {
        let built_in = Profile::read(PROFILE)?;
        let own = self
            .profiles
            .and_then(|folder| own(&folder, &built_in.name));
        let profile = Arc::new(own.unwrap_or(built_in));
        let tell: Tell = Arc::new(tell);
        let wait = move || match self.place {
            Place::System => system::wait(&profile, &tell),
            #[cfg(debug_assertions)]
            Place::Test(folder) => test::wait(&folder.join(&profile.port), &profile, &tell),
        };
        thread::Builder::new().name("midi".into()).spawn(wait)?;
        Ok(())
    }
}

/// The profile of the operator with the name `name`: of the JSON files in `folder`, the first one
/// by the name of the file. The engine says which files it does not use.
fn own(folder: &Path, name: &str) -> Option<Profile> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut files: Vec<PathBuf> = entries
        .map(|entry| entry.path())
        .filter(|file| file.extension().is_some_and(|kind| kind == "json"))
        .collect();
    files.sort();
    let mut used = None;
    for file in files {
        let read = fs::read_to_string(&file).and_then(|text| Ok(Profile::read(&text)?));
        let reason = match read {
            Ok(profile) if profile.name != name => {
                format!("the engine uses only a profile with the name {name}")
            }
            Ok(_) if used.is_some() => "a file before it has a profile with this name".into(),
            Ok(profile) => {
                used = Some(profile);
                continue;
            }
            Err(error) => error.to_string(),
        };
        eprintln!("the MIDI profile {} is not used: {reason}", file.display());
    }
    used
}

/// Tells what the operator did in `bytes`.
fn hear(profile: &Profile, stream: &mut Stream, bytes: &[u8], tell: &Tell) {
    for message in bytes.iter().filter_map(|byte| stream.next(*byte)) {
        if let Some((control, input)) = profile.input(message) {
            tell(Event::Input {
                control,
                input,
                message,
            });
        }
    }
}

/// The LEDs of a controller that has its cable.
pub struct Leds(mpsc::Sender<Write>);

enum Write {
    Messages(Vec<u8>),
    Then(Box<dyn FnOnce() + Send>),
}

impl Leds {
    /// Each write goes to `write`, on a thread of its own, until it gives `false`.
    fn new(mut write: impl FnMut(&[u8]) -> bool + Send + 'static) -> io::Result<Self> {
        let (leds, writes) = mpsc::channel();
        let each = move || {
            for next in writes {
                match next {
                    Write::Messages(bytes) if !write(&bytes) => return,
                    Write::Messages(_) => {}
                    Write::Then(done) => done(),
                }
            }
        };
        thread::Builder::new()
            .name("midi leds".into())
            .spawn(each)?;
        Ok(Self(leds))
    }

    /// Sends the MIDI messages `messages`. Nothing once the cable went.
    pub fn send(&self, messages: Vec<u8>) {
        let _ = self.0.send(Write::Messages(messages));
    }

    /// Calls `done` after the messages before it, and drops it when the cable went.
    pub fn then(&self, done: impl FnOnce() + Send + 'static) {
        let _ = self.0.send(Write::Then(Box::new(done)));
    }
}

/// The controller of a test: `e2e/controller.ts`.
#[cfg(debug_assertions)]
mod test {
    use super::{Event, LOOK_EVERY, Leds, Profile, Stream, Tell, hear};
    use std::io::{self, Read, Write};
    use std::os::unix::net::UnixStream;
    use std::path::Path;
    use std::sync::Arc;
    use std::thread;

    /// Looks for the socket again and again: a test makes it when the operator plugs the cable.
    pub fn wait(port: &Path, profile: &Arc<Profile>, tell: &Tell) {
        loop {
            let _ = UnixStream::connect(port).and_then(|socket| play(socket, profile, tell));
            thread::sleep(LOOK_EVERY);
        }
    }

    /// Hears the controller until its cable goes.
    fn play(mut socket: UnixStream, profile: &Arc<Profile>, tell: &Tell) -> io::Result<()> {
        let mut out = socket.try_clone()?;
        let leds = Leds::new(move |bytes| out.write_all(bytes).is_ok())?;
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
            );
        }
        tell(Event::Unplugged);
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{Event, LOOK_EVERY, Leds, Profile, Stream, Tell, hear};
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
    pub fn wait(profile: &Arc<Profile>, tell: &Tell) {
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
            let source = Sources
                .into_iter()
                .find(|source| is_port(source, &profile.port));
            if let Some((opened, _)) = &open
                && source.as_ref().map(|source| source.unique_id()) != Some(opened.unique_id())
            {
                open = None; // the port hears nothing more
                tell(Event::Unplugged);
            }
            if open.is_none()
                && let Some(source) = source
                && let Some(destination) = Destinations
                    .into_iter()
                    .find(|destination| is_port(destination, &profile.port))
            {
                match play(&client, &source, destination, profile, tell) {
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
        endpoint.display_name().as_deref() == Some(name)
    }

    /// Hears the controller until the caller drops the port.
    fn play(
        client: &Client,
        source: &Source,
        destination: Destination,
        profile: &Arc<Profile>,
        tell: &Tell,
    ) -> io::Result<InputPort> {
        let output = client.output_port("LEDs").map_err(failed)?;
        let leds = Leds::new(move |bytes| {
            let sent = output.send(&destination, &PacketBuffer::new(0, bytes));
            sent.is_ok()
        })?;
        let mut stream = Stream::default();
        let (heard, keys) = (Arc::clone(profile), Arc::clone(tell));
        let input = client
            .input_port("Keys", move |packets: &PacketList| {
                for packet in packets.iter() {
                    hear(&heard, &mut stream, packet.data(), &keys);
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
    use super::{Profile, Tell};
    use std::sync::Arc;

    /// Only macOS has a MIDI port here.
    pub fn wait(_: &Arc<Profile>, _: &Tell) {}
}
