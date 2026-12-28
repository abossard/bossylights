//! A show file with outputs (plan #507, part 2): the open starts them with the patch in
//! their first frame, all or nothing. Rows O1 to O11 and O9d.

use crate::output_common::{ASKED, Fake, read_message};
use cue_stacks::Show;
use engine::{Engine, Open, Sender, Wakes};
use engine_core::{
    Adapter, ChannelNumbers, Color, OpenFailure, OutputKind, OutputNumber, Rate, Refusal,
    RunNumbers, Status, Text, Universes,
};
use engine_core::{PatchCommand, Pixels, ShowFile, Unopened};
use engine_server::Virtual;
use outputs::Device;
use outputs::dmx_usb_pro::{DmxUsbPro, MESSAGE};
use rig::Patch;
use serialport::TTYPort;
use show_file::SavedOutput;
use std::io::Read;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

fn output(id: u8, kind: OutputKind, rate: Rate, first: u16, count: u16) -> SavedOutput {
    SavedOutput {
        id: OutputNumber::try_from(id).unwrap(),
        kind,
        rate,
        universes: RunNumbers { first, count },
    }
}

fn ddp(address: &str) -> OutputKind {
    OutputKind::Ddp {
        address: address.parse().unwrap(),
        color: Color::Rgb,
    }
}

const PRO: OutputKind = OutputKind::DmxUsbPro {
    adapter: Adapter::FIRST,
};

/// The engine's own `open` in virtual time, but adapter 1 is the fake that `find` gives.
fn with_adapter(find: outputs::dmx_usb_pro::Find) -> Open {
    let mut find = Some(find);
    Box::new(move |kind| match (kind, find.take()) {
        (OutputKind::DmxUsbPro { .. }, Some(find)) => {
            Ok(Box::new(DmxUsbPro::open_virtual(find)?) as Box<dyn Device>)
        }
        (OutputKind::DmxUsbPro { .. }, None) => Err(std::io::Error::other("one adapter")),
        (OutputKind::Ddp { .. }, _) => outputs::open_virtual(kind),
    })
}

/// `open`, counting each call in `opens`.
fn counted(mut open: Open, opens: &Arc<AtomicUsize>) -> Open {
    let opens = Arc::clone(opens);
    Box::new(move |kind| {
        opens.fetch_add(1, Ordering::Relaxed);
        open(kind)
    })
}

/// Opens `text` as the show file of `sender`, from a file of its own.
fn open_show(name: &str, text: Option<&str>, sender: &mut Sender) -> ShowFile {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join(format!("{name}.bossylights"));
    if let Some(text) = text {
        std::fs::write(&path, text).unwrap();
    }
    engine_server::show::open(&path, sender).unwrap()
}

fn text(patch: &Patch, outputs: &[SavedOutput]) -> String {
    show_file::write(patch, &Show::new(), outputs).unwrap()
}

/// The commands that the open of a file with no output queues on a new engine. An open of
/// outputs queues these and one more for each output.
fn commands_of_an_open_with_no_output() -> u64 {
    let (_engine, mut sender, _wakes) =
        Engine::start_virtual(Universes::new(4).unwrap(), Box::new(outputs::open_virtual)).unwrap();
    let file = text(&sender.patch(), &[]);
    let sent = sender.sent();
    open_show("bare", Some(&file), &mut sender);
    sender.sent() - sent
}

/// The numbers of the outputs the project has.
fn outputs_of(sender: &Sender) -> Vec<u8> {
    (1..)
        .zip(sender.project().outputs())
        .filter_map(|(number, output)| output.map(|_| number))
        .collect()
}

// proves: f-project, f-usbdmx
#[test]
fn a_show_opens_its_outputs_whole_or_not_at_all() {
    let local = ddp("127.0.0.1:4048");
    let across = PatchCommand::PatchStrip {
        name: Text::new("Across").unwrap(),
        pixels: Pixels::try_from(2).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 510,
        },
    };
    let cannot_open = Refusal::CannotOpen {
        why: OpenFailure::Unavailable,
    };
    // (row, the outputs of the file, a strip across universes 1 and 2, why it is left
    // alone, the outputs after the open). No file: `None`.
    type Case = (
        &'static str,
        Option<Vec<SavedOutput>>,
        bool,
        Option<Refusal>,
        Vec<u8>,
    );
    let cases: [Case; 13] = [
        ("O11 no file", None, false, None, vec![]),
        ("R1 no output", Some(vec![]), false, None, vec![]),
        (
            "O6 DDP",
            Some(vec![output(1, local, Rate::Sixty, 1, 1)]),
            false,
            None,
            vec![1],
        ),
        (
            "O2 DMX USB Pro, no adapter",
            Some(vec![output(1, PRO, Rate::FortyFour, 1, 1)]),
            false,
            None,
            vec![1],
        ),
        (
            "O7 the output streams the strip",
            Some(vec![output(3, local, Rate::Thirty, 1, 3)]),
            true,
            None,
            vec![3],
        ),
        (
            "O8 no output streams the strip",
            Some(vec![]),
            true,
            Some(Refusal::NotStreamed { first: 1, last: 2 }),
            vec![],
        ),
        (
            "O8 an output that does not stream the strip",
            Some(vec![output(1, local, Rate::Sixty, 1, 1)]),
            true,
            Some(Refusal::NotStreamed { first: 1, last: 2 }),
            vec![],
        ),
        (
            "O9a count 0",
            Some(vec![output(1, local, Rate::Sixty, 1, 0)]),
            false,
            Some(Refusal::NoSuchUniverse { universes: 4 }),
            vec![],
        ),
        (
            "O9a universe 5 of 4",
            Some(vec![output(1, local, Rate::Sixty, 5, 1)]),
            false,
            Some(Refusal::NoSuchUniverse { universes: 4 }),
            vec![],
        ),
        (
            "O9b DMX USB Pro, 2 universes",
            Some(vec![output(1, PRO, Rate::FortyFour, 1, 2)]),
            false,
            Some(Refusal::TooManyUniverses { most: 1 }),
            vec![],
        ),
        (
            "O9c DMX USB Pro at 60",
            Some(vec![output(1, PRO, Rate::Sixty, 1, 1)]),
            false,
            Some(Refusal::TooFast {
                most: Rate::FortyFour,
            }),
            vec![],
        ),
        (
            "O9d a device that cannot open",
            Some(vec![
                output(1, PRO, Rate::FortyFour, 1, 1),
                output(2, ddp("10.0.0.5:0"), Rate::Sixty, 1, 1),
            ]),
            false,
            Some(cannot_open),
            vec![],
        ),
        (
            "O10 output 2 refused",
            Some(vec![
                output(1, local, Rate::Sixty, 1, 1),
                output(2, PRO, Rate::Sixty, 1, 1),
            ]),
            false,
            Some(Refusal::TooFast {
                most: Rate::FortyFour,
            }),
            vec![],
        ),
    ];
    let bare = commands_of_an_open_with_no_output();
    for (row, outputs, strip, refused, after) in cases {
        let (find, _fake) = Fake::new(false);
        let opens = Arc::new(AtomicUsize::new(0));
        let open = counted(with_adapter(find), &opens);
        let (_engine, mut sender, _wakes) =
            Engine::start_virtual(Universes::new(4).unwrap(), open).unwrap();
        let before = sender.project();
        let mut patch = Patch::clone(&sender.patch());
        if strip {
            patch = patch.update(across, &[]).unwrap().0.unwrap();
        }
        let file = outputs.as_ref().map(|outputs| text(&patch, outputs));
        let sent = sender.sent();
        let opened = open_show("open", file.as_deref(), &mut sender);
        let why = match opened {
            ShowFile::LeftAlone {
                why: Unopened::Refused { reason },
            } => Some(reason),
            ShowFile::Kept => None,
            other @ (ShowFile::None | ShowFile::NotSaved | ShowFile::LeftAlone { .. }) => {
                panic!("{row}: {other:?}")
            }
        };
        let same = match (why, refused) {
            (Some(Refusal::CannotOpen { .. }), Some(Refusal::CannotOpen { .. })) => true,
            (why, refused) => why == refused,
        };
        assert!(same, "{row}: {why:?}");
        assert_eq!(outputs_of(&sender), after, "{row}");
        // the commands of an open with no output and each output's attach in one chunk, or
        // nothing
        let chunk = match refused {
            None => bare + outputs.map_or(0, |outputs| outputs.len() as u64),
            Some(_) => 0,
        };
        assert_eq!(sender.sent() - sent, chunk, "{row}");
        if refused.is_some() {
            // the whole project as it started: no output left opening
            assert_eq!(sender.project(), before, "{row}");
        }
        // a refusal of the check (step 1) opens no device
        if let Some(reason) = refused
            && !matches!(reason, Refusal::CannotOpen { .. })
        {
            assert_eq!(opens.load(Ordering::Relaxed), 0, "{row}");
        }
    }
}

/// A fixture at universe 1, address 1, whose one channel is a Pan that rests at 128
/// (`"default": 128`), and output 1 on adapter 1.
fn a_head_on_adapter_1() -> String {
    let mode = r#"{"name":"1ch","channels":[{"name":"Pan","byte":"Coarse","default":128,"direction":null,"ranges":[]}],"pixels":[],"layout":null,"degrees":null}"#;
    let pro = r#"{"id":1,"kind":{"DmxUsbPro":{"adapter":1}},"rate":"44","universes":{"first":1,"count":1}}"#;
    format!(
        r#"{{"patch":[{{"fixture":1,"name":"Head","mode":"m","at":{{"universe":1,"address":1}},"first":1}}],"groups":[],"looks":[],"rules":{{"brightness":"Latest","other_end":"Reveal"}},"modes":{{"m":{{"maker":"Example","model":"Head","mode":{mode}}}}},"outputs":[{pro}]}}"#
    )
}

/// The frame of a head at rest: label 6, length 513 (LSB first), start code 0, slot 1 at
/// 128 (`80`), 511 slots at 0, end `E7` (DMX USB Pro API v1.44, p.2).
fn at_rest() -> [u8; MESSAGE] {
    let mut frame = [0; MESSAGE];
    frame[..6].copy_from_slice(&[0x7E, 6, 0x01, 0x02, 0, 0x80]);
    frame[MESSAGE - 1] = 0xE7;
    frame
}

fn status(engine: &mut Engine) -> Option<Status> {
    let one = OutputNumber::try_from(1).unwrap();
    engine
        .latest()
        .output(one)
        .map(|output| output.connection())
}

/// Lets the engine wake until output 1 has the status `wanted`.
fn until_status(engine: &mut Engine, wakes: &Wakes, wanted: Status) {
    while status(engine) != Some(wanted) {
        wakes.wake().unwrap();
    }
}

// proves: f-project, f-usbdmx
#[test]
fn the_first_frame_of_a_shown_output_has_the_rest_of_its_channels() {
    let (find, mut fake) = Fake::new(true);
    let (mut engine, mut sender, wakes) =
        Engine::start_virtual(Universes::ONE, with_adapter(find)).unwrap();
    let opened = open_show("head", Some(&a_head_on_adapter_1()), &mut sender);
    assert_eq!(opened, ShowFile::Kept);
    let mut end = fake.next_end();
    // O1: no command was sent, the output runs. O1b: from the first frame on, and in each
    // frame until it runs, slot 1 has the rest of the Pan
    while status(&mut engine) != Some(Status::Running) {
        wakes.wake().unwrap();
        assert_eq!(read_message(&mut end), at_rest());
    }
}

// proves: f-project, f-usbdmx
#[test]
fn a_shown_output_with_no_adapter_runs_once_it_is_plugged_in() {
    let (find, mut fake) = Fake::new(false);
    let plugged = fake.plugged();
    let (mut engine, mut sender, wakes) =
        Engine::start_virtual(Universes::ONE, with_adapter(find)).unwrap();
    let opened = open_show("unplugged", Some(&a_head_on_adapter_1()), &mut sender);
    // O2: the show is kept, the output is not found
    assert_eq!(opened, ShowFile::Kept);
    until_status(&mut engine, &wakes, Status::NotFound);
    // O3: plugged in, it runs with no command, the head at rest
    plugged.store(true, std::sync::atomic::Ordering::Relaxed);
    let mut end = fake.next_end();
    wakes.wake().unwrap();
    assert_eq!(read_message(&mut end), at_rest());
    until_status(&mut engine, &wakes, Status::Running);
}

/// Every byte on `end` until the port thread closes the port.
fn until_closed(end: &mut TTYPort) -> Vec<u8> {
    let mut bytes = Vec::new();
    let mut chunk = [0; MESSAGE];
    while let Ok(read @ 1..) = end.read(&mut chunk) {
        bytes.extend_from_slice(&chunk[..read]);
    }
    bytes
}

// proves: f-project, f-usbdmx
#[test]
fn a_show_with_an_output_that_cannot_open_attaches_no_output() {
    let (find, mut fake) = Fake::new(true);
    let (_engine, mut sender, _wakes) =
        Engine::start_virtual(Universes::ONE, with_adapter(find)).unwrap();
    let head = a_head_on_adapter_1();
    // output 2 sends to port 0, which the socket refuses
    let ddp = r#"{"id":2,"kind":{"Ddp":{"address":"10.0.0.5:0","color":"Rgb"}},"rate":"60","universes":{"first":1,"count":1}}"#;
    let file = head.replace(r#"}}]}"#, &format!(r#"}}}},{ddp}]}}"#));
    assert!(file.contains(ddp), "{file}");
    let sent = sender.sent();
    let opened = open_show("cannot", Some(&file), &mut sender);
    assert!(
        matches!(
            opened,
            ShowFile::LeftAlone {
                why: Unopened::Refused {
                    reason: Refusal::CannotOpen { .. }
                }
            }
        ),
        "{opened:?}"
    );
    assert_eq!(outputs_of(&sender), Vec::<u8>::new());
    assert_eq!(sender.sent(), sent, "no chunk");
    // the opened device of output 1 is freed: its port closes, and it sent no frame
    let mut end = fake.next_end();
    let bytes = until_closed(&mut end);
    assert!(
        bytes.chunks(ASKED.len()).all(|ask| ask == ASKED),
        "only label 3 asks: {bytes:02X?}"
    );
}

/// Serves `engine` in virtual time with the show file at `path`, sends each of `commands`,
/// stops, and returns the replies. The last change is saved before the engine ends.
async fn serve_and_stop(
    path: &std::path::Path,
    engine: Engine,
    sender: Sender,
    clock: Virtual,
    commands: &[serde_json::Value],
) -> Vec<serde_json::Value> {
    use crate::wire_common::{answer, command, connect, send};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let show = engine_server::show::Source::File(path.to_path_buf());
    let serving = tokio::spawn(engine_server::serve_on(
        listener,
        engine,
        sender,
        Some(clock),
        None,
        Some(show),
    ));
    let mut socket = connect(address).await;
    let mut replies = Vec::new();
    for sent in commands {
        replies.push(command(&mut socket, sent.clone()).await);
    }
    send(&mut socket, &serde_json::json!("Stop")).await;
    assert_eq!(answer(&mut socket).await, serde_json::json!("Stopping"));
    let engine = serving.await.unwrap().unwrap();
    tokio::task::spawn_blocking(move || drop(engine))
        .await
        .unwrap();
    replies
}

// proves: f-project, f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn the_show_file_keeps_each_output_change_the_engine_accepts() {
    use serde_json::json;
    let local = ddp("127.0.0.1:4048");
    let across = PatchCommand::PatchStrip {
        name: Text::new("Across").unwrap(),
        pixels: Pixels::try_from(2).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 510,
        },
    };
    let set = |rate: serde_json::Value, count: u16| {
        json!({"SetOutput": {"output": 1, "kind": {"Ddp": {"address": "127.0.0.1:4048", "color": "Rgb"}},
            "universes": {"first": 1, "count": count}, "rate": rate}})
    };
    let pro_at_60 = json!({"SetOutput": {"output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
        "universes": {"first": 1, "count": 1}, "rate": "60"}});
    let remove = json!({"RemoveOutput": {"output": 1}});
    let accepted = json!("Accepted");
    let refused = |reason: serde_json::Value| json!({"Refused": {"reason": reason}});
    let one = |rate, count| vec![output(1, local, rate, 1, count)];
    // (row, a strip across universes 1 and 2, the outputs of the file before, the
    // commands, their replies, the outputs of the file after; `None`: not saved)
    let cases = [
        (
            "W1 SetOutput with no rate: the kind's",
            false,
            vec![],
            vec![set(json!(null), 1)],
            vec![accepted.clone()],
            Some(one(Rate::Sixty, 1)),
        ),
        (
            "W2, P1a the same output at another rate",
            false,
            one(Rate::Sixty, 1),
            vec![set(json!("30"), 1)],
            vec![accepted.clone()],
            Some(one(Rate::Thirty, 1)),
        ),
        (
            "W2 the same output over another run",
            false,
            one(Rate::Sixty, 1),
            vec![set(json!("60"), 2)],
            vec![accepted.clone()],
            Some(one(Rate::Sixty, 2)),
        ),
        (
            "W3 RemoveOutput",
            false,
            one(Rate::Sixty, 1),
            vec![remove.clone()],
            vec![accepted.clone()],
            Some(vec![]),
        ),
        (
            "W15 RemoveOutput before SetOutput",
            false,
            one(Rate::Sixty, 1),
            vec![remove.clone(), set(json!("30"), 1)],
            vec![accepted.clone(), accepted.clone()],
            Some(one(Rate::Thirty, 1)),
        ),
        (
            "W4 RemoveOutput of the output a strip needs",
            true,
            one(Rate::Sixty, 2),
            vec![remove.clone()],
            vec![refused(json!({"StreamsFixture": {"fixture": 1}}))],
            None,
        ),
        (
            "W5 SetOutput too fast",
            false,
            vec![],
            vec![pro_at_60],
            vec![refused(json!({"TooFast": {"most": "44"}}))],
            None,
        ),
        (
            "W13 SetOutput off a universe of the strip",
            true,
            one(Rate::Sixty, 2),
            vec![set(json!("60"), 1)],
            vec![refused(json!({"StreamsFixture": {"fixture": 1}}))],
            None,
        ),
    ];
    for (row, strip, before, commands, replies, after) in cases {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("w.bossylights");
        let (find, _fake) = Fake::new(false);
        let (engine, sender, clock) =
            Virtual::start_with(Universes::new(2).unwrap(), with_adapter(find)).unwrap();
        let mut patch = Patch::clone(&sender.patch());
        if strip {
            patch = patch.update(across, &[]).unwrap().0.unwrap();
        }
        let written = text(&patch, &before);
        std::fs::write(&path, &written).unwrap();
        let answered = serve_and_stop(&path, engine, sender, clock, &commands).await;
        assert_eq!(answered, replies, "{row}");
        let saved = std::fs::read_to_string(&path).unwrap();
        // W9: a status that changes while the engine runs saves nothing either
        let expected = after.map_or_else(|| written.clone(), |after| text(&patch, &after));
        assert_eq!(saved, expected, "{row}");
        // W8: the file opens again with the same outputs
        let (_engine, mut again, _wakes) =
            Engine::start_virtual(Universes::new(2).unwrap(), with_adapter(Fake::new(false).0))
                .unwrap();
        assert_eq!(
            open_show("again", Some(&saved), &mut again),
            ShowFile::Kept,
            "{row}"
        );
    }
}

/// Waits off the tick until the test reaches the next step. A dropped sender also
/// releases the gate, so a failed assertion cannot leave a device blocked.
#[cfg(unix)]
struct SwitchGate {
    arrived: tokio::sync::oneshot::Sender<()>,
    release: std::sync::mpsc::Receiver<()>,
}

#[cfg(unix)]
impl SwitchGate {
    fn wait(self) {
        let _ = self.arrived.send(());
        let _ = self.release.recv();
    }
}

#[cfg(unix)]
struct HeldReturn {
    device: Box<dyn Device>,
    gate: Option<SwitchGate>,
}

#[cfg(unix)]
impl Device for HeldReturn {
    fn take(&mut self, bytes: &[u8]) -> engine_core::Outcome {
        self.device.take(bytes)
    }

    fn finish_route(&mut self) {
        if let Some(gate) = self.gate.take() {
            gate.wait();
        }
        self.device.finish_route();
    }
}

/// Waits until the show file at `path` is not `before` any more, and checks it. The engine
/// runs on while it is.
#[cfg(unix)]
async fn next_save(
    address: std::net::SocketAddr,
    path: &std::path::Path,
    before: &str,
    expected: &str,
    row: &str,
) {
    let saved = loop {
        let text = std::fs::read_to_string(path).unwrap();
        if text != before {
            break text;
        }
        crate::wire_common::advance(address, crate::wire_common::FRAME_TIME).await;
    };
    assert_eq!(saved, expected, "{row}: the next save");
}

// proves: f-project, f-reroute
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
async fn the_show_file_keeps_the_output_that_settled_before_stop() {
    use crate::wire_common::{answer, command, connect, send};
    use serde_json::json;
    use std::fs::File;
    use std::os::unix::fs::MetadataExt;

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Case {
        StopBeforePublish,
        StopAfterPublish,
        OpenSucceeds,
        OpenFails,
    }

    for (row, case) in [
        ("W7a Stop before publication", Case::StopBeforePublish),
        ("W7b Stop during handoff", Case::StopAfterPublish),
        (
            "W11, W15 patch and refused removal during an open that succeeds",
            Case::OpenSucceeds,
        ),
        ("W12, P1b patch during an open that fails", Case::OpenFails),
    ] {
        let (_wire, local) = crate::output_stream::receiver(Color::Rgb);
        let kind = match case {
            Case::OpenFails => ddp("127.0.0.1:0"),
            Case::StopBeforePublish | Case::StopAfterPublish | Case::OpenSucceeds => local,
        };
        let (arrived, waiting) = tokio::sync::oneshot::channel();
        let (resume, release) = std::sync::mpsc::channel();
        let mut gate = Some(SwitchGate { arrived, release });
        let mut adapter = with_adapter(Fake::new(false).0);
        let open: Open = Box::new(move |kind| {
            if kind == PRO && case == Case::StopAfterPublish {
                return adapter(kind).map(|device| {
                    Box::new(HeldReturn {
                        device,
                        gate: gate.take(),
                    }) as Box<dyn Device>
                });
            }
            if kind != PRO
                && let Some(gate) = gate.take()
            {
                gate.wait();
            }
            adapter(kind)
        });
        let (engine, sender, clock) = Virtual::start_with(Universes::ONE, open).unwrap();
        let was = [output(1, PRO, Rate::FortyFour, 1, 1)];
        let to = [output(1, kind, Rate::Sixty, 1, 1)];
        let patch = sender.patch();
        let strip = json!({"PatchStrip": {"name": "A strip", "pixels": 2, "color": "Rgb",
            "at": {"universe": 1, "address": 2}}});
        let patched = patch
            .update(
                PatchCommand::PatchStrip {
                    name: Text::new("A strip").unwrap(),
                    pixels: Pixels::try_from(2).unwrap(),
                    color: Color::Rgb,
                    at: ChannelNumbers {
                        universe: 1,
                        address: 2,
                    },
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap();
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("switch.bossylights");
        let before = text(&patch, &was);
        std::fs::write(&path, &before).unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let serving = tokio::spawn(engine_server::serve_on(
            listener,
            engine,
            sender,
            Some(clock),
            None,
            Some(engine_server::show::Source::File(path.clone())),
        ));
        let mut writer = connect(address).await;
        let mut operator = connect(address).await;
        let set = json!({"SetOutput": {"output": 1, "kind": kind, "rate": "60",
            "universes": {"first": 1, "count": 1}}});
        send(&mut writer, &json!({"Send": {"command": set}})).await;
        waiting.await.unwrap();
        let (expected, held_file) = match case {
            Case::StopBeforePublish | Case::StopAfterPublish => {
                send(&mut operator, &json!("Stop")).await;
                assert_eq!(answer(&mut operator).await, "Stopping", "{row}");
                assert_eq!(answer(&mut writer).await, "Stopping", "{row}");
                resume.send(()).unwrap();
                let expected = if case == Case::StopBeforePublish {
                    before
                } else {
                    text(&patch, &to)
                };
                (expected, None)
            }
            Case::OpenSucceeds | Case::OpenFails => {
                if case == Case::OpenSucceeds {
                    let remove = json!({"RemoveOutput": {"output": 1}});
                    assert_eq!(
                        command(&mut operator, remove).await,
                        json!({"Refused": {"reason": "Opening"}}),
                        "{row}"
                    );
                }
                assert_eq!(
                    command(&mut operator, strip).await,
                    json!({"Patched": {"fixture": 1}}),
                    "{row}"
                );
                let during = text(&patched, &was);
                next_save(address, &path, &before, &during, row).await;
                let held_file = File::open(&path).unwrap();
                resume.send(()).unwrap();
                let reply = answer(&mut writer).await;
                let (expected, held_file) = if case == Case::OpenSucceeds {
                    assert_eq!(reply, "Accepted", "{row}");
                    let expected = text(&patched, &to);
                    // The settle alone must trigger this save. Do not send Stop first.
                    next_save(address, &path, &during, &expected, row).await;
                    (expected, None)
                } else {
                    assert!(
                        reply["Refused"]["reason"]["CannotOpen"].is_object(),
                        "{row}: {reply}"
                    );
                    (during, Some(held_file))
                };
                send(&mut operator, &json!("Stop")).await;
                assert_eq!(answer(&mut operator).await, "Stopping", "{row}");
                (expected, held_file)
            }
        };
        let engine = serving.await.unwrap().unwrap();
        tokio::task::spawn_blocking(move || drop(engine))
            .await
            .unwrap();
        let saved = std::fs::read_to_string(&path).unwrap();
        assert_eq!(saved, expected, "{row}");
        if let Some(held_file) = held_file {
            // A save replaces the file atomically. Holding it open prevents reuse of
            // its inode, so even a second save of identical bytes would be visible.
            assert_eq!(
                std::fs::metadata(&path).unwrap().ino(),
                held_file.metadata().unwrap().ino(),
                "{row}: the failed open saved again"
            );
        }
        if case == Case::StopAfterPublish {
            let (_engine, mut again, _wakes) =
                Engine::start_virtual(Universes::ONE, Box::new(outputs::open_virtual)).unwrap();
            assert_eq!(
                engine_server::show::open(&path, &mut again).unwrap(),
                ShowFile::Kept,
                "{row}"
            );
            assert_eq!(outputs_of(&again), [1], "{row}");
        }
    }
}

/// Slot 1 of each label 6 frame on `end`, until the port thread closes the port.
fn slot_1_of_each_frame(mut end: TTYPort) -> Vec<u8> {
    use std::io::Read as _;
    let mut slots = Vec::new();
    let mut message = [0; MESSAGE];
    loop {
        let (head, rest) = message.split_at_mut(ASKED.len());
        if end.read_exact(head).is_err() {
            return slots;
        }
        if *head == ASKED {
            continue;
        }
        if end.read_exact(rest).is_err() {
            return slots;
        }
        slots.push(message[5]);
    }
}

/// Row W16: output 1 of a show runs on adapter 1; `SetOutput` moves it to DDP. The old
/// device gets `finish_route` (output-cutover T8) before the reply, which needs the lane
/// the show's chunk recorded in the front.
// proves: f-project, f-usbdmx
#[tokio::test(flavor = "multi_thread")]
async fn a_shown_output_reroutes_through_the_cutover() {
    use crate::cutover::Drain;
    use crate::output_stream as stream;
    use crate::wire_common::{FRAME_TIME, advance, answer, command, connect, send};
    use serde_json::json;
    use std::sync::atomic::AtomicUsize;
    use std::sync::{Arc, mpsc};
    let (find, mut fake) = Fake::new(true);
    let (wire, kind) = stream::receiver(Color::Rgb);
    let (entered, returning) = mpsc::channel();
    let (let_go, wait) = mpsc::channel();
    let mut first = Some((find, (entered, wait)));
    let open: Open = Box::new(move |kind| match (kind, first.take()) {
        (OutputKind::DmxUsbPro { .. }, Some((find, gate))) => Ok(Box::new(Drain {
            device: Box::new(DmxUsbPro::open_virtual(find)?),
            live: Arc::new(AtomicUsize::new(1)),
            gate: Some(gate),
        }) as Box<dyn Device>),
        (OutputKind::DmxUsbPro { .. }, None) => Err(std::io::Error::other("one adapter")),
        (OutputKind::Ddp { .. }, _) => outputs::open_virtual(kind),
    });
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("w16.bossylights");
    std::fs::write(&path, a_head_on_adapter_1()).unwrap();
    let (engine, sender, clock) = Virtual::start_with(Universes::ONE, open).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let show = engine_server::show::Source::File(path.clone());
    let serving = tokio::spawn(engine_server::serve_on(
        listener,
        engine,
        sender,
        Some(clock),
        None,
        Some(show),
    ));
    let end = fake.next_end();
    let reading = thread::spawn(move || slot_1_of_each_frame(end));
    // the old device gets frames before the reroute
    advance(address, FRAME_TIME).await;
    let mut socket = connect(address).await;
    let to_ddp = json!({"SetOutput": {"output": 1, "kind": kind,
        "universes": {"first": 1, "count": 1}, "rate": "60"}});
    let reply = tokio::spawn(async move {
        let reply = command(&mut socket, to_ddp).await;
        (socket, reply)
    });
    tokio::task::spawn_blocking(move || returning.recv())
        .await
        .unwrap()
        .unwrap();
    assert!(
        !reply.is_finished(),
        "no reply before the old device returned"
    );
    let_go.send(()).unwrap();
    let (mut socket, reply) = reply.await.unwrap();
    assert_eq!(reply, json!("Accepted"));
    advance(address, FRAME_TIME).await;
    // the first DDP packet: version 1 and push, RGB 8 bits, the head at rest
    let mut packet = [0; 1500];
    wire.recv(&mut packet).expect("hang: no DDP packet came");
    assert_eq!(
        (packet[0], packet[2], packet[10]),
        (0x41, 0x0B, 0x80),
        "{:02X?}",
        &packet[..11]
    );
    send(&mut socket, &json!("Stop")).await;
    assert_eq!(answer(&mut socket).await, json!("Stopping"));
    let engine = serving.await.unwrap().unwrap();
    tokio::task::spawn_blocking(move || drop(engine))
        .await
        .unwrap();
    // each frame on the adapter had the head at rest, until the port closed
    let slots = reading.join().unwrap();
    assert!(!slots.is_empty(), "no frame on the adapter");
    assert!(slots.iter().all(|slot| *slot == 0x80), "{slots:02X?}");
}

/// A number and the word of the outputs that a plus joins, as in "a number plus the
/// outputs of the show": the start of the number in the text.
fn number_plus_outputs(text: &str) -> Option<usize> {
    let outputs = concat!("out", "puts");
    for (plus, _) in text.match_indices('+') {
        if !text[plus + 1..].trim_start().starts_with(outputs) {
            continue;
        }
        let before = text[..plus].trim_end();
        let digits = before.bytes().rev().take_while(u8::is_ascii_digit).count();
        let start = before.len() - digits;
        let word_before = before[..start]
            .bytes()
            .next_back()
            .is_some_and(|b| b.is_ascii_alphanumeric() || b == b'_');
        if digits > 0 && !word_before && before.as_bytes()[start] != b'0' {
            return Some(start);
        }
    }
    None
}

/// A call of the length that a plus joins to a number in the same statement: the text
/// from the call to the end of its line.
fn length_plus_number(text: &str) -> Option<&str> {
    let call = concat!("len", "()");
    for (at, _) in text.match_indices(call) {
        let from = at + call.len();
        let rest = &text[from..];
        let line = rest.find([';', '\n']).unwrap_or(rest.len());
        for (plus, _) in rest[..line].match_indices('+') {
            if rest[plus + 1..]
                .trim_start()
                .starts_with(|c: char| ('1'..='9').contains(&c))
            {
                return Some(&text[at..from + line]);
            }
        }
    }
    None
}

/// The test of a show with outputs counts no command as a number. The open takes its
/// commands from the outputs that the show lists.
#[test]
fn a_show_open_counts_its_commands_from_its_outputs_and_not_as_a_number() {
    let source = include_str!("show_outputs.rs");
    assert!(!source.is_empty(), "show_outputs.rs has text");
    assert_eq!(
        number_plus_outputs(source),
        None,
        "show_outputs.rs gives the commands of a show open as a number plus the outputs"
    );
    assert_eq!(
        length_plus_number(source),
        None,
        "show_outputs.rs gives the commands of a show open as a length plus a number"
    );
}
