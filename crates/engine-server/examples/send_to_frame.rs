//! The reference scorecard. `baseline [seconds]` prints the original one-output
//! send-to-frame p95 in microseconds. `show|biggest|burst|idle [seconds]` prints JSON,
//! all times in nanoseconds:
//!
//! | Key | What |
//! |---|---|
//! | `outputs` | each output's lateness p99 and press to frame p95: from the send stamp to its device's handoff of the frame that carries it |
//! | `press` | the press to frame for each rate, its outputs together: samples, p50, p99, worst |
//! | `load` | over `wall`: the CPU the system counted for the tick, all output threads, and the engine (the engine names each thread it starts; this example's own are `main` and threads with no name), `null` where not measured; the wakes of the tick and of all output threads |

use engine::{
    ChannelNumbers, Color, Command, Device, Engine, Outcome, OutputKind, OutputNumber, Rate,
    RunNumbers, Timing, Timings, Universes,
};
use rig::Workload;
use serde_json::json;
use std::collections::BTreeMap;
use std::error::Error;
use std::io::ErrorKind;
use std::net::{SocketAddr, SocketAddrV4, UdpSocket};
use std::process::ExitCode;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};
use workload::Performed;

#[path = "shared/rig.rs"]
mod rig;

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let mode = args.next().unwrap_or_else(|| "baseline".into());
    let seconds = args.next().as_deref().map(str::parse::<u64>).transpose();
    let Ok(seconds) = seconds else {
        eprintln!("seconds must be a positive integer");
        return ExitCode::FAILURE;
    };
    if args.next().is_some() || seconds == Some(0) {
        eprintln!("send_to_frame [baseline|show|biggest|burst|idle] [seconds]");
        return ExitCode::FAILURE;
    }
    let profile = match mode.as_str() {
        "baseline" => return baseline(Duration::from_secs(seconds.unwrap_or(10))),
        "show" => Workload::Show,
        "biggest" => Workload::Biggest,
        "burst" => Workload::Burst,
        "idle" => Workload::Idle,
        other => {
            eprintln!("unknown run {other:?}");
            return ExitCode::FAILURE;
        }
    };
    match benchmark(profile, Duration::from_secs(seconds.unwrap_or(60))) {
        Ok(report) => {
            println!("{report}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("send_to_frame: {error}");
            ExitCode::FAILURE
        }
    }
}

fn baseline(duration: Duration) -> ExitCode {
    let Ok((mut engine, mut sender)) = Engine::start(Universes::ONE) else {
        eprintln!("send_to_frame: the engine did not start");
        return ExitCode::FAILURE;
    };
    let output = OutputNumber::try_from(1);
    let run = RunNumbers { first: 1, count: 1 }.check(Universes::ONE);
    let attached = output.ok().zip(run.ok()).is_some_and(|(output, run)| {
        sender
            .attach(output, Box::new(Nowhere), run, Rate::FortyFour)
            .is_ok()
    });
    if !attached {
        eprintln!("send_to_frame: the output was not attached");
        return ExitCode::FAILURE;
    }
    let started = Instant::now();
    let mut seed = 0x2545_f491_4f6c_dd1d_u64;
    let mut value = 0_u8;
    while started.elapsed() < duration {
        // Uneven gaps of 5 to 36 ms, so sends land everywhere within a frame.
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        thread::sleep(Duration::from_millis(5 + seed % 32));
        value = value.wrapping_add(1);
        let channel = ChannelNumbers {
            universe: 1,
            address: 1,
        };
        if let Err(refusal) = sender.send(Command::SetChannel { channel, value }) {
            eprintln!("send_to_frame: refused: {refusal:?}");
            return ExitCode::FAILURE;
        }
    }
    thread::sleep(Duration::from_millis(100)); // the last frame
    match engine.fresh().unwrap().send_to_frame_p95() {
        Some(p95) => {
            println!("{}", p95.as_micros());
            ExitCode::SUCCESS
        }
        None => {
            eprintln!("send_to_frame: no command reached a frame");
            ExitCode::FAILURE
        }
    }
}

/// Takes every frame and sends it nowhere.
struct Nowhere;

impl Device for Nowhere {
    fn take(&mut self, _frame: &[u8]) -> Outcome {
        Outcome::Accepted
    }
}

// Resolve each accepted handoff against the FIFO prefix of that exact frame.
// A passed-over frame counts as a drop and leaves its commands for the next one.
#[derive(Default)]
struct OutputSamples {
    pending: BTreeMap<Duration, u64>,
    past_window: bool,
    latency: Vec<Duration>,
    lateness: Vec<Duration>,
    drops: usize,
}

struct Samples {
    workload: Workload,
    outputs: Vec<OutputSamples>,
    setup: u64,
    /// The places of the queue that one wake takes: the commands of one burst.
    room: usize,
    window: std::ops::Range<Duration>,
    commands: Vec<Duration>,
}

impl Samples {
    fn new(
        workload: Workload,
        outputs: usize,
        setup: u64,
        room: usize,
        start: Duration,
        end: Duration,
    ) -> Self {
        Self {
            workload,
            outputs: (0..outputs).map(|_| OutputSamples::default()).collect(),
            setup,
            room,
            window: start..end,
            commands: Vec::new(),
        }
    }

    fn record(&mut self, event: Timing) -> Result<(), String> {
        match event {
            Timing::Applied { number, at } if number > self.setup => {
                if number != self.setup + self.commands.len() as u64 + 1 {
                    return Err(format!("missing command before {number}"));
                }
                if !self.window.contains(&at) {
                    return Err(format!(
                        "command {number} admitted outside the run at {at:?}"
                    ));
                }
                self.commands.push(at);
            }
            Timing::Applied { .. } => {}
            Timing::Due {
                output,
                due,
                applied,
            } => {
                // With fixed, live outputs the wall clock serves at least one output
                // on every wake. Even a dropped frame must carry a whole burst.
                if self.workload == Workload::Burst
                    && !applied
                        .saturating_sub(self.setup)
                        .is_multiple_of(self.room as u64)
                {
                    return Err(format!("split burst at {output:?} cutoff {applied}"));
                }
                let row = &mut self.outputs[output.slot()];
                if row.pending.insert(due, applied).is_some() {
                    return Err(format!("duplicate due time {due:?} on {output:?}"));
                }
                row.past_window |= due >= self.window.end;
            }
            Timing::Finished {
                output,
                due,
                at,
                outcome,
            } => {
                let row = &mut self.outputs[output.slot()];
                let Some(applied) = row.pending.remove(&due) else {
                    // discard() can split a setup handoff from its completion.
                    if due < self.window.start {
                        return Ok(());
                    }
                    return Err(format!("no due time {due:?} for {output:?}"));
                };
                let measured = self.window.contains(&due);
                match outcome {
                    Outcome::Dropped => row.drops += usize::from(measured),
                    Outcome::Failed => return Err(format!("{output:?} failed at {due:?}")),
                    Outcome::Accepted => {
                        let carried = applied.saturating_sub(self.setup) as usize;
                        let new =
                            self.commands
                                .get(row.latency.len()..carried)
                                .ok_or_else(|| {
                                    format!("invalid {output:?} cutoff {applied} at {due:?}")
                                })?;
                        let count_lateness = if self.workload == Workload::Burst {
                            !new.is_empty()
                        } else {
                            measured
                        };
                        if count_lateness {
                            row.lateness.push(at.saturating_sub(due));
                        }
                        for &sent in new {
                            row.latency
                                .push(at.checked_sub(sent).ok_or("handoff before send")?);
                        }
                    }
                }
            }
        }
        Ok(())
    }

    fn read(&mut self, timings: &mut Timings) -> Result<(), Box<dyn Error>> {
        while let Some(event) = timings.pop()? {
            self.record(event)?;
        }
        Ok(())
    }

    fn complete(&self, tail: u64) -> bool {
        self.setup + self.commands.len() as u64 == tail
            && self.outputs.iter().all(|row| {
                row.past_window
                    && row.pending.range(..self.window.end).next().is_none()
                    && row.latency.len() == self.commands.len()
            })
    }

    fn report(&mut self, performance: &Performed) -> Result<serde_json::Value, Box<dyn Error>> {
        fn percentile(values: &mut [Duration], percent: usize) -> Result<u128, &'static str> {
            if values.is_empty() {
                return Err("no samples");
            }
            values.sort_unstable();
            Ok(values[(values.len() * percent).div_ceil(100) - 1].as_nanos())
        }
        let mut outputs = Vec::new();
        let mut by_rate = BTreeMap::<u32, Vec<Duration>>::new();
        for (slot, row) in self.outputs.iter_mut().enumerate() {
            let mut manual = Vec::with_capacity(performance.manual.len());
            for &number in &performance.manual {
                let index = number
                    .checked_sub(self.setup + 1)
                    .ok_or("press belongs to setup")?;
                manual.push(
                    *row.latency
                        .get(usize::try_from(index)?)
                        .ok_or("press never reached output")?,
                );
            }
            outputs.push(json!({
                "output": slot + 1,
                "hz": rate(slot).per_second(),
                "p99": percentile(&mut row.lateness, 99)?,
                "p95": percentile(&mut manual, 95)?,
                "drops": row.drops,
            }));
            by_rate
                .entry(rate(slot).per_second())
                .or_default()
                .extend(manual);
        }
        // The delay is made of the frame period: one line per rate, its outputs together.
        let mut press = Vec::new();
        for (hz, mut samples) in by_rate {
            press.push(json!({
                "hz": hz,
                "samples": samples.len(),
                "p50": percentile(&mut samples, 50)?,
                "p99": percentile(&mut samples, 99)?,
                "worst": percentile(&mut samples, 100)?,
            }));
        }
        let mut report = json!({
            "workload": self.workload.name(),
            "seconds": (self.window.end - self.window.start).as_secs(),
            "events": performance.events,
            "pressSamples": performance.manual.len(),
            "outputs": outputs,
            "press": press,
        });
        if self.workload == Workload::Burst {
            report["bursts"] = json!(self.commands.len() / self.room);
        }
        Ok(report)
    }
}

fn rate(slot: usize) -> Rate {
    [Rate::FortyFour, Rate::Sixty][slot % 2]
}

fn benchmark(profile: Workload, duration: Duration) -> Result<serde_json::Value, Box<dyn Error>> {
    let socket = UdpSocket::bind("127.0.0.1:0")?;
    let SocketAddr::V4(address) = socket.local_addr()? else {
        return Err("expected a loopback IPv4 address".into());
    };
    socket.set_read_timeout(Some(Duration::from_millis(50)))?;
    thread::scope(|scope| {
        // Dropping the only sender also stops the receiver on an early return.
        let (stop, stopping) = mpsc::channel::<()>();
        let drain = scope.spawn(move || -> std::io::Result<u64> {
            let mut packets = 0;
            let mut packet = [0; 1500];
            while matches!(stopping.try_recv(), Err(mpsc::TryRecvError::Empty)) {
                match socket.recv(&mut packet) {
                    Ok(_) => packets += 1,
                    Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                    Err(e) => return Err(e),
                }
            }
            Ok(packets)
        });
        let result = measure(profile, duration, address);
        drop(stop);
        let packets = drain.join().map_err(|_| "DDP reader panicked")??;
        let report = result?;
        if packets == 0 {
            return Err("no DDP datagrams arrived".into());
        }
        eprintln!("DDP datagrams read: {packets}");
        Ok(report)
    })
}

/// How many fills of the queue [`room`] tries.
const FILLS: usize = 100;

/// The places of the queue that one wake takes: the fillers that fit in the empty queue.
/// A wake in the fill makes room, so a fill counts only when the picture after it comes
/// from the next wake.
fn room(engine: &mut Engine, sender: &mut engine::Sender) -> Result<usize, Box<dyn Error>> {
    for _ in 0..FILLS {
        let before = engine.fresh()?.frame();
        let room = workload::fill(sender)?;
        if engine.fresh()?.frame() == before + 1 {
            return Ok(room);
        }
    }
    Err(format!("a wake came in each of {FILLS} fills of the queue").into())
}

fn measure(
    profile: Workload,
    duration: Duration,
    address: SocketAddrV4,
) -> Result<serde_json::Value, Box<dyn Error>> {
    let universes = Universes::new(engine::MAX_UNIVERSES).ok_or("invalid universe count")?;
    let (mut engine, mut sender, mut timings) = Engine::start_measured(universes)?;
    let outputs = if matches!(profile, Workload::Biggest | Workload::Burst) {
        engine::MAX_OUTPUTS
    } else {
        2
    };
    for slot in 0..outputs {
        sender
            .send(Command::SetOutput {
                output: OutputNumber::try_from((slot + 1) as u8)?,
                kind: OutputKind::Ddp {
                    address,
                    color: Color::Rgb,
                },
                universes: RunNumbers {
                    first: 1,
                    count: universes.count(),
                },
                rate: Some(rate(slot)),
            })
            .map_err(|r| format!("attach {}: {r:?}", slot + 1))?;
    }
    rig::prepare(&mut sender, profile)?;
    let room = room(&mut engine, &mut sender)?;
    let setup = sender.sent();
    let picture = engine.fresh().unwrap();
    let mut last_frame = picture.frame();
    if picture.applied() != setup {
        return Err("setup did not reach the tick".into());
    }
    timings.discard();
    // A device may be handed its frame slightly before its nominal deadline.
    // Drain the trace for one full period before the first measured deadline.
    let lead = Rate::FortyFour.period();
    let since = timings.now() + lead;
    let started = Instant::now() + lead;
    let end = since
        .checked_add(duration)
        .ok_or("run duration exceeds clock range")?;
    let mut samples = Samples::new(profile, outputs, setup, room, since, end);
    let mut pictures = 0_u64;
    let before = Reading::now(&mut engine, &timings);
    let (performance, tail) = thread::scope(|scope| -> Result<_, Box<dyn Error>> {
        let (ready, common_deadline) = mpsc::sync_channel(0);
        let player = scope.spawn(move || {
            let performance = if profile == Workload::Burst {
                perform_bursts(&mut sender, room, started, duration, common_deadline)?
            } else {
                workload::perform(&mut sender, profile, started, duration)?
            };
            Ok::<_, String>((performance, sender.sent()))
        });
        while started.elapsed() < duration || !player.is_finished() {
            let picture = engine.latest();
            if picture.frame() != last_frame {
                pictures += 1;
                last_frame = picture.frame();
            }
            // Dispatch into a gap before both rates are due together. The cutoff
            // trace above checks what actually fit, even if a client was preempted.
            if profile == Workload::Burst
                && let Some(next) = picture.next_output_due()
                && next.saturating_sub(timings.now()) >= Rate::Sixty.period() / 2
                && picture.outputs_due_at(next) == outputs
            {
                let _ = ready.try_send(());
            }
            samples.read(&mut timings)?;
            thread::sleep(Duration::from_millis(1));
        }
        Ok(player.join().map_err(|_| "workload thread panicked")??)
    })?;
    let after = Reading::now(&mut engine, &timings);
    // A late result can arrive after the last deadline of the run. Wait for
    // every in-window outcome and every measured command on every output.
    let draining = Instant::now();
    while !samples.complete(tail) {
        if draining.elapsed() > Duration::from_secs(10) {
            return Err(format!(
                "incomplete timing samples for commands {}..={tail}",
                setup + 1
            )
            .into());
        }
        engine.latest();
        samples.read(&mut timings)?;
        thread::sleep(Duration::from_millis(1));
    }
    if pictures == 0 {
        return Err("snapshot reader received no new frames".into());
    }
    eprintln!("snapshots read: {pictures}");
    if let Some(threads) = &after.cpu {
        eprintln!("engine threads: {}", engine_threads(threads));
    }
    let mut report = samples.report(&performance)?;
    report["load"] = load(&before, &after);
    Ok(report)
}

/// What the system and the engine counted at one moment.
struct Reading {
    at: Instant,
    /// Each thread's name and CPU so far, `None` where the system is not measured.
    cpu: Option<Vec<(String, Duration)>>,
    tick_wakes: u64,
    output_wakes: u64,
}

impl Reading {
    fn now(engine: &mut Engine, timings: &Timings) -> Self {
        Self {
            at: Instant::now(),
            cpu: timings.cpu(),
            tick_wakes: engine.latest().frame(),
            output_wakes: timings.output_wakes(),
        }
    }
}

/// Whether a thread is the engine's: the engine names each thread it starts. This
/// example's own are its `main` and threads with no name.
fn engine_thread(name: &str) -> bool {
    !name.is_empty() && name != "main"
}

/// The CPU of the tick, of all output threads, and of the engine.
fn cpu_groups(threads: &[(String, Duration)]) -> [Duration; 3] {
    let sum = |keep: fn(&str) -> bool| -> Duration {
        threads
            .iter()
            .filter(|(name, _)| keep(name))
            .map(|(_, cpu)| *cpu)
            .sum()
    };
    [
        sum(|name| name == "tick"),
        sum(|name| name == "output"),
        sum(engine_thread),
    ]
}

/// The engine's threads by name, with how many share each.
fn engine_threads(threads: &[(String, Duration)]) -> String {
    let mut names = BTreeMap::<&str, usize>::new();
    for (name, _) in threads.iter().filter(|(name, _)| engine_thread(name)) {
        *names.entry(name).or_default() += 1;
    }
    let named: Vec<_> = names
        .into_iter()
        .map(|(name, n)| {
            if n == 1 {
                name.to_string()
            } else {
                format!("{name} x{n}")
            }
        })
        .collect();
    named.join(", ")
}

/// The load between two readings: the wall time, the CPU of each group (`null` where not
/// measured), the wakes. Nanoseconds.
fn load(before: &Reading, after: &Reading) -> serde_json::Value {
    let cpu = before
        .cpu
        .as_deref()
        .zip(after.cpu.as_deref())
        .map(|(from, to)| {
            let (from, to) = (cpu_groups(from), cpu_groups(to));
            let used = |group: usize| to[group].saturating_sub(from[group]).as_nanos();
            json!({ "tick": used(0), "outputs": used(1), "engine": used(2) })
        });
    json!({
        "wall": after.at.saturating_duration_since(before.at).as_nanos(),
        "cpu": cpu,
        "wakes": {
            "tick": after.tick_wakes.saturating_sub(before.tick_wakes),
            "outputs": after.output_wakes.saturating_sub(before.output_wakes),
        },
    })
}

fn perform_bursts(
    sender: &mut engine::Sender,
    room: usize,
    started: Instant,
    duration: Duration,
    common_deadline: mpsc::Receiver<()>,
) -> Result<Performed, String> {
    let mut performance = Performed {
        events: 0,
        manual: Vec::new(),
    };
    for burst in workload::burst_schedule(duration, room) {
        let prepared = burst.prepare(sender)?;
        thread::sleep((started + burst.at).saturating_duration_since(Instant::now()));
        common_deadline
            .recv_timeout((started + duration).saturating_duration_since(Instant::now()))
            .map_err(|e| format!("burst at {:?} missed its dispatch window: {e}", burst.at))?;
        let sent = prepared.admit(sender)?;
        performance.events += sent.events;
        performance.manual.extend(sent.manual);
    }
    Ok(performance)
}

mod workload {
    use crate::rig::{Workload, colour, send, wave_group};
    use engine::{ChannelNumbers, Command, Prepared, Refusal, Rgb, Sender, Target, Unsent};
    use std::sync::Mutex;
    use std::thread;
    use std::time::{Duration, Instant};

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Action {
        Press { light: u16, red: u16 },
        Release { light: u16 },
        Edit { reverse: bool },
    }

    impl Action {
        fn command(self) -> Command {
            match self {
                Self::Press { light, red } => colour(
                    Target::Light { light },
                    Rgb {
                        red,
                        green: u16::MAX - red,
                        blue: 0,
                    },
                ),
                Self::Release { light } => Command::ReleaseColour {
                    target: Target::Light { light },
                },
                Self::Edit { reverse } => wave_group(reverse),
            }
        }
    }

    struct Event {
        at: Duration,
        action: Action,
    }

    fn next_seed(mut seed: u64) -> u64 {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^ (seed << 17)
    }

    /// All runs use identical reproducible send slots and targets. Absolute offsets
    /// keep the next press independent of the preceding edit's compile time.
    fn schedule(duration: Duration) -> Vec<Event> {
        let mut events = Vec::new();
        let mut seed = 0x2545_f491_4f6c_dd1d_u64;
        let mut at = Duration::ZERO;
        let mut held = 1;
        let mut reverse = false;
        loop {
            seed = next_seed(seed);
            at += Duration::from_millis(90 + seed % 41);
            if at >= duration {
                return events;
            }
            let action = match events.len() % 3 {
                0 => {
                    held = 1 + ((seed >> 16) % 64) as u16;
                    Action::Press {
                        light: held,
                        red: (seed >> 32) as u16,
                    }
                }
                1 => Action::Release { light: held },
                _ => {
                    reverse = !reverse;
                    Action::Edit { reverse }
                }
            };
            events.push(Event { at, action });
        }
    }

    pub(super) struct Performed {
        pub(super) events: usize,
        /// The one FIFO command for each press and release, in send order.
        pub(super) manual: Vec<u64>,
    }

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub(super) struct Burst {
        pub(super) at: Duration,
        seed: u64,
        reverse: bool,
        /// The places of the queue that one wake takes: the burst fills them.
        room: usize,
    }

    /// Sends a filler that changes nothing until the queue is full: the places that were
    /// free.
    pub(super) fn fill(sender: &mut Sender) -> Result<usize, String> {
        let mut places = 0;
        loop {
            match sender.send(Command::SetMaster { level: u8::MAX }) {
                Ok(()) => places += 1,
                Err(Unsent::Refused(Refusal::QueueFull)) => return Ok(places),
                Err(other) => return Err(format!("fill: {other:?}")),
            }
        }
    }

    /// Leave a common 44/60 Hz deadline for every burst, including the last.
    pub(super) fn burst_schedule(duration: Duration, room: usize) -> Vec<Burst> {
        let mut bursts = Vec::new();
        let mut seed = 0x2545_f491_4f6c_dd1d;
        let mut at = Duration::ZERO;
        loop {
            seed = next_seed(seed);
            at += Duration::from_millis(450 + seed % 101);
            if at + Duration::from_millis(350) >= duration {
                return bursts;
            }
            bursts.push(Burst {
                at,
                seed,
                reverse: bursts.len().is_multiple_of(2),
                room,
            });
        }
    }

    impl Burst {
        /// The channel writes of the burst in send order: a press for each place of the
        /// room that the swaps of the waves leave.
        fn presses(&self) -> Vec<(ChannelNumbers, u8)> {
            let mut seed = self.seed ^ 0x9e37_79b9_7f4a_7c15;
            (0..self.room.saturating_sub(Workload::Burst.waves()))
                .map(|_| {
                    seed = next_seed(seed);
                    let channel = ChannelNumbers {
                        universe: 1,
                        address: 1 + (seed % 512) as u16,
                    };
                    (channel, (seed >> 32) as u8)
                })
                .collect()
        }

        /// Prepare every press and the group edit against the same revision.
        /// Admitting the edit last keeps that revision valid for all presses.
        pub(super) fn prepare(&self, sender: &Sender) -> Result<PreparedBurst, String> {
            let base = sender.base();
            let prepare = |command| {
                base.prepare(command, &[])
                    .map_err(|r| format!("burst prepare: {r:?}"))
            };
            let presses = self
                .presses()
                .into_iter()
                .map(|(channel, value)| prepare(Command::SetChannel { channel, value }))
                .collect::<Result<_, _>>()?;
            Ok(PreparedBurst {
                room: self.room,
                presses,
                reorder: prepare(wave_group(self.reverse))?,
            })
        }
    }

    pub(super) struct PreparedBurst {
        room: usize,
        presses: Vec<Prepared>,
        reorder: Prepared,
    }

    impl PreparedBurst {
        pub(super) fn admit(self, sender: &mut Sender) -> Result<Performed, String> {
            let before = sender.sent();
            for press in self.presses {
                sender
                    .admit(press)
                    .map_err(|r| format!("burst press: {r:?}"))?;
            }
            let last_press = sender.sent();
            sender
                .admit(self.reorder)
                .map_err(|r| format!("burst reorder: {r:?}"))?;
            let swaps = sender.sent() - last_press;
            let commands = sender.sent() - before;
            if swaps != Workload::Burst.waves() as u64 || commands != self.room as u64 {
                return Err(format!(
                    "burst admitted {commands} commands including {swaps} swaps"
                ));
            }
            Ok(Performed {
                events: (last_press - before) as usize + 1,
                manual: (before + 1..=last_press).collect(),
            })
        }
    }

    /// What the clients of `workload` send in `duration`: the seeded schedule, without
    /// the group edits when nothing plays.
    fn sent(workload: Workload, duration: Duration) -> Vec<Event> {
        schedule(duration)
            .into_iter()
            .filter(|event| workload.plays() || !matches!(event.action, Action::Edit { .. }))
            .collect()
    }

    /// One edit client and one performance client, mirroring the server's short
    /// sender lock. Heavy prepares may span a press. Both clients use the same epoch.
    pub(crate) fn perform(
        sender: &mut Sender,
        workload: Workload,
        started: Instant,
        duration: Duration,
    ) -> Result<Performed, String> {
        let events = sent(workload, duration);
        let mut manual = Vec::new();
        let sender = Mutex::new(sender);
        thread::scope(|scope| -> Result<(), String> {
            let edits = scope.spawn(|| -> Result<(), String> {
                for event in &events {
                    if let Action::Edit { .. } = event.action {
                        thread::sleep(
                            (started + event.at).saturating_duration_since(Instant::now()),
                        );
                        let base = sender.lock().map_err(|e| e.to_string())?.base();
                        let prepared = base
                            .prepare(event.action.command(), &[])
                            .map_err(|r| format!("edit prepare: {r:?}"))?;
                        sender
                            .lock()
                            .map_err(|e| e.to_string())?
                            .admit(prepared)
                            .map_err(|r| format!("edit admit: {r:?}"))?;
                    }
                }
                Ok(())
            });
            for event in &events {
                if !matches!(event.action, Action::Edit { .. }) {
                    thread::sleep((started + event.at).saturating_duration_since(Instant::now()));
                    let mut sender = sender.lock().map_err(|e| e.to_string())?;
                    let number = sender.sent() + 1;
                    send(&mut sender, event.action.command())?;
                    if sender.sent() != number {
                        return Err(format!(
                            "expected one queued command for {:?}",
                            event.action
                        ));
                    }
                    manual.push(number);
                }
            }
            edits.join().map_err(|_| "edit client panicked")??;
            Ok(())
        })?;
        Ok(Performed {
            events: events.len(),
            manual,
        })
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::Nowhere;
        use crate::rig::{RED, prepare};
        use engine::{Engine, OutputNumber, Rate, Refusal, RunNumbers, Universes};

        /// Every universe streamed by each of all 16 outputs: the biggest show admitted.
        fn stream(sender: &mut Sender, universes: Universes) {
            let run = RunNumbers {
                first: 1,
                count: universes.count(),
            }
            .check(universes)
            .unwrap();
            for output in 1..=u8::try_from(engine::MAX_OUTPUTS).unwrap() {
                sender
                    .attach(
                        OutputNumber::try_from(output).unwrap(),
                        Box::new(Nowhere),
                        run,
                        Rate::Sixty,
                    )
                    .unwrap();
            }
        }

        #[test]
        fn a_burst_at_the_limit_fills_one_wake_with_manual_sends_and_thirty_swaps() {
            let universes = Universes::new(64).unwrap();
            let (mut engine, mut sender, wakes) =
                Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
            stream(&mut sender, universes);
            prepare(&mut sender, Workload::Burst).unwrap();
            let looks = sender.looks();
            let picture = engine.fresh().unwrap();
            assert_eq!(picture.active_plays().count(), 32);
            assert_eq!(
                picture
                    .active_plays()
                    .map(|p| 2 * looks.plan(p.look).unwrap().work())
                    .sum::<usize>(),
                65_536
            );
            wakes.hold().unwrap();
            // The room of one wake: as many fillers as fit in the empty queue.
            let room = fill(&mut sender).unwrap();
            engine.latest();
            wakes.wake().unwrap();
            let bursts = burst_schedule(Duration::from_secs(5), room);
            let waves = Workload::Burst.waves();
            // The levels of the first 4 channels: the last press that wrote each one.
            let mut levels = [0; 4];
            for burst in &bursts[..2] {
                let before = sender.sent();
                let previous = sender.looks();
                let performance = burst.prepare(&sender).unwrap().admit(&mut sender).unwrap();
                let presses = burst.presses();
                assert_eq!(
                    performance.manual,
                    (before + 1..=before + presses.len() as u64).collect::<Vec<_>>()
                );
                assert_eq!(performance.events, presses.len() + 1);
                let next = sender.looks();
                assert_eq!(
                    (3..3 + waves as u16)
                        .filter(|&look| !std::sync::Arc::ptr_eq(
                            &previous.plan(look).unwrap(),
                            &next.plan(look).unwrap()
                        ))
                        .count(),
                    waves
                );
                assert_eq!(sender.sent() - before, room as u64);
                assert_eq!(
                    sender.send(Command::Blackout { on: true }),
                    Err(engine::Unsent::Refused(Refusal::QueueFull))
                );
                engine.latest();
                wakes.wake().unwrap();
                let applied = engine.latest();
                assert_eq!(applied.applied(), sender.sent());
                for (channel, value) in presses {
                    if let Some(level) = levels.get_mut(usize::from(channel.address) - 1) {
                        *level = value;
                    }
                }
                assert_eq!(applied.universes()[0].0[..4], levels);
            }
        }

        #[test]
        fn measured_rigs_patch_all_the_pixels_and_run_the_expected_roots() {
            let universes = Universes::new(64).unwrap();
            for (mode, pixels, roots) in [
                (Workload::Show, 10_000, 3),
                (Workload::Biggest, 10_922, engine_core::PLAYS),
                (Workload::Idle, 10_000, 0),
            ] {
                let (mut engine, mut sender) = Engine::start(universes).unwrap();
                stream(&mut sender, universes);
                prepare(&mut sender, mode).unwrap();
                let patch = sender.patch();
                assert_eq!(
                    patch
                        .fixtures()
                        .iter()
                        .map(|fixture| fixture.lights)
                        .sum::<u16>(),
                    pixels
                );
                assert_eq!(engine.fresh().unwrap().active_plays().count(), roots);
                let target = Target::Light { light: 1 };
                send(&mut sender, colour(target, RED)).unwrap();
                let shown = engine.fresh().unwrap();
                assert_eq!([1, 2, 3].map(|at| shown.sent(1, at)), [255, 0, 0]);
                send(&mut sender, Command::ReleaseColour { target }).unwrap();
                // Exercise both clients' command paths at the admitted edge.
                send(&mut sender, wave_group(true)).unwrap();
                assert_eq!(engine.fresh().unwrap().active_plays().count(), roots);
            }
        }
    }
}
