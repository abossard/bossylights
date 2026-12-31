use crate::{Kind, Record, Ref, Show};
use alloc::collections::BTreeMap;
use alloc::string::{String, ToString};
use alloc::vec;
use alloc::vec::Vec;
use core::iter;
use engine_core::Text;
use serde::Serialize;

/// What a step of Undo did, as data: "Remove", "Cue", "Strobe". The window has the words.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Did {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub act: Act,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub of: Part,
    /// The name of the first thing, or an empty text. A cue with no name has the name of its cue stack.
    pub name: String,
    /// How many things: 1 for a setting. Of [`Part::Values`] the fixtures, 0 when it says none.
    pub count: usize,
    /// Of [`Part::Values`], what the values are of: "Intensity", "Colour". Empty for the others.
    pub properties: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Act {
    Add,
    Change,
    Rename,
    Move,
    Remove,
    Record,
    Update,
    /// The values of a cue go into the Programmer.
    Edit,
    /// A value of the Programmer.
    Set,
    Release,
    /// A change that waited.
    Accept,
    Reject,
    /// A phase of a song is 2 phases now.
    Split,
    /// A phase is again as the data of the song gives it.
    Reset,
    /// Fill the phases.
    Fill,
    /// The changes of the phases that Save did not write go.
    Discard,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Part {
    Fixture,
    /// A fixture type that the operator made.
    Type,
    Group,
    Palette,
    Fx,
    Page,
    CueStack,
    Cue,
    Button,
    Control,
    Controller,
    Mapping,
    Song,
    Phase,
    Take,
    /// An action of a take.
    Action,
    Stage,
    Wall,
    Booth,
    Truss,
    Room,
    Haze,
    /// A cue stack on the phases of a song.
    PhaseStack,
    /// A rule of Auto-DJ.
    Rule,
    Layout,
    Output,
    Setting,
    /// Values of the Programmer.
    Values,
    /// The level of a cue stack.
    Level,
    GroupMaster,
    GrandMaster,
}

impl Did {
    /// A step that has no list of things.
    pub fn one(act: Act, of: Part, name: impl Into<String>) -> Self {
        Self {
            act,
            of,
            name: name.into(),
            count: 1,
            properties: Vec::new(),
        }
    }

    /// What is other in the things `after` than in `was`, each with its id, its name and all but its name.
    pub fn compare<K: Ord, T: PartialEq>(
        of: Part,
        was: impl IntoIterator<Item = (K, String, T)>,
        after: impl IntoIterator<Item = (K, String, T)>,
    ) -> Option<Self> {
        let mut was: BTreeMap<K, (String, T)> = (was.into_iter())
            .map(|(id, name, is)| (id, (name, is)))
            .collect();
        let (mut added, mut renamed, mut changed) = (Vec::new(), Vec::new(), Vec::new());
        for (id, name, is) in after {
            match was.remove(&id) {
                None => added.push((name, is)),
                Some((_, old)) if old != is => changed.push(name),
                Some((old, _)) if old != name => renamed.push(name),
                Some(_) => {}
            }
        }
        let mut gone = was.into_values();
        let (act, names) = match (added.pop(), gone.next()) {
            // the name is the id of a group and of a palette
            (Some((new, is)), Some((_, old))) if is == old => (Act::Rename, vec![new]),
            (Some((new, _)), None) => {
                let first = added.into_iter().map(|(name, _)| name);
                (Act::Add, first.chain([new]).collect())
            }
            (None, Some((old, _))) => {
                let more = gone.map(|(name, _)| name);
                (Act::Remove, iter::once(old).chain(more).collect())
            }
            (Some((new, _)), Some(_)) => (Act::Change, vec![new]),
            (None, None) if changed.is_empty() => (Act::Rename, renamed),
            (None, None) => (Act::Change, changed),
        };
        let count = names.len();
        let name = names.into_iter().next()?;
        Some(Self {
            act,
            of,
            name,
            count,
            properties: Vec::new(),
        })
    }
}

impl Show {
    /// What the step from `was` to this show did with its things. A step that did several things has the
    /// name of the largest one: Remove page also takes its buttons away.
    pub fn did(&self, was: &Self) -> Option<Did> {
        let of = |part: Part| {
            [was, self].map(|show| {
                let things = show.things.iter();
                things.filter_map(move |(id, is)| {
                    let (is, name) = show.named(part, id.id, is)?;
                    Some((*id, name, is))
                })
            })
        };
        let compare = |part| {
            let [was, after] = of(part);
            Did::compare(part, was, after)
        };
        let moved = || {
            let (number, _) =
                (self.cues.iter()).find(|(stack, cues)| was.cues.get(stack) != Some(cues))?;
            Some(Did::one(
                Act::Move,
                Part::Cue,
                self.stack(*number)?.name.as_str(),
            ))
        };
        let buttons = || {
            let did = compare(Part::Button)?;
            let moves = self.cells().any(|(id, new)| {
                let old = was.cell(id);
                old.is_some_and(|old| (old.page, old.cell) != (new.page, new.cell))
            });
            let act = if did.act == Act::Change && moves {
                Act::Move
            } else {
                did.act
            };
            Some(Did { act, ..did })
        };
        let rules = || {
            let did = compare(Part::Rule)?;
            // the name of a rule is its number, so a move gives the others a new name
            if did.act != Act::Rename {
                return Some(did);
            }
            let without = |show: &Self, gone: u32| -> Vec<u32> {
                let ids = show.rules.iter().copied();
                ids.filter(|id| *id != gone).collect()
            };
            let moved = |id: &&u32| without(was, **id) == without(self, **id);
            let id = self.rules.iter().find(moved);
            let number = id.and_then(|id| was.rule_number(*id)).unwrap_or(0);
            Some(Did::one(Act::Move, Part::Rule, number.to_string()))
        };
        compare(Part::Page)
            .or_else(|| compare(Part::CueStack))
            .or_else(|| compare(Part::Cue))
            .or_else(moved)
            .or_else(|| compare(Part::Fx))
            .or_else(|| compare(Part::Palette))
            .or_else(|| compare(Part::Controller))
            .or_else(|| compare(Part::Output))
            .or_else(buttons)
            .or_else(rules)
            .or_else(|| compare(Part::Control))
            .or_else(|| self.did_in_hand(was))
    }

    /// The number of a rule in the list, from 1.
    fn rule_number(&self, id: u32) -> Option<usize> {
        let place = self.rules.iter().position(|rule| *rule == id)?;
        Some(place + 1)
    }

    /// What Edit cue of the cue `cue` does.
    pub fn did_edit(&self, cue: u32) -> Option<Did> {
        let of = Ref::new(Kind::Cue, cue);
        let (_, name) = self.named(Part::Cue, cue, self.things.get(&of)?)?;
        Some(Did::one(Act::Edit, Part::Cue, name))
    }

    /// What the step did with the FX of the Programmer.
    pub fn did_in_hand(&self, was: &Self) -> Option<Did> {
        let act = match (was.hand(), self.hand()) {
            (was, now) if was == now => return None,
            (_, Some(_)) => Act::Set,
            (_, None) => Act::Release,
        };
        Some(Did::one(act, Part::Fx, ""))
    }

    /// The record `is` without its name, and its name, when it is a `part`.
    fn named(&self, part: Part, id: u32, is: &Record) -> Option<(Record, String)> {
        let none = Text::default();
        let text = |name: Text| String::from(name.as_str());
        match (part, is) {
            (Part::CueStack, Record::Stack(stack)) => {
                let is = crate::Stack {
                    name: none,
                    ..stack.clone()
                };
                Some((Record::Stack(is), text(stack.name)))
            }
            (Part::Cue, Record::Cue(cue)) => {
                let stack = self.stack(cue.stack).map(|stack| stack.name);
                let name = Some(cue.name)
                    .filter(|name| !name.as_str().is_empty())
                    .or(stack);
                let mut is = cue.clone();
                is.name = none;
                Some((Record::Cue(is), text(name.unwrap_or_default())))
            }
            (Part::Controller, Record::Input(input)) => {
                let mut is = input.clone();
                is.name = none;
                Some((Record::Input(is), text(input.name)))
            }
            (Part::Output, Record::Output(output)) => {
                let is = crate::Output {
                    name: none,
                    ..output.clone()
                };
                Some((Record::Output(is), text(output.name)))
            }
            (Part::Fx, Record::Fx(fx)) => {
                let is = crate::StoredFx {
                    name: none,
                    ..fx.clone()
                };
                Some((Record::Fx(is), text(fx.name)))
            }
            (Part::Palette, Record::Palette(palette)) => {
                let is = crate::Palette {
                    name: none,
                    ..palette.clone()
                };
                Some((Record::Palette(is), text(palette.name)))
            }
            (Part::Page, Record::Page(page)) => {
                let is = crate::Page {
                    name: None,
                    ..*page
                };
                let number = || self.page_number(id).unwrap_or(0).to_string();
                Some((Record::Page(is), page.name.map_or_else(number, text)))
            }
            (Part::Rule, Record::Rule(_)) => {
                Some((is.clone(), self.rule_number(id).unwrap_or(0).to_string()))
            }
            (Part::Button, Record::Cell(cell)) if cell.control.is_none() => {
                let stack = cell.stack.and_then(|stack| self.stack(stack));
                let name = stack.map_or_else(String::new, |stack| text(stack.name));
                Some((is.clone(), name))
            }
            (Part::Control, Record::Cell(cell)) if cell.control.is_some() => {
                Some((is.clone(), String::new()))
            }
            _ => None,
        }
    }
}
