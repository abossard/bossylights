//! The engine API on one WebSocket. What the messages are: `wire::Request` and
//! `wire::Reply`. This file moves them, and holds these policies:
//!
//! | Policy | Where |
//! |---|---|
//! | revision history: each change keeps its moment until a snapshot passes it, paid in bytes before it: an edit with its plans, a hold press with one revision. One revision stays kept for a release | `Moment`, `REVISION_BYTES`, `Api::history`, `Api::spare`, `Press` |
//! | an edit prepared on a base another change replaced is prepared again | `PREPARES` |
//! | an output edit waits for the old route to finish | `CUTOVER_WAIT` |
//! | an edit turn passes one gate before the front: a press waits for at most one edit turn | `Api::turn`, `Api::edits` |
//! | health goes to a subscriber at most once per 500 ms of engine time | `HealthPacing` |
//! | at most 64 connections are open; the last place is kept for an app window | `PLACES`, `place`, `Place` |
//! | at a `Stop`, `serve` waits at most 1 s for the HTTP connections that did not upgrade; after a failed tick it does not wait | `end` |
//! | at a `Stop`, each WebSocket reply has its own 1 s wait, and close gets one try | `end`, `drain` |
//!
//! | Route | What |
//! |---|---|
//! | `GET /health` | `ok` while the engine runs |
//! | `GET /version` | the API version, as text: a client checks it before it talks |
//! | `GET /api` | WebSocket: `Send`, `Query`, `Subscribe`, `Stop`, `Search`, `Fixture`, `Failures` in, JSON replies out |
//!
//! The engine listens on `127.0.0.1` only: no other machine reaches it.
//! The plain routes allow any origin, so a web page can read them: they change nothing.
//! The WebSocket commands the lights, so only the pages in `WINDOWS` and `UI` may open it,
//! and clients that are no web page (they send no `Origin`). Any other page gets 403.

#![forbid(unsafe_code)]

mod controls;
mod end;
mod health;
mod library;
mod report_line;
pub mod show;

use axum::Router;
use axum::extract::State;
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade, close_code};
use axum::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use engine::{
    Begun, ChannelLevel, Command, Engine, Grouped, Hand, Looks, Patch, Patched, Project,
    ProjectOutput, ProjectView, Refusal, SavedLook, Sender, Snapshot, TickStatus,
};
use engine_core::{HeldLight, Kind, ShowFile, Text};
use library::Shelf;
use std::collections::VecDeque;
use std::future::poll_fn;
use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::num::{NonZeroU16, NonZeroU64};
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::task::Poll;
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio::sync::{Mutex, MutexGuard, OwnedSemaphorePermit, Semaphore, mpsc, oneshot, watch};
use tokio::task::JoinHandle;
use tokio::time::MissedTickBehavior;
use wire::{API_VERSION, Library, OutputRow, Reply, Request, SaveFailure};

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
pub async fn serve(
    listener: TcpListener,
    engine: Engine,
    sender: Sender,
    fixtures: Option<PathBuf>,
    show: Option<show::Source>,
) -> io::Result<Engine> {
    run(
        listener,
        engine,
        sender,
        fixtures,
        show,
        end::HTTP_WAIT,
        end::REPLY_WAIT,
    )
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
    run(
        listener, engine, sender, fixtures, show, http_wait, reply_wait,
    )
    .await
}

async fn run(
    listener: impl axum::serve::Listener<Addr = SocketAddr>,
    mut engine: Engine,
    mut sender: Sender,
    fixtures: Option<PathBuf>,
    show: Option<show::Source>,
    http_wait: Duration,
    reply_wait: Duration,
) -> io::Result<Engine> {
    local_only(listener.local_addr()?)
        .map_err(|problem| io::Error::new(io::ErrorKind::InvalidInput, problem))?;
    let (life, mut stopped) = watch::channel(ServerLife::Running);
    let (save_last, keeper_stop) = watch::channel(false);
    let shelf = library::start(fixtures);
    let (show, locator) = show.map_or((None, None), |source| {
        let (named, locator) = source.start();
        (Some(named.map(show::startup_path)), locator)
    });
    let opened = match &show {
        None => ShowFile::None,
        Some(Ok(path)) => match show::open(path, &mut sender) {
            Ok(opened) => opened,
            // Nothing stops the outputs before the API serves (plan #507, row O13).
            Err(show::Stopping) => {
                drop(tokio::task::spawn_blocking(move || drop((sender, engine))));
                return Err(io::Error::other(
                    "the outputs stopped while the show opened",
                ));
            }
        },
        Some(Err(why)) => ShowFile::LeftAlone { why: *why },
    };
    if !opened.saves() {
        sender.keep_show_in(show_file::LIMIT);
    }
    let (kept, shown) = watch::channel(opened);
    let (moments, taken) = mpsc::unbounded_channel();
    let saved = show::Kept::of(&sender);
    let (patch, _) = watch::channel(saved.clone());
    let (saves, keeper) = show::keep(
        show.and_then(Result::ok).filter(|_| opened.saves()),
        locator,
        saved,
        patch.subscribe(),
        kept,
        keeper_stop,
    );
    let mut health = health::Reader::new(engine.readings());
    let first = Moment::of(&sender);
    // A snapshot of a wake after every command queued so far: taken under `first`.
    let requested_at = Instant::now();
    let snapshot = match engine.fresh() {
        Ok(snapshot) => snapshot,
        Err(_) => return Err(failed_engine(engine, sender)),
    };
    health.observe(|output, sample| snapshot.health_sample(output, sample));
    let published = health.publish();
    let picture = Picture::of(snapshot.clone(), requested_at, &first, &shelf, published);
    let through = Arc::clone(&first.through);
    let grabs = sender.grabs_revision();
    let front = Front {
        shelf: shelf.clone(),
        moments: taken,
        kept: VecDeque::from([first]),
    };
    let (painted, pictures) = watch::channel(Arc::new(picture));
    let (history, spare) = history();
    let api = Arc::new(Api {
        moments,
        patch,
        saves,
        show: shown,
        sender: Mutex::new(Publisher {
            sender,
            through,
            grabs,
        }),
        edits: Mutex::new(()),
        #[cfg(test)]
        turns: std::sync::Mutex::default(),
        history,
        spare,
        tick: engine.tick_status(),
        life,
        reply_wait,
        connections: watch::channel(()).0,
        places: AtomicU16::new(0),
        pictures,
        shelf,
        test_page: test_page(),
    });
    let keeper = tokio::spawn(keeper);
    let (finish_reader, finished) = oneshot::channel();
    let reader = tokio::spawn(read(
        engine,
        front,
        health,
        painted,
        Arc::clone(&api),
        finished,
    ));
    let any = || [(ACCESS_CONTROL_ALLOW_ORIGIN, "*")];
    let routes = Router::new()
        .route("/health", get(health_status))
        .route(
            "/version",
            get(move || async move { (any(), API_VERSION.to_string()) }),
        )
        .route("/api", get(connect))
        .with_state(Arc::clone(&api));
    let axum = axum::serve(listener, routes).with_graceful_shutdown(async move {
        let _ = stopped.wait_for(|life| life.ending()).await;
    });
    let served = end::served(axum.into_future(), api.life.subscribe(), http_wait).await;
    api.stopping().await;
    // stopping() crossed the publisher lock: even an edit racing the unwind has now
    // given its admitted patch to the keeper. No later admission can change it.
    save_last.send_replace(true);
    // Axum runs upgraded sockets in detached tasks. The reader must still observe a
    // failure that cancels their clean Stop drains, including a blocked socket write.
    api.connections.closed().await;
    let saved = keeper.await;
    let _ = finish_reader.send(());
    let engine = reader.await.map_err(io::Error::other)?;
    if api.tick_failed() {
        return Err(failed_engine(engine, api));
    }
    saved.map_err(io::Error::other)?;
    served.map(|()| engine)
}

/// The tick is gone. Joining its output cleanup can wait on a stuck driver. Give the
/// engine and its front to the blocking pool so the executable can report the failure
/// and exit. A normal Stop still returns the engine for its final report and joins.
fn failed_engine(engine: Engine, front: impl Send + 'static) -> io::Error {
    drop(tokio::task::spawn_blocking(move || drop((front, engine))));
    io::Error::other(engine::TickFailed)
}

/// The API state table in docs/engine.md. A failure supersedes a clean Stop.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum ServerLife {
    Running,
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
    /// The engine front; connections take turns ([`Api::turn`]). Nobody holds it while a
    /// device opens. The tick thread never sees this lock.
    sender: Mutex<Publisher>,
    /// The gate an edit turn passes before the front: at most one edit turn is past it, in
    /// progress or queued at the front.
    edits: Mutex<()>,
    /// Under `cfg(test)`, each turn at the front, in the order they were given.
    #[cfg(test)]
    turns: std::sync::Mutex<Vec<Turn>>,
    /// Capacity for revisions awaiting a snapshot, including compiled plans they pin.
    history: Arc<Semaphore>,
    /// One revision more, only for a release once `history` is full: what you touch
    /// stays yours until Release, even while the reader is stalled.
    spare: Arc<Semaphore>,
    /// The front after each change, in the order of the changes: the reader pairs each
    /// snapshot with the one it was taken under.
    moments: mpsc::UnboundedSender<Moment>,
    /// The front's patch and looks after the last command, for the show file.
    patch: watch::Sender<show::Kept>,
    saves: show::Saves,
    /// Disk state is live even between lighting frames. The keeper owns it.
    show: watch::Receiver<ShowFile>,
    /// The tick's own failure flag, read before admission and before answering a client.
    tick: TickStatus,
    life: watch::Sender<ServerLife>,
    /// Separate wait for each WebSocket reply once the server stops.
    reply_wait: Duration,
    /// One receiver per place ([`Place`]), held until its socket finishes or the handshake
    /// fails.
    connections: watch::Sender<()>,
    /// The connections that hold a place ([`PLACES`]).
    places: AtomicU16,
    /// The newest frame and its output health, shared by every connection.
    pictures: watch::Receiver<Arc<Picture>>,
    /// The fixture library, once it is read.
    shelf: watch::Receiver<Arc<Shelf>>,
}

/// A frame as every connection shows it: the engine's snapshot, and the library, the
/// project and patch as they were when the snapshot was taken.
struct Picture {
    snapshot: Snapshot,
    /// Host-clock lower bound on when the reader requested this snapshot.
    requested_at: Instant,
    health: health::View,
    library: Library,
    project: Project,
    patch: Arc<Patch>,
    looks: Arc<[SavedLook]>,
    /// Compare authored revisions for deltas without pinning their compiled plans.
    source: Weak<Looks>,
    /// What the grabs hold, in light order.
    held: Arc<[HeldLight]>,
}

impl Picture {
    fn of(
        snapshot: Snapshot,
        requested_at: Instant,
        moment: &Moment,
        shelf: &watch::Receiver<Arc<Shelf>>,
        health: health::View,
    ) -> Self {
        let project = moment.project.at(&snapshot);
        Self {
            snapshot,
            requested_at,
            health,
            library: shelf.borrow().library(),
            project,
            patch: Arc::clone(&moment.patch),
            looks: Arc::clone(moment.rows.get_or_init(|| moment.looks.all().into())),
            source: Arc::downgrade(&moment.looks),
            held: Arc::clone(&moment.held),
        }
    }
}

impl Picture {
    /// Each output's health row, with what follows its handoff: for its kind, over its
    /// patched channels, both as they were at this snapshot.
    fn health_rows(&self) -> Vec<OutputRow> {
        self.health
            .rows(|output| match self.project.output(output) {
                Some(ProjectOutput::Kind { kind, universes }) => {
                    (Some(kind), self.patch.patched_in(universes))
                }
                Some(ProjectOutput::Attached { .. }) | None => (None, None),
            })
    }
}

/// A revision covers every completed FIFO prefix from `sent` through `through`.
/// A performance command extends that range without retaining another project, unless
/// it changes what the grabs hold.
struct Moment {
    sent: u64,
    through: Arc<AtomicU64>,
    /// Pays for the preceding revision until the reader passes it.
    credit: Option<OwnedSemaphorePermit>,
    revision: u64,
    project: ProjectView,
    patch: Arc<Patch>,
    looks: Arc<Looks>,
    /// Materialize one plan-free copy for all pictures taken under this revision.
    rows: OnceLock<Arc<[SavedLook]>>,
    /// What the grabs hold, from the front's book.
    held: Arc<[HeldLight]>,
}

impl Moment {
    fn of(sender: &Sender) -> Self {
        Self {
            sent: sender.sent(),
            through: Arc::new(AtomicU64::new(sender.sent())),
            credit: None,
            revision: sender.revision(),
            project: sender.project_for_snapshot(),
            patch: sender.patch(),
            looks: sender.looks(),
            rows: OnceLock::new(),
            held: sender.held_lights().into(),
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
    // Every preceding revision has been dropped. Edits may use its bytes again.
    moment.credit = None;
    (moment.sent <= applied && applied <= moment.through.load(Ordering::Acquire)).then_some(moment)
}

/// What the front holds besides the engine, as the reader takes it into each picture.
struct Front {
    shelf: watch::Receiver<Arc<Shelf>>,
    /// The front's moments, as `send` makes them.
    moments: mpsc::UnboundedReceiver<Moment>,
    /// The moments a coming snapshot may be taken under, oldest first.
    kept: VecDeque<Moment>,
}

impl Front {
    /// `snapshot` with the project and the patch it was taken under. `None` when that
    /// moment is not known yet.
    fn picture(
        &mut self,
        snapshot: &Snapshot,
        requested_at: Instant,
        health: health::View,
    ) -> Option<Picture> {
        while let Ok(moment) = self.moments.try_recv() {
            self.kept.push_back(moment);
        }
        let moment = under(&mut self.kept, snapshot.applied(), snapshot.revision())?;
        Some(Picture::of(
            snapshot.clone(),
            requested_at,
            moment,
            &self.shelf,
            health,
        ))
    }
}

/// Poll twice a beat. Observe each frame once and publish the frame and health together
/// as soon as the matching project is available.
async fn read(
    mut engine: Engine,
    mut front: Front,
    mut health: health::Reader,
    painted: watch::Sender<Arc<Picture>>,
    api: Arc<Api>,
    mut finished: oneshot::Receiver<()>,
) -> Engine {
    let mut poll = tokio::time::interval(engine::BEAT / 2);
    poll.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut observed_frame = painted.borrow().snapshot.frame();
    let mut requested_at = painted.borrow().requested_at;
    let mut next_request = Instant::now();
    loop {
        tokio::select! {
            _ = &mut finished => return engine,
            _ = poll.tick() => {
                // After Stop this poll still wakes sockets if their drain loses the tick.
                if !api.running() {
                    continue;
                }
                let poll_started = Instant::now();
                let snapshot = engine.latest();
                let frame = snapshot.frame();
                // The front may need another poll to find this frame's project.
                if frame != observed_frame {
                    // latest takes the previous request's snapshot and asks for the next.
                    requested_at = std::mem::replace(&mut next_request, poll_started);
                    health.observe(|output, sample| snapshot.health_sample(output, sample));
                    observed_frame = frame;
                }
                let health = health.publish();
                let changed = {
                    let last = painted.borrow();
                    frame != last.snapshot.frame()
                        || health.revision() != last.health.revision()
                };
                if changed && let Some(picture) = front.picture(snapshot, requested_at, health) && api.running() {
                    painted.send_replace(Arc::new(picture));
                }
            }
        }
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

async fn health_status(State(api): State<Arc<Api>>) -> Response {
    let (code, message) = if api.running() {
        (StatusCode::OK, "ok")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "engine unavailable")
    };
    (code, [(ACCESS_CONTROL_ALLOW_ORIGIN, "*")], message).into_response()
}

async fn connect(
    headers: HeaderMap,
    socket: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    State(api): State<Arc<Api>>,
) -> Response {
    if !api.running() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let socket = match socket {
        Ok(socket) => socket,
        Err(error) => return error.into_response(),
    };
    if !admitted(headers.get_all(ORIGIN), api.test_page) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let socket = socket
        .max_message_size(MOST_MESSAGE)
        .max_frame_size(MOST_MESSAGE);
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
        talk(socket, api).await;
        drop(place);
    })
}

/// The most bytes of one message, and of one frame, that a connection reads (#550). Above
/// it the connection closes with 1009. The largest valid command fits: a Save as of the
/// longest path, each byte escaped as `\u0001` (6 bytes), 96 bytes around it.
const MOST_MESSAGE: usize = 1_048_576;
const _: () = assert!(6 * show::MOST_PATH_BYTES + 96 <= MOST_MESSAGE);

/// The reason of the close for a message above [`MOST_MESSAGE`]. A close frame holds 125
/// bytes, and the code takes 2 (RFC 6455 section 5.5).
const TOO_BIG: &str = "a message above 1048576 bytes";
const _: () = assert!(TOO_BIG.len() <= 123);

/// How many edits and saves of one connection may be on its worker, the running one
/// included. The next one is refused `TooManyEdits`. A press on the worker does not count.
const EDITS: u16 = 32;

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
    /// A request on the connection's worker, `edit` for an edit or a save. Its reply comes
    /// in order on the worker's results.
    Working { edit: bool },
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

/// The slots of one connection, in request order (the socket table in docs/engine.md).
struct Waiting {
    slots: VecDeque<Slot>,
    /// The `Slot::Working` in `slots`: this connection's requests on its worker.
    working: u16,
    /// The edits and saves in `working`.
    edits: u16,
}

impl Waiting {
    const fn new() -> Self {
        Self {
            slots: VecDeque::new(),
            working: 0,
            edits: 0,
        }
    }

    /// Whether a request read now is refused `TooManyWaiting`.
    fn full(&self) -> bool {
        self.slots.len() >= usize::from(SLOTS)
    }

    /// Whether one more edit or save may go to the worker.
    const fn room_for_an_edit(&self) -> bool {
        self.edits < EDITS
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
        if let Slot::Working { edit } = slot {
            self.working += 1;
            self.edits += u16::from(edit);
        }
        self.slots.push_back(slot);
    }

    /// The reply of the oldest request on the worker.
    fn answered(&mut self, reply: Option<String>) {
        if let Some(slot) = self
            .slots
            .iter_mut()
            .find(|slot| matches!(slot, Slot::Working { .. }))
        {
            if let Slot::Working { edit } = *slot {
                self.edits -= u16::from(edit);
            }
            *slot = Slot::ready(reply);
            self.working -= 1;
        }
    }

    /// What the first slot gives now. `answer` answers a request answered when its turn
    /// comes.
    fn next(&mut self, answer: impl FnOnce(Later) -> Option<String>) -> Next {
        match self.slots.pop_front() {
            Some(Slot::Ready { reply, times }) => Next::Reply(reply, times),
            Some(Slot::Later(later)) => Next::Reply(answer(later), NonZeroU64::MIN),
            Some(slot @ Slot::Working { .. }) => {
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

/// The socket table in docs/engine.md: while `SLOTS` wait (`full`) each message is refused,
/// `Stop` excepted while the engine runs. A calculation.
const fn on_message(full: bool, running: bool, heard: Heard) -> Read {
    match (full, heard) {
        (false, Heard::Stop | Heard::Text) => Read::Take,
        (false, Heard::Binary) => Read::NotACommand,
        (true, Heard::Stop) if running => Read::Take,
        (true, Heard::Stop | Heard::Text | Heard::Binary) => Read::TooManyWaiting,
    }
}

#[derive(Clone, Copy)]
enum Later {
    Query,
    Subscribe,
    Search { text: Text },
    Fixture { maker: Text, model: Text },
    Failures,
    Controls { fixture: u16 },
}

/// One connection: answers each request in order; once subscribed, sends what changed
/// with every new snapshot. Never waits on the tick thread, the tick thread never waits
/// on a client. A pending edit or device open never stops it reading: edits, and presses
/// behind them, go to the connection's worker, one after another; any other press runs at
/// once (the socket table in docs/engine.md, API).
async fn talk(socket: WebSocket, api: Arc<Api>) {
    let mut life = api.life.subscribe();
    tokio::select! {
        biased;
        _ = life.wait_for(|life| life.failed()) => {}
        () = serve_socket(socket, api) => {}
    }
}

async fn serve_socket(mut socket: WebSocket, api: Arc<Api>) {
    let hand = api.hand().await;
    let _holding = Holding {
        api: Arc::clone(&api),
        hand,
    };
    let mut pictures = api.pictures.clone();
    let mut shown = api.show.clone();
    // What a subscribed connection sent last.
    let mut subscription: Option<Subscription> = None;
    let mut stopped = api.life.subscribe();
    let (jobs, mut results) = worker(Arc::clone(&api), hand);
    let mut waiting = Waiting::new();
    loop {
        while let Next::Reply(reply, times) =
            waiting.next(|later| answer(&api, later, &mut pictures, &mut subscription))
        {
            if !deliver_times(&api, &mut socket, reply, times, &mut subscription).await {
                return; // this socket cannot finish its replies
            }
        }
        let health = subscription.as_mut().and_then(|sub| {
            let now = Arc::clone(&pictures.borrow());
            sub.health(&now)
        });
        if health.is_some() {
            if !deliver(&api, &mut socket, health, &mut subscription).await {
                return;
            }
            continue;
        }
        tokio::select! {
            () = async { let _ = stopped.wait_for(|life| life.ending()).await; } => {
                drain(&api, &mut socket, waiting, results, pictures, subscription).await;
                return;
            }
            message = socket.recv() => match message {
                Some(Ok(Message::Text(text))) => {
                    // only a full connection parses the text twice
                    let heard = if waiting.full() && stops(&text) { Heard::Stop } else { Heard::Text };
                    let slot = match on_message(waiting.full(), api.running(), heard) {
                        Read::Take => take(&api, &text, &jobs, hand, waiting.working > 0, waiting.room_for_an_edit()).await,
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
            Ok(()) = async {
                tokio::select! {
                    result = pictures.changed() => result,
                    result = shown.changed() => result,
                }
            }, if subscription.is_some() => {
                let now = Arc::clone(&pictures.borrow_and_update());
                let show = *shown.borrow_and_update();
                let changed = subscription.as_mut().and_then(|sub| sub.changed(now, show));
                if !deliver(&api, &mut socket, changed, &mut subscription).await {
                    return;
                }
            }
        }
    }
}

/// After Stop, finish the replies of the requests already read, in order.
async fn drain(
    api: &Api,
    socket: &mut impl SocketWrite,
    mut waiting: Waiting,
    mut results: mpsc::UnboundedReceiver<Option<String>>,
    mut pictures: watch::Receiver<Arc<Picture>>,
    mut subscription: Option<Subscription>,
) {
    loop {
        match waiting.next(|later| answer(api, later, &mut pictures, &mut subscription)) {
            Next::Reply(reply, times) => {
                if !deliver_times(api, socket, reply, times, &mut subscription).await {
                    return;
                }
            }
            Next::Edit => waiting.answered(results.recv().await.flatten()),
            Next::Empty => {
                close_once(socket, None).await;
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

/// Polls `future` one time, then drops it: its output if it was ready then. It never waits.
async fn once<F: Future>(future: F) -> Option<F::Output> {
    let mut future = std::pin::pin!(future);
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
    subscription: &mut Option<Subscription>,
) -> bool {
    for _ in 0..times.get() {
        if !deliver(api, socket, reply.clone(), subscription).await {
            return false;
        }
    }
    true
}

/// Sends `reply`, if any. `false` once a write fails or is cut.
async fn deliver(
    api: &Api,
    socket: &mut impl SocketWrite,
    reply: Option<String>,
    subscription: &mut Option<Subscription>,
) -> bool {
    if api.tick_failed() {
        return false;
    }
    let Some(reply) = reply else {
        return true;
    };
    if !end::sent(
        socket.write(Message::text(reply)),
        &api.life,
        api.reply_wait,
    )
    .await
    {
        return false;
    }
    if let Some(sub) = subscription {
        sub.sent();
    }
    true
}

/// The requests of one socket on its worker share a FIFO. A save following an edit
/// includes it.
#[derive(Debug, PartialEq)]
#[expect(
    clippy::large_enum_variant,
    reason = "moves the existing command once into its worker queue"
)]
enum Job {
    Send(Command),
    // Invalid paths are discarded before queuing. The worker answers after checking Stop.
    Save(Result<show::Destination, SaveFailure>),
}

/// `job` on the worker, behind what is there. An edit or a save is refused while `EDITS`
/// wait there already (`room` is false).
fn queue(jobs: &mpsc::UnboundedSender<Job>, job: Job, room: bool) -> Slot {
    let edit = !matches!(&job, Job::Send(command) if !is_edit(command));
    if edit && !room {
        return refused(Refusal::TooManyEdits { most: EDITS });
    }
    match jobs.send(job) {
        Ok(()) => Slot::Working { edit },
        Err(_) => Slot::ready(json(&Reply::Stopping)),
    }
}

fn refused(reason: Refusal) -> Slot {
    Slot::ready(json(&Reply::Refused { reason }))
}

/// Under `test-support`, how many requests this process refused `TooManyWaiting`.
#[cfg(feature = "test-support")]
static TOO_MANY_WAITING: AtomicU64 = AtomicU64::new(0);

/// Under `test-support`: how many requests this process refused `TooManyWaiting`. A test
/// waits on it to know that a connection read them, instead of on time.
#[cfg(feature = "test-support")]
pub fn refused_too_many_waiting() -> u64 {
    TOO_MANY_WAITING.load(Ordering::Relaxed)
}

/// The slot of a request read while `SLOTS` wait.
fn too_many_waiting() -> Slot {
    #[cfg(feature = "test-support")]
    TOO_MANY_WAITING.fetch_add(1, Ordering::Relaxed);
    refused(Refusal::TooManyWaiting { most: SLOTS })
}

/// Whether `text` is the request `Stop`.
fn stops(text: &str) -> bool {
    matches!(serde_json::from_str::<Request>(text), Ok(Request::Stop))
}

/// The slot of one request of a connection. A press is admitted here, at once, unless a
/// request of this connection is on its worker (`behind`). Then it goes to the worker,
/// behind what is there, as every edit and save does: so it sees each request before it.
/// An edit or a save is refused unless there is `room`. Replies keep the order of the
/// requests. `Stop` stops the engine at once.
async fn take(
    api: &Arc<Api>,
    text: &str,
    jobs: &mpsc::UnboundedSender<Job>,
    hand: Hand,
    behind: bool,
    room: bool,
) -> Slot {
    if api.tick_failed() {
        return Slot::ready(None);
    }
    let Ok(request) = serde_json::from_str::<Request>(text) else {
        return refused(Refusal::NotACommand);
    };
    match request {
        Request::Send { command } if !behind && !is_edit(&command) => {
            Slot::ready(json(&replied(send(api, command, hand).await)))
        }
        Request::Send { command } => queue(jobs, Job::Send(command), room),
        Request::RetrySave => queue(jobs, Job::Save(Ok(show::Destination::Current)), room),
        Request::SaveShowAs { path } => {
            queue(jobs, Job::Save(show::Destination::try_from(path)), room)
        }
        Request::Stop => {
            api.stopping().await;
            Slot::ready(json(&Reply::Stopping))
        }
        Request::Query => Slot::Later(Later::Query),
        Request::Subscribe => Slot::Later(Later::Subscribe),
        Request::Search { text } => Slot::Later(Later::Search { text }),
        Request::Fixture { maker, model } => Slot::Later(Later::Fixture { maker, model }),
        Request::Failures => Slot::Later(Later::Failures),
        Request::Controls { fixture } => Slot::Later(Later::Controls { fixture }),
    }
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
    mpsc::UnboundedSender<Job>,
    mpsc::UnboundedReceiver<Option<String>>,
) {
    let (jobs, mut todo) = mpsc::unbounded_channel::<Job>();
    let (done, results) = mpsc::unbounded_channel();
    let (started, mut replies) = mpsc::unbounded_channel::<JoinHandle<Reply<'static>>>();
    let (sent, mut answered) = watch::channel(0_u64);
    tokio::spawn({
        let api = Arc::clone(&api);
        let done = done.clone();
        async move {
            let mut taken = 0;
            while let Some(job) = todo.recv().await {
                let press = matches!(&job, Job::Send(command) if !is_edit(command));
                if !press && answered.wait_for(|sent| *sent == taken).await.is_err() {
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
                        let rest: Rest<Reply<'static>> = match job {
                            Job::Send(command) => {
                                let rest = begin(&api, command, hand).await;
                                Box::pin(async move { replied(rest.await) })
                            }
                            Job::Save(target) => api.begin_save(target).await,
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
                Err(_) => failed(&api, "a command"),
            };
            if done.send(json(&reply)).is_err() {
                return;
            }
            sent.send_modify(|sent| *sent += 1);
        }
    });
    (jobs, results)
}

fn replied(sent: Result<Reply<'static>, Refusal>) -> Reply<'static> {
    sent.unwrap_or_else(|reason| Reply::Refused { reason })
}

/// The reply to a request answered when its turn comes.
fn answer(
    api: &Api,
    later: Later,
    pictures: &mut watch::Receiver<Arc<Picture>>,
    subscription: &mut Option<Subscription>,
) -> Option<String> {
    match later {
        Later::Query => {
            let now = Arc::clone(&pictures.borrow());
            let show = *api.show.borrow();
            picture(&now, show)
        }
        // The subscription starts as its picture goes out: no change comes before it.
        Later::Subscribe => {
            let now = Arc::clone(&pictures.borrow_and_update());
            let show = *api.show.borrow();
            let reply = picture(&now, show);
            *subscription = Some(Subscription::new(now, show));
            reply
        }
        Later::Search { text } => api.shelf.borrow().found(text.as_str()),
        Later::Fixture { maker, model } => {
            api.shelf.borrow().fixture(maker.as_str(), model.as_str())
        }
        Later::Failures => api.shelf.borrow().failures(),
        Later::Controls { fixture } => {
            let now = Arc::clone(&pictures.borrow());
            fixture_controls(
                &now.patch,
                fixture,
                now.snapshot.performance().rules.brightness,
            )
        }
    }
}

/// The answer to `Controls`: the patch and brightness rule of the same picture.
fn fixture_controls(
    patch: &engine::Patch,
    fixture: u16,
    brightness: engine_core::Brightness,
) -> Option<String> {
    let lowered = controls::lowered_fixture(patch, fixture, brightness);
    let cells = lowered.and_then(|(mode, lowered)| {
        let roles: Vec<_> = mode
            .channels
            .iter()
            .map(fixture_library::Channel::role)
            .collect();
        controls::cells(mode, &roles, &lowered)
            .map(|cells| {
                json(&Reply::Controls {
                    fixture,
                    cells: &cells,
                })
            })
            .ok_or(Refusal::PastTheEnd {
                channels: u16::try_from(mode.channels.len()).unwrap_or(u16::MAX),
            })
    });
    cells.unwrap_or_else(|reason| json(&Reply::Refused { reason }))
}

/// An edit is prepared off the front and may wait for a device: an engine edit or an
/// output change ([`Command::kind`]).
fn is_edit(command: &Command) -> bool {
    matches!(command.kind(), Kind::Edit | Kind::Output)
}

/// The only writer of the current revision's FIFO range.
struct Publisher {
    sender: Sender,
    through: Arc<AtomicU64>,
    /// The grabs' revision ([`Sender::grabs_revision`]) the current moment holds.
    grabs: u64,
}

/// Who takes a turn at the front (docs/engine.md, under the socket table). A press turn:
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

/// An output writer may wait for its previous route to finish. Other writers
/// keep using the front, including a performer sending a press to either run.
const CUTOVER_WAIT: Duration = Duration::from_secs(10);

/// Under `test-support`, removing the group of this name panics in its prepare.
#[cfg(feature = "test-support")]
pub const PANICS: &str = "panics in prepare";

/// Under `test-support`, the names of the looks whose edits were handed to the blocking
/// pool, in this process.
#[cfg(feature = "test-support")]
static HANDED: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

#[cfg(feature = "test-support")]
fn handed(command: &Command) {
    if let Command::PutStep { name, .. }
    | Command::PutPattern { name, .. }
    | Command::PutSequence { name, .. } = command
        && let Ok(mut names) = HANDED.lock()
    {
        names.push(name.as_str().to_owned());
    }
}

/// Under `test-support`: whether an edit of the look named `name` was handed to the
/// blocking pool. A test waits on it instead of on time.
#[cfg(feature = "test-support")]
pub fn handed_to_the_pool(name: &str) -> bool {
    HANDED
        .lock()
        .is_ok_and(|names| names.iter().any(|handed| handed == name))
}

/// Even an edit which shares all its plans needs a place in snapshot history.
const REVISION_BYTES: usize = engine::PLAN_BYTES.div_ceil(engine::QUEUE);

// One revision pays for a moment holding all lights: 16,384 x 14 bytes and the moment.
const _: () = assert!(
    size_of::<Moment>()
        + 2 * size_of::<usize>()
        + engine_core::MAX_LIGHTS as usize * size_of::<HeldLight>()
        <= REVISION_BYTES
);

/// History and its release spare, both free: `PLAN_BYTES` together, one revision of it
/// the spare.
fn history() -> (Arc<Semaphore>, Arc<Semaphore>) {
    (
        Arc::new(Semaphore::new(engine::PLAN_BYTES - REVISION_BYTES)),
        Arc::new(Semaphore::new(REVISION_BYTES)),
    )
}

/// What a press pays before it is admitted: a press that can change the held lights
/// keeps a moment with all of them (#312).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Press {
    /// Changes no hold: never a moment of its own.
    Free,
    /// Sets or changes a hold: one revision of `history`.
    Holds,
    /// Lets a hold go: one revision of `history`, else of `spare`.
    Releases,
}

impl Press {
    const fn of(command: &Command) -> Self {
        match command.kind() {
            Kind::Hold => Self::Holds,
            Kind::Release => Self::Releases,
            // An edit or an output change pays in `edit`.
            Kind::Edit | Kind::Output | Kind::Free => Self::Free,
        }
    }

    /// Its credit, taken before the press: `WorkLimit` when history has no room.
    fn credit(self, api: &Api) -> Result<Option<OwnedSemaphorePermit>, Refusal> {
        match self {
            Self::Free => Ok(None),
            Self::Holds => reserve(&api.history, REVISION_BYTES).map(Some),
            Self::Releases => reserve(&api.history, REVISION_BYTES)
                .or_else(|_| reserve(&api.spare, REVISION_BYTES))
                .map(Some),
        }
    }
}

fn reserve(history: &Arc<Semaphore>, bytes: usize) -> Result<OwnedSemaphorePermit, Refusal> {
    Arc::clone(history)
        .try_acquire_many_owned(u32::try_from(bytes).map_err(|_| Refusal::WorkLimit)?)
        .map_err(|_| Refusal::WorkLimit)
}

/// Sends `command` to the front, with the library as it is read so far. A press is
/// prepared and admitted under the front at once: no thread hop between it and the next
/// frame. An edit ([`engine::edits`]) is prepared on a thread of the blocking pool,
/// without the front (a patch measures its show file, a look compiles), and admitted
/// under it: every other client is answered meanwhile. So is a device it needs opened.
/// The answer when it is taken, `Stopping` when the engine stops first: nothing changed.
async fn send(api: &Arc<Api>, command: Command, hand: Hand) -> Result<Reply<'static>, Refusal> {
    begin(api, command, hand).await.await
}

/// The work of a request after its admission. Its end is the reply: the end of a device
/// open or of a show write.
type Rest<T> = Pin<Box<dyn Future<Output = T> + Send>>;

/// Admits `command` as [`send`] does. Then it gives the rest of its work.
async fn begin(
    api: &Arc<Api>,
    command: Command,
    hand: Hand,
) -> Rest<Result<Reply<'static>, Refusal>> {
    let shelf = Arc::clone(&api.shelf.borrow());
    let mut credit = None;
    let begun = if is_edit(&command) {
        edit(api, command, &shelf, &mut credit, hand).await
    } else {
        credit = match Press::of(&command).credit(api) {
            Ok(credit) => credit,
            Err(reason) => return Box::pin(std::future::ready(Err(reason))),
        };
        api.changing(Turn::Press, &mut credit, |sender| {
            sender.begin_as(hand, command, shelf.fixtures())
        })
        .await
        .map_or(Edited::Stopped, Edited::from_result)
    };
    let reply = match begun {
        Edited::Stopped => Ok(Reply::Stopping),
        Edited::Failed => Ok(failed(api, "an edit")),
        Edited::Begun(begun) => match *begun {
            Begun::Opening(opening) => {
                let opener = Arc::clone(api);
                let mut stopped = api.life.subscribe();
                // Keep the opener through the handoff. A busy blocking pool cannot
                // put another job between publication and delivery of the device.
                let worker = tokio::task::spawn_blocking(move || {
                    let opened = opening.open();
                    let publish = opener.changing(Turn::Edit, &mut credit, |sender| {
                        sender.publish_output(opened)
                    });
                    let Some(result) = tokio::runtime::Handle::current().block_on(publish) else {
                        return Ok(Reply::Stopping);
                    };
                    if let Some(handoff) = result?
                        && !handoff.wait()
                    {
                        return Ok(Reply::Stopping);
                    }
                    Ok(Reply::Accepted)
                });
                let api = Arc::clone(api);
                // T13 answers the writer while the opener still owns and drains
                // the old device. The worker finishes cleanup when the driver returns.
                return Box::pin(async move {
                    tokio::select! {
                        biased;
                        _ = stopped.wait_for(|life| life.ending()) => Ok(Reply::Stopping),
                        answer = worker => answer.unwrap_or_else(|_| Ok(failed(&api, "a device open"))),
                    }
                });
            }
            Begun::Queued => Ok(Reply::Accepted),
            Begun::Patched { fixture } => Ok(Reply::Patched { fixture }),
            Begun::Started { play } => Ok(Reply::Started { play }),
            Begun::Grabbed { grab } => Ok(Reply::Grabbed { grab }),
        },
        Edited::Refused(reason) => Err(reason),
    };
    Box::pin(std::future::ready(reply))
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

/// Prepares the edit `command` on the blocking pool and admits it, again while another
/// change replaced its base, [`PREPARES`] times at most.
async fn edit(
    api: &Api,
    command: Command,
    shelf: &Arc<Shelf>,
    opening_credit: &mut Option<OwnedSemaphorePermit>,
    hand: Hand,
) -> Edited {
    let mut begun = Edited::Refused(Refusal::Stale);
    let waiting_since = Instant::now();
    for _ in 0..PREPARES {
        // T12. Read the base and the state of this output under the same lock.
        // Refusal and stop can both end the wait while the engine clock is held.
        let base = loop {
            let front = api.turn(Turn::Edit).await;
            if !api.running() {
                return Edited::Stopped;
            }
            if !matches!(
                command,
                Command::SetOutput { output, .. } | Command::RemoveOutput { output }
                    if front.publisher.sender.cutover_pending(output)
            ) {
                break front.publisher.sender.base();
            }
            drop(front);
            if waiting_since.elapsed() >= CUTOVER_WAIT {
                return Edited::Refused(Refusal::Opening);
            }
            tokio::time::sleep(engine::BEAT).await;
        };
        // Bound in-flight edits too. A full history refuses before compiling.
        let mut credit = match reserve(&api.history, REVISION_BYTES) {
            Ok(credit) => credit,
            Err(reason) => return Edited::Refused(reason),
        };
        let shelf = Arc::clone(shelf);
        let history = Arc::clone(&api.history);
        #[cfg(feature = "test-support")]
        handed(&command);
        let prepared = tokio::task::spawn_blocking(move || {
            #[cfg(feature = "test-support")]
            if matches!(command, Command::RemoveGroup { name } if name.as_str() == PANICS) {
                panic!("a prepare that panics, for a test");
            }
            let prepared = base.prepare(command, shelf.fixtures())?;
            let extra = prepared
                .replaced_plan_bytes()
                .saturating_sub(credit.num_permits());
            if extra > 0 {
                credit.merge(reserve(&history, extra)?);
            }
            Ok((prepared, credit))
        })
        .await;
        if !api.running() {
            return Edited::Stopped;
        }
        begun = match prepared {
            Ok(Ok((prepared, credit))) => {
                let mut credit = Some(credit);
                let admitted = api
                    .changing(Turn::Edit, &mut credit, |sender| {
                        sender.admit_as(hand, prepared)
                    })
                    .await;
                if matches!(admitted, Some(Ok(Begun::Opening(_)))) {
                    // The pending open has no visible change yet. Keep its place
                    // in history until the device is ready and finish publishes it.
                    *opening_credit = credit;
                }
                admitted.map_or(Edited::Stopped, Edited::from_result)
            }
            Ok(Err(reason)) => Edited::Refused(reason),
            Err(_) => Edited::Failed,
        };
        if !matches!(begun, Edited::Refused(Refusal::Stale)) {
            break;
        }
    }
    begun
}

impl Api {
    /// Admits a save at the front. Then it gives the rest of its work: the show write.
    async fn begin_save(
        &self,
        destination: Result<show::Destination, SaveFailure>,
    ) -> Rest<Reply<'static>> {
        let reply = {
            let _turn = self.turn(Turn::Edit).await;
            if !self.running() {
                return Box::pin(std::future::ready(Reply::Stopping));
            }
            match destination {
                Ok(file) => self.saves.queue(file),
                Err(why) => return Box::pin(std::future::ready(Reply::SaveFailed { why })),
            }
        };
        Box::pin(async move {
            match reply.await {
                Ok(Ok(())) => Reply::Accepted,
                Ok(Err(why)) => Reply::SaveFailed { why },
                Err(_) => Reply::Failed,
            }
        })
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
    /// it, before another change: each moment is one the engine was in, paid by
    /// `credit` until a snapshot passes it. A press that changes what the grabs hold is a
    /// moment of its own ([`Press`]): its held lights are up to one per light. The show file
    /// hears only of a change of the patch or the looks: a refusal or a press saves
    /// nothing. `None` once the engine stops ([`Api::stopping`]): nothing changes then,
    /// so no change comes after the last save.
    async fn changing<T>(
        &self,
        kind: Turn,
        credit: &mut Option<OwnedSemaphorePermit>,
        change: impl FnOnce(&mut Sender) -> T,
    ) -> Option<T> {
        let mut turn = self.turn(kind).await;
        if !self.running() {
            return None;
        }
        let publisher = &mut *turn.publisher;
        let sender = &mut publisher.sender;
        let before = sender.project_for_snapshot();
        let changed = change(sender);
        let edited = self.patch.send_if_modified(|kept| kept.follow(sender));
        let outputs = !before.same_outputs(&sender.project_for_snapshot());
        let holds = sender.grabs_revision() != publisher.grabs;
        if edited || outputs || holds {
            sender.revise();
            let mut moment = Moment::of(sender);
            moment.credit = credit.take();
            debug_assert!(moment.credit.is_some(), "every moment is paid");
            publisher.through = Arc::clone(&moment.through);
            publisher.grabs = sender.grabs_revision();
            // The reader is gone only once the server stops.
            let _ = self.moments.send(moment);
        } else {
            let sent = sender.sent();
            publisher.through.store(sent, Ordering::Release);
        }
        Some(changed)
    }

    /// A turn at the front, of `kind`: an edit turn passes the gate first.
    async fn turn(&self, kind: Turn) -> FrontTurn<'_> {
        let gate = match kind {
            Turn::Press => None,
            Turn::Edit => Some(self.edits.lock().await),
        };
        let publisher = self.sender.lock().await;
        #[cfg(test)]
        if let Ok(mut turns) = self.turns.lock() {
            turns.push(kind);
        }
        FrontTurn {
            publisher,
            _gate: gate,
        }
    }

    /// A new hand, for one connection.
    async fn hand(&self) -> Hand {
        self.turn(Turn::Press).await.publisher.sender.hand()
    }

    /// `hand` is gone: what it holds goes in the next frame. Nothing once the engine
    /// stops.
    async fn let_go(&self, hand: Hand) {
        let mut credit = None;
        // never refused for room: its let-go kept a place in the queue
        let _ = self
            .changing(Turn::Press, &mut credit, |sender| sender.drop_hand(hand))
            .await;
    }

    /// Stops the engine: under the front, so every change admitted before is one the
    /// last save has, and none is admitted after.
    async fn stopping(&self) {
        let front = self.turn(Turn::Press).await;
        front.publisher.sender.stop_outputs();
        if !self.tick_failed() {
            self.advance(ServerLife::Stopping);
        }
    }
}

fn picture(now: &Picture, show: ShowFile) -> Option<String> {
    let rows = now.health_rows();
    json(&Reply::Picture {
        state: now.snapshot.performance(),
        health: health::health(&rows),
        project: now.project,
        library: now.library,
        patch: &now.patch.fixtures(),
        groups: &now.patch.groups(),
        looks: &now.looks,
        show,
        universes: now.snapshot.universes(),
        frame: now.snapshot.bytes(),
        lights: &now.held,
    })
}

/// Each subscriber tracks frame deltas and health deliveries independently.
struct Subscription {
    last: Arc<Picture>,
    show: ShowFile,
    revision: u64,
    cursor: u64,
    pacing: HealthPacing,
}

/// When a subscriber gets health (docs/engine.md, "at most once per 500 ms"). A
/// message may finish sending long after the wake it pictures; a snapshot requested
/// after the send gives an upper bound on the engine time of the send. The host clock
/// only orders sends and snapshot requests.
///
/// | Pacing \ event | a message went out | a picture requested after that send | a picture: health changed, 500 ms of engine time since |
/// |---|---|---|---|
/// | `Sending` | `AwaitingSample(send time)` | same | same |
/// | `AwaitingSample` | same | `Since(that picture's engine time)` | same |
/// | `Since` | same | same | send health, `Sending` |
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HealthPacing {
    Sending,
    AwaitingSample(Instant),
    Since(Duration),
}

#[derive(Clone, Copy, Debug)]
enum PacingEvent {
    /// Any message went out to the subscriber at `at` on the host clock.
    Sent { at: Instant },
    /// A new picture: when its snapshot was requested, its engine time, and whether its
    /// health differs from the last health this subscriber got.
    Picture {
        requested_at: Instant,
        now: Duration,
        changed: Changed,
    },
}

/// Whether a picture's health differs from the last one a subscriber got.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Changed {
    Yes,
    No,
}

/// Send the health now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct SendHealth;

impl HealthPacing {
    /// The table above, as one calculation.
    fn next(self, event: PacingEvent) -> (Self, Option<SendHealth>) {
        const MOST_OFTEN: Duration = Duration::from_millis(500);
        match (self, event) {
            (Self::Sending, PacingEvent::Sent { at }) => (Self::AwaitingSample(at), None),
            (
                Self::AwaitingSample(sent),
                PacingEvent::Picture {
                    requested_at, now, ..
                },
            ) if requested_at > sent => (Self::Since(now), None),
            (
                Self::Since(sent),
                PacingEvent::Picture {
                    now,
                    changed: Changed::Yes,
                    ..
                },
            ) if now.saturating_sub(sent) >= MOST_OFTEN => (Self::Sending, Some(SendHealth)),
            (Self::AwaitingSample(_) | Self::Since(_), PacingEvent::Sent { .. })
            | (
                Self::Sending | Self::AwaitingSample(_) | Self::Since(_),
                PacingEvent::Picture { .. },
            ) => (self, None),
        }
    }
}

impl Subscription {
    fn new(picture: Arc<Picture>, show: ShowFile) -> Self {
        Self {
            show,
            revision: picture.health.revision(),
            cursor: picture.health.end(),
            last: picture,
            pacing: HealthPacing::Sending,
        }
    }

    fn sent(&mut self) {
        self.pacing = self.pacing.next(PacingEvent::Sent { at: Instant::now() }).0;
    }

    fn health(&mut self, picture: &Picture) -> Option<String> {
        let view = &picture.health;
        let changed = if self.revision == view.revision() {
            Changed::No
        } else {
            Changed::Yes
        };
        let (pacing, send) = self.pacing.next(PacingEvent::Picture {
            requested_at: picture.requested_at,
            now: picture.snapshot.now(),
            changed,
        });
        self.pacing = pacing;
        send?;
        let (events, missed) = view.events_since(self.cursor);
        self.cursor = view.end();
        self.revision = view.revision();
        let rows = picture.health_rows();
        json(&Reply::Health {
            health: health::health(&rows),
            events: &events,
            missed,
        })
    }

    fn changed(&mut self, now: Arc<Picture>, show: ShowFile) -> Option<String> {
        let last = std::mem::replace(&mut self.last, now);
        let previous = std::mem::replace(&mut self.show, show);
        if last.snapshot.frame() == self.last.snapshot.frame() && previous == show {
            return None;
        }
        changed(&last, &self.last, show)
    }
}

/// The channels and lights that differ from this connection's last frame.
fn changed(last: &Picture, now: &Picture, show: ShowFile) -> Option<String> {
    let channels: Vec<ChannelLevel> = now.snapshot.channel_changes_since(&last.snapshot).collect();
    let lights = held_changes(&last.held, &now.held);
    let new = !Arc::ptr_eq(&last.patch, &now.patch);
    let fixtures: Option<Vec<Patched>> = new.then(|| now.patch.fixtures());
    let groups: Option<Vec<Grouped>> = new.then(|| now.patch.groups());
    let looks = (!Weak::ptr_eq(&last.source, &now.source)).then_some(now.looks.as_ref());
    json(&Reply::Changed {
        state: now.snapshot.performance(),
        project: now.project,
        library: now.library,
        patch: fixtures.as_deref(),
        groups: groups.as_deref(),
        looks,
        show,
        channels: &channels,
        frame: now.snapshot.bytes(),
        lights: &lights,
    })
}

/// The lights whose holds differ between `last` and `now`, both in light order: a light
/// no longer held as one holding nothing.
fn held_changes(last: &[HeldLight], now: &[HeldLight]) -> Vec<HeldLight> {
    let free = |light| HeldLight {
        light,
        intensity: None,
        colour: None,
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
            changes.push(is.copied().unwrap_or(free(light)));
        }
    }
}

/// A reply is plain numbers and names: this does not fail.
fn json(reply: &Reply) -> Option<String> {
    serde_json::to_string(reply).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The one try of plan #550 (row R4, M6): `once` gives the output of a future that is
    /// ready at its first poll, and `None` for every other, after that one poll.
    #[test]
    fn once_polls_its_future_one_time() {
        let mut polls = 0;
        let second = poll_fn(move |context| {
            polls += 1;
            if polls == 1 {
                context.waker().wake_by_ref();
                Poll::Pending
            } else {
                Poll::Ready(2)
            }
        });
        type Polled = std::pin::Pin<Box<dyn Future<Output = u8>>>;
        let cases: [(&str, Polled, Option<u8>); 3] = [
            ("ready", Box::pin(std::future::ready(1)), Some(1)),
            ("never ready", Box::pin(std::future::pending()), None),
            ("ready at its second poll", Box::pin(second), None),
        ];
        let mut context = Context::from_waker(Waker::noop());
        for (case, future, expected) in cases {
            let mut once = std::pin::pin!(once(future));
            assert_eq!(
                once.as_mut().poll(&mut context),
                Poll::Ready(expected),
                "{case}"
            );
        }
    }

    /// W6/W11 and S2/S7, plan #589. The real drain sends a repeated reply twice, then
    /// makes one try at a close that would need a second poll.
    #[tokio::test(start_paused = true)]
    async fn each_reply_in_the_drain_gets_its_own_wait_and_close_gets_one_poll() {
        struct Writer {
            sent: Vec<String>,
            delay: Duration,
            close_polls: usize,
        }
        impl SocketWrite for Writer {
            async fn write(&mut self, message: Message) -> bool {
                match message {
                    Message::Text(text) => {
                        tokio::time::sleep(self.delay).await;
                        self.sent.push(text.to_string());
                        true
                    }
                    Message::Close(None) => {
                        poll_fn(|context| {
                            self.close_polls += 1;
                            if self.close_polls == 1 {
                                context.waker().wake_by_ref();
                                Poll::Pending
                            } else {
                                Poll::Ready(true)
                            }
                        })
                        .await
                    }
                    other @ (Message::Binary(_)
                    | Message::Ping(_)
                    | Message::Pong(_)
                    | Message::Close(Some(_))) => panic!("unexpected frame: {other:?}"),
                }
            }
        }
        let (mut engine, sender) = Engine::start(Universes::ONE).unwrap();
        let (api, _front) = stalled(&mut engine, sender);
        api.life.send_replace(ServerLife::Stopping);
        let mut waiting = Waiting::new();
        for _ in 0..2 {
            waiting.push(Slot::ready(Some("reply".to_string())));
        }
        let (_worker, results) = mpsc::unbounded_channel();
        let delay = Duration::from_millis(750);
        let mut socket = Writer {
            sent: Vec::new(),
            delay,
            close_polls: 0,
        };
        {
            let mut drained = std::pin::pin!(drain(
                &api,
                &mut socket,
                waiting,
                results,
                api.pictures.clone(),
                None
            ));
            let mut context = Context::from_waker(Waker::noop());
            assert_eq!(
                drained.as_mut().poll(&mut context),
                Poll::Pending,
                "first write"
            );
            tokio::time::advance(delay).await;
            tokio::task::yield_now().await;
            assert_eq!(
                drained.as_mut().poll(&mut context),
                Poll::Pending,
                "next write"
            );
            let part = Duration::from_millis(300);
            tokio::time::advance(part).await;
            tokio::task::yield_now().await;
            assert_eq!(
                drained.as_mut().poll(&mut context),
                Poll::Pending,
                "second write continues after the first cutoff"
            );
            tokio::time::advance(delay - part).await;
            tokio::task::yield_now().await;
            assert_eq!(
                drained.as_mut().poll(&mut context),
                Poll::Ready(()),
                "one try of close"
            );
        }
        assert_eq!(socket.sent, ["reply", "reply"]);
        assert_eq!(socket.close_polls, 1);
    }

    /// Rows R4 to R7 of plan #550: only a message or a frame above the limit gets a close
    /// frame, 1009 with its reason.
    #[test]
    fn a_read_error_closes_with_1009_only_for_its_size() {
        use tungstenite::error::{CapacityError, ProtocolError};
        let above = |size| {
            tungstenite::Error::Capacity(CapacityError::MessageTooLong {
                size,
                max_size: MOST_MESSAGE,
            })
        };
        let size = Some(CloseFrame {
            code: 1009,
            reason: "a message above 1048576 bytes".into(),
        });
        let cases = [
            ("a message", above(MOST_MESSAGE + 1), size.clone()),
            ("a frame", above(16 << 20), size),
            (
                "Protocol",
                tungstenite::Error::Protocol(ProtocolError::ControlFrameTooBig),
                None,
            ),
            (
                "Io",
                tungstenite::Error::Io(std::io::ErrorKind::ConnectionReset.into()),
                None,
            ),
            (
                "Utf8",
                tungstenite::Error::Utf8("not UTF-8".to_owned()),
                None,
            ),
        ];
        for (case, error, expected) in cases {
            assert_eq!(closing(axum::Error::new(error)), expected, "{case}");
        }
    }

    #[test]
    fn the_engine_listens_on_127_0_0_1_only() {
        // (listen address, allowed)
        let cases = [
            ("127.0.0.1:7744", true),
            ("127.0.0.1:0", true),
            ("127.0.0.1:65535", true),
            ("127.0.0.2:7744", false),
            ("0.0.0.0:7744", false),
            ("192.0.2.1:7744", false),
            ("[::1]:7744", false),
            ("[::]:7744", false),
            ("[::ffff:127.0.0.1]:7744", false),
        ];
        for (address, allowed) in cases {
            let address: SocketAddr = address.parse().unwrap();
            assert_eq!(local_only(address).is_ok(), allowed, "{address}");
        }
    }

    #[test]
    fn which_pages_may_open_the_api() {
        let test_page = NonZeroU16::new(5299);
        // (Origin headers, the test page's port, admitted)
        let cases: [(&[&str], _, _); 15] = [
            (&[], None, true), // the shell, tests, scripts
            (&["tauri://localhost"], None, true),
            (&["http://tauri.localhost"], None, true),
            (&["http://127.0.0.1:5174"], None, true),
            (&["http://127.0.0.1:5299"], test_page, true),
            (&["http://127.0.0.1:5299"], None, false),
            (&["http://127.0.0.1:5300"], test_page, false),
            (&["http://localhost:5299"], test_page, false),
            (&["http://127.0.0.1:52990"], test_page, false),
            (&["https://evil.example"], test_page, false),
            (&["null"], None, false), // a sandboxed page or a file
            (&["tauri://localhost.evil.example"], None, false),
            (&["tauri://localhost", "https://evil.example"], None, false),
            (&["tauri://localhost", "tauri://localhost"], None, false),
            (&["tauri://localhost, https://evil.example"], None, false),
        ];
        for (origins, port, expected) in cases {
            let headers: Vec<_> = origins
                .iter()
                .map(|o| HeaderValue::from_static(o))
                .collect();
            assert_eq!(admitted(&headers, port), expected, "{origins:?} {port:?}");
        }
    }

    /// Plan #566, the window check (planner point 1): only the one `Origin` of an app
    /// window holds the kept place.
    #[test]
    fn only_an_app_window_is_a_window() {
        // (Origin headers, a window)
        let cases: [(&[&str], _); 5] = [
            (&[], false), // the shell, tests, scripts
            (&["http://127.0.0.1:5174"], false),
            (&["http://127.0.0.1:5299"], false), // the end-to-end tests' page
            (&["tauri://localhost"], true),
            (&["http://tauri.localhost"], true),
        ];
        for (origins, expected) in cases {
            let headers: Vec<_> = origins
                .iter()
                .map(|o| HeaderValue::from_static(o))
                .collect();
            assert_eq!(window(&headers), expected, "{origins:?}");
        }
    }

    /// Plan #566, row N1 (rows A1 to A5, A8): the last place is kept for an app window.
    #[test]
    fn a_place_is_given_by_the_count_and_the_kind_of_client() {
        // (open, a window, a place)
        let cases = [
            (0, false, true),
            (62, false, true),
            (63, false, false),
            (63, true, true),
            (64, true, false),
            (64, false, false),
            (65, true, false),
        ];
        for (open, window, expected) in cases {
            assert_eq!(place(open, window), expected, "{open} {window}");
        }
    }

    #[test]
    fn the_test_pages_port_is_a_number_of_1_to_65535() {
        // (text, port)
        let cases = [
            ("5299", NonZeroU16::new(5299)),
            ("65535", NonZeroU16::new(65535)),
            ("0", None),
            ("65536", None),
            ("", None),
            ("+5299", None),
            (" 5299", None),
            ("5299,5300", None),
            ("http://127.0.0.1:5299", None),
        ];
        for (text, port) in cases {
            assert_eq!(page_port(text), port, "{text:?}");
        }
    }
    use engine::{ChannelNumbers, Light, Rgb, Target, Text, Universes};
    use engine_core::Step;
    use serde_json::Value;
    use std::io;
    use std::task::{Context, Poll, Waker};

    /// The test definition of a Generic RGB, read when the test is built.
    const GENERIC_RGB: &[u8] =
        include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");

    /// Look `look` saved as fixture 1 in `colour`.
    fn step(look: u16, colour: Rgb) -> Command {
        Command::PutStep {
            look,
            name: Text::new("step").unwrap(),
            step: Step {
                target: Target::Fixture { fixture: 1 },
                values: Light {
                    colour: Some(colour),
                    ..Light::DARK
                },
            }
            .into(),
        }
    }

    #[test]
    fn a_picture_joins_the_looks_and_holds_of_its_own_snapshot_when_revision_b_overtakes_it() {
        let red = Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        let green = Rgb {
            red: 0,
            green: u16::MAX,
            blue: 0,
        };
        let blue = Rgb {
            red: 0,
            green: 0,
            blue: u16::MAX,
        };
        let library = [fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).unwrap()];
        let (mut engine, mut sender) = Engine::start(Universes::new(1).unwrap()).unwrap();
        let (moments, taken) = mpsc::unbounded_channel();
        let mut front = Front {
            shelf: library::start(None),
            moments: taken,
            kept: VecDeque::from([Moment::of(&sender)]),
        };
        // as `changing` does: each change, then its moment
        let mut change = |command| {
            let begun = sender.begin(command, &library).unwrap();
            sender.revise();
            moments.send(Moment::of(&sender)).unwrap();
            begun
        };
        let patch = Command::Patch {
            name: Text::new("PAR").unwrap(),
            maker: Text::new("Generic").unwrap(),
            model: Text::new("Generic RGB").unwrap(),
            mode: Text::new("RGB").unwrap(),
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        change(patch);
        change(step(1, red));
        let Begun::Started { play } = change(Command::StartLook {
            look: 1,
            rank: engine::Rank::Manual,
            when: engine::When::Now,
            usage: Default::default(),
        }) else {
            panic!("look 1 plays");
        };
        // revision A: look 1 green, its play takes the new plan. A's snapshot is taken
        change(step(1, green));
        let a = engine.fresh().unwrap().clone();
        // revision B overtakes it before it is painted: the play released, look 1
        // removed, look 2 saved
        change(Command::ReleaseHold { play });
        change(Command::RemoveLook { look: 1 });
        change(step(2, blue));
        let health = health::View::default();
        let a = front
            .picture(&a, Instant::now(), health.clone())
            .expect("A's moment is kept");
        let b = engine.fresh().unwrap().clone();
        let b = front
            .picture(&b, Instant::now(), health)
            .expect("B's moment is kept");

        // (picture, saved looks, the play's look, light 1's bytes)
        let cases = [
            (&a, vec![1], Some(1), [0, 255, 0]),
            (&b, vec![2], None, [0, 0, 0]),
        ];
        for (picture, looks, playing, bytes) in cases {
            let saved: Vec<u16> = picture.looks.iter().map(|saved| saved.look).collect();
            assert_eq!(saved, looks);
            let plays: Vec<u16> = picture
                .snapshot
                .active_plays()
                .map(|play| play.look)
                .collect();
            assert_eq!(plays.first().copied(), playing);
            assert_eq!([1, 2, 3].map(|at| picture.snapshot.sent(1, at)), bytes);
        }
        // Query: each picture as it is
        let query: Value = serde_json::from_str(&picture(&a, ShowFile::None).unwrap()).unwrap();
        assert_eq!(query["Picture"]["looks"][0]["look"], 1);
        assert_eq!(query["Picture"]["state"]["plays"][play.slot()]["look"], 1);
        // Subscribe: A delivered, then B's change carries B's looks
        let mut subscription = Subscription::new(Arc::new(a), ShowFile::None);
        let changed: Value =
            serde_json::from_str(&subscription.changed(Arc::new(b), ShowFile::None).unwrap())
                .unwrap();
        let looks = &changed["Changed"]["looks"];
        assert_eq!(
            (looks[0]["look"].clone(), looks[1].clone()),
            (2.into(), Value::Null)
        );
        assert!(changed["Changed"]["state"]["plays"][play.slot()].is_null());
    }

    #[tokio::test]
    async fn a_save_change_reaches_queries_and_subscribers_on_the_same_frame() {
        let (_engine, _wakes, mut api, _front) = desk(1, &[], []);
        let (state, shown) = watch::channel(ShowFile::NotSaved);
        Arc::get_mut(&mut api).unwrap().show = shown;
        let mut pictures = api.pictures.clone();
        let mut subscription = None;
        let answer_json =
            |text: Option<String>| serde_json::from_str::<Value>(&text.unwrap()).unwrap();
        let first = answer_json(answer(
            &api,
            Later::Subscribe,
            &mut pictures,
            &mut subscription,
        ));
        assert_eq!(first["Picture"]["show"], "NotSaved");
        let frame = first["Picture"]["state"]["frame"].clone();

        state.send_replace(ShowFile::Kept);
        let query = answer_json(answer(&api, Later::Query, &mut pictures, &mut subscription));
        assert_eq!(query["Picture"]["show"], "Kept");
        let mut sub = subscription.unwrap();
        let now = Arc::clone(&pictures.borrow());
        let delta = answer_json(sub.changed(now.clone(), *api.show.borrow()));
        assert_eq!(delta["Changed"]["show"], "Kept");
        assert_eq!(delta["Changed"]["state"]["frame"], frame);
        assert_eq!(delta["Changed"]["channels"], serde_json::json!([]));
        assert!(sub.changed(now, *api.show.borrow()).is_none());
    }

    #[test]
    fn a_slow_subscriber_keeps_the_authored_row_without_pinning_the_compiled_plan() {
        let (mut engine, mut sender) = Engine::start(Universes::new(1).unwrap()).unwrap();
        sender
            .send(Command::PatchStrip {
                name: Text::new("pixel").unwrap(),
                pixels: engine_core::Pixels::try_from(1).unwrap(),
                color: engine::Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            })
            .unwrap();
        sender.send(step(1, Rgb::BLACK)).unwrap();
        let plan = Arc::downgrade(&sender.looks().plan(1).unwrap());
        let delivered = Picture::of(
            engine.fresh().unwrap().clone(),
            Instant::now(),
            &Moment::of(&sender),
            &library::start(None),
            health::View::default(),
        );
        sender.send(Command::RemoveLook { look: 1 }).unwrap();
        assert!(
            plan.upgrade().is_none(),
            "readback still owns the compiled plan"
        );
        let reply: Value =
            serde_json::from_str(&picture(&delivered, ShowFile::None).unwrap()).unwrap();
        assert_eq!(reply["Picture"]["looks"][0]["look"], 1);
    }

    #[test]
    fn a_picture_shows_the_looks_renamed_before_its_cutoff_never_after() {
        let library = [fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).unwrap()];
        let red = Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        let named = |name| Command::PutStep {
            look: 1,
            name: Text::new(name).unwrap(),
            step: Step {
                target: Target::Fixture { fixture: 1 },
                values: Light {
                    colour: Some(red),
                    ..Light::DARK
                },
            }
            .into(),
        };
        // (when idle look 1 is renamed from A to B, the name in the picture of that wake)
        let cases = [("before the wake", "B"), ("at its held cutoff", "A")];
        for (when, name) in cases {
            let none: engine::Open = Box::new(|_| Err(io::Error::other("no devices")));
            let (mut engine, mut sender, wakes) =
                Engine::start_stepped(Universes::new(1).unwrap(), none).unwrap();
            let (moments, taken) = mpsc::unbounded_channel();
            let mut front = Front {
                shelf: library::start(None),
                moments: taken,
                kept: VecDeque::from([Moment::of(&sender)]),
            };
            // as `changing` does: each change, then its moment
            let mut change = |command| {
                sender.begin(command, &library).unwrap();
                sender.revise();
                moments.send(Moment::of(&sender)).unwrap();
            };
            change(Command::Patch {
                name: Text::new("PAR").unwrap(),
                maker: Text::new("Generic").unwrap(),
                model: Text::new("Generic RGB").unwrap(),
                mode: Text::new("RGB").unwrap(),
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            });
            change(named("A"));
            wakes.hold().unwrap();
            wakes.wake().unwrap(); // the patch applied
            let _ = engine.latest(); // asks for the next wake's picture
            if when == "before the wake" {
                change(named("B"));
            }
            wakes.cut().unwrap();
            if when == "at its held cutoff" {
                change(named("B"));
            }
            wakes.finish().unwrap();
            let snapshot = engine.latest().clone();
            let picture = front
                .picture(&snapshot, Instant::now(), health::View::default())
                .expect("its moment is kept");
            let shown = picture
                .looks
                .iter()
                .find(|saved| saved.look == 1)
                .map(|saved| saved.name.as_str());
            assert_eq!(shown, Some(name), "renamed {when}");
            wakes.run();
        }
    }

    #[test]
    fn a_snapshot_is_paired_only_with_the_moment_of_its_revision_at_exactly_its_applied_commands() {
        let (_engine, sender) = Engine::start(Universes::new(1).unwrap()).unwrap();
        // (sent of each kept moment, its revision its place; applied and the revision read
        // at the cutoff; the revision found; the revisions kept after)
        let cases = [
            (vec![0], 0, 0, Some(0), vec![0]),
            (vec![0], 1, 0, None, vec![0]), // queued, its moment not here yet
            (vec![0], 0, 1, None, vec![0]), // ended, its moment not here yet
            (vec![0, 2], 1, 1, None, vec![1]), // part way through one change
            (vec![0, 2], 2, 1, Some(1), vec![1]),
            (vec![0, 2, 2], 2, 1, Some(1), vec![1, 2]), // a rename after the cutoff
            (vec![0, 2, 2], 2, 2, Some(2), vec![2]),    // a rename before it
            (vec![0, 2, 5], 3, 2, None, vec![2]),
            (vec![0, 2, 5], 5, 2, Some(2), vec![2]),
        ];
        for (sents, applied, revision, found, left) in cases {
            // each revision its own looks: what a picture of it shows
            let looks: Vec<Arc<Looks>> = sents.iter().map(|_| Arc::new(Looks::new())).collect();
            let mut kept: VecDeque<Moment> = (0..)
                .zip(&sents)
                .zip(&looks)
                .map(|((revision, &sent), looks)| Moment {
                    sent,
                    revision,
                    through: Arc::new(AtomicU64::new(sent)),
                    looks: Arc::clone(looks),
                    ..Moment::of(&sender)
                })
                .collect();
            let case = format!("{sents:?} at {applied}, revision {revision}");
            let moment = under(&mut kept, applied, revision).map(|moment| {
                let at = usize::try_from(moment.revision).unwrap();
                assert!(Arc::ptr_eq(&moment.looks, &looks[at]), "{case}");
                moment.revision
            });
            assert_eq!(moment, found, "{case}");
            let after: Vec<u64> = kept.iter().map(|moment| moment.revision).collect();
            assert_eq!(after, left, "{case}");
        }
    }

    /// Each way a light goes between two pictures: newly held, held the same, held
    /// otherwise, no longer held, and lights on either side. Expected answers: the wire
    /// test `held_lights.rs` (a released light is carried holding nothing).
    #[test]
    fn a_change_carries_each_light_whose_holds_differ() {
        let held = |light, intensity| HeldLight {
            light,
            intensity,
            colour: None,
        };
        // (last, now, carried)
        let cases = [
            (vec![], vec![], vec![]),
            (vec![], vec![held(2, Some(1))], vec![held(2, Some(1))]),
            (vec![held(2, Some(1))], vec![held(2, Some(1))], vec![]),
            (
                vec![held(2, Some(1))],
                vec![held(2, Some(9))],
                vec![held(2, Some(9))],
            ),
            (vec![held(2, Some(1))], vec![], vec![held(2, None)]),
            (
                vec![held(1, Some(1)), held(3, Some(3))],
                vec![held(2, Some(2)), held(3, Some(3))],
                vec![held(1, None), held(2, Some(2))],
            ),
            (
                vec![held(2, Some(2))],
                vec![held(1, Some(1)), held(3, Some(3))],
                vec![held(1, Some(1)), held(2, None), held(3, Some(3))],
            ),
        ];
        for (last, now, carried) in cases {
            assert_eq!(held_changes(&last, &now), carried, "{last:?} to {now:?}");
        }
    }

    /// Every cell of the `HealthPacing` table. Expected answers: docs/engine.md (health
    /// at most once per 500 ms of engine time) and the send rule written above the table.
    #[test]
    fn health_pacing_follows_its_table() {
        let start = Instant::now();
        let sent = start + Duration::from_millis(10);
        let before = start;
        let after = start + Duration::from_millis(20);
        let at = |ms| Duration::from_millis(ms);
        let picture = |requested_at, now, changed| PacingEvent::Picture {
            requested_at,
            now,
            changed,
        };
        let send = PacingEvent::Sent { at: sent };
        let since = HealthPacing::Since(at(1_000));
        let awaiting = HealthPacing::AwaitingSample(sent);
        let cases = [
            (HealthPacing::Sending, send, (awaiting, None)),
            (
                HealthPacing::Sending,
                picture(after, at(5_000), Changed::Yes),
                (HealthPacing::Sending, None),
            ),
            (awaiting, PacingEvent::Sent { at: after }, (awaiting, None)),
            (
                awaiting,
                picture(before, at(1_000), Changed::Yes),
                (awaiting, None),
            ),
            (
                awaiting,
                picture(sent, at(1_000), Changed::Yes),
                (awaiting, None),
            ),
            (
                awaiting,
                picture(after, at(1_000), Changed::No),
                (since, None),
            ),
            (since, send, (since, None)),
            (
                since,
                picture(after, at(1_499), Changed::Yes),
                (since, None),
            ),
            (since, picture(after, at(1_500), Changed::No), (since, None)),
            (
                since,
                picture(after, at(1_500), Changed::Yes),
                (HealthPacing::Sending, Some(SendHealth)),
            ),
        ];
        for (pacing, event, expected) in cases {
            assert_eq!(pacing.next(event), expected, "{pacing:?} {event:?}");
        }
    }

    /// An `Api` over `sender` whose reader is stalled: the test holds its moments in
    /// the returned front and passes a snapshot only when it says so ([`pass`]).
    fn stalled(engine: &mut Engine, sender: Sender) -> (Arc<Api>, Front) {
        let shelf = library::start(None);
        let (state, show) = watch::channel(ShowFile::None);
        let first = Moment::of(&sender);
        let saved = show::Kept::of(&sender);
        let picture = Picture::of(
            engine.latest().clone(),
            Instant::now(),
            &first,
            &shelf,
            health::View::default(),
        );
        let (moments, taken) = mpsc::unbounded_channel();
        let (history, spare) = history();
        let (patch, changes) = watch::channel(saved.clone());
        let (saves, _keeper) =
            show::keep(None, None, saved, changes, state, watch::channel(false).1);
        let api = Api {
            test_page: None,
            sender: Mutex::new(Publisher {
                through: Arc::clone(&first.through),
                grabs: sender.grabs_revision(),
                sender,
            }),
            edits: Mutex::new(()),
            turns: std::sync::Mutex::default(),
            history,
            spare,
            moments,
            patch,
            saves,
            show,
            tick: engine.tick_status(),
            life: watch::channel(ServerLife::Running).0,
            reply_wait: end::REPLY_WAIT,
            connections: watch::channel(()).0,
            places: AtomicU16::new(0),
            pictures: watch::channel(Arc::new(picture)).1,
            shelf: shelf.clone(),
        };
        let front = Front {
            shelf,
            moments: taken,
            kept: VecDeque::from([first]),
        };
        (Arc::new(api), front)
    }

    /// The bytes history has free, the release's spare included.
    fn free(api: &Api) -> usize {
        api.history.available_permits() + api.spare.available_permits()
    }

    /// The reader takes a snapshot of everything sent so far and pairs it with its
    /// moment: every moment before it goes, and its bytes with it.
    fn pass(engine: &mut Engine, wakes: &engine::Wakes, front: &mut Front, case: &str) {
        let _ = engine.latest(); // asks for the next wake's picture
        wakes.wake().unwrap();
        let snapshot = engine.latest().clone();
        assert!(
            front
                .picture(&snapshot, Instant::now(), health::View::default())
                .is_some(),
            "{case}: the reader passes every moment"
        );
    }

    /// The moments the stalled reader has not taken yet.
    fn waiting(front: &mut Front) -> Vec<Moment> {
        std::iter::from_fn(|| front.moments.try_recv().ok()).collect()
    }

    /// The byte of channel 1/`address` in the next frame.
    fn next_frame(engine: &mut Engine, wakes: &engine::Wakes, address: u16) -> u8 {
        let _ = engine.latest();
        wakes.wake().unwrap();
        engine.latest().sent(1, address)
    }

    /// A stepped engine of `universes`, its tick held, with `patch` sent, under a
    /// stalled reader.
    fn desk(
        universes: u16,
        library: &[fixture_library::Fixture],
        patch: impl IntoIterator<Item = Command>,
    ) -> (Engine, engine::Wakes, Arc<Api>, Front) {
        let none: engine::Open = Box::new(|_| Err(io::Error::other("no devices")));
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(universes).unwrap(), none).unwrap();
        wakes.hold().unwrap();
        for command in patch {
            sender.begin(command, library).unwrap();
            wakes.wake().unwrap();
        }
        let (api, front) = stalled(&mut engine, sender);
        (engine, wakes, api, front)
    }

    /// An RGB strip of 2 pixels from 1/1: fixture 1, channels 1 to 6.
    fn two_pixels() -> Command {
        Command::PatchStrip {
            name: Text::new("pixel").unwrap(),
            pixels: engine_core::Pixels::try_from(2).unwrap(),
            color: engine::Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        }
    }

    /// A press that sets a hold: every light of `target` at `intensity`.
    fn hold(target: Target, intensity: u16) -> Command {
        Command::SetIntensity { target, intensity }
    }

    /// A press that releases the intensity of `target`.
    fn release(target: Target) -> Command {
        Command::ReleaseIntensity { target }
    }

    /// A press that changes no hold: channel 1/`address` at `value`.
    fn raw(address: u16, value: u8) -> Command {
        Command::SetChannel {
            channel: ChannelNumbers {
                universe: 1,
                address,
            },
            value,
        }
    }

    /// History without the spare, in revisions: (64 MiB - 256 KiB) / 256 KiB, by hand.
    const PAID_MOMENTS: usize = 255;
    /// One revision, by hand: 64 MiB / 256.
    const REVISION: usize = 262_144;
    /// 64 MiB, by hand.
    const ALL: usize = 67_108_864;

    #[tokio::test]
    async fn the_reader_observes_the_tick_after_a_clean_stop_has_settled() {
        use std::task::Poll;

        let (engine, wakes, api, front) = desk(1, &[], []);
        let health = health::Reader::new(engine.readings());
        let (painted, _) = watch::channel(Arc::clone(&api.pictures.borrow()));
        let (finish, finished) = oneshot::channel();
        api.stopping().await;
        let mut reader = std::pin::pin!(read(
            engine,
            front,
            health,
            painted,
            Arc::clone(&api),
            finished
        ));

        // Only the reader's own timer can wake it here. Let it wait, wake and wait
        // again while the tick is healthy and the server is already Stopping.
        let mut waited = false;
        let stopped_poll = std::future::poll_fn(|cx| {
            assert!(
                reader.as_mut().poll(cx).is_pending(),
                "the reader ended on clean Stop"
            );
            if std::mem::replace(&mut waited, true) {
                Poll::Ready(())
            } else {
                Poll::Pending
            }
        });
        tokio::time::timeout(Duration::from_secs(10), stopped_poll)
            .await
            .expect("the reader must keep polling after clean Stop");

        let mut life = api.life.subscribe();
        wakes.fail_tick();
        tokio::time::timeout(Duration::from_secs(10), async {
            tokio::select! {
                _ = &mut reader => panic!("the reader ended before shutdown finished"),
                result = life.wait_for(|life| *life == ServerLife::TickFailed) => { result.unwrap(); }
            }
        }).await.expect("the reader must report a tick failure during the drain");
        finish.send(()).unwrap();
        drop(reader.await);
    }

    #[tokio::test]
    async fn server_life_moves_forward_once_for_each_stop_or_failure() {
        use ServerLife::{Running, Stopping, TickFailed};
        let (_engine, wakes, api, _front) = desk(1, &[], []);
        let mut seen = api.life.subscribe();
        for (from, event, to) in [
            (Running, Stopping, Stopping),
            (Running, TickFailed, TickFailed),
            (Stopping, Stopping, Stopping),
            (Stopping, TickFailed, TickFailed),
            (TickFailed, Stopping, TickFailed),
            (TickFailed, TickFailed, TickFailed),
        ] {
            api.life.send_replace(from);
            seen.borrow_and_update();
            api.advance(event);
            assert_eq!(*seen.borrow(), to, "{from:?} + {event:?}");
            assert_eq!(
                seen.has_changed().unwrap(),
                from != to,
                "{from:?} + {event:?}"
            );
        }
        wakes.run();
    }

    /// Wait only for the tick's own flag. The server still has to observe it.
    async fn unwind(engine: &Engine, wakes: &engine::Wakes) {
        let tick = engine.tick_status();
        wakes.fail_tick();
        tokio::time::timeout(Duration::from_secs(10), async {
            while !tick.failed() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("the tick published its failure");
    }

    #[tokio::test]
    async fn stop_after_the_tick_unwinds_closes_the_socket_without_stopping_reply() {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::{Error, Message as WsMessage, error::ProtocolError};

        let (engine, wakes, api, _front) = desk(1, &[], []);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let routes = Router::new()
            .route("/api", get(connect))
            .with_state(Arc::clone(&api));
        let server = tokio::spawn(async move { axum::serve(listener, routes).await.unwrap() });
        let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api"))
            .await
            .unwrap();

        // The real connection answers a request before the fault. With no snapshot reader,
        // only its next request can discover the unwind and wake the socket cancellation.
        socket.send(WsMessage::text(r#""Query""#)).await.unwrap();
        let reply = tokio::time::timeout(Duration::from_secs(10), socket.next())
            .await
            .expect("the healthy socket must answer Query")
            .unwrap()
            .unwrap()
            .into_text()
            .unwrap();
        assert!(
            serde_json::from_str::<serde_json::Value>(&reply)
                .unwrap()
                .get("Picture")
                .is_some()
        );
        unwind(&engine, &wakes).await;
        assert_eq!(*api.life.borrow(), ServerLife::Running);
        socket.send(WsMessage::text(r#""Stop""#)).await.unwrap();
        let reply = tokio::time::timeout(Duration::from_secs(10), socket.next())
            .await
            .expect("Stop after tick failure must close the connection");
        let closed = match &reply {
            Some(Err(Error::Io(error))) => matches!(
                error.kind(),
                io::ErrorKind::ConnectionReset
                    | io::ErrorKind::ConnectionAborted
                    | io::ErrorKind::UnexpectedEof
            ),
            _ => matches!(
                reply,
                None | Some(
                    Ok(WsMessage::Close(_))
                        | Err(Error::ConnectionClosed
                            | Error::Protocol(ProtocolError::ResetWithoutClosingHandshake))
                )
            ),
        };
        assert!(closed, "Stop on the dead tick returned {reply:?}");
        assert_eq!(*api.life.borrow(), ServerLife::TickFailed);
        server.abort();
    }

    #[tokio::test]
    async fn tick_failure_closes_http_admission_even_before_the_listener_closes() {
        use axum::extract::FromRequestParts;
        for (stopping, route) in [
            (false, "/health"),
            (false, "/api"),
            (true, "/health"),
            (true, "/api"),
        ] {
            let (engine, wakes, api, _front) = desk(1, &[], []);
            let state = State(Arc::clone(&api));
            assert_eq!(health_status(state.clone()).await.status(), StatusCode::OK);
            if stopping {
                api.stopping().await;
                assert_eq!(
                    health_status(state.clone()).await.status(),
                    StatusCode::SERVICE_UNAVAILABLE
                );
            }
            unwind(&engine, &wakes).await;
            // There is no reader task here. Each handler observes the unwind itself.
            let response = if route == "/health" {
                health_status(state).await
            } else {
                let mut parts = axum::http::Request::new(()).into_parts().0;
                let socket = WebSocketUpgrade::from_request_parts(&mut parts, &()).await;
                connect(HeaderMap::new(), socket, state).await
            };
            assert_eq!(
                response.status(),
                StatusCode::SERVICE_UNAVAILABLE,
                "{route}, stop={stopping}"
            );
            assert_eq!(
                *api.life.borrow(),
                ServerLife::TickFailed,
                "{route}, stop={stopping}"
            );
        }
    }

    #[tokio::test]
    async fn a_press_pays_for_its_moment_as_the_history_table_says() {
        let fixture = Target::Fixture { fixture: 1 };
        // (history, press, reply, bytes free after it, a moment kept)
        let cases = [
            ("in step", "sets a hold", Ok(()), ALL - REVISION, true),
            ("in step", "releases a hold", Ok(()), ALL - REVISION, true),
            ("in step", "changes no hold", Ok(()), ALL, false),
            (
                "behind, room left",
                "sets a hold",
                Ok(()),
                ALL - 2 * REVISION,
                true,
            ),
            (
                "behind, room left",
                "releases a hold",
                Ok(()),
                ALL - 2 * REVISION,
                true,
            ),
            (
                "behind, room left",
                "changes no hold",
                Ok(()),
                ALL - REVISION,
                false,
            ),
            (
                "behind, full",
                "sets a hold",
                Err(Refusal::WorkLimit),
                REVISION,
                false,
            ),
            ("behind, full", "releases a hold", Ok(()), 0, true),
            ("behind, full", "changes no hold", Ok(()), REVISION, false),
            (
                "behind, full, spare used",
                "sets a hold",
                Err(Refusal::WorkLimit),
                0,
                false,
            ),
            (
                "behind, full, spare used",
                "releases a hold",
                Err(Refusal::WorkLimit),
                0,
                false,
            ),
            (
                "behind, full, spare used",
                "changes no hold",
                Ok(()),
                0,
                false,
            ),
        ];
        for (history, press, reply, left, kept) in cases {
            let case = format!("{history}, {press}");
            let (mut engine, wakes, api, mut front) = desk(1, &[], [two_pixels()]);
            let behind = match history {
                "in step" | "behind, room left" => 1,
                _ => PAID_MOMENTS,
            };
            for at in 0..behind {
                let at = u16::try_from(at).unwrap();
                assert!(
                    send(&api, hold(fixture, at), Hand::ENGINE).await.is_ok(),
                    "{case}"
                );
                wakes.wake().unwrap();
            }
            if history == "behind, full, spare used" {
                let first = Target::Light { light: 1 };
                assert_eq!(
                    send(&api, release(first), Hand::ENGINE).await,
                    Ok(Reply::Accepted),
                    "{case}"
                );
                wakes.wake().unwrap();
            }
            if history == "in step" {
                let waited = waiting(&mut front);
                front.kept.extend(waited);
                pass(&mut engine, &wakes, &mut front, &case);
            }
            let before = free(&api);
            let waited = waiting(&mut front);
            front.kept.extend(waited);
            let (grabs, held) = {
                let front = api.sender.lock().await;
                (front.sender.grabs_revision(), front.sender.held_lights())
            };
            let command = match press {
                "sets a hold" => hold(fixture, u16::MAX),
                "releases a hold" => release(fixture),
                _ => raw(3, 7),
            };
            let answer = send(&api, command, Hand::ENGINE).await.map(|_| ());
            assert_eq!(answer, reply, "{case}");
            assert_eq!(free(&api), left, "{case}: history, {before} free before");
            let made = waiting(&mut front);
            assert_eq!(made.len(), usize::from(kept), "{case}: moment");
            front.kept.extend(made);
            if reply.is_err() {
                let front = api.sender.lock().await;
                assert_eq!(front.sender.grabs_revision(), grabs, "{case}: grabs");
                assert_eq!(front.sender.held_lights(), held, "{case}: holds");
            }
            if press == "changes no hold" {
                assert_eq!(
                    next_frame(&mut engine, &wakes, 3),
                    7,
                    "{case}: in the next frame"
                );
            }
            if history == "in step" {
                pass(&mut engine, &wakes, &mut front, &case);
                assert_eq!(free(&api), ALL, "{case}: all free again");
            }
            wakes.run();
        }
    }

    /// However a connection ends (closed, a failed write, the server stops, its task
    /// panics), `talk` drops its guard, and the guard lets the hand go.
    #[tokio::test]
    async fn a_connections_hand_lets_go_when_its_guard_drops() {
        let (mut engine, wakes, api, _front) = desk(1, &[], []);
        let holders = |engine: &mut Engine| {
            let _ = engine.latest(); // asks for the next wake's picture
            wakes.wake().unwrap();
            engine.latest().performance().blackout_hold.holders
        };
        let hand = api.hand().await;
        let holding = Holding {
            api: Arc::clone(&api),
            hand,
        };
        let on = Command::Blackout { on: true };
        assert_eq!(send(&api, on, hand).await, Ok(Reply::Accepted));
        assert_eq!(holders(&mut engine), 1, "held");
        let sent = api.sender.lock().await.sender.sent();
        drop(holding);
        let started = Instant::now();
        while api.sender.lock().await.sender.sent() == sent {
            assert!(
                started.elapsed() < Duration::from_secs(5),
                "the let-go is queued"
            );
            tokio::task::yield_now().await;
        }
        assert_eq!(holders(&mut engine), 0, "let go");
    }

    /// The socket table in docs/engine.md (#530): what a connection does with a message.
    #[test]
    fn a_connection_reads_each_message_as_the_socket_table_says() {
        use Heard::{Binary, Stop, Text};
        // (slots full, the engine runs, the message, what the connection does)
        let cases = [
            (false, true, Stop, Read::Take),
            (false, true, Text, Read::Take),
            (false, true, Binary, Read::NotACommand),
            (false, false, Stop, Read::Take),
            (false, false, Text, Read::Take),
            (false, false, Binary, Read::NotACommand),
            (true, true, Stop, Read::Take),
            (true, true, Text, Read::TooManyWaiting),
            (true, true, Binary, Read::TooManyWaiting),
            (true, false, Stop, Read::TooManyWaiting),
            (true, false, Text, Read::TooManyWaiting),
            (true, false, Binary, Read::TooManyWaiting),
        ];
        for (full, running, heard, read) in cases {
            let case = format!("full {full}, running {running}, {heard:?}");
            assert_eq!(on_message(full, running, heard), read, "{case}");
        }
    }

    /// What a test does at the front, for row S of docs/history/process/plans/530.md.
    enum Act {
        Send(Value),
        Save,
        Hand,
        LetGo,
        Stop,
    }

    /// Row S of docs/history/process/plans/530.md: each place that changes the front takes the turn of its kind.
    #[tokio::test(flavor = "multi_thread")]
    async fn each_change_of_the_front_takes_the_turn_of_its_kind() {
        let output = serde_json::json!({"SetOutput": {
            "output": 1,
            "kind": {"Ddp": {"address": "127.0.0.1:9", "color": "Rgb"}},
            "universes": {"first": 1, "count": 1},
            "rate": null,
        }});
        let cases = [
            (
                "a press",
                Act::Send(
                    serde_json::json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 9}}),
                ),
                vec![Turn::Press],
            ),
            (
                "an edit: base read, admission",
                Act::Send(serde_json::json!({"SetGroup": {"name": "x", "members": []}})),
                vec![Turn::Edit, Turn::Edit],
            ),
            (
                "an output edit: base read, admission, publish",
                Act::Send(output),
                vec![Turn::Edit, Turn::Edit, Turn::Edit],
            ),
            ("a save", Act::Save, vec![Turn::Edit]),
            ("a new hand", Act::Hand, vec![Turn::Press]),
            ("a let-go", Act::LetGo, vec![Turn::Press]),
            ("Stop", Act::Stop, vec![Turn::Press]),
        ];
        for (name, act, turns) in cases {
            let (_engine, _wakes, api, _front) = desk(1, &[], []);
            match act {
                Act::Send(command) => {
                    let command = serde_json::from_value(command).unwrap();
                    let _ = send(&api, command, Hand::ENGINE).await;
                }
                Act::Save => {
                    let _ = api.begin_save(Ok(show::Destination::Current)).await.await;
                }
                Act::Hand => {
                    let _ = api.hand().await;
                }
                Act::LetGo => api.let_go(Hand::ENGINE).await,
                Act::Stop => api.stopping().await,
            }
            assert_eq!(*api.turns.lock().unwrap(), turns, "{name}");
        }
    }

    /// A row of the order table: its name, the turn that holds the front, the queued turns,
    /// the order at the front.
    type Row = (
        &'static str,
        Turn,
        &'static [(&'static str, Turn)],
        &'static [&'static str],
    );

    /// Rows O1 to O7 and Q of docs/history/process/plans/530.md: with the front held, the queued turns get it in
    /// this order. Each turn is polled by hand, once, with a waker that does nothing: a
    /// pending poll is the turn in the queue of a lock (tokio's `Mutex` is first in, first
    /// out). No clock, no other task.
    #[tokio::test]
    async fn a_press_turn_goes_before_queued_edit_turns() {
        use Turn::{Edit, Press};
        // (row, the turn that holds the front, the queued turns in the order of their first
        // poll, the order at the front)
        let cases: [Row; 7] = [
            (
                "O1",
                Press,
                &[("a", Edit), ("b", Edit), ("p", Press)],
                &["a", "p", "b"],
            ),
            (
                "O2",
                Edit,
                &[("a", Edit), ("b", Edit), ("p", Press)],
                &["p", "a", "b"],
            ),
            ("O3", Press, &[("p", Press), ("a", Edit)], &["p", "a"]),
            ("O4", Press, &[("a", Edit), ("p", Press)], &["a", "p"]),
            (
                "O5",
                Press,
                &[("p", Press), ("q", Press), ("a", Edit)],
                &["p", "q", "a"],
            ),
            (
                "O6",
                Press,
                &[("a", Edit), ("b", Edit), ("c", Edit), ("p", Press)],
                &["a", "p", "b", "c"],
            ),
            (
                "O7",
                Edit,
                &[("a", Edit), ("p", Press), ("b", Edit)],
                &["p", "a", "b"],
            ),
        ];
        let (_engine, _wakes, api, _front) = desk(1, &[], []);
        let mut context = Context::from_waker(Waker::noop());
        for (row, holder, queued, order) in cases {
            let held = api.turn(holder).await;
            let mut waiting: Vec<_> = queued
                .iter()
                .map(|(name, kind)| (*name, Box::pin(api.turn(*kind))))
                .collect();
            for (name, turn) in &mut waiting {
                let first = turn.as_mut().poll(&mut context);
                assert!(first.is_pending(), "{row}: {name} waits");
            }
            drop(held);
            let mut seen = Vec::new();
            while !waiting.is_empty() {
                let mut ready = Vec::new();
                for (at, (name, turn)) in waiting.iter_mut().enumerate() {
                    if let Poll::Ready(given) = turn.as_mut().poll(&mut context) {
                        ready.push((at, *name, given));
                    }
                }
                assert_eq!(ready.len(), 1, "{row}: one turn after {seen:?}");
                let (at, name, given) = ready.remove(0);
                seen.push(name);
                drop(waiting.remove(at));
                drop(given);
            }
            assert_eq!(seen, order, "{row}");
        }
    }

    /// Failure list row 5 and row O1 of docs/history/process/plans/530.md: a press turn holds the front, edit turns
    /// a and b queue, then a press. When the holder and a give the front back, one poll
    /// admits the press, before b, and the press is in the very next frame.
    #[tokio::test]
    async fn a_press_behind_an_edit_turn_is_in_the_very_next_frame() {
        let (mut engine, wakes, api, _front) = desk(1, &[], []);
        let mut context = Context::from_waker(Waker::noop());
        let held = api.turn(Turn::Press).await;
        let mut a = Box::pin(api.turn(Turn::Edit));
        let mut b = Box::pin(api.turn(Turn::Edit));
        assert!(a.as_mut().poll(&mut context).is_pending(), "a waits");
        assert!(b.as_mut().poll(&mut context).is_pending(), "b waits");
        let mut credit = None;
        let mut press = Box::pin(api.changing(Turn::Press, &mut credit, |sender| {
            sender.begin_as(Hand::ENGINE, raw(5, 77), &[])
        }));
        assert!(
            press.as_mut().poll(&mut context).is_pending(),
            "the press waits"
        );
        drop(held);
        let Poll::Ready(given) = a.as_mut().poll(&mut context) else {
            panic!("a is next");
        };
        drop(given);
        let admitted = press.as_mut().poll(&mut context);
        assert!(
            matches!(admitted, Poll::Ready(Some(Ok(Begun::Queued)))),
            "the press is admitted before b"
        );
        drop(press);
        assert_eq!(next_frame(&mut engine, &wakes, 5), 77);
    }

    /// Row W of docs/history/process/plans/530.md, while a change waits off the front: a press turn and an edit
    /// turn are each given at once, a press is in the very next frame, and an edit is
    /// accepted.
    async fn no_turn_is_held(
        engine: &mut Engine,
        wakes: &engine::Wakes,
        api: &Arc<Api>,
        case: &str,
    ) {
        let mut context = Context::from_waker(Waker::noop());
        for kind in [Turn::Press, Turn::Edit] {
            let mut turn = Box::pin(api.turn(kind));
            assert!(
                turn.as_mut().poll(&mut context).is_ready(),
                "{case}: a {kind:?} turn waits"
            );
        }
        let mut credit = None;
        let mut press = Box::pin(api.changing(Turn::Press, &mut credit, |sender| {
            sender.begin_as(Hand::ENGINE, raw(5, 77), &[])
        }));
        assert!(
            matches!(
                press.as_mut().poll(&mut context),
                Poll::Ready(Some(Ok(Begun::Queued)))
            ),
            "{case}: the press is admitted"
        );
        drop(press);
        assert_eq!(next_frame(engine, wakes, 5), 77, "{case}");
        let group = serde_json::json!({"SetGroup": {"name": "y", "members": []}});
        let edit = send(api, serde_json::from_value(group).unwrap(), Hand::ENGINE);
        let edited = tokio::time::timeout(Duration::from_secs(10), edit).await;
        assert_eq!(
            edited.expect("hang: the edit waits for a turn"),
            Ok(Reply::Accepted),
            "{case}"
        );
    }

    /// Row W of docs/history/process/plans/530.md: a save that waits for the writer of the show holds no turn.
    #[tokio::test]
    async fn a_save_that_waits_for_the_show_writer_holds_no_turn() {
        let (mut engine, wakes, api, _front) = desk(1, &[], []);
        // The writer is never run: the save waits for it as for a slow disk.
        let (saves, _writer) = show::keep(
            None,
            None,
            api.patch.borrow().clone(),
            api.patch.subscribe(),
            watch::channel(ShowFile::None).0,
            watch::channel(false).1,
        );
        let api = Arc::new(Api {
            saves,
            ..Arc::into_inner(api).unwrap()
        });
        let mut save =
            Box::pin(async { api.begin_save(Ok(show::Destination::Current)).await.await });
        let mut context = Context::from_waker(Waker::noop());
        assert!(
            save.as_mut().poll(&mut context).is_pending(),
            "the save waits"
        );
        no_turn_is_held(&mut engine, &wakes, &api, "a save").await;
    }

    /// A device that takes every frame. Its first route ends only when the test lets it go.
    struct Draining {
        held: Option<(std::sync::mpsc::Sender<()>, std::sync::mpsc::Receiver<()>)>,
    }

    impl engine::Device for Draining {
        fn take(&mut self, _: &[u8]) -> engine::Outcome {
            engine::Outcome::Accepted
        }

        fn finish_route(&mut self) {
            if let Some((entered, release)) = self.held.take() {
                let _ = entered.send(());
                let _ = release.recv();
            }
        }
    }

    /// Row W of docs/history/process/plans/530.md: an output edit that waits for a cutover (T12), and the reroute
    /// before it that waits in `handoff.wait()` for the old route to drain, hold no turn.
    #[tokio::test(flavor = "multi_thread")]
    async fn an_output_edit_that_waits_for_a_cutover_holds_no_turn() {
        let (entered, draining) = std::sync::mpsc::channel();
        let (release, released) = std::sync::mpsc::channel();
        let mut held = Some((entered, released));
        let open: engine::Open = Box::new(move |_| Ok(Box::new(Draining { held: held.take() })));
        let (mut engine, sender, wakes) =
            Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
        // declared after the engine, so dropped before it: on an unwind the engine's drop
        // joins a route that waits for this release (#624)
        let release = release;
        wakes.hold().unwrap();
        let (api, _front) = stalled(&mut engine, sender);
        let route = |first: u16| {
            serde_json::from_value::<Command>(serde_json::json!({"SetOutput": {
                "output": 1,
                "kind": {"Ddp": {"address": "127.0.0.1:9", "color": "Rgb"}},
                "universes": {"first": first, "count": 1},
                "rate": null,
            }}))
            .unwrap()
        };
        assert_eq!(
            send(&api, route(1), Hand::ENGINE).await,
            Ok(Reply::Accepted)
        );
        let at = wakes.wake().unwrap();
        let rerouted = tokio::spawn({
            let api = Arc::clone(&api);
            async move { send(&api, route(2), Hand::ENGINE).await }
        });
        tokio::time::timeout(Duration::from_secs(10), async {
            while draining.try_recv().is_err() {
                wakes.wake_at(at).unwrap();
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("hang: the old route does not drain");
        let output = engine::OutputNumber::try_from(1).unwrap();
        let pending = tokio::time::timeout(Duration::from_secs(10), api.turn(Turn::Press))
            .await
            .expect("hang: a press turn waits")
            .publisher
            .sender
            .cutover_pending(output);
        assert!(pending, "the cutover waits for the old route");
        let mut waiting = Box::pin(send(&api, route(1), Hand::ENGINE));
        let mut context = Context::from_waker(Waker::noop());
        assert!(
            waiting.as_mut().poll(&mut context).is_pending(),
            "the output edit waits for the cutover"
        );
        no_turn_is_held(&mut engine, &wakes, &api, "a cutover").await;
        drop(waiting);
        drop(release);
        assert_eq!(rerouted.await.unwrap(), Ok(Reply::Accepted));
    }

    /// The slots of a connection, each with its count: `"editing"`, `"pressing"`, `"later"`,
    /// or a reply.
    fn shape(waiting: &Waiting) -> Vec<String> {
        waiting
            .slots
            .iter()
            .map(|slot| match slot {
                Slot::Ready { reply, times } => {
                    format!("{} x{times}", reply.as_deref().unwrap_or("none"))
                }
                Slot::Working { edit: true } => "editing".to_owned(),
                Slot::Working { edit: false } => "pressing".to_owned(),
                Slot::Later(_) => "later".to_owned(),
            })
            .collect()
    }

    /// The socket table in docs/engine.md (#530): equal ready replies in a row share a slot.
    /// An edit or a read between them keeps them apart; the reply of an edit fills the
    /// oldest edit. The slots go out in order until one waits for the worker; it stays, with the
    /// slots behind it.
    #[test]
    fn a_connection_joins_only_equal_ready_replies_in_a_row() {
        let ready = |reply: &str| Slot::ready(Some(reply.to_owned()));
        let query = || Slot::Later(Later::Query);
        let edit = || Slot::Working { edit: true };
        let press = || Slot::Working { edit: false };
        // (the slots pushed in order, an edit's reply then, the slots, the requests and the
        // edits on the worker, the replies that go out before the first edit, the slots left)
        let cases = [
            (
                vec![ready("a"), ready("a")],
                None,
                vec!["a x2"],
                (0, 0),
                vec!["a x2"],
                vec![],
            ),
            (
                vec![ready("a"), ready("b"), ready("a")],
                None,
                vec!["a x1", "b x1", "a x1"],
                (0, 0),
                vec!["a x1", "b x1", "a x1"],
                vec![],
            ),
            (
                vec![ready("a"), edit(), ready("a")],
                None,
                vec!["a x1", "editing", "a x1"],
                (1, 1),
                vec!["a x1"],
                vec!["editing", "a x1"],
            ),
            (
                vec![ready("a"), query(), ready("a")],
                None,
                vec!["a x1", "later", "a x1"],
                (0, 0),
                vec!["a x1", "read x1", "a x1"],
                vec![],
            ),
            (
                vec![edit(), press()],
                None,
                vec!["editing", "pressing"],
                (2, 1),
                vec![],
                vec!["editing", "pressing"],
            ),
            (
                vec![Slot::ready(None), Slot::ready(None)],
                None,
                vec!["none x2"],
                (0, 0),
                vec!["none x2"],
                vec![],
            ),
            (
                vec![edit(), ready("a"), press()],
                Some("b"),
                vec!["b x1", "a x1", "pressing"],
                (1, 0),
                vec!["b x1", "a x1"],
                vec!["pressing"],
            ),
        ];
        for (pushed, answered, slots, on_worker, sent, left) in cases {
            let mut waiting = Waiting::new();
            for slot in pushed {
                waiting.push(slot);
            }
            if let Some(reply) = answered {
                waiting.answered(Some(reply.to_owned()));
            }
            assert_eq!(shape(&waiting), slots, "{slots:?}");
            assert_eq!((waiting.working, waiting.edits), on_worker, "{slots:?}");
            // One more than the slots: a `next` that never ends gives one too many.
            let given: Vec<_> =
                std::iter::from_fn(|| match waiting.next(|_| Some("read".to_owned())) {
                    Next::Reply(reply, times) => Some((reply, times)),
                    Next::Edit | Next::Empty => None,
                })
                .take(slots.len() + 1)
                .map(|(reply, times)| format!("{} x{times}", reply.as_deref().unwrap_or("none")))
                .collect();
            assert_eq!(given, sent, "{slots:?}");
            assert_eq!(shape(&waiting), left, "{slots:?}: the slots left");
        }
    }

    /// The socket table in docs/engine.md: a press is answered where it is read while the
    /// connection's worker is empty. Else it goes to the worker, as an edit does. Only an
    /// edit or a save is refused while `EDITS` are there.
    #[tokio::test]
    async fn a_press_is_answered_at_once_only_while_the_worker_is_empty() {
        let (_engine, _wakes, api, _front) = desk(1, &[], []);
        let (jobs, mut worker) = mpsc::unbounded_channel();
        let edit = Command::RemoveGroup {
            name: Text::new("front").unwrap(),
        };
        let press = serde_json::json!({"Send": {"command": {"SetMaster": {"level": 128}}}});
        let remove = serde_json::json!({"Send": {"command": {"RemoveGroup": {"name": "front"}}}});
        let accepted = Some(serde_json::json!("Accepted"));
        let too_many =
            Some(serde_json::json!({"Refused": {"reason": {"TooManyEdits": {"most": 32}}}}));
        let master = || Some(Job::Send(Command::SetMaster { level: 128 }));
        // (request, a request on the worker, room for an edit, its reply now, what the
        // worker gets)
        let cases = [
            (&press, false, true, &accepted, None),
            (&press, true, true, &None, master()),
            (&press, true, false, &None, master()),
            (&remove, false, true, &None, Some(Job::Send(edit))),
            (&remove, true, false, &too_many, None),
            (
                &serde_json::json!("RetrySave"),
                true,
                false,
                &too_many,
                None,
            ),
        ];
        for (request, behind, room, now, job) in cases {
            let slot = take(
                &api,
                &request.to_string(),
                &jobs,
                Hand::ENGINE,
                behind,
                room,
            )
            .await;
            let replied = match slot {
                Slot::Ready {
                    reply: Some(reply),
                    times,
                } if times == NonZeroU64::MIN => {
                    Some(serde_json::from_str::<Value>(&reply).unwrap())
                }
                Slot::Working { .. } => None,
                Slot::Ready { .. } | Slot::Later(_) => panic!("{request}: no reply"),
            };
            assert_eq!(&replied, now, "{request} behind {behind}, room {room}");
            assert_eq!(
                worker.try_recv().ok(),
                job,
                "{request} behind {behind}, room {room}"
            );
        }
    }

    #[tokio::test]
    async fn stop_closes_save_admission_even_for_a_job_already_on_the_worker_queue() {
        let (_engine, _wakes, api, _front) = desk(1, &[], []);
        let (waiting, mut held) = mpsc::unbounded_channel();
        let chosen = std::env::temp_dir().join("Friday.bossylights");
        let requests = [
            ("retry", serde_json::json!("RetrySave").to_string()),
            (
                "new show",
                serde_json::json!({"SaveShowAs": {"path": chosen}}).to_string(),
            ),
            (
                "invalid path",
                serde_json::json!({"SaveShowAs":{"path":"relative.bossylights"}}).to_string(),
            ),
        ];

        // This connection read all three requests, but its edit worker has not run them yet.
        for (name, request) in &requests {
            assert!(
                matches!(
                    take(&api, request, &waiting, Hand::ENGINE, false, true).await,
                    Slot::Working { edit: true }
                ),
                "{name}"
            );
        }
        api.stopping().await;
        let (jobs, mut answers) = worker(Arc::clone(&api), Hand::ENGINE);
        for (name, _) in &requests {
            jobs.send(held.try_recv().unwrap()).unwrap();
            assert_eq!(
                answers.recv().await.unwrap().as_deref(),
                Some(r#""Stopping""#),
                "queued before Stop: {name}"
            );
        }

        // Checking even a bad destination must respect Stop if the request is read after it.
        for (name, request) in requests {
            let reply = match take(&api, &request, &jobs, Hand::ENGINE, false, true).await {
                Slot::Working { .. } => answers.recv().await.unwrap(),
                Slot::Ready { reply, .. } => reply,
                Slot::Later(_) => panic!("save deferred to a picture"),
            };
            assert_eq!(reply.as_deref(), Some(r#""Stopping""#), "{name} after Stop");
        }
    }

    #[test]
    fn each_press_pays_as_the_press_table_says() {
        let fixture = serde_json::json!({"Fixture": {"fixture": 1}});
        let channel = serde_json::json!({"universe": 1, "address": 1});
        let grab = serde_json::json!({"generation": 1});
        let play = serde_json::json!({"slot": 0, "generation": 1});
        let intensity = serde_json::json!({"Intensity": 0});
        // (the command on the wire, what it pays: docs/engine.md, the press table)
        let cases = [
            (
                serde_json::json!({"SetIntensity": {"target": fixture, "intensity": 0}}),
                Press::Holds,
            ),
            (
                serde_json::json!({"SetColour": {"target": fixture, "red": 0, "green": 0, "blue": 0}}),
                Press::Holds,
            ),
            (
                serde_json::json!({"SetProperty": {"target": fixture, "value": intensity}}),
                Press::Holds,
            ),
            (
                serde_json::json!({"UpdateGrab": {"grab": grab, "value": intensity}}),
                Press::Holds,
            ),
            (serde_json::json!({"EndGrab": {"grab": grab}}), Press::Holds),
            (
                serde_json::json!({"ReleaseIntensity": {"target": fixture}}),
                Press::Releases,
            ),
            (
                serde_json::json!({"ReleaseColour": {"target": fixture}}),
                Press::Releases,
            ),
            (
                serde_json::json!({"ReleaseProperty": {"target": fixture, "property": "Colour"}}),
                Press::Releases,
            ),
            (serde_json::json!("ReleaseAll"), Press::Releases),
            (
                serde_json::json!({"SetChannel": {"channel": channel, "value": 1}}),
                Press::Free,
            ),
            (
                serde_json::json!({"ReleaseChannel": {"channel": channel}}),
                Press::Free,
            ),
            (serde_json::json!("ReleaseChannels"), Press::Free),
            (serde_json::json!({"Blackout": {"on": true}}), Press::Free),
            (
                serde_json::json!({"SetMaster": {"level": 128}}),
                Press::Free,
            ),
            (
                serde_json::json!({"SetBlackoutLatch": {"on": true}}),
                Press::Free,
            ),
            (serde_json::json!({"StartLook": {"look": 1}}), Press::Free),
            (serde_json::json!({"StopLook": {"play": play}}), Press::Free),
            (serde_json::json!({"EndFlash": {"play": play}}), Press::Free),
            (
                serde_json::json!({"ReleaseHold": {"play": play}}),
                Press::Free,
            ),
            (
                serde_json::json!({"SetInternalTempo": {"bpm": 120}}),
                Press::Free,
            ),
            (serde_json::json!("TapTempo"), Press::Free),
            (serde_json::json!("ReleaseTempo"), Press::Free),
        ];
        for (wire, pays) in cases {
            let command: Command = serde_json::from_value(wire.clone()).unwrap();
            assert_eq!(Press::of(&command), pays, "{wire}");
        }
    }

    /// Letting go of a fader keeps its value (#416), so `EndGrab` pays as a hold: with
    /// history full it is refused, and the spare stays for a release (#524).
    #[tokio::test]
    async fn an_ended_grab_leaves_the_spare_for_release_all() {
        let fixture = Target::Fixture { fixture: 1 };
        let red = engine_core::Value::Colour(engine_core::Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        });
        let (mut engine, wakes, api, mut front) = desk(1, &[], [two_pixels()]);
        let grabbed = Command::SetProperty {
            target: fixture,
            value: red,
        };
        let Ok(Reply::Grabbed { grab }) = send(&api, grabbed, Hand::ENGINE).await else {
            panic!("a grab");
        };
        wakes.wake().unwrap();
        for at in 1..PAID_MOMENTS {
            let at = u16::try_from(at).unwrap();
            assert!(
                send(&api, hold(fixture, u16::MAX - at), Hand::ENGINE)
                    .await
                    .is_ok(),
                "press {at}"
            );
            wakes.wake().unwrap();
        }
        let filled = waiting(&mut front);
        front.kept.extend(filled);
        assert_eq!(free(&api), REVISION, "only the release's spare is left");
        // In order: (history, press, reply, bytes free after it, moments kept, red of pixel 1
        // in the next frame). The grab is live, then `ReleaseAll` lets it go.
        let steps = [
            (
                "behind, full",
                Command::EndGrab { grab },
                Err(Refusal::WorkLimit),
                REVISION,
                0,
                255,
            ),
            ("behind, full", Command::ReleaseAll, Ok(()), 0, 1, 0),
            (
                "behind, full, spare used",
                Command::EndGrab { grab },
                Err(Refusal::WorkLimit),
                0,
                0,
                0,
            ),
            // an ended grab: nothing changes, no moment, its credit comes back
            ("in step", Command::EndGrab { grab }, Ok(()), ALL, 0, 0),
        ];
        for (history, press, reply, left, kept, byte) in steps {
            let case = format!("{history}, {press:?}");
            if history == "in step" {
                pass(&mut engine, &wakes, &mut front, &case);
            }
            let grabs = api.sender.lock().await.sender.grabs_revision();
            let answer = send(&api, press, Hand::ENGINE).await.map(|_| ());
            assert_eq!(answer, reply, "{case}");
            if reply.is_err() {
                let after = api.sender.lock().await.sender.grabs_revision();
                assert_eq!(after, grabs, "{case}: a refused press changes no grab");
            }
            assert_eq!(free(&api), left, "{case}: history");
            let made = waiting(&mut front);
            assert_eq!(made.len(), kept, "{case}: moment");
            front.kept.extend(made);
            assert_eq!(
                next_frame(&mut engine, &wakes, 1),
                byte,
                "{case}: next frame"
            );
        }
    }

    #[test]
    fn history_and_its_spare_are_64_mib_one_revision_of_it_the_spare() {
        let (history, spare) = history();
        assert_eq!(
            (history.available_permits(), spare.available_permits()),
            (ALL - REVISION, REVISION)
        );
    }

    /// A test fixture of 32 lights, one dimmer channel each.
    fn heads_32() -> fixture_library::Fixture {
        let channels: String = (1..=32)
            .map(|at| format!(r#"<Channel Name="Dimmer {at}" Preset="IntensityDimmer"/>"#))
            .collect();
        let mode: String = (0..32)
            .map(|at| format!(r#"<Channel Number="{at}">Dimmer {}</Channel>"#, at + 1))
            .collect();
        let heads: String = (0..32)
            .map(|at| format!("<Head><Channel>{at}</Channel></Head>"))
            .collect();
        let qxf = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
<Manufacturer>Test</Manufacturer><Model>Heads 32</Model><Type>LED Bar (Pixels)</Type>
{channels}<Mode Name="32">{mode}{heads}</Mode></FixtureDefinition>"#
        );
        fixture_library::parse("Test-Heads-32.qxf", qxf.as_bytes()).unwrap()
    }

    #[tokio::test]
    async fn a_stalled_reader_holds_at_most_the_history_of_hold_presses_on_all_16384_lights() {
        // 512 fixtures of 32 lights, 16 a universe over 32 universes: 16,384 lights
        let patch = (0..512u16).map(|at| Command::Patch {
            name: Text::new("bar").unwrap(),
            maker: Text::new("Test").unwrap(),
            model: Text::new("Heads 32").unwrap(),
            mode: Text::new("32").unwrap(),
            at: ChannelNumbers {
                universe: at / 16 + 1,
                address: at % 16 * 32 + 1,
            },
        });
        let members: Vec<engine_core::Member> = (1..=512)
            .map(|fixture| engine_core::Member::Fixture { fixture })
            .collect();
        let group = Command::SetGroup {
            name: Text::new("all").unwrap(),
            members: engine_core::MemberList::Fits(engine_core::Members::new(&members).unwrap()),
        };
        let all = Target::Group {
            group: Text::new("all").unwrap(),
        };
        let (mut engine, wakes, api, mut front) = desk(64, &[heads_32()], patch.chain([group]));
        let mut kept = Vec::new();
        for at in 0..PAID_MOMENTS {
            let at = u16::try_from(at).unwrap();
            assert!(
                send(&api, hold(all, at), Hand::ENGINE).await.is_ok(),
                "press {at}"
            );
            wakes.wake().unwrap();
            kept.extend(waiting(&mut front));
        }
        assert_eq!(kept.len(), PAID_MOMENTS);
        assert!(kept.iter().all(|moment| moment.held.len() == 16_384));
        let held: usize = kept
            .iter()
            .map(|moment| moment.held.len() * size_of::<HeldLight>())
            .sum();
        assert!(held <= ALL, "{held} bytes of held lights");
        assert_eq!(free(&api), REVISION, "only the release's spare is left");
        assert_eq!(
            send(&api, hold(all, u16::MAX), Hand::ENGINE).await,
            Err(Refusal::WorkLimit)
        );
        assert!(
            waiting(&mut front).is_empty(),
            "a refused press keeps no moment"
        );
        // a release still goes, paid from the spare, and keeps all lights but one
        let first = Target::Light { light: 1 };
        assert_eq!(
            send(&api, release(first), Hand::ENGINE).await,
            Ok(Reply::Accepted)
        );
        let released = waiting(&mut front);
        assert_eq!(
            released
                .iter()
                .map(|moment| moment.held.len())
                .collect::<Vec<_>>(),
            [16_383]
        );
        assert_eq!(free(&api), 0);
        // a press that changes no hold is still in the next frame
        assert_eq!(
            send(&api, raw(1, 7), Hand::ENGINE).await,
            Ok(Reply::Accepted)
        );
        assert_eq!(next_frame(&mut engine, &wakes, 1), 7);
        // the reader passes: every byte comes back, a hold press is taken again
        front.kept.extend(kept.into_iter().chain(released));
        pass(&mut engine, &wakes, &mut front, "stalled");
        assert_eq!(free(&api), ALL);
        assert!(send(&api, hold(all, u16::MAX), Hand::ENGINE).await.is_ok());
        wakes.run();
    }
}
