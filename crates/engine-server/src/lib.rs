//! The engine API on one WebSocket. What the messages are: `wire::Request` and
//! `wire::Reply`. This file moves them, and holds these policies:
//!
//! | Policy | Where |
//! |---|---|
//! | revision history: each change keeps its moment until a snapshot passes it | `Moment` |
//! | an edit prepared on a base another change replaced is prepared again | `PREPARES` |
//! | an output edit waits for the old route to finish | `CUTOVER_WAIT` |
//! | an edit turn passes one gate before the front: a press waits for at most one edit turn | `Api::turn`, `Api::edits` |
//! | Load counts a press and an edit from the arrival of its bytes at the engine | `arrival`, `Api::pressing`, `edit` |
//! | at most 64 connections are open; the last place is kept for an app window | `PLACES`, `place`, `Place` |
//! | at a `Stop`, `serve` waits at most 1 s for the HTTP connections that did not upgrade; after a failed tick it does not wait | `end` |
//! | at a `Stop`, each WebSocket reply has its own 1 s wait, close gets one try, and the client has 1 s to close its side | `end`, `drain` |
//!
//! | Route | What |
//! |---|---|
//! | `GET /health` | `ok` while the engine runs |
//! | `GET /load` | the load of each running part as JSON, as the request `Load` answers it: the wait, lateness and press latency of each output, the Playhead, the audio hash and the link to VirtualDJ |
//! | `GET /version` | the API version, as text: a client checks it before it talks |
//! | `GET /song/<audio hash>/waveform` | the waveform of a song of the Song list as JSON, or 404 when it has none (`songs.rs`) |
//! | `GET /song/<audio hash>/light/<from>/<to>/<count>` | the light of a song at `count` times between 2 of its times in ms, as JSON, or 404 (`songs.rs`) |
//! | `GET /api` | WebSocket: `Send`, `Query`, `Subscribe`, `Stop`, `Types`, `Fixture`, `FxScripts`, `Bodies`, `Lights`, `Load`, `AddFolder`, `OpenSong`, `PlaySong`, `PauseSong`, `JumpSong`, `PerformSong`, `RecordLive`, `PlayAgain`, `ClosePlayAgain`, `PutScreen`, `RemoveScreen`, `ShowPlace`, `Select`, `Program` in, JSON replies out |
//! | `POST /test/advance` | a debug build in virtual time only: runs the engine frames of a time span (`clock.rs`) |
//! | `POST /test/beats` | a debug build in virtual time only: beats of a tempo source for the clock, before the engine frames at their time (`clock.rs`) |
//! | `POST /test/samples?time=<ms>` | a debug build in virtual time only: the samples of a sound for the audio input, read before the engine frames at their time (`clock.rs`) |
//! | `POST /test/os2l?time=<ms>` | a debug build in virtual time only: the bytes of an OS2L connection of VirtualDJ, decoded before the engine frames at their time. Empty bytes end the connection (`clock.rs`) |
//! | `POST /test/add-folder` | a debug build: the body is the path of a folder, and the engine adds each audio file of it to the Song list, as `AddFolder` does (`songs.rs`) |
//! | `GET /test/saved` | `test-support` only: wait for pending show saves, whether they succeed or not |
//!
//! The engine listens on `127.0.0.1` only: no other machine reaches it.
//! The plain routes allow any origin, so a web page can read them: they change nothing.
//! The WebSocket commands the lights, so only the pages in `WINDOWS` and `UI` may open it,
//! and clients that are no web page (they send no `Origin`). Any other page gets 403.

#![forbid(unsafe_code)]

mod adapters;
mod arrival;
mod auto_dj;
mod awake;
mod changes;
mod choices;
mod clock;
mod collector;
mod controller;
mod copies;
mod corrections;
mod covered;
mod deck_songs;
mod devices;
mod doctor;
mod doctor_watch;
mod doctor_work;
mod end;
mod engine_history;
mod engine_view;
mod file_waits;
mod follow;
mod followed;
mod found;
mod functions;
mod fx_draw;
mod fx_film;
mod fx_scripts;
mod hashes;
mod library;
mod musicky;
mod played;
mod programmer;
mod record_live;
mod report_line;
mod rules_file;
mod running;
mod session_log;
pub mod show;
mod song_facts;
mod song_show;
mod songs;
mod tapped;
mod update;
mod way;

#[cfg(feature = "test-support")]
pub use arrival::signal_arrival;
pub use clock::Virtual;
pub use fx_scripts::FxFolders;
pub use way::Way;

use ::show::Edit;
use adapters::Adapters;
use arrival::{Arrival, Arrivals};
use axum::Router;
use axum::extract::connect_info::{ConnectInfo, Connected};
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade, close_code};
use axum::extract::{RawQuery, State};
use axum::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, CONTENT_TYPE, ORIGIN};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::serve::IncomingStream;
use beat_input::{Input, InputView, Mixer, VirtualDj};
use corrections::Corrections;
use cue_stacks::preview::TopicLight;
use cue_stacks::{PhaseMap, Plan, Screens, Show, Take, TakeTime};
use engine::{
    Arrived, Base, Begun, Engine, Hand, LightWay, LightsNow, OutputWaits, Prepared, Previews,
    ProjectView, Readings, ScreenEdit, Sender, Sends, Snapshot, Stage, TickStatus,
};
use engine_core::health::HealthSample;
use engine_core::record::PartKind;
use engine_core::{
    ActiveCues, Button, ChannelLevel, ChannelNumbers, ColourPalette, Command, Controls, Cue, Draws,
    ExecuteControl, GroupMaster, Grouped, HeldLight, Kind, MadeType, Mapping, NewFixture,
    OutputNumber, Patched, Play, Position, PositionPalette, Project, ProjectOutput, Real, Refusal,
    ReportPeriod, Rgb, SavedCue, SavedTiming, ShowFile, Since, SongCueEdit, SongParts,
    StackChaseOrder, StackColour, StackFadeOut, StackPriority, StackSoloGroup, StackSpeed,
    StackTimeUnit, Status, StoredLayout, Text, UniverseSet,
};
use file_waits::FileWaits;
use library::Shelf;
use measure::{Summary, Times};
use programmer::{Change, Moves, Programmer};
use projection::Question;
use record_live::{RecordLive, Told};
use rig::{GroupProperties, Patch};
use song_facts::SongFacts;
#[cfg(feature = "test-support")]
pub use song_facts::hold_phases;
use song_show::{SongPlan, SongShow};
use std::collections::{BTreeMap, VecDeque};
use std::future::poll_fn;
use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::num::{NonZeroU16, NonZeroU64};
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock, PoisonError, Weak};
use std::task::Poll;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{Mutex, MutexGuard, Notify, broadcast, mpsc, oneshot, watch};
use tokio::task::{JoinError, JoinHandle};
use tokio::time::MissedTickBehavior;
use wire::{
    API_VERSION, Act, AllScriptsLoad, AudioHash, AudioInput, CLOSE_STOPPED, ControlShown, CueTime,
    DoctorAct, DrawRate, Follows, FxLoad, HeldChannels, HeldGroup, LabelStacks, Library, LinkLoad,
    LitNow, Load, LogSetting, NamedTake, OpenSong, OutputLoad, PhaseStacks, PictureLoad,
    PlayingSong, PreviewLoad, Reply, Request, RoomPicture, SaveFailure, ScopeStacks, ScriptLoad,
    Select, ShownPage, SongCues, SongPhases, SongStack, SongThatPlays, Steps, UndoLoad,
    VisualizerDrew, WaitingChange, Watched,
};

/// Whether the engine may listen on `address`: `127.0.0.1` only, any port. A calculation.
pub fn local_only(address: SocketAddr) -> Result<(), String> {
    if address.ip() == Ipv4Addr::LOCALHOST {
        Ok(())
    } else {
        Err(format!(
            "the engine listens on 127.0.0.1 only, not on {}",
            address.ip()
        ))
    }
}

/// Serves the API on `listener` until Stop or a failed tick. A listener on any address but
/// `127.0.0.1` is refused before anything starts ([`local_only`]). Failure closes connections
/// and returns [`engine::TickFailed`]. A clean Stop saves the last change and returns the engine: the caller reports and
/// drops it. The fixture library is read from `fixtures` while the engine runs. The patch
/// and the groups are opened from the show file `show` names and saved to it after every
/// change.
pub fn serve(
    listener: TcpListener,
    engine: Engine,
    sender: Sender,
    fixtures: Option<PathBuf>,
    show: Option<show::Source>,
) -> impl Future<Output = io::Result<Engine>> {
    serve_on(listener, engine, sender, None, fixtures, show)
}

/// [`serve`], in virtual time with a `clock` ([`Virtual`], a debug build only): each
/// command runs 1 engine frame, and `POST /test/advance` runs the engine frames of a
/// time span.
pub async fn serve_on(
    listener: TcpListener,
    engine: Engine,
    sender: Sender,
    clock: Option<Virtual>,
    fixtures: Option<PathBuf>,
    show: Option<show::Source>,
) -> io::Result<Engine> {
    let files = Files {
        fixtures,
        show,
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts: FxFolders::default(),
        engine_rules: None,
        session_logs: None,
        doctor: None,
    };
    let sources = Sources::default();
    let (midi, keep_awake) = (None, false);
    serve_with(
        listener,
        engine,
        sender,
        clock,
        sources,
        files,
        midi,
        keep_awake,
        Ipv4Addr::LOCALHOST,
    )
    .await
}

/// The sources of the beats besides the desk itself. In real time the caller lets them hear the
/// devices of the system ([`beat_input::listen`]) and VirtualDJ ([`beat_input::Link`]). Each
/// clone is the same sources.
#[derive(Clone, Default)]
pub struct Sources {
    /// The audio input that the operator selects.
    pub input: Input,
    pub virtualdj: VirtualDj,
}

impl Sources {
    /// Gives the sources the choices of the operator that the show `show` keeps.
    fn follow(&self, show: &Show) {
        self.input.choose(show.audio_input());
        self.virtualdj.report_every(show.vdj_report_period());
    }
}

/// What the server reads from the disk, and where it writes the show.
pub struct Files {
    /// The folder of fixture definitions.
    pub fixtures: Option<PathBuf>,
    pub show: Option<show::Source>,
    /// The folder for application data that holds the song data of other programs
    /// (`song_facts.rs`).
    pub song_data: Option<PathBuf>,
    /// The file that keeps the Musicky folder of the operator (`musicky.rs`). With none, the desk
    /// looks in the folder `Musicky` of `song_data`.
    pub musicky_setting: Option<PathBuf>,
    /// The folder that keeps the copies of each show (`copies.rs`). `None`: no copies.
    pub copies: Option<PathBuf>,
    pub fx_scripts: FxFolders,
    /// The own file of the rules of the view Engine. `None`: the desk has the default rules and
    /// writes none.
    pub engine_rules: Option<PathBuf>,
    /// The folder of the session logs (`session_log.rs`). `None`: the engine writes none.
    pub session_logs: Option<PathBuf>,
    /// The folders of Doctor (`doctor.rs`). `None`: the desk has no Doctor.
    pub doctor: Option<DoctorFolders>,
}

/// Where Doctor reads its checks, and where it keeps the results and the limits of the operator.
pub struct DoctorFolders {
    pub checks: PathBuf,
    pub own: PathBuf,
    /// The commit that built the engine, for each result. `None` for a development build.
    pub build: Option<String>,
}

/// [`serve_on`], with the `sources` of the beats, with the folders of the song
/// data and of the copies, and with the MIDI controller that has its cable in one of the ports `midi`.
/// With `keep_awake` it also keeps the Mac awake while the show has an output (`awake.rs`). Only the
/// program of the engine asks for it, so no test of a crate starts a program. The search of the network
/// listens on `network`: a test gives `127.0.0.1`, so macOS does not ask if the test may accept
/// connections.
#[expect(
    clippy::too_many_arguments,
    reason = "the one start of the program: each part of it, and whether it keeps the Mac awake"
)]
pub async fn serve_with(
    listener: TcpListener,
    engine: Engine,
    sender: Sender,
    clock: Option<Virtual>,
    sources: Sources,
    files: Files,
    midi: Option<midi::Ports>,
    keep_awake: bool,
    network: Ipv4Addr,
) -> io::Result<Engine> {
    local(&listener)?;
    let listener = Arrivals::start(listener, engine.output_waits()).await?;
    // On the heap: the engine and its front are too large for each call on the stack.
    Box::pin(run(
        listener,
        engine,
        sender,
        clock,
        sources,
        files,
        midi,
        keep_awake,
        network,
        end::HTTP_WAIT,
        end::REPLY_WAIT,
    ))
    .await
}

/// Under `test-support`: [`serve`], with a test listener and adjustable Stop waits. A
/// test that expects no cut gives a limit far above its hang guard.
#[cfg(feature = "test-support")]
pub async fn serve_waiting(
    listener: impl axum::serve::Listener<Addr = SocketAddr>,
    engine: Engine,
    sender: Sender,
    fixtures: Option<PathBuf>,
    show: Option<show::Source>,
    http_wait: Duration,
    reply_wait: Duration,
) -> io::Result<Engine> {
    local(&listener)?;
    let listener = arrival::Direct(listener);
    let files = Files {
        fixtures,
        show,
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts: FxFolders::default(),
        engine_rules: None,
        session_logs: None,
        doctor: None,
    };
    let sources = Sources::default();
    let (midi, keep_awake) = (None, false);
    run(
        listener,
        engine,
        sender,
        None,
        sources,
        files,
        midi,
        keep_awake,
        Ipv4Addr::LOCALHOST,
        http_wait,
        reply_wait,
    )
    .await
}

/// Refuses a listener that is not [`local_only`].
fn local(listener: &impl axum::serve::Listener<Addr = SocketAddr>) -> io::Result<()> {
    local_only(listener.local_addr()?)
        .map_err(|problem| io::Error::new(io::ErrorKind::InvalidInput, problem))
}

#[expect(
    clippy::too_many_arguments,
    reason = "the one start of each way to serve: the engine, its clock, the files and the waits"
)]
async fn run<L: axum::serve::Listener<Addr = SocketAddr>>(
    listener: L,
    mut engine: Engine,
    mut sender: Sender,
    clock: Option<Virtual>,
    sources: Sources,
    files: Files,
    midi: Option<midi::Ports>,
    keep_awake: bool,
    network: Ipv4Addr,
    http_wait: Duration,
    reply_wait: Duration,
) -> io::Result<Engine>
where
    Arrival: for<'a> Connected<IncomingStream<'a, L>>,
{
    let terminated = end::terminated();
    let (life, mut stopped) = watch::channel(ServerLife::Running);
    let (save_last, keeper_stop) = watch::channel(false);
    let Files {
        fixtures,
        show,
        song_data,
        musicky_setting,
        copies,
        fx_scripts,
        engine_rules,
        session_logs,
        doctor,
    } = files;
    let hashes = Arc::new(hashes::Hashes::new());
    let (show, mut location) = show.map_or((None, show::Location::default()), |source| {
        let (named, location) = source.start();
        (Some(named.map(show::startup_path)), location)
    });
    let named = show.as_ref().and_then(|named| named.as_deref().ok());
    location.copies = copies::Copies::new(copies, named);
    let nothing = show::OpenedShow::nothing;
    let opened = match &show {
        None => nothing(ShowFile::None),
        Some(Ok(_)) if location.not_opened.is_some() => nothing(ShowFile::Gone),
        Some(Ok(path)) => match show::open_with_songs(path, fixtures.as_deref(), &mut sender) {
            Ok(opened) => {
                if !opened.file.saves() {
                    location.not_opened = Some(path.clone());
                }
                opened
            }
            // Nothing stops the outputs before the API serves (plan #507, row O13).
            Err(show::Stopping) => {
                drop(tokio::task::spawn_blocking(move || drop((sender, engine))));
                return Err(io::Error::other(
                    "the outputs stopped while the show opened",
                ));
            }
        },
        Some(Err(why)) => nothing(ShowFile::LeftAlone { why: *why }),
    };
    let show::OpenedShow {
        file: opened,
        songs: listed,
        late_takes,
    } = opened;
    // After the show is open: it reads its own definitions, and the light does not wait for the rest.
    let shelf = library::start(fixtures.clone());
    // What played before an end that was no normal Stop. It stays on the disk for the next start
    // when its show does not open.
    let played = match &show {
        Some(Ok(path)) if opened.saves() => played::read(path),
        Some(_) | None => None,
    };
    let again = played.is_some();
    let (questions, asked) = mpsc::unbounded_channel();
    let offer = played::Offer::new(played.clone().and_then(|all| all.of_show(&sender.show())));
    let songs = songs::Songs::new(listed, sources.virtualdj.clone());
    let script_memory = [(); 2].map(|()| fx_draw::Memory::default());
    let [of_stage, of_previews] = script_memory.clone();
    let load = fx_draw::load_from(fx_scripts.clone(), sources.input.clone(), of_stage, false);
    engine.draw_with(&load);
    let waiting_scripts = Box::new(engine.waiting_scripts());
    let load = fx_draw::load_from(fx_scripts.clone(), sources.input.clone(), of_previews, true);
    let previews = engine.previews(&load)?;
    let (no_room, shown_no_room) = watch::channel([None; 2]);
    if let Some(way) = engine.decks() {
        sources.virtualdj.lead(way);
    }
    let (record_live, told) = RecordLive::new();
    let place = watch::channel(controller::Place::default()).0;
    let trace = controller::Trace::channel();
    let preview_ways = broadcast::channel(PREVIEW_WAYS).0;
    let session_log = watch::channel(Arc::default()).0;
    let shown_doctor = watch::channel(None).0;
    let file_waits = FileWaits::new();
    let (doctor_acts, acted) = mpsc::unbounded_channel();
    let musicky = musicky::Setting::new(song_data.as_deref(), musicky_setting);
    let corrections = Corrections::default();
    let (facts, shown_facts) =
        watch::channel(SongFacts::before_reading(musicky.folder().is_some()));
    let read_facts = song_facts::watch(
        musicky.watch(),
        musicky.default.clone(),
        songs.watch(),
        Arc::clone(&hashes),
        corrections.clone(),
    );
    let (searches, searched) = std::sync::mpsc::channel();
    let found = found::start(
        Arc::clone(&hashes),
        found::Asked {
            songs: songs.watch(),
            offer: offer.watch(),
            record_live: record_live.watch(),
            as_recorded: record_live.watch_as_recorded(),
            place: place.subscribe(),
            no_room: shown_no_room,
            session_log: session_log.subscribe(),
            file_waits: file_waits.watch(),
            doctor: shown_doctor.subscribe(),
        },
        shown_facts,
        sources.clone(),
        searched,
        file_waits.clone(),
        network,
    );
    let deck_songs = found.deck_songs.clone();
    let (found_adapters, found_network) = (found.adapters.clone(), found.network.clone());
    let (file_state, _) = watch::channel(opened);
    let (moments, taken) = mpsc::unbounded_channel();
    let (newest_asks, newest_asked) = mpsc::unbounded_channel();
    let show_id = 0;
    let saved = show::Kept::of_show(&sender, show_id, songs.all(), late_takes.into());
    let (patch, _) = watch::channel(saved.clone());
    let (saves, keeper) = show::keep_at(
        show.and_then(Result::ok).filter(|_| opened.saves()),
        location,
        saved,
        patch.subscribe(),
        file_state.clone(),
        keeper_stop.clone(),
        file_waits.clone(),
    );
    let first = Moment::of(&sender, show_id);
    found.sources.follow(&first.show);
    // A snapshot of a wake after every command queued so far: taken under `first`.
    let (mut ticking, asks) = clock.map(|clock| clock.parts(&sources)).unzip();
    let fresh = match &mut ticking {
        Some(ticking) => ticking.fresh(&mut engine, &first.project),
        None => engine.fresh(),
    };
    let snapshot = match fresh {
        Ok(snapshot) => snapshot,
        Err(_) => return Err(failed_engine(engine, sender)),
    };
    let picture = Picture::of(Box::new(snapshot.clone()), &first, &shelf, &found, None);
    let through = Arc::clone(&first.through);
    let grabs = sender.grabs_revision();
    let front = Front {
        shelf: shelf.clone(),
        found,
        moments: taken,
        kept: VecDeque::from([first]),
    };
    let (painted, pictures) = watch::channel(Arc::new(picture));
    let playing = tokio::spawn(played::keep(
        saves.active.clone(),
        pictures.clone(),
        keeper_stop,
        played,
    ));
    let api = Arc::new(Api {
        fx_scripts,
        searches,
        moments,
        patch,
        saves,
        show: file_state,
        sender: Mutex::new(Publisher {
            show_id,
            sender,
            through,
            grabs,
        }),
        edits: Mutex::new(()),
        tick: engine.tick_status(),
        sends: engine.sends(),
        waits: engine.output_waits(),
        hashes,
        input: sources.input,
        controller_work: midi.as_ref().map(midi::Ports::work).unwrap_or_default(),
        profiles: midi.as_ref().map(midi::Ports::profiles).unwrap_or_default(),
        songs,
        virtualdj: sources.virtualdj.clone(),
        facts,
        corrections,
        musicky,
        fixtures,
        offer,
        record_live,
        visualizer: watch::channel(BTreeMap::new()).0,
        place,
        lights: watch::channel(controller::Lights::new()).0,
        no_room,
        session_log,
        file_waits,
        doctor: shown_doctor,
        doctor_acts,
        engine_view: questions,
        readings: engine.readings(),
        trace,
        life,
        reply_wait,
        connections: watch::channel(()).0,
        places: AtomicU16::new(0),
        pictures,
        song_light: std::sync::Mutex::new(Times::ZERO),
        controller_times: std::sync::Mutex::default(),
        previews,
        waiting_scripts,
        script_memory,
        choices: choices::Watches::default(),
        preview_ways,
        newest_asks,
        shelf,
        test_page: test_page(),
        clock: asks,
        #[cfg(feature = "test-support")]
        turns_waiting: watch::channel(0).0,
    });
    let keeper = tokio::spawn(keeper);
    let engine_view = tokio::spawn(engine_view::run(
        Arc::clone(&api),
        engine.records(),
        asked,
        again,
        engine_rules,
        session_logs,
    ));
    let doctor = tokio::spawn(doctor::run(Arc::clone(&api), acted, doctor));
    let (finish_reader, finished) = oneshot::channel();
    // a press does not wait for the picture of a large show
    let reader = on_thread(
        "pictures",
        read(
            Reading {
                engine,
                front,
                painted,
                api: Arc::clone(&api),
            },
            ticking,
            newest_asked,
            finished,
        ),
    )?;
    let controller = tokio::spawn(controller::run(Arc::clone(&api), midi));
    let _follows = tokio::spawn(follow::again(
        Arc::clone(&api),
        found_adapters,
        found_network,
    ));
    let awake = tokio::spawn(awake::run(Arc::clone(&api), keep_awake));
    let facts = tokio::spawn(song_facts::follow(Arc::clone(&api), read_facts));
    let grids = tokio::spawn(songs::keep_grids(Arc::clone(&api), deck_songs));
    let shows = tokio::spawn(deck_songs::follow(Arc::clone(&api)));
    let adds = tokio::spawn(deck_songs::add_new(Arc::clone(&api)));
    let next_songs = tokio::spawn(auto_dj::next_songs(Arc::clone(&api)));
    let taps = tokio::spawn(tapped::keep(Arc::clone(&api)));
    // a press does not wait for the calculations of a long recording
    let recorder = on_thread("recording", record_live::keep(Arc::clone(&api), told))?;
    let any = || [(ACCESS_CONTROL_ALLOW_ORIGIN, "*")];
    let routes = Router::new()
        .route("/health", get(health_status))
        .route("/load", get(load_status))
        .route("/engine/projection", get(engine_projection))
        .route("/controller", get(trace_controller))
        .route("/fx/{file}/film", get(fx_film::film))
        .route("/song/{hash}", get(songs::file))
        .route("/song/{hash}/waveform", get(songs::waveform))
        .route("/song/{hash}/light/{from}/{to}/{count}", get(songs::light))
        .route(
            "/version",
            get(move || async move { (any(), API_VERSION.to_string()) }),
        )
        .route("/api", get(connect));
    #[cfg(feature = "test-support")]
    let routes = routes.route("/test/saved", get(wait_for_saves));
    let routes =
        songs::routes(clock::routes(routes, api.clock.is_some())).with_state(Arc::clone(&api));
    let routes = routes.into_make_service_with_connect_info::<Arrival>();
    let ends = Arc::clone(&api);
    let axum = axum::serve(listener, routes).with_graceful_shutdown(async move {
        tokio::select! {
            () = async { drop(stopped.wait_for(|life| life.ending()).await) } => {}
            () = terminated => ends.stopping(ServerLife::StoppingKept).await,
        }
    });
    let served = end::served(axum.into_future(), api.life.subscribe(), http_wait).await;
    // The least of the ends: it changes nothing after a request that stopped the engine.
    api.stopping(ServerLife::StoppingKept).await;
    // stopping() crossed the publisher lock: even an edit racing the unwind has now
    // given its admitted patch to the keeper. No later admission can change it.
    // The pass of Record live goes into that show after the outputs went dark and before
    // the last save: this order is the whole guarantee that a quit loses no action.
    let _ = recorder.await;
    save_last.send_replace(true);
    // Axum runs upgraded sockets in detached tasks. The reader must still observe a
    // failure that cancels their clean Stop drains, including a blocked socket write.
    api.connections.closed().await;
    let saved = keeper.await;
    let playing = playing.await;
    let _ = controller.await;
    let _ = awake.await;
    let _ = facts.await;
    if api.corrections.wait() {
        let api = Arc::clone(&api);
        let write = move || api.corrections.write(api.musicky.folder().as_deref());
        let _ = tokio::time::timeout(QUIT_WRITE, tokio::task::spawn_blocking(write)).await;
    }
    let _ = grids.await;
    let _ = shows.await;
    let _ = adds.await;
    let _ = next_songs.await;
    let _ = taps.await;
    let _ = doctor.await;
    let _ = engine_view.await;
    let _ = finish_reader.send(());
    let engine = reader.await.map_err(io::Error::other)?;
    if api.tick_failed() {
        return Err(failed_engine(engine, api));
    }
    saved.map_err(io::Error::other)?;
    served?;
    // A normal Stop leaves nothing to play again.
    if let Some(show) = playing.map_err(io::Error::other)?
        && *api.life.borrow() == ServerLife::Stopping
    {
        played::remove(&show);
    }
    Ok(engine)
}

/// The tick is gone. Joining its output cleanup can wait on a stuck driver. Give the
/// engine and its front to the blocking pool so the executable can report the failure
/// and exit. A normal Stop still returns the engine for its final report and joins.
fn failed_engine(engine: Engine, front: impl Send + 'static) -> io::Error {
    drop(tokio::task::spawn_blocking(move || drop((front, engine))));
    io::Error::other(engine::TickFailed)
}

/// The states of the API. A later one supersedes an earlier one: a failure a clean Stop, and a
/// Stop of the operator one that keeps Play again.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum ServerLife {
    Running,
    /// After `StopAndKeep` or a SIGTERM.
    StoppingKept,
    Stopping,
    TickFailed,
}

impl ServerLife {
    /// Whether the server ends: after a `Stop` or a failed tick. A calculation.
    const fn ending(self) -> bool {
        !matches!(self, Self::Running)
    }

    /// Whether the tick failed. A calculation.
    const fn failed(self) -> bool {
        matches!(self, Self::TickFailed)
    }
}

struct Api {
    /// The port of the end-to-end tests' page, allowed besides `WINDOWS` and `UI` (debug
    /// builds).
    test_page: Option<NonZeroU16>,
    fx_scripts: FxFolders,
    /// Asks for a search of the network now.
    searches: std::sync::mpsc::Sender<()>,
    /// The engine front; connections take turns ([`Api::turn`]). Nobody holds it while a
    /// device opens. The tick thread never sees this lock.
    sender: Mutex<Publisher>,
    /// The gate an edit turn passes before the front: at most one edit turn is past it, in
    /// progress or queued at the front.
    edits: Mutex<()>,
    /// The front after each change, in the order of the changes: the reader pairs each
    /// snapshot with the one it was taken under.
    moments: mpsc::UnboundedSender<Moment>,
    /// The front's patch and cue stacks after the last command, for the show file.
    patch: watch::Sender<show::Kept>,
    saves: show::Saves,
    /// Disk state is live even between lighting frames. A change of the show sets it
    /// ([`Api::change_kept`]), and the keeper sets it after each save.
    show: watch::Sender<ShowFile>,
    /// The tick's own failure flag, read before admission and before answering a client.
    tick: TickStatus,
    /// The last bytes that each open device took: the debug mode of its output.
    sends: Sends,
    waits: Arc<OutputWaits>,
    /// The audio hash of each song file that a client asked for, and the time of each hash.
    hashes: Arc<hashes::Hashes>,
    /// The audio input, for its load.
    input: Input,
    /// The work of the midi thread, for its load.
    controller_work: midi::Work,
    /// The MIDI profiles that the operator can select.
    profiles: midi::Profiles,
    /// The Song list. It changes under an edit turn, and the show file keeps it.
    songs: songs::Songs,
    /// It has the list of events, which gets the presses too.
    virtualdj: VirtualDj,
    /// The data of each song of the list. It changes under a turn at the front, once the show of
    /// the open song plays its phases ([`song_facts::follow`]).
    facts: watch::Sender<SongFacts>,
    /// The corrections of the operator that wait for their files.
    corrections: Corrections,
    /// The Musicky folder, with the song data.
    musicky: musicky::Setting,
    /// The folder of fixture definitions, for a show that opens.
    fixtures: Option<PathBuf>,
    /// What Play again starts, while the desk shows it.
    offer: played::Offer,
    record_live: RecordLive,
    /// How fast each window draws the Visualizer in each way, for the load.
    visualizer: watch::Sender<BTreeMap<(Hand, Draws), DrawRate>>,
    /// What the MIDI controller mirrors.
    place: watch::Sender<controller::Place>,
    /// The songs on the decks that have no show for want of room, as the front says it.
    no_room: watch::Sender<engine::NoRoom>,
    /// The choice for the session log. The log owns it (`session_log.rs`).
    session_log: watch::Sender<Arc<wire::SessionLog>>,
    file_waits: FileWaits,
    /// What the desk windows show of Doctor. `None` with no Doctor (`doctor.rs`).
    doctor: watch::Sender<Option<Arc<wire::Doctor>>>,
    /// What the connections tell Doctor.
    doctor_acts: mpsc::UnboundedSender<doctor::Act>,
    /// What the connections tell the view Engine.
    engine_view: mpsc::UnboundedSender<engine_view::Said>,
    /// What each open device read about itself, for what follows the handoff of an output.
    readings: Readings,
    /// The colours of the LEDs of the MIDI controllers.
    lights: watch::Sender<controller::Lights>,
    /// The messages of the MIDI controller, for each trace that runs.
    trace: broadcast::Sender<Utf8Bytes>,
    /// The way of the first light of each topic, for the session log.
    preview_ways: broadcast::Sender<LightWay>,
    life: watch::Sender<ServerLife>,
    /// Separate wait for each WebSocket reply once the server stops.
    reply_wait: Duration,
    /// One receiver per place ([`Place`]), held until its socket finishes or the handshake
    /// fails.
    connections: watch::Sender<()>,
    /// The connections that hold a place ([`PLACES`]).
    places: AtomicU16,
    /// The newest frame, shared by every connection.
    pictures: watch::Receiver<Arc<Picture>>,
    /// The time of each calculation of the light of a song, for its waveform.
    song_light: std::sync::Mutex<Times>,
    /// The time from each message of a MIDI controller to its command, by the id of the controller.
    controller_times: std::sync::Mutex<BTreeMap<u32, Times>>,
    /// The light that each connection watches.
    previews: Previews,
    /// The scripts of the stage that wait for a thread.
    waiting_scripts: Box<dyn Fn() -> engine::WaitingScripts + Send + Sync>,
    /// The memory of the scripts of the stage, and of those of the previews.
    script_memory: [fx_draw::Memory; 2],
    /// The controls of the fixtures that each connection watches.
    choices: choices::Watches,
    /// Asks the reader to look now ([`Api::newest`]).
    newest_asks: mpsc::UnboundedSender<oneshot::Sender<()>>,
    /// The fixture library, once it is read.
    shelf: watch::Receiver<Arc<Shelf>>,
    /// In virtual time: each command asks the reader for 1 engine frame.
    clock: Option<clock::Asks>,
    /// Under `test-support`: how many turns wait for the gate or the front.
    #[cfg(feature = "test-support")]
    turns_waiting: watch::Sender<usize>,
}

/// A frame as every connection shows it: the engine's snapshot, the library, the adapters
/// and DDP devices it finds, and the project and patch as they were when the snapshot was
/// taken.
struct Picture {
    show_id: u32,
    snapshot: Box<Snapshot>,
    finds: Finds,
    /// The load of the Playhead, as its snapshot summarises it once for each picture.
    playhead: Option<Summary>,
    /// The error of the Playhead at each song time of the deck that it follows.
    playhead_error: Option<Summary>,
    /// The load of the link to VirtualDJ, summarised as the Playhead's.
    link: LinkLoad,
    project: Project,
    /// The number of each DMX USB Pro in the old window.
    adapters: Adapters,
    /// The devices that an output can send to.
    devices: Vec<wire::OutputDevice>,
    patch: Arc<Patch>,
    /// What Undo and Redo do next.
    steps: Steps,
    lit: LitNow,
    undo: UndoLoad,
    /// The time of each search of the network.
    network_search: Option<Summary>,
    /// The cue stack that the last Record made, until the programmer holds a value again.
    recorded: Option<u16>,
    /// Whether the switch "Cue only" is on.
    cue_only: bool,
    things: Arc<::show::Show>,
    cues: Arc<[SavedCue]>,
    buttons: Arc<[Button]>,
    controls: Arc<[ExecuteControl]>,
    pages: Arc<[ShownPage]>,
    priorities: Arc<[StackPriority]>,
    fade_outs: Arc<[StackFadeOut]>,
    solo_groups: Arc<[StackSoloGroup]>,
    chase_orders: Arc<[StackChaseOrder]>,
    timings: Arc<[SavedTiming]>,
    speeds: Arc<[StackSpeed]>,
    time_units: Arc<[StackTimeUnit]>,
    /// The cue stacks of the phases of the show file and of This song of each song: the open
    /// song can change with no new revision ([`phase_stacks_of`]).
    phase_rows: Arc<PhaseRows>,
    /// The plans of the shows: of the open song and of each other song whose show has a play.
    song_plans: Vec<SongPlan>,
    /// The cue stacks of the shows of the songs that sound in the frame.
    song_stacks: Vec<SongStack>,
    /// The songs that give light now.
    playing_songs: Vec<PlayingSong>,
    /// The cue stacks that wait under a newer one.
    covered: covered::Covered,
    running: running::Running,
    /// The decks whose show gives light, by number, each with its level in percent (DECK-SHOWS).
    deck_levels: Vec<(u8, u8)>,
    /// The take that the open song plays, and all of its takes.
    take: Option<Arc<Take>>,
    takes: Vec<NamedTake>,
    colours: Arc<[StackColour]>,
    /// The cue stacks whose light flashes ([`Show::flashing`]).
    flashes: Arc<[u16]>,
    default_fade_out: Real,
    audio_input: Option<Text>,
    report_period: ReportPeriod,
    layouts: Arc<[StoredLayout]>,
    screens: Arc<Screens>,
    room: Arc<RoomPicture>,
    mappings: Arc<[Mapping]>,
    waiting: Arc<[WaitingChange]>,
    song_cues: Arc<[SongCues]>,
    /// The phases of each song that has only those of the operator.
    song_phases: Arc<[SongPhases]>,
    auto_dj: auto_dj::Now,
    song_rules: Arc<auto_dj::Songs>,
    /// Compare authored revisions for deltas without pinning their compiled plans. Why
    /// reads the plan of a play through it ([`shown_cue`]).
    source: Weak<Show>,
    /// What the grabs hold, in light order.
    held: Arc<HeldLights>,
    /// What the controls of the attribute that shows in the programmer move, and the controls
    /// (ALL-FADERS).
    programmer_moves: Arc<[Moves]>,
    programmer_controls: Vec<ControlShown>,
    /// What the lights show at the output.
    lights: LightsNow,
    held_groups: Arc<[HeldGroup]>,
}

impl Picture {
    /// `last` is the picture before this one: what did not change since is not made again.
    fn of(
        snapshot: Box<Snapshot>,
        moment: &Moment,
        shelf: &watch::Receiver<Arc<Shelf>>,
        found: &found::Found,
        last: Option<&Self>,
    ) -> Self {
        let project = moment.project.at(&snapshot);
        let finds = Finds::of(shelf, found);
        let adapters = Adapters::of(&finds.adapters, adapters::outputs_of(moment.show.things()));
        let used: Vec<_> = devices::addresses(moment.show.things()).collect();
        found.used.send_if_modified(|was| {
            let changed = *was != used;
            *was = used;
            changed
        });
        let devices = devices::devices(
            moment.show.things(),
            &project,
            &snapshot,
            &adapters,
            &finds.adapters,
            &finds.network,
            (moment.pixels).get_or_init(|| devices::pixels(moment.show.things(), &moment.patch)),
        );
        let held = |light| moment.held.get(light);
        let raw = |at| held_byte(&snapshot, at);
        let shown = |light, of| moment.lights.light(&moment.patch, light, of, raw);
        let programmer = finds.place.programmer();
        let moves = last
            .filter(|last| Arc::ptr_eq(&last.patch, &moment.patch))
            .filter(|last| last.finds.place.programmer().moves_same(programmer))
            .map(|last| Arc::clone(&last.programmer_moves));
        let programmer_moves = moves.unwrap_or_else(|| programmer.moves(&moment.patch).into());
        let programmer_controls = programmer.controls(
            &moment.patch,
            &programmer_moves,
            held,
            &moment.held_groups,
            shown,
        );
        let source = Arc::downgrade(&moment.show);
        let settings = || (moment.show.numbers()).map(|stack| (stack, moment.show.stack(stack)));
        let (song_cues, song_phases) = last
            .filter(|last| Weak::ptr_eq(&last.source, &source))
            .filter(|last| last.finds.facts.same_songs(&finds.facts))
            .map_or_else(
                || {
                    let cues = song_cues_of(&moment.show, &finds.facts);
                    (cues, finds.facts.own_phases())
                },
                |last| (Arc::clone(&last.song_cues), Arc::clone(&last.song_phases)),
            );
        let song_plans = SongPlan::all(&snapshot, &moment.show, &finds, last);
        let song_rules = {
            let same_facts = last.is_some_and(|last| last.finds.facts.same_songs(&finds.facts));
            let last = last.map(|last| &last.song_rules);
            let of_show = |of: &&Arc<record_live::AsRecorded>| of.show_id == moment.show_id;
            let recorded = finds.as_recorded.as_ref().filter(of_show);
            let shows = (&moment.show, recorded.map(AsRef::as_ref));
            auto_dj::Songs::of(shows, &finds, last, same_facts)
        };
        let auto_dj = {
            let state = snapshot.performance();
            let at = (state.playhead().song(), playhead_of(state));
            let open = song_plans.iter().find(|of| Some(of.song) == at.0);
            let play =
                (at.0).and_then(|song| state.active_plays().find(|play| play.song == Some(song)));
            let parts = play.map_or(SongParts::ALL, |play| state.parts_of(play));
            // the screens also show a song that the crossfader hides
            let parts = SongParts {
                cues: true,
                ..parts
            };
            let of = (open.map(|of| &of.plan), parts, state.performs());
            let last = last.map(|last| &last.auto_dj);
            auto_dj::Now::of(moment.show.auto_dj(), Arc::clone(&song_rules), at, of, last)
        };
        let same = last.filter(|last| {
            Weak::ptr_eq(&last.source, &source) && Arc::ptr_eq(&last.patch, &moment.patch)
        });
        let (song_stacks, playing_songs, covered) = {
            let shows = SongShow::sounding(&snapshot, &song_plans);
            let covered = {
                let of = (&*moment.show, &*moment.patch);
                covered::Covered::of(&snapshot, of, &shows, same)
            };
            let stacks = SongShow::stacks(&shows, &snapshot);
            let no_cues = |song: &_| SongPlan::no_cues(&song_plans, &auto_dj, song);
            let of = (no_cues, &*finds.songs.0);
            let rule_of = |song: &_, at, stack| auto_dj.rule_of(song, at, stack);
            let playing = SongShow::playing(
                &shows,
                &stacks,
                snapshot.performance(),
                of,
                rule_of,
                &covered.songs,
            );
            (
                stacks.into_iter().map(|(_, stack)| stack).collect(),
                playing,
                covered,
            )
        };
        let running = running::Running::of(
            snapshot.performance(),
            same.map(|last| &last.running),
            |cue| {
                let own = moment.show.stack(cue.0).colour.is_none();
                own.then(|| moment.show.cue_colour(cue, &moment.patch))?
            },
        );
        let deck_levels = SongShow::deck_levels(&snapshot, &song_plans);
        let open_song = snapshot.performance().playhead().song();
        let take = open_song.and_then(|song| moment.show.take(&song).cloned());
        let takes = open_song.map_or_else(Vec::new, |song| {
            let plays = moment.show.playing_take(&song);
            (moment.show.takes_of(&song))
                .map(|(number, take)| NamedTake {
                    take: number,
                    name: take.name,
                    plays: plays == Some(number),
                })
                .collect()
        });
        Self {
            show_id: moment.show_id,
            playhead: snapshot.playhead_load(),
            playhead_error: snapshot.deck_error_load(),
            link: LinkLoad {
                latency: snapshot.link_latency_load(),
                work: snapshot.link_work_load(),
                refused: snapshot.link_refused_load(),
            },
            snapshot,
            finds,
            song_plans,
            song_stacks,
            playing_songs,
            covered,
            running,
            deck_levels,
            take,
            takes,
            adapters,
            devices,
            project,
            patch: Arc::clone(&moment.patch),
            steps: moment.steps.clone(),
            lit: moment.lit.clone(),
            undo: moment.undo,
            network_search: *found.search_load.borrow(),
            recorded: moment.recorded,
            cue_only: moment.cue_only,
            things: Arc::clone(moment.show.things()),
            cues: Arc::clone(moment.rows.get_or_init(|| moment.show.all().into())),
            buttons: Arc::clone(
                moment
                    .buttons
                    .get_or_init(|| moment.show.things().buttons().collect()),
            ),
            controls: Arc::clone(
                moment
                    .controls
                    .get_or_init(|| moment.show.things().controls().collect()),
            ),
            pages: Arc::clone(moment.pages.get_or_init(|| {
                let pages = moment.show.things().pages();
                let shown = |(id, page): (u32, &::show::Page)| ShownPage {
                    page: engine_core::ExecutePage {
                        size: page.size(),
                        name: page.name,
                    },
                    id,
                };
                pages.map(shown).collect()
            })),
            default_fade_out: moment.show.default_fade_out(),
            audio_input: moment.show.audio_input(),
            report_period: moment.show.vdj_report_period(),
            priorities: Arc::clone(moment.priorities.get_or_init(|| {
                settings()
                    .map(|(stack, of)| StackPriority {
                        stack,
                        priority: of.priority,
                    })
                    .collect()
            })),
            fade_outs: Arc::clone(moment.fade_outs.get_or_init(|| {
                settings()
                    .map(|(stack, of)| StackFadeOut {
                        stack,
                        seconds: of.fade_out,
                    })
                    .collect()
            })),
            solo_groups: Arc::clone(moment.solo_groups.get_or_init(|| {
                settings()
                    .filter_map(|(stack, of)| {
                        Some(StackSoloGroup {
                            stack,
                            group: of.solo_group?,
                        })
                    })
                    .collect()
            })),
            chase_orders: Arc::clone(moment.chase_orders.get_or_init(|| {
                settings()
                    .map(|(stack, of)| StackChaseOrder {
                        stack,
                        order: of.order,
                    })
                    .collect()
            })),
            timings: Arc::clone(moment.timings.get_or_init(|| {
                settings()
                    .map(|(stack, _)| SavedTiming {
                        stack,
                        timing: moment.show.things().timing(stack),
                    })
                    .collect()
            })),
            speeds: Arc::clone(moment.speeds.get_or_init(|| {
                settings()
                    .map(|(stack, of)| StackSpeed {
                        stack,
                        speed: of.speed,
                    })
                    .collect()
            })),
            time_units: Arc::clone(moment.time_units.get_or_init(|| {
                settings()
                    .map(|(stack, of)| StackTimeUnit {
                        stack,
                        unit: of.unit,
                    })
                    .collect()
            })),
            phase_rows: Arc::clone(
                moment
                    .phase_rows
                    .get_or_init(|| Arc::new(PhaseRows::of(&moment.show))),
            ),
            colours: Arc::clone(
                moment
                    .colours
                    .get_or_init(|| moment.show.colours(&moment.patch).collect()),
            ),
            flashes: Arc::clone(
                moment
                    .flashes
                    .get_or_init(|| moment.show.flashing().collect()),
            ),
            layouts: Arc::clone(
                moment
                    .layouts
                    .get_or_init(|| moment.show.layouts().collect()),
            ),
            screens: Arc::clone(moment.show.screens()),
            room: Arc::clone(
                moment
                    .room
                    .get_or_init(|| Arc::new(RoomPicture::of(moment.show.venue(), &moment.patch))),
            ),
            mappings: Arc::clone(
                moment
                    .mappings
                    .get_or_init(|| moment.show.mappings().collect()),
            ),
            waiting: Arc::clone(moment.shown_waiting.get_or_init(|| {
                changes::shown(&moment.waiting, &moment.patch, &moment.show).into()
            })),
            song_cues,
            song_phases,
            auto_dj,
            song_rules,
            source,
            held: Arc::clone(&moment.held),
            programmer_moves,
            programmer_controls,
            lights: moment.lights.clone(),
            held_groups: Arc::clone(&moment.held_groups),
        }
    }
}

/// The Song list of a picture. `Songs` replaces the list only on a change. Compare the
/// lists by identity so that a frame does not compare every song and its beat grids.
struct SongList(Arc<[show_file::Song]>);

impl PartialEq for SongList {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

/// What the server finds besides the engine. It can change while the engine time stands
/// still, so a change is news for the UI.
#[derive(PartialEq)]
struct Finds {
    library: Library,
    /// The USB serial number of each DMX USB Pro that the engine finds.
    adapters: Arc<[engine_core::Serial]>,
    /// The devices on the network.
    network: found::Network,
    /// The summary of the time of each audio hash that the engine made.
    load: Option<Summary>,
    /// The Song list.
    songs: SongList,
    /// The data of each song of the list.
    facts: SongFacts,
    /// What Play again starts, while the desk shows it.
    offer: Option<Arc<played::Played>>,
    record_live: record_live::View,
    as_recorded: Option<Arc<record_live::AsRecorded>>,
    /// What the MIDI controller mirrors.
    place: controller::Place,
    /// The choice for the session log, and its file.
    session_log: Arc<wire::SessionLog>,
    /// The files that the engine waits for.
    file_waits: Vec<Arc<str>>,
    /// Doctor, when the desk has it.
    doctor: Option<Arc<wire::Doctor>>,
    /// The audio inputs that the engine finds, and the state of the selected one.
    input: InputView,
    /// The decks of VirtualDJ. `None` while it is not connected.
    mixer: Option<Arc<Mixer>>,
    /// The TCP port that VirtualDJ connects to.
    virtualdj_port: Option<u16>,
    /// The song of the list on each deck.
    deck_songs: Arc<deck_songs::DeckSongs>,
    /// The songs on the decks that have no show for want of room.
    no_room: engine::NoRoom,
}

impl Finds {
    fn of(shelf: &watch::Receiver<Arc<Shelf>>, found: &found::Found) -> Self {
        Self {
            library: shelf.borrow().library(),
            adapters: Arc::clone(&found.adapters.borrow()),
            network: found.network.borrow().clone(),
            load: *found.load.borrow(),
            songs: SongList(Arc::clone(&found.asked.songs.borrow())),
            facts: found.facts.borrow().clone(),
            offer: found.asked.offer.borrow().clone(),
            record_live: found.asked.record_live.borrow().clone(),
            as_recorded: found.asked.as_recorded.borrow().clone(),
            place: found.asked.place.borrow().clone(),
            session_log: Arc::clone(&found.asked.session_log.borrow()),
            file_waits: found.asked.file_waits.borrow().clone(),
            doctor: found.asked.doctor.borrow().clone(),
            input: found.sources.input.view(),
            mixer: found.sources.virtualdj.view(),
            virtualdj_port: found.sources.virtualdj.port(),
            deck_songs: Arc::clone(&found.deck_songs.borrow()),
            no_room: *found.asked.no_room.borrow(),
        }
    }

    /// What the desk knows of the song on the deck `number`.
    fn on_deck(&self, number: u8) -> Option<wire::OnDeck> {
        let deck = (self.mixer.as_ref()?.decks).get(usize::from(number.checked_sub(1)?))?;
        self.deck_songs.on_deck(deck, &self.songs.0)
    }

    /// The files that the engine waits for, the oldest wait first.
    fn file_waits(&self) -> Vec<&str> {
        self.file_waits.iter().map(AsRef::as_ref).collect()
    }

    /// The cue stacks that Play again starts, in the order of their starts.
    fn play_again(&self) -> Vec<u16> {
        self.offer
            .as_ref()
            .map_or_else(Vec::new, |offer| offer.stacks())
    }
}

impl Picture {
    /// The audio hash of the open song: the Playhead has it, so the picture never has a song with
    /// the Playhead of another one.
    fn open_song(&self) -> Option<[u8; 32]> {
        self.snapshot.performance().playhead().song()
    }

    /// Whether the programmer has something to record: a value of a light, of a channel or of a
    /// group, or an FX.
    fn holds_value(&self) -> bool {
        let mut held = self.snapshot.holds().into_iter();
        !self.held.is_empty()
            || !self.held_groups.is_empty()
            || self.things.has_programmer_fx()
            || held.any(|set| set.addresses().next().is_some())
    }

    /// The bars and the phases of the song with the audio hash `song` on the grid that counts: `None`
    /// for a recording with no grid.
    fn phases_of(&self, song: &[u8; 32]) -> Option<&PhaseMap> {
        self.finds.facts.phases_of(song)
    }

    /// What Play again starts, while the desk shows it.
    fn offer(&self) -> Option<&Arc<played::Played>> {
        self.finds.offer.as_ref()
    }

    /// The load that this picture reports, with `audio_hash` for the part that the server
    /// finds.
    fn load(&self, audio_hash: Option<Summary>) -> Load {
        Load {
            playhead: self.playhead,
            playhead_error: self.playhead_error,
            audio_hash,
            song_data: self.finds.facts.load,
            link: self.link,
            undo: self.undo,
            network_search: self.network_search,
        }
    }
}

/// A revision covers every completed FIFO prefix from `sent` through `through`.
/// A performance command extends that range without retaining another project, unless
/// it changes what the grabs hold.
struct Moment {
    show_id: u32,
    sent: u64,
    through: Arc<AtomicU64>,
    revision: u64,
    project: ProjectView,
    patch: Arc<Patch>,
    show: Arc<Show>,
    /// What Undo and Redo do next.
    steps: Steps,
    lit: LitNow,
    undo: UndoLoad,
    /// The cue stack that the last Record made, until the programmer holds a value again.
    recorded: Option<u16>,
    cue_only: bool,
    /// Materialize one plan-free copy for all pictures taken under this revision.
    rows: OnceLock<Arc<[SavedCue]>>,
    buttons: OnceLock<Arc<[Button]>>,
    controls: OnceLock<Arc<[ExecuteControl]>>,
    pages: OnceLock<Arc<[ShownPage]>>,
    priorities: OnceLock<Arc<[StackPriority]>>,
    fade_outs: OnceLock<Arc<[StackFadeOut]>>,
    solo_groups: OnceLock<Arc<[StackSoloGroup]>>,
    chase_orders: OnceLock<Arc<[StackChaseOrder]>>,
    timings: OnceLock<Arc<[SavedTiming]>>,
    speeds: OnceLock<Arc<[StackSpeed]>>,
    time_units: OnceLock<Arc<[StackTimeUnit]>>,
    phase_rows: OnceLock<Arc<PhaseRows>>,
    colours: OnceLock<Arc<[StackColour]>>,
    flashes: OnceLock<Arc<[u16]>>,
    layouts: OnceLock<Arc<[StoredLayout]>>,
    room: OnceLock<Arc<RoomPicture>>,
    pixels: OnceLock<Vec<(OutputNumber, u32)>>,
    mappings: OnceLock<Arc<[Mapping]>>,
    waiting: Arc<engine::Waiting>,
    shown_waiting: OnceLock<Arc<[WaitingChange]>>,
    /// What the grabs hold, from the front's book.
    held: Arc<HeldLights>,
    held_groups: Arc<[HeldGroup]>,
    /// What the lights show at the output.
    lights: LightsNow,
}

/// A held light as a moment keeps it: packed, so one revision pays for a moment that
/// holds all lights. `has` says which parts it holds: bit 0 the intensity, bit 1 the
/// colour, bit 2 the position, and bits 3 to 5 the gobo wheels.
#[derive(Clone, Copy)]
#[repr(C, packed)]
struct Held {
    light: u32,
    has: u8,
    intensity: u16,
    colour: [u16; 3],
    position: [u16; 2],
}

/// The value of the channel `at`, counted from 0 over the whole space, that Channels holds in
/// `snapshot`.
fn held_byte(snapshot: &Snapshot, at: usize) -> Option<u8> {
    snapshot.held(at)
}

/// The held lights of a moment, in light order. Few lights hold a control, so the controls are
/// beside them.
struct HeldLights {
    lights: Vec<Held>,
    controls: Vec<(u32, Controls)>,
}

impl HeldLights {
    fn of(held: &[HeldLight]) -> Self {
        let controls = held.iter().filter(|held| !held.controls.is_empty());
        Self {
            lights: held.iter().copied().map(Held::from).collect(),
            controls: controls.map(|held| (held.light, held.controls)).collect(),
        }
    }

    fn is_empty(&self) -> bool {
        self.lights.is_empty()
    }

    fn iter(&self) -> impl Iterator<Item = HeldLight> + '_ {
        let mut controls = self.controls.iter().peekable();
        self.lights.iter().map(move |held| {
            let own = controls.next_if(|(light, _)| *light == held.light);
            HeldLight {
                controls: own.map_or(Controls::NONE, |(_, controls)| *controls),
                ..HeldLight::from(*held)
            }
        })
    }

    /// What the light `light`, counted from 1, holds.
    fn get(&self, light: u32) -> Option<HeldLight> {
        let at = (self.lights).binary_search_by_key(&light, |held| held.light);
        let held = *self.lights.get(at.ok()?)?;
        let own = (self.controls).binary_search_by_key(&light, |(light, _)| *light);
        let own = own.ok().and_then(|at| self.controls.get(at));
        Some(HeldLight {
            controls: own.map_or(Controls::NONE, |(_, controls)| *controls),
            ..HeldLight::from(held)
        })
    }
}

impl From<HeldLight> for Held {
    fn from(held: HeldLight) -> Self {
        let [first, second, third] = held.gobos;
        let parts = [
            held.intensity.is_some(),
            held.colour.is_some(),
            held.position.is_some(),
            first,
            second,
            third,
        ];
        Self {
            light: held.light,
            has: (parts.into_iter().rev()).fold(0, |has, part| has << 1 | u8::from(part)),
            intensity: held.intensity.unwrap_or(0),
            colour: held.colour.map_or([0; 3], |c| [c.red, c.green, c.blue]),
            position: held.position.map_or([0; 2], |p| [p.pan, p.tilt]),
        }
    }
}

impl From<Held> for HeldLight {
    fn from(held: Held) -> Self {
        let Held {
            light,
            has,
            intensity,
            colour: [red, green, blue],
            position: [pan, tilt],
        } = held;
        Self {
            light,
            intensity: (has & 1 != 0).then_some(intensity),
            colour: (has & 2 != 0).then_some(Rgb { red, green, blue }),
            position: (has & 4 != 0).then_some(Position { pan, tilt }),
            gobos: core::array::from_fn(|at| has & (8 << at) != 0),
            controls: Controls::NONE,
        }
    }
}

impl Moment {
    fn of(sender: &Sender, show_id: u32) -> Self {
        Self {
            show_id,
            sent: sender.sent(),
            through: Arc::new(AtomicU64::new(sender.sent())),
            revision: sender.revision(),
            project: sender.project_for_snapshot(),
            patch: sender.patch(),
            show: sender.show(),
            steps: steps_of(sender),
            lit: lit_of(sender),
            undo: undo_load(sender),
            recorded: sender.recorded(),
            cue_only: sender.cue_only(),
            rows: OnceLock::new(),
            buttons: OnceLock::new(),
            controls: OnceLock::new(),
            pages: OnceLock::new(),
            priorities: OnceLock::new(),
            fade_outs: OnceLock::new(),
            solo_groups: OnceLock::new(),
            chase_orders: OnceLock::new(),
            timings: OnceLock::new(),
            speeds: OnceLock::new(),
            time_units: OnceLock::new(),
            phase_rows: OnceLock::new(),
            colours: OnceLock::new(),
            flashes: OnceLock::new(),
            layouts: OnceLock::new(),
            room: OnceLock::new(),
            pixels: OnceLock::new(),
            mappings: OnceLock::new(),
            waiting: Arc::clone(sender.waiting()),
            shown_waiting: OnceLock::new(),
            held: Arc::new(HeldLights::of(&sender.held_lights())),
            held_groups: programmer::held_groups(sender).into(),
            lights: sender.lights_now(),
        }
    }
}

/// The moment a snapshot was taken under, if it is known: the one of the `revision` it
/// read at its cutoff, whose complete FIFO prefixes include `applied`. `None` while the tick is part
/// way through the commands of one change, or the change is not in `kept` yet. Forgets
/// the moments older than it: the revision never goes back.
fn under(kept: &mut VecDeque<Moment>, applied: u64, revision: u64) -> Option<&Moment> {
    while kept.get(1).is_some_and(|next| next.revision <= revision) {
        kept.pop_front();
    }
    let moment = kept.front_mut()?;
    if moment.revision != revision {
        return None;
    }
    (moment.sent <= applied && applied <= moment.through.load(Ordering::Acquire)).then_some(moment)
}

/// What the front holds besides the engine, as the reader takes it into each picture.
struct Front {
    shelf: watch::Receiver<Arc<Shelf>>,
    found: found::Found,
    /// The front's moments, as `send` makes them.
    moments: mpsc::UnboundedReceiver<Moment>,
    /// The moments a coming snapshot may be taken under, oldest first.
    kept: VecDeque<Moment>,
}

impl Front {
    /// `snapshot` with the project and the patch it was taken under. `None` when that
    /// moment is not known yet.
    fn picture(&mut self, snapshot: &Snapshot, last: &Picture) -> Option<Picture> {
        self.receive();
        let moment = under(&mut self.kept, snapshot.applied(), snapshot.revision())?;
        self.found.sources.follow(&moment.show);
        Some(Picture::of(
            Box::new(snapshot.clone()),
            moment,
            &self.shelf,
            &self.found,
            Some(last),
        ))
    }

    /// The moment that `snapshot` was taken under, `None` when it is not known yet.
    fn moment(&mut self, snapshot: &Snapshot) -> Option<&Moment> {
        self.receive();
        under(&mut self.kept, snapshot.applied(), snapshot.revision())
    }

    /// Keeps each moment that the front made since the last call.
    fn receive(&mut self) {
        while let Ok(moment) = self.moments.try_recv() {
            self.kept.push_back(moment);
        }
    }
}

/// The reader: the engine, and what it takes into each picture.
pub(crate) struct Reading {
    engine: Engine,
    front: Front,
    painted: watch::Sender<Arc<Picture>>,
    api: Arc<Api>,
}

impl Reading {
    /// Takes the newest picture and asks for the next one. Gives the project that the picture
    /// was taken under, `None` when that moment is not known yet.
    #[cfg_attr(
        not(debug_assertions),
        expect(
            dead_code,
            reason = "only virtual time takes a picture it does not publish"
        )
    )]
    pub(crate) fn take(&mut self) -> Option<Project> {
        let snapshot = self.engine.latest();
        let moment = self.front.moment(snapshot);
        moment.map(|moment| moment.project.at(snapshot))
    }

    /// [`Reading::take`], then publishes the picture when its frame or the finds changed, as
    /// soon as the matching project is available.
    pub(crate) fn look(&mut self) {
        // After Stop this poll still wakes sockets if their drain loses the tick.
        if !self.api.running() {
            return;
        }
        let snapshot = self.engine.latest();
        let moment = self.front.moment(snapshot);
        if let Some(moment) = moment {
            self.api.previews.stage(|| Stage {
                show: Arc::clone(&moment.show),
                patch: Arc::clone(&moment.patch),
                state: snapshot.performance().beside(),
            });
        }
        let last = Arc::clone(&self.painted.borrow());
        let changed = snapshot.frame() != last.snapshot.frame()
            || Finds::of(&self.front.shelf, &self.front.found) != last.finds;
        if changed
            && let Some(picture) = self.front.picture(snapshot, &last)
            && self.api.running()
        {
            self.engine.cover(&picture.covered.ids);
            self.painted.send_replace(Arc::new(picture));
        }
    }
}

/// Runs `work` on a thread of its own, and gives what it gives at its end.
fn on_thread<T: Send + 'static>(
    name: &str,
    work: impl Future<Output = T> + Send + 'static,
) -> io::Result<oneshot::Receiver<T>> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .build()?;
    let (end, ended) = oneshot::channel();
    std::thread::Builder::new()
        .name(name.into())
        .spawn(move || end.send(runtime.block_on(work)))?;
    Ok(ended)
}

/// Poll twice a beat, and look at once for each of `newest_asks`. Publish each frame as soon as the
/// matching project is available. In virtual time, also run the engine frames that the commands
/// and the debug route ask for.
async fn read(
    mut reading: Reading,
    mut ticking: Option<clock::Ticking>,
    mut newest_asks: mpsc::UnboundedReceiver<oneshot::Sender<()>>,
    mut finished: oneshot::Receiver<()>,
) -> Engine {
    let mut poll = tokio::time::interval(engine_core::BEAT / 2);
    poll.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        let ask = tokio::select! {
            _ = &mut finished => return reading.engine,
            ask = clock::asked(&mut ticking) => ask,
            Some(looked) = newest_asks.recv() => {
                reading.look();
                let _ = looked.send(());
                continue;
            }
            _ = poll.tick() => {
                reading.look();
                continue;
            }
        };
        clock::answer(&mut ticking, ask, &mut reading).await;
    }
}

/// The app window may open the API, and it holds the kept place ([`place`]). A browser
/// always sends the page's origin; the shell, tests and scripts send none. A debug build
/// also lets the end-to-end tests' page in ([`test_page`]).
const WINDOWS: [&str; 2] = [
    "tauri://localhost",      // macOS and Linux
    "http://tauri.localhost", // Windows
];

/// The UI in a browser, `npm run ui`, may open the API too.
const UI: &str = "http://127.0.0.1:5174";

/// The end-to-end tests' page: `http://127.0.0.1:<port>`, the port in
/// `BOSSYLIGHTS_TEST_PAGE_PORT` (`e2e/ports.ts`). A debug build only: a release build never
/// reads it, and lets only `WINDOWS` and `UI` in.
fn test_page() -> Option<NonZeroU16> {
    #[cfg(debug_assertions)]
    return std::env::var("BOSSYLIGHTS_TEST_PAGE_PORT")
        .ok()
        .and_then(|port| page_port(&port));
    #[cfg(not(debug_assertions))]
    None
}

/// A port given as text: decimal digits only, 1 to 65535. A calculation.
#[cfg_attr(
    all(not(debug_assertions), not(test)),
    expect(dead_code, reason = "only a debug build reads the test page's port")
)]
fn page_port(text: &str) -> Option<NonZeroU16> {
    if text.bytes().all(|byte| byte.is_ascii_digit()) {
        text.parse().ok()
    } else {
        None
    }
}

/// Whether a request with these `Origin` headers may open the API: none (no web page), or
/// exactly one of `WINDOWS`, `UI` or the test page. A calculation.
fn admitted<'a>(
    origins: impl IntoIterator<Item = &'a HeaderValue>,
    test_page: Option<NonZeroU16>,
) -> bool {
    let mut origins = origins.into_iter();
    match (origins.next(), origins.next()) {
        (None, _) => true,
        (Some(origin), None) => {
            WINDOWS.iter().any(|window| origin == window)
                || origin == UI
                || test_page
                    .is_some_and(|port| origin == format!("http://127.0.0.1:{port}").as_str())
        }
        (Some(_), Some(_)) => false,
    }
}

/// Whether a request with these `Origin` headers comes from an app window: exactly one
/// `Origin`, one of `WINDOWS`. A calculation.
fn window<'a>(origins: impl IntoIterator<Item = &'a HeaderValue>) -> bool {
    let mut origins = origins.into_iter();
    match (origins.next(), origins.next()) {
        (Some(origin), None) => WINDOWS.iter().any(|window| origin == window),
        (None, _) | (Some(_), Some(_)) => false,
    }
}

/// The most connections open at once (#566). The last place is kept for an app window, so
/// a window can open even when other clients took the rest.
const PLACES: u16 = 64;

/// Whether a client gets a place while `open` connections are open: a window while one
/// place is free, another client while two are. A calculation.
const fn place(open: u16, window: bool) -> bool {
    if window {
        open < PLACES
    } else {
        open < PLACES - 1
    }
}

/// The reason of the close for a client that gets no place, with code 1013, "Try Again
/// Later" (IANA). A close frame holds 125 bytes, and the code takes 2 (RFC 6455 section 5.5).
const FULL: &str = "at most 64 connections";
const _: () = assert!(FULL.len() <= 123);

/// The place of one connection in [`PLACES`]. Its task holds it: however the task ends, the
/// place goes back. `serve` waits for each place ([`Api::connections`]).
struct Place {
    api: Arc<Api>,
    _connection: watch::Receiver<()>,
}

impl Drop for Place {
    fn drop(&mut self) {
        self.api.places.fetch_sub(1, Ordering::Relaxed);
    }
}

#[cfg(feature = "test-support")]
async fn wait_for_saves(State(api): State<Arc<Api>>) -> StatusCode {
    let mut life = api.life.subscribe();
    let finished = tokio::select! {
        _ = life.wait_for(|state| state.ending()) => false,
        reply = api.saves.observe() => reply.is_ok(),
    };
    if finished && !life.borrow().ending() {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    }
}

async fn health_status(State(api): State<Arc<Api>>) -> Response {
    let (code, message) = if api.running() {
        (StatusCode::OK, "ok")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "engine unavailable")
    };
    (code, [(ACCESS_CONTROL_ALLOW_ORIGIN, "*")], message).into_response()
}

async fn load_status(State(api): State<Arc<Api>>) -> Response {
    let now = api.newest().await;
    report(&api, load_report(&api, &now))
}

/// `GET /engine/projection?since=<ms>&at=<ms>`: the answer to `Engine`, for a test and for each
/// other program.
async fn engine_projection(State(api): State<Arc<Api>>, uri: Uri) -> Response {
    let time = |key| query(&uri, key).map(str::parse).transpose();
    let (Ok(since), Ok(at)) = (time("since="), time("at=")) else {
        return (
            StatusCode::BAD_REQUEST,
            "since and at are each the as_of of an answer, in milliseconds",
        )
            .into_response();
    };
    let question = Question {
        since,
        at,
        ..Question::default()
    };
    let answer = engine_view::ask(&api, question).await;
    report(
        &api,
        answer.and_then(|answer| serde_json::to_string(&answer).ok()),
    )
}

/// The value after `key` in the query of `uri`.
fn query<'a>(uri: &'a Uri, key: &str) -> Option<&'a str> {
    uri.query()?
        .split('&')
        .find_map(|pair| pair.strip_prefix(key))
}

/// What a program reads of the engine, as JSON. `None` when the engine does not answer.
fn report(api: &Api, report: Option<String>) -> Response {
    match report.filter(|_| api.running()) {
        Some(report) => (
            StatusCode::OK,
            [
                (ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
                (CONTENT_TYPE, "application/json"),
            ],
            report,
        )
            .into_response(),
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            [(ACCESS_CONTROL_ALLOW_ORIGIN, "*")],
            "engine unavailable",
        )
            .into_response(),
    }
}

async fn connect(
    ConnectInfo(arrival): ConnectInfo<Arrival>,
    headers: HeaderMap,
    socket: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    State(api): State<Arc<Api>>,
) -> Response {
    let socket = match upgrade(&api, &headers, socket) {
        Ok(socket) => socket,
        Err(answer) => return answer,
    };
    let Some(place) = api.take_place(window(headers.get_all(ORIGIN))) else {
        return socket.on_upgrade(|mut socket| async move {
            let full = CloseFrame {
                code: close_code::AGAIN,
                reason: Utf8Bytes::from_static(FULL),
            };
            close_once(&mut socket, Some(full)).await;
        });
    };
    socket.on_upgrade(move |socket| async move {
        talk(socket, arrival, api).await;
        drop(place);
    })
}

/// The socket of a request that may open one, else the answer.
fn upgrade(
    api: &Api,
    headers: &HeaderMap,
    socket: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
) -> Result<WebSocketUpgrade, Response> {
    if !api.running() {
        return Err(StatusCode::SERVICE_UNAVAILABLE.into_response());
    }
    let socket = socket.map_err(IntoResponse::into_response)?;
    if !admitted(headers.get_all(ORIGIN), api.test_page) {
        return Err(StatusCode::FORBIDDEN.into_response());
    }
    Ok(socket
        .max_message_size(MOST_MESSAGE)
        .max_frame_size(MOST_MESSAGE))
}

/// `GET /controller`: each message between the MIDI controller and the engine, from the open
/// socket on, for the trace (`scripts/trace-run.mjs`). With `?leds` also the colours of the LEDs.
async fn trace_controller(
    RawQuery(asked): RawQuery,
    headers: HeaderMap,
    socket: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    State(api): State<Arc<Api>>,
) -> Response {
    let (lines, life) = (api.trace.subscribe(), api.life.subscribe());
    let lights = (asked.as_deref() == Some("leds")).then(|| api.lights.subscribe());
    match upgrade(&api, &headers, socket) {
        Ok(socket) => socket.on_upgrade(|socket| controller::tell(socket, lines, lights, life)),
        Err(answer) => answer,
    }
}

/// The most bytes of one message, and of one frame, that a connection reads (#550). Above
/// it the connection closes with 1009. It stops a broken client: no command comes near it.
const MOST_MESSAGE: usize = 64 * 1024 * 1024;

/// The reason of the close for a message above [`MOST_MESSAGE`]. A close frame holds 125
/// bytes, and the code takes 2 (RFC 6455 section 5.5).
const TOO_BIG: &str = "a message above 67108864 bytes";
const _: () = assert!(TOO_BIG.len() <= 123);

/// How many slots of one connection may wait. Past it every request is refused
/// `TooManyWaiting`, and these refusals share one slot: the read never stops.
const SLOTS: u16 = 4096;

/// A request of one connection whose reply has not gone out. Replies go out in the
/// order of their requests.
#[expect(
    clippy::large_enum_variant,
    reason = "a search or a fixture keeps its texts in place: at most `SLOTS` and three slots a connection"
)]
enum Slot {
    /// A reply that goes out `times` times: equal ready replies in a row share a slot.
    Ready {
        reply: Option<String>,
        times: NonZeroU64,
    },
    /// A request on the connection's worker. Its reply comes
    /// in order on the worker's results.
    Working,
    /// A request answered when its turn comes, from the newest picture or the library.
    Later(Later),
}

impl Slot {
    /// One reply, ready now.
    const fn ready(reply: Option<String>) -> Self {
        Self::Ready {
            reply,
            times: NonZeroU64::MIN,
        }
    }
}

/// The slots of one connection, in request order. `on_message` is their table.
struct Waiting {
    slots: VecDeque<Slot>,
    /// The `Slot::Working` in `slots`: this connection's requests on its worker.
    working: u16,
}

impl Waiting {
    const fn new() -> Self {
        Self {
            slots: VecDeque::new(),
            working: 0,
        }
    }

    /// Whether a request read now is refused `TooManyWaiting`.
    fn full(&self) -> bool {
        self.slots.len() >= usize::from(SLOTS)
    }

    /// Puts `slot` last. A ready reply equal to the ready reply last joins its slot.
    fn push(&mut self, slot: Slot) {
        if let (
            Some(Slot::Ready {
                reply: last,
                times: all,
            }),
            Slot::Ready { reply, times },
        ) = (self.slots.back_mut(), &slot)
            && last == reply
            && let Some(sum) = all.checked_add(times.get())
        {
            *all = sum;
            return;
        }
        if matches!(slot, Slot::Working) {
            self.working += 1;
        }
        self.slots.push_back(slot);
    }

    /// The reply of the oldest request on the worker.
    fn answered(&mut self, reply: Option<String>) {
        if let Some(slot) = self
            .slots
            .iter_mut()
            .find(|slot| matches!(slot, Slot::Working))
        {
            *slot = Slot::ready(reply);
            self.working -= 1;
        }
    }

    /// What the first slot gives now. `answer` answers a request answered when its turn
    /// comes.
    async fn next<F: Future<Output = Option<String>>>(
        &mut self,
        answer: impl FnOnce(Later) -> F,
    ) -> Next {
        match self.slots.pop_front() {
            Some(Slot::Ready { reply, times }) => Next::Reply(reply, times),
            Some(Slot::Later(later)) => Next::Reply(answer(later).await, NonZeroU64::MIN),
            Some(slot @ Slot::Working) => {
                self.slots.push_front(slot);
                Next::Edit
            }
            None => Next::Empty,
        }
    }
}

/// What the first slot of a connection gives now.
enum Next {
    /// A reply that goes out this many times.
    Reply(Option<String>, NonZeroU64),
    /// The first slot waits for the worker.
    Edit,
    Empty,
}

/// A message a connection read, as [`on_message`] sees it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Heard {
    Stop,
    /// A text that is not `Stop`.
    Text,
    Binary,
}

/// What a connection does with a message it read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Read {
    Take,
    NotACommand,
    TooManyWaiting,
}

/// The socket table: while `SLOTS` wait (`full`) each message is refused,
/// `Stop` excepted while the engine runs. A calculation.
const fn on_message(full: bool, running: bool, heard: Heard) -> Read {
    match (full, heard) {
        (false, Heard::Stop | Heard::Text) => Read::Take,
        (false, Heard::Binary) => Read::NotACommand,
        (true, Heard::Stop) if running => Read::Take,
        (true, Heard::Stop | Heard::Text | Heard::Binary) => Read::TooManyWaiting,
    }
}

enum Later {
    Query,
    Subscribe,
    Types,
    Fixture {
        maker: Text,
        model: Text,
    },
    Load,
    Controls {
        fixture: u16,
    },
    Places {
        of: NewFixture,
        from: Option<ChannelNumbers>,
        quantity: NonZeroU16,
    },
    Fills {
        page: u32,
    },
    Things,
    Sent {
        output: OutputNumber,
    },
    RecordName,
    UpdateSources,
    Bodies,
    Lights,
}

/// One connection: answers each request in order; once subscribed, sends what changed
/// with every new snapshot. Never waits on the tick thread, the tick thread never waits
/// on a client. A pending edit or device open never stops it reading: edits, and presses
/// behind them, go to the connection's worker, one after another; any other press runs at
/// once (`on_message`).
async fn talk(socket: WebSocket, arrival: Arrival, api: Arc<Api>) {
    let mut life = api.life.subscribe();
    tokio::select! {
        biased;
        _ = life.wait_for(|life| life.failed()) => {}
        () = serve_socket(socket, arrival, api) => {}
    }
}

async fn serve_socket(mut socket: WebSocket, arrival: Arrival, api: Arc<Api>) {
    let hand = api.hand().await;
    let came = Arc::new(Notify::new());
    api.previews.open(hand, {
        let came = Arc::clone(&came);
        Arc::new(move || came.notify_one())
    });
    let _holding = Holding {
        api: Arc::clone(&api),
        hand,
    };
    let mut choices = api.choices.open(hand, api.pictures.clone());
    let mut pictures = api.pictures.clone();
    let mut shown = api.show.subscribe();
    let mut named = api.saves.files.clone();
    // What a subscribed connection sent last.
    let mut subscription: Option<Subscription> = None;
    let mut things: Option<LastThings> = None;
    let mut stopped = api.life.subscribe();
    let (jobs, mut results) = worker(Arc::clone(&api), hand);
    let mut waiting = Waiting::new();
    loop {
        while let Next::Reply(reply, times) = waiting
            .next(|later| answer(&api, later, &mut pictures, &mut subscription, &mut things))
            .await
        {
            if !deliver_times(&api, &mut socket, reply, times).await {
                return; // this socket cannot finish its replies
            }
        }
        tokio::select! {
            () = async { let _ = stopped.wait_for(|life| life.ending()).await; } => {
                drain(&api, &mut socket, waiting, results, pictures, (subscription, things)).await;
                return;
            }
            message = socket.recv() => match message {
                Some(Ok(Message::Text(text))) if text == r#""Alive""# => {
                    if !deliver(&api, &mut socket, json(&Reply::Alive)).await {
                        return;
                    }
                }
                Some(Ok(Message::Text(text))) => {
                    let arrived = Arrived {
                        at: arrival.last(&api.waits),
                        from: Some(PartKind::Window),
                        ago: None,
                    };
                    // only a full connection parses the text twice
                    let heard = if waiting.full() && stops(&text) { Heard::Stop } else { Heard::Text };
                    let slot = match on_message(waiting.full(), api.running(), heard) {
                        Read::Take => take(&api, (&text, arrived), &jobs, hand, subscription.as_ref().map(|sub| sub.last.show_id), waiting.working > 0).await,
                        Read::NotACommand => refused(Refusal::NotACommand),
                        Read::TooManyWaiting => too_many_waiting(),
                    };
                    waiting.push(slot);
                }
                Some(Ok(Message::Binary(_))) => {
                    let slot = match on_message(waiting.full(), api.running(), Heard::Binary) {
                        Read::TooManyWaiting => too_many_waiting(),
                        Read::Take | Read::NotACommand => refused(Refusal::NotACommand),
                    };
                    waiting.push(slot);
                }
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                Some(Ok(Message::Close(_))) | None => return,
                Some(Err(error)) => {
                    if let Some(frame) = closing(error) {
                        close_once(&mut socket, Some(frame)).await;
                    }
                    return;
                }
            },
            Some(reply) = results.recv() => waiting.answered(reply),
            light = next_light(&api, hand, &came) => {
                if !deliver(&api, &mut socket, json(&Reply::Light(&light))).await {
                    return;
                }
            }
            message = choices.next(&api.choices) => {
                if !deliver(&api, &mut socket, message).await {
                    return;
                }
            }
            Ok(()) = async {
                tokio::select! {
                    result = pictures.changed() => result,
                    result = shown.changed() => result,
                    result = named.changed() => result,
                }
            }, if subscription.is_some() || things.is_some() => {
                let now = Arc::clone(&pictures.borrow_and_update());
                let show = *shown.borrow_and_update();
                let files = Arc::clone(&named.borrow_and_update());
                let at = api.waits.now();
                let changed_things = things.as_mut().and_then(|last| last.changed(&now));
                let changed = subscription
                    .as_mut()
                    .and_then(|sub| sub.changed(at, now, show, files));
                for message in [changed, changed_things] {
                    if !deliver(&api, &mut socket, message).await {
                        return;
                    }
                }
            }
        }
    }
}

/// How many first lights the session log can be late before it misses one.
const PREVIEW_WAYS: usize = 512;

/// The next light that `hand` watches. `came` says that there can be one.
async fn next_light(api: &Api, hand: Hand, came: &Notify) -> TopicLight {
    loop {
        if let Some(taken) = api.previews.light(hand) {
            if let Some(way) = taken.way {
                let _ = api.preview_ways.send(way); // refused when nobody writes the traces
            }
            return taken.light;
        }
        came.notified().await;
    }
}

/// After Stop, finish the replies of the requests already read, in order. Then say why the
/// connection ends, and drop the later requests until the client closes its side: a socket
/// that ends with unread bytes resets the connection, and a browser then loses the reason.
async fn drain(
    api: &Api,
    socket: &mut WebSocket,
    mut waiting: Waiting,
    mut results: mpsc::UnboundedReceiver<Option<String>>,
    mut pictures: watch::Receiver<Arc<Picture>>,
    (mut subscription, mut things): (Option<Subscription>, Option<LastThings>),
) {
    loop {
        match waiting
            .next(|later| answer(api, later, &mut pictures, &mut subscription, &mut things))
            .await
        {
            Next::Reply(reply, times) => {
                if !deliver_times(api, socket, reply, times).await {
                    return;
                }
            }
            Next::Edit => waiting.answered(results.recv().await.flatten()),
            Next::Empty => {
                let stopped = (!api.tick_failed()).then(|| CloseFrame {
                    code: CLOSE_STOPPED,
                    reason: Utf8Bytes::default(),
                });
                close_once(socket, stopped).await;
                let closed = async {
                    while let Some(Ok(_)) = socket.recv().await {}
                    true
                };
                end::sent(closed, &api.life, api.reply_wait).await;
                return;
            }
        }
    }
}

/// The write side of a socket. A controlled writer tests the drain with a paused clock.
trait SocketWrite {
    fn write(&mut self, message: Message) -> impl Future<Output = bool> + Send;
}

impl SocketWrite for WebSocket {
    async fn write(&mut self, message: Message) -> bool {
        self.send(message).await.is_ok()
    }
}

/// The close frame of a read that failed (rows R4 to R7 of plan #550): code 1009 and its
/// reason for a message or a frame above [`MOST_MESSAGE`], none for any other error. A
/// calculation.
fn closing(error: axum::Error) -> Option<CloseFrame> {
    let error = error.into_inner();
    let too_big = matches!(error.downcast_ref(), Some(tungstenite::Error::Capacity(_)));
    too_big.then(|| CloseFrame {
        code: close_code::SIZE,
        reason: Utf8Bytes::from_static(TOO_BIG),
    })
}

/// Tries a close frame once, then lets the connection end (#550, #589).
async fn close_once(socket: &mut impl SocketWrite, frame: Option<CloseFrame>) {
    let _ = once(socket.write(Message::Close(frame))).await;
}

/// Polls `future` one time, then drops it: its output if it was ready then. It never waits. A
/// task that has used its turn makes each tokio future pending, so the poll counts no turn.
async fn once<F: Future>(future: F) -> Option<F::Output> {
    let mut future = std::pin::pin!(tokio::task::unconstrained(future));
    poll_fn(|context| match future.as_mut().poll(context) {
        Poll::Ready(output) => Poll::Ready(Some(output)),
        Poll::Pending => Poll::Ready(None),
    })
    .await
}

/// A connection's hand. However the connection ends (closed, failed, the server stops,
/// its task panics), what the hand holds goes in the next frame.
struct Holding {
    api: Arc<Api>,
    hand: Hand,
}

impl Drop for Holding {
    fn drop(&mut self) {
        let (api, hand) = (Arc::clone(&self.api), self.hand);
        api.previews.close(hand);
        api.choices.close(hand);
        // `talk` runs on the runtime, so does its end
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move { api.let_go(hand).await });
        }
    }
}

/// Sends `reply` `times` times, if any. `false` once a write fails or is cut.
async fn deliver_times(
    api: &Api,
    socket: &mut impl SocketWrite,
    reply: Option<String>,
    times: NonZeroU64,
) -> bool {
    for _ in 0..times.get() {
        if !deliver(api, socket, reply.clone()).await {
            return false;
        }
    }
    true
}

/// Sends `reply`, if any. `false` once a write fails or is cut.
async fn deliver(api: &Api, socket: &mut impl SocketWrite, reply: Option<String>) -> bool {
    if api.tick_failed() {
        return false;
    }
    let Some(reply) = reply else {
        return true;
    };
    end::sent(
        socket.write(Message::text(reply)),
        &api.life,
        api.reply_wait,
    )
    .await
}

/// The requests of one socket on its worker share a FIFO. A save following an edit
/// includes it.
#[derive(Debug, PartialEq)]
#[expect(
    clippy::large_enum_variant,
    reason = "moves the existing command once into its worker queue"
)]
enum Job {
    /// The command, and the number of its step of Undo.
    Send(Command, Option<u32>),
    /// What the hand did in the programmer, and the number of its step of Undo.
    Program(Act, Option<u32>),
    /// What the connection watches.
    Watch(Vec<Watched>),
    Do(engine_core::ButtonFunction),
    // Invalid paths are discarded before queuing. The worker answers after checking Stop.
    Save(Result<show::Destination, SaveFailure>),
    /// A name that no show file of a folder has: the folder and the name.
    FreeName(String, String),
    /// The FX scripts of the script folders, after a new one, its file and its text, is stored.
    FxScripts(Option<(String, String)>),
    /// What is not as usual in the engine.
    Engine(Question),
    SessionLog(LogSetting),
    Doctor(DoctorAct),
    /// The Musicky folder that the operator sets.
    MusickyFolder(Option<String>),
    /// The audio files of the folder at this path go into the Song list.
    AddFolder(String),
    /// What a client does to a screen, and the number of its step of Undo.
    Screen(ScreenEdit, Option<u32>),
    /// The edits of 1 change of the show, and the number of its step of Undo.
    Change(Vec<Edit>, Option<u32>),
    /// The song at this place of the Song list opens.
    OpenSong(u32),
    /// Play of the open song: the Playhead runs.
    PlaySong,
    /// Pause of the open song: the Playhead holds.
    PauseSong,
    /// Stop in Running at the song at this place of the Song list: its light ends.
    StopSong(u32),
    /// Stop in Running at a cue stack that the show of the song at this place of the Song list plays.
    StopInSong(u32, u16),
    /// Jump of the open song: the Playhead takes this song time in ms.
    JumpSong(u32),
    /// The place of the sound of the song that plays, in ms, for the Playhead with this `placed`.
    SongSound {
        placed: u32,
        at: u32,
    },
    /// The speed of the player of the desk.
    SongSpeed(u8),
    /// PERFORM of the open song turns on or off.
    PerformSong(bool),
    /// Record live turns on or off.
    RecordLive(bool),
    /// The cue stacks that played before the engine ended start again.
    PlayAgain,
    /// The desk shows Play again no more.
    ClosePlayAgain,
}

impl Job {
    /// Whether the job is a press, or a watch, which a window sends all the time: it starts when each
    /// request before it is admitted, and does not wait for their answers.
    fn presses(&self) -> bool {
        matches!(self, Self::Send(command, _) if !is_edit(command.kind()))
            || matches!(self, Self::Program(act, _) if !is_edit(act.kind()))
            || matches!(
                self,
                Self::Do(_)
                    | Self::Watch(_)
                    | Self::PlaySong
                    | Self::PauseSong
                    | Self::StopSong(_)
                    | Self::StopInSong(..)
                    | Self::JumpSong(_)
                    | Self::SongSound { .. }
                    | Self::SongSpeed(_)
                    | Self::PerformSong(_)
            )
    }
}

/// Keep the show that the operator saw and the arrival of the press, even while a file
/// request delays the worker.
struct Work {
    show_id: u32,
    arrived: Arrived,
    job: Job,
}

/// `work` on the worker, behind what is there.
fn queue(jobs: &mpsc::UnboundedSender<Work>, work: Work) -> Slot {
    match jobs.send(work) {
        Ok(()) => Slot::Working,
        Err(_) => Slot::ready(json(&Reply::Stopping)),
    }
}

fn refused(reason: Refusal) -> Slot {
    Slot::ready(json(&Reply::Refused { reason }))
}

/// The slot of a request read while `SLOTS` wait.
fn too_many_waiting() -> Slot {
    refused(Refusal::TooManyWaiting { most: SLOTS })
}

/// The request in `text`, and the time from its press in the window until the window sent it.
fn request_in(text: &str) -> serde_json::Result<(Request, Option<Duration>)> {
    let request = serde_json::from_str(text)?;
    Ok(if let Request::Pressed { ago, request } = request {
        (*request, Some(Duration::from_micros(ago.into())))
    } else {
        (request, None)
    })
}

/// Whether `text` is a request that stops the engine.
fn stops(text: &str) -> bool {
    matches!(
        request_in(text),
        Ok((Request::Stop | Request::StopAndKeep, _))
    )
}

/// Whether `request` asks for something and changes nothing.
const fn only_reads(request: &Request) -> bool {
    matches!(
        request,
        Request::Query
            | Request::Subscribe
            | Request::Alive
            | Request::Types
            | Request::Fixture { .. }
            | Request::FreeName { .. }
            | Request::FxScripts
            | Request::Bodies
            | Request::Lights
            | Request::Watch { .. }
            | Request::Load
            | Request::Engine(_)
            | Request::Drew { .. }
            | Request::VisualizerDrew(_)
            | Request::Controls { .. }
            | Request::Places { .. }
            | Request::Fills { .. }
            | Request::Sent { .. }
            | Request::Things
            | Request::RecordName
            | Request::Profiles
            | Request::ProfileControls { .. }
    )
}

/// The slot of one request of a connection. A press is admitted here, at once, unless a
/// request of this connection is on its worker (`behind`). Then it goes to the worker,
/// behind what is there, as every edit and save does: so it sees each request before it.
/// Replies keep the order of the requests. `Stop` stops the engine at once.
async fn take(
    api: &Arc<Api>,
    (text, arrived): (&str, Arrived),
    jobs: &mpsc::UnboundedSender<Work>,
    hand: Hand,
    subscribed: Option<u32>,
    behind: bool,
) -> Slot {
    if api.tick_failed() {
        return Slot::ready(None);
    }
    let Ok((request, ago)) = request_in(text) else {
        return refused(Refusal::NotACommand);
    };
    let arrived = Arrived { ago, ..arrived };
    if !only_reads(&request) {
        api.virtualdj.pressed(arrived.at, text);
    }
    // Clients without a view ID use the last subscription picture, or the one at receipt.
    // Never resolve this on the worker: Open can finish between receipt and admission.
    let view = |id: Option<u32>| {
        id.or(subscribed)
            .unwrap_or_else(|| api.pictures.borrow().show_id)
    };
    let enqueue = |job, id| {
        queue(
            jobs,
            Work {
                job,
                show_id: view(id),
                arrived,
            },
        )
    };
    match request {
        Request::Send {
            command,
            show_id,
            step,
        } if !behind && !is_edit(command.kind()) => {
            let sent = begin(api, (command, step), hand, view(show_id), arrived).await;
            Slot::ready(json(&replied(sent.await)))
        }
        Request::Program { act, show_id, step } if !behind && !is_edit(act.kind()) => {
            let sent = program(api, (&act, step), hand, view(show_id), arrived).await;
            Slot::ready(json(&replied(sent)))
        }
        Request::Program { act, show_id, step } => enqueue(Job::Program(act, step), show_id),
        Request::Send {
            command,
            show_id,
            step,
        } => enqueue(Job::Send(command, step), show_id),
        Request::Pressed { .. } => refused(Refusal::NotACommand),
        Request::SearchNetwork => {
            // refused only when the search thread ended with the engine
            let _ = api.searches.send(());
            Slot::ready(json(&Reply::Accepted))
        }
        Request::RetrySave => enqueue(Job::Save(Ok(show::Destination::Current)), None),
        Request::RenameShow { name, show_id } => enqueue(
            Job::Save(show::file_name(&name).map(show::Destination::Rename)),
            show_id,
        ),
        Request::SaveShowAs { path, show_id } => enqueue(
            Job::Save(show::file_path(path).map(show::Destination::SaveAs)),
            show_id,
        ),
        Request::NewShow { path, show_id } => enqueue(
            Job::Save(show::file_path(path).map(show::Destination::New)),
            show_id,
        ),
        Request::OpenShow { path, show_id } => enqueue(
            Job::Save(show::file_path(path).map(show::Destination::Open)),
            show_id,
        ),
        Request::OpenExample { path, show_id } => enqueue(
            Job::Save(show::file_path(path).map(show::Destination::Example)),
            show_id,
        ),
        Request::RecoverCopy {
            copy,
            path,
            show_id,
        } => enqueue(
            Job::Save(show::file_path(path).map(|path| show::Destination::Recover { copy, path })),
            show_id,
        ),
        Request::Stop => {
            api.stopping(ServerLife::Stopping).await;
            Slot::ready(json(&Reply::Stopping))
        }
        Request::StopAndKeep => {
            api.stopping(ServerLife::StoppingKept).await;
            Slot::ready(json(&Reply::Stopping))
        }
        Request::Alive => Slot::ready(json(&Reply::Alive)),
        Request::Query => Slot::Later(Later::Query),
        Request::Subscribe => Slot::Later(Later::Subscribe),
        Request::Types => Slot::Later(Later::Types),
        Request::Fixture { maker, model } => Slot::Later(Later::Fixture { maker, model }),
        Request::Load => Slot::Later(Later::Load),
        Request::Controls { fixture } => Slot::Later(Later::Controls { fixture }),
        Request::Places { of, from, quantity } => Slot::Later(Later::Places { of, from, quantity }),
        Request::Fills { page } => Slot::Later(Later::Fills { page }),
        Request::Sent { output } => Slot::Later(Later::Sent { output }),
        Request::RecordName => Slot::Later(Later::RecordName),
        Request::UpdateSources => Slot::Later(Later::UpdateSources),
        Request::FreeName { folder, name } => enqueue(Job::FreeName(folder, name), None),
        Request::FxScripts => enqueue(Job::FxScripts(None), None),
        Request::AddFxScript { file, text } => enqueue(Job::FxScripts(Some((file, text))), None),
        Request::Bodies => Slot::Later(Later::Bodies),
        Request::Lights => Slot::Later(Later::Lights),
        Request::Engine(question) => enqueue(Job::Engine(question), None),
        Request::SessionLog(setting) => enqueue(Job::SessionLog(setting), None),
        Request::Doctor(act) => enqueue(Job::Doctor(act), None),
        Request::MusickyFolder { folder } => enqueue(Job::MusickyFolder(folder), None),
        Request::Drew { at } => {
            engine_view::drew(api, Duration::from_nanos(at), arrived.at);
            Slot::ready(json(&Reply::Accepted))
        }
        Request::VisualizerDrew(drew) => {
            api.visualizer_drew(hand, drew);
            Slot::ready(json(&Reply::Accepted))
        }
        Request::AddFolder { path, show_id } => enqueue(Job::AddFolder(path), show_id),
        Request::OpenSong { song, show_id } => enqueue(Job::OpenSong(song), show_id),
        Request::PlaySong => enqueue(Job::PlaySong, None),
        Request::PauseSong => enqueue(Job::PauseSong, None),
        Request::StopSong { song } => enqueue(Job::StopSong(song), None),
        Request::StopInSong { song, stack } => enqueue(Job::StopInSong(song, stack), None),
        Request::JumpSong { at } => enqueue(Job::JumpSong(at), None),
        Request::SongSound { placed, at } => enqueue(Job::SongSound { placed, at }, None),
        Request::SongSpeed { speed } => enqueue(Job::SongSpeed(speed), None),
        Request::PerformSong { on } => enqueue(Job::PerformSong(on), None),
        Request::RecordLive { on } => enqueue(Job::RecordLive(on), None),
        Request::PlayAgain { show_id } => enqueue(Job::PlayAgain, show_id),
        Request::ClosePlayAgain { show_id } => enqueue(Job::ClosePlayAgain, show_id),
        Request::PutScreen {
            screen,
            name,
            data,
            quiet,
            show_id,
            step,
        } => {
            let put = ScreenEdit::Put {
                screen,
                name,
                data,
                quiet,
            };
            enqueue(Job::Screen(put, step), show_id)
        }
        Request::RemoveScreen {
            screen,
            show_id,
            step,
        } => enqueue(Job::Screen(ScreenEdit::Remove { screen }, step), show_id),
        Request::Things => Slot::Later(Later::Things),
        Request::Do { function, show_id } => enqueue(Job::Do(function), show_id),
        Request::TestController {
            input,
            functions_off,
            leds,
        } => {
            let test = wire::ControllerTest {
                functions_off,
                leds,
            };
            api.place.send_modify(|place| place.test(input, test));
            Slot::ready(json(&Reply::Accepted))
        }
        Request::Profiles => Slot::ready(json(&controller::profiles(api))),
        Request::ProfileControls { input } => Slot::ready(json(&controller::controls(api, input))),
        Request::Change {
            edits,
            show_id,
            step,
        } => enqueue(Job::Change(edits, step), show_id),
        Request::ShowPlace {
            layout,
            page,
            programs,
            turn,
        } => {
            api.place
                .send_if_modified(|place| place.show(layout, page, programs, turn));
            Slot::ready(json(&Reply::Accepted))
        }
        Request::Selected {
            fixtures,
            group,
            seen,
        } => {
            let patch = api.patch.borrow();
            api.place.send_if_modified(|place| {
                place.follow_selection((fixtures, group), seen, patch.patch())
            });
            Slot::ready(json(&Reply::Accepted))
        }
        Request::Recording { waits, name, seen } => {
            (api.place).send_if_modified(|place| place.follow_recording(waits, name, seen));
            Slot::ready(json(&Reply::Accepted))
        }
        Request::SelectStack { stack, show_id } => {
            (api.place).send_if_modified(|place| place.go_on(view(show_id), stack));
            Slot::ready(json(&Reply::Accepted))
        }
        Request::Watch { topics } if !behind => {
            Slot::ready(json(&replied(watch(api, hand, topics))))
        }
        Request::Watch { topics } => enqueue(Job::Watch(topics), None),
    }
}

/// `hand` watches `topics` and nothing else. With a cue, a fixture or a group that is not in the show it
/// watches what it did before. The later one of 2 topics with 1 id counts.
fn watch(api: &Api, hand: Hand, topics: Vec<Watched>) -> Result<Reply<'static>, Refusal> {
    let kept = api.patch.borrow();
    topics.iter().try_for_each(|topic| match topic {
        Watched::Light(topic) => kept.show().has(&topic.light, kept.patch()),
        Watched::Choices(topic) => rig::choices::check(&topic.choices, kept.patch()),
        Watched::Cue(topic) => {
            let cue = kept.show().things().cue(topic.cue);
            cue.map(drop).ok_or(Refusal::NotInShow)
        }
    })?;
    drop(kept);
    let topics: BTreeMap<u32, Watched> = topics.into_iter().map(|of| (of.id(), of)).collect();
    let (mut lights, mut others) = (Vec::new(), Vec::new());
    for topic in topics.into_values() {
        match topic {
            Watched::Light(topic) => lights.push(topic),
            other @ (Watched::Choices(_) | Watched::Cue(_)) => others.push(other),
        }
    }
    api.previews.watch(hand, lights);
    api.choices.watch(hand, others);
    Ok(Reply::Accepted)
}

/// The connection's worker: admits its requests one after another, in the order they
/// came, and gives each reply back in that order. A press starts once each request before
/// it is admitted, so it never waits for a device open or a show write. An edit or a save
/// starts once each request before it is answered. A request not started when the
/// connection closes is dropped.
fn worker(
    api: Arc<Api>,
    hand: Hand,
) -> (
    mpsc::UnboundedSender<Work>,
    mpsc::UnboundedReceiver<Option<String>>,
) {
    let (jobs, mut todo) = mpsc::unbounded_channel::<Work>();
    let (done, results) = mpsc::unbounded_channel();
    let (started, mut replies) = mpsc::unbounded_channel::<JoinHandle<Option<String>>>();
    let (sent, mut answered) = watch::channel(0_u64);
    tokio::spawn({
        let api = Arc::clone(&api);
        let done = done.clone();
        async move {
            let mut taken = 0;
            while let Some(Work {
                job,
                show_id,
                arrived,
            }) = todo.recv().await
            {
                if !job.presses() && answered.wait_for(|sent| *sent == taken).await.is_err() {
                    return;
                }
                if done.is_closed() {
                    return;
                }
                // Its own task: a panic in it answers `Failed`, and the next request runs.
                let (admitted, admission) = oneshot::channel();
                let job = tokio::spawn({
                    let api = Arc::clone(&api);
                    async move {
                        let rest: Rest<Option<String>> = match job {
                            Job::Send(command, step) => {
                                let sent = (command, step);
                                let rest =
                                    boxed(|| begin(&api, sent, hand, show_id, arrived)).await;
                                said(move || async move { replied(rest.await) })
                            }
                            Job::Program(act, step) => {
                                let act = (&act, step);
                                let sent =
                                    boxed(|| program(&api, act, hand, show_id, arrived)).await;
                                said(move || std::future::ready(replied(sent)))
                            }
                            Job::Screen(edit, step) => {
                                let prepare = move |base: &Base| base.prepare_screen(&edit);
                                let by = (hand, step);
                                let sent =
                                    boxed(|| change_show(&api, prepare, by, show_id, arrived));
                                let sent = sent.await;
                                said(move || std::future::ready(replied(sent)))
                            }
                            Job::Change(edits, step) => {
                                let profiles = api.profiles.clone();
                                let prepare =
                                    move |base: &Base| controller::change(base, &profiles, &edits);
                                let by = (hand, step);
                                let sent =
                                    boxed(|| change_show(&api, prepare, by, show_id, arrived));
                                let rest = after_outputs(&api, show_id, sent.await);
                                said(move || async move { replied(rest.await) })
                            }
                            Job::Do(function) => said(move || async move {
                                let pressed =
                                    functions::pressed(&api, function, hand, show_id, arrived);
                                replied(pressed.await)
                            }),
                            Job::Watch(topics) => {
                                said(move || std::future::ready(replied(watch(&api, hand, topics))))
                            }
                            Job::Save(target) => {
                                said(move || async move { api.save(target, show_id).await })
                            }
                            Job::FreeName(folder, name) => boxed(move || free_name(folder, name)),
                            Job::FxScripts(new) => boxed(move || fx_scripts(api, new)),
                            Job::Engine(question) => boxed(move || engine_view(api, question)),
                            Job::SessionLog(setting) => said(move || async move {
                                did(engine_view::choose(&api, setting).await)
                            }),
                            Job::Doctor(act) => said(move || async move {
                                doctor::act(&api, hand, act)
                                    .await
                                    .map_or_else(|reason| Reply::Refused { reason }, did)
                            }),
                            Job::MusickyFolder(folder) => {
                                said(move || async move { did(musicky::choose(api, folder).await) })
                            }
                            Job::AddFolder(path) => said(move || add_folder(api, path, show_id)),
                            Job::OpenSong(song) => {
                                now(|| open_song(api, song, show_id, arrived)).await
                            }
                            Job::PlaySong => {
                                now(|| transport(api, show_id, arrived, Sender::play_song)).await
                            }
                            Job::PauseSong => {
                                now(|| transport(api, show_id, arrived, Sender::pause_song)).await
                            }
                            Job::StopSong(song) => {
                                now(|| stop_song(api, song, show_id, arrived)).await
                            }
                            Job::StopInSong(song, stack) => {
                                now(|| stop_in_song(api, (song, stack), show_id, arrived)).await
                            }
                            Job::JumpSong(at) => {
                                let at = Duration::from_millis(u64::from(at));
                                let jump = move |sender: &mut Sender| sender.jump_song(at);
                                now(|| transport(api, show_id, arrived, jump)).await
                            }
                            Job::SongSound { placed, at } => {
                                let at = Duration::from_millis(u64::from(at));
                                let heard =
                                    move |sender: &mut Sender| sender.sound_song(placed, at);
                                now(|| transport(api, show_id, arrived, heard)).await
                            }
                            Job::SongSpeed(speed) => {
                                let change = move |sender: &mut Sender| sender.speed_song(speed);
                                now(|| transport(api, show_id, arrived, change)).await
                            }
                            Job::PerformSong(on) => {
                                let perform = move |sender: &mut Sender| sender.perform_song(on);
                                now(|| transport(api, show_id, arrived, perform)).await
                            }
                            Job::RecordLive(on) => said(move || async move {
                                let act = functions::Act::RecordLive(on);
                                let turned = functions::run(&api, act, hand, show_id, arrived);
                                replied(turned.await.map(|_| Reply::Accepted))
                            }),
                            Job::PlayAgain => said(move || play_again(api, show_id, arrived)),
                            Job::ClosePlayAgain => said(move || close_play_again(api, show_id)),
                        };
                        let _ = admitted.send(());
                        rest.await
                    }
                });
                let _ = admission.await;
                if started.send(job).is_err() {
                    return;
                }
                taken += 1;
            }
        }
    });
    tokio::spawn(async move {
        while let Some(job) = replies.recv().await {
            let reply = match job.await {
                Ok(reply) => reply,
                Err(_) => json(&failed(&api, "a command")),
            };
            if done.send(reply).is_err() {
                return;
            }
            sent.send_modify(|sent| *sent += 1);
        }
    });
    (jobs, results)
}

/// A job's reply as it goes out.
fn said<F: Future<Output = Reply<'static>> + Send + 'static>(
    reply: impl FnOnce() -> F,
) -> Rest<Option<String>> {
    let reply = boxed(reply);
    Box::pin(async move { json(&reply.await) })
}

/// As [`said`], for a job that ends before the next press starts: Play of a song comes after its
/// Open.
async fn now<F: Future<Output = Reply<'static>> + Send + 'static>(
    reply: impl FnOnce() -> F,
) -> Rest<Option<String>> {
    let reply = json(&boxed(reply).await);
    Box::pin(std::future::ready(reply))
}

/// The work that `make` gives, on the heap, with no copy of it in the frame of the caller. A
/// function that starts work of many kinds has a copy of each one in a debug build, and the stack
/// of a press then has no room below it.
fn boxed<F: Future>(make: impl FnOnce() -> F) -> Pin<Box<F>> {
    Box::pin(make())
}

fn replied(sent: Result<Reply<'static>, Refusal>) -> Reply<'static> {
    sent.unwrap_or_else(|reason| Reply::Refused { reason })
}

/// The reply to `Engine`, from the thread "records".
async fn engine_view(api: Arc<Api>, question: Question) -> Option<String> {
    match engine_view::ask(&api, question).await {
        Some(view) => json(&Reply::Engine(&view)),
        None => json(&Reply::Failed),
    }
}

/// The reply to a request for a file of the engine: whether the engine did it.
fn did(done: bool) -> Reply<'static> {
    if done { Reply::Accepted } else { Reply::Failed }
}

/// The reply to `FreeName`: the folder is read on the blocking pool ([`show::free_name`]).
async fn free_name(folder: String, name: String) -> Option<String> {
    match tokio::task::spawn_blocking(move || show::free_name(folder.as_ref(), &name)).await {
        Ok(name) => json(&Reply::FreeName { name }),
        Err(_) => json(&Reply::Failed),
    }
}

/// The reply to `FxScripts` and `AddFxScript`: the folders are read and each script loads on the blocking pool
/// ([`fx_scripts::read`]). A script must not leave its thread.
async fn fx_scripts(api: Arc<Api>, new: Option<(String, String)>) -> Option<String> {
    let read = move || match new {
        Some((file, text)) => fx_scripts::add(&api.fx_scripts, &file, &text),
        None => fx_scripts::read(&api.fx_scripts),
    };
    match tokio::task::spawn_blocking(read).await {
        Ok(found) => json(&Reply::FxScripts {
            scripts: &found.scripts,
            failures: &found.failures,
        }),
        Err(_) => json(&Reply::Failed),
    }
}

/// The reply to `AddFolder`: the files are read and hashed on the blocking pool ([`songs::add_folder`]).
async fn add_folder(api: Arc<Api>, path: String, show_id: u32) -> Reply<'static> {
    listed(songs::add_folder(&api, path, show_id).await)
}

/// The reply to a change of the Song list that ended with `outcome`.
fn listed(outcome: songs::Outcome) -> Reply<'static> {
    match outcome {
        songs::Outcome::Stale => Reply::Refused {
            reason: Refusal::Stale,
        },
        songs::Outcome::Added => Reply::Accepted,
        songs::Outcome::Unread(unread) => Reply::AddFolderFailed {
            with: unread.error.raw_os_error(),
        },
        songs::Outcome::Stopping => Reply::Stopping,
        songs::Outcome::Failed => Reply::Failed,
    }
}

/// The reply to `OpenSong`: `Accepted` when the Song list has a song at that place. Under the
/// front, the show of the song before it ends, and the Playhead is at the start and holds
/// (SONG-PLAY-RUN). Play then plays its show with the phases that its data gives now (SONG-SHOW).
/// While PERFORM is on, the show starts now and follows the deck that has the song (SONG-FOLLOW).
async fn open_song(api: Arc<Api>, song: u32, show_id: u32, arrived: Arrived) -> Reply<'static> {
    let opened = api
        .pressing(arrived, Some(show_id), |sender| {
            let hash = api.songs.hash_at(song).ok_or(Refusal::NotACommand)?;
            open_in(&api, sender, hash)?;
            api.song_begun(sender);
            Ok(Reply::Accepted)
        })
        .await;
    opened.map_or(Reply::Stopping, replied)
}

/// The reply to `StopSong`: the song at place `song` of the Song list ends. Only at the song that plays, PERFORM
/// turns off.
async fn stop_song(api: Arc<Api>, song: u32, show_id: u32, arrived: Arrived) -> Reply<'static> {
    let hash = api.songs.hash_at(song);
    let leads = api.pictures.borrow().snapshot.performance().leads().song();
    let stop = move |sender: &mut Sender| match hash {
        None => Err(Refusal::NotACommand),
        Some(_) if hash == leads => sender.stop_song(),
        Some(hash) => sender.stop_song_beside(hash),
    };
    transport(api, show_id, arrived, stop).await
}

/// The reply to `StopInSong`.
async fn stop_in_song(
    api: Arc<Api>,
    (song, stack): (u32, u16),
    show_id: u32,
    arrived: Arrived,
) -> Reply<'static> {
    let hash = api.songs.hash_at(song);
    let leads = api.pictures.borrow().snapshot.performance().leads().song();
    let stop = move |sender: &mut Sender| match hash {
        None => Err(Refusal::NotACommand),
        Some(hash) => sender.stop_in_song(hash, stack, Some(hash) == leads),
    };
    transport(api, show_id, arrived, stop).await
}

/// Under the front, the song of the list with the audio hash `hash` opens.
fn open_in(api: &Api, sender: &mut Sender, hash: [u8; 32]) -> Result<(), Refusal> {
    sender.open_song(hash, api.facts.borrow().maps_of(&hash))?;
    sender.end_song_at(api.songs.end_of(&hash))?;
    api.songs.follow(hash);
    Ok(())
}

/// The reply to `PlaySong`, `PauseSong`, `JumpSong` and `PerformSong` (SONG-PLAY-RUN,
/// SONG-JUMP, SONG-PERFORM): under the front, `press` changes the transport of the open song:
/// Play ([`Sender::play_song`]), Pause
/// ([`Sender::pause_song`]), Jump ([`Sender::jump_song`]) or PERFORM
/// ([`Sender::perform_song`]). Play, Pause and Jump are refused with `NotACommand` while no song is open.
async fn transport(
    api: Arc<Api>,
    show_id: u32,
    arrived: Arrived,
    press: impl FnOnce(&mut Sender) -> Result<(), Refusal>,
) -> Reply<'static> {
    let changed = api
        .pressing(arrived, Some(show_id), |sender| {
            press(sender)?;
            api.song_begun(sender);
            Ok(Reply::Accepted)
        })
        .await;
    changed.map_or(Reply::Stopping, replied)
}

/// The reply to `PlayAgain`: under the front, the cue stacks of the Offer start again (A 213).
/// Refused with `NotACommand` while there is none.
async fn play_again(api: Arc<Api>, show_id: u32, arrived: Arrived) -> Reply<'static> {
    let started = api
        .pressing(arrived, Some(show_id), |sender| {
            let offer = api.offer.now().ok_or(Refusal::NotACommand)?;
            offer.start(sender)?;
            api.offer.close();
            Ok(Reply::Accepted)
        })
        .await;
    started.map_or(Reply::Stopping, replied)
}

/// The reply to `ClosePlayAgain`: the desk shows Play again no more, and nothing starts.
async fn close_play_again(api: Arc<Api>, show_id: u32) -> Reply<'static> {
    let closed = api
        .changing(Turn::Press, Some(show_id), |_| {
            api.offer.close();
            Ok(Reply::Accepted)
        })
        .await;
    closed.map_or(Reply::Stopping, replied)
}

/// The cue stacks of the phases of the show file, and of This song of each song by its audio
/// hash, as the rows of the picture.
struct PhaseRows {
    show: Vec<LabelStacks>,
    songs: BTreeMap<[u8; 32], Vec<ScopeStacks>>,
}

impl PhaseRows {
    fn of(show: &Show) -> Self {
        Self {
            show: (show.phases())
                .map(|(label, stacks)| LabelStacks {
                    label,
                    cue_stacks: stacks.cue_stacks.clone(),
                    hit: stacks.hit.clone(),
                })
                .collect(),
            songs: (show.song_shows())
                .map(|(song, show)| {
                    let rows = (show.stacks.iter()).map(|(of, stacks)| ScopeStacks {
                        of: *of,
                        cue_stacks: stacks.cue_stacks.clone(),
                        hit: stacks.hit.clone(),
                        instead: stacks.instead,
                    });
                    (*song, rows.collect())
                })
                .collect(),
        }
    }
}

/// The cue stacks of the phases as the picture shows them: those of the show file, and those
/// of This song for the open song.
fn phase_stacks_of(picture: &Picture) -> PhaseStacks<'_> {
    PhaseStacks {
        show: &picture.phase_rows.show,
        song: (picture.open_song())
            .and_then(|song| picture.phase_rows.songs.get(&song))
            .map_or(&[], Vec::as_slice),
    }
}

/// The cues of each song and the name of the take that it plays, as the picture shows them, each cue at the
/// time at which it plays with the data of `facts`. A song can also have a show with cue stacks for its phases
/// only: it has no row here.
fn song_cues_of(whole: &Show, facts: &SongFacts) -> Arc<[SongCues]> {
    whole
        .song_shows()
        .map(|(song, _)| SongCues {
            song: AudioHash(*song),
            take: whole.take(song).map(|take| take.name),
            recorded: whole
                .takes_of(song)
                .filter_map(|(_, take)| take.recorded)
                .max(),
            cues: (whole.song_cues(song, facts.phases_of(song)).into_iter())
                .map(|(cue, each)| CueTime {
                    cue,
                    time: each.time,
                    length: each.length,
                    stack: each.stack,
                    phase: each.phase,
                    pinned: each.pinned,
                    fade_in: whole.song_cue_fade_in(&each, facts.phases_of(song)),
                })
                .collect(),
        })
        .filter(|of| !of.cues.is_empty() || of.take.is_some())
        .collect()
}

/// The place of the Playhead in the open song, from the engine state `state`.
fn playhead_of(state: &engine_core::State) -> Duration {
    state.playhead().at(state.now)
}

/// The open song and its Playhead once the tick applied the first `sent` commands: a press on a song or a
/// jump directly before this is in no picture up to its frame. `None` once the engine stops.
async fn playhead_after(api: &Api, sent: u64) -> Option<(Option<[u8; 32]>, Duration)> {
    let mut pictures = api.pictures.clone();
    let mut life = api.life.subscribe();
    tokio::select! {
        _ = life.wait_for(|life| life.ending()) => None,
        picture = pictures.wait_for(|picture| picture.snapshot.applied() >= sent) => {
            let picture = picture.ok()?;
            let state = picture.snapshot.performance();
            Some((state.playhead().song(), playhead_of(state)))
        }
    }
}

/// The open song as `picture` shows it: its place in the Song list `songs`, and its Playhead from the engine state
/// (SONG-PLAY-RUN), with the deck that it follows while the deck plays (SONG-FOLLOW).
fn open_song_of(songs: &[show_file::Song], picture: &Picture) -> OpenSong {
    let state = &picture.snapshot.performance();
    let playhead = state.playhead();
    let open = playhead.song();
    let other_grid = || open.is_some_and(|song| picture.finds.facts.has_other_grid(&song));
    OpenSong {
        song: open.and_then(|song| Some(songs::in_list(songs, &song)?.0)),
        playhead: whole_ms(playhead_of(state)),
        runs: playhead.runs(),
        speed: playhead.speed(),
        perform: state.performs(),
        waits: state.performs() && !playhead.perform(),
        follows: (playhead.followed().filter(|deck| deck.plays)).map(|deck| Follows {
            deck: deck.number,
            pitch: deck.pitch,
            linked: playhead.linked(),
            other_grid: other_grid(),
        }),
    }
}

/// The song that plays in `picture`, with its place in the Song list `songs`.
fn song_that_plays(songs: &[show_file::Song], picture: &Picture) -> SongThatPlays {
    let state = &picture.snapshot.performance();
    let leads = state.leads();
    SongThatPlays {
        song: (leads.song()).and_then(|song| Some(songs::in_list(songs, &song)?.0)),
        deck: leads.followed().map(|deck| deck.number),
        playhead: whole_ms(leads.at(state.now)),
        runs: leads.runs(),
        placed: leads.placed(),
        not_stored: record_live::not_stored(picture),
    }
}

fn whole_ms(at: Duration) -> u32 {
    u32::try_from(at.as_millis()).unwrap_or(u32::MAX)
}

/// Whether the open song has the same takes and plays the same one in both pictures.
fn same_takes(last: &Picture, now: &Picture) -> bool {
    let same = match (&last.take, &now.take) {
        (Some(last), Some(now)) => Arc::ptr_eq(last, now),
        (None, None) => true,
        _ => false,
    };
    same && last.takes == now.takes && last.open_song() == now.open_song()
}

/// The times in which the take of the open song has each of its things on. An edit of a cue stack
/// changes them too.
fn take_times(picture: &Picture) -> &[TakeTime] {
    let open = picture.open_song();
    let plan = (picture.song_plans.iter()).find(|plan| Some(plan.song) == open);
    plan.map_or(&[], |plan| &plan.take_times)
}

/// Whether Record live of `now` is as in `last`.
fn same_record_live(last: &Picture, now: &Picture) -> bool {
    last.finds.record_live == now.finds.record_live
        && same_takes(last, now)
        && take_times(last) == take_times(now)
}

/// Whether a stop of the engine loses changes. It saves the show, and that save can fail too when the
/// last one did.
fn lost_at_quit(show: ShowFile) -> bool {
    match show {
        ShowFile::None | ShowFile::NotSaved | ShowFile::Gone | ShowFile::LeftAlone { .. } => true,
        ShowFile::Kept | ShowFile::Saving => false,
    }
}

/// Record live of `now` for the messages, after the message of `last`. The take does not go out with
/// each action: then the message has only the actions that are other.
fn record_live_of<'a>(now: &'a Picture, last: Option<&Picture>) -> wire::RecordLive<'a> {
    let view = &now.finds.record_live;
    let known = last.filter(|last| {
        let before = &last.finds.record_live;
        // a part of the song that plays again can have fewer actions
        let goes_on = before.tail.len() <= view.tail.len();
        goes_on && same_takes(last, now) && before.refused == view.refused
    });
    let old = known.map_or(&[][..], |last| &last.finds.record_live.tail);
    wire::RecordLive {
        on: view.on,
        take: known.is_none().then_some(now.take.as_deref()),
        takes: known.is_none().then_some(&*now.takes),
        times: (known.is_none_or(|last| take_times(last) != take_times(now)))
            .then_some(take_times(now)),
        refused: view.refused.map(|(_, reason)| reason),
        tail: (view.tail.iter().enumerate())
            .filter(|(at, action)| old.get(*at) != Some(action))
            .map(|(_, action)| action.clone())
            .collect(),
    }
}

/// The last picture that this connection got, so that an answer belongs to what its client shows.
/// With no subscription it is the newest one.
fn got(
    pictures: &watch::Receiver<Arc<Picture>>,
    subscription: Option<&Subscription>,
) -> Arc<Picture> {
    subscription.map_or_else(
        || Arc::clone(&pictures.borrow()),
        |subscription| Arc::clone(&subscription.last),
    )
}

/// The reply to a request answered when its turn comes.
async fn answer(
    api: &Api,
    later: Later,
    pictures: &mut watch::Receiver<Arc<Picture>>,
    subscription: &mut Option<Subscription>,
    things: &mut Option<LastThings>,
) -> Option<String> {
    match later {
        Later::Query => {
            let now = api.newest().await;
            let show = *api.show.borrow();
            let files = Arc::clone(&api.saves.files.borrow());
            picture(&now, show, api.hashes.made_load(), &api.songs.all(), &files)
        }
        // The subscription starts as its picture goes out: no change comes before it.
        Later::Subscribe => {
            let now = Arc::clone(&pictures.borrow_and_update());
            let show = *api.show.borrow();
            let files = Arc::clone(&api.saves.files.borrow());
            let reply = picture(&now, show, api.hashes.made_load(), &api.songs.all(), &files);
            *subscription = Some(Subscription::new(now, show, files));
            reply
        }
        Later::Things => {
            let now = api.newest().await;
            things.insert(LastThings::of(&now)).message(None)
        }
        Later::Types => api.shelf.borrow().types(),
        Later::Fixture { maker, model } => {
            let patch = Arc::clone(&api.pictures.borrow().patch);
            (api.shelf.borrow()).fixture(maker.as_str(), model.as_str(), patch.controls())
        }
        Later::Load => {
            let now = api.newest().await;
            load_report(api, &now)
        }
        Later::Controls { fixture } => {
            let now = api.newest().await;
            fixture_controls(&now.patch, fixture)
        }
        Later::Places { of, from, quantity } => {
            let now = api.newest().await;
            let shelf = Arc::clone(&api.shelf.borrow());
            match (now.patch).places(&of, from, quantity, shelf.fixtures()) {
                Ok(at) => json(&Reply::Places { at }),
                Err(reason) => json(&Reply::Refused { reason }),
            }
        }
        Later::Fills { page } => {
            let buttons = (api.turn(Turn::Press).await.publisher.sender).fills(page);
            json(&replied(buttons.map(|buttons| Reply::Fills { buttons })))
        }
        Later::Sent { output } => {
            let now = api.newest().await;
            sent(&api.sends, &now, output)
        }
        Later::Bodies => {
            let now = got(pictures, subscription.as_ref());
            json(&Reply::Bodies {
                bodies: &now.patch.bodies(),
            })
        }
        Later::Lights => {
            let now = got(pictures, subscription.as_ref());
            let outputs = now.project.outputs().iter().flatten();
            let sent = outputs.flat_map(|output| match output {
                ProjectOutput::Kind { universes, .. } | ProjectOutput::Attached { universes } => {
                    universes.iter()
                }
            });
            json(&Reply::Lights {
                fixtures: &now.patch.lights(|universe| now.snapshot.sends(universe)),
                no_output: &now.patch.outside(&UniverseSet::of(sent)),
            })
        }
        Later::RecordName => {
            let name = (api.turn(Turn::Press).await.publisher.sender).record_name();
            json(&replied(name.map(|name| Reply::RecordName { name })))
        }
        Later::UpdateSources => {
            let now = api.newest().await;
            let (sources, active) = update::sources(&now);
            json(&Reply::UpdateSources {
                sources: &sources,
                active: &active,
            })
        }
    }
}

/// The cue that `play` shows in the picture's frame: its cue stack, its number counted from
/// 1, and its values. It is the cue that its plan offers at the time of the frame
/// ([`cue_stacks::Plan::shown_cue`]). A cue stack with Cue timing shows the cue of its last Go or
/// Back (A 55). A cue stack with Chase timing shows the cue of its chase, and in its Fade out
/// the cue at its stop, and a kept play the cue at the moment when it froze, as the tick samples
/// it. A cue that refers to a cue stack shows the cue of that cue stack (A 60).
/// The show of a song is no saved cue stack (SONG-PLAY-RUN).
fn shown_cue<'a>(picture: &'a Picture, play: &Play) -> Option<(u16, u16, &'a Cue)> {
    let plan = picture.source.upgrade()?.plan(play.stack()?).ok()?;
    cue_of(picture, &plan, play.active, picture.snapshot.moment(play))
}

/// The cue that `plan` offers `since` its start with `active`, as [`shown_cue`] gives it.
fn cue_of<'a>(
    picture: &'a Picture,
    plan: &Plan,
    active: ActiveCues,
    since: Option<Since>,
) -> Option<(u16, u16, &'a Cue)> {
    let (stack, at) = plan.shown_cue(active, since)?;
    saved_cue(picture, stack, at)
}

/// The cue at the place `at` of the cue stack `stack`, counted from 0, with its number from 1.
fn saved_cue(picture: &Picture, stack: u16, at: usize) -> Option<(u16, u16, &Cue)> {
    let number = u16::try_from(at).ok()?.checked_add(1)?;
    // the cues of a cue stack are side by side, and the cue stacks in the order of their numbers
    let first = picture.cues.partition_point(|saved| saved.stack < stack);
    (picture.cues.get(first + at))
        .filter(|saved| saved.stack == stack)
        .map(|saved| (stack, number, &saved.cue))
}

/// The answer to `Load` and `GET /load`: the load of each running part (A 185). The row of an
/// output has the summaries of its lateness and its press latency, `None` until its first sample.
fn load_report(api: &Api, now: &Picture) -> Option<String> {
    let mut sample = Box::new(HealthSample::new(Duration::ZERO, 0, Status::NotFound));
    let mut outputs = Vec::new();
    for (slot, row) in api.waits.read().into_iter().enumerate() {
        let (Some(output), Some(row)) = (OutputNumber::from_slot(slot), row) else {
            continue;
        };
        let current =
            now.snapshot.health_sample(output, &mut sample) && sample.generation == row.generation;
        outputs.push(OutputLoad {
            output,
            lateness: if current {
                sample.lateness.summary()
            } else {
                None
            },
            press: if current {
                sample.press.summary()
            } else {
                None
            },
            wait: row.wait,
            last_press: row.last_press,
        });
    }
    let load = now.load(api.hashes.made_load());
    let previews = api.previews.load();
    let waiting = (api.waiting_scripts)();
    let [stage_memory, preview_memory] = api.script_memory.each_ref().map(fx_draw::Memory::bytes);
    let of_stage = now.snapshot.scripts().map(|script| ScriptLoad {
        file: script.file,
        preview: false,
        stack: script.stack,
        missed: script.missed,
        answers: script.answers,
        fault: script.fault,
    });
    let of_previews = previews.silent.iter().map(|&file| ScriptLoad {
        file,
        preview: true,
        stack: None,
        missed: 0,
        answers: false,
        fault: None,
    });
    let scripts: Vec<_> = of_stage.chain(of_previews).collect();
    json(&Reply::Load {
        outputs: &outputs,
        playhead: load.playhead,
        playhead_error: load.playhead_error,
        fx: &fx_loads(now),
        all_scripts: AllScriptsLoad {
            took: (now.snapshot.all_scripts()).and_then(|all| all.took.summary()),
            age: (now.snapshot.all_scripts()).and_then(|all| all.age.summary()),
            waiting: waiting.scripts,
            oldest: waiting.oldest,
            memory: stage_memory,
        },
        scripts: &scripts,
        audio_hash: load.audio_hash,
        audio_input: api.input.load(),
        controller: api.controller_work.load(),
        controllers: controller::loads(api),
        song_data: load.song_data,
        song_light: api
            .song_light
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .summary(),
        link: load.link,
        previews: PreviewLoad {
            watched: previews.watched,
            round: previews.round,
            age: previews.age,
            waiting: previews.waiting,
            memory: preview_memory,
            no_answer: previews.no_answer,
        },
        choices: api.choices.load(),
        visualizer: (api.visualizer.borrow().iter())
            .map(|(&(_, draws), &rate)| (draws, rate))
            .collect(),
    })
}

/// Each FX that runs in the frame of `now`, with its load.
fn fx_loads(now: &Picture) -> Vec<FxLoad> {
    let load = |fx: &engine::FxShown| FxLoad {
        stack: fx.item.stack,
        cue: fx.item.cue + 1,
        place: fx.item.at + 1,
        work: fx.work.summary(),
        picture: (fx.picture.as_ref().zip(fx.script.as_ref())).map(|(picture, script)| {
            PictureLoad {
                took: script.took.summary(),
                age: script.age.summary(),
                missed: picture.missed,
            }
        }),
    };
    now.snapshot.fx().iter().map(load).collect()
}

/// The answer to `Sent`: the last bytes of the device that the output opened, from the
/// first of its universes. A test device that the engine did not open has none.
fn sent(sends: &Sends, now: &Picture, output: OutputNumber) -> Option<String> {
    let Some(ProjectOutput::Kind { kind, universes }) = now.project.output(output) else {
        return json(&Reply::Refused {
            reason: Refusal::NoSuchOutput,
        });
    };
    let bytes = sends.last(kind).unwrap_or_default();
    json(&Reply::Sent {
        output: u8::try_from(output.slot() + 1).unwrap_or(u8::MAX),
        universes: (universes.rows(outputs::limits(kind).ends(now.patch.ends()))).collect(),
        bytes: &bytes,
    })
}

/// The answer to `Controls`: the patch of the same picture.
fn fixture_controls(patch: &rig::Patch, fixture: u16) -> Option<String> {
    let controls = || {
        let takes = wire::taken(&patch.properties_of(fixture)?, patch.controls());
        wire::with_cells(patch, fixture, |cells| {
            json(&Reply::Controls {
                fixture,
                cells,
                speeds: &wire::speeds(cells),
                travel: wire::travel(cells),
                takes: &takes,
            })
        })
    };
    controls().unwrap_or_else(|reason| json(&Reply::Refused { reason }))
}

fn undo_load(sender: &Sender) -> UndoLoad {
    let (steps, bytes) = sender.steps_load();
    UndoLoad { steps, bytes }
}

fn lit_of(sender: &Sender) -> LitNow {
    let engine::Lit { find, highlight } = sender.lit().clone();
    LitNow { find, highlight }
}

fn steps_of(sender: &Sender) -> Steps {
    Steps {
        undo: sender.undoes().cloned(),
        redo: sender.redoes().cloned(),
        live: sender.undo_is_live(),
    }
}

/// An edit is prepared off the front and may wait for a device: an engine edit or an
/// output change ([`Command::kind`]).
fn is_edit(kind: Kind) -> bool {
    matches!(kind, Kind::Edit | Kind::Output)
}

/// The only writer of the current revision's FIFO range.
struct Publisher {
    /// A show switch starts a new set of fixture and cue numbers.
    show_id: u32,
    sender: Sender,
    through: Arc<AtomicU64>,
    /// The grabs' revision ([`Sender::grabs_revision`]) the current moment holds.
    grabs: u64,
}

/// Who takes a turn at the front. A press turn:
/// a press, `Stop`, a new hand, a let-go. An edit turn: the base read and the admission of
/// an edit, the publish of an opened device, a save. An edit turn passes the gate first, so
/// a press waits for at most one edit turn queued before it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Turn {
    Press,
    Edit,
}

/// A turn at the front: the front, and the gate for an edit turn. One drop gives both back,
/// so no edit turn keeps the gate past the front.
struct FrontTurn<'a> {
    publisher: MutexGuard<'a, Publisher>,
    _gate: Option<MutexGuard<'a, ()>>,
}

/// How often a command prepared on a base another change replaced is prepared again,
/// before the client is told `Stale`.
const PREPARES: usize = 3;

/// How long a change waits for room in the queue of the engine: many frames. Only an output thread that
/// does not work makes a change wait longer, and then the engine refuses it.
const ROOM_WAIT: Duration = Duration::from_secs(1);

/// How long the end of the engine waits for the last corrections of the phases to go into their files.
const QUIT_WRITE: Duration = Duration::from_secs(2);

/// An output writer may wait for its previous route to finish. Other writers
/// keep using the front, including a performer sending a press to either run.
const CUTOVER_WAIT: Duration = Duration::from_secs(10);

/// Under `test-support`, the names of the groups whose edits were handed to the blocking
/// pool, in this process.
#[cfg(feature = "test-support")]
static HANDED: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

#[cfg(feature = "test-support")]
fn handed(command: &Command) {
    if let Command::SetGroup { name, .. } = command
        && let Ok(mut names) = HANDED.lock()
    {
        names.push(name.as_str().to_owned());
    }
}

/// Under `test-support`: whether an edit of the group named `name` was handed to the
/// blocking pool. A test waits on it instead of on time.
#[cfg(feature = "test-support")]
pub fn handed_to_the_pool(name: &str) -> bool {
    HANDED
        .lock()
        .is_ok_and(|names| names.iter().any(|handed| handed == name))
}

/// Under `test-support`, an edit turn that a test holds: the name of the group, where the
/// turn gives the number of turns that wait behind it, and the release.
#[cfg(feature = "test-support")]
type HeldTurn = (String, watch::Sender<Option<usize>>, oneshot::Receiver<()>);

/// Under `test-support`, the edit turns that tests hold, in this process.
#[cfg(feature = "test-support")]
static HELD_TURNS: std::sync::Mutex<Vec<HeldTurn>> = std::sync::Mutex::new(Vec::new());

/// Under `test-support`: the next edit of the group named `name` holds its edit turn, the
/// gate and the front, until `release` gives a message or closes. While it holds them,
/// `waiting` gives the number of turns that wait behind it for the gate or the front.
#[cfg(feature = "test-support")]
pub fn hold_edit_turn(
    name: &str,
    waiting: watch::Sender<Option<usize>>,
    release: oneshot::Receiver<()>,
) {
    if let Ok(mut held) = HELD_TURNS.lock() {
        held.push((name.to_owned(), waiting, release));
    }
}

/// Under `test-support`: holds the turn of `command` while a test holds it.
#[cfg(feature = "test-support")]
async fn held_turn(api: &Api, command: &Command) {
    let Command::SetGroup { name, .. } = command else {
        return;
    };
    let held = HELD_TURNS.lock().ok().and_then(|mut held| {
        let at = held.iter().position(|(group, ..)| group == name.as_str())?;
        Some(held.swap_remove(at))
    });
    if let Some((_, waiting, mut release)) = held {
        let mut turns = api.turns_waiting.subscribe();
        loop {
            waiting.send_replace(Some(*turns.borrow_and_update()));
            tokio::select! {
                _ = &mut release => break,
                changed = turns.changed() => if changed.is_err() {
                    break;
                },
            }
        }
    }
}

/// Under `test-support`: a turn that waits for the gate or the front, counted in
/// `turns_waiting` until it has the front.
#[cfg(feature = "test-support")]
struct Waits<'a>(&'a watch::Sender<usize>);

#[cfg(feature = "test-support")]
impl<'a> Waits<'a> {
    fn new(count: &'a watch::Sender<usize>) -> Self {
        count.send_modify(|waiting| *waiting += 1);
        Self(count)
    }
}

#[cfg(feature = "test-support")]
impl Drop for Waits<'_> {
    fn drop(&mut self) {
        self.0.send_modify(|waiting| *waiting -= 1);
    }
}

/// Sends `command` to the front, with the library as it is read so far. A press is
/// prepared and admitted under the front at once: no thread hop between it and the next
/// frame. An edit ([`Kind::Edit`]) is prepared on a thread of the blocking pool,
/// without the front (a cue stack compiles), and admitted under it: every other client is
/// answered meanwhile. So is a device it needs opened.
/// The answer when it is taken, `Stopping` when the engine stops first: nothing changed.
async fn send(
    api: &Arc<Api>,
    command: Command,
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Result<Reply<'static>, Refusal> {
    begin(api, (command, None), hand, show_id, arrived)
        .await
        .await
}

/// The work of a request after its admission. Its end is the reply: the end of a device
/// open or of a show write.
type Rest<T> = Pin<Box<dyn Future<Output = T> + Send>>;

/// Admits `command` as [`send`] does, as a part of the step `step` of Undo. Then it gives the rest
/// of its work.
async fn begin(
    api: &Arc<Api>,
    (mut command, step): (Command, Option<u32>),
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Rest<Result<Reply<'static>, Refusal>> {
    if let Command::SetOutput { kind, .. } | Command::AddOutput { kind, .. } = &mut command
        && adapters::numbered(kind)
    {
        let numbered = vec![*kind];
        let show = adapters::outputs_of(&api.pictures.borrow().things).collect();
        let named = tokio::task::spawn_blocking(|| adapters::named(numbered, show)).await;
        *kind = named.map_or(*kind, |named| named.first().copied().unwrap_or(*kind));
    }
    let is_edit = is_edit(command.kind());
    let begun = if is_edit {
        let shelf = Arc::clone(&api.shelf.borrow());
        let edits = Edits {
            commands: &[command],
            step,
            saw: api.patch.borrow().clone(),
        };
        boxed(|| edit(api, edits, &shelf, hand, show_id, arrived)).await
    } else {
        let pressed = boxed(|| press(api, (command, step), hand, show_id, arrived)).await;
        pressed.map_or(Edited::Stopped, |pressed| {
            Edited::from_result(pressed.map(|(begun, _)| begun))
        })
    };
    let reply = match begun {
        Edited::Stopped => Ok(Reply::Stopping),
        Edited::Failed => Ok(failed(api, "an edit")),
        Edited::Begun(begun) => match *begun {
            // the devices follow the show after its edit
            Begun::Opening(_) => Ok(Reply::Accepted),
            Begun::Queued => Ok(Reply::Accepted),
            Begun::Kept => Ok(Reply::Kept),
            Begun::Patched { fixture } => Ok(Reply::Patched {
                fixture,
                fixtures: vec![],
            }),
            Begun::Added(fixtures) => Ok(Reply::Patched {
                fixture: fixtures.first().copied().unwrap_or_default(),
                fixtures,
            }),
            Begun::Copied { fixtures, cues } => Ok(Reply::Copied { fixtures, cues }),
            Begun::Started { play } => Ok(Reply::Started { play }),
            Begun::Grabbed { grab } => Ok(Reply::Grabbed { grab }),
            Begun::Made(made) => Ok(Reply::Made { made }),
            Begun::Screen(screen) => Ok(Reply::Screen { screen }),
        },
        Edited::Refused(reason) => Err(reason),
    };
    if is_edit {
        after_outputs(api, show_id, reply)
    } else {
        // the answer to a press waits for no edit
        Box::pin(std::future::ready(reply))
    }
}

/// The answer `reply` to an edit, once the devices follow the outputs of the show ([`follow`]).
fn after_outputs(
    api: &Arc<Api>,
    show_id: u32,
    reply: Result<Reply<'static>, Refusal>,
) -> Rest<Result<Reply<'static>, Refusal>> {
    let api = Arc::clone(api);
    Box::pin(async move {
        if reply.is_err() || follow::outputs(&api, show_id).await {
            reply
        } else {
            Ok(Reply::Stopping)
        }
    })
}

/// Admits `command`, which is no edit, as [`send`] does. Gives with it the number of the last
/// command that it queued ([`Sender::sent`]), `None` when it queued none. `None` in place of both
/// when the engine stops first.
async fn press(
    api: &Api,
    (command, step): (Command, Option<u32>),
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Option<Result<(Begun, Option<u64>), Refusal>> {
    if matches!(command, Command::StopAll) {
        api.place.send_if_modified(controller::Place::end_tests);
    }
    let shelf = Arc::clone(&api.shelf.borrow());
    // These controls belong to the desk. A release after Open still ends the hold.
    let desk = matches!(
        command,
        Command::Blackout { .. } | Command::SetMaster { .. }
    );
    let values = matches!(command.kind(), Kind::Hold | Kind::Release)
        && !matches!(command, Command::ReleaseAll | Command::EditCue { .. })
        || matches!(
            command,
            Command::SetChannel { .. } | Command::ReleaseChannel { .. } | Command::ReleaseChannels
        );
    let is_fader = matches!(command, Command::SetFader { .. });
    api.pressing(arrived, (!desk).then_some(show_id), |sender| {
        let before = sender.sent();
        let aim = functions::aim_of(&command, sender.show().things());
        let begun = if values {
            sender.values_by(hand, step, |sender| {
                sender.begin_as(hand, command, shelf.fixtures())
            })
        } else {
            sender.begin_part(hand, step, command, shelf.fixtures())
        };
        let begun = api.begun(begun)?;
        // a fader that only changes the level of its cue stack is no start
        if let Some(stack) = aim.filter(|_| !is_fader || matches!(begun, Begun::Started { .. })) {
            (api.place).send_if_modified(|place| place.go_on(show_id, stack));
        }
        let sent = sender.sent();
        Ok((begun, (sent != before).then_some(sent)))
    })
    .await
}

/// The engine takes `act` of `hand` on the selection of the turn of the act. Its stores are one edit
/// in the step of Undo with the number `step`: all of them, or none when one is refused.
async fn program(
    api: &Arc<Api>,
    (act, step): (&Act, Option<u32>),
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Result<Reply<'static>, Refusal> {
    let kind = act.kind();
    if !is_edit(kind) {
        let change = |programmer: &Programmer, sender: &Sender| programmer.act(act, sender);
        return match hold(api, change, (hand, step), show_id, arrived).await {
            Some(taken) => {
                let taken = taken?;
                api.program(|programmer, _| programmer.changed(Vec::new()));
                Ok(match taken.change {
                    Change::Aimed { far, .. } => Reply::Aimed { far },
                    Change::Values(_) | Change::Moved(..) | Change::Commands(_) => Reply::Accepted,
                })
            }
            None => Ok(Reply::Stopping),
        };
    }
    let saw = api.patch.borrow().clone();
    let stores = {
        let turn = api.turn(Turn::Press).await;
        if turn.publisher.show_id != show_id {
            return Err(Refusal::Stale);
        }
        let programmer = Arc::clone(api.place.borrow().programmer());
        let sender = &turn.publisher.sender;
        programmer.act(act, sender)?
    };
    let edits = Edits {
        commands: &stores.commands(),
        step,
        saw,
    };
    let shelf = Arc::clone(&api.shelf.borrow());
    let stored = boxed(|| edit(api, edits, &shelf, hand, show_id, arrived)).await;
    match stored {
        Edited::Begun(_) => Ok(Reply::Accepted),
        Edited::Refused(reason) => Err(reason),
        Edited::Stopped => Ok(Reply::Stopping),
        Edited::Failed => Ok(failed(api, "an edit")),
    }
}

/// What the programmer took, and the number of the last command that it queued as [`press`] gives
/// it.
struct Taken {
    change: Change,
    sent: Option<u64>,
}

/// The programmer takes what `change` makes of the selection and of the values that it holds, in one
/// turn: so 2 fast hands lose no value, and all targets have it in one frame. The next press on a
/// fixture then starts a new selection. The first refusal when no target takes a value, or when a
/// command is refused, and then the selection stays.
async fn hold(
    api: &Api,
    change: impl FnOnce(&Programmer, &Sender) -> Result<Change, Refusal>,
    (hand, step): (Hand, Option<u32>),
    show_id: u32,
    arrived: Arrived,
) -> Option<Result<Taken, Refusal>> {
    let shelf = Arc::clone(&api.shelf.borrow());
    api.pressing(arrived, Some(show_id), |sender| {
        let before = sender.sent();
        let programmer = Arc::clone(api.place.borrow().programmer());
        let change = change(&programmer, sender)?;
        let begin = |sender: &mut Sender, commands: &[Command]| {
            commands.iter().try_for_each(|command| {
                (sender.begin_as(hand, command.clone(), shelf.fixtures())).map(drop)
            })
        };
        sender.values_by(hand, step, |sender| match &change {
            Change::Values(values) => sender.hold(values),
            Change::Aimed { values, lines, .. } => {
                sender.hold(values)?;
                begin(sender, lines)
            }
            Change::Moved(part, values) => sender.hold_moved(values, Some(*part)),
            Change::Commands(commands) => begin(sender, commands),
        })?;
        api.program(|programmer, _| programmer.applied());
        let sent = sender.sent();
        Ok(Taken {
            change,
            sent: (sent != before).then_some(sent),
        })
    })
    .await
}

/// What sending a command came to, before its reply.
enum Edited {
    Begun(Box<Begun>),
    Refused(Refusal),
    /// The engine stopped first: nothing changed.
    Stopped,
    /// The work panicked. The picture says what is live.
    Failed,
}

impl Edited {
    fn from_result(result: Result<Begun, Refusal>) -> Self {
        match result {
            Ok(begun) => Self::Begun(Box::new(begun)),
            Err(reason) => Self::Refused(reason),
        }
    }
}

/// `Failed`, told on the process's error output, or `Stopping` once the engine stops:
/// then a cancelled task is no fault.
fn failed(api: &Api, work: &str) -> Reply<'static> {
    if !api.running() {
        return Reply::Stopping;
    }
    eprintln!("{}", report_line::failed(work));
    Reply::Failed
}

/// What [`edit`] changes: one command, or the stores of Update, which are one change.
struct Edits<'a> {
    commands: &'a [Command],
    /// The step of Undo that the change is a part of.
    step: Option<u32>,
    /// The show that the operator saw at the press: a cue is the one at its place there.
    saw: show::Kept,
}

/// Prepares `edits` on the blocking pool and admits them, again while another
/// change replaced their base, [`PREPARES`] times at most. Load counts it from `arrived`.
async fn edit(
    api: &Api,
    Edits {
        commands,
        step,
        saw,
    }: Edits<'_>,
    shelf: &Arc<Shelf>,
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Edited {
    let mut begun = Edited::Refused(Refusal::Stale);
    // the song of the Song list that the command names
    let linked = if let [Command::LinkSong { song, .. }] = commands {
        api.songs.hash_at(*song)
    } else {
        None
    };
    // the open song and its Playhead at the press: a retry keeps them
    let mut open_song = None;
    let mut playhead = None;
    let in_song = matches!(
        commands,
        [Command::LabelPlayhead { .. } | Command::EditSongCues { .. }]
    );
    // Only these wait for the Playhead: a change of many cues does not take a frame for each one.
    let at_playhead = matches!(
        commands,
        [Command::LabelPlayhead { .. }
            | Command::EditSongCues {
                edit: SongCueEdit::Add { at: None, .. }
            }]
    );
    // the patch that the edit changed
    let mut before = None;
    for _ in 0..PREPARES {
        let (base, song, sent) = {
            let front = api.turn(Turn::Edit).await;
            #[cfg(feature = "test-support")]
            for command in commands {
                held_turn(api, command).await;
            }
            if !api.running() {
                return Edited::Stopped;
            }
            // A retry may rebase within a show, never onto a different show.
            if front.publisher.show_id != show_id {
                return Edited::Refused(Refusal::Stale);
            }
            let sender = &front.publisher.sender;
            // Nor onto the song that opened after the press.
            let song = sender.song();
            if in_song && song != *open_song.get_or_insert(song) {
                return Edited::Refused(Refusal::Stale);
            }
            before = Some(sender.patch());
            let base = sender.base().linking(linked).seen_as(saw.show());
            (base, song, sender.sent())
        };
        if at_playhead && playhead.is_none() {
            let Some((opened, at)) = playhead_after(api, sent).await else {
                return Edited::Stopped;
            };
            if opened != song {
                return Edited::Refused(Refusal::Stale);
            }
            playhead = Some(at);
        }
        let base = match playhead {
            Some(playhead) => base.at_playhead(playhead),
            None => base,
        };
        let shelf = Arc::clone(shelf);
        #[cfg(feature = "test-support")]
        commands.iter().for_each(handed);
        let commands = commands.to_vec();
        let prepare = move |base: &Base| match &*commands {
            [command] => base.prepare(command.clone(), shelf.fixtures()),
            stores => base.prepare_stores(stores),
        };
        let by = (hand, step);
        begun = admit(api, base, by, arrived, show_id, prepare).await;
        if !matches!(begun, Edited::Refused(Refusal::Stale)) {
            break;
        }
    }
    if let (Edited::Begun(_), Some(before)) = (&begun, before) {
        api.program(|programmer, patch| programmer.follow(&before, patch));
    }
    begun
}

/// Does the change that `prepare` makes on a base, as `by`, the hand and its step of Undo, again while
/// another change replaced this base, [`PREPARES`] times at most. The answer is the screen that it
/// stored, or the things that it made.
async fn change_show(
    api: &Api,
    prepare: impl Fn(&Base) -> Result<Prepared, Refusal> + Send + Sync + 'static,
    by: (Hand, Option<u32>),
    show_id: u32,
    arrived: Arrived,
) -> Result<Reply<'static>, Refusal> {
    let prepare = Arc::new(prepare);
    for _ in 0..PREPARES {
        let base = {
            let front = api.turn(Turn::Edit).await;
            if !api.running() {
                return Ok(Reply::Stopping);
            }
            if front.publisher.show_id != show_id {
                return Err(Refusal::Stale);
            }
            front.publisher.sender.base()
        };
        let prepare = Arc::clone(&prepare);
        let prepare = move |base: &Base| prepare(base);
        match admit(api, base, by, arrived, show_id, prepare).await {
            Edited::Begun(begun) => {
                return Ok(match *begun {
                    Begun::Screen(screen) => Reply::Screen { screen },
                    Begun::Made(made) => Reply::Made { made },
                    Begun::Queued
                    | Begun::Kept
                    | Begun::Patched { .. }
                    | Begun::Added(_)
                    | Begun::Copied { .. }
                    | Begun::Started { .. }
                    | Begun::Grabbed { .. }
                    | Begun::Opening(_) => Reply::Accepted,
                });
            }
            Edited::Refused(Refusal::Stale) => {}
            Edited::Refused(reason) => return Err(reason),
            Edited::Stopped => return Ok(Reply::Stopping),
            Edited::Failed => return Ok(failed(api, "an edit")),
        }
    }
    Err(Refusal::Stale)
}

/// Prepares an edit on `base` with `prepare`, on the blocking pool, and admits it for the hand and as
/// a part of its step of Undo. Load counts it from `arrived`. `Stale` when another change replaced the
/// base.
async fn admit(
    api: &Api,
    base: Base,
    (hand, step): (Hand, Option<u32>),
    arrived: Arrived,
    show_id: u32,
    prepare: impl FnOnce(&Base) -> Result<Prepared, Refusal> + Send + 'static,
) -> Edited {
    let prepared = tokio::task::spawn_blocking(move || Ok(prepare(&base)?.part_of(step))).await;
    if !api.running() {
        return Edited::Stopped;
    }
    match prepared {
        Ok(Ok(prepared)) => {
            let admitted = api
                .changing(Turn::Edit, Some(show_id), |sender| {
                    let begun = sender
                        .arrived(arrived, |sender| api.begun(sender.admit_as(hand, prepared)));
                    if begun.is_ok() {
                        sender.begin_openings();
                    }
                    begun
                })
                .await;
            admitted.map_or(Edited::Stopped, Edited::from_result)
        }
        Ok(Err(reason)) => Edited::Refused(reason),
        Err(_) => Edited::Failed,
    }
}

impl Api {
    /// Reaches the new file, admits the save at the front and waits for the show write.
    async fn save(
        self: Arc<Self>,
        destination: Result<show::Destination, SaveFailure>,
        show_id: u32,
    ) -> Reply<'static> {
        if let Ok(file) = &destination
            && let Some(path) = file.path()
        {
            let file = file.clone();
            let _ = self.with_file(path, move || file.reach()).await;
        }
        let reply = {
            let _turn = self.turn(Turn::Edit).await;
            if !self.running() {
                return Reply::Stopping;
            }
            match destination {
                Ok(file) => self.saves.queue(file, show_id, Arc::clone(&self)),
                Err(why) => return Reply::SaveFailed { why },
            }
        };
        match reply.await {
            Ok(Ok(())) => Reply::Accepted,
            Ok(Err(show::Trouble::Save(why))) => Reply::SaveFailed { why },
            Ok(Err(show::Trouble::Open(why))) => Reply::OpenFailed { why },
            Ok(Err(show::Trouble::Stale)) => Reply::Refused {
                reason: Refusal::Stale,
            },
            Ok(Err(show::Trouble::Stopping)) => Reply::Stopping,
            Err(_) => Reply::Failed,
        }
    }

    /// Does `work`, which reads the file or the folder `path`, on the blocking pool. `None` once the
    /// engine stops: a quit does not wait for a file that the operator only wanted to read.
    async fn with_file<T: Send + 'static>(
        &self,
        path: &Path,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Option<Result<T, JoinError>> {
        let mut life = self.life.subscribe();
        tokio::select! {
            _ = life.wait_for(|life| life.ending()) => None,
            done = self.file_waits.run(path, work) => Some(done),
        }
    }

    fn advance(&self, to: ServerLife) {
        self.life.send_if_modified(|life| {
            if *life >= to {
                return false;
            }
            *life = to;
            true
        });
    }

    /// Consult the tick directly. Any observer can wake shutdown and every socket.
    fn tick_failed(&self) -> bool {
        let failed = self.tick.failed();
        if failed {
            self.advance(ServerLife::TickFailed);
        }
        failed
    }

    fn running(&self) -> bool {
        !self.tick_failed() && !self.life.borrow().ending()
    }

    /// The newest picture that the engine gave: the reader takes it now, not at its next poll.
    /// Once the reader has ended, the last picture.
    async fn newest(&self) -> Arc<Picture> {
        let (done, looked) = oneshot::channel();
        if self.newest_asks.send(done).is_ok() {
            let _ = looked.await;
        }
        Arc::clone(&self.pictures.borrow())
    }

    /// A place for one connection, if [`place`] gives one. The check and the take are one
    /// step: two clients cannot both take the last place.
    fn take_place(self: &Arc<Self>, window: bool) -> Option<Place> {
        let taken = self
            .places
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |open| {
                place(open, window).then(|| open + 1)
            });
        taken.ok().map(|_| Place {
            api: Arc::clone(self),
            _connection: self.connections.subscribe(),
        })
    }

    /// Changes the front with `change`, and tells the reader the front as `change` left
    /// it, before another change: each moment is one the engine was in. A press that changes what the grabs hold is a
    /// moment of its own ([`Press`]): its held lights are up to one per light. The show file
    /// hears only of a change of the patch or the show: a refusal or a press saves
    /// nothing. `None` once the engine stops ([`Api::stopping`]): nothing changes then,
    /// so no change comes after the last save.
    async fn changing<T>(
        &self,
        kind: Turn,
        show_id: Option<u32>,
        change: impl FnOnce(&mut Sender) -> Result<T, Refusal>,
    ) -> Option<Result<T, Refusal>> {
        let mut turn = self.turn(kind).await;
        let asked = tokio::time::Instant::now();
        while !turn.publisher.sender.has_room()
            && self.clock.is_none()
            && self.running()
            && asked.elapsed() < ROOM_WAIT
        {
            drop(turn);
            tokio::time::sleep(Duration::from_millis(2)).await;
            turn = self.turn(kind).await;
        }
        if !self.running() {
            return None;
        }
        if show_id.is_some_and(|id| id != turn.publisher.show_id) {
            return Some(Err(Refusal::Stale));
        }
        let changed = self.publish(&mut turn.publisher, change);
        // In virtual time the change runs 1 engine frame, published before the reply.
        if let Some(clock) = &self.clock {
            clock.frame().await;
        }
        Some(changed)
    }

    /// [`Api::changing`] for a press that `arrived`: Load counts it from there.
    async fn pressing<T>(
        &self,
        arrived: Arrived,
        show_id: Option<u32>,
        press: impl FnOnce(&mut Sender) -> Result<T, Refusal>,
    ) -> Option<Result<T, Refusal>> {
        self.changing(Turn::Press, show_id, |sender| {
            sender.arrived(arrived, press)
        })
        .await
    }

    /// Changes what the show file keeps with `change`, which gives whether it did. The state of the
    /// file changes first, so no client sees the change while the file still counts as saved.
    fn change_kept(&self, change: impl FnOnce(&mut show::Kept) -> bool) {
        self.patch.send_if_modified(|kept| {
            let changed = change(kept);
            if changed {
                self.show.send_if_modified(|state| {
                    let before = std::mem::replace(state, state.changed());
                    *state != before
                });
            }
            changed
        });
    }

    /// Changes the front with `change` under a turn, and tells the reader the front as
    /// `change` left it, as [`Api::changing`] says. Runs no engine frame.
    fn publish<T>(&self, publisher: &mut Publisher, change: impl FnOnce(&mut Sender) -> T) -> T {
        let sender = &mut publisher.sender;
        let before = sender.project_for_snapshot();
        let says = |sender: &Sender| {
            let recorded = (sender.recorded(), sender.cue_only());
            (steps_of(sender), recorded, lit_of(sender))
        };
        let said = says(sender);
        let changed = change(sender);
        corrections::take(self, sender);
        self.tell_no_room(sender);
        let mut edited = false;
        self.change_kept(|kept| {
            edited = kept.edited_by(sender);
            kept.follow(sender)
        });
        let outputs = !before.same_outputs(&sender.project_for_snapshot());
        let holds = sender.grabs_revision() != publisher.grabs;
        if edited || outputs || holds || says(sender) != said {
            self.revise(publisher);
        } else {
            let sent = sender.sent();
            publisher.through.store(sent, Ordering::Release);
        }
        let done = publisher.sender.take_done();
        if !done.is_empty() {
            self.record_live.tell(Told::Done(done));
        }
        changed
    }

    /// The pictures say which song on a deck has no show for want of room, as `sender` has it.
    fn tell_no_room(&self, sender: &Sender) {
        let now = sender.no_room();
        self.no_room
            .send_if_modified(|last| std::mem::replace(last, now) != now);
    }

    /// Tell the reader which snapshot will contain this change.
    fn revise(&self, publisher: &mut Publisher) {
        let sender = &mut publisher.sender;
        sender.revise();
        let moment = Moment::of(sender, publisher.show_id);
        publisher.through = Arc::clone(&moment.through);
        publisher.grabs = sender.grabs_revision();
        // The reader is gone only once the server stops.
        let _ = self.moments.send(moment);
    }

    /// A start of a cue stack takes Play again from the desk, in the turn of the start.
    fn begun(&self, begun: Result<Begun, Refusal>) -> Result<Begun, Refusal> {
        if let Ok(Begun::Started { .. }) = begun {
            self.offer.close();
        }
        begun
    }

    /// The show of a song that plays takes Play again from the desk too, in the turn of the press.
    fn song_begun(&self, sender: &mut Sender) {
        if sender.has_song_show() {
            self.offer.close();
        }
    }

    async fn show_base(&self) -> Result<engine::ShowBase, show::Trouble> {
        let mut turn = self.turn(Turn::Edit).await;
        if !self.running() {
            return Err(show::Trouble::Stopping);
        }
        Ok(turn.publisher.sender.show_base()?)
    }

    /// On the blocking worker, install a whole show in one turn. Never discard a concurrent edit.
    /// Give the writer the exact state at the switch, before the next edit can arrive.
    fn replace_show(
        &self,
        before: &show::Kept,
        next: engine::Replacement,
        songs: Arc<[show_file::Song]>,
        late_takes: Arc<[show_file::LateTake]>,
    ) -> Result<show::Kept, show::Trouble> {
        let runtime = tokio::runtime::Handle::current();
        let mut turn = runtime.block_on(self.turn(Turn::Edit));
        if !self.running() {
            return Err(show::Trouble::Stopping);
        }
        if !self.patch.borrow().same(before) {
            return Err(Refusal::Stale.into());
        }
        let publisher = &mut turn.publisher;
        let handoff = publisher.sender.publish_show(next)?;
        publisher.show_id = publisher.show_id.wrapping_add(1);
        self.tell_no_room(&publisher.sender);
        self.songs.replace(Arc::clone(&songs));
        self.offer.close();
        let saved = show::Kept::of_show(&publisher.sender, publisher.show_id, songs, late_takes);
        self.patch.send_replace(saved.clone());
        self.program(|_, _| Programmer::default());
        self.revise(publisher);
        // The show is committed. Never hold the publisher while an old output
        // finishes its last write: the operator must still control Blackout.
        drop(turn);
        handoff.wait();
        if let Some(clock) = &self.clock {
            runtime.block_on(clock.frame());
        }
        Ok(saved)
    }

    /// A turn at the front, of `kind`: an edit turn passes the gate first.
    async fn turn(&self, kind: Turn) -> FrontTurn<'_> {
        #[cfg(feature = "test-support")]
        let _waits = Waits::new(&self.turns_waiting);
        let gate = match kind {
            Turn::Press => None,
            Turn::Edit => Some(self.edits.lock().await),
        };
        let publisher = self.sender.lock().await;
        FrontTurn {
            publisher,
            _gate: gate,
        }
    }

    /// A new hand, for one connection.
    async fn hand(&self) -> Hand {
        self.turn(Turn::Press).await.publisher.sender.hand()
    }

    /// The programmer is what `next` makes of it and of the patch of now. An edit that comes at
    /// the same time follows with the new patch, so a fixture that is gone is never selected.
    fn program(&self, next: impl FnOnce(&Programmer, &Patch) -> Programmer) {
        self.place.send_if_modified(|place| {
            let next = next(place.programmer(), self.patch.borrow().patch());
            place.program(next)
        });
    }

    /// A press on a control or on a button of a page selects `press`.
    fn select(&self, press: Select) {
        let patch = self.patch.borrow();
        (self.place).send_modify(|place| place.select(press, patch.patch()));
    }

    /// `hand` draws the Visualizer as `drew` says. What it draws in the other way stays.
    fn visualizer_drew(&self, hand: Hand, VisualizerDrew { draws, rate }: VisualizerDrew) {
        self.visualizer.send_modify(|drawn| {
            match rate {
                Some(rate) => drawn.insert((hand, draws), rate),
                None => drawn.remove(&(hand, draws)),
            };
        });
    }

    /// `hand` is gone: what it holds goes in the next frame. Nothing once the engine
    /// stops. A let-go that changes nothing queues nothing, for example of a hand that
    /// holds no button and no Blackout: in virtual time it runs no engine frame.
    async fn let_go(&self, hand: Hand) {
        self.visualizer
            .send_modify(|drawn| drawn.retain(|(of, _), _| *of != hand));
        // never refused for room: its let-go kept a place in the queue
        let _ = self.at_front(|sender| sender.drop_hand(hand)).await;
    }

    /// Does `act` at the front in a turn of a press. In virtual time the engine frame of what it
    /// queued runs before the answer. `None` once the engine stops.
    async fn at_front<T>(&self, act: impl FnOnce(&mut Sender) -> T) -> Option<T> {
        let mut turn = self.turn(Turn::Press).await;
        if !self.running() {
            return None;
        }
        let queued = turn.publisher.sender.sent();
        let did = self.publish(&mut turn.publisher, act);
        if turn.publisher.sender.sent() != queued
            && let Some(clock) = &self.clock
        {
            clock.frame().await;
        }
        Some(did)
    }

    /// Stops the engine: under the front, so every change admitted before is one the
    /// last save has, and none is admitted after.
    async fn stopping(&self, end: ServerLife) {
        let front = self.turn(Turn::Press).await;
        front.publisher.sender.stop_outputs();
        if !self.tick_failed() {
            self.advance(end);
        }
    }
}

/// The audio input of `now` for the messages.
/// The fixtures of the patch that are no LED pixel fixtures, by id.
fn no_led(patch: &rig::Patch) -> Vec<u16> {
    (patch.fixtures().iter().map(|one| one.fixture))
        .filter(|&id| {
            patch
                .mode(id)
                .is_some_and(|mode| !rig::channels::is_led(mode))
        })
        .collect()
}

fn audio_input(now: &Picture) -> AudioInput<'_> {
    AudioInput {
        devices: &now.finds.input.devices,
        chosen: now.audio_input,
        state: now.finds.input.state,
        level: now.finds.input.level,
    }
}

/// The link to VirtualDJ of `now` for the messages. A deck has the place of its song in `songs`,
/// the Song list of the message.
fn virtualdj<'a>(now: &'a Picture, songs: &[show_file::Song]) -> wire::VirtualDj<'a> {
    wire::VirtualDj {
        report_period: now.report_period,
        port: now.finds.virtualdj_port,
        mixer: now.finds.mixer.as_deref().map(|mixer| wire::Mixer {
            crossfader: mixer.crossfader,
            decks: (1..)
                .zip(&mixer.decks)
                .map(|(number, each)| {
                    let song = now.finds.deck_songs.on_deck(each, songs);
                    let hash = hash_on(song, songs);
                    let no_room = (now.finds.no_room.into_iter().flatten())
                        .find(|(song, _)| Some(song) == hash)
                        .map(|(_, reason)| reason);
                    let show_level = (now.deck_levels.iter())
                        .find(|(deck, _)| *deck == number)
                        .map(|&(_, level)| level);
                    let no_cues = hash
                        .is_some_and(|hash| SongPlan::no_cues(&now.song_plans, &now.auto_dj, hash));
                    let of_song = (song_link(now, hash), no_cues, no_room, show_level);
                    deck(each, song, of_song)
                })
                .collect(),
        }),
    }
}

/// The audio hash of the song of `songs` that `on` names.
fn hash_on(on: Option<wire::OnDeck>, songs: &[show_file::Song]) -> Option<&[u8; 32]> {
    let Some(wire::OnDeck::InList { song }) = on else {
        return None;
    };
    Some(&songs.get(usize::try_from(song).ok()?)?.hash)
}

/// The Song link of the song with the audio hash `song`, `None` while it has none.
fn song_link<'a>(now: &'a Picture, song: Option<&[u8; 32]>) -> Option<&'a [u16]> {
    let rows = now.phase_rows.songs.get(song?)?;
    let whole = rows
        .iter()
        .find(|row| row.of == engine_core::SongScope::Whole)?;
    Some(whole.cue_stacks.as_slice()).filter(|show| !show.is_empty())
}

fn deck<'a>(
    deck: &'a beat_input::Deck,
    song: Option<wire::OnDeck>,
    (link, no_cues, no_room, show_level): (Option<&'a [u16]>, bool, Option<Refusal>, Option<u8>),
) -> wire::Deck<'a> {
    wire::Deck {
        song,
        no_cues,
        link,
        no_room,
        show_level,
        loaded: deck.loaded,
        playing: deck.playing,
        master: deck.master,
        title: deck.song.title.as_deref(),
        artist: deck.song.artist.as_deref(),
        length: deck.song.length,
        bpm: deck.bpm,
        elapsed: deck.elapsed,
        remains: deck.remains,
        beat: deck.beat,
    }
}

/// The whole picture. `made`, `songs` and `open`, the place of the open song, are what the
/// engine has now: a reply to `AddFolder` or `OpenSong` is in the next picture that
/// a client asks for, before the reader takes its next frame.
fn picture(
    now: &Picture,
    show: ShowFile,
    made: Option<Summary>,
    songs: &[show_file::Song],
    files: &show::Files,
) -> Option<String> {
    let [held, frame] = now.snapshot.rows();
    json(&Reply::Picture {
        state: Box::new(now.snapshot.performance().clone()),
        project: Box::new(
            now.project
                .clone()
                .with_kinds(|kind| now.adapters.by_number(kind)),
        ),
        library: now.finds.library,
        adapters: now.adapters.last(&now.finds.adapters),
        ddp: &now.finds.network.addresses(),
        devices: &now.devices,
        searching: now.finds.network.searching,
        audio_input: audio_input(now),
        virtualdj: virtualdj(now, songs),
        patch: &now.patch.fixtures(),
        no_led: &no_led(&now.patch),
        groups: &now.patch.groups(),
        group_properties: &now.patch.group_properties(),
        group_masters: &now
            .patch
            .group_masters(now.snapshot.performance().group_masters()),
        palettes: &now.patch.palettes(),
        position_palettes: &now.patch.position_palettes(),
        types: &now.patch.types(),
        cues: &now.cues,
        buttons: &now.buttons,
        controls: &now.controls,
        pages: &now.pages,
        locked: now.snapshot.performance().locked,
        steps: now.steps.clone(),
        lit: now.lit.clone(),
        recorded: now.recorded,
        cue_only: now.cue_only,
        priorities: &now.priorities,
        fade_outs: &now.fade_outs,
        solo_groups: &now.solo_groups,
        chase_orders: &now.chase_orders,
        timings: &now.timings,
        speeds: &now.speeds,
        time_units: &now.time_units,
        phase_stacks: phase_stacks_of(now),
        song_stacks: &now.song_stacks,
        playing_songs: &now.playing_songs,
        covered: &now.covered.stacks,
        overridden: &now.covered.overridden,
        colours: &now.colours,
        flashes: &now.flashes,
        default_fade_out: now.default_fade_out,
        layouts: &now.layouts,
        screens: now.screens.iter().collect(),
        room: &now.room,
        mappings: &now.mappings,
        waiting: &now.waiting,
        song_cues: &now.song_cues,
        song_phases: &now.song_phases,
        auto_dj: &now.auto_dj.shown,
        song_rules: now.song_rules.shown().collect(),
        songs: &songs::views(songs, &now.finds.facts),
        open_song: open_song_of(songs, now),
        song_that_plays: song_that_plays(songs, now),
        record_live: record_live_of(now, None),
        controller: now.finds.place.shown(now),
        session_log: &now.finds.session_log,
        musicky: &now.finds.facts.musicky,
        doctor: now.finds.doctor.as_deref(),
        programmer: (now.finds.place.programmer())
            .shown(&now.programmer_controls, &now.held_groups),
        show,
        lost_at_quit: lost_at_quit(show),
        show_id: now.show_id,
        show_name: files.name(now.show_id),
        show_folder: files.folder(now.show_id),
        recent_files: &files.recent,
        copies: files.copies(now.show_id),
        file_waits: now.finds.file_waits(),
        play_again: &now.finds.play_again(),
        universes: held.into_iter().map(wire::Row).collect(),
        frame: frame.into_iter().map(wire::Row).collect(),
        lights: &now.held.iter().collect::<Vec<_>>(),
        held_channels: &held_channels(&now.snapshot),
        record_option: now.snapshot.performance().record_option,
        load: Box::new(now.load(made)),
    })
}

/// Each subscriber tracks its frame deltas.
struct Subscription {
    /// The files that the client knows, of the show that it knows.
    files: Option<Arc<show::Files>>,
    last: Arc<Picture>,
    show: ShowFile,
}

impl Subscription {
    fn new(picture: Arc<Picture>, show: ShowFile, files: Arc<show::Files>) -> Self {
        Self {
            files: Some(files).filter(|files| files.show_id == picture.show_id),
            show,
            last: picture,
        }
    }

    /// What changed since the last message, for a message that goes out `at` this engine time.
    fn changed(
        &mut self,
        at: Duration,
        now: Arc<Picture>,
        show: ShowFile,
        files: Arc<show::Files>,
    ) -> Option<String> {
        let known = |known: &Arc<show::Files>| Arc::ptr_eq(known, &files);
        let new = files.show_id == now.show_id && !self.files.as_ref().is_some_and(known);
        if new {
            self.files = Some(Arc::clone(&files));
        }
        let last = std::mem::replace(&mut self.last, now);
        let previous = std::mem::replace(&mut self.show, show);
        if last.snapshot.frame() == self.last.snapshot.frame()
            && previous == show
            && !new
            && last.finds == self.last.finds
        {
            return None;
        }
        changed(at, &last, &self.last, show, new.then_some(&files))
    }
}

/// The things that a connection got last.
struct LastThings {
    show_id: u32,
    show: Arc<::show::Show>,
}

impl LastThings {
    fn of(picture: &Picture) -> Self {
        Self {
            show_id: picture.show_id,
            show: Arc::clone(&picture.things),
        }
    }

    /// The things that `now` has other: all of them for another show.
    fn changed(&mut self, now: &Picture) -> Option<String> {
        let last = std::mem::replace(self, Self::of(now));
        if last.show_id != self.show_id {
            return self.message(None);
        }
        // `==` of an `Arc` compares the pointers first
        (last.show != self.show).then(|| self.message(Some(&last.show)))?
    }

    /// What is other than in `last`, or all things.
    fn message(&self, last: Option<&::show::Show>) -> Option<String> {
        let (things, removed) = match last {
            Some(last) => self.show.changed_from(last),
            None => (self.show.things().collect(), Vec::new()),
        };
        let mut order = self.show.order();
        if last.is_some_and(|last| last.order() == order) {
            order.clear();
        }
        json(&Reply::Things {
            show_id: self.show_id,
            all: last.is_none(),
            things,
            order,
            removed,
        })
    }
}

/// The channels and lights that differ from this connection's last frame.
fn changed(
    at: Duration,
    last: &Picture,
    now: &Picture,
    show: ShowFile,
    files: Option<&show::Files>,
) -> Option<String> {
    let channels: Vec<ChannelLevel> = now.snapshot.channel_changes_since(&last.snapshot).collect();
    let lights = held_changes(&last.held, &now.held);
    let new = !Arc::ptr_eq(&last.patch, &now.patch);
    let fixtures: Option<Vec<Patched>> = new.then(|| now.patch.fixtures());
    let groups: Option<Vec<Grouped>> = new.then(|| now.patch.groups());
    let group_properties: Option<Vec<GroupProperties>> = new.then(|| now.patch.group_properties());
    let levels = now.snapshot.performance().group_masters();
    let group_masters: Option<Vec<GroupMaster>> = (new
        || last.snapshot.performance().group_masters() != levels)
        .then(|| now.patch.group_masters(levels));
    let palettes: Option<Vec<ColourPalette>> = new.then(|| now.patch.palettes());
    let position_palettes: Option<Vec<PositionPalette>> =
        new.then(|| now.patch.position_palettes());
    let types: Option<Vec<MadeType>> = new.then(|| now.patch.types());
    let new_show = !Weak::ptr_eq(&last.source, &now.source);
    let cues = new_show.then_some(now.cues.as_ref());
    let buttons = new_show.then_some(now.buttons.as_ref());
    let controls = new_show.then_some(now.controls.as_ref());
    let pages = new_show.then_some(now.pages.as_ref());
    let lock = now.snapshot.performance().locked;
    let locked = (last.snapshot.performance().locked != lock).then_some(lock);
    let option = now.snapshot.performance().record_option;
    let record_option = (last.snapshot.performance().record_option != option).then_some(option);
    let priorities = new_show.then_some(now.priorities.as_ref());
    let fade_outs = new_show.then_some(now.fade_outs.as_ref());
    let solo_groups = new_show.then_some(now.solo_groups.as_ref());
    let chase_orders = new_show.then_some(now.chase_orders.as_ref());
    let timings = new_show.then_some(now.timings.as_ref());
    let speeds = new_show.then_some(now.speeds.as_ref());
    let time_units = new_show.then_some(now.time_units.as_ref());
    // also news when another song opens
    let phase_stacks = Some(phase_stacks_of(now)).filter(|stacks| *stacks != phase_stacks_of(last));
    let playing_songs =
        (last.playing_songs != now.playing_songs).then_some(now.playing_songs.as_slice());
    let song_stacks = (last.song_stacks != now.song_stacks).then_some(now.song_stacks.as_slice());
    let covered = (last.covered.stacks != now.covered.stacks).then_some(&*now.covered.stacks);
    let overridden =
        (last.covered.overridden != now.covered.overridden).then_some(&*now.covered.overridden);
    let colours = new_show.then_some(now.colours.as_ref());
    let flashes = new_show.then_some(now.flashes.as_ref());
    let default_fade_out = new_show.then_some(now.default_fade_out);
    let layouts = new_show.then_some(now.layouts.as_ref());
    let screens = if Arc::ptr_eq(&last.screens, &now.screens) {
        None
    } else {
        now.screens.since(&last.screens)
    };
    let mappings = new_show.then_some(now.mappings.as_ref());
    let waiting = (!Arc::ptr_eq(&last.waiting, &now.waiting) && last.waiting != now.waiting)
        .then_some(now.waiting.as_ref());
    // Most frames have the same list, so its content counts only when it was made again.
    let song_phases = (!Arc::ptr_eq(&last.song_phases, &now.song_phases)
        && last.song_phases != now.song_phases)
        .then_some(now.song_phases.as_ref());
    let auto_dj = (last.auto_dj.shown != now.auto_dj.shown).then_some(&*now.auto_dj.shown);
    // most frames have the same ones
    let changed_song_rules = if Arc::ptr_eq(&last.song_rules, &now.song_rules) {
        Some(Vec::new())
    } else {
        now.song_rules.changed_since(&last.song_rules)
    };
    let song_rules = (changed_song_rules.is_none()).then(|| now.song_rules.shown().collect());
    let room = (!Arc::ptr_eq(&last.room, &now.room) && last.room != now.room).then_some(&*now.room);
    let song_cues = (!Arc::ptr_eq(&last.song_cues, &now.song_cues)
        && last.song_cues != now.song_cues)
        .then_some(now.song_cues.as_ref());
    let load = load_changed(last, now);
    let held_channels =
        (last.snapshot.holds() != now.snapshot.holds()).then(|| held_channels(&now.snapshot));
    let songs = (last.finds.songs != now.finds.songs
        || !last.finds.facts.same_songs(&now.finds.facts))
    .then(|| songs::views(&now.finds.songs.0, &now.finds.facts));
    let record_live = (!same_record_live(last, now)).then(|| record_live_of(now, Some(last)));
    let open_song = Some(open_song_of(&now.finds.songs.0, now))
        .filter(|open| *open != open_song_of(&last.finds.songs.0, last));
    let song_that_plays = Some(song_that_plays(&now.finds.songs.0, now))
        .filter(|plays| *plays != self::song_that_plays(&last.finds.songs.0, last));
    let play_again = (last.finds.offer != now.finds.offer).then(|| now.finds.play_again());
    let [_, frame] = now.snapshot.rows();
    json(&Reply::Changed {
        at: u64::try_from(at.as_nanos()).unwrap_or(u64::MAX),
        state: Box::new(now.snapshot.performance().without_plays()),
        plays: (now.snapshot.performance()).plays_since(last.snapshot.performance()),
        project: Box::new(
            now.project
                .clone()
                .with_kinds(|kind| now.adapters.by_number(kind)),
        ),
        library: now.finds.library,
        adapters: now.adapters.last(&now.finds.adapters),
        ddp: &now.finds.network.addresses(),
        devices: (last.devices != now.devices).then_some(&*now.devices),
        searching: now.finds.network.searching,
        audio_input: audio_input(now),
        virtualdj: Some(virtualdj(now, &now.finds.songs.0))
            .filter(|virtualdj| *virtualdj != self::virtualdj(last, &last.finds.songs.0)),
        patch: fixtures.as_deref(),
        no_led: new.then(|| no_led(&now.patch)).as_deref(),
        groups: groups.as_deref(),
        group_properties: group_properties.as_deref(),
        group_masters: group_masters.as_deref(),
        palettes: palettes.as_deref(),
        position_palettes: position_palettes.as_deref(),
        types: types.as_deref(),
        cues,
        buttons,
        controls,
        pages,
        locked,
        steps: (last.steps != now.steps).then(|| now.steps.clone()),
        lit: (last.lit != now.lit).then(|| now.lit.clone()),
        recorded: (last.recorded != now.recorded).then_some(now.recorded),
        cue_only: (last.cue_only != now.cue_only).then_some(now.cue_only),
        controller_input: last.finds.place.inputs() != now.finds.place.inputs(),
        priorities,
        fade_outs,
        solo_groups,
        chase_orders,
        timings,
        speeds,
        time_units,
        phase_stacks,
        song_stacks,
        playing_songs,
        covered,
        overridden,
        colours,
        flashes,
        default_fade_out,
        layouts,
        screens,
        room,
        mappings,
        waiting,
        song_cues,
        song_phases,
        auto_dj,
        song_rules,
        changed_song_rules: changed_song_rules.unwrap_or_default(),
        songs: songs.as_deref(),
        open_song,
        song_that_plays,
        record_live,
        controller: (last.finds.place.shown(last) != now.finds.place.shown(now))
            .then(|| now.finds.place.shown(now)),
        session_log: (last.finds.session_log != now.finds.session_log)
            .then_some(&*now.finds.session_log),
        musicky: (last.finds.facts.musicky != now.finds.facts.musicky)
            .then_some(&*now.finds.facts.musicky),
        doctor: (now.finds.doctor.as_deref()).filter(|_| last.finds.doctor != now.finds.doctor),
        programmer: (last.finds.place.programmer() != now.finds.place.programmer()
            || last.programmer_controls != now.programmer_controls
            || last.held_groups != now.held_groups)
            .then(|| {
                (now.finds.place.programmer()).shown(&now.programmer_controls, &now.held_groups)
            }),
        show,
        lost_at_quit: lost_at_quit(show),
        show_id: now.show_id,
        show_name: files.and_then(|files| files.name(now.show_id)),
        show_folder: files.and_then(|files| files.folder(now.show_id)),
        recent_files: files.map(|files| files.recent.as_ref()),
        copies: files.and_then(|files| files.copies(now.show_id)),
        file_waits: (last.finds.file_waits != now.finds.file_waits).then(|| now.finds.file_waits()),
        play_again: play_again.as_deref(),
        channels: &channels,
        frame: frame.into_iter().map(wire::Row).collect(),
        lights: &lights,
        held_channels: held_channels.as_deref(),
        record_option,
        load,
    })
}

/// The raw channels that `snapshot` holds: channels one after the other in a universe are one
/// run.
fn held_channels(snapshot: &Snapshot) -> Vec<HeldChannels> {
    let mut runs: Vec<HeldChannels> = Vec::new();
    for (universe, set) in (1..).zip(snapshot.holds()) {
        for address in set.addresses().filter_map(|at| u16::try_from(at + 1).ok()) {
            match runs.last_mut() {
                Some(run) if run.universe == universe && run.address + run.count == address => {
                    run.count += 1;
                }
                _ => runs.push(HeldChannels {
                    universe,
                    address,
                    count: 1,
                }),
            }
        }
    }
    runs
}

/// The load that `now` reports, when it differs from the load of `last`.
fn load_changed(last: &Picture, now: &Picture) -> Option<Box<Load>> {
    let load = now.load(now.finds.load);
    (last.load(last.finds.load) != load).then(|| Box::new(load))
}

/// The lights whose holds differ between `last` and `now`, both in light order: a light
/// no longer held as one holding nothing.
fn held_changes(last: &HeldLights, now: &HeldLights) -> Vec<HeldLight> {
    let free = |light| HeldLight {
        light,
        intensity: None,
        colour: None,
        position: None,
        controls: Controls::NONE,
        gobos: [false; engine_core::Wheel::COUNT],
    };
    let (mut last, mut now) = (last.iter().peekable(), now.iter().peekable());
    let mut changes = Vec::new();
    loop {
        let Some(light) = [last.peek(), now.peek()]
            .into_iter()
            .flatten()
            .map(|held| held.light)
            .min()
        else {
            return changes;
        };
        let was = last.next_if(|held| held.light == light);
        let is = now.next_if(|held| held.light == light);
        if was != is {
            changes.push(is.unwrap_or(free(light)));
        }
    }
}

/// A reply is plain numbers and names: this does not fail.
fn json(reply: &Reply) -> Option<String> {
    serde_json::to_string(reply).ok()
}
