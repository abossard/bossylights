//! The checks for the first day with hardware (#505, `plans/505.md`), end to end: each runs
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
use serde_json::json;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::{self, Command, Output};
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
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../scripts/hardware-run.mjs");
        let mut node = Command::new("node");
        node.arg(script)
            .arg(check)
            .args(["--engine", &self.address.to_string()])
            .args(["--wait", &HANG_GUARD.as_secs().to_string()])
            .args(options);
        let run = tokio::task::spawn_blocking(move || node.output().unwrap());
        let limit = HANG_GUARD * 2; // guard
        tokio::time::timeout(limit, run)
            .await
            .expect("hang: the check never ended")
            .unwrap()
    }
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

/// A folder with these files of the library of the repository (`fixtures/qlcplus`).
fn library(files: &[&str]) -> PathBuf {
    let name = files.join("+").replace('/', "-");
    let folder =
        Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("hardware-{}-{name}", process::id()));
    fs::create_dir_all(&folder).unwrap();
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

/// The options of `hardware:light` for `light` at address 1, off again at once.
fn options(light: &Light) -> [&'static str; 10] {
    let Light(_, maker, model, mode) = *light;
    let named = ["--maker", maker, "--model", model, "--mode", mode];
    let [a, b, c, d, e, f] = named;
    [a, b, c, d, e, f, "--address", "1", "--seconds", "0"]
}

/// The rows of `hardware:light` (`plans/505.md`, part 3), each at address 1 and a test of its
/// own: a test holds one engine. The on frame is a hand table from the fixture's QLC+ file:
/// intensity and colour channels at full, every other channel at its rest. After the check,
/// each slot is 0 again.
///
/// | Row | File, mode | Channels from address 1 | On |
/// |---|---|---|---|
/// | dimmer only | ADJ Encore FR50z, `1-Channel` | Master Dimmer | 255 |
/// | shutter closed at 0 | ADJ Encore FR50z, `2-Channel` | Master Dimmer; Strobe: 0 to 31 `ShutterClose`, 32 to 63 `ShutterOpen` | 255 32: the strobe rests at its first open byte |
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
        let mut socket = connect(rig.address).await;
        let usb = json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": {"first": universe, "count": 1}, "rate": null,
        }});
        assert_eq!(command(&mut socket, usb).await, json!("Accepted"));
    }
    let run = rig.check("light", &options(&light)).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(run.status.success(), "{out}{err}");
    let lit = rig
        .heard
        .lock()
        .unwrap()
        .iter()
        .position(|slots| slots == &frame(on));
    let lit = lit.unwrap_or_else(|| panic!("no frame {on:?}. {out}"));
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
    let run = rig.check("light", &options(&light)).await;
    let (out, err) = (text(&run.stdout), text(&run.stderr));
    assert!(!run.status.success(), "{out}{err}");
    assert_eq!(
        err.trim(),
        "Nothing to light: the mode has no intensity and no colour channel"
    );
    let mut socket = connect(rig.address).await;
    send(&mut socket, &json!("Query")).await;
    assert_eq!(answer(&mut socket).await["Picture"]["patch"], json!([]));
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
