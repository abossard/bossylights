//! The headless engine process. Starts the engine and serves its API (see `lib.rs`).
//!
//! One engine per machine and port: a second one finds the port's lock taken and ends
//! before it starts anything. The system frees the lock when the process ends, however.
//! An engine on port 0 has no lock: the system gives it a free port, and no app looks for it.
//! The lock file says [`wire::STOPPED`] after a `Stop`, a `StopAndKeep` or a SIGTERM, and is empty
//! after each other end, so the app knows whether to start the engine again.
//! An engine that got `Stop` stops answering before its process ends, so a new one waits
//! up to [`FREED`] for the lock before it gives up.
//! A SIGTERM, as a log out sends, is a `StopAndKeep`.
//! On `Stop` it saves the show file, prints what it measured to stderr and ends.
//!
//! With `--show <file>` the patch and the groups are opened from the file at start and
//! saved to it after every change. A broken file, or one a check refuses, is left alone:
//! the engine starts with an empty patch and the picture says why. With
//! `--show-locator <file>` the show file is the one that file names, and every Save as
//! names its new file there.
//!
//! With `--copies <folder>` the engine keeps the last 10 different saved states of each show
//! file there (`copies.rs` of the library). Without it, there are no copies.
//!
//! `FxScripts` reads the FX scripts of 2 folders: `--fx-scripts <folder>` is the shipped one,
//! and `--own-fx-scripts <folder>` is the one of the operator (`fx_scripts.rs` of the library).
//!
//! In real time the engine listens for VirtualDJ on TCP port 9996 and announces the Bonjour
//! service `_os2l._tcp` with the name Bossylights (`beat_input::Link`). `--os2l <address>` and
//! `--os2l-name <name>` give another address and another name: a port 0 is a free port. In
//! virtual time no code opens a socket, and the two flags change nothing.
//!
//! The search of the network listens on each address of the computer. With `--network 127.0.0.1` it
//! listens only there and finds only devices on this computer: each test gives it.
//!
//! In real time the engine lists the audio inputs of the system, and opens the one that the
//! operator selects (`beat_input::listen`). In virtual time no code opens a device.
//! With `--midi` the engine opens the MIDI controllers of the show (`midi::Ports`). Without it,
//! no code opens a MIDI port. An end-to-end test has a MIDI port of its own. With
//! `--midi-profiles <folder>` a MIDI profile in the folder, a JSON file as those in
//! `crates/midi/profiles`, replaces the built-in profile with its name. While the file of
//! `--engine-rules <file>` is there, its rules of the view Engine replace the default ones. The
//! lines of `--controls <file>` are the own controls of the programmer (`rig::ControlLines`). The
//! engine writes a session log in the folder of `--session-logs <folder>` when the operator
//! selects one, and the list of the deck events when VirtualDJ connects. With `--doctor-checks <folder>` and `--doctor <folder>` the desk has Doctor: the
//! checks are in the first folder, and the second one keeps the results and the limits of the
//! operator.
//!
//! A debug build started with `--clock virtual` runs the engine in virtual time
//! (`clock.rs` of the library): no engine frame comes unless a command or the debug route
//! `POST /test/advance` asks for it.

#![forbid(unsafe_code)]

use beat_input::{EventLog, Link, NAME, PORT, Sink, System, listen};
use engine::{Engine, Lateness, TickFailed};
use engine_core::{Counters, Universes};
use engine_server::show::Source;
use engine_server::{Sources, Virtual, Way};
use std::fs::{self, File, TryLockError};
use std::io::{ErrorKind, Write};
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::exit;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[path = "report_line.rs"]
mod report_line;

const USAGE: &str = "usage: bossylights-engine [--listen 127.0.0.1:7744] [--universes 63999] [--fixtures <folder>] [--show <file> | --show-locator <file>] [--song-data <folder>] [--musicky-setting <file>] [--copies <folder>] [--fx-scripts <folder>] [--own-fx-scripts <folder>] [--os2l 0.0.0.0:9996] [--os2l-name Bossylights] [--network 0.0.0.0] [--midi] [--midi-profiles <folder>] [--engine-rules <file>] [--controls <file>] [--session-logs <folder>] [--doctor-checks <folder> --doctor <folder> [--build <commit>]]";
/// The flag only a debug build knows.
#[cfg(debug_assertions)]
const DEBUG_USAGE: &str = " [--clock virtual]";
#[cfg(not(debug_assertions))]
const DEBUG_USAGE: &str = "";

/// How long a new engine waits for the lock of an engine that is stopping.
const FREED: Duration = Duration::from_secs(3);
/// How often it looks again meanwhile.
const LOOK: Duration = Duration::from_millis(20);

/// What the process is started with.
struct Settings {
    listen: SocketAddr,
    universes: Universes,
    /// The folder of fixture definitions (QLC+ `.qxf`), read while the engine runs.
    fixtures: Option<PathBuf>,
    /// The folder for application data with the song data of other programs.
    song_data: Option<PathBuf>,
    /// The file that keeps the Musicky folder of the operator.
    musicky_setting: Option<PathBuf>,
    /// Where the show file is: the patch and the groups.
    show: Option<Source>,
    copies: Option<PathBuf>,
    fx_scripts: engine_server::FxFolders,
    /// Where VirtualDJ connects, and the name that the Bonjour service has.
    os2l: SocketAddr,
    os2l_name: String,
    /// Where the search of the network listens.
    network: Ipv4Addr,
    midi: bool,
    /// The folder of the MIDI profiles of the operator.
    midi_profiles: Option<PathBuf>,
    /// The own file of the rules of the view Engine.
    engine_rules: Option<PathBuf>,
    /// The file with the own lines of the controls.
    controls: Option<PathBuf>,
    /// The folder of the session logs.
    session_logs: Option<PathBuf>,
    /// The folder of the checks of Doctor, and the folder of its results and own limits.
    doctor_checks: Option<PathBuf>,
    doctor: Option<PathBuf>,
    /// The commit that built the engine.
    build: Option<String>,
    /// A debug build only: the engine runs in virtual time.
    #[cfg(debug_assertions)]
    virtual_time: bool,
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let settings = settings(&args).unwrap_or_else(|problem| {
        eprintln!("bossylights-engine: {problem}\n{USAGE}{DEBUG_USAGE}");
        exit(2);
    });
    run(settings).await;
    // The runtime would wait for its threads, and one of them can wait for a file that macOS or a lost
    // disk does not give.
    exit(0);
}

/// The own lines of the controls. `None` when there is no such file.
fn own_controls(file: &Path) -> Option<String> {
    match fs::read_to_string(file) {
        Ok(text) => Some(text),
        Err(error) => {
            if error.kind() != ErrorKind::NotFound {
                eprintln!(
                    "bossylights-engine: {} is not read: {error}",
                    file.display()
                );
            }
            None
        }
    }
}

/// Owns the port, engine and process exit for both clean stops and tick failures.
async fn run(settings: Settings) {
    let locked = |port| {
        lock(port).unwrap_or_else(|problem| {
            eprintln!("bossylights-engine: {problem}");
            exit(1);
        })
    };
    // The port is locked before it is bound: an engine that is stopping still listens until
    // it lets go.
    let asked = settings.listen.port();
    let lock = (asked != 0).then(|| locked(asked));
    let listener = tokio::net::TcpListener::bind(settings.listen)
        .await
        .unwrap_or_else(|error| {
            eprintln!(
                "bossylights-engine: cannot listen on {}: {error}",
                settings.listen
            );
            exit(1);
        });
    let listening = listener.local_addr().unwrap_or_else(|error| {
        eprintln!("bossylights-engine: no address to listen on: {error}");
        exit(1);
    });
    // No outputs yet: a client adds them with `SetOutput`.
    let (mut engine, mut sender, clock) = start(&settings).unwrap_or_else(|error| {
        eprintln!("bossylights-engine: the tick thread did not start: {error}");
        exit(1);
    });
    if let Some(own) = settings.controls.as_deref().and_then(own_controls) {
        sender.use_controls(&own);
    }
    // In virtual time the clock of the route has the beats: no socket and no device opens.
    let sources = Sources::default();
    let _link = open_sources(&mut engine, &settings, &sources);
    println!(
        "bossylights-engine listening on http://{listening}, {} universes",
        settings.universes.count()
    );
    // On the heap: in a debug build the future of the server is large.
    let files = engine_server::Files {
        fixtures: settings.fixtures,
        show: settings.show,
        song_data: settings.song_data,
        musicky_setting: settings.musicky_setting,
        copies: settings.copies,
        fx_scripts: settings.fx_scripts,
        engine_rules: settings.engine_rules,
        session_logs: settings.session_logs,
        doctor: (settings.doctor_checks.zip(settings.doctor)).map(|(checks, own)| {
            engine_server::DoctorFolders {
                checks,
                own,
                build: settings.build,
            }
        }),
    };
    let mut engine = Box::pin(engine_server::serve_with(
        listener,
        engine,
        sender,
        clock,
        sources,
        files,
        midi::Ports::new(settings.midi, settings.midi_profiles),
        cfg!(target_os = "macos"),
        settings.network,
    ))
    .await
    .unwrap_or_else(|error| {
        eprintln!("bossylights-engine: {error}");
        exit(1);
    });
    match report(&mut engine) {
        Ok(report) => eprint!("{report}"),
        Err(error) => {
            eprintln!("bossylights-engine: {error}");
            exit(1);
        }
    }
    // Each device takes its last frame here. A new engine that waits for the lock sends after it.
    drop(engine);
    if let Some(mut lock) = lock
        && let Err(error) = lock.write_all(wire::STOPPED.as_bytes())
    {
        eprintln!(
            "bossylights-engine: cannot write to the lock file that the engine stopped: {error}"
        );
    }
}

/// The engine, in virtual time when a debug build is asked for it.
fn start(settings: &Settings) -> std::io::Result<(Engine, engine::Sender, Option<Virtual>)> {
    #[cfg(debug_assertions)]
    if settings.virtual_time {
        return Virtual::start(settings.universes)
            .map(|(engine, sender, clock)| (engine, sender, Some(clock)));
    }
    Engine::start(settings.universes).map(|(engine, sender)| (engine, sender, None))
}

/// Opens the `sources` of the beats, when the engine runs in real time: the audio input hears the
/// devices of the system, and the link to VirtualDJ opens. The desk works without them: it says
/// why on stderr.
fn open_sources(engine: &mut Engine, settings: &Settings, sources: &Sources) -> Option<Link> {
    let way = engine.beats().map(Way);
    if let Some(folder) = settings.session_logs.clone() {
        match EventLog::start(folder, way.as_ref().map_or(0, Way::now)) {
            Ok(log) => sources.virtualdj.log(log),
            Err(error) => eprintln!("bossylights-engine: no list of the deck events: {error}"),
        }
    }
    let way = Arc::new(Mutex::new(way?));
    if let Err(error) = listen(sources.input.clone(), System, Arc::clone(&way)) {
        eprintln!("bossylights-engine: no audio input: {error}");
    }
    let address = settings.os2l;
    Link::open(address, &settings.os2l_name, way, sources.virtualdj.clone())
        .map_err(|error| {
            eprintln!("bossylights-engine: no link to VirtualDJ on {address}: {error}")
        })
        .ok()
}

/// Holds the lock of `port` for as long as the process runs, or says who has it. Waits up
/// to [`FREED`] while another engine has it: one that is stopping lets go when it ends.
/// Empties the file, which can say that the engine before stopped.
fn lock(port: u16) -> Result<File, String> {
    let path = std::env::home_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(wire::engine_lock(port));
    if let Some(folder) = path.parent() {
        let _ = fs::create_dir_all(folder); // The open below says what is wrong.
    }
    // The file stays there, and this user cannot write it after an engine of another user, for
    // example with `sudo`: then it is opened for reading. A lock does not need write access.
    let file = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&path)
        .or_else(|_| File::open(&path))
        .map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let until = Instant::now() + FREED;
    loop {
        match file.try_lock() {
            Ok(()) => {
                let _ = file.set_len(0); // The file of another user stays as it is.
                return Ok(file);
            }
            Err(TryLockError::WouldBlock) if Instant::now() < until => thread::sleep(LOOK),
            Err(TryLockError::WouldBlock) => {
                return Err(format!(
                    "another engine already runs on port {port}. Stop it first (the API's Stop), or pick another port with --listen"
                ));
            }
            Err(TryLockError::Error(e)) => {
                return Err(format!("cannot lock {}: {e}", path.display()));
            }
        }
    }
}

/// What the engine measured, one line each: the frames, then every output's lateness.
fn report(engine: &mut Engine) -> Result<String, TickFailed> {
    let picture = engine.fresh()?;
    let frame = picture.frame();
    let outputs = picture.performance().attached_outputs();
    let lines = outputs.filter_map(|(number, output)| {
        let lateness = picture.lateness(number)?;
        Some(line(number.slot() + 1, output.counters, lateness))
    });
    Ok(format!("bossylights-engine stopped at frame {frame}\n") + &lines.collect::<String>())
}

/// One output's line.
fn line(n: usize, c: Counters, lateness: Lateness) -> String {
    format!("output {n}: {}\n", report_line::counts(c, lateness))
}

fn settings(args: &[String]) -> Result<Settings, String> {
    let mut settings = Settings {
        listen: SocketAddr::from(([127, 0, 0, 1], 7744)),
        universes: Universes::ALL,
        fixtures: None,
        show: None,
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts: engine_server::FxFolders::default(),
        os2l: SocketAddr::from((Ipv4Addr::UNSPECIFIED, PORT)),
        os2l_name: NAME.to_owned(),
        network: Ipv4Addr::UNSPECIFIED,
        midi: false,
        midi_profiles: None,
        engine_rules: None,
        controls: None,
        session_logs: None,
        doctor_checks: None,
        doctor: None,
        build: None,
        #[cfg(debug_assertions)]
        virtual_time: false,
    };
    let mut args = args.iter();
    while let Some(flag) = args.next() {
        if flag == "--midi" {
            settings.midi = true;
            continue;
        }
        let value = args.next().ok_or(format!("{flag} needs a value"))?;
        match flag.as_str() {
            "--listen" => {
                settings.listen = value
                    .parse()
                    .map_err(|_| format!("not an address: {value}"))?;
                engine_server::local_only(settings.listen)?;
            }
            "--universes" => {
                settings.universes = value
                    .parse()
                    .ok()
                    .and_then(Universes::new)
                    .ok_or(format!("universes are 1 to {}", engine_core::MAX_UNIVERSES))?;
            }
            "--fixtures" => settings.fixtures = Some(PathBuf::from(value)),
            "--show" | "--show-locator" if settings.show.is_some() => {
                return Err("one show: --show or --show-locator, once".to_owned());
            }
            "--show" => settings.show = Some(Source::File(PathBuf::from(value))),
            "--show-locator" => settings.show = Some(Source::Locator(PathBuf::from(value))),
            "--song-data" => settings.song_data = Some(PathBuf::from(value)),
            "--musicky-setting" => settings.musicky_setting = Some(PathBuf::from(value)),
            "--copies" => {
                let folder = PathBuf::from(value);
                if !folder.is_absolute() {
                    return Err(format!("the folder of the copies is not absolute: {value}"));
                }
                settings.copies = Some(folder);
            }
            "--fx-scripts" => settings.fx_scripts.shipped = Some(PathBuf::from(value)),
            "--own-fx-scripts" => settings.fx_scripts.own = Some(PathBuf::from(value)),
            "--os2l" => {
                settings.os2l = value
                    .parse()
                    .map_err(|_| format!("not an address: {value}"))?;
            }
            "--midi-profiles" => settings.midi_profiles = Some(PathBuf::from(value)),
            "--engine-rules" => settings.engine_rules = Some(PathBuf::from(value)),
            "--controls" => settings.controls = Some(PathBuf::from(value)),
            "--session-logs" => settings.session_logs = Some(PathBuf::from(value)),
            "--doctor-checks" => settings.doctor_checks = Some(PathBuf::from(value)),
            "--build" => settings.build = Some(value.clone()),
            "--doctor" => settings.doctor = Some(PathBuf::from(value)),
            "--os2l-name" => settings.os2l_name.clone_from(value),
            "--network" => {
                settings.network = value
                    .parse()
                    .map_err(|_| format!("not an address: {value}"))?;
            }
            #[cfg(debug_assertions)]
            "--clock" => {
                if value != "virtual" {
                    return Err(format!("the clock is virtual, not {value}"));
                }
                settings.virtual_time = true;
            }
            _ => return Err(format!("unknown flag: {flag}")),
        }
    }
    Ok(settings)
}
