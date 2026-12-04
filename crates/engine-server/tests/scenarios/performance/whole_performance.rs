//! A whole performance, heard on the adapter and DDP, then reopened and played again.
//! The second pixel shows where the sequence is while the first is held by hand.

use crate::wire_common as common;

use common::{DmxRead, DmxWire, HANG_GUARD, Socket, answer, command, connect, open_traced, send};
use engine::{Engine, Event, Outcome, Universes, Wakes};
use serde_json::{Value, json};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::net::{TcpListener, UdpSocket};
use tokio::task::{JoinHandle, block_in_place};

type Rgb = [u8; 3];
const BLACK: Rgb = [0, 0, 0];
const GREEN: Rgb = [0, 255, 0];
const AMBER: Rgb = [255, 128, 0];
const RED: Rgb = [255, 0, 0];
const BLUE: Rgb = [0, 0, 255];
// DMX then DDP. Each deadline advances by its own integral-nanosecond period.
const PERIOD: [Duration; 2] = [
    Duration::from_nanos(1_000_000_000 / 44),
    Duration::from_nanos(1_000_000_000 / 60),
];

fn wide(rgb: Rgb) -> Value {
    let [red, green, blue] = rgb.map(|byte| u16::from(byte) * 257);
    json!({"red":red, "green":green, "blue":blue})
}

fn fixture() -> Value {
    json!({"Fixture":{"fixture":1}})
}

fn rules() -> Value {
    json!({"brightness":"Latest", "other_end":"Reveal"})
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Night,
    Replay,
}

struct Desk {
    client: Socket,
    served: JoinHandle<std::io::Result<Engine>>,
    stop: Arc<AtomicBool>,
    wakes: Wakes,
    phase: Phase,
    commands: Vec<(Value, Instant, Instant, Value)>,
    dmx: DmxWire,
    startup: common::DmxCheckpoint,
    removed_opening: Option<usize>,
    active_opening: Option<usize>,
    reset_index: usize,
    dmx_index: usize,
    dmx_handoffs: Vec<(Duration, Option<Outcome>)>,
    unmatched_outcomes: Vec<Duration>,
    prefix_agrees: bool,
    last_ddp: Option<(Duration, [u8; 6])>,
    udp: UdpSocket,
    next: [Duration; 2],
    launch: Duration,
}

impl Desk {
    async fn new(show: &Path, phase: Phase) -> Self {
        let dmx = DmxWire::default();
        let before = dmx.checkpoint();
        let stop = Arc::new(AtomicBool::new(false));
        let (engine, sender, wakes) =
            Engine::start_stepped(Universes::ONE, open_traced(dmx.clone(), stop.clone())).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let served = tokio::spawn(engine_server::serve(
            listener,
            engine,
            sender,
            None,
            Some(engine_server::show::Source::File(show.into())),
        ));
        let client = connect(address).await;
        block_in_place(|| wakes.hold()).unwrap();
        let launch = block_in_place(|| wakes.wake()).unwrap() + Duration::from_secs(2);
        Self {
            client,
            served,
            stop,
            wakes,
            phase,
            commands: Vec::new(),
            dmx,
            startup: before,
            removed_opening: None,
            active_opening: None,
            reset_index: 0,
            dmx_index: 0,
            dmx_handoffs: Vec::new(),
            unmatched_outcomes: Vec::new(),
            prefix_agrees: true,
            last_ddp: None,
            udp: UdpSocket::bind("127.0.0.1:0").await.unwrap(),
            next: [Duration::MAX; 2],
            launch,
        }
    }

    async fn issue(&mut self, cmd: Value) -> Value {
        let sent = Instant::now();
        let reply = command(&mut self.client, cmd.clone()).await;
        self.commands
            .push((cmd, sent, Instant::now(), reply.clone()));
        reply
    }

    async fn accepted(&mut self, cmd: Value) {
        assert_eq!(self.issue(cmd.clone()).await, json!("Accepted"), "{cmd}");
    }

    async fn picture(&mut self) -> Value {
        send(&mut self.client, &json!("Query")).await;
        answer(&mut self.client).await["Picture"].clone()
    }

    async fn author(&mut self) {
        let patch = json!({"PatchStrip":{"name":"row","pixels":2,"color":"Rgb","at":{"universe":1,"address":1}}});
        assert_eq!(self.issue(patch).await, json!({"Patched":{"fixture":1}}));
        self.accepted(json!({"SetGroup":{"name":"row","members":[fixture()]}}))
            .await;
        self.accepted(json!({"PutStep":{"look":1,"name":"swatches","step":{
            "target":fixture(),"values":{},"swatches":[wide(RED), wide(BLUE)]
        }}}))
        .await;
        self.accepted(
            json!({"PutPattern":{"look":2,"name":"four beats","pattern":{"Wave":{
                "target":{"Group":{"group":"row"}},"period":4,"palette":{"Step":{"look":1}}
            }}}}),
        )
        .await;
        for (look, name, colour) in [(3, "green", GREEN), (4, "amber", AMBER)] {
            self.accepted(json!({"PutStep":{"look":look,"name":name,"step":{
                "target":fixture(),"values":{"colour":wide(colour)}
            }}}))
            .await;
        }
        self.accepted(json!({"PutSequence":{"look":5,"name":"show","sequence":{
            "items":[{"look":3},{"look":4}]
        }}}))
        .await;
        self.accepted(json!({"SetMixRules":{"rules":rules()}}))
            .await;
    }

    // The new client follows links from its own Query, including the palette's swatches.
    async fn discover(&mut self) -> (Value, Value) {
        let picture = self.picture().await;
        assert_eq!(picture["show"], "Kept");
        assert_eq!(picture["state"]["plays"], json!([]));
        assert_eq!(picture["state"]["clock"]["source"], "Feed");
        assert_eq!(picture["lights"], json!([]));
        assert_eq!(picture["universes"], json!([vec![0; 512]]));
        assert_eq!(picture["state"]["rules"], rules());
        let looks = picture["looks"].as_array().unwrap();
        let named = |name: &str| looks.iter().find(|row| row["name"] == name).unwrap();
        let palette = named("swatches");
        assert_eq!(palette["step"]["swatches"], json!([wide(RED), wide(BLUE)]));
        let wave = named("four beats");
        assert_eq!(
            wave["pattern"]["Wave"],
            json!({
                "target":{"Group":{"group":"row"}}, "period":4, "palette":{"Step":{"look":palette["look"]}}
            })
        );
        let sequence = named("show");
        let items = sequence["sequence"]["items"].as_array().unwrap();
        assert_eq!(items.len(), 2);
        for (item, (name, rgb)) in items.iter().zip([("green", GREEN), ("amber", AMBER)]) {
            let child = named(name);
            assert_eq!(item["look"], child["look"]);
            assert_eq!(item["width"], 16);
            assert_eq!(child["step"]["values"]["colour"], wide(rgb));
        }
        (wave["look"].clone(), sequence["look"].clone())
    }

    // The show file brought both outputs back (#507). They run from the open, so their
    // frames are not on the night's deadlines: take them out, and forget what they
    // handed and what the adapter heard, before `attach` sets each again at its deadline.
    async fn remove_the_shown_outputs(&mut self) {
        let picture = self.picture().await;
        let outputs = &picture["project"]["outputs"];
        assert_eq!(
            outputs[0]["Kind"]["kind"],
            json!({"DmxUsbPro":{"adapter":1}})
        );
        // the night's DDP address: each desk listens on a new socket
        assert!(outputs[1]["Kind"]["kind"]["Ddp"].is_object(), "{outputs}");
        self.removed_opening = self.dmx.opened_since(self.startup);
        for output in [1, 2] {
            self.accepted(json!({"RemoveOutput":{"output":output}}))
                .await;
        }
        drop(self.wakes.events());
        self.reset_index = self.dmx.count();
        self.dmx_index = self.reset_index;
    }

    // DMX is due exactly on the once end. DDP is due 8 ms later, once the Wave has
    // moved again. Set both phases by attaching at their preceding deadlines.
    async fn attach(&mut self) {
        let kinds = [
            (
                json!({"DmxUsbPro":{"adapter":1}}),
                "44",
                self.launch + Duration::from_secs(1) - PERIOD[0] * 45,
            ),
            (
                json!({"Ddp":{"address":self.udp.local_addr().unwrap().to_string(),"color":"Rgb"}}),
                "60",
                self.launch + Duration::from_millis(1008) - PERIOD[1] * 61,
            ),
        ];
        for (slot, (kind, rate, at)) in kinds.into_iter().enumerate() {
            let opening = (slot == 0).then(|| self.dmx.checkpoint());
            self.accepted(json!({"SetOutput":{"output":slot+1,"kind":kind,
                "universes":{"first":1,"count":1},"rate":rate}}))
                .await;
            if let Some(before) = opening {
                self.active_opening = self.dmx.opened_since(before);
            }
            self.next[slot] = at;
            assert_eq!(block_in_place(|| self.wakes.wake_at(at)).unwrap(), at);
            self.check(at, [BLACK; 2]).await;
        }
    }

    fn dmx_report(&self, at: Duration, selected: Option<DmxRead>, expected: &[u8]) -> String {
        let window = self.dmx.window(self.dmx_index, self.active_opening);
        let position = DmxPosition {
            phase: self.phase,
            removed: self.removed_opening,
            reset_index: self.reset_index,
            active: self.active_opening.filter(|id| *id == window.openings),
            active_port: window.port,
            index: self.dmx_index,
            ordinal: self.dmx_handoffs.len(),
            prefix_agrees: self.prefix_agrees && self.unmatched_outcomes.is_empty(),
        };
        let attribution = position.identify(selected.map(|f| (f.opening, f.port, f.ordinal)));
        let describe = |f: DmxRead| {
            (
                f.opening,
                f.port,
                f.ordinal,
                f.at,
                <[u8; 6]>::try_from(&f.channels[..6]).unwrap(),
            )
        };
        let [previous, at_index, next] = window.frames.map(|frame| frame.map(describe));
        let commands = &self.commands[self.commands.len().saturating_sub(6)..];
        format!(
            "DMX at {at:?}: phase={:?} attribution={attribution:?}\n\
             index={} count={} reset_index={} removed_opening={:?} active_opening={:?} \
             active_port={:?} factory_calls={} expected_ordinal={} prefix_agrees={}\n\
             wake={} DMX (due, outcome)={:?} unmatched_outcomes={:?}\n\
             expected={expected:?} selected={:?}\n\
             captures (opening, port, ordinal, receive_time, slots_1_to_6): \
             previous={previous:?} at_index={at_index:?} next={next:?}\n\
             latest DDP (due, bytes)={:?}\n\
             recent commands (command, send_time, reply_time, reply)={commands:?}",
            self.phase,
            self.dmx_index,
            window.count,
            self.reset_index,
            self.removed_opening,
            self.active_opening,
            window.port,
            window.openings,
            position.ordinal,
            position.prefix_agrees,
            self.wakes.woke(),
            self.dmx_handoffs.last(),
            self.unmatched_outcomes,
            selected.map(describe),
            self.last_ddp,
        )
    }

    // Compare the handoffs against both deadlines, and read the next complete wire frame
    // for every handoff. Skipping a stale leading packet would hide a one-frame regression.
    async fn check(&mut self, at: Duration, pixels: [Rgb; 2]) {
        let mut handed = [false; 2];
        for event in self.wakes.events() {
            match event {
                Event::Handed {
                    output,
                    due,
                    at: stamp,
                } => {
                    assert_eq!((due, stamp), (self.next[output.slot()], at));
                    assert!(!std::mem::replace(&mut handed[output.slot()], true));
                    if output.slot() == 0 {
                        self.dmx_handoffs.push((due, None));
                    }
                }
                Event::Came {
                    output,
                    outcome,
                    due,
                } => {
                    assert_eq!(outcome, Outcome::Accepted);
                    if output.slot() == 0 {
                        if let Some((_, seen)) = self
                            .dmx_handoffs
                            .iter_mut()
                            .find(|(t, seen)| *t == due && seen.is_none())
                        {
                            *seen = Some(outcome);
                        } else {
                            self.unmatched_outcomes.push(due);
                        }
                    }
                }
                Event::Counted { .. } => {}
            }
        }
        // The scheduler coalesces deadlines within its one-millisecond spin window.
        assert_eq!(
            handed,
            self.next.map(|due| due <= at + Duration::from_millis(1)),
            "handoffs at {at:?}"
        );
        for (slot, due) in self.next.iter_mut().enumerate() {
            if handed[slot] {
                *due += PERIOD[slot];
            }
        }
        let bytes = pixels.concat();
        if handed[0] {
            let waited = Instant::now();
            loop {
                if let Some(frame) = self.dmx.frame(self.dmx_index) {
                    assert_eq!(
                        &frame.channels[..6],
                        &bytes,
                        "{}",
                        self.dmx_report(at, Some(frame), &bytes),
                    );
                    self.prefix_agrees &= Some(frame.opening) == self.active_opening
                        && frame.ordinal == self.dmx_handoffs.len();
                    self.dmx_index += 1;
                    break;
                }
                assert!(
                    waited.elapsed() < HANG_GUARD, // guard
                    "hang: no DMX\n{}",
                    self.dmx_report(at, None, &bytes),
                );
                tokio::time::sleep(Duration::from_millis(1)).await; // poll
            }
        }
        if handed[1] {
            let mut packet = [0; 1500];
            let count = tokio::time::timeout(HANG_GUARD, self.udp.recv(&mut packet))
                .await
                .expect("hang: no DDP frame came")
                .unwrap();
            // One universe of whole RGB pixels, from offset zero, with PUSH.
            assert_eq!(count, 10 + 510);
            assert_eq!(packet[0] & 1, 1);
            assert_eq!(packet[2..10], [0x0b, 1, 0, 0, 0, 0, 1, 254]);
            assert_eq!(&packet[10..16], &bytes, "DDP at {at:?}");
            self.last_ddp = Some((self.next[1] - PERIOD[1], packet[10..16].try_into().unwrap()));
        }
    }

    async fn next_frame(&mut self, pixels: [Rgb; 2]) -> Duration {
        let at = block_in_place(|| self.wakes.wake()).unwrap();
        assert_eq!(at, self.next[0].min(self.next[1]));
        self.check(at, pixels).await;
        at
    }

    async fn before(&mut self, edge: Duration, pixels: [Rgb; 2]) {
        while self.next[0].min(self.next[1]) < edge {
            self.next_frame(pixels).await;
        }
    }

    async fn perform(&mut self, wave: Value, sequence: Value) {
        self.attach().await;
        let full = json!({"SetIntensity":{"target":fixture(),"intensity":65535}});
        assert!(self.issue(full).await["Grabbed"]["grab"].is_object());
        self.wakes.set_time(self.launch);
        for (look, rank, repeat) in [(wave, "Autopilot", "Loop"), (sequence, "Show", "Once")] {
            let start = json!({"StartLook":{"look":look,"rank":rank,"use":{"repeat":repeat}}});
            assert!(self.issue(start).await["Started"]["play"].is_object());
        }
        block_in_place(|| self.wakes.wake_at(self.launch)).unwrap();
        self.check(self.launch, [GREEN; 2]).await;

        let grab_at = self.launch + Duration::from_millis(125);
        let beat_one = self.launch + Duration::from_millis(500);
        let release_at = self.launch + Duration::from_millis(625);
        let beat_two = self.launch + Duration::from_secs(1);
        self.before(grab_at, [GREEN; 2]).await;
        self.wakes.set_time(grab_at);
        let red =
            json!({"SetProperty":{"target":{"Light":{"light":1}},"value":{"Colour":wide(RED)}}});
        let reply = self.issue(red).await;
        let grab = &reply["Grabbed"]["grab"];
        assert!(grab.is_object(), "{reply}");

        self.before(beat_one, [RED, GREEN]).await;
        // The 44 Hz period truncates to integer nanoseconds. Sample exactly on the
        // item edge, 16 ns before DMX is due, within its coalescing window.
        assert_eq!(
            block_in_place(|| self.wakes.wake_at(beat_one)).unwrap(),
            beat_one
        );
        self.check(beat_one, [RED, AMBER]).await;
        self.before(release_at, [RED, AMBER]).await;
        self.wakes.set_time(release_at);
        // An ended hand stays until released (#416): the release gives the pixel back.
        self.accepted(json!({"EndGrab":{"grab":grab}})).await;
        let release =
            json!({"ReleaseProperty":{"target":{"Light":{"light":1}},"property":"Colour"}});
        self.accepted(release).await;
        self.before(beat_two, [AMBER; 2]).await;
        assert_eq!(self.next_frame([BLUE; 2]).await, beat_two);
        // DDP was still amber on its preceding frame. Eight milliseconds later than
        // DMX, its own first eligible frame has advanced 0.8% from blue to red.
        assert_eq!(
            self.next_frame([[2, 0, 253]; 2]).await,
            beat_two + Duration::from_millis(8)
        );
    }

    // Take a picture of the live desk the new client will reopen. Channel 7 is
    // outside the two RGB pixels and makes a surviving raw hold visible on restart.
    async fn leave_live(&mut self) {
        self.accepted(json!({"SetChannel":{"channel":{"universe":1,"address":7},"value":91}}))
            .await;
        let at = self.launch + Duration::from_millis(1008);
        let waited = Instant::now();
        loop {
            block_in_place(|| self.wakes.wake_at(at)).unwrap();
            let picture = self.picture().await;
            if picture["universes"][0][6] == 91 {
                assert_eq!(picture["state"]["clock"]["source"], "Tapped");
                let plays = picture["state"]["plays"].as_array().unwrap();
                assert_eq!(plays.len(), 1);
                assert_eq!(plays[0]["rank"], "Autopilot");
                assert_eq!(plays[0]["look"], 2);
                assert_eq!(picture["lights"][0]["intensity"], 65535);
                return;
            }
            assert!(waited.elapsed() < HANG_GUARD, "hang: no live picture"); // guard
            tokio::time::sleep(engine::BEAT).await; // poll
        }
    }

    async fn close(mut self) {
        send(&mut self.client, &json!("Stop")).await;
        assert_eq!(answer(&mut self.client).await, "Stopping");
        self.wakes.run();
        self.served.await.unwrap().unwrap();
        self.stop.store(true, Ordering::Relaxed);
    }
}

// proves: f-project
#[tokio::test(flavor = "multi_thread")]
async fn the_night_and_its_replay_reach_each_outputs_first_due_frame() {
    let file = std::env::temp_dir().join(format!("bossylights-night-{}.json", std::process::id()));
    let mut desk = Desk::new(&file, Phase::Night).await;
    desk.author().await;
    // Stop with the tapped clock, an Autopilot play and full intensity still live.
    for before in [1500, 1000] {
        let at = desk.launch - Duration::from_millis(before);
        desk.wakes.set_time(at);
        desk.accepted(json!("TapTempo")).await;
        block_in_place(|| desk.wakes.wake_at(at)).unwrap();
    }
    desk.perform(json!(2), json!(5)).await;
    desk.leave_live().await;
    desk.close().await;

    let mut reopened = Desk::new(&file, Phase::Replay).await;
    let (wave, sequence) = reopened.discover().await;
    reopened.remove_the_shown_outputs().await;
    reopened
        .accepted(json!({"SetInternalTempo":{"bpm":120}}))
        .await;
    reopened.perform(wave, sequence).await;
    reopened.close().await;
    std::fs::remove_file(file).unwrap();
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Attribution {
    RemovedOpening,
    ActiveOrdinal,
    Unknown,
}

#[derive(Clone, Copy, Debug)]
struct DmxPosition {
    phase: Phase,
    removed: Option<usize>,
    reset_index: usize,
    active: Option<usize>,
    active_port: Option<usize>,
    index: usize,
    ordinal: usize,
    prefix_agrees: bool,
}

impl DmxPosition {
    fn identify(self, selected: Option<(usize, usize, usize)>) -> Attribution {
        let (Some(active), Some(active_port), Some((opening, port, ordinal))) =
            (self.active, self.active_port, selected)
        else {
            return Attribution::Unknown;
        };
        match (self.phase, self.removed) {
            (Phase::Night, None) if active == 1 => {}
            (Phase::Replay, Some(old))
                if old.checked_add(1) == Some(active) && self.index >= self.reset_index =>
            {
                if opening == old {
                    return Attribution::RemovedOpening;
                }
            }
            _ => return Attribution::Unknown,
        }
        if self.prefix_agrees && opening == active && port == active_port && ordinal == self.ordinal
        {
            Attribution::ActiveOrdinal
        } else {
            Attribution::Unknown
        }
    }
}

#[test]
fn dmx_attribution_requires_opening_and_ordinal_evidence() {
    use Attribution::{ActiveOrdinal, RemovedOpening, Unknown};
    let replay = DmxPosition {
        phase: Phase::Replay,
        removed: Some(1),
        reset_index: 4,
        active: Some(2),
        active_port: Some(2),
        index: 7,
        ordinal: 4,
        prefix_agrees: true,
    };
    for (case, position, selected, expected) in [
        ("removed", replay, Some((1, 1, 5)), RemovedOpening),
        ("active", replay, Some((2, 2, 4)), ActiveOrdinal),
        ("ordinal", replay, Some((2, 2, 3)), Unknown),
        ("port", replay, Some((2, 3, 4)), Unknown),
        ("missing", replay, None, Unknown),
        (
            "unknown opening",
            DmxPosition {
                active: None,
                ..replay
            },
            Some((1, 1, 5)),
            Unknown,
        ),
        (
            "unknown port",
            DmxPosition {
                active_port: None,
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "unmatched prefix",
            DmxPosition {
                prefix_agrees: false,
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "before reset",
            DmxPosition { index: 3, ..replay },
            Some((1, 1, 4)),
            Unknown,
        ),
        (
            "ambiguous removal",
            DmxPosition {
                removed: None,
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "reversed openings",
            DmxPosition {
                removed: Some(3),
                ..replay
            },
            Some((2, 2, 4)),
            Unknown,
        ),
        (
            "night",
            DmxPosition {
                phase: Phase::Night,
                removed: None,
                reset_index: 0,
                active: Some(1),
                active_port: Some(1),
                index: 3,
                ..replay
            },
            Some((1, 1, 4)),
            ActiveOrdinal,
        ),
    ] {
        assert_eq!(position.identify(selected), expected, "{case}");
    }
}
