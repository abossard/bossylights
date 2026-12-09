//! Runner 3 of the simulation harness (`research/simulation-testing.md`, step 8): the stepped
//! engine behind the API, one hand, no faults. The script gives the time of each command. A wake
//! each 1/44 s drains the commands, as the ticks of runner 1 do. A picture costs two polls of the
//! server, so runner 3 reads one only before a command that follows a wake, and after the last
//! wake.
//! A table plays each fault of runner 3.

mod common;

#[path = "../../browser-engine/examples/simulation/runner.rs"]
mod runner;

use common::{HANG_GUARD, Socket, answer, command, connect, send, serve};
use engine::{Engine, Open, Universes, Wakes};
use serde_json::{Value, json};
use simulation::{Action, Checker, Event, Fault, Reply, Script, Step, TICK_US, marker, plan};
use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::net::SocketAddr;
use std::time::{Duration, Instant};
use tokio::task::block_in_place;

/// A served engine on a stepped clock, with the setup of a script. Script times are in µs from
/// `zero`. Each hand has its own connection. One more connection makes the setup and reads the
/// pictures.
struct Stand {
    address: SocketAddr,
    observer: Socket,
    hands: BTreeMap<u8, Socket>,
    wakes: Wakes,
    zero: Duration,
}

impl Stand {
    async fn new(script: &Script) -> Self {
        let open: Open = Box::new(|_| Err(io::ErrorKind::Unsupported.into()));
        let (engine, sender, wakes) =
            block_in_place(|| Engine::start_stepped(Universes::new(1).unwrap(), open)).unwrap();
        let address = serve(engine, sender, None).await;
        let mut observer = connect(address).await;
        for sent in runner::setup(&script.looks) {
            let reply = command(&mut observer, sent.clone()).await;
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
            address,
            observer,
            hands: BTreeMap::new(),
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
            send(&mut self.observer, &json!("Query")).await;
            let picture = answer(&mut self.observer).await["Picture"].take();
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

    /// The connection of `hand`: a new one after a drop.
    async fn hand(&mut self, hand: u8) -> &mut Socket {
        if !self.hands.contains_key(&hand) {
            self.hands.insert(hand, connect(self.address).await);
        }
        self.hands.get_mut(&hand).unwrap()
    }

    /// Closes the connection of `hand`. The server lets go of its hand in a task of its own, so
    /// wakes at `at_us` until a picture shows `holders` hands that hold Blackout.
    async fn drop_hand(&mut self, hand: u8, at_us: u64, holders: usize) {
        if let Some(mut socket) = self.hands.remove(&hand) {
            socket.close(None).await.unwrap();
        }
        let started = Instant::now();
        loop {
            self.wake(at_us);
            let picture = self.picture(at_us).await;
            if picture["state"]["blackout_hold"]["holders"] == holders {
                return;
            }
            assert!(started.elapsed() < HANG_GUARD, "hang: the hand holds"); // guard
        }
    }

    async fn stop(mut self) {
        send(&mut self.observer, &json!("Stop")).await;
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
    // the hands that hold Blackout
    let mut holding = BTreeSet::new();
    let mut ticks = 0;
    // the late tick: its number and how late it comes
    let mut late = (u64::MAX, 0);
    let time = |tick: u64, (number, late_us): (u64, u64)| {
        tick * TICK_US + if tick == number { late_us } else { 0 }
    };
    for step in &script.steps {
        if let Action::Fault(Fault::LateTick { late_us }) = step.action {
            late = (step.at_us.div_ceil(TICK_US), late_us);
            continue;
        }
        if time(ticks, late) < step.at_us {
            let mut woke = 0;
            while time(ticks, late) < step.at_us {
                woke = time(ticks, late);
                stand.wake(woke);
                ticks += 1;
            }
            trace.push(stand.tick(woke, &mut held).await);
        }
        stand.wakes.set_time(stand.time(step.at_us));
        let command = match &step.action {
            Action::Command(command) => command,
            Action::Fault(Fault::Drop) => {
                holding.remove(&step.hand);
                trace.push(Event::Drop { hand: step.hand });
                stand.drop_hand(step.hand, step.at_us, holding.len()).await;
                continue;
            }
            Action::Fault(Fault::LateTick { .. }) => unreachable!("taken above"),
        };
        let n = sent.entry(step.hand).or_default();
        *n += 1;
        trace.push(Event::Send {
            hand: step.hand,
            n: *n,
            command: command.clone(),
        });
        let wire = self::command(stand.hand(step.hand).await, command.clone()).await;
        if wire == "Accepted"
            && let Some(on) = command["Blackout"]["on"].as_bool()
        {
            if on {
                holding.insert(step.hand);
            } else {
                holding.remove(&step.hand);
            }
        }
        trace.push(Event::TakeHead {
            hand: step.hand,
            n: *n,
            reply: runner::reply(&wire),
        });
    }
    let woke = time(ticks, late);
    stand.wake(woke);
    trace.push(stand.tick(woke, &mut held).await);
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
            other @ (Event::Send { .. } | Event::TakeHead { .. } | Event::Drop { .. }) => other,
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

/// The script of a fault row: at 0 µs hand 0 starts look 1 and hand 1 holds Blackout. The fault
/// of hand 1 at 10 000 µs. Hand 0 sets Master 100 at 30 000 µs and Master 200 at 44 000 µs. The
/// ticks are at 0, 22 727 and 45 454 µs.
fn faulted(fault: Option<Fault>) -> Script {
    let mut script = Script::from_list(
        "fault",
        &[
            json!({"StartLook": {"look": 1}}),
            json!({"Blackout": {"on": true}}),
            json!({"SetMaster": {"level": 100}}),
            json!({"SetMaster": {"level": 200}}),
        ],
    );
    script.steps[1].hand = 1;
    script.steps[2].at_us = 30_000;
    script.steps[3].at_us = 44_000;
    if let Some(fault) = fault {
        let at = Step {
            at_us: 10_000,
            hand: 1,
            action: Action::Fault(fault),
        };
        script.steps.insert(2, at);
    }
    script
}

#[tokio::test(flavor = "multi_thread")]
async fn each_fault_keeps_the_invariants_of_the_model_and_gives_its_pictures() {
    // (case, the fault, the pictures of the trace, the last picture is dark)
    let cases = [
        ("no fault", None, 2, true),
        (
            "the tick at 22 727 µs comes 20 000 µs late: Master 100 waits for it, a picture before Master 200",
            Some(Fault::LateTick { late_us: 20_000 }),
            3,
            true,
        ),
        (
            "hand 1 drops: its Blackout hold ends, the output is lit again",
            Some(Fault::Drop),
            3,
            false,
        ),
    ];
    for (case, fault, pictures, dark) in cases {
        let script = faulted(fault);
        let trace = run(&script).await;
        let mut checker = Checker::new(&script.looks);
        for event in &trace {
            let seen = checker.see(event);
            assert!(seen.is_ok(), "{case}: {seen:?}");
        }
        let ticks: Vec<_> = trace
            .iter()
            .filter_map(|event| match event {
                Event::Tick(picture) => Some(picture.dark),
                Event::Send { .. } | Event::TakeHead { .. } | Event::Drop { .. } => None,
            })
            .collect();
        assert_eq!(
            (ticks.len(), ticks.last()),
            (pictures, Some(&dark)),
            "{case}"
        );
    }
}
