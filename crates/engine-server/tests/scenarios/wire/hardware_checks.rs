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

use common::{HANG_GUARD, Heard, serve};
use engine::{Engine, Universes};
use std::net::SocketAddr;
use std::path::Path;
use std::process::{Command, Output};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// A served engine with no output, adapter 1 a fake DMX USB Pro that answers label 3 with
/// the defaults and keeps every whole label 6 message.
struct Rig {
    address: SocketAddr,
    heard: Heard,
    stop: Arc<AtomicBool>,
}

impl Rig {
    async fn new() -> Self {
        let (heard, stop) = (Heard::default(), Arc::new(AtomicBool::new(false)));
        let open = common::open(Some(Arc::clone(&heard)), Arc::clone(&stop));
        let (engine, sender) = Engine::start_with(Universes::ONE, open).unwrap();
        let address = serve(engine, sender, None).await;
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
