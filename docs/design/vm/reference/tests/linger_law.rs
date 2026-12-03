//! L3 on generated inputs (`../semantics.md`, part L; `contract.md`, K7): each press stays
//! for the stay time of each attached output, and a release never waits.
//!
//! The check is from outside the program. `Model` reads the same items as the engine
//! program and no cell of it. For each press it keeps one obligation for each output, as K7
//! writes them. Then it states for each frame which sources sound. The frame of the machine
//! must be that frame, byte by byte and tag by tag. The two counts of K7 must be equal too.
//!
//! The model keeps the press of a source until a new press of that source: it has no rule
//! for when a press can be forgotten. An item has its own stamp, at or before the frame
//! time of its wake: an output that goes is settled at the stamp of its item (round 6, B08).

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, OutputTimes};
use vm_reference::mix::Tag;
use vm_reference::output_reports::{OutputLane, OutputReport, Taken};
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
    Failed(u64),
    /// No node lists the universe: nothing was sent.
    Nobody,
}
/// A frame that an output served: the run of the output, the number of the wake, and the
/// frame time.
#[derive(Clone, Copy, Debug)]
struct Served {
    offered: [bool; PLAYS],
    run: u64,
    number: u64,
    time: u64,
    t4: u64,
}
#[derive(Clone, Copy, Debug)]
enum Event {
    /// The output, its stay time, and the number of the run that starts.
    Attached(usize, u64, u64),
    Removed(usize),
    Silent {
        output: usize,
        run: u64,
        eligible: u64,
        through: u64,
    },
    Outcome(usize, Served, Outcome),
}
impl Event {
    fn silence_at(self, attached: &Attached, stamp: u64, pressed: u64) -> Option<u64> {
        let Self::Silent {
            output,
            run,
            eligible,
            through,
        } = self
        else {
            return None;
        };
        if pressed > eligible || attached[output].map(|(_, run)| run) != Some(run) {
            return None;
        }
        Some(if pressed <= stamp {
            stamp
        } else {
            pressed + (through - eligible)
        })
    }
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
    /// The number of the wake that took the press. Its frame carries the press, and each
    /// later frame while the source sounds.
    from: u64,
    obs: [Ob; OUTPUTS],
}
/// The stay time and the run of each output that has a device.
type Attached = [Option<(u64, u64)>; OUTPUTS];
impl Duty {
    fn new(attached: &Attached, from: u64, pressed: u64) -> Duty {
        let obs = attached.map(|link| if link.is_some() { Ob::Owed } else { Ob::None });
        Duty { from, obs, pressed }
    }
    /// The press still needs the output `o` at the time `t`: `Owed`, or `Carried` and
    /// not `Met`.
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
    fn excuse(&mut self, o: usize, time: u64) -> bool {
        let lost = self.open(o, time);
        if self.obs[o] != Ob::None {
            self.obs[o] = Ob::Excused;
        }
        lost
    }
    /// One item of an output with the stamp `t`: the time of its event. True: it excused
    /// an obligation that was open: a tap that the output did not get.
    fn event(&mut self, attached: &Attached, e: Event, t: u64) -> bool {
        match e {
            Event::Silent { output, .. } => e
                .silence_at(attached, t, self.pressed)
                .is_some_and(|time| self.excuse(output, time)),
            // An outcome of another run of the output is of another device.
            Event::Outcome(o, served, _) if attached[o].map(|link| link.1) != Some(served.run) => {
                false
            }
            Event::Attached(o, ..) | Event::Removed(o) => self.excuse(o, t),
            // K7: a frame with the press that fails before the obligation is met excuses it.
            // The same when nobody listens: no device got that frame.
            Event::Outcome(o, served, Outcome::Failed(_) | Outcome::Nobody)
                if served.number >= self.from
                    && matches!(self.obs[o], Ob::Carried(until) if served.time < until) =>
            {
                self.obs[o] = Ob::Excused;
                true
            }
            Event::Outcome(o, served, result)
                if self.obs[o] == Ob::Owed && served.number >= self.from =>
            {
                match result {
                    Outcome::Dropped => false,
                    Outcome::Failed(_) | Outcome::Nobody => {
                        self.obs[o] = Ob::Excused;
                        true
                    }
                    Outcome::Accepted(w) => {
                        self.obs[o] = Ob::Carried(w + attached[o].map_or(0, |link| link.0));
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
    end_pending: bool,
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
    /// The number of the wake that runs.
    wake: u64,
    /// Time of the last item that took effect. A frame without an item leaves it alone.
    now: u64,
    attached: Attached,
    plays: [Option<Play>; PLAYS],
    grabs: [Option<Source>; GRABS],
    holds: [Option<Source>; HOLDS],
    /// The Blackout hold of each connection. `gone`: it was released and lingers.
    holders: [Option<Source>; CONNECTIONS],
    lingers: u64,
    excused: [u64; OUTPUTS],
    /// Frames that showed a source after its release, for the report of the test.
    lingered: u64,
    /// Taps that an output lost at the stamp of its item, and that the frame time of the
    /// wake does not show as lost: the time of the obligation is between the two.
    by_stamp: u64,
    /// Plays that reached their end and lingered.
    ended: u64,
}

/// A release in a wake with the frame time `t`. The source lingers when an output still
/// needs its press at that time: the frame shows it.
fn let_go(place: &mut Option<Source>, t: u64, lingers: &mut u64) {
    let Some(source) = place else { return };
    if !source.gone {
        source.gone = true;
        *lingers += u64::from(!source.duty.done(t));
    }
}
/// A frame of the time `t` shows the source: before its release, and after it as long as an
/// output needs the press.
fn shown(source: &Source, t: u64) -> bool {
    !(source.gone && source.duty.done(t))
}

impl Model {
    fn press(&self, byte: u8, stamp: u64) -> Source {
        Source {
            duty: Duty::new(&self.attached, self.wake, stamp),
            gone: false,
            byte,
        }
    }
    /// A play that reached its end at the time `now` is released. It lingers when an output
    /// needs its press at the time of its end. The end is in the millisecond before
    /// `from + END`: so it is before the time of a `Carried` obligation exactly when that
    /// time is `from + END` or later.
    fn ends(&mut self, now: u64) {
        for play in self.plays.iter_mut().flatten() {
            let ended = play.once && !play.kept && !play.source.gone;
            if ended && now.saturating_sub(play.from) >= END {
                play.source.gone = true;
                let end = play.from + END;
                let open = |ob: &Ob| match ob {
                    Ob::Owed => false,
                    Ob::Carried(until) => end <= *until,
                    Ob::None | Ob::Excused => false,
                };
                let lingers = u64::from(play.source.duty.obs.iter().any(open));
                play.end_pending = lingers == 0 && play.source.duty.obs.contains(&Ob::Owed);
                self.lingers += lingers;
                self.ended += lingers;
            }
        }
    }
    /// One item with its original stamp, in a wake with the frame time `t`.
    fn apply(&mut self, command: Command, stamp: u64, turn: u64, t: u64) {
        let now = self.now.max(turn);
        self.now = now;
        self.ends(now);
        match command {
            Command::Output(e) => {
                let o = match e {
                    Event::Attached(o, stay, run) => {
                        self.attached[o] = Some((stay, run));
                        o
                    }
                    Event::Removed(o) => {
                        self.attached[o] = None;
                        o
                    }
                    Event::Silent { output, .. } | Event::Outcome(output, ..) => output,
                };
                let attached = self.attached;
                // A receipt can arrive after an empty wake showed the end. Use the
                // fixture's known end (not the frame of this wake). No VM cell is read.
                for p in self.plays.iter_mut().flatten().filter(|p| p.end_pending) {
                    let end = p.from + END;
                    if p.source.duty.obs[o] != Ob::Owed {
                        continue;
                    }
                    let proves = match e {
                        Event::Silent { .. } => e
                            .silence_at(&attached, stamp, p.source.duty.pressed)
                            .is_some_and(|time| time >= end),
                        Event::Outcome(_, f, _) if attached[o].map(|v| v.1) != Some(f.run) => false,
                        Event::Outcome(_, f, Outcome::Accepted(w))
                            if f.number >= p.source.duty.from =>
                        {
                            w + attached[o].unwrap().0 >= end
                        }
                        _ => stamp >= end,
                    };
                    if proves {
                        p.end_pending = false;
                        self.lingers += 1;
                        self.ended += 1;
                    }
                }
                let plays = self.plays.iter_mut().flatten().map(|p| &mut p.source);
                let rest = self
                    .grabs
                    .iter_mut()
                    .chain(&mut self.holds)
                    .chain(&mut self.holders);
                for source in plays.chain(rest.flatten()) {
                    let goes = matches!(e, Event::Attached(..) | Event::Removed(_));
                    self.by_stamp +=
                        u64::from(goes && source.duty.open(o, stamp) && !source.duty.open(o, t));
                    self.excused[o] += u64::from(source.duty.event(&attached, e, stamp));
                }
            }
            Command::Start(slot, generation, once, lit) => {
                self.plays[slot] = Some(Play {
                    generation,
                    end_pending: false,
                    from: t,
                    once,
                    lit,
                    kept: false,
                    manual: slot != WITNESS,
                    // A look with no word owes nothing: a hold of its pad gives no light
                    // (round 6, B01).
                    source: if lit {
                        self.press(255, now)
                    } else {
                        Source {
                            duty: Duty::new(&[None; OUTPUTS], self.wake, now),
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
            Command::Grab(entry, Change::Start) => self.grabs[entry] = Some(self.press(255, now)),
            Command::Grab(_, Change::Offers | Change::Keep) => {}
            Command::Grab(entry, Change::Free) => {
                let_go(&mut self.grabs[entry], t, &mut self.lingers)
            }
            Command::Set(channel, byte) => self.holds[channel] = Some(self.press(byte, now)),
            Command::ReleaseChannel(channel) => {
                let_go(&mut self.holds[channel], t, &mut self.lingers)
            }
            Command::ReleaseChannels => {
                for hold in &mut self.holds {
                    let_go(hold, t, &mut self.lingers);
                }
            }
            Command::Blackout(connection, true) => {
                self.holders[connection] = Some(self.press(0, now))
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
        play.source.gone = true;
        self.lingers += u64::from(!play.source.duty.done(t));
    }
    /// The frame for the time `t`, by the law: a source sounds from its press to its
    /// release, and after its release as long as an output needs the press.
    fn frame(&mut self, t: u64) -> Vec<(u8, Tag)> {
        let mut at = self.clone();
        at.ends(t);
        let seen = |s: Option<Source>| s.filter(|s| shown(s, t));
        at.plays = at.plays.map(|p| p.filter(|p| shown(&p.source, t)));
        (at.grabs, at.holds, at.holders) =
            (at.grabs.map(seen), at.holds.map(seen), at.holders.map(seen));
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
        Command::Output(Event::Attached(o, stay, run)) => out(
            "attached",
            rec(&[
                ("output", output(o)),
                ("stay", int(stay)),
                ("run", int(run)),
            ]),
        ),
        Command::Output(Event::Removed(o)) => out("removed", output(o)),
        Command::Output(Event::Silent {
            output: o,
            run,
            eligible,
            through,
        }) => out(
            "silent",
            rec(&[
                ("output", output(o)),
                ("run", int(run)),
                ("eligible", int(eligible)),
                ("through", int(through)),
            ]),
        ),
        Command::Output(Event::Outcome(o, served, result)) => {
            let result = match result {
                Outcome::Accepted(w) => tagged("accepted", int(w)),
                Outcome::Dropped => tagged("dropped", rec(&[])),
                Outcome::Failed(_) => tagged("failed", rec(&[])),
                Outcome::Nobody => tagged("nobody-listens", rec(&[])),
            };
            out(
                "outcome",
                rec(&[
                    ("output", output(o)),
                    ("run", int(served.run)),
                    ("number", int(served.number)),
                    ("frame", int(served.time)),
                    ("t4", int(served.t4)),
                    ("result", result),
                    (
                        "offered",
                        Value::Arr(served.offered.into_iter().map(Value::Bool).collect()),
                    ),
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
                ("number", int(slot as u64)),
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

fn entry(stamp: u64, command: Command) -> Entry {
    let (port, value) = item(command);
    Entry::Item {
        stamp: i128::from(stamp),
        port: port.into(),
        value,
        owes: None,
    }
}

/// What the outputs of the test rig do, outside the engine. An output with a device serves
/// most frames: for each frame that it served it gives one result, and a later wake takes it.
#[derive(Default)]
struct Rig {
    /// The run of each output that has a device, and the last run number that it used.
    live: [Option<u64>; OUTPUTS],
    runs: [u64; OUTPUTS],
    lane: [OutputLane<Event>; OUTPUTS],
    last: [u64; OUTPUTS],
}
impl Rig {
    fn attach(&mut self, o: usize, stay: u64) -> Command {
        assert!(self.lane[o].is_idle() && self.live[o].is_none());
        self.runs[o] += 1;
        self.live[o] = Some(self.runs[o]);
        Command::Output(Event::Attached(o, stay, self.runs[o]))
    }
    fn serve(&mut self, g: &mut Gen, wake: usize, time: u64, offered: [bool; PLAYS]) {
        for o in 0..OUTPUTS {
            let Some(run) = self.live[o] else { continue };
            if g.below(5) == 0 {
                continue;
            }
            let lane = &mut self.lane[o];
            let t4 = (time + g.below(6) * MS).max(self.last[o]);
            // Output 0 uses a serial writer. Its writes can finish after `take` returns.
            let done = if o == 0 { t4 + 4 * MS } else { t4 };
            let result = match g.below(10) {
                0..=5 => Outcome::Accepted(done),
                6..=7 => Outcome::Dropped,
                8 => Outcome::Failed(done),
                _ => Outcome::Nobody,
            };
            let served = Served {
                offered,
                run,
                number: wake as u64 + 1,
                time,
                t4,
            };
            let accepted = match result {
                Outcome::Accepted(w) => Some(w),
                _ => None,
            };
            let produced = match result {
                Outcome::Accepted(w) | Outcome::Failed(w) => w,
                _ => t4,
            };
            if lane.offer_frame(|| Taken {
                stamp: t4,
                produced,
                accepted,
                result: Event::Outcome(o, served, result),
            }) {
                self.last[o] = t4;
            }
        }
    }
}

#[test]
fn no_box_skips_and_counts_without_reusing_an_unreported_frame() {
    let mut lane = OutputLane::default();
    assert!(lane.open(0, 1, 0, 1));
    lane.publish(0, |e| matches!(e, OutputReport::Attached { .. }));
    for number in 1..=4 {
        assert!(lane.offer_frame(|| Taken {
            stamp: number + 2,
            produced: number + 2,
            accepted: None,
            result: number,
        }));
    }
    lane.publish(2, |_| panic!("reported before t4"));
    lane.publish(11, |_| false);
    lane.observe_silence(11);
    assert_eq!(lane.delay_report().skipped_frames, 0);
    assert!(!lane.offer_frame(|| panic!("a full lane must skip before take")));
    assert_eq!(lane.delay_report().skipped_frames, 1);
    lane.finish(11);
    let mut records = vec![];
    lane.publish(11, |e| {
        records.push((
            e.stamp(),
            match *e {
                OutputReport::Frame { result, .. } => ("frame", result),
                OutputReport::Silent { .. } => ("silence", 0),
                OutputReport::Removed { .. } => ("end", 0),
                _ => panic!(),
            },
        ));
        true
    });
    assert_eq!(
        records,
        [
            (3, ("frame", 1)),
            (4, ("frame", 2)),
            (5, ("frame", 3)),
            (6, ("frame", 4)),
            (11, ("silence", 0)),
            (11, ("end", 0)),
        ]
    );
    assert!(lane.is_idle());
}

/// The items of one wake: the commands of the desk and the changes of the outputs, and
/// between them the results that this wake takes.
fn commands(
    g: &mut Gen,
    rig: &mut Rig,
    before: u64,
    time: u64,
    generations: &mut [u64; PLAYS],
) -> Vec<Command> {
    let mut list = Vec::new();
    let mut changed = [false; OUTPUTS];
    for _ in 0..g.below(5) {
        let o = g.below(OUTPUTS as u64) as usize;
        let slot = g.below(2) as usize;
        let pick = g.below(72);
        if pick <= 7 {
            if changed[o] {
                continue;
            }
            changed[o] = true;
        }
        list.push(match pick {
            0..=3 if rig.lane[o].is_idle() => rig.attach(o, g.of(&[0, 25, 50, 59]) * MS),
            0..=3 => continue,
            4..=5 => {
                if rig.live[o].take().is_some() {
                    let stamp = (before + g.below((time - before) / MS + 1) * MS).max(rig.last[o]);
                    rig.last[o] = stamp;
                    rig.lane[o].finish(stamp);
                }
                continue;
            }
            6..=7 if rig.lane[o].pending_count() == 0 && rig.live[o].is_some() => {
                Command::Output(Event::Silent {
                    output: o,
                    run: rig.runs[o],
                    eligible: 0,
                    through: 0,
                })
            }
            6..=7 => continue,
            // No command.
            8..=11 => continue,
            12..=23 => {
                generations[slot] += 1;
                Command::Start(slot, generations[slot], g.coin(), g.below(6) > 0)
            }
            24..=26 => Command::Keep(slot, generations[slot]),
            // One release in ten has an old generation: it changes nothing.
            27..=36 => Command::Release(
                slot,
                generations[slot].saturating_sub(u64::from(g.below(10) == 0)),
            ),
            37..=38 => Command::ReleaseAll,
            39..=45 => Command::Grab(slot, Change::Start),
            46..=47 => Command::Grab(slot, g.of(&[Change::Offers, Change::Keep])),
            48..=53 => Command::Grab(slot, Change::Free),
            54..=59 => Command::Set(slot, 1 + g.byte() % 255),
            60..=64 => Command::ReleaseChannel(slot),
            65 => Command::ReleaseChannels,
            66..=68 => Command::Blackout(slot, true),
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
fn count(m: &Machine, name: &str) -> Vec<u64> {
    if name == "lingers" {
        return vec![m.counted(name, None)];
    }
    (0..OUTPUTS)
        .map(|o| m.counted(name, Some(o as u64)))
        .collect()
}

/// One generated run: frames, sources in a frame after their release, lingers, excused
/// obligations, taps lost by the stamp only, plays that ended and lingered.
fn run(seed: u64, wakes: usize) -> [u64; 6] {
    let mut g = Gen(seed);
    let (mut m, mut model) = (machine(), Model::default());
    let (mut t, mut rig, mut generations) = (0, Rig::default(), [0; PLAYS]);
    let mut report_turn = [0; OUTPUTS];
    for wake in 0..wakes {
        let before = t;
        // One wake in 8 has the frame time of the wake before it.
        t += if g.below(8) == 0 {
            0
        } else {
            (1 + g.below(40)) * MS
        };
        let mut list = commands(&mut g, &mut rig, before, t, &mut generations);
        if wake == 0 {
            // The witness, and most times an output with a stay time of 50 ms.
            list.insert(0, Command::Start(WITNESS, 1, false, true));
            if g.below(10) < 7 && rig.lane[0].is_idle() && rig.live[0].is_none() {
                list.insert(0, rig.attach(0, 50 * MS));
            }
        }
        // One wake in two: each item has its own stamp, from the frame time of the wake
        // before to the frame time of this wake, in the order of the queue.
        let mut stamps = vec![t; list.len()];
        if g.coin() {
            stamps = stamps
                .iter()
                .map(|_| before + g.below((t - before) / MS + 1) * MS)
                .collect();
            stamps.sort_unstable();
        }
        let report = vm_reference::machine::REPORTS;
        let mut turns = Vec::new();
        let mut commands = Vec::new();
        for (command, stamp) in list.into_iter().zip(stamps) {
            match command {
                Command::Output(Event::Attached(o, stay, run)) => {
                    let stamp = stamp.max(rig.last[o]);
                    rig.last[o] = stamp;
                    assert!(rig.lane[o].open(stamp, run, stay, MS));
                }
                Command::Output(Event::Silent { output: o, .. }) => {
                    let stamp = stamp.max(rig.last[o]);
                    rig.last[o] = stamp;
                    rig.lane[o].observe_silence(stamp);
                }
                _ => {
                    commands.push(entry(stamp, command));
                    turns.push((stamp, 3, stamp, command));
                }
            }
        }
        for (o, lane) in rig.lane.iter_mut().enumerate() {
            lane.publish(t, |record| {
                let event = match *record {
                    OutputReport::Attached { run, stay, .. } => Event::Attached(o, stay, run),
                    OutputReport::Silent {
                        run,
                        eligible,
                        through,
                        ..
                    } => Event::Silent {
                        output: o,
                        run,
                        eligible,
                        through,
                    },
                    OutputReport::Removed { .. } => Event::Removed(o),
                    OutputReport::Frame { result, .. } => result,
                };
                let stamp = record.stamp();
                let command = Command::Output(event);
                if !m.publish_report(|| Entry::Told {
                    t1: None,
                    written: None,
                    output_times: Some(OutputTimes {
                        produced: i128::from(record.produced()),
                        published: Some(i128::from(t)),
                    }),
                    entry: Box::new(entry(stamp, command)),
                }) {
                    return false;
                }
                // Extended evidence settles each covered press when its threshold is known.
                // Each output keeps its own event order.
                let event_turn = match event {
                    Event::Silent {
                        eligible, through, ..
                    } if eligible > stamp => through,
                    _ => stamp,
                };
                report_turn[o] = report_turn[o].max(event_turn);
                turns.push((report_turn[o], report, stamp, command));
                true
            });
        }
        turns.sort_by_key(|&(turn, queue, _, _)| (turn, queue));
        let frame = m.wake(i128::from(t), vec![(3, commands)]).unwrap();
        assert_eq!(
            m.counts.get("refused-item"),
            None,
            "seed {seed}, wake {wake}"
        );
        model.wake = wake as u64 + 1;
        for &(turn, _, stamp, command) in &turns {
            model.apply(command, stamp, turn, t);
        }
        let law = model.frame(t);
        assert_eq!(
            frame[..SPACE],
            law[..],
            "seed {seed}, wake {wake} at {} ms, after {turns:?}: the first row is the frame of the machine, the second row is the frame of the law",
            t / MS
        );
        rig.serve(&mut g, wake, t, m.offered.as_slice().try_into().unwrap());
    }
    assert_eq!(
        count(&m, "lingers")[0],
        model.lingers,
        "seed {seed}: lingers"
    );
    assert_eq!(count(&m, "excused"), model.excused, "seed {seed}: excused");
    let excused = model.excused.iter().sum();
    [
        wakes as u64,
        model.lingered,
        model.lingers,
        excused,
        model.by_stamp,
        model.ended,
    ]
}

#[test]
fn each_press_stays_and_no_release_waits() {
    let cases: u64 = std::env::var("CASES").map_or(300, |n| n.parse().unwrap());
    let mut sum = [0; 6];
    for seed in 1..=cases {
        let one = run(seed, 60);
        sum = std::array::from_fn(|i| sum[i] + one[i]);
    }
    println!(
        "{} frames, {} sources in a frame after their release, {} lingers, {} excused obligations, {} of them lost by the stamp only, {} plays that ended and lingered",
        sum[0], sum[1], sum[2], sum[3], sum[4], sum[5]
    );
    // The inputs reach the law: sources linger, outputs excuse, an output goes between the
    // time of an obligation and the frame time, and a play lingers after its end.
    assert!(sum[1] * 20 > sum[0] && sum[2] * 20 > sum[0] && sum[3] * 50 > sum[0]);
    assert!(cases < 300 || (sum[4] >= 20 && sum[5] >= 20));
}

#[test]
fn silence_predating_a_carried_tap_or_from_its_previous_run_is_not_an_excuse() {
    let attached = [Some((50, 2)); OUTPUTS];
    for (stamp, eligible, run, obligation, excused, open) in [
        (367, 399, 2, Ob::Carried(451), false, true),
        (420, 420, 1, Ob::Carried(451), false, true),
        (420, 420, 2, Ob::Carried(451), true, false),
        (420, 470, 2, Ob::Carried(451), true, false),
        (451, 470, 2, Ob::Carried(451), false, false),
        (367, 399, 2, Ob::Owed, false, true),
        (367, 400, 2, Ob::Owed, true, false),
    ] {
        let mut duty = Duty::new(&attached, 9, 400);
        duty.obs[0] = obligation;
        let event = Event::Silent {
            output: 0,
            run,
            eligible,
            through: eligible + 11,
        };
        assert_eq!(duty.event(&attached, event, stamp), excused);
        assert_eq!(duty.open(0, 420), open);
    }
}
