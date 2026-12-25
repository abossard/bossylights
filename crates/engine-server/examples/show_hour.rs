//! What the telemetry costs in real time (SHOW-HOUR): the garage show with DDP outputs at 60 Hz and
//! 44 Hz, and the same presses in each mode.
//!
//! `show_hour [off|metrics|traces|lost] [--hour | --seconds N]` runs 1 mode, or with none all of
//! them, for 1 minute each. It writes `reports/show-hour/<time>.json` and prints a table with the
//! difference to `off`. `lost` is Traces with a collector that closes in the middle.
//!
//! The numbers of a mode are of its own process, which also has the presses, the receivers and the
//! collector. These are the same in each mode, so look at the difference.
//!
//! It judges no number. It exits with 1 only when a DMX frame is missing or a count is wrong.

use collector::Collector;
use cpu::cpu_groups;
use desk::{Failure, Socket, Stops, connect, files, log_lines, send, serve, set_log};
use engine::{Engine, Timing, Timings};
use engine_core::{Outcome, Universes};
use engine_server::Sources;
use report::{Tool, statistics};
use serde_json::{Value, json};
use show_hour::{output, presses, show, spans_of};
use stats_alloc::{INSTRUMENTED_SYSTEM, Region, StatsAlloc};
use std::alloc::System;
use std::fs;
use std::net::{SocketAddr, UdpSocket};
use std::path::Path;
use std::process::{Command, ExitCode};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use tokio::runtime::Builder;

#[path = "shared/collector.rs"]
mod collector;
#[path = "shared/cpu.rs"]
mod cpu;
#[path = "shared/desk.rs"]
mod desk;
#[path = "shared/receiver.rs"]
mod receiver;
#[path = "shared/report.rs"]
mod report;
#[path = "shared/show_hour.rs"]
#[expect(dead_code, reason = "the test also checks the light")]
mod show_hour;

#[global_allocator]
static ALLOCATOR: &StatsAlloc<System> = &INSTRUMENTED_SYSTEM;

const TOOL: Tool = Tool {
    name: "show_hour",
    modes: &["off", "metrics", "traces", "lost"],
    options: "",
    apart: None,
    measure: run_mode,
};

/// The rate and the first universe of each output, with its count of universes: the 4 lines, and
/// the universe of the DMX USB Pro.
const OUTPUTS: [(&str, [u16; 2]); 2] = [("60", [2, 4]), ("44", [1, 1])];
/// The channel of the first universe of an output that no fixture has. Each measured press gives
/// it a new value.
const FREE: u16 = 512;
/// So many presses go to an output until a value of the free channel comes again.
const VALUES: u8 = 255;
/// The measured presses in a second.
const MEASURED: u64 = 8;

fn main() -> ExitCode {
    TOOL.run()
}

// ---- 1 mode ----

/// Plays `seconds` of the show with the telemetry of `mode`, and gives its report.
fn run_mode(mode: &str, seconds: u64, own: &[String]) -> Result<Value, Failure> {
    if !own.is_empty() {
        return Err(TOOL.usage());
    }
    let folder = tempfile::tempdir()?;
    let show_file = folder.path().join("hour.bossylights");
    fs::write(&show_file, show().to_string())?;
    let logs = folder.path().join("session-logs");
    let (engine, sender, mut timings) =
        Engine::start_measured(Universes::new(8).ok_or("no universes")?)?;
    let address = serve(
        engine,
        sender,
        Sources::default(),
        files(show_file, logs.clone()),
    )?;
    let sockets = [receiver::open()?, receiver::open()?];
    let collector = (mode != "off").then(Collector::start).transpose()?;

    let client = Builder::new_current_thread().enable_all().build()?;
    let mut socket = client.block_on(connect_outputs(address, &sockets))?;
    let choice = match mode {
        "off" => "Off",
        "metrics" => "Metrics",
        _ => "Traces",
    };
    if let Some(collector) = &collector {
        let to = json!({"Collector": collector.address().to_string()});
        client.block_on(set_log(&mut socket, to))?;
    }
    client.block_on(set_log(&mut socket, json!({"Choice": choice})))?;
    let closes = (mode == "lost").then_some(Duration::from_secs(seconds) / 2);

    let stop = AtomicBool::new(false);
    let (seen, missed, sent, load) = thread::scope(|scope| -> Result<_, Failure> {
        // The threads end also when a press fails.
        let _stops = Stops(&stop);
        let readers = sockets.each_ref().map(|socket| {
            let stop = &stop;
            scope.spawn(move || {
                let mut frames = Vec::new();
                let lost = receiver::read(socket, stop, |at, channels| {
                    let value = channels.get(usize::from(FREE) - 1);
                    frames.push((at, value.copied().unwrap_or_default()));
                })?;
                Ok::<_, String>((frames, lost))
            })
        });
        timings.discard();
        let misses = scope.spawn(|| missed_frames(&mut timings, &stop));

        let before = Used::now();
        let region = Region::new(ALLOCATOR);
        let start = Instant::now();
        let mut open = collector.as_ref();
        let mut sent = [Vec::new(), Vec::new()];
        for (at, press) in plan(seconds) {
            thread::sleep((start + at).saturating_duration_since(Instant::now()));
            if closes.is_some_and(|closes| at >= closes)
                && let Some(collector) = open.take()
            {
                collector.close();
            }
            let at = Instant::now();
            client.block_on(send(&mut socket, &press.command()))?;
            if let Press::Measured { output, value } = press {
                sent[output].push((at, value));
            }
        }
        let end = start + Duration::from_secs(seconds);
        thread::sleep(end.saturating_duration_since(Instant::now()));
        let allocations = region.change();
        let load = before.until(&Used::now(), allocations);

        stop.store(true, Ordering::Relaxed);
        let missed = misses
            .join()
            .map_err(|_| "the reader of the frame times ended")??;
        let mut seen = Vec::new();
        for reader in readers {
            seen.push(reader.join().map_err(|_| "a receiver ended")??);
        }
        Ok((seen, missed, sent, load))
    })?;

    client.block_on(set_log(&mut socket, json!({"Choice": "Off"})))?;
    let mut report = load;
    let mut faults = Vec::new();
    for (slot, (frames, lost)) in seen.iter().enumerate() {
        let (rate, _) = OUTPUTS[slot];
        if missed[slot] + lost > 0 {
            faults.push(format!(
                "the output at {rate} Hz has a DMX frame that is missing"
            ));
        }
        report[format!("{rate} Hz")] = json!({
            "frames": frames.len(),
            "missed_frames": missed[slot],
            "lost_packets": lost,
            "interval_us": statistics(intervals(frames)),
            "press_to_dmx_us": statistics(delays(&sent[slot], frames)),
            "presses": sent[slot].len(),
        });
    }
    if let Some(collector) = &collector {
        let log = read_log(&logs)?;
        faults.extend(log.fault(collector.answered(), closes.is_some()));
        report["telemetry"] = json!({
            "records_lost": log.last["records_lost"],
            "lines_lost": log.last["lines_lost"],
            "spans": {
                "of_the_file": log.spans,
                "answered": collector.answered(),
                "waiting": log.last["spans"]["waiting"],
                "lost": log.last["spans"]["lost"],
            },
        });
    }
    report["faults"] = json!(faults);
    Ok(report)
}

/// A client of the engine, with the tempo and the outputs of the show.
async fn connect_outputs(address: SocketAddr, outputs: &[UdpSocket; 2]) -> Result<Socket, Failure> {
    let mut socket = connect(address).await?;
    send(&mut socket, &json!({"SetInternalTempo": {"bpm": 120}})).await?;
    for ((number, to), (rate, universes)) in (1..).zip(outputs).zip(OUTPUTS) {
        let address = to.local_addr()?.to_string();
        let kind = json!({"Ddp": {"address": address, "color": "Rgbw"}});
        send(&mut socket, &output(number, &kind, universes, rate)).await?;
    }
    Ok(socket)
}

// ---- The presses ----

enum Press {
    OfTheShow(Value),
    /// The free channel of an output gets a value that only this press gives.
    Measured {
        output: usize,
        value: u8,
    },
}

impl Press {
    fn command(&self) -> Value {
        match self {
            Self::OfTheShow(command) => command.clone(),
            Self::Measured { output, value } => {
                let (_, [universe, _]) = OUTPUTS[*output];
                let channel = json!({"universe": universe, "address": FREE});
                json!({"SetChannel": {"channel": channel, "value": value}})
            }
        }
    }
}

/// When each press comes. The measured ones come at uneven times, so that they fall on each part
/// of a frame, and not just before a press of the show: that one can take the channel back.
fn plan(seconds: u64) -> Vec<(Duration, Press)> {
    let mut plan = Vec::new();
    for second in 0..seconds {
        let start = Duration::from_secs(second);
        plan.extend((presses(second).into_iter()).map(|press| (start, Press::OfTheShow(press))));
        for tenth in 0..MEASURED {
            let number = second * MEASURED + tenth;
            let uneven = Duration::from_micros(number * 37_139 % 60_000);
            plan.push((
                start + Duration::from_millis(100 * (tenth + 1)) + uneven,
                Press::Measured {
                    output: usize::from(number % 2 == 1),
                    value: u8::try_from(number / 2 % u64::from(VALUES)).unwrap_or(0) + 1,
                },
            ));
        }
    }
    plan
}

// ---- The numbers of a mode ----

/// From each press to the first frame with its value. A press without one has no delay.
fn delays(sent: &[(Instant, u8)], frames: &[(Instant, u8)]) -> Vec<i64> {
    let delay = |(place, (at, value)): (usize, &(Instant, u8))| {
        let again = sent.get(place + usize::from(VALUES));
        let first = frames.partition_point(|(frame, _)| frame < at);
        let (frame, _) = frames[first..]
            .iter()
            .take_while(|(frame, _)| again.is_none_or(|(again, _)| frame < again))
            .find(|(_, shown)| shown == value)?;
        Some(micros(*frame - *at))
    };
    sent.iter().enumerate().filter_map(delay).collect()
}

fn micros(time: Duration) -> i64 {
    i64::try_from(time.as_micros()).unwrap_or(i64::MAX)
}

fn intervals(frames: &[(Instant, u8)]) -> Vec<i64> {
    frames
        .windows(2)
        .map(|pair| micros(pair[1].0.saturating_duration_since(pair[0].0)))
        .collect()
}

/// The frames of each output that no device took, until `stop`: the engine had no time for them,
/// or the output did not take them.
fn missed_frames(timings: &mut Timings, stop: &AtomicBool) -> std::io::Result<[u64; 2]> {
    let mut missed = [0; 2];
    let mut last: [Option<Duration>; 2] = [None; 2];
    let periods = OUTPUTS.map(|(rate, _)| rate.parse::<f64>().map_or(f64::MAX, |hz| 1.0 / hz));
    while !stop.load(Ordering::Relaxed) {
        while let Some(event) = timings.pop()? {
            match event {
                Timing::Applied { .. } => {}
                Timing::Due { output, due, .. } => {
                    let slot = output.slot();
                    if let Some(last) = last[slot].replace(due) {
                        let passed = (due.saturating_sub(last)).as_secs_f64() / periods[slot];
                        missed[slot] += (1..).take_while(|n| f64::from(*n) + 0.5 < passed).count();
                    }
                }
                Timing::Finished {
                    output, outcome, ..
                } => {
                    missed[output.slot()] += usize::from(outcome != Outcome::Accepted);
                }
            }
        }
        thread::sleep(Duration::from_millis(5));
    }
    Ok(missed.map(|frames| u64::try_from(frames).unwrap_or(u64::MAX)))
}

/// What the process used up to now.
struct Used {
    cpu: Option<[Duration; 3]>,
    memory: Option<u64>,
}

impl Used {
    fn now() -> Self {
        let memory = Command::new("ps")
            .args(["-o", "rss=", "-p", &std::process::id().to_string()])
            .output();
        Self {
            cpu: rt_thread::cpu_by_thread().map(|threads| cpu_groups(&threads)),
            memory: memory
                .ok()
                .and_then(|memory| String::from_utf8(memory.stdout).ok()?.trim().parse().ok()),
        }
    }

    fn until(&self, end: &Self, allocations: stats_alloc::Stats) -> Value {
        let cpu = self.cpu.zip(end.cpu).map(|(from, to)| {
            let used = |group: usize| to[group].saturating_sub(from[group]).as_millis();
            json!({"tick": used(0), "outputs": used(1), "engine": used(2)})
        });
        json!({
            "cpu_ms": cpu,
            "allocations": {
                "count": allocations.allocations + allocations.reallocations,
                "bytes": allocations.bytes_allocated,
            },
            "memory_kib": {"start": self.memory, "end": end.memory},
        })
    }
}

/// What the file of the session log says.
struct Log {
    /// The spans that its traces have.
    spans: u64,
    /// Its last load.
    last: Value,
}

impl Log {
    /// Each span of the file is with the collector, or it waits, or it is lost. A request that is
    /// on its way can be `answered` and still wait. No request is, after the collector `closed`.
    fn fault(&self, answered: u64, closed: bool) -> Option<String> {
        let count = |name: &str| self.last["spans"][name].as_u64();
        let Some((waiting, lost)) = count("waiting").zip(count("lost")) else {
            return Some("the load does not count the spans".into());
        };
        let all = answered + waiting + lost;
        let right = waiting + lost <= self.spans && self.spans <= all;
        if right && (!closed || self.spans == all) {
            return None;
        }
        Some(format!(
            "the file has {} spans, but {answered} are answered, {waiting} wait and {lost} are lost",
            self.spans
        ))
    }
}

fn read_log(folder: &Path) -> Result<Log, Failure> {
    let mut log = Log {
        spans: 0,
        last: Value::Null,
    };
    for line in log_lines(folder)? {
        let mut line = line?;
        log.spans += spans_of(&line);
        if line["load"].is_object() {
            log.last = line["load"].take();
        }
    }
    Ok(log)
}
