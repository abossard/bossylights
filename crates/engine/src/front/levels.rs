//! The levels in Undo: the Grand Master, the group masters and the faders of the cue stacks. A step has each
//! level as it was before the drag and after it.

use super::undo::Played;
use super::*;
use ::show::{Act, Did, Part};

/// What has a level.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Of {
    GrandMaster,
    Group(String),
    /// At 0 while the cue stack does not run.
    Stack(u16),
}

/// A level, and for a cue stack that runs its cues.
#[derive(Clone, Copy)]
pub(super) struct At {
    level: u8,
    played: Option<Played>,
}

/// The levels that a step changed, before it and after it.
pub(super) type Levels = BTreeMap<Of, [At; 2]>;

/// The step `first` and the later step `next` of the same gesture as 1 step.
pub(super) fn joined(first: &Levels, next: Levels) -> Levels {
    let mut whole = first.clone();
    for (of, [was, now]) in next {
        whole.entry(of).or_insert([was, now])[1] = now;
    }
    whole.retain(|_, [was, now]| was.level != now.level);
    whole
}

pub(super) fn is_of_stacks(levels: &Levels) -> bool {
    levels.keys().any(|of| matches!(of, Of::Stack(_)))
}

pub(super) fn did(levels: &Levels, show: &Show) -> Did {
    let (part, name) = match levels.keys().next() {
        Some(Of::Group(name)) => (Part::GroupMaster, name.clone()),
        Some(Of::Stack(stack)) => (Part::Level, show.stack(*stack).name.as_str().to_owned()),
        Some(Of::GrandMaster) | None => (Part::GrandMaster, String::new()),
    };
    Did {
        count: levels.len(),
        ..Did::one(Act::Change, part, name)
    }
}

impl Sender {
    /// The level that `change` moves, as it is now.
    pub(super) fn level_before(&self, change: &Change) -> Option<(Of, At)> {
        let of = if let Change::Send(EngineCommand::Master { .. }) = change {
            Of::GrandMaster
        } else if let Change::GroupMaster { slot, .. } = change {
            let masters = self.patch.group_masters(self.group_masters());
            Of::Group(masters.get(*slot)?.group.to_owned())
        } else if let Change::SetFader { stack, .. } = change {
            Of::Stack(*stack)
        } else {
            return None;
        };
        let at = self.level_of(&of)?;
        Some((of, at))
    }

    /// `None` when `of` is not in the show.
    fn level_of(&self, of: &Of) -> Option<At> {
        let plain = |level| At {
            level,
            played: None,
        };
        Some(match of {
            Of::GrandMaster => plain(self.commands.desk().master),
            Of::Group(name) => {
                let slot = self.patch.group_master_slot(name).ok()?;
                plain(
                    self.patch
                        .group_masters(self.group_masters())
                        .get(slot)?
                        .level,
                )
            }
            Of::Stack(stack) => {
                self.show.things().stack(*stack)?;
                let live = self.runs(*stack).and_then(|play| self.live(play));
                At {
                    level: live.map_or(0, |live| live.level),
                    played: live.and_then(|live| self.played_of(live)),
                }
            }
        })
    }

    /// Keeps the change of the level `of` from `was` as a step of the client `who`.
    pub(super) fn keep_level(&mut self, who: Hand, gesture: Option<u32>, (of, was): (Of, At)) {
        if let Some(now) = self.level_of(&of)
            && now.level != was.level
        {
            let levels = Levels::from([(of, [was, now])]);
            self.steps.keep_levels(who, gesture, levels, &self.show);
        }
    }

    /// The levels without the step `levels`. One that is no longer as the step left it stays.
    pub(super) fn levels_back<'a>(
        &'a self,
        levels: &'a Levels,
    ) -> impl Iterator<Item = (&'a Of, At)> + 'a {
        levels.iter().filter_map(|(of, [was, left])| {
            let now = self.level_of(of)?;
            (now.level == left.level).then_some((of, *was))
        })
    }

    /// Whether Undo of `levels` changes the light now.
    pub(super) fn levels_change_light(&self, levels: &Levels) -> bool {
        let lit = self.gives_light();
        self.levels_back(levels).any(|(of, _)| match of {
            Of::Stack(_) => true,
            Of::GrandMaster | Of::Group(_) => lit,
        })
    }

    /// Takes the step `levels` back. A cue stack that it stopped starts again at its cue, but not when it
    /// would stop another one of its solo group.
    pub(super) fn take_levels_back(&mut self, levels: &Levels) -> Result<Begun, Refusal> {
        let back: Vec<(Of, At)> = (self.levels_back(levels))
            .map(|(of, was)| (of.clone(), was))
            .collect();
        let mut begun = if back.len() == levels.len() {
            Begun::Queued
        } else {
            Begun::Kept
        };
        for (of, was) in back {
            match of {
                Of::GrandMaster => self.set_master(was.level)?,
                Of::Group(name) => {
                    let slot = self.patch.group_master_slot(&name)?;
                    self.set_group_master(slot, was.level)?;
                }
                Of::Stack(stack) if self.runs(stack).is_none() => {
                    let show = self.show();
                    let again = was.played.map(|played| self.to_start(&[played], &show));
                    match again.and_then(|mut again| again.pop()) {
                        Some(start) => {
                            let (_, level, cues, _) = start;
                            let play = self.start_again(start, false)?;
                            if let Some(live) = self.live_mut(play) {
                                live.kept = KeptBy::Fader;
                            }
                            self.started((stack, level, cues), None);
                        }
                        None => begun = Begun::Kept,
                    }
                }
                Of::Stack(stack) => {
                    let priority = self.show.stack(stack).priority;
                    let plan = self.show.plan(stack)?;
                    self.set_fader((stack, priority), plan, was.level)?;
                }
            }
        }
        Ok(begun)
    }
}
