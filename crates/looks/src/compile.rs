//! Immutable plans cross to the tick by shared ownership. A plan names lights by index
//! and holds words per field of each light: the field table (`rig::Targets`) gives each
//! light's fields on the tick, so a Move swaps the table and the plan follows. A cue
//! stack offers the words of the cue that shows, with the words of the cue before it to
//! fade from; a sequence or a wave is sampled per light into the table's scratch, and each
//! word goes to the Mixer.

use alloc::{boxed::Box, vec::Vec};
use core::mem::size_of_val;
use core::time::Duration;
use engine_core::{
    Binding, Cue, Elapsed, Fade, Field, Item, Light, LightNumber, Lights, Node, Program, Progress,
    Refusal, Sampled, Swatches, Use,
};
use rig::{LightFields, Patch, Targets, WaveBinding, Words};

/// Maximum play visits booked for one wake. The engine shares unused visits
/// with light commands and guarantees room for one direct light grab.
pub const WORK_LIMIT: usize = 65_536;

/// A play reserves its frame sample and a possible terminal sample in the same wake.
pub const fn play_work(sample: usize) -> usize {
    sample.saturating_mul(2)
}

pub(crate) fn sample_work(lights: usize, visits_per_light: usize) -> Result<usize, Refusal> {
    lights
        .checked_mul(visits_per_light)
        .filter(|&sample| play_work(sample) <= WORK_LIMIT)
        .ok_or(Refusal::WorkLimit)
}

/// Maximum compiled storage in a saved revision. Queued and retired plan references
/// share the same immutable objects until their last owner lets go.
pub const PLAN_BYTES: usize = 64 * 1024 * 1024;

/// A cue and its words on the checked lights of its entries, shared by static playback
/// and nested sequence compilation, for validating changes against held samples.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Leaf {
    pub cue: Box<Cue>,
    pub words: Words,
}

impl Leaf {
    pub fn new(cue: &Cue, patch: &Patch) -> Result<Self, Refusal> {
        if cue.too_many() {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self {
            cue: Box::new(*cue),
            words: patch.bind_cue(cue)?,
        })
    }

    fn matches(&self, patch: &Patch) -> bool {
        patch.bind_cue(&self.cue).is_ok_and(|now| now == self.words)
    }
}

/// What a node shows: the words of each light bound to it come from it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Shows {
    /// Each light of a cue and its values, sorted by light.
    Cue(Box<[(u16, Light)]>),
    Wave(Swatches),
    Sequence,
}

impl Shows {
    /// The words that light `light` of `fields` takes from this node, after `into`: the
    /// value of a cue on each field, a wave's swatches one set after the other.
    pub fn words(&self, light: u16, fields: &LightFields, into: &mut Vec<Option<u16>>) {
        match self {
            Shows::Cue(lights) => {
                if let Some((_, values)) = lights
                    .binary_search_by_key(&light, |(at, _)| *at)
                    .ok()
                    .and_then(|at| lights.get(at))
                {
                    into.extend(fields.words(values));
                }
            }
            Shows::Wave(swatches) => {
                for colour in swatches.as_slice() {
                    let swatch = Light {
                        colour: Some(*colour),
                        ..Light::DARK
                    };
                    into.extend(fields.words(&swatch));
                }
            }
            Shows::Sequence => {}
        }
    }
}

/// One light of a timed plan, by index, and its bindings sorted by node.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Target {
    pub light: u16,
    pub bindings: Box<[Binding]>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Timed {
    pub root: usize,
    /// Stable authored IDs, sorted for checking a retained generation under the sender lock.
    pub saved: Box<[u16]>,
    pub palettes: Box<[u16]>,
    pub nodes: Box<[Node]>,
    pub items: Box<[Item]>,
    /// What each node shows, to check a retained plan against a changed patch.
    pub shows: Box<[Shows]>,
    /// Sorted by light.
    pub targets: Box<[Target]>,
    /// The words of every binding. Equal words are kept once.
    pub words: Box<[Option<u16>]>,
    pub leaves: Box<[Leaf]>,
    pub waves: Box<[WaveBinding]>,
}

impl Timed {
    fn program(&self) -> Program<'_> {
        Program {
            root: self.root,
            nodes: &self.nodes,
            items: &self.items,
            words: &self.words,
        }
    }

    /// Each light still has the words of each of its bindings: a light whose fields
    /// changed (another mode, unpatched) does not.
    fn fits(&self, patch: &Patch) -> bool {
        let mut words = Vec::new();
        self.targets.iter().all(|target| {
            let Some(fields) =
                LightNumber::new(target.light, Lights::MOST).and_then(|light| patch.fields(light))
            else {
                return false;
            };
            target.bindings.iter().all(|binding| {
                words.clear();
                let Some(show) = self.shows.get(binding.node as usize) else {
                    return false;
                };
                show.words(target.light, fields, &mut words);
                let at = binding.words as usize;
                self.words.get(at..at + words.len()) == Some(words.as_slice())
            })
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
enum PlanKind {
    /// The cues of a cue stack, Cue 1 first.
    Cues(Box<[Leaf]>),
    Timed(Timed),
}

impl PlanKind {
    fn storage(&self) -> usize {
        match self {
            PlanKind::Cues(leaves) => leaves.iter().map(|leaf| leaf.words.bytes()).sum(),
            PlanKind::Timed(timed) => {
                size_of_val(timed.saved.as_ref())
                    + size_of_val(timed.palettes.as_ref())
                    + size_of_val(timed.nodes.as_ref())
                    + size_of_val(timed.items.as_ref())
                    + size_of_val(timed.shows.as_ref())
                    + size_of_val(timed.targets.as_ref())
                    + size_of_val(timed.words.as_ref())
                    + timed.waves.iter().map(WaveBinding::bytes).sum::<usize>()
                    + size_of_val(timed.leaves.as_ref())
                    + timed
                        .targets
                        .iter()
                        .map(|target| size_of_val(target.bindings.as_ref()))
                        .sum::<usize>()
                    + timed
                        .leaves
                        .iter()
                        .map(|leaf| leaf.words.bytes())
                        .sum::<usize>()
            }
        }
    }
}

/// One root and every child it reaches in a particular revision.
#[derive(Debug, PartialEq, Eq)]
pub struct Plan {
    look: u16,
    kind: PlanKind,
    work: usize,
    bytes: usize,
}

impl Plan {
    pub(crate) fn content_room(room: usize) -> Result<usize, Refusal> {
        room.checked_sub(size_of::<Self>())
            .ok_or(Refusal::WorkLimit)
    }

    /// The plan of a cue stack with the cues `cues`, Cue 1 first.
    pub(crate) fn cues<'a>(
        look: u16,
        cues: impl Iterator<Item = &'a Cue>,
        patch: &Patch,
        room: usize,
    ) -> Result<Self, Refusal> {
        let leaves = cues
            .map(|cue| Leaf::new(cue, patch))
            .collect::<Result<Box<[Leaf]>, Refusal>>()?;
        let lights = leaves
            .iter()
            .map(|leaf| leaf.words.lights())
            .max()
            .unwrap_or_default();
        let kind = PlanKind::Cues(leaves);
        if kind.storage() > room {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self::new(look, kind, sample_work(lights, 1)?))
    }

    /// A timed plan whose storage fits `room`: the words are known only once built.
    pub(crate) fn timed(
        look: u16,
        timed: Timed,
        work: usize,
        room: usize,
    ) -> Result<Self, Refusal> {
        let kind = PlanKind::Timed(timed);
        if kind.storage() > room {
            return Err(Refusal::WorkLimit);
        }
        Ok(Self::new(look, kind, work))
    }

    fn new(look: u16, kind: PlanKind, work: usize) -> Self {
        let bytes = size_of::<Self>() + kind.storage();
        Self {
            look,
            kind,
            work,
            bytes,
        }
    }

    /// A frozen play retains its original linked IDs even when the saved graph changes.
    pub fn uses(&self, look: u16) -> bool {
        self.look == look
            || self.uses_palette(look)
            || matches!(&self.kind, PlanKind::Timed(timed) if timed.saved.binary_search(&look).is_ok())
    }

    /// A retained Wave still needs its palette even if the currently saved Wave
    /// has switched to inline swatches. A sequence that just plays a cue does not.
    pub fn uses_palette(&self, look: u16) -> bool {
        matches!(&self.kind, PlanKind::Timed(timed) if timed.palettes.binary_search(&look).is_ok())
    }

    /// A cue stack with one cue: its values stay the same in time.
    pub fn is_static(&self) -> bool {
        matches!(&self.kind, PlanKind::Cues(leaves) if leaves.len() == 1)
    }

    /// Worst-case visits of a sample and its mix.
    pub const fn work(&self) -> usize {
        self.work
    }

    /// Storage booked at admission; measured once, off the sender lock.
    pub const fn bytes(&self) -> usize {
        self.bytes
    }

    /// Whether the plan still means the same on `patch`: each cue names the same lights
    /// with the same words, each wave the same lights, each light of a timed plan the
    /// same words. A Move keeps every word: only the table's fields move.
    pub fn bindings_match(&self, patch: &Patch) -> bool {
        match &self.kind {
            PlanKind::Cues(leaves) => leaves.iter().all(|leaf| leaf.matches(patch)),
            PlanKind::Timed(timed) => {
                timed.leaves.iter().all(|leaf| leaf.matches(patch))
                    && timed.waves.iter().all(|wave| wave.matches(patch))
                    && timed.fits(patch)
            }
        }
    }

    pub fn finished(&self, elapsed: impl Into<Elapsed>, usage: Use) -> bool {
        match &self.kind {
            PlanKind::Cues(_) => false,
            PlanKind::Timed(timed) => timed.program().finished(elapsed, usage),
        }
    }

    /// Each word the plan offers at `elapsed` and `since` its start on its field, through
    /// `targets`: `emit` takes it and how far its fade is, with no Fade out. A cue stack
    /// offers the cue that shows `since` its start ([`chase`]); with `at_once` a cue has no
    /// Fade in from the value below. A timed plan samples each light into `scratch` (the
    /// table's, room for the light with the most fields at every depth) and has no Fade in.
    /// Whether it offered anything: a sample with nothing has nothing to keep. Allocates
    /// nothing.
    pub fn offer(
        &self,
        (elapsed, usage): (Elapsed, Use),
        (since, at_once): (Duration, bool),
        (targets, scratch): (Targets<'_>, &mut [Option<u16>]),
        mut emit: impl FnMut(Field, u16, Fade),
    ) -> bool {
        let mut offered = false;
        let mut each = |field, word, fade| {
            offered = true;
            emit(field, word, fade);
        };
        match &self.kind {
            PlanKind::Cues(leaves) => {
                let (now, before, fade_in) = chase(leaves, since);
                let Some(leaf) = leaves.get(now) else {
                    return false;
                };
                let fade = |from: Option<u16>| Fade {
                    from,
                    fade_in: match from {
                        None if at_once => Progress {
                            time: Duration::ZERO,
                            ..fade_in
                        },
                        Some(_) | None => fade_in,
                    },
                    fade_out: None,
                };
                match before.and_then(|at| leaves.get(at)) {
                    Some(earlier) => {
                        leaf.words
                            .offer_from(&earlier.words, targets, |field, word, from| {
                                each(field, word, fade(from));
                            })
                    }
                    None => leaf
                        .words
                        .offer(targets, |field, word| each(field, word, fade(None))),
                }
            }
            PlanKind::Timed(timed) => {
                let fade = Fade {
                    from: None,
                    fade_in: Progress {
                        elapsed: since,
                        time: Duration::ZERO,
                    },
                    fade_out: None,
                };
                let program = timed.program();
                for target in &timed.targets {
                    let (fields, fades) = targets.of(target.light);
                    let Some((out, spare)) = scratch.split_at_mut_checked(fields.len()) else {
                        continue;
                    };
                    let sampled = Sampled {
                        bindings: &target.bindings,
                        fades,
                    };
                    program.sample(sampled, elapsed, usage, out, spare);
                    for (field, word) in fields.iter().zip(out.iter()) {
                        if let Some(word) = word {
                            each(*field, *word, fade);
                        }
                    }
                }
            }
        }
        offered
    }
}

/// Where a cue stack with chase timing is `since` its start (A 50): the cue that shows, the
/// cue before it, and how far the Fade in of the cue is. Each cue fades in, stays for its
/// Hold, and then the next cue starts. After the last cue, Cue 1 starts again. Cue 1 at the
/// start has no cue before it: it fades in from the value below. A cue stack with one cue
/// thus keeps its values, and one whose cues take no time stays on Cue 1.
fn chase(leaves: &[Leaf], since: Duration) -> (usize, Option<usize>, Progress) {
    let length = |leaf: &Leaf| leaf.cue.fade_in().saturating_add(leaf.cue.hold());
    let first = Progress {
        elapsed: since,
        time: leaves
            .first()
            .map_or(Duration::ZERO, |leaf| leaf.cue.fade_in()),
    };
    let round = leaves
        .iter()
        .map(length)
        .fold(Duration::ZERO, Duration::saturating_add)
        .as_nanos();
    if round == 0 {
        return (0, None, first);
    }
    let rounds = since.as_nanos() / round;
    let mut into =
        Duration::from_nanos(u64::try_from(since.as_nanos() % round).unwrap_or(u64::MAX));
    for (at, leaf) in leaves.iter().enumerate() {
        let time = length(leaf);
        if into < time {
            let before = match at.checked_sub(1) {
                Some(before) => Some(before),
                None => (rounds > 0).then(|| leaves.len() - 1),
            };
            let fade_in = Progress {
                elapsed: into,
                time: leaf.cue.fade_in(),
            };
            return (at, before, fade_in);
        }
        into = into.saturating_sub(time);
    }
    (0, None, first)
}
