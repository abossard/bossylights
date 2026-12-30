//! The front prepares a command off its lock and admits it under it
//! (`docs/history/looks-slice-3.md`, "Prepare an edit" and "Admit"). A press is admitted
//! while another client's edit is still being prepared. A refused admission, for a stale
//! base, a full queue, an edit the project refuses or a change of the layout prepared
//! before Lock, keeps the project, the patch and the show (what the show file saves) and
//! the next DMX frame. The tick is stepped, so a held tick takes no command and a full
//! queue stays full. Over `/api`, a press needs no thread of the blocking pool, and an
//! edit admitted after `Stop` is refused.

mod common;
mod test_waits;

use common::{
    Heard, Socket, answer, busy, command, connect, on_one_base, open, send, serve, serve_virtual,
    taken,
};
use engine::Unsent;
use engine::{Begun, Engine, Event, QUEUE, Sender, Wakes};
use engine_core::{
    Adapter, ChannelNumbers, Color, Command, Outcome, OutputKind, OutputNumber, PlayId, Refusal,
    Target, Text, UniverseSet, Universes,
};
use engine_core::{GridCell, PLAYS};
use fixture_library::Fixture;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

/// The test definition of a Generic RGB, read when the test is built.
const GENERIC_RGB: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

fn par(address: u16) -> Command {
    par_in("RGB", address)
}

fn par_in(mode: &str, address: u16) -> Command {
    Command::Patch {
        name: text("PAR"),
        maker: text("Generic"),
        model: text("Generic RGB"),
        mode: text(mode),
        at: ChannelNumbers {
            universe: 1,
            address,
        },
    }
}

/// Fixture `fixture` in `red green blue` in the programmer, then `Record`: a new cue
/// stack of every value of the programmer.
fn record(
    sender: &mut Sender,
    library: &[Fixture],
    fixture: u16,
    [red, green, blue]: [u16; 3],
) -> Result<Begun, Refusal> {
    let colour = Command::SetColour {
        target: Target::Fixture { fixture },
        red,
        green,
        blue,
    };
    sender.begin(colour, library).unwrap();
    sender.begin(Command::Record, library)
}

/// As [`record`], then its play released: the cue stack stays saved and does not play.
fn save(sender: &mut Sender, library: &[Fixture], fixture: u16, colour: [u16; 3]) {
    let Ok(Begun::Started { play }) = record(sender, library, fixture, colour) else {
        panic!("the cue plays");
    };
    sender
        .begin(Command::ReleaseHold { play }, library)
        .unwrap();
}

const RED: [u16; 3] = [u16::MAX, 0, 0];
const GREEN: [u16; 3] = [0, u16::MAX, 0];

/// The engine's front, its tick held, and the frames of its fake DMX USB Pro.
struct Front {
    _engine: Engine,
    sender: Sender,
    wakes: Wakes,
    library: Vec<Fixture>,
    heard: Heard,
}

impl Drop for Front {
    fn drop(&mut self) {
        self.wakes.run();
    }
}

/// What a refused admission must keep.
#[derive(Debug, PartialEq)]
struct Kept {
    project: engine_core::Project,
    patch: usize,
    show: usize,
    sent: u64,
}

impl Front {
    /// A PAR at 1:1 in its mode RGB Dimmer, its dimmer at full, cue stack 1 red playing, cue stack 2
    /// green saved. The tick held.
    fn start() -> (Self, PlayId) {
        let heard = Heard::default();
        let opens = open(Some(Arc::clone(&heard)));
        let (engine, sender, wakes) =
            Engine::start_stepped(Universes::new(1).unwrap(), opens).unwrap();
        wakes.hold().unwrap();
        let library = vec![fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).unwrap()];
        let mut front = Self {
            _engine: engine,
            sender,
            wakes,
            library,
            heard,
        };
        let dmx = Command::SetOutput {
            output: OutputNumber::try_from(1).unwrap(),
            kind: OutputKind::DmxUsbPro {
                adapter: Adapter::FIRST,
            },
            universes: UniverseSet::run(1, 1),
            rate: None,
        };
        let Ok(Begun::Opening(opening)) = front.begin(dmx) else {
            panic!("the adapter opens");
        };
        front.sender.finish(opening.open()).unwrap();
        front.begin(par_in("RGB Dimmer", 1)).unwrap();
        save(&mut front.sender, &front.library, 1, RED);
        save(&mut front.sender, &front.library, 1, GREEN);
        // Record releases the programmer: hold the dimmer after it
        let full = Command::SetIntensity {
            target: Target::Fixture { fixture: 1 },
            intensity: u16::MAX,
        };
        front.begin(full).unwrap();
        let Ok(Begun::Started { play }) = front.begin(Command::StartStack {
            stack: 1,
            when: engine_core::When::Now,
            at_once: false,
            level: u8::MAX,
        }) else {
            panic!("cue stack 1 plays");
        };
        assert_eq!(front.frame(), [255, 0, 0], "cue stack 1 plays red");
        (front, play)
    }

    fn begin(&mut self, command: Command) -> Result<Begun, Refusal> {
        self.sender.begin(command, &self.library)
    }

    /// The bytes at 1:1 to 1:3 the adapter got once the tick let three wakes through,
    /// each frame heard: every command admitted before is in it.
    fn frame(&mut self) -> [u8; 3] {
        let mut last = None;
        for _ in 0..3 {
            let heard = self.heard.lock().unwrap().len();
            self.wakes.wake().unwrap();
            loop {
                let frames = self.heard.lock().unwrap();
                if frames.len() > heard {
                    last = frames.last().map(|c| [c[0], c[1], c[2]]);
                    break;
                }
                drop(frames);
                std::thread::yield_now();
            }
        }
        last.unwrap()
    }

    /// The dimmer at 1:4 in the last frame heard.
    fn dimmer(&self) -> u8 {
        self.heard.lock().unwrap().last().map_or(0, |c| c[3])
    }

    fn kept(&self) -> Kept {
        Kept {
            project: self.sender.project(),
            patch: Arc::as_ptr(&self.sender.patch()) as usize,
            show: Arc::as_ptr(&self.sender.show()) as usize,
            sent: self.sender.sent(),
        }
    }

    /// Takes every play slot left with red cue stacks, cue stacks 3 and on: the frame stays red.
    fn fill_plays(&mut self) {
        for stack in 3..3 + PLAYS as u16 - 1 {
            let started = record(&mut self.sender, &self.library, 1, RED);
            assert!(
                matches!(started, Ok(Begun::Started { .. })),
                "cue stack {stack} plays"
            );
        }
    }

    /// Fills the queue with presses that change no byte at 1:1 to 1:3: the next command
    /// that needs a place in it finds none.
    fn fill(&mut self) {
        let press = Command::SetChannel {
            channel: ChannelNumbers {
                universe: 1,
                address: 512,
            },
            value: 0,
        };
        for _ in 0..=QUEUE {
            if self.sender.send(press) == Err(Unsent::Refused(Refusal::QueueFull)) {
                return;
            }
        }
        panic!("the held tick took commands");
    }
}

/// Before the refused command: another client's admitted edit (the base moves on), a full
/// queue, or every play slot taken.
#[derive(Clone, Copy, Debug)]
enum Before {
    Admitted(fn() -> Command),
    Full,
    PlaysFull,
}

/// (what, the command, what came before it, each refusal that is right for it)
type Case = (
    &'static str,
    fn(PlayId) -> Command,
    Before,
    &'static [Refusal],
);

#[test]
fn a_refused_admission_keeps_the_project_the_cue_stacks_and_the_next_frame() {
    let rename = || Command::Rename {
        fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
        name: text("renamed"),
    };
    let record_cue = || Command::Record;
    let lock = || Command::LockExecute { on: true };
    // RGB DDP sends 510 channels of universe 1: a PAR at 1:510 would lose two
    let ddp = || Command::SetOutput {
        output: OutputNumber::try_from(2).unwrap(),
        kind: OutputKind::Ddp {
            address: "127.0.0.1:4048".parse().unwrap(),
            color: Color::Rgb,
        },
        universes: UniverseSet::run(1, 1),
        rate: None,
    };
    let cases: [Case; 11] = [
        // stale base: another client's edit admitted while this one was prepared
        (
            "a record over a renamed patch",
            |_| Command::Record,
            Before::Admitted(rename),
            &[Refusal::Stale],
        ),
        (
            "a start over new cue stacks",
            |_| Command::StartStack {
                stack: 2,
                when: engine_core::When::Now,
                at_once: false,
                level: u8::MAX,
            },
            Before::Admitted(record_cue),
            &[Refusal::Stale],
        ),
        (
            "a move over new cue stacks",
            |_| Command::Move {
                fixtures: engine_core::Fixtures::new(&[1]).unwrap(),
                at: ChannelNumbers {
                    universe: 1,
                    address: 4,
                },
                in_line: false,
            },
            Before::Admitted(record_cue),
            &[Refusal::Stale],
        ),
        (
            "a patch over a new output",
            |_| par(510),
            Before::Admitted(ddp),
            &[Refusal::Stale],
        ),
        // exhausted credits: no place in the queue
        (
            "a record",
            |_| Command::Record,
            Before::Full,
            &[Refusal::QueueFull],
        ),
        (
            "a start",
            |_| Command::StartStack {
                stack: 2,
                when: engine_core::When::Now,
                at_once: false,
                level: u8::MAX,
            },
            Before::Full,
            &[Refusal::QueueFull],
        ),
        (
            "a release",
            |play| Command::ReleaseHold { play },
            Before::Full,
            &[Refusal::QueueFull],
        ),
        (
            "removing a playing cue stack",
            |_| Command::RemoveStack { stack: 1 },
            Before::Full,
            &[Refusal::QueueFull],
        ),
        // every play slot taken
        (
            "a start of another cue stack",
            |_| Command::StartStack {
                stack: 2,
                when: engine_core::When::Now,
                at_once: false,
                level: u8::MAX,
            },
            Before::PlaysFull,
            &[Refusal::PlayFull],
        ),
        // refused edits
        // Lock is not in the show (LOCK-LIVE): a move of a button or a removal of a cue stack
        // (LOCK-REMOVE) prepared before another client's Lock is refused all the same. Over
        // `/api` a stale base prepares again and gets `Locked`.
        (
            "a move of a button prepared before Lock",
            |_| Command::MoveButton {
                stack: 1,
                page: 1,
                cell: GridCell(3, 2),
            },
            Before::Admitted(lock),
            &[Refusal::Stale, Refusal::Locked],
        ),
        (
            "a removal prepared before Lock",
            |_| Command::RemoveStack { stack: 1 },
            Before::Admitted(lock),
            &[Refusal::Stale, Refusal::Locked],
        ),
    ];
    for (name, command, before, refusals) in cases {
        let (mut front, play) = Front::start();
        let command = command(play);
        // An opening dropped unfinished is undone by the next edit (output-cutover T4):
        // the admitted edit stays only while its opening is held.
        let mut opening = None;
        let prepared = match before {
            Before::Full => {
                front.fill();
                front.sender.base().prepare(command, &front.library)
            }
            Before::PlaysFull => {
                front.fill_plays();
                front.sender.base().prepare(command, &front.library)
            }
            Before::Admitted(edit) => {
                let base = front.sender.base();
                opening = Some(front.begin(edit()).unwrap());
                base.prepare(command, &front.library)
            }
        };
        let kept = front.kept();
        let admitted = prepared.and_then(|prepared| front.sender.admit(prepared));
        let refused = admitted.err();
        assert!(
            refused.as_ref().is_some_and(|why| refusals.contains(why)),
            "{name}: refused with {refused:?}, not one of {refusals:?}"
        );
        drop(opening);
        assert_eq!(
            front.kept(),
            kept,
            "{name}: the project, patch and cue stacks stay"
        );
        assert_eq!(
            front.frame(),
            [255, 0, 0],
            "{name}: the next frame stays red"
        );
    }
}

#[test]
fn a_press_is_admitted_while_another_clients_edit_is_prepared() {
    let (mut front, _) = Front::start();
    // client A takes its base; its compile pauses here
    let base = front.sender.base();
    // client B's press goes through meanwhile, into the next frame
    let dim = Command::SetIntensity {
        target: Target::Fixture { fixture: 1 },
        intensity: 0x8080,
    };
    assert!(matches!(front.begin(dim), Ok(Begun::Grabbed { .. })));
    assert_eq!(
        (front.frame(), front.dimmer()),
        ([255, 0, 0], 128),
        "B's press is in the next frame"
    );
    // A's edit, prepared on a base the press did not move, is admitted after it. Record
    // puts B's press in a new cue stack, and the output does not change
    let prepared = base.prepare(Command::Record, &front.library).unwrap();
    assert!(matches!(
        front.sender.admit(prepared),
        Ok(Begun::Started { .. })
    ));
    assert_eq!(
        (front.frame(), front.dimmer()),
        ([255, 0, 0], 128),
        "A's cue stack holds B's press"
    );
}

/// (what, then what, the frame after)
type Then = (&'static str, fn(&mut Front, PlayId), [u8; 3]);

#[test]
fn with_every_play_slot_taken_a_release_and_a_fresh_start_need_only_room_in_the_queue() {
    let cases: [Then; 2] = [
        (
            "a release frees a slot for cue stack 2",
            |front, play| {
                let release = front.begin(Command::ReleaseHold { play });
                assert!(matches!(release, Ok(Begun::Queued)));
                let started = front.begin(Command::StartStack {
                    stack: 2,
                    when: engine_core::When::Now,
                    at_once: false,
                    level: u8::MAX,
                });
                assert!(matches!(started, Ok(Begun::Started { .. })));
            },
            [0, 255, 0],
        ),
        (
            "a fresh start of cue stack 1 takes its own slot",
            |front, play| {
                let started = front.begin(Command::StartStack {
                    stack: 1,
                    when: engine_core::When::Now,
                    at_once: false,
                    level: u8::MAX,
                });
                let Ok(Begun::Started { play: again }) = started else {
                    panic!("cue stack 1 starts again: {:?}", started.err());
                };
                assert_eq!(again.slot(), play.slot());
            },
            [255, 0, 0],
        ),
    ];
    for (name, then, frame) in cases {
        let (mut front, play) = Front::start();
        front.fill_plays();
        then(&mut front, play);
        assert_eq!(front.frame(), frame, "{name}");
    }
}

/// A runtime whose blocking pool has one thread, which [`busy`] can take.
fn one_blocking_thread() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(1)
        .enable_all()
        .build()
        .unwrap()
}

/// A served engine on a stepped clock, its tick held, the frames of its fake DMX USB Pro
/// in `heard`. A PAR at 1:1 held at full, cue stack 3 blue playing, then cue stack 1 red playing as
/// `play`, cue stack 2 green saved.
struct Served {
    socket: Socket,
    wakes: Wakes,
    heard: Heard,
    /// Frames handed to the adapter whose outcome is still due.
    out: usize,
    /// Frames the adapter accepted. The fake port hears them in order.
    accepted: usize,
    play: PlayId,
}

impl Drop for Served {
    fn drop(&mut self) {
        self.wakes.run();
    }
}

impl Served {
    async fn start() -> Self {
        let heard = Heard::default();
        let opens = open(Some(Arc::clone(&heard)));
        let (engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(1).unwrap(), opens).unwrap();
        let library = [fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).unwrap()];
        let dmx = Command::SetOutput {
            output: OutputNumber::try_from(1).unwrap(),
            kind: OutputKind::DmxUsbPro {
                adapter: Adapter::FIRST,
            },
            universes: UniverseSet::run(1, 1),
            rate: None,
        };
        let Ok(Begun::Opening(opening)) = sender.begin(dmx, &library) else {
            panic!("the adapter opens");
        };
        sender.finish(opening.open()).unwrap();
        sender.begin(par(1), &library).unwrap();
        save(&mut sender, &library, 1, RED);
        save(&mut sender, &library, 1, GREEN);
        save(&mut sender, &library, 1, [0, 0, u16::MAX]);
        // Record releases the programmer: hold the intensity after it
        let full = Command::SetIntensity {
            target: Target::Fixture { fixture: 1 },
            intensity: u16::MAX,
        };
        sender.begin(full, &library).unwrap();
        // cue stack 3 blue plays under cue stack 1 red, the later start
        let start = |stack| Command::StartStack {
            stack,
            when: engine_core::When::Now,
            at_once: false,
            level: u8::MAX,
        };
        let Ok(Begun::Started { .. }) = sender.begin(start(3), &library) else {
            panic!("cue stack 3 plays");
        };
        let Ok(Begun::Started { play }) = sender.begin(start(1), &library) else {
            panic!("cue stack 1 plays");
        };
        // served while the clock runs: the server's first picture needs a wake
        let socket = connect(serve(engine, sender, None).await).await;
        wakes.hold().unwrap();
        let mut served = Self {
            socket,
            wakes,
            heard,
            out: 0,
            accepted: 0,
            play,
        };
        served.count_frames();
        // wake_at never goes back, so zero keeps the clock at the last free wake.
        served.settle(Duration::ZERO);
        assert_eq!(served.first_frame(), [255, 0, 0], "cue stack 1 plays red");
        served
    }

    /// Counts the outcomes and returns how many frames were handed over since the last read.
    fn count_frames(&mut self) -> usize {
        let mut handed = 0;
        for event in self.wakes.events() {
            match event {
                Event::Handed { .. } => {
                    self.out += 1;
                    handed += 1;
                }
                Event::Came { outcome, .. } => {
                    self.out -= 1;
                    self.accepted += usize::from(outcome == Outcome::Accepted);
                }
                Event::Counted { .. } => {}
            }
        }
        handed
    }

    /// Collects outcomes without advancing the clock, then waits to hear every accepted frame.
    fn settle(&mut self, at: Duration) {
        while self.out != 0 {
            self.wakes.wake_at(at).unwrap();
            assert_eq!(self.count_frames(), 0, "an early wake handed a frame");
        }
        while self.heard.lock().unwrap().len() != self.accepted {
            std::thread::yield_now();
        }
    }

    /// Reads slots 1 to 3 of the very next frame. The port is idle before each press.
    fn first_frame(&mut self) -> [u8; 3] {
        let before = self.accepted;
        let at = loop {
            let at = self.wakes.wake().unwrap();
            let handed = self.count_frames();
            if handed != 0 {
                assert_eq!(handed, 1, "one frame at the first due wake");
                break at;
            }
        };
        self.settle(at);
        assert_eq!(
            self.accepted,
            before + 1,
            "the adapter must accept the first frame"
        );
        let frames = self.heard.lock().unwrap();
        let frame = &frames[self.accepted - 1];
        [frame[0], frame[1], frame[2]]
    }
}

/// The name of a reply: `"Accepted"`, or its one key.
fn named(reply: &Value) -> String {
    match reply {
        Value::String(name) => name.clone(),
        Value::Object(fields) => fields.keys().next().cloned().unwrap_or_default(),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::Array(_) => reply.to_string(),
    }
}

/// @SHOW-OPEN @SHOW-NEW: New clears the patch and the programmer. Open restores
/// the saved patch, not the held intensity. In virtual time the first picture after
/// each request shows the result.
#[tokio::test]
async fn the_first_picture_after_admission_shows_the_patch_and_the_hold() {
    // The server answers Query after the preceding request completes. If it omits
    // the picture, the refusal of null arrives in its place on this connection.
    async fn admitted(desk: &mut Socket, request: Value, expected: &str) -> Value {
        send(desk, &request).await;
        send(desk, &json!("Query")).await;
        send(desk, &Value::Null).await;

        let reply = answer(desk).await;
        if expected == "Grabbed" {
            assert!(reply["Grabbed"]["grab"].is_object(), "{request}: {reply}");
        } else {
            assert_eq!(reply, expected, "{request}");
        }
        let mut next = answer(desk).await;
        assert!(
            next["Picture"].is_object(),
            "{request}: expected Picture, got {next}"
        );
        assert_eq!(
            answer(desk).await,
            json!({"Refused": {"reason": "NotACommand"}})
        );
        next["Picture"].take()
    }

    // Load the garage rig without giving the server a file to save to.
    let garage = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/garage.bossylights");
    let (engine, mut sender, clock) =
        engine_server::Virtual::start(Universes::new(5).unwrap()).unwrap();
    assert_eq!(
        engine_server::show::open(&garage, &mut sender).unwrap(),
        engine_core::ShowFile::Kept
    );
    let address = common::serve_virtual(engine, sender, clock, None).await;
    let mut desk = connect(address).await;

    // Move the UV wash from 1/27 to 1/100, then hold its intensity there.
    let change = |command: Value| json!({"Send": {"command": command}});
    let edit = json!({"Move": {"fixtures": [3], "at": {"universe": 1, "address": 100}}});
    let moved = admitted(&mut desk, change(edit), "Accepted").await;
    assert_eq!(moved["patch"][2]["address"], 100);
    assert_eq!(moved["lights"], json!([]));
    assert_eq!(moved["frame"][0][99], 0);

    let hold =
        json!({"SetIntensity": {"target": {"Fixture": {"fixture": 3}}, "intensity": 0x8080}});
    let lit = admitted(&mut desk, change(hold), "Grabbed").await;
    let frame = moved["state"]["frame"].as_u64().unwrap();
    assert_eq!(lit["state"]["frame"], frame + 1);
    assert_eq!(lit["patch"][2]["address"], 100);
    assert_eq!(lit["lights"][0]["light"], moved["patch"][2]["first"]);
    assert_eq!(lit["lights"][0]["intensity"], 0x8080);
    assert_eq!(lit["frame"][0][99], 128);

    let folder = tempfile::tempdir().unwrap();
    let first = folder.path().join("Friday.bossylights");
    let second = folder.path().join("Saturday.bossylights");
    let saved = admitted(
        &mut desk,
        json!({"SaveShowAs": {"path": first}}),
        "Accepted",
    )
    .await;
    assert_eq!(saved["show"], "Kept");
    assert_eq!(saved["patch"][2]["address"], 100);
    assert_eq!(saved["frame"][0][99], 128);

    let empty = admitted(&mut desk, json!({"NewShow": {"path": second}}), "Accepted").await;
    assert_eq!(empty["show"], "Kept");
    assert_eq!(empty["patch"], json!([]));
    assert_eq!(empty["frame"][0][99], 0);
    assert_eq!(empty["frame"][0][20], 0);

    // Open restores the patch and the Mover's home value at 1/21, not the live hold.
    let opened = admitted(&mut desk, json!({"OpenShow": {"path": first}}), "Accepted").await;
    assert_eq!(opened["show"], "Kept");
    assert_eq!(opened["patch"][2]["address"], 100);
    assert_eq!(opened["frame"][0][20], 5);
    assert_eq!(opened["frame"][0][99], 0);
}

/// @SHOW-OPEN @SHOW-RECENT: A press changes only the channel. Save as changes
/// Recent files without a new frame. The subscriber must get both updates.
#[test]
fn a_subscriber_gets_the_held_channel_and_then_only_the_new_recent_files() {
    use futures_util::StreamExt;
    use tokio::sync::Notify;

    // After publication, the idle executor has no ready watch left to take.
    // An unfinished write still precedes the refusal on this socket.
    async fn change(desk: &mut Socket, idle: &Notify) -> Value {
        idle.notified().await;
        send(desk, &Value::Null).await;
        let message = desk.next().await.unwrap().unwrap();
        let mut reply: Value = serde_json::from_str(message.to_text().unwrap()).unwrap();
        assert!(
            reply["Changed"].is_object(),
            "expected Changed, got {reply}"
        );
        reply["Changed"].take()
    }

    let idle = Arc::new(Notify::new());
    let signal = Arc::clone(&idle);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .start_paused(true)
        .on_thread_park(move || signal.notify_waiters())
        .build()
        .unwrap();
    runtime.block_on(async {
        // No periodic read can publish another device search during a save.
        let _pause = busy().await;
        let garage = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/garage.bossylights");
        let (engine, mut sender, clock) =
            engine_server::Virtual::start(Universes::new(5).unwrap()).unwrap();
        assert_eq!(
            engine_server::show::open(&garage, &mut sender).unwrap(),
            engine_core::ShowFile::Kept
        );
        let address = common::serve_virtual(engine, sender, clock, None).await;
        let folder = tempfile::tempdir().unwrap();
        let first = folder.path().join("Friday.bossylights");
        let second = folder.path().join("Saturday.bossylights");
        let save = |path: &Path| json!({"SaveShowAs": {"path": path}});
        let mut writer = connect(address).await;
        send(&mut writer, &save(&first)).await;
        assert_eq!(answer(&mut writer).await, "Accepted");

        let mut desk = connect(address).await;
        send(&mut desk, &json!("Subscribe")).await;
        send(&mut desk, &Value::Null).await;
        let picture = answer(&mut desk).await;
        let frame = picture["Picture"]["state"]["frame"].as_u64().unwrap();
        let refused = json!({"Refused": {"reason": "NotACommand"}});
        assert_eq!(answer(&mut desk).await, refused);

        let set = json!({"SetChannel": {"channel": {"universe": 1, "address": 100}, "value": 91}});
        assert_eq!(command(&mut desk, set).await, "Accepted");
        // The inline press publishes before Accepted and sends its delta after it.
        let held = change(&mut desk, &idle).await;
        assert_eq!(held["state"]["frame"], frame + 1);
        assert_eq!(
            held["channels"],
            json!([{"universe": 1, "address": 100, "value": 91}])
        );
        assert_eq!(held["frame"][0][99], 91);
        assert_eq!(held.get("recent_files"), Some(&Value::Null));
        assert_eq!(answer(&mut desk).await, refused);

        // Save as changes Recent files without a frame. Only the writer gets Accepted.
        send(&mut writer, &save(&second)).await;
        assert_eq!(answer(&mut writer).await, "Accepted");
        let saved = change(&mut desk, &idle).await;
        assert_eq!(saved["state"]["frame"], frame + 1);
        assert_eq!(
            saved["recent_files"],
            json!([first.canonicalize().unwrap()])
        );
    });
}

/// (what, the press, the reply's name, the bytes at 1:1 to 1:3 in the first frame after it)
type Press = (&'static str, fn(PlayId) -> Value, &'static str, [u8; 3]);

#[test]
fn a_press_over_the_api_is_in_the_first_frame_after_it_while_the_blocking_pool_is_busy() {
    let cases: [Press; 5] = [
        (
            "a colour in the programmer",
            |_| {
                json!({"SetColour": {"target": {"Fixture": {"fixture": 1}},
                    "red": 0, "green": 65535, "blue": 0}})
            },
            "Grabbed",
            [0, 255, 0],
        ),
        (
            "a channel held",
            |_| json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 91}}),
            "Accepted",
            [91, 0, 0],
        ),
        (
            "a start of cue stack 2",
            |_| json!({"StartStack": {"stack": 2}}),
            "Started",
            [0, 255, 0],
        ),
        (
            "a release of cue stack 1",
            |play| json!({"ReleaseHold": {"play": play}}),
            "Accepted",
            [0, 0, 255],
        ),
        (
            "a blackout",
            |_| json!({"Blackout": {"on": true}}),
            "Accepted",
            [0, 0, 0],
        ),
    ];
    let runtime = one_blocking_thread();
    for (name, press, reply, frame) in cases {
        runtime.block_on(async {
            let mut served = Served::start().await;
            let release = busy().await;
            let press = json!({"Send": {"command": press(served.play)}});
            send(&mut served.socket, &press).await;
            let answered = answer(&mut served.socket).await;
            assert_eq!(named(&answered), reply, "{name}: {answered}");
            assert_eq!(served.first_frame(), frame, "{name}");
            drop(release);
            send(&mut served.socket, &json!("Stop")).await;
        });
    }
}

#[test]
fn an_edit_admitted_after_stop_is_answered_stopping_so_every_accepted_one_is_saved() {
    // (the name of the group, its fixture): a group that the patch takes, and one of a fixture
    // that is not patched. The test waits for the name of the group.
    let cases = [("a group", 1), ("a group of nothing patched", 9)];
    let runtime = one_blocking_thread();
    for (case, (name, fixture)) in cases.into_iter().enumerate() {
        runtime.block_on(async {
            let file = std::env::temp_dir().join(format!(
                "bossylights-admit-{}-stop-{case}.json",
                std::process::id()
            ));
            let _ = std::fs::remove_file(&file);
            let definitions =
                Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixture-library/tests/definitions");
            let (engine, sender) = Engine::start(Universes::new(1).unwrap()).unwrap();
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let served = tokio::spawn(engine_server::serve(
                listener,
                engine,
                sender,
                Some(definitions),
                Some(engine_server::show::Source::File(file.clone())),
            ));
            let (mut a, mut b) = (connect(address).await, connect(address).await);
            let par = json!({"Patch": {
                "name": "PAR", "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
                "at": {"universe": 1, "address": 1},
            }});
            loop {
                let reply = command(&mut a, par.clone()).await;
                if reply != json!({"Refused": {"reason": "NoSuchFixture"}}) {
                    assert_eq!(reply, json!({"Patched": {"fixture": 1}}));
                    break;
                }
            }
            let group =
                json!({"SetGroup": {"name": "PARs", "members": [{"Fixture": {"fixture": 1}}]}});
            assert_eq!(command(&mut a, group).await, json!("Accepted"));
            common::wait_for_saves(&mut a).await;
            common::saved_text(&file, "\"PARs\"");
            // A's group is prepared on the blocking pool, which is busy: it waits there until
            // the release
            let release = busy().await;
            let group =
                json!({"SetGroup": {"name": name, "members": [{"Fixture": {"fixture": fixture}}]}});
            send(&mut a, &json!({"Send": {"command": group}})).await;
            while !engine_server::handed_to_the_pool(name) {
                tokio::task::yield_now().await;
            }
            // B stops the engine: the last save is taken now
            send(&mut b, &json!("Stop")).await;
            assert_eq!(answer(&mut b).await, json!("Stopping"));
            drop(release);
            let replied = answer(&mut a).await;
            drop(served.await.unwrap().unwrap());
            let saved: Value =
                serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
            let groups = saved["groups"].as_array().unwrap();
            assert_eq!(
                (replied, groups.len(), &groups[0]["name"]),
                (json!("Stopping"), 1, &json!("PARs")),
                "{name}: an edit answered after the last save is answered Stopping"
            );
            let _ = std::fs::remove_file(&file);
        });
    }
}

/// A runtime whose tasks take turns on 1 thread, and whose blocking pool has 1 thread: so the edits of
/// [`on_one_base`] are admitted in their order.
fn in_order() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_current_thread()
        .max_blocking_threads(1)
        .enable_all()
        .build()
        .unwrap()
}

/// A served desk in virtual time with a strip of `count` pixels at 1:1.
async fn pixels(count: u16) -> (SocketAddr, Socket) {
    let (engine, sender, clock) = engine_server::Virtual::start(Universes::ONE).unwrap();
    let address = serve_virtual(engine, sender, clock, None).await;
    let mut desk = connect(address).await;
    let strip = json!({"PatchStrip": {"name": "LED", "pixels": count, "color": "Rgb",
        "at": {"universe": 1, "address": 1}}});
    assert_eq!(
        command(&mut desk, strip).await,
        json!({"Patched": {"fixture": 1}})
    );
    (address, desk)
}

fn colour(light: u16, [red, green, blue]: [u16; 3]) -> Value {
    json!({"SetColour": {"target": {"Light": {"light": light}},
        "red": red, "green": green, "blue": blue}})
}

const BLUE: [u16; 3] = [0, 0, u16::MAX];

async fn picture(desk: &mut Socket) -> Value {
    send(desk, &json!("Query")).await;
    answer(desk).await["Picture"].take()
}

/// The first `N` channels of the last frame.
async fn sent<const N: usize>(desk: &mut Socket) -> [u8; N] {
    let picture = picture(desk).await;
    std::array::from_fn(|at| picture["frame"][0][at].as_u64().unwrap() as u8)
}

/// Records each of `cues` as a cue of cue stack 1, with its colour on light 1. The programmer holds
/// white after it.
async fn recorded(desk: &mut Socket, cues: &[[u8; 3]]) {
    let max = |bytes: [u8; 3]| bytes.map(|byte| u16::from(byte) * 257);
    for (at, cue) in cues.iter().enumerate() {
        assert!(taken(&command(desk, colour(1, max(*cue))).await));
        let record = match at {
            0 => json!("Record"),
            _ => json!({"RecordCue": {"stack": 1}}),
        };
        let reply = command(desk, record).await;
        assert!(reply.get("Refused").is_none(), "{reply}");
    }
    assert!(taken(&command(desk, colour(1, [u16::MAX; 3])).await));
}

/// The reply to an edit that is refused for `reason`, or taken.
fn reply_of(refused: Option<&str>) -> Value {
    refused.map_or_else(
        || json!("Accepted"),
        |reason| json!({"Refused": {"reason": reason}}),
    )
}

/// The operator sees a cue at a place and changes it. When another client moves the cue first, or removes
/// a cue before it, the change is of the cue that the operator saw, also between 2 equal cues. When this
/// cue is gone, the change is refused and the cue at its place stays. Go gives the cues at the output.
#[test]
fn an_edit_of_a_cue_never_changes_the_cue_that_another_client_put_at_its_place() {
    let remove = |cue| json!({"RemoveCue": {"stack": 1, "cue": cue}});
    let to = |cue, to| json!({"MoveCue": {"stack": 1, "cue": cue, "to": to}});
    let light = json!({"Light": {"light": 1}});
    let update_at =
        |cue| json!({"UpdateCue": {"stack": 1, "cue": cue, "property": "Colour", "target": light}});
    let update = update_at(1);
    let group = json!({"SetGroup": {"name": "LEDs", "members": [{"Fixture": {"fixture": 1}}]}});
    let record = json!({"RecordCue": {"stack": 1}});
    let [red, green, blue, white] = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255; 3]];
    let three = [red, green, blue];
    let twins = [red, red, blue];
    let gone = Some("NotInShow");
    // (the cues, the edit of the other client, the edit that comes second, why it is refused, the cues
    // after it)
    let mut cases = vec![
        (
            "red is moved, remove red",
            three,
            to(1, 3),
            remove(1),
            None,
            vec![green, blue],
        ),
        (
            "the first of 2 equal cues is moved, Update it",
            twins,
            to(1, 3),
            update.clone(),
            None,
            vec![red, blue, white],
        ),
        (
            "the first of 2 equal cues is moved, Update the second",
            twins,
            to(1, 3),
            update_at(2),
            None,
            vec![white, blue, red],
        ),
        (
            "a new group, remove red",
            three,
            group.clone(),
            remove(1),
            None,
            vec![green, blue],
        ),
        (
            "a new group, Update red",
            three,
            group,
            update.clone(),
            None,
            vec![white, green, blue],
        ),
        (
            "blue is gone, remove red",
            three,
            remove(3),
            remove(1),
            None,
            vec![green],
        ),
        (
            "a new cue, remove red",
            three,
            record,
            remove(1),
            None,
            vec![green, blue, white],
        ),
        (
            "red is white now, remove it",
            three,
            update.clone(),
            remove(1),
            None,
            vec![green, blue],
        ),
        (
            "the cue stack is gone, remove red",
            three,
            json!({"RemoveStack": {"stack": 1}}),
            remove(1),
            Some("NoSuchStack"),
            vec![],
        ),
        (
            "1 of 2 equal cues is gone, remove the first",
            twins,
            remove(1),
            remove(1),
            gone,
            vec![red, blue],
        ),
        (
            "1 of 2 equal cues is gone, remove the second",
            twins,
            remove(1),
            remove(2),
            None,
            vec![blue],
        ),
        (
            "blue is gone, remove 1 of 2 equal cues",
            twins,
            remove(3),
            remove(1),
            None,
            vec![red],
        ),
    ];
    let edits_of_red = [
        ("red is gone, remove red", remove(1)),
        ("red is gone, move red", to(1, 2)),
        ("red is gone, Update red", update),
        (
            "red is gone, Fade in of red",
            json!({"SetFadeIn": {"stack": 1, "cue": 1, "seconds": 5}}),
        ),
        (
            "red is gone, Hold of red",
            json!({"SetHold": {"stack": 1, "cue": 1, "seconds": 5}}),
        ),
        (
            "red is gone, note of red",
            json!({"SetNote": {"stack": 1, "cue": 1, "note": "red"}}),
        ),
    ];
    let after = [green, blue];
    cases.extend(
        edits_of_red.map(|(case, edit)| (case, three, remove(1), edit, gone, after.into())),
    );
    let runtime = in_order();
    let mut wrong = Vec::new();
    for (case, before, first, second, refused, cues) in cases {
        runtime.block_on(async {
            let (address, mut desk) = pixels(2).await;
            recorded(&mut desk, &before).await;
            let timing = json!({"SetTiming": {"stack": 1, "timing": "Cue"}});
            assert_eq!(command(&mut desk, timing).await, "Accepted");

            let pool = busy().await;
            let [mut one, mut two] = on_one_base(address, case, [first, second]).await;
            drop(pool);
            let replies = [answer(&mut one).await, answer(&mut two).await];

            assert!(taken(&command(&mut desk, json!("ReleaseAll")).await));
            let start = command(&mut desk, json!({"StartStack": {"stack": 1}})).await;
            assert_eq!(
                start.get("Refused").is_some(),
                cues.is_empty(),
                "{case}: {start}"
            );
            let count = picture(&mut desk).await["cues"].as_array().unwrap().len();
            let mut plays = Vec::new();
            for _ in 0..count {
                common::advance(address, 100).await;
                plays.push(sent::<3>(&mut desk).await);
                let go = json!({"Go": {"stack": 1}});
                assert_eq!(command(&mut desk, go).await, "Accepted");
            }
            if replies[0].get("Refused").is_some()
                || replies[1] != reply_of(refused)
                || plays != cues
            {
                wrong.push(format!(
                    "{case}: {replies:?}, the cues {plays:?}, not {cues:?}"
                ));
            }
            send(&mut desk, &json!("Stop")).await;
            answer(&mut desk).await;
        });
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// The FX of a cue have places too. A change of an FX is for the FX that the operator saw, in the cue
/// that the operator saw, or it is refused and changes no other FX.
#[test]
fn an_edit_of_an_fx_never_changes_the_fx_that_another_client_put_at_its_place() {
    let remove = |at| json!({"RemoveFx": {"stack": 1, "cue": 1, "at": at}});
    let to = |at, to| json!({"MoveFx": {"stack": 1, "cue": 1, "at": at, "to": to}});
    let size = |cue, at, size: u8| json!({"SetFx": {"stack": 1, "cue": cue, "at": at, "change": {"Size": size}}});
    let add = |cue| json!({"AddFx": {"stack": 1, "cue": cue, "group": "LEDs"}});
    let remove_cue = json!({"RemoveCue": {"stack": 1, "cue": 1}});
    let stale = Some("Stale");
    let three = [10, 20, 30];
    let twins = [10, 10, 30];
    let with_green = |sizes: &[u8]| vec![sizes.to_vec(), vec![40]];
    // (the sizes of the FX of the red cue, the edit of the other client, the edit that comes second, why
    // it is refused, the sizes of the FX of each cue after it). The FX of the green cue has the size 40.
    let cases = [
        (
            "FX 1 is gone, remove it",
            three,
            remove(1),
            remove(1),
            stale,
            with_green(&[20, 30]),
        ),
        (
            "FX 1 is gone, set its size",
            three,
            remove(1),
            size(1, 1, 50),
            stale,
            with_green(&[20, 30]),
        ),
        (
            "FX 1 is gone, move it",
            three,
            remove(1),
            to(1, 2),
            stale,
            with_green(&[20, 30]),
        ),
        (
            "FX 1 is moved, remove it",
            three,
            to(1, 3),
            remove(1),
            stale,
            with_green(&[20, 30, 10]),
        ),
        (
            "FX 1 has another size, remove it",
            three,
            size(1, 1, 50),
            remove(1),
            None,
            with_green(&[20, 30]),
        ),
        (
            "FX 3 is gone, set the size of FX 1",
            three,
            remove(3),
            size(1, 1, 50),
            None,
            with_green(&[50, 20]),
        ),
        (
            "a new FX, set the size of FX 1",
            three,
            add(1),
            size(1, 1, 50),
            None,
            with_green(&[50, 20, 30, 100]),
        ),
        (
            "1 of 2 equal FX is gone, remove the first",
            twins,
            remove(1),
            remove(1),
            stale,
            with_green(&[10, 30]),
        ),
        (
            "the cue is gone, remove its FX 1",
            three,
            remove_cue.clone(),
            remove(1),
            Some("NotInShow"),
            vec![vec![40]],
        ),
        (
            "the cue is gone, set the size of its FX 1",
            three,
            remove_cue.clone(),
            size(1, 1, 50),
            Some("NotInShow"),
            vec![vec![40]],
        ),
        (
            "the cue is gone, add an FX",
            three,
            remove_cue,
            add(1),
            Some("NotInShow"),
            vec![vec![40]],
        ),
    ];
    let runtime = in_order();
    let mut wrong = Vec::new();
    for (case, before, first, second, refused, after) in cases {
        runtime.block_on(async {
            let (address, mut desk) = pixels(2).await;
            recorded(&mut desk, &[[255, 0, 0], [0, 255, 0]]).await;
            let group =
                json!({"SetGroup": {"name": "LEDs", "members": [{"Fixture": {"fixture": 1}}]}});
            let mut edits = vec![group, add(2), size(2, 1, 40)];
            for (at, of) in (1..).zip(before) {
                edits.extend([add(1), size(1, at, of)]);
            }
            for edit in edits {
                assert_eq!(command(&mut desk, edit).await, "Accepted", "{case}");
            }

            let pool = busy().await;
            let [mut one, mut two] = on_one_base(address, case, [first, second]).await;
            drop(pool);
            let replies = [answer(&mut one).await, answer(&mut two).await];

            let cues = picture(&mut desk).await["cues"].take();
            let sizes = |stack: &Value| {
                let layers = stack["cue"]["fx"].as_array().unwrap().iter();
                layers
                    .map(|fx| fx["size"].as_u64().unwrap() as u8)
                    .collect()
            };
            let has: Vec<Vec<u8>> = cues.as_array().unwrap().iter().map(sizes).collect();
            if replies != [json!("Accepted"), reply_of(refused)] || has != after {
                wrong.push(format!(
                    "{case}: {replies:?}, the sizes {has:?}, not {after:?}"
                ));
            }
            send(&mut desk, &json!("Stop")).await;
            answer(&mut desk).await;
        });
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// @UPDATE-PALETTE: Confirm stores into each palette and each cue of the list, or into none of them.
/// When another client took 1 of the cue stacks, the cue or the value away, Confirm is refused, and the
/// light of the palette is as before after Release. When another edit comes first, Confirm stores all
/// into the new show. 1 Undo takes back all that Confirm stored.
#[test]
fn confirm_stores_into_all_that_the_list_names_or_into_nothing() {
    /// The most entries of a cue: 1 light with its own colour is 1 entry.
    const ENTRIES: u16 = 64;
    /// When the other client makes its edit.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum At {
        /// Before Confirm.
        Before,
        /// While Confirm is on its way into the show.
        Between,
    }
    let [red, green] = [[u16::MAX, 0, 0], [0, u16::MAX, 0]];
    let group = json!({"SetGroup": {"name": "LEDs", "members": [{"Fixture": {"fixture": 1}}]}});
    let gone = json!({"RemoveStack": {"stack": 2}});
    let first_cue = json!({"RemoveCue": {"stack": 2, "cue": 1}});
    let let_go = json!({"ReleaseColour": {"target": {"Light": {"light": 2}}}});
    // (the edit of the other client, when, why Confirm is refused). With `TooManyEntries` the cue of cue
    // stack 2 is full, and Confirm stores 1 more light into it.
    let cases = [
        (group.clone(), At::Before, None),
        (group.clone(), At::Between, None),
        (gone.clone(), At::Before, Some("NoSuchStack")),
        (gone, At::Between, Some("NoSuchStack")),
        (first_cue, At::Between, Some("NotInShow")),
        (let_go, At::Before, Some("EmptyProgrammer")),
        (group, At::Before, Some("TooManyEntries")),
    ];
    let runtime = in_order();
    let mut wrong = Vec::new();
    for (meanwhile, at, refused) in cases {
        let case = format!("Confirm, {at:?}: {meanwhile}");
        let full = refused == Some("TooManyEntries");
        runtime.block_on(async {
            let (address, mut desk) = pixels(if full { 1 + ENTRIES + 1 } else { 2 }).await;
            let mut edits = vec![
                json!({"SetColourPalette": {"name": "Ruby", "red": red[0], "green": 0, "blue": 0}}),
                json!({"ApplyPalette": {"target": {"Light": {"light": 1}}, "palette": "Ruby", "fade": 0}}),
                json!("Record"),
            ];
            if full {
                edits.extend((1..=ENTRIES).map(|at| colour(1 + at, [1_000 * at, 0, 0])));
                edits.extend([json!("Record"), colour(1 + ENTRIES + 1, BLUE)]);
            } else {
                edits.extend([colour(2, green), json!("Record")]);
                edits.extend([colour(2, red), json!({"RecordCue": {"stack": 2}})]);
                edits.push(colour(2, BLUE));
            }
            edits.push(colour(1, BLUE));
            for edit in edits {
                let reply = command(&mut desk, edit).await;
                assert!(reply.get("Refused").is_none(), "{case}: {reply}");
            }
            send(&mut desk, &json!("UpdateSources")).await;
            let sources = answer(&mut desk).await["UpdateSources"]["sources"].take();
            assert_eq!(sources.as_array().unwrap().len(), 2, "{case}: {sources}");
            let confirm = json!({"Program": {"step": 101, "act": {"Confirm": {
                "lines": [{"sources": sources, "palette": true}],
                "cue": full.then(|| json!({"stack": 2, "cue": 1}))}}}});
            let mut before = picture(&mut desk).await;
            let [other, reply] = if at == At::Before {
                let other = command(&mut connect(address).await, meanwhile).await;
                before = picture(&mut desk).await;
                send(&mut desk, &confirm).await;
                [other, answer(&mut desk).await]
            } else {
                let pool = busy().await;
                let [mut one, mut two] = on_one_base(address, &case, [meanwhile, confirm]).await;
                drop(pool);
                [answer(&mut one).await, answer(&mut two).await]
            };
            assert!(other.get("Refused").is_none(), "{case}: {other}");
            let after = picture(&mut desk).await;
            // between, the cues also have the edit of the other client
            let stays = after["palettes"] == before["palettes"]
                && (at == At::Between || after["cues"] == before["cues"]);
            let release = json!({"Release": {"target": null, "fade": 0}});
            assert_eq!(command(&mut desk, release).await, "Accepted", "{case}");
            let released = sent::<6>(&mut desk).await;
            let all_or_nothing = match refused {
                Some(_) => stays && released[..3] == [255, 0, 0] && released[5] == 0,
                None => released == [0, 0, 255, 0, 0, 255],
            };
            let mut answers = reply_of(refused);
            if full {
                answers["Refused"]["reason"] = json!({"TooManyEntries": {"most": ENTRIES}});
            }
            if reply != answers || !all_or_nothing {
                wrong.push(format!("{case}: {reply}, after Release {released:?}"));
            } else if refused.is_none() {
                assert_eq!(command(&mut desk, json!("Undo")).await, "Accepted");
                assert_eq!(sent(&mut desk).await, [255, 0, 0, 0, 255, 0], "{case}: 1 Undo");
            }
            send(&mut desk, &json!("Stop")).await;
            answer(&mut desk).await;
        });
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
