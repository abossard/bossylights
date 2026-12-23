//! A whole performance, heard on the adapter and DDP, then reopened and played again.
//! The second pixel shows where the cue stack with chase timing is while the first is held
//! by hand.

use crate::wire_common as common;

use common::{Heard, Socket, answer, command, connect, open, send};
use engine::{Engine, Event, Wakes};
use engine_core::{Outcome, Universes};
use serde_json::{Value, json};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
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
    json!({"other_end":"Reveal"})
}

struct Desk {
    client: Socket,
    served: JoinHandle<std::io::Result<Engine>>,
    stop: Arc<AtomicBool>,
    wakes: Wakes,
    heard: Heard,
    dmx_index: usize,
    udp: UdpSocket,
    next: [Duration; 2],
    launch: Duration,
}

impl Desk {
    async fn new(show: &Path) -> Self {
        let heard = Heard::default();
        let stop = Arc::new(AtomicBool::new(false));
        let (engine, sender, wakes) =
            Engine::start_stepped(Universes::ONE, open(Some(heard.clone()), stop.clone())).unwrap();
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
            heard,
            dmx_index: 0,
            udp: UdpSocket::bind("127.0.0.1:0").await.unwrap(),
            next: [Duration::MAX; 2],
            launch,
        }
    }

    async fn accepted(&mut self, cmd: Value) {
        assert_eq!(
            command(&mut self.client, cmd.clone()).await,
            json!("Accepted"),
            "{cmd}"
        );
    }

    /// Holds each of `sets` in the programmer and records them as a cue: the next free
    /// look. Ends the play that Record starts.
    async fn cue(&mut self, sets: &[Value]) {
        for set in sets {
            let reply = command(&mut self.client, set.clone()).await;
            assert!(reply["Grabbed"]["grab"].is_object(), "{set}: {reply}");
        }
        let recorded = command(&mut self.client, json!("Record")).await;
        let play = &recorded["Started"]["play"];
        assert!(play.is_object(), "Record: {recorded}");
        self.accepted(json!({"ReleaseHold":{"play":play}})).await;
    }

    async fn picture(&mut self) -> Value {
        send(&mut self.client, &json!("Query")).await;
        answer(&mut self.client).await["Picture"].clone()
    }

    async fn author(&mut self) {
        let patch = json!({"PatchStrip":{"name":"row","pixels":2,"color":"Rgb","at":{"universe":1,"address":1}}});
        assert_eq!(
            command(&mut self.client, patch).await,
            json!({"Patched":{"fixture":1}})
        );
        self.accepted(json!({"SetGroup":{"name":"row","members":[fixture()]}}))
            .await;
        // Record names each cue stack by its look number. The entries of cue 1 give the
        // swatches red and blue, in their order.
        let light = |light: u16, rgb: Rgb| {
            json!({"SetProperty":{
                "target":{"Light":{"light":light}}, "value":{"Colour":wide(rgb)}
            }})
        };
        self.cue(&[light(1, RED), light(2, BLUE)]).await;
        self.accepted(
            json!({"PutPattern":{"look":2,"name":"four beats","pattern":{"Wave":{
                "target":{"Group":{"group":"row"}},"period":4,"palette":{"Cue":{"look":1}}
            }}}}),
        )
        .await;
        // 3 green, then its Cue 2 amber: each holds half a second, one time
        let set =
            |colour| json!({"SetProperty":{"target":fixture(),"value":{"Colour":wide(colour)}}});
        self.cue(&[set(GREEN)]).await;
        let reply = command(&mut self.client, set(AMBER)).await;
        assert!(reply["Grabbed"]["grab"].is_object(), "{reply}");
        self.accepted(json!({"RecordCue":{"look":3}})).await;
        for cue in [1, 2] {
            self.accepted(json!({"SetHold":{"look":3,"cue":cue,"seconds":0.5}}))
                .await;
        }
        self.accepted(json!({"SetChaseOrder":{"look":3,"order":"OneTime"}}))
            .await;
        self.accepted(json!({"SetOtherEnd":rules()})).await;
    }

    // The new client follows links from its own Query, including the colours of the
    // palette's cue.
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
        // The colour of each entry of a cue, in percent (M5).
        let colours = |cue: &Value| -> Vec<Value> {
            let entries = cue["cue"]["entries"].as_array().unwrap();
            entries
                .iter()
                .map(|entry| entry["values"]["colour"].clone())
                .collect()
        };
        let red = json!({"red":100, "green":0, "blue":0});
        let blue = json!({"red":0, "green":0, "blue":100});
        let palette = named("Cue stack 1");
        assert_eq!(colours(palette), [red, blue]);
        let wave = named("four beats");
        assert_eq!(
            wave["pattern"]["Wave"],
            json!({
                "target":{"Group":{"group":"row"}}, "period":4, "palette":{"Cue":{"look":palette["look"]}}
            })
        );
        let chase: Vec<&Value> = looks
            .iter()
            .filter(|row| row["name"] == "Cue stack 3")
            .collect();
        let green = json!({"red":0, "green":100, "blue":0});
        let amber = json!({"red":100, "green":50.196, "blue":0});
        assert_eq!(chase.len(), 2);
        for (cue, colour) in chase.iter().zip([green, amber]) {
            assert_eq!(cue["look"], chase[0]["look"]);
            assert_eq!(cue["cue"]["hold"], 0.5);
            assert_eq!(colours(cue), [colour]);
        }
        (wave["look"].clone(), chase[0]["look"].clone())
    }

    // The show file brought both outputs back (#507). They run from the open, so their
    // frames are not on the night's deadlines: take them out, and forget what they
    // handed and what the adapter heard, before `attach` sets each again at its deadline.
    // A removed output ends dark (@OUTPUT-REMOVE): the adapter hears one more frame after
    // the wake that takes the removal, and it is not the first frame of the night.
    async fn remove_the_shown_outputs(&mut self) {
        let picture = self.picture().await;
        let outputs = &picture["project"]["outputs"];
        assert_eq!(
            outputs[0]["Kind"]["kind"],
            json!({"DmxUsbPro":{"adapter":1}})
        );
        // the night's DDP address: each desk listens on a new socket
        assert!(outputs[1]["Kind"]["kind"]["Ddp"].is_object(), "{outputs}");
        block_in_place(|| self.wakes.written()).unwrap();
        // The adapter took each frame that the tick handed it. Count no `Came`: the tick
        // reads the outcome of the last frame at the next wake only.
        self.dmx_index = 1;
        for event in self.wakes.events() {
            match event {
                Event::Handed { output, .. } if output.slot() == 0 => self.dmx_index += 1,
                Event::Came {
                    output, outcome, ..
                } if output.slot() == 0 => assert_eq!(outcome, Outcome::Accepted),
                Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => {}
            }
        }
        for output in [1, 2] {
            self.accepted(json!({"RemoveOutput":{"output":output}}))
                .await;
        }
        block_in_place(|| {
            self.wakes.wake().unwrap();
            common::heard_until(&self.heard, |frames| frames.len() >= self.dmx_index);
        });
        drop(self.wakes.events());
    }

    // DMX is due exactly on the end of the chase. DDP is due 8 ms later, once the Wave has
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
            self.accepted(json!({"SetOutput":{"output":slot+1,"kind":kind,
                "universes":{"first":1,"count":1},"rate":rate}}))
                .await;
            self.next[slot] = at;
            assert_eq!(block_in_place(|| self.wakes.wake_at(at)).unwrap(), at);
            self.check(at, [BLACK; 2]).await;
        }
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
                }
                Event::Came { outcome, .. } => assert_eq!(outcome, Outcome::Accepted),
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
            loop {
                if let Some(frame) = self.heard.lock().unwrap().get(self.dmx_index) {
                    assert_eq!(&frame[..6], &bytes, "DMX at {at:?}");
                    self.dmx_index += 1;
                    break;
                }
                tokio::task::yield_now().await;
            }
        }
        if handed[1] {
            let mut packet = [0; 1500];
            let count = self.udp.recv(&mut packet).await.unwrap();
            // One universe of whole RGB pixels, from offset zero, with PUSH.
            assert_eq!(count, 10 + 510);
            assert_eq!(packet[0] & 1, 1);
            assert_eq!(packet[2..10], [0x0b, 1, 0, 0, 0, 0, 1, 254]);
            assert_eq!(&packet[10..16], &bytes, "DDP at {at:?}");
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

    async fn perform(&mut self, wave: Value, chase: Value) {
        self.attach().await;
        let full = json!({"SetIntensity":{"target":fixture(),"intensity":65535}});
        assert!(command(&mut self.client, full).await["Grabbed"]["grab"].is_object());
        self.wakes.set_time(self.launch);
        for look in [wave, chase] {
            let start = json!({"StartLook":{"look":look}});
            assert!(command(&mut self.client, start).await["Started"]["play"].is_object());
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
        let reply = command(&mut self.client, red).await;
        let grab = &reply["Grabbed"]["grab"];
        assert!(grab.is_object(), "{reply}");

        self.before(beat_one, [RED, GREEN]).await;
        // The 44 Hz period truncates to integer nanoseconds. Sample exactly on the
        // edge of Cue 2, 16 ns before DMX is due, within its coalescing window.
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
        loop {
            block_in_place(|| self.wakes.wake_at(at)).unwrap();
            let picture = self.picture().await;
            if picture["universes"][0][6] == 91 {
                assert_eq!(picture["state"]["clock"]["source"], "Tapped");
                let plays = picture["state"]["plays"].as_array().unwrap();
                assert_eq!(plays.len(), 1);
                assert_eq!(plays[0]["priority"], "Normal");
                assert_eq!(plays[0]["look"], 2);
                assert_eq!(picture["lights"][0]["intensity"], 65535);
                return;
            }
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
    let mut desk = Desk::new(&file).await;
    desk.author().await;
    // Stop with the tapped clock, a looping play and full intensity still live.
    for before in [1500, 1000] {
        let at = desk.launch - Duration::from_millis(before);
        desk.wakes.set_time(at);
        desk.accepted(json!("TapTempo")).await;
        block_in_place(|| desk.wakes.wake_at(at)).unwrap();
    }
    desk.perform(json!(2), json!(3)).await;
    desk.leave_live().await;
    desk.close().await;

    let mut reopened = Desk::new(&file).await;
    let (wave, chase) = reopened.discover().await;
    reopened.remove_the_shown_outputs().await;
    reopened
        .accepted(json!({"SetInternalTempo":{"bpm":120}}))
        .await;
    reopened.perform(wave, chase).await;
    reopened.close().await;
    std::fs::remove_file(file).unwrap();
}
