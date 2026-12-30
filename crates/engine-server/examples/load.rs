//! The load test: a real engine plays a full show, and the show doubles in each step until the
//! engine is late.
//!
//! `cargo run --release -p engine-server --example load [-- [fx|fixtures|stacks] [LARGEST]]`
//!
//! Each ramp starts with the show of the API test and doubles 1 part of it. It stops at the first
//! size with more than 1 % late engine frames, before a size that is larger than `LARGEST`, or before
//! one that probably needs more than [`MOST_THREADS`], [`MOST_MEMORY`] or [`MOST_BUILD`]. With no
//! ramp, each one runs in a process of its own, so that no ramp counts the threads and the memory of
//! another.
//!
//! The load test reads the records of the engine instead of the server, so the server has none. The
//! process also has the client and the receiver of the output.

use cpu::cpu_groups;
use desk::{Failure, Socket, Stops, connect, files, serve};
use engine::Engine;
use engine_core::Universes;
use engine_server::{Files, Sources};
use full_show::{Records, Size, build, first_requests, output, requests};
use std::net::UdpSocket;
use std::process::{Command, ExitCode};
use std::sync::atomic::AtomicBool;
use std::thread;
use std::time::{Duration, Instant};
use tokio::runtime::Builder;

#[path = "shared/cpu.rs"]
mod cpu;
#[path = "shared/desk.rs"]
#[expect(dead_code, reason = "the load test has no session log")]
mod desk;
#[path = "shared/full_show.rs"]
#[expect(dead_code, reason = "the API test also checks the light")]
mod full_show;
#[path = "shared/receiver.rs"]
mod receiver;

const RAMPS: [&str; 3] = ["fx", "fixtures", "stacks"];
const START: Size = Size {
    fixtures: 128,
    stacks: 8,
    fx: 64,
};
const SCRIPTS: [&str; 16] = [
    "huefade.js",
    "huegradient.js",
    "huemetro.js",
    "huepixels.js",
    "huerainbow.js",
    "huerandomflash.js",
    "huesinglecolor.js",
    "shapechase.js",
    "shapenoise.js",
    "shapeplasma.js",
    "shapepulse.js",
    "shaperainbow.js",
    "shapesparkle.js",
    "shapestrobe.js",
    "shapewave.js",
    "audiofire.js",
];

/// The time from the last request of a size to its measurement.
const SETTLE: Duration = Duration::from_secs(3);
const MEASURE: Duration = Duration::from_secs(10);
/// How often the load test empties the ring of the records.
const READ: Duration = Duration::from_millis(5);
/// The records that wait for the server, which reads them 1 time in 1 s.
const RING: f64 = 16_384.0;
const MOST_LATE: f64 = 0.01;
const MOST_THREADS: usize = 4_000;
/// In MiB.
const MOST_MEMORY: usize = 4_096;
/// Twice the heads or the cue stacks need about 4 x the time to build.
const MOST_BUILD: Duration = Duration::from_secs(200);

fn main() -> ExitCode {
    let mut arguments: Vec<_> = std::env::args().skip(1).collect();
    let largest = arguments.last().and_then(|last| last.parse().ok());
    arguments.truncate(arguments.len() - usize::from(largest.is_some()));
    let largest = largest.unwrap_or(usize::MAX);
    let ran = match arguments.as_slice() {
        [] => each_ramp(largest),
        [name] if RAMPS.contains(&name.as_str()) => ramp(name, largest),
        _ => Err("load [fx|fixtures|stacks] [LARGEST]".into()),
    };
    if let Err(error) = ran {
        eprintln!("load: {error}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}

fn each_ramp(largest: usize) -> Result<(), Failure> {
    for name in RAMPS {
        let ran = Command::new(std::env::current_exe()?)
            .args([name, &largest.to_string()])
            .status()?;
        if !ran.success() {
            return Err(format!("the ramp {name} failed").into());
        }
    }
    Ok(())
}

// ---- Calculations ----

/// The size `step` of a ramp, and the number that it doubles.
fn size(name: &str, step: u32) -> (Size, usize) {
    let times = |number: usize| number << step;
    let mut size = START;
    let part = match name {
        "fx" => &mut size.fx,
        "fixtures" => &mut size.fixtures,
        _ => &mut size.stacks,
    };
    *part = times(*part);
    let number = *part;
    (size, number)
}

/// The threads and the memory in MiB.
#[derive(Clone, Copy)]
struct Needs {
    threads: usize,
    memory: usize,
}

impl Needs {
    /// What the next size probably needs: it adds 2 x what this one added to `before`.
    fn next(self, before: Self) -> Self {
        let next = |now: usize, before: usize| now + 2 * now.saturating_sub(before);
        Self {
            threads: next(self.threads, before.threads),
            memory: next(self.memory, before.memory),
        }
    }
}

struct Measured {
    records: Records,
    lost: u64,
    /// The frames that the receiver of the output got.
    received: usize,
    /// The processor time of the thread `tick`, and of the process.
    cpu: [Duration; 2],
    time: Duration,
}

impl Measured {
    fn late(&self) -> f64 {
        self.records.late as f64 / (self.records.start.summary().map_or(1, |all| all.count) as f64)
    }

    /// The columns of the table after the size.
    fn columns(&self) -> Vec<String> {
        let seconds = self.time.as_secs_f64();
        let us = |time: Duration| format!("{:.0}", time.as_secs_f64() * 1e6);
        let [work, start, sent] = [&self.records.work, &self.records.start, &self.records.sent]
            .map(measure::Times::summary);
        let frames = work.map_or(0, |all| all.count);
        let of_frame = |took: Duration| us(took / u32::try_from(frames.max(1)).unwrap_or(u32::MAX));
        let records = self.records.count as f64 / seconds;
        let load = |cpu: Duration| format!("{:.0}", cpu.as_secs_f64() / seconds * 100.0);
        vec![
            format!("{:.0}", frames as f64 / seconds),
            work.map_or_else(String::new, |all| us(all.median)),
            work.map_or_else(String::new, |all| us(all.p99)),
            format!("{:.2}", self.late() * 100.0),
            start.map_or_else(String::new, |all| us(all.p99)),
            sent.map_or_else(String::new, |all| us(all.p99)),
            format!("{:.0}", self.received as f64 / seconds),
            self.records.missed.to_string(),
            of_frame(self.records.took[0]),
            of_frame(self.records.took[1]),
            self.records.fx.len().to_string(),
            format!("{records:.0}"),
            self.lost.to_string(),
            format!("{:.0}", (1.0 - RING / records).max(0.0) * 100.0),
            load(self.cpu[0]),
            load(self.cpu[1]),
        ]
    }
}

const COLUMNS: [&str; 21] = [
    "Size",
    "Build s",
    "Frames in 1 s",
    "Work median us",
    "Work 99 % us",
    "Late frames %",
    "Start 99 % us",
    "Output 99 % us",
    "Received in 1 s",
    "Not sent",
    "FX in 1 frame us",
    "Cue stacks in 1 frame us",
    "FX with a time",
    "Records in 1 s",
    "Lost here",
    "Desk loses % (calculated)",
    "CPU tick %",
    "CPU process %",
    "Threads",
    "MiB",
    "Load of the Mac",
];

fn row(columns: &[String]) -> String {
    format!("| {} |", columns.join(" | "))
}

// ---- The actions ----

/// Doubles the part `name` of the show until the engine is late, and prints a line for each size.
fn ramp(name: &str, largest: usize) -> Result<(), Failure> {
    let folder = tempfile::tempdir()?;
    let (mut engine, sender) = Engine::start(Universes::ALL)?;
    let mut records = engine.records().ok_or("the engine has no records")?;
    let files = Files {
        show: None,
        ..files(folder.path().join("no-show"), folder.path().join("logs"))
    };
    let address = serve(engine, sender, Sources::default(), files)?;
    let device = receiver::open()?;
    let to = device.local_addr()?.to_string();
    let client = Builder::new_current_thread().enable_all().build()?;
    let mut socket = client.block_on(connect(address))?;
    client.block_on(build(&mut socket, &first_requests()))?;

    println!("\nRamp {name}, from {START:?}\n");
    println!("{}", row(&COLUMNS.map(String::from)));
    println!("|{}", "---|".repeat(COLUMNS.len()));
    let mut before = needs()?;
    let mut shown = Size::default();
    for step in 0.. {
        let (size, number) = size(name, step);
        if number > largest {
            println!("\nStopped before {number}: it is larger than {largest}");
            break;
        }
        let started = Instant::now();
        let built = client.block_on(grow(&mut socket, &to, shown, size));
        if let Err(error) = built {
            println!("\nStopped at {number}: {error}");
            break;
        }
        let build = started.elapsed();
        thread::sleep(SETTLE);
        let measured = measured(&mut records, &device)?;
        let now = needs()?;
        let mut columns = vec![number.to_string(), format!("{:.1}", build.as_secs_f64())];
        columns.extend(measured.columns());
        columns.extend([
            now.threads.to_string(),
            now.memory.to_string(),
            said("sysctl", &["-n", "vm.loadavg"])?,
        ]);
        println!("{}", row(&columns));
        if measured.late() > MOST_LATE {
            println!("\nStopped at {number}: more than 1 % late frames");
            break;
        }
        let next = now.next(before);
        if next.threads > MOST_THREADS || next.memory > MOST_MEMORY || build * 4 > MOST_BUILD {
            let Needs { threads, memory } = next;
            println!(
                "\nStopped after {number}: the next size probably needs {threads} threads, {memory} MiB and {:.0} s to build",
                (build * 4).as_secs_f64()
            );
            break;
        }
        (before, shown) = (now, size);
    }
    Ok(())
}

async fn grow(socket: &mut Socket, to: &str, from: Size, size: Size) -> Result<(), Failure> {
    if size.universes() > from.universes() {
        build(socket, &[output(1, to, "60", size)]).await?;
    }
    build(socket, &requests(from, size, &SCRIPTS)).await
}

/// What the engine does in [`MEASURE`].
fn measured(from: &mut engine::Records, device: &UdpSocket) -> Result<Measured, Failure> {
    // the packets of the build are not in the measurement
    device.set_nonblocking(true)?;
    while device.recv(&mut [0; 1500]).is_ok() {}
    device.set_nonblocking(false)?;
    let stop = AtomicBool::new(false);
    thread::scope(|scope| {
        let stops = Stops(&stop);
        let reader = scope.spawn(|| {
            let mut frames = 0;
            receiver::read(device, &stop, |_, _| frames += 1).map(|_| frames)
        });
        let cpu = processor_time()?;
        let lost = from.take(|_| ());
        let start = Instant::now();
        let mut records = Records::default();
        let mut lost_now = lost;
        while start.elapsed() < MEASURE {
            thread::sleep(READ);
            lost_now = from.take(|record| records.add(&record));
        }
        let time = start.elapsed();
        let cpu_now = processor_time()?;
        drop(stops);
        let received = reader.join().map_err(|_| "the receiver stopped")??;
        Ok(Measured {
            records,
            lost: lost_now - lost,
            received,
            cpu: [0, 1].map(|of: usize| cpu_now[of].saturating_sub(cpu[of])),
            time,
        })
    })
}

/// The processor time of the thread `tick`, and of the process with its ended threads.
fn processor_time() -> Result<[Duration; 2], Failure> {
    let [tick, ..] = cpu_groups(&threads()?);
    let mut process = 0.0;
    for part in of_process("time=")?.split(':') {
        process = process * 60.0 + part.parse::<f64>()?;
    }
    Ok([tick, Duration::from_secs_f64(process)])
}

fn threads() -> Result<Vec<(String, Duration)>, Failure> {
    rt_thread::cpu_by_thread().ok_or_else(|| "the system does not measure threads".into())
}

/// What `ps` says about this process.
fn of_process(column: &str) -> Result<String, Failure> {
    said("ps", &["-o", column, "-p", &std::process::id().to_string()])
}

fn needs() -> Result<Needs, Failure> {
    let kib: usize = of_process("rss=")?.parse()?;
    Ok(Needs {
        threads: threads()?.len(),
        memory: kib / 1024,
    })
}

/// What `program` prints.
fn said(program: &str, arguments: &[&str]) -> Result<String, Failure> {
    let ran = Command::new(program).args(arguments).output()?;
    Ok(String::from_utf8(ran.stdout)?.trim().to_owned())
}
