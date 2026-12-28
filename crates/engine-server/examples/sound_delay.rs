//! From the sound to the light in real time (BEAT-SOUND-DELAY): click_120 plays into a loopback
//! device, the desk hears it there, and the 4 lines get a new colour on each beat.
//!
//! `sound_delay [off|traces] [--hour | --seconds N] [--input NAME]` runs 1 mode, or with none both
//! of them, for 1 minute each. The first 10 s, in which the grid comes to the sound, do not count.
//! It writes `reports/sound-delay/<time>.json`, with 1 row for each click, and prints a table.
//!
//! The sound has the time at which the system plays it, and a DMX packet has the time at which the
//! system received it. So no measured time comes from the session log. The numbers, in µs:
//!
//! - `sound_to_change`: from a click to the first packet after it with a new colour.
//! - `grid_lag`: from a click to the nearest packet with a new colour, below 0 when it comes
//!   before the click.
//! - `trace`: from a beat of the sound to the first frame with the next step of the grid, as the
//!   session log has it.
//! - `measured`: the same way, from the click to the packet with the colour of this step.
//! - `measured_minus_trace`: the difference. A script shows its picture 1 or 2 frames after the
//!   step, and this time is in it.
//!
//! Do not compare the 2 modes with each other. A beat lasts exactly 30 frames, so the frames keep
//! their place between the clicks for all of a run, and more seconds do not change it. This place is
//! another one in each run. When the new colour comes just before the click, `sound_to_change` is a
//! full beat longer. `measured_minus_trace` compares 2 times of 1 run, so the place is not in it.
//!
//! It judges no number. It exits with 1 only when the desk hears no sound, when another app
//! plays into the device, or when a DMX packet is missing.

use beat_input::{System, listen};
use cpal::traits::{DeviceTrait as _, HostTrait as _, StreamTrait as _};
use desk::{Failure, Socket, Stops, ask, connect, files, log_lines, send, serve, set_log};
use engine::Engine;
use engine_core::Universes;
use engine_server::{Sources, Way};
use report::{Tool, statistics};
use serde_json::{Value, json};
use show_hour::{output, show};
use std::fs;
use std::net::UdpSocket;
use std::path::Path;
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tokio::runtime::Builder;

#[path = "shared/desk.rs"]
mod desk;
#[path = "shared/receiver.rs"]
mod receiver;
#[path = "shared/report.rs"]
mod report;
#[path = "shared/show_hour.rs"]
#[expect(dead_code, reason = "no operator presses here")]
mod show_hour;
#[path = "../../audio/tests/sounds/mod.rs"]
#[expect(dead_code, reason = "only click_120 plays")]
mod sounds;

const TOOL: Tool = Tool {
    name: "sound_delay",
    modes: &["off", "traces"],
    options: " [--input NAME]",
    apart: Some(
        "the frames of each run have their own place between 2 clicks, and this place moves the \
         times of a run by up to 1 frame, or sound_to_change by a beat",
    ),
    measure: run_mode,
};

/// The loopback device: what plays into it comes out of its input.
const LOOPBACK: &str = "BlackHole 2ch";
const SOUND: &str = "click_120";
/// The samples of [`SOUND`] in a second.
const RATE: usize = 30_000;
/// The time in which the tempo and the grid come to the sound.
const SETTLES: Duration = Duration::from_secs(10);
/// The time in which the desk finds the device and hears whether another app plays into it.
const OPENS: Duration = Duration::from_secs(4);
/// The output of the lines: the rate, and the first universe with the count of universes.
const LINES: (&str, [u16; 2]) = ("60", [2, 4]);
/// The cue stack with a new colour on each beat.
const COLOURS: u16 = 3;

fn main() -> ExitCode {
    TOOL.run()
}

/// Plays the sound for `seconds` after the grid came to it, with the telemetry of `mode`.
fn run_mode(mode: &str, seconds: u64, own: &[String]) -> Result<Value, Failure> {
    let input = match own {
        [] => LOOPBACK,
        [option, name] if option == "--input" => name,
        _ => return Err(TOOL.usage()),
    };
    let folder = tempfile::tempdir()?;
    let show_file = folder.path().join("sound.bossylights");
    fs::write(&show_file, show().to_string())?;
    let logs = folder.path().join("session-logs");

    let (mut engine, sender) = Engine::start(Universes::new(8).ok_or("no universes")?)?;
    let beats = engine.beats().ok_or("the engine takes no beats")?;
    let zero = Instant::now() - beats.now();
    let sources = Sources::default();
    listen(
        sources.input.clone(),
        System,
        Arc::new(Mutex::new(Way(beats))),
    )?;
    let address = serve(engine, sender, sources, files(show_file, logs.clone()))?;

    let lines = receiver::open()?;
    let client = Builder::new_current_thread().enable_all().build()?;
    let mut socket = client.block_on(connect(address))?;
    let (rate, universes) = LINES;
    let to = json!({"Ddp": {"address": lines.local_addr()?.to_string(), "color": "Rgbw"}});
    let choice = if mode == "off" { "Off" } else { "Traces" };
    client.block_on(async {
        send(&mut socket, &output(1, &to, universes, rate)).await?;
        send(&mut socket, &json!({"SetAudioInput": {"input": input}})).await?;
        send(&mut socket, &json!({"SetTempoSource": {"source": "Audio"}})).await?;
        send(&mut socket, &json!({"PressButton": {"stack": COLOURS}})).await?;
        send(&mut socket, &json!({"ReleaseButton": {"stack": COLOURS}})).await?;
        set_log(&mut socket, json!({"Choice": choice})).await
    })?;

    let stop = AtomicBool::new(false);
    let (clicks, changes, lost) = thread::scope(|scope| -> Result<_, Failure> {
        // The reader ends also when the sound fails.
        let _stops = Stops(&stop);
        let reader = scope.spawn(|| changes(&lines, &stop));
        let play = SETTLES + Duration::from_secs(seconds);
        thread::sleep(OPENS);
        if client.block_on(hears(&mut socket))? {
            let why = format!("{input} already has sound. Stop the other app that plays into it.");
            return Err(why.into());
        }
        let playing = play_clicks(input, play)?;
        thread::sleep(SETTLES);
        if !client.block_on(hears(&mut socket))? {
            let why = format!(
                "the desk hears no sound from {input}. Allow this terminal in System Settings, \
                 Privacy & Security, Microphone."
            );
            return Err(why.into());
        }
        thread::sleep(play - SETTLES);
        let clicks = playing.end();
        // The next steps of the last clicks come after the sound.
        client.block_on(set_log(&mut socket, json!({"Choice": "Off"})))?;
        stop.store(true, Ordering::Relaxed);
        let (changes, lost) = reader.join().map_err(|_| "the receiver ended")??;
        Ok((clicks, changes, lost))
    })?;

    let ways = if mode == "off" {
        Vec::new()
    } else {
        ways(&logs, zero)?
    };
    let from = clicks.first().ok_or("no click played")?.to_owned() + SETTLES;
    // The change of the last click is not here yet.
    let heard = &clicks[clicks.partition_point(|click| *click < from)..clicks.len() - 1];
    let rows: Vec<Row> = heard
        .iter()
        .filter_map(|click| row(*click, &changes, &ways))
        .collect();
    let mut faults = Vec::new();
    if lost > 0 {
        faults.push("a DMX packet of the lines is missing");
    }
    let traced = || rows.iter().filter_map(|row| row.traced);
    let mut report = json!({
        "clicks": heard.len(),
        "sound_to_change": statistics(rows.iter().map(|row| row.change)),
        "grid_lag": statistics(rows.iter().map(|row| row.lag)),
        "each": rows.iter().map(Row::told).collect::<Vec<_>>(),
        "faults": faults,
    });
    if mode != "off" {
        report["trace"] = statistics(traced().map(|(_, trace)| trace));
        report["measured"] = statistics(traced().map(|(measured, _)| measured));
        report["measured_minus_trace"] =
            statistics(traced().map(|(measured, trace)| measured - trace));
    }
    Ok(report)
}

// ---- The numbers of a click ----

/// What came of a click, in µs.
struct Row {
    /// From the click to the first new colour after it.
    change: i64,
    /// From the click to the nearest new colour.
    lag: i64,
    /// The way of its beat up to the next step of the grid: measured, and as the trace has it.
    traced: Option<(i64, i64)>,
}

impl Row {
    fn told(&self) -> Value {
        let (measured, trace) = self.traced.unzip();
        json!({
            "sound_to_change": self.change,
            "grid_lag": self.lag,
            "trace": trace,
            "measured": measured,
            "measured_minus_trace": self.traced.map(|(measured, trace)| measured - trace),
        })
    }
}

/// The way of a beat in the session log: its time in the sound, and the first frame of the lines
/// with the next step.
struct Traced {
    beat: Instant,
    frame: Instant,
}

/// `None` with no new colour near the click. `changes` and `ways` are in the order of time.
fn row(click: Instant, changes: &[Instant], ways: &[Traced]) -> Option<Row> {
    let after = changes.partition_point(|change| *change < click);
    let nearest = |time| nearest(changes, |change| *change, time).copied();
    let way = nearest_way(ways, click);
    Some(Row {
        change: apart(click, *changes.get(after)?),
        lag: apart(click, nearest(click)?),
        traced: way.and_then(|way| {
            let measured = apart(click, nearest(way.frame)?);
            Some((measured, apart(way.beat, way.frame)))
        }),
    })
}

/// The way of the beat that is the click: none when the desk heard no beat there.
fn nearest_way(ways: &[Traced], click: Instant) -> Option<&Traced> {
    const HALF_BEAT: i64 = 250_000;
    nearest(ways, |way| way.beat, click).filter(|way| apart(click, way.beat).abs() < HALF_BEAT)
}

/// The one of `all` whose time is nearest to `time`. `all` is in the order of time.
fn nearest<T>(all: &[T], at: impl Fn(&T) -> Instant, time: Instant) -> Option<&T> {
    let after = all.partition_point(|one| at(one) < time);
    (all[after.saturating_sub(1)..].iter().take(2)).min_by_key(|one| apart(time, at(one)).abs())
}

/// From `from` to `to` in µs, below 0 when `to` is before `from`.
fn apart(from: Instant, to: Instant) -> i64 {
    let micros = |time: Duration| i64::try_from(time.as_micros()).unwrap_or(i64::MAX);
    micros(to.saturating_duration_since(from)) - micros(from.saturating_duration_since(to))
}

// ---- What the run gives ----

/// Whether the audio input of the desk has sound now.
async fn hears(socket: &mut Socket) -> Result<bool, Failure> {
    let picture = ask(socket, &json!("Query")).await?;
    Ok(picture["Picture"]["audio_input"]["state"] == "Sound")
}

/// The time of each packet with a new colour of the first light, until `stop`, and how many
/// packets are missing. The brightness is no colour.
fn changes(lines: &UdpSocket, stop: &AtomicBool) -> Result<(Vec<Instant>, u64), String> {
    let mut changes = Vec::new();
    let mut last = None;
    let lost = receiver::read(lines, stop, |at, channels| {
        let colour = (channels.first_chunk::<3>()).map(|light| light.map(|value| value > 0));
        if colour != last {
            last = colour;
            changes.push(at);
        }
    })?;
    Ok((changes, lost))
}

/// The ways of the beats in the session log. The engine started its clock at `zero`.
fn ways(folder: &Path, zero: Instant) -> Result<Vec<Traced>, Failure> {
    let mut ways = Vec::new();
    for line in log_lines(folder)? {
        let line = line?;
        let beat = &line["beat"];
        let time = |of: &Value| Some(zero + Duration::from_nanos(of.as_u64()?));
        if let Some((beat, frame)) = time(&beat["at"]).zip(time(&beat["outputs"][0]["at"])) {
            ways.push(Traced { beat, frame });
        }
    }
    ways.sort_by_key(|way| way.beat);
    Ok(ways)
}

/// The sound on its way into a device.
struct Playing {
    stream: cpal::Stream,
    clicks: rtrb::Consumer<Duration>,
}

impl Playing {
    /// Stops the sound, and gives the time at which the system played each click.
    fn end(mut self) -> Vec<Instant> {
        // Both are the time of the system since its start, so 1 reading brings them together.
        let zero = Instant::now() - since_start(self.stream.now());
        drop(self.stream);
        let clicks = std::iter::from_fn(|| self.clicks.pop().ok());
        clicks.map(|click| zero + click).collect()
    }
}

fn since_start(at: cpal::StreamInstant) -> Duration {
    Duration::from_nanos(u64::try_from(at.as_nanos()).unwrap_or(u64::MAX))
}

/// Plays click_120 again and again into the device `name`, with room for the clicks of `time`. The
/// default output of the Mac does not change.
fn play_clicks(name: &str, time: Duration) -> Result<Playing, Failure> {
    let mut devices = cpal::default_host().output_devices()?;
    let device =
        devices.find(|device| device.description().is_ok_and(|about| about.name() == name));
    let Some(device) = device else {
        return Err(format!("No loopback device. Install {name}.").into());
    };
    let config = device.default_output_config()?.config();
    let (channels, rate) = (usize::from(config.channels), config.sample_rate as usize);
    let sound = at_rate(&sounds::samples(SOUND), rate);
    let marks: Vec<usize> = (sounds::beats(SOUND).iter())
        .map(|sample| sample * rate / RATE)
        .collect();
    // 2 clicks in a second, and some for the time until the stream stops.
    let room = usize::try_from(time.as_secs())? * 2 + 60;
    let (mut played, clicks) = rtrb::RingBuffer::new(room);
    let mut place = 0;
    let stream = device.build_output_stream(
        config,
        move |data: &mut [f32], about: &cpal::OutputCallbackInfo| {
            let begins = since_start(about.timestamp().playback);
            for (frame, out) in data.chunks_exact_mut(channels).enumerate() {
                if marks.binary_search(&place).is_ok() {
                    let ahead = Duration::from_secs_f64(frame as f64 / rate as f64);
                    let _ = played.push(begins + ahead);
                }
                out.fill(sound[place]);
                place = (place + 1) % sound.len();
            }
        },
        |error| eprintln!("sound_delay: the sound stops: {error}"),
        None,
    )?;
    stream.play()?;
    Ok(Playing { stream, clicks })
}

/// `samples` at `rate` samples in a second: each one lies on the line between its 2 neighbours.
fn at_rate(samples: &[f32], rate: usize) -> Vec<f32> {
    (0..samples.len() * rate / RATE)
        .map(|new| {
            let (place, part) = (new * RATE / rate, new * RATE % rate);
            let next = samples.get(place + 1).unwrap_or(&samples[place]);
            samples[place] + (next - samples[place]) * (part as f32 / rate as f32)
        })
        .collect()
}
