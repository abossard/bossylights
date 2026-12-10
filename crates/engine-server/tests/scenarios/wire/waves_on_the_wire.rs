//! Wave commands through /api, with a stepped beat clock and complete DMX USB Pro frames.

use crate::wire_common as common;

use common::{HANG_GUARD, Heard, Socket, command, connect, open, send, serve};
use engine::{Engine, Universes, Wakes};
use serde_json::{Value, json};
use std::fmt::Write;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::task::block_in_place;

const RED: [u8; 3] = [255, 0, 0];
const BLUE: [u8; 3] = [0, 0, 255];
const GREEN: [u8; 3] = [0, 255, 0];
const YELLOW: [u8; 3] = [255, 255, 0];

fn wide(rgb: [u8; 3]) -> Value {
    let [red, green, blue] = rgb.map(|byte| u16::from(byte) * 257);
    json!({"red":red,"green":green,"blue":blue})
}

fn swatches(colours: &[[u8; 3]]) -> Vec<Value> {
    colours.iter().copied().map(wide).collect()
}

/// The programmer holds the colour `rgb` on light `light`.
fn colour(light: u16, rgb: [u8; 3]) -> Value {
    json!({"SetProperty":{"target":{"Light":{"light":light}},"value":{"Colour":wide(rgb)}}})
}

fn wave(look: u16, target: Value, palette: Value) -> Value {
    json!({"PutPattern":{"look":look,"name":"wave","pattern":{"Wave":{
       "target":target,"period":2,"palette":palette
    }}}})
}

async fn accepted(socket: &mut Socket, request: Value) {
    assert_eq!(
        command(socket, request.clone()).await,
        json!("Accepted"),
        "{request}"
    );
}

/// A stopped Show or Autopilot play keeps its last moment.
fn stay() -> Value {
    json!({"SetMixRules":{"rules":{"brightness":"Latest","other_end":"Stay"}}})
}

async fn start(socket: &mut Socket, look: u16, spread: u8, speed: &str) -> Value {
    let reply = command(
        socket,
        json!({"StartLook":{
            "look":look,"use":{"spread":spread,"speed":speed}
        }}),
    )
    .await;
    let play = &reply["Started"]["play"];
    assert!(play.is_object(), "{reply}");
    play.clone()
}

struct Desk {
    socket: Socket,
    wakes: Wakes,
    heard: Heard,
    stop: Arc<AtomicBool>,
    zero: Duration,
}

impl Desk {
    async fn new(fixtures: Option<PathBuf>) -> Self {
        let heard = Heard::default();
        let stop = Arc::new(AtomicBool::new(false));
        let opens = open(Some(heard.clone()), stop.clone());
        let (engine, sender, wakes) = Engine::start_stepped(Universes::ONE, opens).unwrap();
        let mut socket = connect(serve(engine, sender, fixtures).await).await;
        block_in_place(|| wakes.hold()).unwrap();
        let zero = block_in_place(|| wakes.wake()).unwrap() + Duration::from_secs(1);
        accepted(
            &mut socket,
            json!({"SetOutput":{"output":1,"kind":{"DmxUsbPro":{"adapter":1}},
            "universes":{"first":1,"count":1},"rate":"44"}}),
        )
        .await;
        accepted(&mut socket, json!({"SetInternalTempo":{"bpm":120}})).await;
        Self {
            socket,
            wakes,
            heard,
            stop,
            zero,
        }
    }

    // Each sample is due. Read the very next complete message after the stepped wake.
    async fn frame(&self, ms: u64) -> [u8; 512] {
        let at = self.zero + Duration::from_millis(ms);
        let next = self.heard.lock().unwrap().len();
        assert_eq!(block_in_place(|| self.wakes.wake_at(at)).unwrap(), at);
        let started = Instant::now();
        loop {
            if let Some(frame) = self.heard.lock().unwrap().get(next) {
                return *frame;
            }
            assert!(
                started.elapsed() < HANG_GUARD, // guard
                "hang: no DMX at {ms} ms"
            );
            tokio::time::sleep(Duration::from_millis(1)).await; // poll
        }
    }

    async fn intensity(&mut self, target: Value, byte: u8) {
        let reply = command(
            &mut self.socket,
            json!({"SetIntensity":{
                "target":target,"intensity":u16::from(byte)*257
            }}),
        )
        .await;
        assert!(common::taken(&reply), "{reply}");
    }

    /// Holds each of `sets` in the programmer and records them as a cue: the next free
    /// look. Ends the play that Record starts.
    async fn cue(&mut self, sets: &[Value]) {
        for set in sets {
            let reply = command(&mut self.socket, set.clone()).await;
            assert!(common::taken(&reply), "{set}: {reply}");
        }
        let recorded = command(&mut self.socket, json!("Record")).await;
        let play = &recorded["Started"]["play"];
        assert!(play.is_object(), "Record: {recorded}");
        accepted(&mut self.socket, json!({"ReleaseHold":{"play":play}})).await;
    }

    async fn finish(mut self) {
        send(&mut self.socket, &json!("Stop")).await;
        self.wakes.run();
        self.stop.store(true, Ordering::Relaxed);
    }
}

// The triples in DMX address order belong to cells 2, 1, 3, 0. Each head
// also names channel zero, the one master owned by the fixture.
fn matrix_definition() -> PathBuf {
    panel("m3-wave", &[10, 4, 1, 7], false)
}

/// A panel of one master and an RGB triple per head, a head per entry of `firsts` (its
/// first channel), in a 2 x 2 grid of the mode's own (`own`) or the fixture's.
fn panel(name: &str, firsts: &[usize], own: bool) -> PathBuf {
    let grid = r#"<Physical><Layout Width="2" Height="2"/></Physical>"#;
    let mut xml = format!(
        r#"<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
        <Manufacturer>Test</Manufacturer><Model>Panel</Model><Type>LED Bar (Pixels)</Type>
        {}
        <Channel Name="Master" Preset="IntensityDimmer"/>"#,
        if own { "" } else { grid }
    );
    let mut mode = format!(
        r#"<Mode Name="Grid">{}<Channel Number="0">Master</Channel>"#,
        if own { grid } else { "" }
    );
    for triple in 0..firsts.len() {
        for (component, name) in ["Red", "Green", "Blue"].iter().enumerate() {
            let channel = 1 + triple * 3 + component;
            write!(
                xml,
                r#"<Channel Name="{name} {triple}" Preset="Intensity{name}"/>"#
            )
            .unwrap();
            write!(
                mode,
                r#"<Channel Number="{channel}">{name} {triple}</Channel>"#
            )
            .unwrap();
        }
    }
    xml.push_str(&mode);
    for first in firsts {
        write!(xml,"<Head><Channel>0</Channel><Channel>{first}</Channel><Channel>{}</Channel><Channel>{}</Channel></Head>", first+1, first+2).unwrap();
    }
    xml.push_str("</Mode></FixtureDefinition>");
    let folder = std::env::temp_dir().join(format!("bossylights-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("Panel.qxf"), xml).unwrap();
    folder
}

/// Three heads in a 2 x 2 grid go in row by row, the spare place last (QLC+
/// fixturegroup.cpp, #395): a Wave of two columns sends cells 0 and 2 the left colour.
/// The fixture's grid with a spare place belongs to a mode with more heads: it is left
/// out, and a Wave over the grid is refused.
// whose grid, the triples in DMX order at 0 ms and at 500 ms (cells 2, 1, 0), or the refusal
// proves: f-fx
#[tokio::test(flavor = "multi_thread")]
async fn a_grid_with_a_spare_place_takes_its_heads_row_by_row() {
    type Frames = Result<[[[u8; 3]; 3]; 2], Value>;
    let cases: [(&str, bool, Frames); 2] = [
        (
            "the mode's own",
            true,
            Ok([[RED, BLUE, RED], [BLUE, RED, BLUE]]),
        ),
        (
            "the fixture's",
            false,
            Err(json!({"Refused":{"reason":"NoMatrix"}})),
        ),
    ];
    for (whose, own, expected) in cases {
        let folder = panel(&format!("spare-{own}"), &[7, 4, 1], own);
        let mut desk = Desk::new(Some(folder.clone())).await;
        let patch = json!({"Patch":{"name":"panel","maker":"Test","model":"Panel","mode":"Grid",
            "at":{"universe":1,"address":1}}});
        let waited = Instant::now();
        loop {
            let reply = command(&mut desk.socket, patch.clone()).await;
            if reply != json!({"Refused":{"reason":"NoSuchFixture"}}) {
                assert_eq!(reply, json!({"Patched":{"fixture":1}}), "{whose}");
                break;
            }
            assert!(
                waited.elapsed() < HANG_GUARD, // guard
                "hang: fixture not loaded"
            );
            tokio::task::yield_now().await;
        }
        std::fs::remove_file(folder.join("Panel.qxf")).unwrap();
        std::fs::remove_dir(folder).unwrap();
        desk.intensity(json!({"Fixture":{"fixture":1}}), 255).await;
        let put = command(
            &mut desk.socket,
            wave(
                1,
                json!({"Matrix":{"fixture":1}}),
                json!({"Inline":swatches(&[RED, BLUE])}),
            ),
        )
        .await;
        match expected {
            Ok(frames) => {
                assert_eq!(put, json!("Accepted"), "{whose}");
                desk.wakes.set_time(desk.zero);
                start(&mut desk.socket, 1, 100, "Normal").await;
                for (ms, cells) in [0, 500].into_iter().zip(frames) {
                    let frame = desk.frame(ms).await;
                    assert_eq!(frame[1..10], cells.concat(), "{whose} at {ms} ms");
                }
            }
            Err(refused) => assert_eq!(put, refused, "{whose}"),
        }
        desk.finish().await;
    }
}

// proves: f-fx
#[tokio::test(flavor = "multi_thread")]
async fn matrix_columns_follow_head_order_at_beat_tempo_and_wrap_boundaries() {
    let folder = matrix_definition();
    let mut desk = Desk::new(Some(folder.clone())).await;
    let patch = json!({"Patch":{"name":"panel","maker":"Test","model":"Panel","mode":"Grid",
        "at":{"universe":1,"address":1}}});
    let waited = Instant::now();
    loop {
        let reply = command(&mut desk.socket, patch.clone()).await;
        if reply != json!({"Refused":{"reason":"NoSuchFixture"}}) {
            assert_eq!(reply, json!({"Patched":{"fixture":1}}));
            break;
        }
        assert!(
            waited.elapsed() < HANG_GUARD, // guard
            "hang: fixture not loaded"
        );
        tokio::task::yield_now().await;
    }
    std::fs::remove_file(folder.join("Panel.qxf")).unwrap();
    std::fs::remove_dir(folder).unwrap();

    desk.intensity(json!({"Fixture":{"fixture":1}}), 255).await;
    desk.intensity(json!({"Light":{"light":1}}), 173).await;
    accepted(
        &mut desk.socket,
        wave(
            1,
            json!({"Matrix":{"fixture":1}}),
            json!({"Inline":swatches(&[RED,BLUE])}),
        ),
    )
    .await;
    desk.wakes.set_time(desk.zero);
    let looping = start(&mut desk.socket, 1, 100, "Normal").await;
    for (ms, left, right) in [(0, RED, BLUE), (500, BLUE, RED), (1500, RED, BLUE)] {
        if ms == 1500 {
            accepted(&mut desk.socket, json!({"SetInternalTempo":{"bpm":60}})).await;
        }
        let frame = desk.frame(ms).await;
        assert_eq!(frame[0], 173, "master at {ms} ms");
        assert_eq!(
            frame[1..13],
            [left, right, right, left].concat(),
            "cells 2, 1, 3, 0 at {ms} ms"
        );
    }
    // On a once pass the right column reaches the end half a pass earlier
    // and holds the final colour. A Show play under Stay keeps both cells at its end
    // (a Manual one leaves nothing, #416).
    desk.wakes.set_time(desk.zero + Duration::from_millis(2000));
    accepted(&mut desk.socket, json!({"ReleaseHold":{"play":looping}})).await;
    accepted(&mut desk.socket, stay()).await;
    let once = json!({"StartLook":{"look":1,"rank":"Show",
        "use":{"spread":100,"speed":"Double","repeat":"Once"}}});
    assert!(command(&mut desk.socket, once).await["Started"]["play"].is_object());
    for (ms, left, right) in [
        (2000, RED, BLUE),
        (2750, [128, 0, 128], RED),
        (3000, RED, RED),
    ] {
        let frame = desk.frame(ms).await;
        assert_eq!(frame[0], 173, "master at {ms} ms");
        assert_eq!(
            frame[1..13],
            [left, right, right, left].concat(),
            "once at {ms} ms"
        );
    }

    // A dimmer among RGB heads invalidates the entire group. Test both the
    // initial Wave definition and a later group edit that would break it.
    accepted(&mut desk.socket, group("mixed", 2, 1)).await;
    let group_wave = wave(
        2,
        json!({"Group":{"group":"mixed"}}),
        json!({"Inline":swatches(&[RED])}),
    );
    assert_eq!(
        command(&mut desk.socket, group_wave.clone()).await,
        json!({"Refused":{"reason":{"Unsupported":{"light":1,"property":"Colour"}}}})
    );
    accepted(&mut desk.socket, group("mixed", 2, 3)).await;
    accepted(&mut desk.socket, group_wave).await;
    assert_eq!(
        command(&mut desk.socket, group("mixed", 2, 1)).await,
        json!({"Refused":{"reason":{"LookInUse":{"look":2}}}})
    );
    desk.finish().await;
}

fn group(name: &str, first: u16, second: u16) -> Value {
    json!({"SetGroup":{"name":name,"members":[{"Light":{"light":first}},{"Light":{"light":second}}]}})
}

// proves: f-fx
#[tokio::test(flavor = "multi_thread")]
async fn one_beat_wave_rounds_exact_swatch_midpoints_on_dmx() {
    let mut desk = Desk::new(None).await;
    let patch = json!({"PatchStrip":{"name":"pixel","pixels":1,"color":"Rgb","at":{"universe":1,"address":1}}});
    assert_eq!(
        command(&mut desk.socket, patch).await,
        json!({"Patched":{"fixture":1}})
    );
    desk.intensity(json!({"Fixture":{"fixture":1}}), 255).await;
    let mut pattern = wave(
        1,
        json!({"Matrix":{"fixture":1}}),
        json!({"Inline":swatches(&[RED, BLUE, GREEN])}),
    );
    pattern["PutPattern"]["pattern"]["Wave"]["period"] = json!(1);
    accepted(&mut desk.socket, pattern).await;
    desk.wakes.set_time(desk.zero);
    accepted(&mut desk.socket, json!({"SetInternalTempo":{"bpm":125}})).await;
    start(&mut desk.socket, 1, 0, "Normal").await;

    let mut actual = Vec::new();
    let mut expected = Vec::new();
    for (ms, rgb) in [
        (0, RED),
        (80, [128, 0, 128]),
        (160, BLUE),
        (240, [0, 128, 128]),
        (320, GREEN),
        (400, [128, 128, 0]),
        (480, RED),
        (520, [128, 0, 128]),
    ] {
        if ms == 480 {
            desk.wakes.set_time(desk.zero + Duration::from_millis(ms));
            accepted(&mut desk.socket, json!({"SetInternalTempo":{"bpm":250}})).await;
        }
        let frame = desk.frame(ms).await;
        actual.push((ms, [frame[0], frame[1], frame[2]]));
        expected.push((ms, rgb));
    }
    desk.finish().await;
    assert_eq!(actual, expected);
}

// proves: f-chaser
#[tokio::test(flavor = "multi_thread")]
async fn a_once_sequence_keeps_the_left_limit_of_its_fade_into_a_wave() {
    let mut desk = Desk::new(None).await;
    let patch = json!({"PatchStrip":{"name":"pixel","pixels":1,"color":"Rgb","at":{"universe":1,"address":1}}});
    assert_eq!(
        command(&mut desk.socket, patch).await,
        json!({"Patched":{"fixture":1}})
    );
    // Record takes every value of the programmer: the blue cue, look 1, comes before the
    // intensity.
    desk.cue(&[json!({"SetColour":{
        "target":{"Fixture":{"fixture":1}},"red":0,"green":0,"blue":65535
    }})])
    .await;
    desk.intensity(json!({"Fixture":{"fixture":1}}), 255).await;
    for edit in [
        wave(
            2,
            json!({"Matrix":{"fixture":1}}),
            json!({"Inline":swatches(&[RED, YELLOW])}),
        ),
        json!({"PutSequence":{"look":3,"name":"fade into Wave","sequence":{"items":[
            {"look":1,"width":8},{"look":2,"width":16,"transition":100}
        ]}}}),
        json!({"PutSequence":{"look":4,"name":"one beat","sequence":{"items":[{"look":3}]}}}),
    ] {
        accepted(&mut desk.socket, edit).await;
    }
    desk.wakes.set_time(desk.zero);
    // a Show play under Stay keeps its last moment (a Manual one leaves nothing, #416)
    accepted(&mut desk.socket, stay()).await;
    let once = json!({"StartLook":{"look":4,"rank":"Show","use":{"repeat":"Once"}}});
    assert!(command(&mut desk.socket, once).await["Started"]["play"].is_object());

    // At beat one, the 50% fade into the Wave reaches a rising half tie on red.
    // The sample immediately before that beat must round down and remain held.
    let mut actual = Vec::new();
    for ms in [0, 375, 500, 750] {
        let frame = desk.frame(ms).await;
        actual.push((ms, [frame[0], frame[1], frame[2]]));
    }
    desk.finish().await;
    assert_eq!(
        actual,
        [
            (0, BLUE),
            (375, [64, 16, 191]),
            (500, [127, 63, 128]),
            (750, [127, 63, 128]),
        ]
    );
}

// proves: f-palettes
#[tokio::test(flavor = "multi_thread")]
async fn group_reorder_reaches_a_wave_on_a_cue_and_a_playing_sequence() {
    let mut desk = Desk::new(None).await;
    let patch = json!({"PatchStrip":{"name":"pixels","pixels":4,"color":"Rgb","at":{"universe":1,"address":1}}});
    assert_eq!(
        command(&mut desk.socket, patch).await,
        json!({"Patched":{"fixture":1}})
    );
    // Record takes every value of the programmer: the cue of the palette, look 1, comes
    // before the intensity. Its entries give the swatches red and blue.
    desk.cue(&[colour(1, RED), colour(2, BLUE)]).await;
    desk.intensity(json!({"Fixture":{"fixture":1}}), 255).await;
    for edit in [group("left", 1, 2), group("right", 3, 4)] {
        accepted(&mut desk.socket, edit).await;
    }
    for (look, name) in [(2, "left"), (3, "right")] {
        accepted(
            &mut desk.socket,
            wave(
                look,
                json!({"Group":{"group":name}}),
                json!({"Cue":{"look":1}}),
            ),
        )
        .await;
    }
    let sequence = |speed| {
        json!({"PutSequence":{"look":4,"name":"row","sequence":{
        "items":[{"look":3,"width":128,"use":{"spread":100,"speed":speed}}]}}})
    };
    accepted(&mut desk.socket, sequence("Normal")).await;
    desk.wakes.set_time(desk.zero);
    // the Wave a stop keeps: a Show play under Stay (a stopped Manual one leaves nothing, #416)
    accepted(&mut desk.socket, stay()).await;
    let reply = command(
        &mut desk.socket,
        json!({"StartLook":{"look":2,"rank":"Show","use":{"spread":100,"speed":"Normal"}}}),
    )
    .await;
    let direct = reply["Started"]["play"].clone();
    assert!(direct.is_object(), "{reply}");
    start(&mut desk.socket, 4, 0, "Normal").await;
    let first = desk.frame(0).await;
    assert_eq!(first[..12], [RED, BLUE, RED, BLUE].concat());

    let warm = [191, 0, 64];
    let cool = [64, 0, 191];
    assert_eq!(
        desk.frame(125).await[..12],
        [warm, cool, warm, cool].concat()
    );

    // The reorder is read one period later at the same nonzero phase.
    accepted(&mut desk.socket, group("left", 2, 1)).await;
    let reordered = desk.frame(1125).await;
    assert_eq!(reordered[..12], [cool, warm, warm, cool].concat());

    // Changing only the nested speed keeps its parent's elapsed time. At 1.75
    // periods the double-speed child has reached exactly its second swatch.
    desk.wakes.set_time(desk.zero + Duration::from_millis(1750));
    accepted(&mut desk.socket, sequence("Double")).await;
    let sped = desk.frame(1750).await;
    let purple = [128, 0, 128];
    assert_eq!(sped[..12], [purple, purple, BLUE, RED].concat());

    let target = json!({"Group":{"group":"left"}});
    let five = [RED, BLUE, GREEN, RED, BLUE];
    // (the refused edit, its reason, the frame after it)
    let refusals = [
        (
            wave(2, target.clone(), json!({"Inline":swatches(&five)})),
            "NotACommand",
            [[12, 0, 243], [243, 0, 12], [230, 0, 25], [25, 0, 230]],
        ),
        (
            wave(2, target.clone(), json!({"Cue":{"look":"one"}})),
            "NotACommand",
            [[25, 0, 230], [230, 0, 25], [204, 0, 51], [51, 0, 204]],
        ),
        (
            wave(2, target, json!({"Inline":[{"red":-1,"green":2,"blue":3}]})),
            "NotACommand",
            [[38, 0, 217], [217, 0, 38], [179, 0, 76], [76, 0, 179]],
        ),
    ];
    for (index, (edit, reason, after)) in refusals.into_iter().enumerate() {
        assert_eq!(
            command(&mut desk.socket, edit).await,
            json!({"Refused":{"reason":reason}})
        );
        let ms = 2025 + 25 * index as u64;
        assert_eq!(
            desk.frame(ms).await[..12],
            after.concat(),
            "refusal {index}"
        );
    }
    // The stopped Wave keeps its original lights and palette, even after both
    // authored Waves move to inline colours on the other group.
    accepted(&mut desk.socket, json!({"StopLook":{"play":direct}})).await;
    for (look, colour) in [(2, RED), (3, BLUE)] {
        accepted(
            &mut desk.socket,
            wave(
                look,
                json!({"Group":{"group":"right"}}),
                json!({"Inline":swatches(&[colour])}),
            ),
        )
        .await;
    }
    let kept = [[38, 0, 217], [217, 0, 38]];
    assert_eq!(
        desk.frame(2150).await[..12],
        [kept[0], kept[1], BLUE, BLUE].concat(),
        "the first frame after the Wave edits"
    );
    let remove = json!({"RemoveLook":{"look":1}});
    for edit in [remove.clone(), group("left", 2, 3)] {
        assert_eq!(
            command(&mut desk.socket, edit).await,
            json!({"Refused":{"reason":{"LookInUse":{"look":2}}}})
        );
    }
    assert_eq!(
        desk.frame(2200).await[..12],
        [kept[0], kept[1], BLUE, BLUE].concat()
    );
    accepted(&mut desk.socket, json!({"ReleaseHold":{"play":direct}})).await;
    accepted(&mut desk.socket, remove).await;
    accepted(&mut desk.socket, group("left", 2, 3)).await;
    assert_eq!(
        desk.frame(2220).await[..12],
        [[0; 3], [0; 3], BLUE, BLUE].concat()
    );
    desk.finish().await;
}

// proves: f-fx
#[tokio::test(flavor = "multi_thread")]
async fn one_beat_wave_rounds_both_channels_up_at_an_exact_midpoint() {
    let mut desk = Desk::new(None).await;
    let patch = json!({"PatchStrip":{"name":"pixel","pixels":1,"color":"Rgb",
        "at":{"universe":1,"address":1}}});
    assert_eq!(
        command(&mut desk.socket, patch).await,
        json!({"Patched":{"fixture":1}})
    );
    desk.intensity(json!({"Fixture":{"fixture":1}}), 255).await;
    accepted(
        &mut desk.socket,
        json!({"SetGroup":{"name":"pixel","members":[{"Light":{"light":1}}]}}),
    )
    .await;
    accepted(
        &mut desk.socket,
        json!({"PutPattern":{"look":1,"name":"midpoints","pattern":{"Wave":{
            "target":{"Group":{"group":"pixel"}},"period":1,"palette":{"Inline":[
                {"red":255,"green":256,"blue":0},
                {"red":256,"green":255,"blue":0},
                {"red":0,"green":0,"blue":0}
            ]}
        }}}}),
    )
    .await;

    desk.wakes.set_time(desk.zero);
    accepted(&mut desk.socket, json!({"SetInternalTempo":{"bpm":100}})).await;
    start(&mut desk.socket, 1, 0, "Normal").await;
    let mut actual = [[0; 3]; 5];
    actual[0].copy_from_slice(&desk.frame(0).await[..3]);
    desk.wakes.set_time(desk.zero + Duration::from_millis(20));
    accepted(&mut desk.socket, json!({"SetInternalTempo":{"bpm":80}})).await;

    // 20 ms at 100 BPM and 100 ms at 80 BPM add up to 1/6 beat.
    // With three swatches, both channels then equal 255.5 before rounding.
    for (rgb, ms) in actual[1..].iter_mut().zip([100, 120, 140, 745]) {
        rgb.copy_from_slice(&desk.frame(ms).await[..3]);
    }
    desk.finish().await;
    assert_eq!(
        actual,
        [[0, 1, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 1, 0]]
    );
}
