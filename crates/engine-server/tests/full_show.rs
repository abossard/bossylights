//! The API test of a complete show: a client sends what the operator does, and an output on the network
//! gets the DMX values. Each value here is calculated by hand. The engine runs in virtual time, so each
//! run gives the same values.

#[path = "common/mod.rs"]
mod common;
#[path = "../examples/shared/desk.rs"]
#[allow(dead_code, reason = "the load test serves in real time")]
mod desk;
#[path = "../examples/shared/full_show.rs"]
#[allow(dead_code, reason = "the load test reads more of the records")]
mod full_show;

use common::{advance, arrived, connect, serve_scripts};
use desk::Socket;
use engine_core::Universes;
use engine_server::{FxFolders, Virtual};
use full_show::{
    Records, Size, build, change, channels, command, first_requests, output, requests,
};
use serde_json::{Value, json};
use std::net::{SocketAddr, UdpSocket};
use std::path::Path;

/// One beat at 120 beats a minute, in ms. A circle takes 4 beats.
const BEAT: u64 = 500;
/// The middle of pan and of tilt.
const MIDDLE: i32 = 32_768;
const FULL: u16 = u16::MAX;

/// A served engine in virtual time, its client, and the device of its output.
struct Desk {
    address: SocketAddr,
    socket: Socket,
    device: UdpSocket,
    records: engine::Records,
}

impl Desk {
    /// The desk with an output for a show of the size `size` and with the type of the heads.
    async fn start(size: Size) -> Self {
        let (mut engine, sender, clock) = Virtual::start(Universes::ALL).unwrap();
        let records = engine.records().unwrap();
        let shipped = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fx-scripts");
        let folders = FxFolders {
            shipped: Some(shipped),
            own: None,
        };
        let address = serve_scripts(engine, sender, clock, None, folders).await;
        let device = UdpSocket::bind("127.0.0.1:0").unwrap();
        let to = device.local_addr().unwrap().to_string();
        let mut desk = Self {
            address,
            socket: connect(address).await,
            device,
            records,
        };
        desk.send(&first_requests()).await;
        desk.send(&[output(1, &to, "60", size)]).await;
        desk
    }

    async fn send(&mut self, requests: &[Value]) {
        build(&mut self.socket, requests).await.unwrap();
    }

    /// The 8 channels of each head after `time` ms.
    async fn heads(&self, time: u64) -> Vec<Vec<u8>> {
        advance(self.address, time).await;
        let channels = channels(&arrived(&self.device));
        channels.chunks(8).map(<[u8]>::to_vec).collect()
    }
}

fn set(group: &str, value: &Value) -> Value {
    let target = json!({"Group": {"group": group}});
    command(&json!({"SetProperty": {"target": target, "value": value}}))
}

fn colour(red: u16, green: u16, blue: u16) -> Value {
    json!({"Colour": {"red": red, "green": green, "blue": blue}})
}

fn make(name: &str, heads: &[u8]) -> Value {
    let member = |head| json!({"Fixture": {"fixture": head}});
    let members: Vec<_> = heads.iter().map(member).collect();
    command(&json!({"SetGroup": {"name": name, "members": members}}))
}

fn record(cue: &Value) -> Value {
    command(&json!({"RecordAndGo": {"stack": 1, "cue": cue}}))
}

/// Patch, group, values, Record, Go, FX, Edit cue and Release, and the DMX values after each one.
#[tokio::test]
async fn the_way_of_an_operator_gives_the_dmx_values() {
    let go = || command(&json!({"Go": {"stack": 1}}));
    let release = || command(&json!({"Release": {"target": null, "fade": 0}}));
    let yellow = json!({"Own": {
        "layers": [{"key": 1, "draws": "Colour", "colours": [{"red": 100, "green": 100, "blue": 0}]}],
        "drives": ["Colour"], "white": "Rgb",
    }});
    let front = json!([{"kind": "Fixture", "id": 1}, {"kind": "Fixture", "id": 2}]);
    let give = json!([{"Do": {"Give": {
        "to": {"kind": "Hand", "id": 1}, "values": {"fx": [{"on": front, "fx": yellow}]},
    }}}]);

    // 20, 40, 60 and 80 % of 255 are 51, 102, 153 and 204
    let first = [
        [51, 255, 0, 0],
        [102, 255, 0, 0],
        [153, 0, 0, 255],
        [204, 0, 0, 255],
    ];
    let with_fx = [[51, 255, 255, 0], [102, 255, 255, 0], first[2], first[3]];
    // Record into a cue replaces all its values, and a colour FX gives a dark head 100 %
    let only_fx = [[255, 255, 255, 0], [255, 255, 255, 0], [0; 4], [0; 4]];
    let green = [255, 0, 255, 0];
    let edited = [only_fx[0], only_fx[1], green, green];
    let white = [[255; 4]; 4];
    let steps = [
        (
            "Values",
            vec![
                command(&json!({"PatchMany": {
                    "name": "Head", "maker": "User fixtures", "model": "Head", "mode": "Channels",
                    "at": {"universe": 1, "address": 1}, "quantity": 4,
                }})),
                make("Front", &[1, 2]),
                make("Back", &[3, 4]),
                make("Row", &[1, 2, 3, 4]),
                set("Front", &json!({"Intensity": 0x8000})),
                set("Front", &colour(FULL, 0, 0)),
                set("Back", &json!({"Intensity": FULL})),
                set("Back", &colour(0, 0, FULL)),
            ],
            [
                [128, 255, 0, 0],
                [128, 255, 0, 0],
                [255, 0, 0, 255],
                [255, 0, 0, 255],
            ],
        ),
        (
            "20 to 80",
            vec![command(&json!({"Spread": {
                "group": "Row", "from": {"Intensity": 13_107}, "to": {"Intensity": 52_428},
            }}))],
            first,
        ),
        (
            "Record",
            vec![
                command(&json!("Record")),
                command(&json!({"SetTiming": {"stack": 1, "timing": "Cue"}})),
            ],
            first,
        ),
        (
            "New values",
            vec![
                set("Row", &json!({"Intensity": FULL})),
                set("Row", &colour(FULL, FULL, FULL)),
            ],
            white,
        ),
        ("Record of cue 2", vec![record(&Value::Null)], white),
        ("Go to cue 1", vec![go()], first),
        ("FX in the Programmer", vec![change(&give)], with_fx),
        ("Record into cue 1", vec![record(&json!(1))], only_fx),
        ("Go to cue 2", vec![go()], white),
        (
            "Edit cue",
            vec![
                command(&json!({"EditCue": {"stack": 1, "cue": 1}})),
                set("Back", &json!({"Intensity": FULL})),
                set("Back", &colour(0, FULL, 0)),
                record(&json!(1)),
            ],
            edited,
        ),
        (
            "Release",
            vec![set("Row", &json!({"Intensity": FULL})), release()],
            edited,
        ),
        ("Go to cue 2 again", vec![go()], white),
        (
            "Record of the FX into a new cue stack",
            vec![change(&give), command(&json!("Record"))],
            [only_fx[0], only_fx[1], white[2], white[3]],
        ),
        (
            "Stop of the new cue stack",
            vec![command(&json!({"StopStack": {"stack": 2}}))],
            white,
        ),
        (
            "Record of the FX, Stop all and Release",
            vec![
                change(&give),
                command(&json!("Record")),
                command(&json!("StopAll")),
                release(),
            ],
            [[0; 4]; 4],
        ),
        (
            "2 colours over the FX",
            vec![
                change(&give),
                command(&json!({"Spread": {
                    "group": "Row", "from": colour(0, 0, FULL), "to": colour(0, 0, FULL),
                }})),
            ],
            [[255, 0, 0, 255]; 4],
        ),
    ];
    let mut desk = Desk::start(Size {
        fixtures: 4,
        ..Size::default()
    })
    .await;
    for (step, requests, wanted) in steps {
        desk.send(&requests).await;
        let shown = desk.heads(100).await;
        let shown: Vec<_> = shown[..4].iter().map(|head| &head[..4]).collect();
        assert_eq!(shown, wanted, "{step}");
    }
    desk.send(&[command(&json!("ReleaseAll"))]).await;
    let dark = desk.heads(100).await;
    assert!(dark[..4].iter().all(|head| head[0] == 0), "{dark:?}");
}

/// 64 FX in 4 cue stacks, 22 scripts, 21 colours and 21 movements: each group of 2 heads has the light of
/// its own FX, and the engine measures each FX.
#[tokio::test]
async fn each_of_64_fx_gives_its_own_light_at_the_same_time() {
    let size = Size {
        fixtures: 128,
        stacks: 8,
        fx: 64,
    };
    let mut desk = Desk::start(size).await;
    let show = requests(Size::default(), size, &["huesinglecolor.js"]);
    desk.send(&show).await;
    let before = desk.heads(BEAT).await;
    let after = desk.heads(BEAT).await;
    let byte = |percent: usize| percent * 65_535 / 100 / 256;
    for (head, now) in after.iter().enumerate() {
        let fx = head % 64;
        // the cue stacks 5 to 8 give 55, 56, 57 and 58 %, and the others give 50 %
        let level = if (4..8).contains(&fx) { 51 + fx } else { 50 };
        let near = |shown: u8, wanted: usize| usize::from(shown).abs_diff(wanted) <= 1;
        assert!(near(now[0], byte(level)), "head {head}: {now:?}");
        if fx % 3 == 2 {
            // a beat is a quarter of the circle, and tilt has half of the degrees of pan
            let from_middle = |head: &[u8], at: usize| {
                i32::from(u16::from_be_bytes([head[at], head[at + 1]])) - MIDDLE
            };
            let [pan, tilt] = [4, 6].map(|at| from_middle(&before[head], at));
            let [next_pan, next_tilt] = [4, 6].map(|at| from_middle(now, at));
            assert!(pan.abs() + tilt.abs() > 1_000, "head {head} moves");
            assert!((next_pan + tilt / 2).abs() <= 2, "head {head}: pan");
            assert!((next_tilt - 2 * pan).abs() <= 2, "head {head}: tilt");
        } else {
            let wanted = [100 - fx, fx, fx * 7 % 64].map(byte);
            let is_right =
                (now[1..4].iter().zip(wanted)).all(|(shown, wanted)| near(*shown, wanted));
            assert!(is_right, "head {head}: {now:?}, not {wanted:?}");
        }
    }
    let mut records = Records::default();
    let lost = desk.records.take(|record| records.add(&record));
    assert_eq!((records.fx.len(), lost), (64, 0));
}
