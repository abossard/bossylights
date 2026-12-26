//! The grab book: direct holds after all admitted commands, by source-table entry
//! (`docs/design/who-wins.md`). Each grab has an entry of the tick's source table and a
//! box of words on its lights; a newer grab of a property takes those lights from older
//! ones, so ending it never brings an older grab back. Each live light property reserves
//! work for an end and a release; a kept one needs only its release.
//!
//! | State \ event | Grab (newer, its lights) | Update | End | Release, Gone | Rebind | ReleaseAll |
//! |---|---|---|---|---|---|---|
//! | (free) | Live | nothing | nothing | nothing | nothing | (free) |
//! | Live | Live without them, or (free) | Live, new words | Kept | Live without them, or (free) | Live, new words | (free) |
//! | Kept | Kept without them, or (free) | nothing | nothing | Kept without them, or (free) | Kept, new words | (free) |
//!
//! A release with a Fade first sends one `GrabChange::Leave` for each grab that held a light,
//! with the words of those lights, and then the change of the table above (A 65).
//!
//! The tick never frees a box: the book keeps a clone of every box the tick may hold,
//! and lets one go only once the tick applied the command that dropped it ([`Grabs::passed`]).

use engine_core::{
    ADDRESSES, ChannelSet, GRABS, GrabChange, GrabEntry, GrabId, HeldLight, Levels, Light,
    LightNumber, LightRun, Lights, MAX_LIGHTS, PaletteKind, Position, Property, RawChange, Refusal,
    Text, Universes, Value, Wheel, hold_raw,
};
use rig::{GroupHold, PaletteNumbers, Patch, PatchEffect, Words};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::sync::Arc;
use std::time::Duration;

/// The most runs the live grabs keep: every property of every light held by a grab of its
/// own fits. A grab that would keep more is refused [`Refusal::GrabFull`].
pub const RUNS: usize = MAX_LIGHTS as usize * Property::ALL.len();

/// What one grab entry takes in a frame, and the box of words it brings.
pub(crate) struct Change {
    pub entry: GrabEntry,
    pub change: GrabChange,
    pub words: Option<Arc<Words>>,
}

/// The changes of one command, all in one frame.
pub(crate) type Changes = Arc<[Change]>;

/// A grab in the book: `Some` id while live, kept after its end.
struct Grab {
    id: Option<GrabId>,
    property: Property,
    value: Value,
    /// The number of the palette that gave `value`, until an update gives another.
    palette: Option<u16>,
    /// The group that `value` was set on, when one was (M6).
    group: Option<Text>,
    /// The runs it was given; the lights it still holds are those whose holder it is.
    runs: Vec<LightRun>,
    holds: u32,
    /// The box the tick has, or will have once it applied what was sent.
    words: Arc<Words>,
}

/// What the book keeps until the tick passed a command: boxes the tick may still hold.
#[expect(
    dead_code,
    reason = "held only to be dropped once the tick passed the command, never read"
)]
enum Kept {
    Words(Arc<Words>),
    Changes(Changes),
}

/// The boxes the tick may still hold when the front goes away ([`Grabs::in_flight`]).
#[expect(
    dead_code,
    reason = "held only to be dropped once the tick thread ended, never read"
)]
pub(crate) struct InFlight(VecDeque<(u64, Kept)>);

pub struct Grabs {
    /// Per light and property, the entry of the grab that holds it.
    holders: Box<[[Option<GrabEntry>; Property::ALL.len()]]>,
    /// By entry.
    entries: Box<[Option<Grab>]>,
    live: HashMap<GrabId, GrabEntry>,
    /// The runs the live grabs keep, all together.
    runs: usize,
    /// Boxes let go by the changes made since the last [`Grabs::sent`].
    dropped: Vec<Kept>,
    /// Boxes the tick may still hold, with the count of commands sent once it held them
    /// last: dropped when the tick applied that many.
    retiring: VecDeque<(u64, Kept)>,
    /// One more for each command that changed the book.
    revision: u64,
}

/// The light indices of `runs`.
fn lights(runs: &[LightRun]) -> impl Iterator<Item = usize> + '_ {
    runs.iter().flat_map(|run| {
        let first = usize::from(run.first().index());
        first..first + usize::from(run.count())
    })
}

/// Visits promised to end and release a light property held live (2), kept (1), or by
/// nobody (0).
fn release_work(live: Option<bool>) -> usize {
    match live {
        Some(true) => 2,
        Some(false) => 1,
        None => 0,
    }
}

impl Grabs {
    pub fn new() -> Self {
        Self {
            holders: vec![[None; Property::ALL.len()]; usize::from(MAX_LIGHTS)].into_boxed_slice(),
            entries: std::iter::repeat_with(|| None).take(GRABS).collect(),
            live: HashMap::new(),
            runs: 0,
            dropped: Vec::new(),
            retiring: VecDeque::new(),
            revision: 0,
        }
    }

    fn holder(&self, light: usize, property: Property) -> Option<GrabEntry> {
        self.holders
            .get(light)
            .and_then(|holders| holders.get(property.index()))
            .copied()
            .flatten()
    }

    fn set_holder(&mut self, light: usize, property: Property, entry: Option<GrabEntry>) {
        if let Some(slot) = self
            .holders
            .get_mut(light)
            .and_then(|holders| holders.get_mut(property.index()))
        {
            *slot = entry;
        }
    }

    fn grab(&self, entry: GrabEntry) -> Option<&Grab> {
        self.entries.get(entry.index()).and_then(Option::as_ref)
    }

    /// Whether the holder of `light`'s `property` is live, `None` when nobody holds it.
    fn live_at(&self, light: usize, property: Property) -> Option<bool> {
        self.holder(light, property)
            .and_then(|entry| self.grab(entry))
            .map(|grab| grab.id.is_some())
    }

    /// Visits already promised to end and release the holds.
    pub fn reserved(&self) -> usize {
        self.entries
            .iter()
            .flatten()
            .map(|grab| grab.holds as usize * release_work(Some(grab.id.is_some())))
            .sum()
    }

    /// The entries holding `property` on a light of `runs`, and how many of those
    /// lights each holds.
    fn holding(&self, property: Property, runs: &[LightRun]) -> HashMap<GrabEntry, u32> {
        let mut holding = HashMap::new();
        for light in lights(runs) {
            if let Some(entry) = self.holder(light, property) {
                *holding.entry(entry).or_insert(0) += 1;
            }
        }
        holding
    }

    /// Checks the run limit and that an entry is free once the older grabs let the
    /// lights go, and returns the additional visits needed to end and release the grab.
    pub fn fits(&self, property: Property, runs: &[LightRun]) -> Result<usize, Refusal> {
        let taken = self.holding(property, runs);
        let emptied = |entry: &GrabEntry, count: &u32| {
            self.grab(*entry).is_some_and(|grab| grab.holds == *count)
        };
        let freed: usize = taken
            .iter()
            .filter(|(entry, count)| emptied(entry, count))
            .filter_map(|(entry, _)| self.grab(*entry))
            .filter(|grab| grab.id.is_some())
            .map(|grab| grab.runs.len())
            .sum();
        if self.runs - freed + runs.len() > RUNS {
            return Err(Refusal::GrabFull { most: RUNS as u32 });
        }
        let free = self.entries.iter().any(Option::is_none)
            || taken.iter().any(|(entry, count)| emptied(entry, count));
        if !free {
            return Err(Refusal::GrabFull { most: GRABS as u32 });
        }
        Ok(lights(runs)
            .map(|light| 2 - release_work(self.live_at(light, property)))
            .sum())
    }

    /// `id` holds `value` on the lights of `runs`, the latest: the grabs it takes the
    /// lights from no longer hold them. `palette` is the number of the palette that gives
    /// `value`, when one does, and `group` the group that it was set on, when one was. Its
    /// fade channels fade in from the output in `fade`. Call [`Grabs::fits`] first.
    pub(crate) fn hold(
        &mut self,
        id: GrabId,
        (value, palette, group): (Value, Option<u16>, Option<Text>),
        fade: Duration,
        runs: Vec<LightRun>,
        patch: &Patch,
    ) -> Vec<Change> {
        let property = value.property();
        let mut changes = self.drop_holds(Some(property), &runs, patch, Duration::ZERO);
        let Some(entry) = self
            .entries
            .iter()
            .position(Option::is_none)
            .and_then(GrabEntry::new)
        else {
            return changes;
        };
        let mut holds = 0;
        for light in lights(&runs) {
            self.set_holder(light, property, Some(entry));
            holds += 1;
        }
        let words = Arc::new(self.words(&runs, value, patch));
        self.runs += runs.len();
        self.live.insert(id, entry);
        changes.push(Change {
            entry,
            change: GrabChange::Start { fade },
            words: Some(Arc::clone(&words)),
        });
        let held = runs.clone();
        if let Some(slot) = self.entries.get_mut(entry.index()) {
            *slot = Some(Grab {
                id: Some(id),
                property,
                value,
                palette,
                group,
                runs,
                holds,
                words,
            });
        }
        changes.extend(self.rescale(Some(property), &held, patch));
        changes
    }

    /// The property of the live grab `id`.
    pub fn property(&self, id: GrabId) -> Option<Property> {
        let entry = self.live.get(&id)?;
        self.grab(*entry).map(|grab| grab.property)
    }

    /// The lights the grab at `entry` still holds.
    fn held_by(&self, entry: GrabEntry) -> Vec<LightRun> {
        let Some(grab) = self.grab(entry) else {
            return Vec::new();
        };
        selected(&grab.runs, |light| {
            self.holder(light, grab.property) == Some(entry)
        })
    }

    /// The lights the live grab `id` can still update or end.
    pub fn held(&self, id: GrabId) -> Vec<LightRun> {
        self.live
            .get(&id)
            .map_or_else(Vec::new, |entry| self.held_by(*entry))
    }

    /// The live grab `id` takes `value` on the lights it still holds: a value of its own,
    /// not that of a palette.
    pub(crate) fn update(&mut self, id: GrabId, value: Value, patch: &Patch) -> Vec<Change> {
        let Some(&entry) = self.live.get(&id) else {
            return Vec::new();
        };
        let held = self.held_by(entry);
        let words = Arc::new(self.words(&held, value, patch));
        let Some(grab) = self.entries.get_mut(entry.index()).and_then(Option::as_mut) else {
            return Vec::new();
        };
        grab.value = value;
        grab.palette = None;
        let old = std::mem::replace(&mut grab.words, Arc::clone(&words));
        self.dropped.push(Kept::Words(old));
        let mut changes = vec![Change {
            entry,
            change: GrabChange::Offers,
            words: Some(words),
        }];
        changes.extend(self.rescale(Some(value.property()), &held, patch));
        changes
    }

    /// Each grab follows the change from the patch `before` to `now`: a value keeps its light, also
    /// when its group or its palette goes. Record then stores it as a value of its own.
    pub(crate) fn follow(&mut self, before: &Patch, now: &Patch) {
        for grab in self.entries.iter_mut().flatten() {
            grab.group = grab.group.and_then(|group| now.group_after(before, group));
            let kind = match grab.property {
                Property::Colour => PaletteKind::Colour,
                Property::Position => PaletteKind::Position,
                Property::Intensity | Property::Zoom | Property::Gobo(_) => continue,
            };
            grab.palette = (grab.palette).and_then(|at| now.palette_after(before, kind, at));
        }
    }

    /// The live grab `id` ends: kept on the lights it still holds, until released.
    pub(crate) fn end(&mut self, id: GrabId) -> Vec<Change> {
        let Some(entry) = self.live.remove(&id) else {
            return Vec::new();
        };
        if let Some(grab) = self.entries.get_mut(entry.index()).and_then(Option::as_mut) {
            self.runs -= grab.runs.len();
            grab.id = None;
        }
        vec![Change {
            entry,
            change: GrabChange::Keep,
            words: None,
        }]
    }

    /// The entry is free: its box goes once the tick passed the command.
    fn free(&mut self, entry: GrabEntry) -> Change {
        if let Some(grab) = self.entries.get_mut(entry.index()).and_then(Option::take) {
            if let Some(id) = grab.id {
                self.live.remove(&id);
                self.runs -= grab.runs.len();
            }
            self.dropped.push(Kept::Words(grab.words));
        }
        Change {
            entry,
            change: GrabChange::Free,
            words: None,
        }
    }

    /// The lights of `runs` let `property` go, or every property when `None` (an
    /// unpatched fixture's lights, and Release): each grab that held one keeps the others,
    /// or is free. Each fade channel goes from the output to the value below in `fade`, the
    /// other channels jump (A 65).
    pub(crate) fn let_go(
        &mut self,
        property: Option<Property>,
        runs: &[LightRun],
        patch: &Patch,
        fade: Duration,
    ) -> Vec<Change> {
        let mut changes = self.drop_holds(property, runs, patch, fade);
        changes.extend(self.rescale(property, runs, patch));
        changes
    }

    /// [`Grabs::let_go`], but each colour grab on the lights keeps its words. With a `fade`
    /// each grab that held a light first lets go of the words of its lights with it.
    fn drop_holds(
        &mut self,
        property: Option<Property>,
        runs: &[LightRun],
        patch: &Patch,
        fade: Duration,
    ) -> Vec<Change> {
        let mut touched = Vec::new();
        let mut leaving = Vec::new();
        for property in Property::ALL
            .into_iter()
            .filter(|p| property.is_none_or(|property| property == *p))
        {
            for (entry, taken) in self.holding(property, runs) {
                if !fade.is_zero() {
                    leaving.push(self.leave(entry, runs, patch, fade));
                }
                if let Some(grab) = self.entries.get_mut(entry.index()).and_then(Option::as_mut) {
                    grab.holds = grab.holds.saturating_sub(taken);
                }
                touched.push(entry);
            }
            for light in lights(runs) {
                self.set_holder(light, property, None);
            }
        }
        touched.sort_unstable();
        touched.dedup();
        leaving.sort_unstable_by_key(|change| change.entry);
        let freed = touched.into_iter().map(|entry| {
            let left = self.grab(entry).map_or(0, |grab| grab.holds);
            if left == 0 {
                return self.free(entry);
            }
            self.bind(entry, patch)
        });
        leaving.into_iter().chain(freed).collect()
    }

    /// The grab at `entry` lets go of the lights of `runs` that it holds, with the Fade
    /// `fade`: the words of those lights go with the change.
    fn leave(&self, entry: GrabEntry, runs: &[LightRun], patch: &Patch, fade: Duration) -> Change {
        let words = self.grab(entry).map(|grab| {
            let gone = selected(runs, |light| {
                self.holder(light, grab.property) == Some(entry)
            });
            Arc::new(self.words(&gone, grab.value, patch))
        });
        Change {
            entry,
            change: GrabChange::Leave { time: fade },
            words,
        }
    }

    /// Each grab that holds a light of `runs` takes its words again from `patch`: the
    /// options of their fixture changed.
    pub(crate) fn rebind(&mut self, runs: &[LightRun], patch: &Patch) -> Vec<Change> {
        self.bind_holders(runs, &Property::ALL, patch)
    }

    /// Each colour grab on a light of `runs` takes its words again after a change of
    /// `property` there: the intensity scales the colour where no dimmer carries the
    /// light (A 19). A change of all properties (`None`) leaves no colour grab there.
    fn rescale(
        &mut self,
        property: Option<Property>,
        runs: &[LightRun],
        patch: &Patch,
    ) -> Vec<Change> {
        if property != Some(Property::Intensity) {
            return Vec::new();
        }
        self.bind_holders(runs, &[Property::Colour], patch)
    }

    /// Each grab that holds one of `properties` on a light of `runs` takes its words again
    /// from `patch`.
    fn bind_holders(
        &mut self,
        runs: &[LightRun],
        properties: &[Property],
        patch: &Patch,
    ) -> Vec<Change> {
        let book: &Self = self;
        let mut touched: Vec<GrabEntry> = lights(runs)
            .flat_map(|light| {
                properties
                    .iter()
                    .map(move |property| book.holder(light, *property))
            })
            .flatten()
            .collect();
        touched.sort_unstable();
        touched.dedup();
        touched
            .into_iter()
            .map(|entry| self.bind(entry, patch))
            .collect()
    }

    /// The grab at `entry` takes its value as words on the lights it still holds, from
    /// `patch`.
    fn bind(&mut self, entry: GrabEntry, patch: &Patch) -> Change {
        let held = self.held_by(entry);
        let value = self.grab(entry).map(|grab| grab.value);
        let words = Arc::new(
            value
                .map(|value| self.words(&held, value, patch))
                .unwrap_or_default(),
        );
        if let Some(grab) = self.entries.get_mut(entry.index()).and_then(Option::as_mut) {
            let old = std::mem::replace(&mut grab.words, Arc::clone(&words));
            self.dropped.push(Kept::Words(old));
        }
        Change {
            entry,
            change: GrabChange::Offers,
            words: Some(words),
        }
    }

    /// Each value that the grabs hold on `light`.
    fn held_at(&self, light: usize) -> Light {
        self.held_of(light, &Property::ALL)
    }

    /// Each value of `properties` that the grabs hold on `light`.
    fn held_of(&self, light: usize, properties: &[Property]) -> Light {
        properties.iter().fold(Light::DARK, |values, &property| {
            match self
                .holder(light, property)
                .and_then(|entry| self.grab(entry))
            {
                Some(grab) => values.with(property, &grab.value.light()),
                None => values,
            }
        })
    }

    /// What a grab of `value` offers on the lights of `runs`. A colour takes the intensity
    /// that the programmer holds on each light, as a cue holds both: so the intensity
    /// scales the colour where no dimmer carries the light (A 19).
    fn words(&self, runs: &[LightRun], value: Value, patch: &Patch) -> Words {
        let property = value.property();
        patch.grab_words(runs, property, |light| {
            let shown = value.light();
            match property {
                Property::Colour => shown.with(
                    Property::Intensity,
                    &self.held_at(usize::from(light.index())),
                ),
                Property::Intensity | Property::Position | Property::Zoom | Property::Gobo(_) => {
                    shown
                }
            }
        })
    }

    /// The lights of `runs` where a grab holds `property`, or any property when `None`: a
    /// release has work there.
    pub fn releasing(&self, property: Option<Property>, runs: &[LightRun]) -> Vec<LightRun> {
        selected(runs, |light| {
            Property::ALL
                .into_iter()
                .filter(|p| property.is_none_or(|property| property == *p))
                .any(|p| self.holder(light, p).is_some())
        })
    }

    /// What the lights hold, in light order, with the numbers of the palettes that give
    /// the colour and the position: lights one after the other that hold the same share
    /// one run.
    pub fn held_runs(&self) -> Vec<(LightRun, Light, PaletteNumbers)> {
        self.held_runs_in(0..self.holders.len(), &Property::ALL)
    }

    /// What the lights of `runs` hold of `property`, as [`Grabs::held_runs`] gives it: the
    /// other properties are not in it, nor the palette that gives one of them (UPDATE-CUE).
    pub fn held_property(
        &self,
        property: Property,
        runs: &[LightRun],
    ) -> Vec<(LightRun, Light, PaletteNumbers)> {
        self.held_runs_in(lights(runs), &[property])
    }

    fn held_runs_in(
        &self,
        lights: impl Iterator<Item = usize>,
        properties: &[Property],
    ) -> Vec<(LightRun, Light, PaletteNumbers)> {
        let mut held: Vec<(LightRun, Light, PaletteNumbers)> = Vec::new();
        for light in lights {
            let values = self.held_of(light, properties);
            if values == Light::DARK {
                continue;
            }
            let number = |property| {
                properties
                    .contains(&property)
                    .then(|| {
                        self.holder(light, property)
                            .and_then(|entry| self.grab(entry))
                            .and_then(|grab| grab.palette)
                    })
                    .flatten()
            };
            let palette = PaletteNumbers {
                colour: number(Property::Colour),
                position: number(Property::Position),
            };
            match held.last_mut() {
                Some((run, last, last_palette))
                    if *last == values
                        && *last_palette == palette
                        && usize::from(run.first().index()) + usize::from(run.count()) == light =>
                {
                    *run = run.joined(1);
                }
                _ => {
                    if let Some(run) = u16::try_from(light)
                        .ok()
                        .and_then(|light| LightNumber::new(light, Lights::MOST))
                        .and_then(|first| LightRun::new(first, 1, Lights::MOST))
                    {
                        held.push((run, values, palette));
                    }
                }
            }
        }
        held
    }

    /// Each value that a grab set on a group and still holds on a light (M6), as Record reads
    /// it, by entry.
    pub fn group_holds(&self) -> Vec<GroupHold> {
        (self.entries.iter().enumerate())
            .filter_map(|(at, grab)| {
                let grab = grab.as_ref()?;
                let group = grab.group?;
                let lights = self.held_by(GrabEntry::new(at)?);
                (!lights.is_empty()).then_some(GroupHold {
                    group,
                    property: grab.property,
                    lights,
                })
            })
            .collect()
    }

    /// Each grab as the change that makes it again on the lights that it holds now (UNDO).
    pub fn again(&self) -> Vec<PatchEffect> {
        (self.entries.iter().enumerate())
            .filter_map(|(at, grab)| {
                let grab = grab.as_ref()?;
                let runs = self.held_by(GrabEntry::new(at)?);
                (!runs.is_empty()).then_some(PatchEffect::Grab {
                    value: grab.value,
                    runs,
                    palette: grab.palette,
                    fade: Duration::ZERO,
                    group: grab.group,
                })
            })
            .collect()
    }

    /// The position that the programmer holds on each light of `runs`, in light order.
    pub fn held_positions(&self, runs: &[LightRun]) -> Vec<(LightNumber, Position)> {
        runs.iter()
            .flat_map(|run| {
                (0..run.count()).filter_map(move |at| run.first().index().checked_add(at))
            })
            .filter_map(|light| {
                let at = self.held_at(usize::from(light)).position?;
                Some((LightNumber::new(light, Lights::MOST)?, at))
            })
            .collect()
    }

    /// Every grab ends (the tick does the same with `ReleaseAll`).
    pub fn clear(&mut self) {
        self.holders.fill([None; Property::ALL.len()]);
        for grab in self.entries.iter_mut().filter_map(Option::take) {
            self.dropped.push(Kept::Words(grab.words));
        }
        self.live.clear();
        self.runs = 0;
    }

    /// The changes just made went with the command that makes `sent` commands sent: the
    /// boxes they let go, and `changes` itself, wait until the tick applied it.
    pub(crate) fn sent(&mut self, sent: u64, changes: Option<Changes>) {
        for kept in self.dropped.drain(..).chain(changes.map(Kept::Changes)) {
            self.retiring.push_back((sent, kept));
        }
        self.revision += 1;
    }

    /// One more for each command that changed the book: the held lights change only with it.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// The tick applied `applied` commands: the boxes it let go by then are dropped here.
    pub fn passed(&mut self, applied: u64) {
        while self
            .retiring
            .front()
            .is_some_and(|(sent, _)| *sent <= applied)
        {
            self.retiring.pop_front();
        }
    }

    /// The boxes the tick may still hold, for a front that goes away: whoever keeps them
    /// until the tick thread ended keeps the rule. The others can go with the book: the
    /// tick lets a box go only by a command, and none comes after the last one sent.
    pub(crate) fn in_flight(&mut self) -> InFlight {
        InFlight(std::mem::take(&mut self.retiring))
    }

    /// Every light a grab holds, live or kept, in light order: what the picture shows.
    pub fn held_lights(&self) -> Vec<HeldLight> {
        let lights = (1..).take(self.holders.len());
        lights.filter_map(|light| self.held_light(light)).collect()
    }

    /// What the grabs hold on the light `light`, counted from 1. `None` when they hold nothing.
    pub fn held_light(&self, light: u16) -> Option<HeldLight> {
        let at = usize::from(light).checked_sub(1)?;
        if !self.holders.get(at)?.iter().any(Option::is_some) {
            return None;
        }
        let value = |property: Property| {
            let entry = self.holder(at, property)?;
            Some(self.grab(entry)?.value)
        };
        let intensity = match value(Property::Intensity) {
            Some(Value::Intensity(level)) => Some(level),
            _ => None,
        };
        let colour = match value(Property::Colour) {
            Some(Value::Colour(colour)) => Some(colour),
            _ => None,
        };
        let position = match value(Property::Position) {
            Some(Value::Position(position)) => Some(position),
            _ => None,
        };
        let gobo = |wheel| value(Property::Gobo(wheel)).is_some();
        Some(HeldLight {
            light,
            intensity,
            colour,
            position,
            zoom: value(Property::Zoom).is_some(),
            gobos: core::array::from_fn(|at| {
                u8::try_from(at + 1)
                    .ok()
                    .and_then(Wheel::new)
                    .is_some_and(gobo)
            }),
        })
    }
}

/// Compact the matching lights of the Rig's sorted, disjoint runs.
fn selected(runs: &[LightRun], matches: impl Fn(usize) -> bool) -> Vec<LightRun> {
    let mut result = Vec::new();
    let mut indices = lights(runs).filter(|&light| matches(light)).peekable();
    while let Some(index) = indices.next() {
        let mut end = index + 1;
        while indices.next_if_eq(&end).is_some() {
            end += 1;
        }
        if let Some(first) = LightNumber::new(index as u16, Lights::MOST)
            && let Some(run) = LightRun::new(first, (end - index) as u16, Lights::MOST)
        {
            result.push(run);
        }
    }
    result
}

/// The levels of the raw channels and which of them are held, one of each for each universe.
pub(crate) type RawRows<'a> = (&'a [Levels], &'a [ChannelSet]);

/// The holds of `bytes`, each the place of a channel, counted from 0 over the full space, with its
/// value: one change for each universe and value.
pub(crate) fn holds_of(bytes: impl IntoIterator<Item = (usize, u8)>) -> Vec<RawChange> {
    let mut sets: BTreeMap<(u16, u8), ChannelSet> = BTreeMap::new();
    for (at, value) in bytes {
        let universe = u16::try_from(at / ADDRESSES).unwrap_or(u16::MAX);
        (sets.entry((universe, value)).or_insert(ChannelSet::NONE)).put(at % ADDRESSES, true);
    }
    (sets.into_iter())
        .map(|((universe, value), set)| RawChange::Hold {
            universe,
            set,
            value,
        })
        .collect()
}

/// The raw channels that the front holds, once the tick applied each command sent: the levels
/// and the holds of `engine_core::hold_raw`. Record stores them, and a release names only
/// channels that are held (PROGRAMMER-CHANNELS).
pub(crate) struct RawHolds {
    levels: Box<[Levels]>,
    holds: Box<[ChannelSet]>,
}

impl RawHolds {
    pub(crate) fn new(universes: Universes) -> Self {
        let count = usize::from(universes.count());
        Self {
            levels: vec![Levels::ZERO; count].into(),
            holds: vec![ChannelSet::NONE; count].into(),
        }
    }

    pub(crate) fn apply(&mut self, change: RawChange) {
        hold_raw(&mut self.levels, &mut self.holds, change);
    }

    /// The value of the channel `at`, counted from 0 over the whole space, while it is held.
    pub(crate) fn value(&self, at: usize) -> Option<u8> {
        let held = self.holds.get(at / ADDRESSES)?.has(at % ADDRESSES);
        let value = self.levels.get(at / ADDRESSES)?.0.get(at % ADDRESSES)?;
        held.then_some(*value)
    }

    /// The hold of each held channel of `channels` again: one change for each universe and value
    /// (UNDO).
    pub(crate) fn again(&self, channels: impl IntoIterator<Item = usize>) -> Vec<RawChange> {
        let channels = channels.into_iter();
        holds_of(channels.filter_map(|at| Some((at, self.value(at)?))))
    }

    /// The levels and the holds, as the Mixer takes them.
    pub(crate) fn rows(&self) -> RawRows<'_> {
        (&self.levels, &self.holds)
    }

    /// These become the holds of `below` with the holds of `top` over them.
    pub(crate) fn lay(&mut self, (levels, holds): RawRows<'_>, top: &Self) {
        let below = levels.iter().zip(holds);
        let own = self.levels.iter_mut().zip(self.holds.iter_mut());
        for ((own, below), top) in own.zip(below).zip(top.levels.iter().zip(&top.holds)) {
            (*own.0, *own.1) = (*below.0, *below.1);
            for at in top.1.addresses() {
                if let (Some(own), Some(top)) = (own.0.0.get_mut(at), top.0.0.get(at)) {
                    *own = *top;
                }
                own.1.put(at, true);
            }
        }
    }

    /// The end of the hold of each held channel of `channels`, with the Fade `fade`: one change
    /// for each universe that has one.
    pub(crate) fn leave(
        &self,
        channels: impl IntoIterator<Item = usize>,
        fade: Duration,
    ) -> Vec<RawChange> {
        let mut sets: BTreeMap<u16, ChannelSet> = BTreeMap::new();
        for at in (channels.into_iter()).filter(|at| self.value(*at).is_some()) {
            let universe = u16::try_from(at / ADDRESSES).unwrap_or(u16::MAX);
            (sets.entry(universe).or_insert(ChannelSet::NONE)).put(at % ADDRESSES, true);
        }
        (sets.into_iter())
            .map(|(universe, set)| RawChange::Leave {
                universe,
                set,
                fade,
            })
            .collect()
    }
}
