//! L3 on generated inputs (`../semantics.md`, part L; `contract.md`, K7): each press stays
//! for the stay time of each attached output, and a release never waits.
//!
//! The check is from outside the program. `Model` reads the same items as the engine
//! program and no cell of it. For each press it keeps one obligation for each output, as K7
//! writes them. Then it states for each frame which sources sound. The frame of the machine
//! must be that frame, byte by byte and tag by tag. The two counts of K7 must be equal too.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine};
use vm_reference::mix::Tag;
use vm_reference::today::{Sizes, Tree, plain_look, text};
use vm_reference::{program, sexp};

mod trees;
use trees::{Gen, int, rec, tagged};

const MS: u64 = 1_000_000;
const OUTPUTS: usize = 2;
/// Slots 0 and 1 are Manual plays. Slot 2 is the witness: a Show play that no command
/// releases. Its byte is 255, and 0 under Blackout.
const PLAYS: usize = 3;
const WITNESS: usize = 2;
const GRABS: usize = 2;
const HOLDS: usize = 2;
const CONNECTIONS: usize = 2;
/// Channels 0 to 2: the plays. 3 and 4: the grabs. 5 and 6: raw holds, with no field.
const SPACE: usize = PLAYS + GRABS + HOLDS;
/// A look that plays once has one step of 1/16 beat. At 124 beats a minute that is
/// 30,241,935.48 ns, and each time of this test is a whole millisecond: it ends at 31 ms.
const ONCE: u64 = 1 << 28;
const END: u64 = 31 * MS;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Ob {
    None,
    Owed,
    Carried(u64),
    Excused,
}
#[derive(Clone, Copy, Debug)]
enum Outcome {
    Accepted(u64),
    Dropped,
    Failed,
}
#[derive(Clone, Copy, Debug)]
enum Event {
    Attached(usize, u64),
    Removed(usize),
    Silent(usize),
    Outcome(usize, u64, Outcome),
}
#[derive(Clone, Copy, Debug)]
enum Change {
    Start,
    Offers,
    Keep,
    Free,
}
#[derive(Clone, Copy, Debug)]
enum Command {
    Output(Event),
    /// The slot, the generation, plays once, has a word.
    Start(usize, u64, bool, bool),
    Keep(usize, u64),
    Release(usize, u64),
    ReleaseAll,
    Grab(usize, Change),
    Set(usize, u8),
    ReleaseChannel(usize),
    ReleaseChannels,
    Blackout(usize, bool),
}

/// The obligations of one press (K7): one for each output that was attached at the press.
#[derive(Clone, Copy, Debug)]
struct Duty {
    pressed: u64,
    obs: [Ob; OUTPUTS],
}
impl Duty {
    fn new(attached: &[Option<u64>; OUTPUTS], pressed: u64) -> Duty {
        let obs = attached.map(|stay| if stay.is_some() { Ob::Owed } else { Ob::None });
        Duty { pressed, obs }
    }
    /// The press still needs the output `o` at the frame time `t`: `Owed`, or `Carried`
    /// and not `Met`.
    fn open(&self, o: usize, t: u64) -> bool {
        match self.obs[o] {
            Ob::Owed => true,
            Ob::Carried(until) => t < until,
            Ob::None | Ob::Excused => false,
        }
    }
    fn done(&self, t: u64) -> bool {
        (0..OUTPUTS).all(|o| !self.open(o, t))
    }
    /// One item of an output. True: it excused an obligation that was open: a tap that
    /// the output did not get.
    fn event(&mut self, attached: &[Option<u64>; OUTPUTS], e: Event, t: u64) -> bool {
        match e {
            Event::Attached(o, _) | Event::Removed(o) => {
                let lost = self.open(o, t);
                if self.obs[o] != Ob::None {
                    self.obs[o] = Ob::Excused;
                }
                lost
            }
            Event::Silent(o) if self.obs[o] == Ob::Owed => {
                self.obs[o] = Ob::Excused;
                true
            }
            // K7: a frame with the press that fails before the obligation is met excuses it.
            Event::Outcome(o, frame, Outcome::Failed)
                if frame >= self.pressed
                    && matches!(self.obs[o], Ob::Carried(until) if frame < until) =>
            {
                self.obs[o] = Ob::Excused;
                true
            }
            Event::Outcome(o, frame, result)
                if self.obs[o] == Ob::Owed && frame >= self.pressed =>
            {
                match result {
                    Outcome::Dropped => false,
                    Outcome::Failed => {
                        self.obs[o] = Ob::Excused;
                        true
                    }
                    Outcome::Accepted(w) => {
                        self.obs[o] = Ob::Carried(w + attached[o].unwrap_or(0));
                        false
                    }
                }
            }
            _ => false,
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Play {
    generation: u64,
    from: u64,
    once: bool,
    /// The look has a word. A play with no word sounds, and the frame does not show it.
    lit: bool,
    kept: bool,
    manual: bool,
    source: Source,
}
/// What each source with a release has: its press, and `gone` after its release.
#[derive(Clone, Copy, Debug)]
struct Source {
    duty: Duty,
    gone: bool,
    byte: u8,
}
#[derive(Clone, Default)]
struct Model {
    attached: [Option<u64>; OUTPUTS],
    plays: [Option<Play>; PLAYS],
    grabs: [Option<Source>; GRABS],
    holds: [Option<Source>; HOLDS],
    /// The Blackout hold of each connection. `gone`: it was released and lingers.
    holders: [Option<Source>; CONNECTIONS],
    lingers: u64,
    excused: [u64; OUTPUTS],
    /// Frames that showed a source after its release, for the report of the test.
    lingered: u64,
}

/// A release: the source goes at once when no output needs its press. Else it lingers.
fn let_go(place: &mut Option<Source>, t: u64, lingers: &mut u64) {
    let Some(source) = place else { return };
    if source.duty.done(t) {
        *place = None;
    } else if !source.gone {
        source.gone = true;
        *lingers += 1;
    }
}

impl Model {
    fn press(&self, t: u64, byte: u8) -> Source {
        Source {
            duty: Duty::new(&self.attached, t),
            gone: false,
            byte,
        }
    }
    /// What each instant does first: a play that reached its end goes or lingers, and a
    /// linger ends when no output needs the press.
    fn each(&mut self, t: u64) {
        for place in &mut self.plays {
            let Some(play) = place else { continue };
            let ended = play.once && !play.kept && !play.source.gone && t - play.from >= END;
            if ended && !play.source.duty.done(t) {
                play.source.gone = true;
                self.lingers += 1;
            } else if ended || (play.source.gone && play.source.duty.done(t)) {
                *place = None;
            }
        }
        let all = self
            .grabs
            .iter_mut()
            .chain(&mut self.holds)
            .chain(&mut self.holders);
        for place in all {
            if place.is_some_and(|s| s.gone && s.duty.done(t)) {
                *place = None;
            }
        }
    }
    fn apply(&mut self, command: Command, t: u64) {
        self.each(t);
        match command {
            Command::Output(e) => {
                let o = match e {
                    Event::Attached(o, stay) => {
                        self.attached[o] = Some(stay);
                        o
                    }
                    Event::Removed(o) => {
                        self.attached[o] = None;
                        o
                    }
                    Event::Silent(o) | Event::Outcome(o, ..) => o,
                };
                let attached = self.attached;
                let plays = self.plays.iter_mut().flatten().map(|p| &mut p.source);
                let rest = self
                    .grabs
                    .iter_mut()
                    .chain(&mut self.holds)
                    .chain(&mut self.holders);
                for source in plays.chain(rest.flatten()) {
                    self.excused[o] += u64::from(source.duty.event(&attached, e, t));
                }
            }
            Command::Start(slot, generation, once, lit) => {
                self.plays[slot] = Some(Play {
                    generation,
                    from: t,
                    once,
                    lit,
                    kept: false,
                    manual: slot != WITNESS,
                    // A look with no word owes nothing: a hold of its pad gives no light
                    // (round 6, B01).
                    source: if lit {
                        self.press(t, 255)
                    } else {
                        Source {
                            duty: Duty::new(&[None; OUTPUTS], t),
                            gone: false,
                            byte: 255,
                        }
                    },
                });
            }
            // A play with no word at this time is not kept: it goes, as for a release.
            Command::Keep(slot, generation) => match &mut self.plays[slot] {
                Some(play) if play.lit && play.generation == generation && !play.source.gone => {
                    play.kept = true;
                }
                _ => self.release(slot, Some(generation), t),
            },
            Command::Release(slot, generation) => self.release(slot, Some(generation), t),
            Command::ReleaseAll => {
                for grab in &mut self.grabs {
                    let_go(grab, t, &mut self.lingers);
                }
                for slot in 0..PLAYS {
                    if self.plays[slot].is_some_and(|p| p.manual) {
                        self.release(slot, None, t);
                    }
                }
                for hold in &mut self.holds {
                    let_go(hold, t, &mut self.lingers);
                }
            }
            Command::Grab(entry, Change::Start) => self.grabs[entry] = Some(self.press(t, 255)),
            Command::Grab(_, Change::Offers | Change::Keep) => {}
            Command::Grab(entry, Change::Free) => {
                let_go(&mut self.grabs[entry], t, &mut self.lingers)
            }
            Command::Set(channel, byte) => self.holds[channel] = Some(self.press(t, byte)),
            Command::ReleaseChannel(channel) => {
                let_go(&mut self.holds[channel], t, &mut self.lingers)
            }
            Command::ReleaseChannels => {
                for hold in &mut self.holds {
                    let_go(hold, t, &mut self.lingers);
                }
            }
            Command::Blackout(connection, true) => {
                self.holders[connection] = Some(self.press(t, 0))
            }
            Command::Blackout(connection, false) => {
                let_go(&mut self.holders[connection], t, &mut self.lingers);
            }
        }
    }
    fn release(&mut self, slot: usize, generation: Option<u64>, t: u64) {
        let Some(play) = &mut self.plays[slot] else {
            return;
        };
        if generation.is_some_and(|g| g != play.generation) || play.source.gone {
            return;
        }
        let mut source = Some(play.source);
        let_go(&mut source, t, &mut self.lingers);
        match source {
            Some(source) => play.source = source,
            None => self.plays[slot] = None,
        }
    }
    /// The frame for the time `t`, by the law: a source sounds from its press to its
    /// release, and after its release as long as an output needs the press.
    fn frame(&mut self, t: u64) -> Vec<(u8, Tag)> {
        let mut at = self.clone();
        at.each(t);
        let dark = at.holders.iter().any(Option::is_some);
        let rest = (0, Tag::Rest);
        let plays = at
            .plays
            .iter()
            .map(|p| p.filter(|p| p.lit).map(|p| p.source));
        let mut frame: Vec<(u8, Tag)> = plays
            .chain(at.grabs)
            .zip(0..)
            .map(|(source, place)| match source {
                Some(s) => (if dark { 0 } else { s.byte }, Tag::Source(place)),
                None => rest,
            })
            .collect();
        frame.extend(
            at.holds
                .map(|hold| hold.map_or(rest, |s| (s.byte, Tag::Raw))),
        );
        let gone = |s: &Option<Source>| s.is_some_and(|s| s.gone);
        let all = at.plays.iter().map(|p| p.map(|p| p.source));
        let all = all.chain(at.grabs).chain(at.holds).chain(at.holders);
        self.lingered += all.filter(gone).count() as u64;
        frame
    }
}

fn word(field: usize) -> Value {
    tagged(
        "word",
        rec(&[("field", int(field as u64)), ("value", int(65_535u64))]),
    )
}
fn out(tag: &str, value: Value) -> (&'static str, Value) {
    ("output", tagged(tag, value))
}
fn item(command: Command) -> (&'static str, Value) {
    let output = |o: usize| int(o as u64);
    match command {
        Command::Output(Event::Attached(o, stay)) => out(
            "attached",
            rec(&[("output", output(o)), ("stay", int(stay))]),
        ),
        Command::Output(Event::Removed(o)) => out("removed", output(o)),
        Command::Output(Event::Silent(o)) => out("silent", output(o)),
        Command::Output(Event::Outcome(o, frame, result)) => {
            let result = match result {
                Outcome::Accepted(w) => tagged("accepted", int(w)),
                Outcome::Dropped => tagged("dropped", rec(&[])),
                Outcome::Failed => tagged("failed", rec(&[])),
            };
            out(
                "outcome",
                rec(&[
                    ("output", output(o)),
                    ("frame", int(frame)),
                    ("result", result),
                ]),
            )
        }
        Command::Start(slot, generation, once, lit) => {
            let measure = if once { ONCE } else { 0 };
            let gap = tagged("gap", rec(&[]));
            let words = vec![if lit { word(slot) } else { gap }];
            let look = plain_look(Tree::one(1), measure, 1, once, words);
            let rank = if slot == WITNESS { 0u64 } else { 2 };
            let value = rec(&[
                ("slot", int(slot as u64)),
                ("generation", int(generation)),
                ("number", int(1u64)),
                ("rank", int(rank)),
                ("when", int(0u64)),
                ("look", look),
            ]);
            ("start", value)
        }
        Command::Keep(slot, generation) | Command::Release(slot, generation) => {
            let id = rec(&[("slot", int(slot as u64)), ("generation", int(generation))]);
            let port = if matches!(command, Command::Keep(..)) {
                "keep"
            } else {
                "release"
            };
            (port, id)
        }
        Command::ReleaseAll => ("release-all", rec(&[])),
        Command::Grab(entry, change) => {
            let words = || Value::Arr(vec![word(PLAYS + entry)]);
            let change = match change {
                Change::Start => tagged("start", words()),
                Change::Offers => tagged("offers", words()),
                Change::Keep => tagged("keep", rec(&[])),
                Change::Free => tagged("free", rec(&[])),
            };
            (
                "grab",
                rec(&[("entry", int(entry as u64)), ("change", change)]),
            )
        }
        Command::Set(channel, byte) => (
            "set-channel",
            rec(&[
                ("channel", int((PLAYS + GRABS + channel) as u64)),
                ("byte", int(u64::from(byte))),
            ]),
        ),
        Command::ReleaseChannel(channel) => {
            ("release-channel", int((PLAYS + GRABS + channel) as u64))
        }
        Command::ReleaseChannels => ("release-channels", rec(&[])),
        Command::Blackout(connection, on) => (
            "blackout",
            rec(&[
                ("connection", int(connection as u64)),
                ("on", Value::Bool(on)),
            ]),
        ),
    }
}

/// The items of one wake. `frames`: the frame times so far, for the outcomes.
fn commands(g: &mut Gen, frames: &[u64], generations: &mut [u64; PLAYS]) -> Vec<Command> {
    let mut list = Vec::new();
    for _ in 0..g.below(5) {
        let o = g.below(OUTPUTS as u64) as usize;
        let slot = g.below(2) as usize;
        let pick = g.below(100);
        list.push(match pick {
            0..=3 => Command::Output(Event::Attached(o, g.of(&[0, 25, 50, 59]) * MS)),
            4..=5 => Command::Output(Event::Removed(o)),
            6..=7 => Command::Output(Event::Silent(o)),
            8..=39 => {
                // The outcome of a frame: most times of the last one, some times of an older one.
                let back = if g.below(4) == 0 {
                    g.below(4) as usize
                } else {
                    0
                };
                let Some(&frame) = frames.iter().rev().nth(back) else {
                    continue;
                };
                let result = match g.below(10) {
                    0..=5 => Outcome::Accepted(frame + g.below(6) * MS),
                    6..=7 => Outcome::Dropped,
                    _ => Outcome::Failed,
                };
                Command::Output(Event::Outcome(o, frame, result))
            }
            40..=51 => {
                generations[slot] += 1;
                Command::Start(slot, generations[slot], g.coin(), g.below(6) > 0)
            }
            52..=54 => Command::Keep(slot, generations[slot]),
            // One release in ten has an old generation: it changes nothing.
            55..=64 => Command::Release(
                slot,
                generations[slot].saturating_sub(u64::from(g.below(10) == 0)),
            ),
            65..=66 => Command::ReleaseAll,
            67..=73 => Command::Grab(slot, Change::Start),
            74..=75 => Command::Grab(slot, g.of(&[Change::Offers, Change::Keep])),
            76..=81 => Command::Grab(slot, Change::Free),
            82..=87 => Command::Set(slot, 1 + g.byte() % 255),
            88..=92 => Command::ReleaseChannel(slot),
            93 => Command::ReleaseChannels,
            94..=96 => Command::Blackout(slot, true),
            _ => Command::Blackout(slot, false),
        });
    }
    list
}

fn machine() -> Machine {
    let sizes = Sizes {
        plays: PLAYS,
        grabs: GRABS,
        grab: 1,
        connections: CONNECTIONS,
        ids: 1,
        outputs: OUTPUTS,
        tree: Tree::one(1),
    };
    let patch: String = (0..PLAYS + GRABS)
        .map(|k| format!("(channel {k} 0 0) (field {k} byte {k} jumps latest (follows 0 1))"))
        .collect();
    let engine = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text("today", sizes, SPACE as u32, &patch, &engine);
    Machine::start(program::load(&sexp::parse(&text).unwrap()[0]).unwrap(), 8)
}

/// The sum of a count of K7 over the three blocks that have a source with a release.
fn count(m: &Machine, cell: &str) -> Vec<u64> {
    let mut sum = vec![0; OUTPUTS];
    for block in ["sources", "raw", "desk"] {
        let numbers = match &m.cells[&(block.to_string(), cell.to_string())] {
            Value::Arr(parts) => parts.clone(),
            one => vec![one.clone()],
        };
        for (sum, number) in sum.iter_mut().zip(numbers) {
            let Value::Int(n) = number else {
                panic!("{cell} is no number")
            };
            *sum += n as u64;
        }
    }
    sum
}

/// One generated run: (frames, frames that showed a source after its release, lingers,
/// excused obligations).
fn run(seed: u64, wakes: usize) -> (u64, u64, u64, u64) {
    let mut g = Gen(seed);
    let (mut m, mut model) = (machine(), Model::default());
    let (mut t, mut frames, mut generations) = (0, Vec::new(), [0; PLAYS]);
    for wake in 0..wakes {
        t += (1 + g.below(40)) * MS;
        let mut list = commands(&mut g, &frames, &mut generations);
        if wake == 0 {
            // The witness, and most times an output with a stay time of 50 ms.
            list.insert(0, Command::Start(WITNESS, 1, false, true));
            if g.below(10) < 7 {
                list.insert(0, Command::Output(Event::Attached(0, 50 * MS)));
            }
        }
        let entries = list.iter().map(|&command| {
            let (port, value) = item(command);
            Entry::Item {
                stamp: i128::from(t),
                port: port.into(),
                value,
                owes: None,
            }
        });
        let frame = m.wake(i128::from(t), vec![(3, entries.collect())]).unwrap();
        assert_eq!(
            m.counts.get("refused-item"),
            None,
            "seed {seed}, wake {wake}"
        );
        for &command in &list {
            model.apply(command, t);
        }
        let law = model.frame(t);
        assert_eq!(
            frame[..SPACE],
            law[..],
            "seed {seed}, wake {wake} at {} ms, after {list:?}: the first row is the frame of the machine, the second row is the frame of the law",
            t / MS
        );
        frames.push(t);
    }
    assert_eq!(
        count(&m, "lingers")[0],
        model.lingers,
        "seed {seed}: lingers"
    );
    assert_eq!(count(&m, "excused"), model.excused, "seed {seed}: excused");
    let excused = model.excused.iter().sum();
    (wakes as u64, model.lingered, model.lingers, excused)
}

#[test]
fn each_press_stays_and_no_release_waits() {
    let cases: u64 = std::env::var("CASES").map_or(300, |n| n.parse().unwrap());
    let mut sum = (0, 0, 0, 0);
    for seed in 1..=cases {
        let one = run(seed, 60);
        sum = (sum.0 + one.0, sum.1 + one.1, sum.2 + one.2, sum.3 + one.3);
    }
    println!(
        "{} frames, {} sources in a frame after their release, {} lingers, {} excused obligations",
        sum.0, sum.1, sum.2, sum.3
    );
    // The inputs reach the law: sources linger, and outputs excuse.
    assert!(sum.1 * 20 > sum.0 && sum.2 * 20 > sum.0 && sum.3 * 50 > sum.0);
}
