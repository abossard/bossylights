//! Whole wakes of the engine program of today (`../engine/`, `src/today.rs`) against the
//! engine of today: `engine_core::update`, `engine_core::frame`, `Program::finished` and
//! `Program::sample`, with the steps of `crates/engine/src/tick.rs` (`run`, `settle`,
//! `stop`, `ended`, `frame`) between them. After each wake: the byte and the source tag of
//! each channel, and the state of each play slot. Evidence for #519, Phase 1, part 2A.

use engine_core as old;
use std::collections::BTreeMap;
use std::time::Duration;
use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine};
use vm_reference::mix::Tag;
use vm_reference::today::{Sizes, Tree};
use vm_reference::{program, sexp};

mod trees;
pub use trees::Gen;

pub const SPACE: u32 = 10;
pub const PLAYS: usize = 4;
pub const GRABS: usize = 3;
/// The start orders of two sides as a ranking: for each play, how many plays have a lower
/// order. The number itself is no output of the engine of today (`playback.rs`, `order`:
/// `serde(skip)`), and it depends on how many frames ran (round 4, B24).
fn ranked(slots: Vec<Option<(&'static str, u64, u64)>>) -> Vec<String> {
    slots
        .iter()
        .map(|slot| match slot {
            None => "none".to_string(),
            Some((state, order, number)) => {
                let lower = slots.iter().flatten().filter(|(_, o, _)| o < order).count();
                format!("{state}, place {lower}, look {number}")
            }
        })
        .collect()
}
/// The fields of a look, in the order of its words: (coarse, fine).
pub const FIELDS: [(u32, Option<u32>); 5] =
    [(0, None), (1, None), (2, Some(3)), (4, None), (6, Some(7))];

/// The sizes of the tree of a look in this test. The 5 fields are two targets: the fields
/// 0 to 2, and the fields 3 and 4.
const TREE: Tree = Tree {
    nodes: 5,
    items: 8,
    words: 32,
    targets: 2,
    size: 3,
};
/// For each target: its number of fields, and where its words start in a look of one step.
const TARGETS: [(usize, usize); 2] = [(3, 0), (2, 3)];

/// A look as the engine of today has it: the tree, and for each target and each node
/// nothing, or (index, count, words).
#[derive(Clone, Debug)]
pub struct Look {
    pub nodes: Vec<old::Node>,
    pub items: Vec<old::Item>,
    pub root: usize,
    pub words: Vec<Option<u16>>,
    pub bindings: [Vec<Option<(u16, u16, u32)>>; 2],
    pub usage: old::Use,
}

impl Look {
    fn program(&self) -> old::Program<'_> {
        old::Program {
            nodes: &self.nodes,
            items: &self.items,
            root: self.root,
            words: &self.words,
        }
    }
    fn once(&self) -> bool {
        self.usage.repeat == old::Repeat::Once
    }
}

#[derive(Clone, Debug)]
pub enum Cmd {
    Start {
        slot: usize,
        generation: u32,
        number: u16,
        rank: u8,
        when: u8,
        look: Look,
    },
    Plan {
        slot: usize,
        generation: u32,
        look: Look,
    },
    Keep {
        slot: usize,
        generation: u32,
    },
    Release {
        slot: usize,
        generation: u32,
    },
    ReleaseAll,
    Rules {
        stay: bool,
    },
    Grab {
        entry: usize,
        change: u8,
        words: Vec<Option<u16>>,
    },
    Set {
        channel: u32,
        byte: u8,
    },
    ReleaseChannel(u32),
    ReleaseChannels,
    Master(u8),
    Latch(bool),
    Hold {
        connection: usize,
        on: bool,
    },
    Tap,
    ReleaseTempo,
    Feed(u16),
}

#[derive(Clone, Copy, Debug)]
pub struct Config {
    rest: u8,
    dark: u8,
    fades: bool,
    highest: bool,
    master: bool,
    blackout: bool,
}

pub fn configs(g: &mut Gen) -> Vec<Config> {
    FIELDS
        .iter()
        .map(|_| Config {
            rest: g.byte(),
            dark: g.byte(),
            fades: g.coin(),
            highest: g.coin(),
            master: g.coin(),
            blackout: g.coin(),
        })
        .collect()
}

/// The words of a look for the 5 fields: the row of the first target, then of the second.
fn sample(look: &Look, fades: &[bool], at: old::Elapsed) -> Vec<Option<u16>> {
    let mut out = Vec::new();
    let mut first = 0;
    for ((size, _), bindings) in TARGETS.iter().zip(&look.bindings) {
        out.extend(trees::today_row(
            &look.program(),
            bindings,
            &fades[first..first + size],
            *size,
            look.usage,
            at,
        ));
        first += size;
    }
    out
}

/// The engine of today: the state of `engine-core` and what `tick.rs` keeps beside it.
pub struct Old {
    state: old::State,
    universes: Vec<old::Levels>,
    holds: Vec<old::ChannelSet>,
    grabs: Box<old::Grabs>,
    channels: Box<old::Channels>,
    configured: Vec<old::Configured>,
    followers: Vec<old::Field>,
    fields: Vec<old::Field>,
    fades: Vec<bool>,
    plans: Vec<Option<Look>>,
    frozen: Vec<Option<old::Elapsed>>,
    boxes: Vec<Option<Vec<Option<u16>>>>,
    latch: bool,
    holders: Vec<bool>,
}

fn channel(at: u32) -> old::Channel {
    old::ChannelNumbers {
        universe: 1,
        address: at as u16 + 1,
    }
    .check(old::Universes::new(old::MAX_UNIVERSES).unwrap())
    .unwrap()
}

impl Old {
    pub fn new(configs: &[Config]) -> Old {
        let mut channels = Box::new(old::Channels::NEW);
        let (mut configured, mut followers, mut fields) = (Vec::new(), Vec::new(), Vec::new());
        for (&(coarse, fine), c) in FIELDS.iter().zip(configs) {
            let mut flags = old::Flags::NONE;
            if c.fades {
                flags = flags.with(old::Flags::FADE);
            }
            if c.highest {
                flags = flags.with(old::Flags::HIGHEST);
            }
            if fine.is_some() {
                flags = flags.with(old::Flags::PAIR);
            }
            let mut follows = old::Follows::NONE;
            if c.master {
                follows = follows.with(old::Follows::MASTER);
            }
            if c.blackout {
                follows = follows.with(old::Follows::BLACKOUT);
            }
            for at in std::iter::once(coarse).chain(fine) {
                configured.push(old::Configured {
                    at,
                    rest: c.rest,
                    dark: c.dark,
                    flags,
                    follows,
                });
            }
            let field = match fine {
                Some(fine) => old::Field::Word(old::Pair { coarse, fine }),
                None => old::Field::Byte(coarse),
            };
            if c.master || c.blackout {
                followers.push(field);
            }
            fields.push(field);
        }
        configured.sort_by_key(|c| c.at);
        channels.configure(&[], &configured);
        Old {
            state: old::State::new(old::Priority::RealTime),
            universes: vec![old::Levels([0; old::ADDRESSES]); usize::from(old::MAX_UNIVERSES)],
            holds: vec![old::ChannelSet::NONE; usize::from(old::MAX_UNIVERSES)],
            grabs: Box::new(old::Grabs::NONE),
            channels,
            configured,
            followers,
            fields,
            fades: configs.iter().map(|c| c.fades).collect(),
            plans: vec![None; old::PLAYS],
            frozen: vec![None; old::PLAYS],
            boxes: vec![None; GRABS],
            latch: false,
            holders: vec![false; 2],
        }
    }

    fn apply(&mut self, command: old::EngineCommand) {
        self.state = old::update(
            self.state,
            &mut self.universes,
            &mut self.holds,
            &mut self.grabs,
            command,
        );
    }

    fn ended(&mut self, play: old::PlayId) {
        self.apply(old::EngineCommand::Release { play });
        self.plans[play.slot()] = None;
        self.frozen[play.slot()] = None;
    }

    fn stop(&mut self, id: old::PlayId) {
        let slot = id.slot();
        let Some(play) = self.state.play_at(slot).filter(|p| p.play == id) else {
            return;
        };
        if play.state == old::PlayState::Kept {
            return;
        }
        let at = self.state.elapsed_since(play.start);
        if play.state == old::PlayState::Playing
            && let Some(look) = &self.plans[slot]
            && sample(look, &self.fades, at).iter().any(Option::is_some)
        {
            self.frozen[slot] = Some(at);
            self.apply(old::EngineCommand::Keep { play: id });
        } else {
            self.ended(id);
        }
    }

    fn settle(&mut self, at: u64) {
        self.apply(old::EngineCommand::Settle {
            at: Duration::from_nanos(at),
        });
        for slot in 0..old::PLAYS {
            if let Some(play) = self.state.play_at(slot)
                && play.state == old::PlayState::Playing
                && let Some(look) = &self.plans[slot]
                && look.once()
                && look
                    .program()
                    .finished(self.state.elapsed_since(play.start), look.usage)
            {
                let stay = self.state.rules.other_end == old::OtherEnd::Stay;
                if play.rank != old::Rank::Manual && stay {
                    self.stop(play.play);
                } else {
                    self.ended(play.play);
                }
            }
        }
    }

    fn unplanned(&mut self) {
        for (entry, place) in self.boxes.iter_mut().enumerate() {
            if self
                .grabs
                .get(old::GrabEntry::new(entry).unwrap())
                .is_none()
            {
                *place = None;
            }
        }
        for slot in 0..old::PLAYS {
            if !self.state.has_play(slot) {
                self.plans[slot] = None;
                self.frozen[slot] = None;
            }
        }
    }

    fn command(&mut self, command: &Cmd) {
        use old::EngineCommand as E;
        let id = |slot: usize, generation: u32| old::PlayId::new(slot, generation).unwrap();
        match command.clone() {
            Cmd::Plan {
                slot,
                generation,
                look,
            } => {
                // `tick.rs`, `swap`, `Brings::Plan`: the plan of a kept play stays.
                if self.state.takes_plan(id(slot, generation)) {
                    self.plans[slot] = Some(look);
                }
            }
            Cmd::Start {
                slot,
                generation,
                number,
                rank,
                when,
                look,
            } => {
                let play = id(slot, generation);
                self.apply(E::Start {
                    play,
                    look: number,
                    rank: [old::Rank::Autopilot, old::Rank::Show, old::Rank::Manual]
                        [usize::from(rank)],
                    when: [old::When::Now, old::When::Beat, old::When::Bar][usize::from(when)],
                });
                if self.state.takes_plan(play) {
                    self.plans[slot] = Some(look);
                    self.frozen[slot] = None;
                }
            }
            Cmd::Keep { slot, generation } => self.stop(id(slot, generation)),
            Cmd::Release { slot, generation } => {
                // `tick.rs`, `swap`, drops the plan of the slot also when the release names
                // another generation: the newer play stays and gives no light. That is
                // reported as a defect of the engine of today. Here the plan goes only
                // with its own play (`STALE=1`: as `tick.rs` has it).
                let own = self
                    .state
                    .play_at(slot)
                    .is_some_and(|p| p.play == id(slot, generation));
                self.apply(E::Release {
                    play: id(slot, generation),
                });
                if own || std::env::var("STALE").is_ok() {
                    self.plans[slot] = None;
                    self.frozen[slot] = None;
                }
            }
            Cmd::ReleaseAll => {
                self.apply(E::ReleaseAll);
                self.unplanned();
            }
            Cmd::Rules { stay } => {
                let other_end = if stay {
                    old::OtherEnd::Stay
                } else {
                    old::OtherEnd::Reveal
                };
                let rules = old::MixRules {
                    other_end,
                    ..self.state.rules
                };
                self.apply(E::Rules { rules });
                self.unplanned();
            }
            Cmd::Grab {
                entry,
                change,
                words,
            } => {
                let at = old::GrabEntry::new(entry).unwrap();
                let change = [
                    old::GrabChange::Start,
                    old::GrabChange::Offers,
                    old::GrabChange::Keep,
                    old::GrabChange::Free,
                ][usize::from(change)];
                self.apply(E::Grab { entry: at, change });
                if self.grabs.get(at).is_none() {
                    self.boxes[entry] = None;
                } else if matches!(change, old::GrabChange::Start | old::GrabChange::Offers) {
                    self.boxes[entry] = Some(words);
                }
            }
            Cmd::Set { channel: at, byte } => self.apply(E::SetChannel {
                channel: channel(at),
                value: byte,
            }),
            Cmd::ReleaseChannel(at) => self.apply(E::ReleaseChannel {
                channel: channel(at),
            }),
            Cmd::ReleaseChannels => self.apply(E::ReleaseChannels),
            Cmd::Master(level) => self.apply(E::Master { level }),
            Cmd::Latch(on) => {
                self.latch = on;
                self.blackout();
            }
            Cmd::Hold { connection, on } => {
                self.holders[connection] = on;
                self.blackout();
            }
            Cmd::Tap => self.apply(E::Tap),
            Cmd::ReleaseTempo => self.apply(E::ReleaseTempo),
            Cmd::Feed(bpm) => self.apply(E::Feed {
                bpm: old::Bpm::new(bpm).unwrap(),
            }),
        }
    }

    fn blackout(&mut self) {
        let hold = old::BlackoutHold {
            latched: self.latch,
            holders: self.holders.iter().filter(|h| **h).count() as _,
        };
        self.apply(old::EngineCommand::Blackout { hold });
    }

    /// One wake of `tick.rs`: the tick, each command after the Clock settled to its stamp,
    /// the settle to the frame time, the frame.
    pub fn wake(&mut self, now: u64, commands: &[(u32, u64, Cmd)]) -> Vec<(u8, Tag)> {
        self.apply(old::EngineCommand::Tick {
            now: Duration::from_nanos(now),
        });
        for (_, stamp, command) in commands {
            self.settle(*stamp);
            self.command(command);
        }
        self.settle(now);
        let Old {
            state,
            grabs,
            universes,
            holds,
            configured,
            followers,
            channels,
            plans,
            frozen,
            boxes,
            fields,
            fades,
            ..
        } = self;
        old::frame(
            state,
            grabs,
            (universes, holds),
            (configured, followers),
            channels,
            |offers| {
                for play in state.sounding_plays() {
                    let slot = play.play.slot();
                    let at = match play.state {
                        old::PlayState::Kept => frozen[slot],
                        old::PlayState::Playing => Some(state.elapsed_since(play.start)),
                        old::PlayState::Waiting { .. } => None,
                    };
                    if let (Some(at), Some(look)) = (at, &plans[slot]) {
                        for (field, word) in fields.iter().zip(sample(look, fades, at)) {
                            if let Some(word) = word {
                                offers.play(slot, *field, word);
                            }
                        }
                    }
                }
                for (entry, words) in boxes.iter().enumerate() {
                    if let Some(words) = words {
                        for (field, word) in fields.iter().zip(words) {
                            if let Some(word) = word {
                                offers.grab(old::GrabEntry::new(entry).unwrap(), *field, *word);
                            }
                        }
                    }
                }
            },
        );
        (0..SPACE)
            .map(|at| {
                let tag = channels.source(channel(at));
                let tag = if tag == old::SourceTag::REST {
                    Tag::Rest
                } else if tag == old::SourceTag::RAW {
                    Tag::Raw
                } else {
                    let entry = tag.entry().unwrap() as usize;
                    Tag::Source(if entry < old::PLAYS {
                        entry
                    } else {
                        PLAYS + entry - old::PLAYS
                    } as u32)
                };
                (channels.values()[0].0[at as usize], tag)
            })
            .collect()
    }

    /// Each play slot: its state, the place of its start order among the plays, and the
    /// number of its saved look.
    pub fn slots(&self) -> Vec<String> {
        ranked(
            (0..PLAYS)
                .map(|slot| {
                    self.state.play_at(slot).map(|p| {
                        let state = match p.state {
                            old::PlayState::Waiting { .. } => "waiting",
                            old::PlayState::Playing => "playing",
                            old::PlayState::Kept => "kept",
                        };
                        (state, p.order, u64::from(p.look))
                    })
                })
                .collect(),
        )
    }
}

// The values of the items of the engine program.
fn int(n: impl Into<i128>) -> Value {
    Value::Int(n.into())
}
fn rec(fields: &[(&str, Value)]) -> Value {
    Value::Rec(
        fields
            .iter()
            .map(|(n, v)| (n.to_string(), v.clone()))
            .collect(),
    )
}
fn tagged(tag: &str, value: Value) -> Value {
    Value::Variant(tag.into(), Box::new(value))
}
fn words(words: &[Option<u16>]) -> Value {
    Value::Arr(
        words
            .iter()
            .enumerate()
            .map(|(k, w)| match w {
                Some(w) => tagged("word", rec(&[("field", int(k as u64)), ("value", int(*w))])),
                None => tagged("gap", rec(&[])),
            })
            .chain(std::iter::repeat_n(
                tagged("gap", rec(&[])),
                TREE.targets * TREE.size - words.len(),
            ))
            .collect(),
    )
}

fn look_value(look: &Look) -> Value {
    let mut first = 0;
    let targets = TARGETS
        .iter()
        .zip(&look.bindings)
        .map(|((size, _), bindings)| {
            // A place names its field only when a node that the root reaches can give it a
            // word: a look does not depend on a field that it never sets (round 5, B04).
            let (nodes, items) = (&look.nodes, &look.items);
            let used = trees::used(nodes, items, look.root, &look.words, bindings, *size);
            first += size;
            let fields: Vec<Option<u64>> = (0..TREE.size)
                .map(|place| {
                    (place < *size && used[place]).then_some((first - size + place) as u64)
                })
                .collect();
            trees::target_value(bindings, *size, &fields)
        })
        .collect();
    rec(&[
        (
            "tree",
            trees::tree_value(&look.nodes, &look.items, look.root, &look.words),
        ),
        ("use", trees::use_value(look.usage)),
        ("targets", Value::Arr(targets)),
    ])
}

/// The item of the engine program for a command of today.
pub fn item(command: &Cmd) -> (&'static str, Value) {
    let id = |slot: usize, generation: u32| {
        rec(&[("slot", int(slot as u64)), ("generation", int(generation))])
    };
    match command.clone() {
        Cmd::Start {
            slot,
            generation,
            number,
            rank,
            when,
            look,
        } => (
            "start",
            rec(&[
                ("slot", int(slot as u64)),
                ("generation", int(generation)),
                ("number", int(number)),
                ("rank", int(rank)),
                ("when", int(when)),
                ("look", look_value(&look)),
            ]),
        ),
        Cmd::Plan {
            slot,
            generation,
            look,
        } => (
            "plan",
            rec(&[
                ("slot", int(slot as u64)),
                ("generation", int(generation)),
                ("look", look_value(&look)),
            ]),
        ),
        Cmd::Keep { slot, generation } => ("keep", id(slot, generation)),
        Cmd::Release { slot, generation } => ("release", id(slot, generation)),
        Cmd::ReleaseAll => ("release-all", rec(&[])),
        Cmd::Rules { stay } => ("rules", rec(&[("stay", Value::Bool(stay))])),
        Cmd::Grab {
            entry,
            change,
            words: w,
        } => {
            let change = match change {
                0 => tagged("start", words(&w)),
                1 => tagged("offers", words(&w)),
                2 => tagged("keep", rec(&[])),
                _ => tagged("free", rec(&[])),
            };
            (
                "grab",
                rec(&[("entry", int(entry as u64)), ("change", change)]),
            )
        }
        Cmd::Set { channel, byte } => (
            "set-channel",
            rec(&[("channel", int(channel)), ("byte", int(byte))]),
        ),
        Cmd::ReleaseChannel(at) => ("release-channel", int(at)),
        Cmd::ReleaseChannels => ("release-channels", rec(&[])),
        Cmd::Master(level) => ("master", int(level)),
        Cmd::Latch(on) => ("blackout-latch", Value::Bool(on)),
        Cmd::Hold { connection, on } => (
            "blackout",
            rec(&[
                ("connection", int(connection as u64)),
                ("on", Value::Bool(on)),
            ]),
        ),
        Cmd::Tap => ("tap", rec(&[])),
        Cmd::ReleaseTempo => ("release-tempo", rec(&[])),
        Cmd::Feed(bpm) => ("feed", int(bpm)),
    }
}

/// The engine program of today for the patch of the test.
pub fn machine(configs: &[Config]) -> Machine {
    Machine::start(program_of(configs, false, 0), 8)
}

/// The sizes of the base test.
pub const SIZES: Sizes = Sizes {
    plays: PLAYS,
    grabs: GRABS,
    grab: 6,
    connections: 2,
    ids: 1,
    outputs: 2,
    tree: TREE,
};

/// The engine program for these fields and these rules.
pub fn program_of(configs: &[Config], stay: bool, rules: u64) -> program::Program {
    program_sized(configs, stay, rules, SIZES)
}

/// The engine program for these fields, these rules and these sizes.
pub fn program_sized(configs: &[Config], stay: bool, rules: u64, sizes: Sizes) -> program::Program {
    let mut patch = String::new();
    for (k, (&(coarse, fine), c)) in FIELDS.iter().zip(configs).enumerate() {
        let policy = format!(
            "{} {} (follows{}{})",
            if c.fades { "fades" } else { "jumps" },
            if c.highest { "highest" } else { "latest" },
            if c.master { " 0" } else { "" },
            if c.blackout { " 1" } else { "" }
        );
        patch += &format!("(channel {coarse} {} {}) ", c.rest, c.dark);
        match fine {
            Some(fine) => {
                patch += &format!(
                    "(channel {fine} {} {}) (field {k} word {coarse} {fine} {policy}) ",
                    c.rest, c.dark
                )
            }
            None => patch += &format!("(field {k} byte {coarse} {policy}) "),
        }
    }
    let engine = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = vm_reference::today::text_ruled("today", sizes, SPACE, &patch, &engine, stay, rules);
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap()
}

pub fn new_slots(machine: &Machine) -> Vec<String> {
    let Value::Arr(slots) = &machine.cells[&("sources".to_string(), "slots".to_string())] else {
        panic!()
    };
    ranked(
        slots
            .iter()
            .map(|slot| match slot {
                Value::Variant(tag, _) if tag == "none" => None,
                Value::Variant(_, play) => {
                    let Value::Rec(parts) = &**play else { panic!() };
                    let part = |name: &str| &parts.iter().find(|(n, _)| n == name).unwrap().1;
                    let state = match part("state") {
                        Value::Variant(tag, _) if tag == "waiting" => "waiting",
                        Value::Variant(tag, _) if tag == "playing" => "playing",
                        _ => "kept",
                    };
                    let (Value::Int(order), Value::Int(number)) = (part("order"), part("number"))
                    else {
                        panic!()
                    };
                    Some((state, *order as u64, *number as u64))
                }
                _ => panic!(),
            })
            .collect(),
    )
}

/// A word of a look: any value, or a whole byte.
fn word(g: &mut Gen) -> Option<u16> {
    (g.below(4) != 0).then(|| {
        if g.coin() {
            g.next() as u16
        } else {
            u16::from(g.byte()) << 8
        }
    })
}

/// Each third look is the look of part 2A: a step, or a sequence of one step. The others
/// are generated trees (`tests/trees/mod.rs`): sequences, waves and steps with spreads,
/// speeds and transitions, and children at random.
fn look(g: &mut Gen) -> Look {
    let plain = old::Use::default();
    let speeds = [old::Speed::Half, old::Speed::Normal, old::Speed::Double];
    let mut words = vec![None; TREE.words];
    // A look that gives no word: a Keep ends it (tick.rs, `stop`).
    let silent = g.below(6) == 0;
    if g.below(3) == 0 {
        let measure = match g.below(8) {
            0 | 1 => 0,
            2 => 1 << 31,
            3 => 1 << 32,
            4 => 3 << 31,
            5 => 1,
            _ => g.below(4 << 32),
        };
        // A child is a node before its sequence (`tree-valid`).
        let mut nodes = vec![old::Node::Step; TREE.nodes];
        if measure > 0 {
            nodes[1] = old::Node::Sequence {
                first: 0,
                count: 1,
                measure,
            };
        }
        let item = old::Item {
            child: 0,
            end: measure,
            settings: plain,
            transition: 0,
        };
        let usage = old::Use {
            speed: speeds[g.below(3) as usize],
            // A step does not play once: the front of today refuses it (round 5, B09).
            repeat: if measure > 0 && g.below(3) != 0 {
                old::Repeat::Once
            } else {
                old::Repeat::Loop
            },
            spread: old::Percent::LEAST,
        };
        for place in words.iter_mut().take(FIELDS.len()) {
            *place = if silent { None } else { word(g) };
        }
        let bound = |first: usize| {
            let mut bindings = vec![None; TREE.nodes];
            (bindings[0], bindings[1]) = (Some((0, 1, first as u32)), Some((0, 1, first as u32)));
            bindings
        };
        return Look {
            nodes,
            items: vec![item; TREE.items],
            root: usize::from(measure > 0),
            words,
            bindings: [bound(TARGETS[0].1), bound(TARGETS[1].1)],
            usage,
        };
    }
    let (nodes, items) = trees::valid_nodes(g, TREE.nodes, TREE.items);
    let root = trees::root(g, &nodes);
    for place in &mut words {
        *place = if silent { None } else { word(g) };
    }
    // Each target has its own place in each node. Its words start at any place of the
    // tree: two targets can read the same words, as the compiler of today lets them.
    let bindings = TARGETS.map(|_| {
        (0..TREE.nodes)
            .map(|node| {
                (g.below(16) != 0).then(|| {
                    let (index, count) = trees::valid_place(g, &nodes[node]);
                    (index, count, g.below(TREE.words as u64 + 1) as u32)
                })
            })
            .collect()
    });
    let mut usage = trees::usage(g);
    if matches!(nodes[root], old::Node::Step) {
        usage.repeat = old::Repeat::Loop;
    }
    // A look has its own number of words: in one of two looks it is less than the room
    // of the program. A place that reads behind them reads nothing, as today.
    words.truncate(TREE.words - [0, 0, 5, 13][g.below(4) as usize]);
    Look {
        nodes,
        items,
        root,
        words,
        bindings,
        usage,
    }
}

pub fn command(g: &mut Gen, generations: &mut [u32; PLAYS]) -> Cmd {
    let slot = g.below(PLAYS as u64) as usize;
    match g.below(26) {
        24 | 25 => Cmd::Plan {
            slot,
            generation: generations[slot].saturating_sub((g.below(4) == 0) as u32),
            look: look(g),
        },
        0..=6 => {
            generations[slot] += 1;
            Cmd::Start {
                slot,
                generation: generations[slot],
                number: g.below(3) as u16,
                rank: g.below(3) as u8,
                when: g.below(3) as u8,
                look: look(g),
            }
        }
        7 => Cmd::Keep {
            slot,
            generation: generations[slot],
        },
        8 => Cmd::Keep {
            slot,
            generation: generations[slot].saturating_sub(g.below(2) as u32),
        },
        9 => Cmd::Release {
            slot,
            generation: generations[slot].saturating_sub(g.below(2) as u32),
        },
        10 => {
            if g.below(4) == 0 {
                Cmd::ReleaseAll
            } else {
                Cmd::ReleaseChannels
            }
        }
        11 => Cmd::Rules { stay: g.coin() },
        12..=14 => Cmd::Grab {
            entry: g.below(GRABS as u64) as usize,
            change: g.below(4) as u8,
            words: (0..FIELDS.len())
                .map(|_| g.coin().then(|| g.next() as u16))
                .collect(),
        },
        15 => Cmd::Set {
            channel: g.below(u64::from(SPACE)) as u32,
            byte: g.byte(),
        },
        16 => Cmd::ReleaseChannel(g.below(u64::from(SPACE)) as u32),
        17 => Cmd::Master(g.byte()),
        18 => Cmd::Latch(g.below(3) == 0),
        19 => Cmd::Hold {
            connection: g.below(2) as usize,
            on: g.below(3) == 0,
        },
        20 | 21 => Cmd::Tap,
        22 => Cmd::ReleaseTempo,
        23 => Cmd::Feed(120),
        _ => Cmd::Feed(if g.coin() {
            120
        } else {
            30 + g.below(271) as u16
        }),
    }
}

/// The frame time of a wake, and its commands: queue, stamp, command.
pub type Wake = (u64, Vec<(u32, u64, Cmd)>);

/// The wakes of one case: the frame time and the commands in the order of the wake, each
/// with its queue and its stamp. The engine of today has one queue. Here two inputs have
/// one queue each, so a command can be late (part F, step 5). In one queue no stamp is
/// before the stamp before it, as a producer has it (part F, step 1).
pub fn wakes(g: &mut Gen, count: usize) -> Vec<Wake> {
    let mut generations = [0u32; PLAYS];
    let mut owners = [None; PLAYS];
    let (mut now, mut out, mut last) = (0u64, Vec::new(), [0u64; 3]);
    for _ in 0..count {
        let before = now;
        now += match g.below(8) {
            0 => 22_727_272,
            1 => 25_000_000,
            2 => 1 + g.below(3_000_000_000),
            // At 120 beats a minute these are whole and half beats: an exact end of a look.
            3 | 4 => 500_000_000,
            5 => 250_000_000,
            _ => 1 + g.below(700_000_000),
        };
        let mut swaps = 0;
        let mut commands: Vec<(u32, u64, Cmd)> = (0..g.below(5))
            .map(|_| {
                let queue = g.below(2) as usize;
                let stamp = match g.below(8) {
                    0 => g.below(before + 1),
                    1 => now,
                    _ => before + 1 + g.below(now - before),
                };
                let mut command = command(g, &mut generations);
                // A change of the rules is a swap, in the program queue (round 4, B09).
                // One for each wake: of two rule changes with no instant between them, the
                // first one is replaced before use and takes no step (`semantics.md`, T5).
                let rules = matches!(command, Cmd::Rules { .. });
                if rules && swaps == 1 {
                    command = Cmd::ReleaseAll;
                }
                let queue = if rules && swaps < 1 {
                    swaps += 1;
                    2
                } else {
                    queue
                };
                last[queue] = last[queue].max(stamp);
                let number = if queue == 2 { 2 } else { 3 + queue as u32 };
                (number, last[queue], command)
            })
            .collect();
        commands.sort_by_key(|(queue, stamp, _)| (*stamp, *queue));
        // This comparison bypasses the desk. Give an unrelated start a free slot,
        // as the desk must (R8-04). Neither engine has an attached output here.
        // Releasing an already ended generation changes nothing.
        let mut legal = Vec::new();
        for (queue, stamp, command) in commands {
            if let Cmd::Start {
                slot,
                generation,
                number,
                rank,
                ..
            } = &command
            {
                // One source owns one place. The old engine accepts the raw slot
                // number, so give both engines the same legal replacement stream.
                for (i, owner) in owners.iter_mut().enumerate() {
                    if i != *slot
                        && let Some((old, source)) = *owner
                        && source == (*number, *rank)
                    {
                        legal.push((
                            queue,
                            stamp,
                            Cmd::Release {
                                slot: i,
                                generation: old,
                            },
                        ));
                        *owner = None;
                    }
                }
                if let Some((old, source)) = owners[*slot]
                    && source != (*number, *rank)
                {
                    legal.push((
                        queue,
                        stamp,
                        Cmd::Release {
                            slot: *slot,
                            generation: old,
                        },
                    ));
                }
                owners[*slot] = Some((*generation, (*number, *rank)));
            }
            legal.push((queue, stamp, command));
        }
        out.push((now, legal));
    }
    out
}

/// What a run adds to the wakes of the base test. Each part is a law of `semantics.md`,
/// part L, on generated inputs of the engine program (part 2D).
#[derive(Clone, Copy, Default)]
pub struct Plan {
    /// L2 (b): wakes with no entry between the wakes of the case. The engine of today
    /// does not get them. No entry of a later wake is before an added wake, so none is
    /// late because of it. A second machine gets the case with no added wake.
    pub added: bool,
    /// L5: swaps to a program with one size more. Each one must change nothing.
    pub grow: bool,
    /// L8: a change of the rules in two of three wakes, so in many adjacent wakes. The
    /// engine of today runs its `Rules` commands in turn.
    pub dense: bool,
}

/// What a run had.
#[derive(Clone, Copy, Default, Debug)]
pub struct Had {
    pub wakes: u64,
    pub added: u64,
    pub grown: u64,
    pub rules: u64,
    /// The wakes with a swap directly after a wake with a swap.
    pub adjacent: u64,
}

/// A change of the program in the program queue.
enum Change {
    Rules(bool),
    Grow(u64),
}

/// The start value of each cell whose type has a size of the program.
const STARTS: [(&str, &str, &str); 7] = [
    (
        "outputs",
        "attached",
        "(build i outputs (tag opt-link none))",
    ),
    ("sources", "slots", "(build i plays (tag slot none))"),
    ("sources", "grabs", "(build i grabs (tag grab none))"),
    ("raw", "held", "(build i channels (tag hold none))"),
    ("raw", "dimmed", "(build i dimmers (tag hold none))"),
    ("desk", "holders", "(build i connections (tag holder off))"),
    ("desk", "identify", "(call identify-idle)"),
];

/// The map of a swap: a cell with the same type is kept. Each other cell is converted
/// from its start value, so each part of it comes from the map rule (part S).
fn map(from: &program::Program, to: &program::Program) -> Vec<sexp::Sexp> {
    let old = from.cell_types();
    let text: String = to
        .cell_types()
        .iter()
        .map(|(key, t)| {
            let (block, cell) = key;
            if old.get(key) == Some(t) {
                return format!("({block} {cell} keep)");
            }
            let start = STARTS.iter().find(|s| (s.0, s.1) == (block, cell));
            format!("({block} {cell} (convert {}))", start.unwrap().2)
        })
        .collect();
    sexp::parse(&text).unwrap()
}

/// One size more.
fn grown(mut sizes: Sizes, which: u64) -> Sizes {
    match which {
        0 => sizes.plays += 1,
        1 => sizes.grabs += 1,
        2 => sizes.grab += 2,
        3 => sizes.connections += 1,
        4 => sizes.ids += 1,
        5 => sizes.outputs += 1,
        6 => sizes.tree.nodes += 1,
        7 => sizes.tree.items += 2,
        8 => sizes.tree.words += 3,
        9 => sizes.tree.targets += 1,
        _ => sizes.tree.size += 1,
    }
    sizes
}

/// A change of the rules in two of three wakes that have none.
fn dense(h: &mut Gen, list: &mut [Wake]) {
    let (mut last, mut before) = (0u64, 0u64);
    for (now, commands) in list.iter_mut() {
        if let Some(swap) = commands.iter().find(|c| c.0 == 2) {
            last = last.max(swap.1);
        } else if h.below(3) < 2 {
            last = last.max(before + 1 + h.below(*now - before));
            commands.push((2, last, Cmd::Rules { stay: h.coin() }));
            commands.sort_by_key(|(queue, stamp, _)| (*stamp, *queue));
        }
        before = *now;
    }
}

/// Run one case on both engines. The first difference, or none.
pub fn differs(seed: u64, count: usize) -> Option<String> {
    differs_with(seed, count, Plan::default()).err()
}

/// Run one case on both engines, with the parts of the plan. The first difference, or
/// what the run had.
/// The value with each number of a wake that it keeps (`from` of a duty, K7) as the twin
/// machine counts the wakes. An added wake gives each later wake a higher number: that is
/// the one thing that it changes, and no frame reads it without an outcome of an output.
fn renumbered(value: &Value, numbers: &BTreeMap<i128, i128>) -> Value {
    let again = |v: &Value| renumbered(v, numbers);
    match value {
        Value::Rec(parts) => {
            let names: Vec<&str> = parts.iter().map(|p| p.0.as_str()).collect();
            let duty = names == ["pressed", "from", "obs"];
            let part = |(name, v): &(String, Value)| match v {
                Value::Int(n) if duty && name == "from" => (name.clone(), Value::Int(numbers[n])),
                _ => (name.clone(), again(v)),
            };
            Value::Rec(parts.iter().map(part).collect())
        }
        Value::Variant(tag, inner) => Value::Variant(tag.clone(), Box::new(again(inner))),
        Value::Arr(parts) => Value::Arr(parts.iter().map(again).collect()),
        other => other.clone(),
    }
}

pub fn differs_with(seed: u64, count: usize, plan: Plan) -> Result<Had, String> {
    let mut g = Gen(seed);
    // The plan has its own generator: the case is the case of the base test.
    let mut h = Gen(seed ^ 0x5DEE_CE66_D1CE_4E5B);
    let configs = configs(&mut g);
    let (mut old, mut program) = (Old::new(&configs), program_of(&configs, false, 0));
    let mut new = Machine::start(program.clone(), 8);
    let mut twin = new.clone();
    // The number of each wake of `new` in `twin`, which has no added wake. 0: no wake.
    let mut numbers = BTreeMap::from([(0, 0)]);
    let (mut rules, mut stay, mut sizes, mut token) = (0u64, false, SIZES, 0u64);
    let (mut before, mut swapped) = (0u64, false);
    let mut had = Had::default();
    let mut list = wakes(&mut g, count);
    if plan.dense {
        dense(&mut h, &mut list);
    }
    for (number, (now, commands)) in list.iter().enumerate() {
        had.wakes += 1;
        // L2 (b): a wake with no entry, after the last wake and not after an entry of
        // this wake. It changes no cell and not `now`.
        let first = commands.iter().map(|c| c.1).min().unwrap_or(*now);
        let first = first.min(*now - 1);
        if plan.added && first > before && h.coin() {
            let at = before + 1 + h.below(first - before);
            let (cells, was) = (new.cells.clone(), new.now);
            if let Err(e) = new.wake(i128::from(at), vec![]) {
                return Err(format!("seed {seed}, added wake at {at}: {e:?}"));
            }
            if new.cells != cells || new.now != was {
                return Err(format!(
                    "seed {seed}: the added wake at {at} changed a cell"
                ));
            }
            had.added += 1;
        }
        before = *now;
        let entries = |queue: u32| {
            commands
                .iter()
                .filter(|(q, _, _)| *q == queue)
                .map(|(_, stamp, command)| {
                    let (port, value) = item(command);
                    Entry::Item {
                        stamp: i128::from(*stamp),
                        port: port.into(),
                        value,
                        owes: None,
                    }
                })
                .collect::<Vec<_>>()
        };
        // Each change of the rules is one swap to the program with the new rule.
        let mut changes: Vec<(u64, Change)> = Vec::new();
        for (_, stamp, command) in commands.iter().filter(|(queue, ..)| *queue == 2) {
            let Cmd::Rules { stay } = command else {
                unreachable!()
            };
            changes.push((*stamp, Change::Rules(*stay)));
        }
        // L5: a swap to one size more, before or after the change of the rules.
        if plan.grow && had.grown < 6 && h.below(4) == 0 {
            let stamp = changes.first().map_or(*now, |c| c.0);
            let place = h.below(changes.len() as u64 + 1) as usize;
            changes.insert(place, (stamp, Change::Grow(h.below(11))));
        }
        had.adjacent += u64::from(swapped && !changes.is_empty());
        swapped = !changes.is_empty();
        // The time of the machine is not before the time of a swap that it took (S3).
        let reached = changes.iter().map(|c| c.0).max();
        let mut swaps = Vec::new();
        for (stamp, change) in changes {
            match change {
                Change::Rules(to) => {
                    (stay, rules) = (to, rules + 1);
                    had.rules += 1;
                }
                Change::Grow(which) => {
                    sizes = grown(sizes, which);
                    had.grown += 1;
                }
            }
            token += 1;
            let to = program_sized(&configs, stay, rules, sizes);
            let swap =
                vm_reference::machine::prepare(&program, to.clone(), &map(&program, &to), token, 8)
                    .unwrap();
            program = to;
            swaps.push(Entry::Swap {
                stamp: i128::from(stamp),
                swap: Box::new(swap),
            });
        }
        let taken = vec![(4, entries(4)), (3, entries(3)), (2, swaps)];
        let again = if plan.added {
            Some(twin.wake(i128::from(*now), taken.clone()))
        } else {
            None
        };
        let mut frame = match new.wake(i128::from(*now), taken) {
            Ok(frame) => frame,
            Err(e) => return Err(format!("seed {seed}, wake {number}: {e:?}")),
        };
        let same = |again: &Result<Vec<(u8, Tag)>, String>| again.as_ref() == Ok(&frame);
        numbers.insert(i128::from(new.n), i128::from(twin.n));
        let cells = || {
            let cell =
                |(name, v): (&(String, String), &Value)| (name.clone(), renumbered(v, &numbers));
            new.cells.iter().map(cell).collect()
        };
        if again.is_some_and(|again| !same(&again) || twin.cells != cells() || twin.now != new.now)
        {
            return Err(format!(
                "seed {seed}, wake {number} at {now}: an added wake changed a later frame or a cell"
            ));
        }
        if new.counts.get("refused-swap").copied().unwrap_or(0) != 0 {
            return Err(format!("seed {seed}, wake {number}: a swap was refused"));
        }
        if reached.is_some_and(|at| new.now < i128::from(at)) {
            return Err(format!(
                "seed {seed}, wake {number}: the machine is before its swap"
            ));
        }
        if new.counts.get("refused-item").copied().unwrap_or(0) != 0 {
            return Err(format!(
                "seed {seed}, wake {number}: an item was refused: {commands:?}"
            ));
        }
        // The place of a grab is after the plays: more plays move it.
        let more = (sizes.plays - PLAYS) as u32;
        for channel in &mut frame {
            if let Tag::Source(place) = &mut channel.1
                && *place >= sizes.plays as u32
            {
                *place -= more;
            }
        }
        let expected = old.wake(*now, commands);
        // A frame changes no cell. The state at the frame time: a copy takes one more item
        // at that time, on a port with no statement.
        let mut copy = new.clone();
        let settle = Entry::Item {
            stamp: i128::from(*now),
            port: "settle".into(),
            value: rec(&[]),
            owes: None,
        };
        copy.wake(i128::from(*now), vec![(3, vec![settle])])
            .unwrap();
        if frame[..SPACE as usize] != expected[..] || new_slots(&copy)[..PLAYS] != old.slots()[..] {
            return Err(format!(
                "seed {seed}, wake {number} at {now}:\n new {:?} {:?}\n old {:?} {:?}\n commands {commands:?}",
                &frame[..SPACE as usize],
                new_slots(&copy),
                expected,
                old.slots()
            ));
        }
    }
    Ok(had)
}

#[test]
fn whole_wakes_give_the_bytes_of_the_engine_of_today() {
    let cases: u64 = std::env::var("CASES")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(300);
    let differences: Vec<String> = (0..cases).filter_map(|seed| differs(seed, 40)).collect();
    assert!(
        differences.is_empty(),
        "{} of {cases} cases differ. The first:\n{}",
        differences.len(),
        differences[0]
    );
}

/// The cases of a law: `CASES`, or 100.
fn cases() -> u64 {
    let given = std::env::var("CASES").ok().and_then(|n| n.parse().ok());
    given.unwrap_or(100)
}

/// Each case with this plan. The sum of what the runs had.
fn law(plan: Plan) -> Had {
    let mut all = Had::default();
    for seed in 0..cases() {
        let had = differs_with(seed, 40, plan).unwrap_or_else(|e| panic!("{e}"));
        all.wakes += had.wakes;
        all.added += had.added;
        all.grown += had.grown;
        all.rules += had.rules;
        all.adjacent += had.adjacent;
    }
    println!("{all:?}");
    all
}

/// L2 (b) on generated inputs of the engine program: a wake with no entry changes no cell,
/// and each later frame is the frame of the run with no such wake and of the engine of
/// today.
#[test]
fn l2_an_added_wake_changes_no_cell_and_no_later_frame() {
    let plan = Plan {
        added: true,
        ..Plan::default()
    };
    let had = law(plan);
    assert!(had.added * 5 > had.wakes, "{had:?}");
}

/// L5 on generated inputs: a swap to a program with more room keeps each play, each grab,
/// each hold, Blackout, Master and the Clock. Each frame is the frame of the engine of
/// today, which had no swap.
#[test]
fn l5_a_swap_keeps_each_play_each_hold_and_the_clock() {
    let plan = Plan {
        grow: true,
        ..Plan::default()
    };
    let had = law(plan);
    assert!(had.grown * 10 > had.wakes, "{had:?}");
}

/// L8 on generated inputs: swaps in adjacent wakes give the state of the interpreter that
/// runs them in turn. The engine of today runs each `Rules` command in its turn. Some
/// swaps to more room are between them, and some added wakes.
#[test]
fn l8_swaps_in_adjacent_wakes_run_in_turn() {
    let plan = Plan {
        added: true,
        grow: true,
        dense: true,
    };
    let had = law(plan);
    assert!(had.adjacent * 3 > had.wakes, "{had:?}");
}
