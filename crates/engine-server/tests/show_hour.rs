//! SHOW-HOUR: the garage show in virtual time, with presses in each cycle of 30 s. No frame is
//! lost, Blackout is dark, Release all gives the output from before, and 2 runs of the same
//! presses give equal frames, also with telemetry. A collector that is gone loses only spans, and
//! the engine counts each one. The minute is in the normal suite, and `npm run show-hour` runs the
//! hour.
//!
//! BEAT-SOUND-DELAY: the same show plays to the sound of click_120, and the 4 lines have a new colour on
//! each beat. The traces lead from each beat of the sound to the frames that the devices got.

#[path = "common/mod.rs"]
mod common;
#[path = "../examples/shared/show_hour.rs"]
mod show_hour;
#[allow(dead_code, reason = "this test uses only a part of the sounds")]
#[path = "../../audio/tests/sounds/mod.rs"]
mod sounds;

use common::{Socket, advance, answer, command, connect, post, send, taken};
use engine::Open;
use engine_core::{Outcome, OutputKind, Universes};
use engine_server::show::Source;
use engine_server::{Files, FxFolders, Sources, Virtual, serve_with};
use outputs::Device;
use serde_json::{Value, json};
use show_hour::{Light, MOVER, light, output, presses, show, spans_of};
use std::hash::{DefaultHasher, Hasher};
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::runtime::Builder;
use tokio::sync::watch;

const MINUTE: u64 = 60;
const HOUR: u64 = 60 * MINUTE;

/// The seconds after the middle of the show when the operator moves Master fast, and when the lost
/// collector closes its port.
const FAST: u64 = 10;
const CLOSES: u64 = 15;
/// The spans that the engine keeps for a collector that does not answer.
const ROOM: u64 = 2048;
/// The steps of the fast move. Each one is a press with 5 spans, so they are more than 2 times `ROOM`.
const STEPS: u64 = 1000;
/// The presses after which the log takes the records, before the engine has no room for more.
const QUESTION: usize = 100;

/// The engine time of the first sample of click_120, in ms, and how long the engine hears it, in s.
const SOUND: usize = 2000;
const HEARS: usize = 14;
/// The clicks until the tempo and the grid are the ones of the sound.
const SETTLES: usize = 9;
/// The frames of the lines until the picture of a script shows a step: the script draws a picture for
/// the frame after, and 50 pictures in a second for 60 frames.
const PICTURE: usize = 2;
const NS_IN_MS: u64 = 1_000_000;
/// The largest distance of a beat from its click, in ns.
const NEAR: u64 = 10 * NS_IN_MS;

/// The stack of a run: as large as the main thread of the engine has, where the server runs.
const STACK: usize = 8 << 20;

/// The 2 outputs: the DDP device of the 4 lines, and the DMX USB Pro.
const RATES: [f64; 2] = [60.0, 44.0];
const DDP: usize = 0;
const DMX: usize = 1;

/// What a device got.
#[derive(Default)]
struct Got {
    frames: u64,
    hash: DefaultHasher,
    last: Vec<u8>,
    /// Each frame whose first light has another colour than in the frame before: its number, and
    /// which of red, green and blue are on. The brightness is no colour.
    steps: Vec<(usize, [bool; 3])>,
}

/// A device with no socket: it takes each frame.
struct Tap(Arc<Mutex<Got>>);

impl Device for Tap {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        let mut got = self.0.lock().unwrap();
        if let Some(&[red, green, blue]) = frame.first_chunk() {
            let colour = [red, green, blue].map(|value| value > 0);
            if got.steps.last().is_none_or(|(_, last)| *last != colour) {
                let number = usize::try_from(got.frames).unwrap();
                got.steps.push((number, colour));
            }
        }
        got.frames += 1;
        got.hash.write(frame);
        got.last.clear();
        got.last.extend(frame);
        Outcome::Accepted
    }
}

/// The frames of each output from the start to the end of a second: their count and their hash.
type Second = [(u64, u64); 2];

#[derive(Clone, Copy, Debug)]
enum Telemetry {
    Off,
    Metrics,
    Traces,
    /// Traces, and a collector that gives no answer to a trace from the middle of the show, and
    /// then closes its port.
    LostCollector,
}

#[test]
fn a_minute_of_the_garage_show_gives_equal_frames_in_2_runs_and_with_telemetry() {
    use Telemetry::{LostCollector, Metrics, Off, Traces};
    equal_runs(MINUTE, &[Off, Off, Metrics, Traces, LostCollector]);
}

#[test]
#[ignore = "slow: `npm run show-hour` runs it"]
fn an_hour_of_the_garage_show_gives_equal_frames_in_2_runs() {
    equal_runs(HOUR, &[Telemetry::Off, Telemetry::Off]);
}

#[test]
fn each_beat_of_the_sound_has_a_trace_to_the_first_frames_with_its_step() {
    use Telemetry::{Metrics, Traces};
    let runs = [Metrics, Traces].map(|telemetry| {
        let desk = thread::Builder::new().stack_size(STACK);
        desk.spawn(move || {
            let runtime = Builder::new_current_thread().enable_all().build();
            runtime.unwrap().block_on(run_sound(telemetry))
        })
        .unwrap()
    });
    let [metrics, traces] = runs.map(|run| run.join().unwrap());
    assert!(metrics == traces, "the traces change no frame");
}

/// Runs the lines with a new colour on each beat of click_120 in their own engine, and checks the
/// trace of each beat against the sound, the frames and the spans of the collector.
async fn run_sound(telemetry: Telemetry) -> Second {
    let folder = tempfile::tempdir().unwrap();
    let got: [Arc<Mutex<Got>>; 2] = Default::default();
    let mut socket = start(folder.path(), &got).await;
    let address = address_of(&socket);
    let collector = Collector::start().await;
    let to = json!({"Collector": collector.address.to_string()});
    log(&mut socket, to).await;
    assert!(log_with(&mut socket, telemetry).await.is_none());
    let samples = sounds::bytes(&sounds::samples("click_120"));
    let reply = post(address, &format!("/test/samples?time={SOUND}"), &samples).await;
    assert!(reply.starts_with("HTTP/1.1 200"), "{reply}");
    for press in [
        json!({"SetAudioInput": {"input": "Click"}}),
        json!({"PressButton": {"stack": 3}}),
        json!({"ReleaseButton": {"stack": 3}}),
    ] {
        let reply = command(&mut socket, press).await;
        assert!(taken(&reply) || reply["Started"].is_object(), "{reply}");
    }
    let mut frames = [vec![], vec![]];
    for _ in 0..SOUND / 1000 + HEARS {
        let reply = advance(address, 1000).await;
        for row in reply["outputs"].as_array().unwrap() {
            let output = usize::try_from(row["output"].as_u64().unwrap()).unwrap();
            let times = row["times"].as_array().unwrap().iter();
            frames[output - 1].extend(times.map(|ms| ns(ms.as_f64().unwrap())));
        }
        take_records(&mut socket).await;
    }
    // The traces end, and the collector stays for their last spans.
    log(&mut socket, json!({"Choice": "Metrics"})).await;
    let lines = log_lines(folder.path());
    let beats: Vec<_> = lines
        .iter()
        .filter(|line| line["beat"].is_object())
        .collect();
    if matches!(telemetry, Telemetry::Traces) {
        let steps: Vec<_> = (got[DDP].lock().unwrap().steps.iter())
            .map(|(number, _)| frames[DDP][*number])
            .collect();
        check_beats(&beats, &frames, &steps);
        check_spans(&lines, &beats, &collector).await;
    } else {
        assert_eq!(beats, [&Value::Null; 0], "only the traces have the beats");
    }
    got.each_ref().map(|got| {
        let got = got.lock().unwrap();
        (got.frames, got.hash.finish())
    })
}

fn ns(ms: f64) -> u64 {
    // The engine gives whole ns, and `ms` has a rounding error far below 1 ns.
    (ms * 1e6).round() as u64
}

/// Each click of the sound has 1 beat, and its trace has the frame of each output at the next step
/// of the grid: `frames` are the times of all frames, and `steps` are the ones of the frames of the
/// lines with a new colour, as the device got them. The lines change their colour 1 time for each
/// step.
fn check_beats(beats: &[&Value], frames: &[Vec<u64>; 2], steps: &[u64]) {
    let clicks: Vec<_> = (sounds::beats("click_120").into_iter())
        .map(|sample| u64::try_from(SOUND + sample / 30).unwrap() * NS_IN_MS)
        .collect();
    let of = |beat: &&Value| {
        let at = beat["beat"]["at"].as_u64().unwrap();
        (0..clicks.len()).min_by_key(|click| clicks[*click].abs_diff(at))
    };
    let heard: Vec<_> = (beats.iter().filter_map(of))
        .filter(|click| *click >= SETTLES)
        .collect();
    // The engine also hears the clicks in the time of the presses.
    let end = u64::try_from(SOUND + 1000 * HEARS).unwrap() * NS_IN_MS;
    let least = clicks.iter().filter(|click| **click < end).count();
    let all: Vec<_> = (SETTLES..least.max(SETTLES + heard.len())).collect();
    assert_eq!(heard, all, "each click has 1 beat");

    let mut traced = Vec::new();
    for line in beats {
        let beat = &line["beat"];
        let time = |of: &Value| of.as_u64().unwrap_or_else(|| panic!("no time: {line}"));
        let step = time(&beat["step"]);
        let [came, found, read] = ["came", "found", "read"].map(|key| time(&beat[key]));
        let off = |click: usize| clicks[click].abs_diff(time(&beat["at"]));
        assert!(
            of(line) < Some(SETTLES) || of(line).map(off) <= Some(NEAR),
            "the beat is on the click: {line}"
        );
        assert!(
            (came..=read).contains(&found),
            "the analysis found the beat in the block before the engine took it: {line}"
        );
        assert!(
            time(&beat["at"]) + read <= step,
            "the step comes after the engine took the beat: {line}"
        );
        let first = frames
            .each_ref()
            .map(|frames| frames.iter().find(|at| **at >= step));
        let [Some(ddp), Some(dmx)] = first else {
            // The session ended before the step of the last beat.
            continue;
        };
        assert!(
            (step..=*ddp.min(dmx)).contains(&time(&beat["frame"]["at"])),
            "the engine frame has the step: {line}"
        );
        let mut outputs = beat["outputs"].as_array().unwrap().clone();
        outputs.sort_by_key(|took| took["output"].as_u64());
        let first = [
            json!({"output": 1, "at": ddp}),
            json!({"output": 2, "at": dmx}),
        ];
        assert_eq!(outputs, first, "the first frames with the step: {line}");
        assert_eq!(beat["waits"], json!([]));
        if of(line) >= Some(SETTLES) {
            traced.push(*ddp);
        }
    }
    // The last step has no frames after it.
    traced.pop();
    let from = steps.iter().position(|step| *step >= traced[0]);
    let new = &steps[from.expect("the lines have a new colour after the first beat")..];
    let place = |time: &u64| frames[DDP].binary_search(time).unwrap();
    for (first, new) in traced.iter().zip(new) {
        assert!(
            (place(first)..=place(first) + PICTURE).contains(&place(new)),
            "1 new colour for each step: the step is in the frame at {first}, and the colour in the one at {new}"
        );
    }
    assert!(new.len() >= traced.len(), "a new colour for each step");
}

/// The collector has the way of each beat with the times of the file.
async fn check_spans(lines: &[Value], beats: &[&Value], collector: &Collector) {
    let load = lines.iter().rfind(|line| line["load"].is_object()).unwrap();
    assert_eq!(counts(&load["load"]["spans"])[1], 0, "no span is lost");
    let all: u64 = lines.iter().map(spans_of).sum();
    let mut came = collector.came.clone();
    let answered = |_: &[u64; 2]| collector.answered.load(Ordering::SeqCst) >= all;
    came.wait_for(answered).await.unwrap();

    let session = lines.iter().find(|line| line["session"].is_object());
    let start = session.unwrap()["session"]["start"].as_u64().unwrap() * NS_IN_MS;
    let got = collector.spans.lock().unwrap();
    for line in beats {
        let line_id = format!("{:016x}", line["n"].as_u64().unwrap());
        let mut spans: Vec<_> = (got.iter())
            .filter(|span| span["traceId"].as_str().unwrap().ends_with(&line_id))
            .map(|span| {
                let time = |key: &str| span[key].as_str().unwrap().parse::<u64>().unwrap() - start;
                let name = span["name"].as_str().unwrap().to_owned();
                (name, time("startTimeUnixNano"), time("endTimeUnixNano"))
            })
            .collect();
        spans.sort();
        assert_eq!(spans, spans_of_beat(&line["beat"]), "the spans of {line}");
    }
}

/// The spans of a beat, each with its start and its end, in the order of their names.
fn spans_of_beat(beat: &Value) -> Vec<(String, u64, u64)> {
    let time = |of: &Value| of.as_u64().unwrap();
    let [at, step] = ["at", "step"].map(|key| time(&beat[key]));
    let [came, found, read] = ["came", "found", "read"].map(|key| at + time(&beat[key]));
    let mut spans = vec![
        ("Input block".to_owned(), at, came),
        ("Beat detection".to_owned(), came, found),
        ("Read".to_owned(), found, read),
        ("FX step".to_owned(), read, step),
    ];
    if let frame @ Value::Object(_) = &beat["frame"] {
        let sent = time(&frame["at"]) + time(&frame["work"]);
        spans.push(("Engine frame".to_owned(), time(&frame["at"]), sent));
        spans.extend(beat["outputs"].as_array().unwrap().iter().map(|took| {
            (
                format!("Output {}", took["output"]),
                sent,
                time(&took["at"]),
            )
        }));
    }
    let end = spans.iter().map(|(_, _, end)| *end).max().unwrap();
    spans.push(("Beat".to_owned(), at, end));
    spans.sort();
    spans
}

/// Runs `length` seconds of the show one time with each of `telemetry`, side by side: each run
/// gives the frames of the first one.
fn equal_runs(length: u64, telemetry: &[Telemetry]) {
    let runs: Vec<_> = telemetry
        .iter()
        .map(|telemetry| {
            let telemetry = *telemetry;
            let desk = thread::Builder::new().stack_size(STACK);
            desk.spawn(move || {
                let runtime = Builder::new_current_thread().enable_all().build();
                runtime.unwrap().block_on(run(length, telemetry))
            })
            .unwrap()
        })
        .collect();
    let mut first: Option<Vec<Second>> = None;
    for (run, telemetry) in runs.into_iter().zip(telemetry) {
        let seconds = run.join().unwrap();
        let first = first.get_or_insert_with(|| seconds.clone());
        let differs = first.iter().zip(&seconds).position(|(one, two)| one != two);
        assert_eq!(
            differs, None,
            "the first second that differs with {telemetry:?}"
        );
    }
}

/// Runs `length` seconds of the show in its own engine, and checks each second.
async fn run(length: u64, telemetry: Telemetry) -> Vec<Second> {
    let folder = tempfile::tempdir().unwrap();
    let got: [Arc<Mutex<Got>>; 2] = Default::default();
    let mut socket = start(folder.path(), &got).await;
    let address = address_of(&socket);
    let mut collector = log_with(&mut socket, telemetry).await;
    let middle = length / 2;
    let logs = !matches!(telemetry, Telemetry::Off);

    let last = || got.each_ref().map(|got| got.lock().unwrap().last.clone());
    let mut times = [Times::default(), Times::default()];
    let mut seconds = Vec::new();
    let reply = advance(address, 1000).await;
    for (output, times) in times.iter_mut().enumerate() {
        times.add(&reply["outputs"], output);
    }
    let rest = last();
    for second in 0..length {
        let mut all = presses(second);
        if second == middle + FAST {
            all.extend(fast_master());
        }
        if logs {
            take_records(&mut socket).await;
        }
        for (number, press) in (1..).zip(all) {
            let reply = command(&mut socket, press.clone()).await;
            assert!(
                taken(&reply) || reply["Started"].is_object(),
                "{press} in second {second}: {reply}"
            );
            if logs && number % QUESTION == 0 {
                take_records(&mut socket).await;
            }
        }
        if let Some(collector) = &mut collector {
            if second == middle {
                collector.hold().await;
            } else if second == middle + CLOSES {
                collector.close().await;
            }
        }
        let reply = advance(address, 1000).await;
        for (output, (times, got)) in times.iter_mut().zip(&got).enumerate() {
            times.add(&reply["outputs"], output);
            assert_eq!(
                got.lock().unwrap().frames,
                times.frames,
                "the device got each frame of output {} in second {second}",
                output + 1
            );
        }
        check_light(second, &last(), &rest);
        seconds.push(got.each_ref().map(|got| {
            let got = got.lock().unwrap();
            (got.frames, got.hash.finish())
        }));
    }
    if logs {
        log(&mut socket, json!({"Choice": "Off"})).await;
        let answered = collector.map(|collector| collector.answered.load(Ordering::SeqCst));
        check_lost(&log_lines(folder.path()), answered);
    }
    seconds
}

/// The operator moves Master to and fro, and back to 100%.
fn fast_master() -> impl Iterator<Item = Value> {
    (1..=STEPS).map(|step| {
        let level = if step == STEPS { 255 } else { step % 255 };
        json!({"SetMaster": {"level": level}})
    })
}

/// The lines of the one session log below `folder`.
fn log_lines(folder: &Path) -> Vec<Value> {
    let logs = std::fs::read_dir(folder.join("session-logs")).unwrap();
    let [log] = &logs.map(|log| log.unwrap().path()).collect::<Vec<_>>()[..] else {
        panic!("the session has one file")
    };
    let text = std::fs::read_to_string(log).unwrap();
    text.lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

/// The file has each line. Each span of its traces is with the collector, which `answered` so
/// many, or it waits, or it is lost. With no collector, no load counts spans.
fn check_lost(lines: &[Value], answered: Option<u64>) {
    let mut spans = 0;
    let mut last = &Value::Null;
    for line in lines {
        spans += spans_of(line);
        let load = &line["load"];
        if !load.is_object() {
            continue;
        }
        for lost in ["records_lost", "lines_lost"] {
            assert_eq!(load[lost], 0, "the file has each press: {load}");
        }
        last = &load["spans"];
        let Some(answered) = answered else {
            assert!(last.is_null(), "no collector, so no spans: {last}");
            continue;
        };
        let [waiting, lost] = counts(last);
        assert!(waiting <= ROOM, "a span that has no room is lost: {last}");
        assert!(
            waiting + lost <= spans && spans <= answered + waiting + lost,
            "{spans} spans up to this load, {answered} answered: {last}"
        );
    }
    let Some(answered) = answered else { return };
    let [waiting, lost] = counts(last);
    assert!(lost > 0, "the collector is gone, so spans are lost: {last}");
    assert_eq!(
        answered + waiting + lost,
        spans,
        "each span of the file is answered ({answered}), or it is in {last}"
    );
}

/// The spans that wait for the collector, and the lost ones.
fn counts(spans: &Value) -> [u64; 2] {
    ["waiting", "lost"].map(|count| {
        let number = spans[count].as_u64();
        number.unwrap_or_else(|| panic!("the load has no count of the {count} spans: {spans}"))
    })
}

/// The frames that the engine says it sent to 1 output.
#[derive(Default)]
struct Times {
    frames: u64,
    last: Option<f64>,
}

impl Times {
    /// Adds the times that `outputs`, of the reply of an advance, has for `output`. No time
    /// between 2 frames is 2 frame times or more.
    fn add(&mut self, outputs: &Value, output: usize) {
        for row in outputs.as_array().unwrap() {
            if row["output"] != json!(output + 1) {
                continue;
            }
            for time in row["times"].as_array().unwrap() {
                let time = time.as_f64().unwrap();
                let gap = self.last.map_or(0.0, |last| time - last);
                assert!(
                    gap < 2.0 * 1000.0 / RATES[output],
                    "output {} lost a frame before {time} ms: {gap} ms with none",
                    output + 1
                );
                self.last = Some(time);
                self.frames += 1;
            }
        }
    }
}

/// The last frame of each output in `second` is the light of the show.
fn check_light(second: u64, last: &[Vec<u8>; 2], rest: &[Vec<u8>; 2]) {
    match light(second) {
        Light::Rest => assert_eq!(last, rest, "the output at rest in second {second}"),
        Light::Shows { mover } => {
            assert_eq!(last[DMX][MOVER], mover, "the Mover in second {second}");
        }
        Light::Dark => {
            assert_eq!(
                last[DMX][MOVER], 0,
                "the Mover in Blackout in second {second}"
            );
            let lit = last[DDP].iter().filter(|value| **value > 0).count();
            assert_eq!(lit, 0, "the lines in Blackout in second {second}");
        }
    }
}

/// An engine in virtual time with the show and its 2 outputs, which `got` hears.
async fn start(folder: &Path, got: &[Arc<Mutex<Got>>; 2]) -> Socket {
    let file = folder.join("hour.bossylights");
    std::fs::write(&file, show().to_string()).unwrap();
    let [ddp, dmx] = got.each_ref().map(Arc::clone);
    let open: Open = Box::new(move |kind| {
        Ok(Box::new(Tap(Arc::clone(match kind {
            OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } => &ddp,
            OutputKind::DmxUsbPro { .. } => &dmx,
        }))))
    });
    let (engine, sender, clock) = Virtual::start_with(Universes::new(8).unwrap(), open).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let files = Files {
        fixtures: None,
        show: Some(Source::File(file)),
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts: FxFolders {
            shipped: Some(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fx-scripts")),
            own: None,
        },
        engine_rules: None,
        session_logs: Some(folder.join("session-logs")),
        doctor: None,
    };
    tokio::spawn(serve_with(
        listener,
        engine,
        sender,
        Some(clock),
        Sources::default(),
        files,
        None,
        false,
        Ipv4Addr::LOCALHOST,
    ));
    let mut socket = connect(address).await;
    let ddp = json!({"Ddp": {"address": "127.0.0.1:4048", "color": "Rgbw"}});
    let dmx = json!({"DmxUsbPro": {"adapter": 1}});
    for set in [
        json!({"SetInternalTempo": {"bpm": 120}}),
        output(1, &ddp, [2, 4], "60"),
        output(2, &dmx, [1, 1], "44"),
    ] {
        assert_eq!(command(&mut socket, set).await, "Accepted");
    }
    socket
}

fn address_of(socket: &Socket) -> SocketAddr {
    let tokio_tungstenite::MaybeTlsStream::Plain(tcp) = socket.get_ref() else {
        unreachable!("the tests use no TLS")
    };
    tcp.peer_addr().unwrap()
}

/// Sets the session log to `telemetry`, and gives its collector when it has one.
async fn log_with(socket: &mut Socket, telemetry: Telemetry) -> Option<Collector> {
    let (choice, collector) = match telemetry {
        Telemetry::Off => ("Off", None),
        Telemetry::Metrics => ("Metrics", None),
        Telemetry::Traces => ("Traces", None),
        Telemetry::LostCollector => ("Traces", Some(Collector::start().await)),
    };
    if let Some(collector) = &collector {
        let to = json!({"Collector": collector.address.to_string()});
        log(socket, to).await;
    }
    log(socket, json!({"Choice": choice})).await;
    collector
}

/// The log gets each record up to now: in virtual time the engine takes them only at a question.
async fn take_records(socket: &mut Socket) {
    send(socket, &json!({"Engine": {"part": null, "text": false}})).await;
    let reply = answer(socket).await;
    assert!(reply["Engine"].is_object(), "{reply}");
}

async fn log(socket: &mut Socket, setting: Value) {
    send(socket, &json!({"SessionLog": setting})).await;
    assert_eq!(answer(socket).await, "Accepted");
}

/// A collector that answers each request with 200 until it holds the ones with spans.
struct Collector {
    address: SocketAddr,
    /// The spans that it answered: their count, and each one as it came.
    answered: Arc<AtomicU64>,
    spans: Arc<Mutex<Vec<Value>>>,
    holds: watch::Sender<bool>,
    /// The requests with spans that came, and those of them that it holds.
    came: watch::Receiver<[u64; 2]>,
    answers: tokio::task::JoinHandle<()>,
}

impl Collector {
    async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let answered = Arc::new(AtomicU64::new(0));
        let (holds, holding) = watch::channel(false);
        let (requests, came) = watch::channel([0, 0]);
        let count = Arc::clone(&answered);
        let spans = Arc::new(Mutex::new(Vec::new()));
        let all = Arc::clone(&spans);
        let answers = tokio::spawn(async move {
            let mut held = Vec::new();
            loop {
                let (mut tcp, _) = listener.accept().await.unwrap();
                let new = read_request(&mut tcp).await;
                let spans = u64::try_from(new.len()).unwrap();
                let holds = spans > 0 && *holding.borrow();
                if holds {
                    held.push(tcp);
                } else {
                    all.lock().unwrap().extend(new);
                    count.fetch_add(spans, Ordering::SeqCst);
                    let answer =
                        b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    tcp.write_all(answer).await.unwrap();
                }
                requests.send_modify(|[came, held]| {
                    *came += u64::from(spans > 0);
                    *held += u64::from(holds);
                });
            }
        });
        Self {
            address,
            answered,
            spans,
            holds,
            came,
            answers,
        }
    }

    /// Gives no answer to spans from now on, once some came: so the engine loses a collector that
    /// it had.
    async fn hold(&mut self) {
        self.came.wait_for(|[came, _]| *came > 0).await.unwrap();
        self.holds.send(true).unwrap();
    }

    /// Closes the port and each request that it holds. The first of these came, so the engine has
    /// each answer from before.
    async fn close(&mut self) {
        self.came.wait_for(|[_, held]| *held > 0).await.unwrap();
        self.answers.abort();
        assert!((&mut self.answers).await.unwrap_err().is_cancelled());
    }
}

/// Reads the head of a request and as many bytes as its `Content-Length` says, and gives the
/// its spans.
async fn read_request(tcp: &mut TcpStream) -> Vec<Value> {
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        head.push(tcp.read_u8().await.unwrap());
    }
    let head = String::from_utf8(head).unwrap();
    let length = head
        .lines()
        .find_map(|line| line.strip_prefix("Content-Length: "))
        .unwrap();
    let mut body = vec![0; length.parse().unwrap()];
    tcp.read_exact(&mut body).await.unwrap();
    let body: Value = serde_json::from_slice(&body).unwrap();
    let list = |value: &Value, key: &str| value[key].as_array().cloned().unwrap_or_default();
    list(&body, "resourceSpans")
        .iter()
        .flat_map(|resource| list(resource, "scopeSpans"))
        .flat_map(|scope| list(&scope, "spans"))
        .collect()
}
