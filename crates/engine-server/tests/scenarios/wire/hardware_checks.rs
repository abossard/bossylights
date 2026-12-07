//! The checks for the first day with hardware (#505, `docs/history/process/plans/505.md`), end to end: each runs
//! `node scripts/hardware-run.mjs` against a served engine whose adapter 1 is a fake DMX
//! USB Pro. The script is a client of that engine only: it never opens a port.
//!
//! Expected bytes come from the ENTTEC DMX USB Pro API v1.44 (`docs/design/outputs-dmx-usb-pro.md`):
//!
//! | Message | Bytes |
//! |---|---|
//! | Send DMX, label 6 (p.4) | `7E 06 01 02` (513 bytes of data), `00` (start code), 512 slots, `E7` |
//! | Widget settings, label 3 answer (p.3) | firmware `2C 01`, break 9, mark 1, rate 40: the defaults |
//!
//! The fake adapter keeps only whole label 6 messages (`common::listen`): what the tests
//! below read is their 512 slots. One frame of a widget at rate 40 is 1 s / 40 = 25 ms.

use crate::wire_common as common;

use common::{HANG_GUARD, Heard, answer, command, connect, send, serve};
use engine::{Engine, Universes};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use std::{fs, thread};

/// A served engine with no output, adapter 1 a fake DMX USB Pro that answers label 3 with
/// the defaults and keeps every whole label 6 message.
struct Rig {
    address: SocketAddr,
    heard: Heard,
    stop: Arc<AtomicBool>,
}

impl Rig {
    async fn new() -> Self {
        Self::with(None, Universes::ONE).await
    }

    /// The engine with `universes`, its library read from `fixtures`.
    async fn with(fixtures: Option<PathBuf>, universes: Universes) -> Self {
        let (heard, stop) = (Heard::default(), Arc::new(AtomicBool::new(false)));
        let open = common::open(Some(Arc::clone(&heard)), Arc::clone(&stop));
        let (engine, sender) = Engine::start_with(universes, open).unwrap();
        let address = serve(engine, sender, fixtures).await;
        Self {
            address,
            heard,
            stop,
        }
    }

    /// Runs `npm run hardware:<check>` as the owner does, with `options`. Its waits are
    /// hang guards as long as the test's; the test waits for it off the served engine's
    /// threads.
    async fn check(&self, check: &str, options: &[&str]) -> Output {
        finish(self.start(check, options)).await
    }

    /// Starts the check and leaves it running: the test acts on the engine meanwhile.
    fn start(&self, check: &str, options: &[&str]) -> Child {
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/hardware-run.mjs");
        Command::new("node")
            .arg(script)
            .arg(check)
            .args(["--engine", &self.address.to_string()])
            .args(["--wait", &HANG_GUARD.as_secs().to_string()])
            .args(options)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap()
    }

    /// The engine's answer to `command`, on a connection of its own.
    async fn ask(&self, command_: Value) -> Value {
        command(&mut connect(self.address).await, command_).await
    }

    /// Output 1 on adapter 1, on `universe`.
    async fn output(&self, universe: u16) {
        let usb = json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": {"first": universe, "count": 1}, "rate": null,
        }});
        assert_eq!(self.ask(usb).await, json!("Accepted"));
    }

    /// The patch, as the picture shows it.
    async fn patch(&self) -> Value {
        let mut socket = connect(self.address).await;
        send(&mut socket, &json!("Query")).await;
        answer(&mut socket).await["Picture"]["patch"].clone()
    }

    /// Waits until the patch is empty: the engine takes an `Unpatch` for its next frame.
    async fn until_unpatched(&self) {
        let mut socket = connect(self.address).await;
        let started = Instant::now();
        loop {
            send(&mut socket, &json!("Query")).await;
            let patch = answer(&mut socket).await["Picture"]["patch"].clone();
            if patch == json!([]) {
                return;
            }
            let hung = started.elapsed() > HANG_GUARD; // guard
            assert!(!hung, "hang: a fixture stays patched: {patch}");
            tokio::time::sleep(Duration::from_millis(10)).await; // poll
        }
    }
}

/// What a started check printed, once it ended. The test waits for it off the served
/// engine's threads.
async fn finish(child: Child) -> Output {
    let run = tokio::task::spawn_blocking(move || child.wait_with_output().unwrap());
    let limit = HANG_GUARD * 2; // guard
    tokio::time::timeout(limit, run)
        .await
        .expect("hang: the check never ended")
        .unwrap()
}

impl Drop for Rig {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn adapter_found_names_the_usb_id_and_the_answer_of_the_widget() {
    let rig = Rig::new().await;
    let run = rig.check("adapter", &[]).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(run.status.success(), "{out}{err}");
    assert_eq!(
        out.lines().collect::<Vec<_>>(),
        [
            "Adapter found.",
            r#"  USB id    0403:6001 "DMX USB PRO": the engine opens only this id"#,
            "  Output 1  Running, universe 1",
            "  Widget    answered: it sends 40 DMX frames a second",
        ]
    );
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn dmx_out_sends_each_channel_at_0_and_counts_the_frames() {
    let rig = Rig::new().await;
    let run = rig.check("dmx-out", &["--seconds", "1"]).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(run.status.success(), "{out}{err}");
    let heard = rig.heard.lock().unwrap().clone();
    assert!(!heard.is_empty(), "the adapter got no label 6 message");
    assert!(
        heard.iter().all(|slots| slots == &[0; 512]),
        "a slot above 0"
    );
    let counted = out.lines().last().unwrap_or_default();
    let accepted: u32 = counted
        .split(" frames accepted, ")
        .next()
        .and_then(|n| n.parse().ok())
        .unwrap_or_else(|| panic!("no count: {out}"));
    assert!(accepted > 0, "{out}");
    assert!(counted.ends_with(" dropped, 0 failed in 1 s"), "{out}");
}

/// A new folder with these files of the library of the repository (`fixtures/qlcplus`): a
/// test in parallel cannot write over a file that this engine reads (#558).
fn library(files: &[&str]) -> PathBuf {
    let name = files.join("+").replace('/', "-");
    let folder = tempfile::Builder::new()
        .prefix(&format!("hardware-{name}-"))
        .tempdir_in(env!("CARGO_TARGET_TMPDIR"))
        .unwrap()
        .keep();
    let qlcplus = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/qlcplus");
    for file in files {
        let to = folder.join(Path::new(file).file_name().unwrap());
        fs::copy(qlcplus.join(file), to).unwrap();
    }
    folder
}

/// Waits until the adapter heard a frame after the one at `lit`, with every slot at 0.
fn until_dark(heard: &Heard, lit: usize) {
    let started = Instant::now();
    loop {
        let dark = {
            let heard = heard.lock().unwrap();
            heard.len() > lit + 1 && heard.last() == Some(&[0; 512])
        };
        if dark {
            return;
        }
        let hung = started.elapsed() > HANG_GUARD; // guard
        assert!(!hung, "hang: the light never went dark");
        thread::sleep(Duration::from_millis(10)); // poll
    }
}

/// A frame of 512 slots: `on` from slot 1, every other slot 0.
fn frame(on: &[u8]) -> [u8; 512] {
    let mut slots = [0; 512];
    slots[..on.len()].copy_from_slice(on);
    slots
}

/// A light as the owner names it: its file in `fixtures/qlcplus`, maker, model and mode.
struct Light(&'static str, &'static str, &'static str, &'static str);

const FR50Z: &str = "American_DJ/American-DJ-Encore-FR50z.qxf";
const RGB: &str = "Generic/Generic-Generic-RGB.qxf";

/// The options of `hardware:light` for `light` at address 1, on for `seconds`.
fn options(light: &Light, seconds: &'static str) -> [&'static str; 10] {
    let Light(_, maker, model, mode) = *light;
    let named = ["--maker", maker, "--model", model, "--mode", mode];
    let [a, b, c, d, e, f] = named;
    [a, b, c, d, e, f, "--address", "1", "--seconds", seconds]
}

/// Waits until the adapter heard the frame of a light that is on: `on` from slot 1. Its place.
async fn until_lit(heard: &Heard, on: &[u8]) -> usize {
    let (heard, on) = (Arc::clone(heard), frame(on));
    let lit = move || {
        let started = Instant::now();
        loop {
            if let Some(at) = heard.lock().unwrap().iter().position(|slots| slots == &on) {
                return at;
            }
            let hung = started.elapsed() > HANG_GUARD; // guard
            assert!(!hung, "hang: the light never went on");
            thread::sleep(Duration::from_millis(10)); // poll
        }
    };
    tokio::task::spawn_blocking(lit).await.unwrap()
}

/// Waits until the adapter heard 2 frames more than `count`.
fn until_more(heard: &Heard, count: usize) {
    let started = Instant::now();
    while heard.lock().unwrap().len() < count + 2 {
        let hung = started.elapsed() > HANG_GUARD; // guard
        assert!(!hung, "hang: no frame came");
        thread::sleep(Duration::from_millis(10)); // poll
    }
}

/// The rows of `hardware:light` (`docs/history/process/plans/505.md`, part 3), each at address 1 and a test of its
/// own: a test holds one engine. The on frame is a hand table from the fixture's QLC+ file:
/// intensity and colour channels at full, every other channel at its rest. After the check,
/// each slot is 0 again.
///
/// | Row | File, mode | Channels from address 1 | On |
/// |---|---|---|---|
/// | dimmer only | ADJ Encore FR50z, `1-Channel` | Master Dimmer | 255 |
/// | shutter closed at 0 | ADJ Encore FR50z, `2-Channel` | Master Dimmer; Strobe: 0 to 31 `ShutterClose`, 32 to 63 `ShutterOpen` | 255 32: the strobe rests at its first open byte (`rig/src/channels.rs`, `rests`), not at the file's `Default="40"`. Both are in the `ShutterOpen` range 32 to 63, so the light is on |
/// | 16-bit dimmer | ADJ Encore FR50z, `2-2-Channel` | Master Dimmer, Dimmer Fine (`IntensityMasterDimmerFine`) | 255 255 |
/// | RGB only | Generic RGB, `RGB` | Red, Green, Blue | 255 255 255 |
/// | dimmer and RGB | Generic RGB, `Dimmer RGB` | Dimmer, Red, Green, Blue | 255 255 255 255 |
/// | more than one cell | ADJ Dotz Bar 1.4, `12 Channel` | 4 cells of Red, Green, Blue | 12 x 255 |
/// | output on universe 2 | Generic RGB, `RGB`, at universe 2 | Red, Green, Blue | 255 255 255: the adapter sends universe 2 |
async fn answers(light: Light, on: &[u8], universe: u16) {
    let file = light.0;
    let universes = Universes::new(universe).unwrap();
    let rig = Rig::with(Some(library(&[file])), universes).await;
    if universe != 1 {
        rig.output(universe).await;
    }
    let run = rig.check("light", &options(&light, "0")).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(run.status.success(), "{out}{err}");
    // a frame the adapter accepted is on its way to the widget: it can come after the check ends
    let lit = until_lit(&rig.heard, on).await;
    until_dark(&rig.heard, lit);
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_with_a_dimmer_only_answers() {
    answers(
        Light(FR50Z, "American DJ", "Encore FR50z", "1-Channel"),
        &[255],
        1,
    )
    .await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_whose_shutter_is_closed_at_0_answers_with_its_shutter_at_rest() {
    answers(
        Light(FR50Z, "American DJ", "Encore FR50z", "2-Channel"),
        &[255, 32],
        1,
    )
    .await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_with_a_16_bit_dimmer_answers_with_both_bytes() {
    answers(
        Light(FR50Z, "American DJ", "Encore FR50z", "2-2-Channel"),
        &[255, 255],
        1,
    )
    .await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_with_rgb_only_answers_white() {
    answers(Light(RGB, "Generic", "Generic RGB", "RGB"), &[255; 3], 1).await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_with_a_dimmer_and_rgb_answers_white() {
    answers(
        Light(RGB, "Generic", "Generic RGB", "Dimmer RGB"),
        &[255; 4],
        1,
    )
    .await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_with_four_cells_answers_with_each_cell() {
    let bar = Light(
        "American_DJ/American-DJ-Dotz-Bar-1.4.qxf",
        "American DJ",
        "Dotz Bar 1.4",
        "12 Channel",
    );
    answers(bar, &[255; 12], 1).await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_answers_in_the_universe_of_output_1() {
    answers(Light(RGB, "Generic", "Generic RGB", "RGB"), &[255; 3], 2).await;
}

/// Fog runs in each of these: the engine's role of the channel is never a dimmer, so the
/// check refuses the fixture before it patches it, and no slot leaves 0.
///
/// | File, mode | The fog channel |
/// |---|---|
/// | Stairville AF-150, `1ch` | `Pump`, group Intensity, on a Smoke file |
/// | Stairville ZF-1500, `Normal` | `Intensity`, preset `IntensityDimmer`, on a Smoke file |
async fn refused(light: Light) {
    let rig = Rig::with(Some(library(&[light.0])), Universes::ONE).await;
    rig.output(1).await;
    let run = rig.check("light", &options(&light, "0")).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(!run.status.success(), "{out}{err}");
    assert_eq!(
        err.trim(),
        "Nothing to light: the mode has no intensity and no colour channel"
    );
    assert_eq!(rig.patch().await, json!([]));
    let count = rig.heard.lock().unwrap().len();
    until_more(&rig.heard, count);
    let heard = rig.heard.lock().unwrap().clone();
    assert!(
        heard.iter().all(|slots| slots == &[0; 512]),
        "a slot left 0"
    );
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_fog_machine_with_fog_in_the_intensity_group_is_refused() {
    refused(Light(
        "Stairville/Stairville-AF-150.qxf",
        "Stairville",
        "AF-150",
        "1ch",
    ))
    .await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_fog_machine_with_a_fog_dimmer_preset_is_refused() {
    refused(Light(
        "Stairville/Stairville-ZF-1500.qxf",
        "Stairville",
        "ZF-1500",
        "Normal",
    ))
    .await;
}

const GENERIC_RGB: Light = Light(RGB, "Generic", "Generic RGB", "RGB");

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_light_is_not_patched_while_blackout_is_on() {
    let rig = Rig::with(Some(library(&[RGB])), Universes::ONE).await;
    let latch = json!({"SetBlackoutLatch": {"on": true}});
    assert_eq!(rig.ask(latch).await, json!("Accepted"));
    let run = rig.check("light", &options(&GENERIC_RGB, "0")).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(!run.status.success(), "{out}{err}");
    assert!(err.starts_with("Blackout is on"), "{err}");
    assert_eq!(rig.patch().await, json!([]));
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_fixture_an_earlier_check_left_is_removed_first() {
    let rig = Rig::with(Some(library(&[RGB])), Universes::ONE).await;
    let left = json!({"Patch": {
        "name": "hardware check", "maker": "Generic", "model": "Generic RGB", "mode": "RGB",
        "at": {"universe": 1, "address": 100},
    }});
    // the library is read in the background: the first patches may find nothing
    let mut socket = connect(rig.address).await;
    let started = Instant::now();
    while command(&mut socket, left.clone()).await
        == json!({"Refused": {"reason": "NoSuchFixture"}})
    {
        let hung = started.elapsed() > HANG_GUARD; // guard
        assert!(!hung, "hang: no library");
        tokio::time::sleep(Duration::from_millis(10)).await; // poll
    }
    let run = rig.check("light", &options(&GENERIC_RGB, "0")).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(run.status.success(), "{out}{err}");
    assert!(
        out.starts_with("Fixture 1 was left by an earlier check"),
        "{out}"
    );
    let lit = until_lit(&rig.heard, &[255; 3]).await;
    until_dark(&rig.heard, lit);
    rig.until_unpatched().await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn blackout_while_the_light_is_on_ends_the_check() {
    let rig = Rig::with(Some(library(&[RGB])), Universes::ONE).await;
    let check = rig.start("light", &options(&GENERIC_RGB, "600"));
    until_lit(&rig.heard, &[255; 3]).await;
    let latch = json!({"SetBlackoutLatch": {"on": true}});
    assert_eq!(rig.ask(latch).await, json!("Accepted"));
    let run = finish(check).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(!run.status.success(), "{out}{err}");
    assert!(
        out.contains("Blackout went on: the light cannot answer"),
        "{out}"
    );
    rig.until_unpatched().await;
}

// proves: f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn ctrl_c_while_the_light_is_on_makes_it_dark() {
    let rig = Rig::with(Some(library(&[RGB])), Universes::ONE).await;
    let mut check = rig.start("light", &options(&GENERIC_RGB, "600"));
    // the check says so once it is on: a Ctrl-C before that makes the light dark with exit 1
    let stdout = BufReader::new(check.stdout.take().unwrap());
    let on = tokio::task::spawn_blocking(move || {
        let mut lines = stdout.lines();
        loop {
            match lines.next() {
                Some(Ok(line)) if line == "The light is on." => return lines,
                Some(Ok(_)) => {}
                Some(Err(_)) | None => panic!("the check ended before the light was on"),
            }
        }
    });
    let limit = HANG_GUARD; // guard
    let lines = tokio::time::timeout(limit, on)
        .await
        .expect("hang: the light never went on")
        .unwrap();
    let lit = until_lit(&rig.heard, &[255; 3]).await;
    let interrupt = Command::new("kill")
        .args(["-INT", &check.id().to_string()])
        .status()
        .unwrap();
    assert!(interrupt.success());
    let run = finish(check).await;
    let rest = tokio::task::spawn_blocking(move || lines.map_while(Result::ok).collect::<Vec<_>>());
    let rest = rest.await.unwrap();
    assert!(run.status.success(), "{rest:?}{}", text(&run.stderr));
    let last = rest.last().map(String::as_str);
    assert_eq!(
        last,
        Some("The light is dark again. Did it go on, then dark?")
    );
    until_dark(&rig.heard, lit);
    rig.until_unpatched().await;
}
