//! Runner 3 of the simulation harness (`research/simulation-testing.md`, step 8): the stepped
//! engine behind the API, one hand, no faults. The script gives the time of each command. A wake
//! each 1/44 s drains the commands, as the ticks of runner 1 do. A picture costs two polls of the
//! server, so runner 3 reads one only before a command that follows a wake, and after the last
//! wake.

mod common;

#[path = "../../browser-engine/examples/simulation/runner.rs"]
mod runner;

use common::{HANG_GUARD, Socket, answer, command, connect, send, serve};
use engine::{Engine, Open, Universes, Wakes};
use serde_json::{Value, json};
use simulation::{Checker, Event, Reply, Script, TICK_US, marker, plan};
use std::collections::BTreeMap;
use std::io;
use std::time::{Duration, Instant};
use tokio::task::block_in_place;

/// A served engine on a stepped clock, with the setup of a script. Script times are in µs from
/// `zero`.
struct Stand {
    socket: Socket,
    wakes: Wakes,
    zero: Duration,
}

impl Stand {
    async fn new(script: &Script) -> Self {
        let open: Open = Box::new(|_| Err(io::ErrorKind::Unsupported.into()));
        let (engine, sender, wakes) =
            block_in_place(|| Engine::start_stepped(Universes::new(1).unwrap(), open)).unwrap();
        let mut socket = connect(serve(engine, sender, None).await).await;
        for sent in runner::setup(&script.looks) {
            let reply = command(&mut socket, sent.clone()).await;
            assert!(
                reply == "Accepted" || reply.get("Patched").is_some(),
                "{}: setup {sent}: {reply}",
                script.case
            );
        }
        block_in_place(|| wakes.hold()).unwrap();
        // the setup applied, then time zero a second on
        let now = block_in_place(|| wakes.wake()).unwrap();
        Self {
            socket,
            wakes,
            zero: now + Duration::from_secs(1),
        }
    }

    fn time(&self, at_us: u64) -> Duration {
        self.zero + Duration::from_micros(at_us)
    }

    /// Lets one wake through at `at_us`.
    fn wake(&self, at_us: u64) {
        let at = self.time(at_us);
        assert_eq!(block_in_place(|| self.wakes.wake_at(at)).unwrap(), at);
    }

    /// The picture of the last wake, at `at_us`. The server paints the frame of the first wake
    /// after it asks for one: wakes at `at_us` again until it painted one of them.
    async fn picture(&mut self, at_us: u64) -> Value {
        let first = self.wakes.woke();
        let started = Instant::now();
        loop {
            send(&mut self.socket, &json!("Query")).await;
            let picture = answer(&mut self.socket).await["Picture"].take();
            if picture["state"]["frame"].as_u64().unwrap() >= first {
                return picture;
            }
            assert!(started.elapsed() < HANG_GUARD, "hang: not painted"); // guard
            tokio::time::sleep(Duration::from_millis(1)).await; // poll
            self.wake(at_us);
        }
    }

    /// The tick of the last wake, at `at_us`, with the held marker of each hand of `held`.
    async fn tick(&mut self, at_us: u64, held: &mut runner::Held) -> Event {
        let picture = self.picture(at_us).await;
        for (hand, value) in held.iter_mut() {
            let level = &picture["universes"][0][usize::from(marker(*hand)) - 1];
            *value = level.as_u64().unwrap() as u8;
        }
        Event::Tick(runner::observe(&picture, held))
    }

    async fn stop(mut self) {
        send(&mut self.socket, &json!("Stop")).await;
        self.wakes.run();
    }
}

/// Plays `script` on a new served engine and gives the trace. A wake at the time of a step comes
/// after the step. One last wake follows the last step.
async fn run(script: &Script) -> Vec<Event> {
    let mut stand = Stand::new(script).await;
    let mut held: runner::Held = script.steps.iter().map(|step| (step.hand, 0)).collect();
    let mut sent = BTreeMap::<u8, usize>::new();
    let mut trace = Vec::new();
    let mut ticks = 0;
    for step in &script.steps {
        if ticks * TICK_US < step.at_us {
            while ticks * TICK_US < step.at_us {
                stand.wake(ticks * TICK_US);
                ticks += 1;
            }
            trace.push(stand.tick((ticks - 1) * TICK_US, &mut held).await);
        }
        stand.wakes.set_time(stand.time(step.at_us));
        let n = sent.entry(step.hand).or_default();
        *n += 1;
        trace.push(Event::Send {
            hand: step.hand,
            n: *n,
            command: step.command.clone(),
        });
        let wire = command(&mut stand.socket, step.command.clone()).await;
        trace.push(Event::TakeHead {
            hand: step.hand,
            n: *n,
            reply: runner::reply(&wire),
        });
    }
    stand.wake(ticks * TICK_US);
    trace.push(stand.tick(ticks * TICK_US, &mut held).await);
    stand.stop().await;
    trace
}

/// What two engines share in a trace: slot numbers and generations differ between engines, so a
/// `Started` reply counts by its kind and a picture by its frame, Master, dark and markers.
fn shared(trace: &[Event]) -> Vec<Event> {
    trace
        .iter()
        .cloned()
        .map(|event| match event {
            Event::TakeHead {
                hand,
                n,
                reply: Reply::Started { .. },
            } => Event::TakeHead {
                hand,
                n,
                reply: Reply::Started {
                    slot: 0,
                    generation: 0,
                },
            },
            Event::Tick(mut observation) => {
                observation.plays.clear();
                Event::Tick(observation)
            }
            other @ (Event::Send { .. } | Event::TakeHead { .. }) => other,
        })
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_shared_lists_give_the_trace_of_runner_1_and_keep_the_invariants_of_the_model() {
    let text = include_str!("../../../contract/slice-sequences.json");
    let lists: Vec<Value> = serde_json::from_str(text).unwrap();
    for list in &lists {
        let script = Script::from_list(
            list["case"].as_str().unwrap(),
            list["commands"].as_array().unwrap(),
        );
        let trace = run(&script).await;
        let mut checker = Checker::new(&script.looks);
        for event in &trace {
            if let Err(failure) = checker.see(event) {
                panic!(
                    "simulation: {}, runner 3, event {}, {:?}: expected {}, actual {}",
                    script.case, failure.event, failure.invariant, failure.expected, failure.actual
                );
            }
        }
        assert_eq!(
            shared(&trace),
            shared(&runner::run(&script)),
            "{}",
            script.case
        );
    }
}

/// A planned script of 12 steps in 33 ticks: presses, Master, Blackout and the latch. A longer
/// script costs more than a second each run.
const SEED: u64 = 8;

#[tokio::test(flavor = "multi_thread")]
#[ignore = "a meta test, no FR: npm run test:tools runs it"]
async fn one_seed_gives_one_trace_in_100_runs() {
    let script = plan(SEED, 1);
    let first = run(&script).await;
    for _ in 1..100 {
        assert_eq!(run(&script).await, first, "{}", script.case);
    }
}
