//! The grab book: direct holds after all admitted commands, by source-table entry
//! (`docs/design/who-wins.md`). Each grab has an entry of the tick's source table and a
//! box of words on its lights; a newer grab of a property takes those lights from older
//! ones, so releasing it never brings an older grab back. Each held light property reserves
//! work for its release.
//!
//! | State \ event | Grab (newer, its lights) | Release, Gone | Rebind, a new value of its palette | ReleaseAll |
//! |---|---|---|---|---|
//! | (free) | Held | nothing | nothing | (free) |
//! | Held | Held without them, or (free) | Held without them, or (free) | Held, new words | (free) |
//!
//! A colour is complete: a grab of a colour also takes its lights from each grab of a control that is
//! a part of the colour (ALL-FADERS).
//!
//! A release with a Fade first sends one `GrabChange::Leave` for each grab that held a light,
//! with the words of those lights, and then the change of the table above (A 65). A release with no
//! Fade also ends the fades that go on: a `GrabChange::Cut`.
//!
//! The tick never frees a box: the book keeps a clone of every box the tick may hold,
//! and lets one go only once the tick applied the command that dropped it ([`Grabs::passed`]).

use engine_core::{
    ADDRESSES, ChannelSet, Control, ControlSet, ControlValue, Controls, GRABS, GrabChange,
    GrabEntry, HeldLight, Levels, Light, LightNumber, LightRun, Lights, MAX_LIGHTS, PaletteKind,
    Position, Property, RawChange, Refusal, Text, Universes, Value, Wheel, hold_raw,
};
use rig::{GroupHold, GroupValue, PaletteNumbers, Patch, PatchEffect, Words};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::Arc;
use std::time::Duration;

/// The most runs the grabs keep: every property of every light held by a grab of its
/// own fits. A grab that would keep more is refused [`Refusal::GrabFull`].
pub const RUNS: usize = MAX_LIGHTS as usize * Property::ALL.len();

/// What one grab entry takes in a frame, and the box of words it brings.
pub(crate) struct Change {
    pub entry: GrabEntry,
    pub change: GrabChange,
    pub words: Option<Arc<Words>>,
}

/// A value that a grab holds: its property, the group that it was set on, and the lights.
pub(crate) type HeldPart = (Property, Option<Text>, Vec<LightRun>);

/// The changes of one command, all in one frame.
pub(crate) type Changes = Arc<[Change]>;

/// A cue of the open song that Record as cue made after the Playhead, by its number in the list of the
/// song. The programmer holds the values of the cue until the Playhead is at its start, so that the
/// light stays (SONG-CUES).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct NewCue {
    pub song: [u8; 32],
    pub cue: u16,
}

/// Where a [`NewCue`] starts now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CueStart {
    pub song: [u8; 32],
    pub at: Duration,
}

impl CueStart {
    /// Whether the wait ends with the Playhead at `playhead` in the song `song`: the cue has the
    /// light now, or its song is not open any more.
    pub fn ends(self, song: Option<[u8; 32]>, playhead: Duration) -> bool {
        song != Some(self.song) || self.at <= playhead
    }
}

/// A grab in the book.
struct Grab {
    property: Property,
    value: Value,
    /// The number of the palette that gave `value`.
    palette: Option<u16>,
    /// The group that `value` was set on, when one was (M6).
    group: Option<Text>,
    /// The runs it had at its last binding; the lights it still holds are those whose holder it is.
    runs: Vec<LightRun>,
    holds: u32,
    /// The cue that takes the light over. `None`: the hand holds it.
    until: Option<NewCue>,
    /// The box the tick has, or will have once it applied what was sent.
    words: Arc<Words>,
}

impl Grab {
    /// Whether no cue takes the light over: the next Record takes it.
    const fn is_of_hand(&self) -> bool {
        self.until.is_none()
    }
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
    /// The values of the hand for groups that have no light for them.
    groups: Vec<GroupValue>,
    /// The runs the grabs keep, all together.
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
pub(crate) fn lights(runs: &[LightRun]) -> impl Iterator<Item = usize> + '_ {
    runs.iter().flat_map(|run| {
        let first = usize::from(run.first().index());
        first..first + usize::from(run.count())
    })
}

/// What a change of the palettes makes of the holds that come from them, and what the lights take that
/// come into a group ([`Grabs::news`]).
#[derive(Default)]
pub(crate) struct News {
    /// New values, each on the lights that take it.
    pub set: Vec<Held>,
    /// The lights whose value the palette does not have any more.
    gone: Vec<(Property, Vec<LightRun>)>,
}

impl News {
    /// The lights that it changes.
    pub fn visits(&self) -> usize {
        let set = self.set.iter().map(|held| &held.runs);
        let runs = set.chain(self.gone.iter().map(|(_, runs)| runs));
        runs.map(|runs| lights(runs).count()).sum()
    }

    /// Whether it changes nothing.
    pub const fn is_empty(&self) -> bool {
        self.set.is_empty() && self.gone.is_empty()
    }
}

/// A value on lights, with the palette and the group that it is from.
pub(crate) struct Held {
    pub value: Value,
    pub palette: Option<u16>,
    pub group: Option<Text>,
    pub runs: Vec<LightRun>,
    /// The cue that takes the light over, as in the grab that this comes from.
    pub until: Option<NewCue>,
}

impl Grabs {
    pub fn new() -> Self {
        Self {
            holders: vec![[None; Property::ALL.len()]; usize::from(MAX_LIGHTS)].into_boxed_slice(),
            entries: std::iter::repeat_with(|| None).take(GRABS).collect(),
            groups: Vec::new(),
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

    /// Whether a grab holds `property` on the light with the index `light`.
    pub fn holds(&self, light: usize, property: Property) -> bool {
        self.holder(light, property).is_some()
    }

    /// Visits already promised to release the holds.
    pub fn reserved(&self) -> usize {
        self.entries
            .iter()
            .flatten()
            .map(|grab| grab.holds as usize)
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
    /// lights go, and returns the additional visits needed to release the grab.
    pub fn fits(&self, property: Property, runs: &[LightRun]) -> Result<usize, Refusal> {
        let taken = self.holding(property, runs);
        let emptied = |entry: &GrabEntry, count: &u32| {
            self.grab(*entry).is_some_and(|grab| grab.holds == *count)
        };
        let freed: usize = taken
            .iter()
            .filter(|(entry, count)| emptied(entry, count))
            .filter_map(|(entry, _)| self.grab(*entry))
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
            .filter(|light| !self.holds(*light, property))
            .count())
    }

    /// A new grab of `held.value` on its lights, the latest: the grabs it takes the lights from no
    /// longer hold them, and a colour lets go of each control that is a part of it, as Release does. Its fade
    /// channels fade in from the output in `fade`. Call [`Grabs::fits`] first.
    pub(crate) fn hold(&mut self, held: Held, fade: Duration, patch: &Patch) -> Vec<Change> {
        let mut changes = Vec::new();
        if held.value.property() == Property::Colour {
            for part in patch.colour_parts().iter().map(Property::Control) {
                let dropped = self.drop_holds(Some(part), &held.runs, patch, Duration::ZERO);
                if !dropped.is_empty() {
                    changes.extend(dropped);
                    changes.extend(self.rescale(Some(part), &held.runs, patch));
                }
            }
        }
        changes.extend(self.take(held, fade, patch));
        changes
    }

    /// [`Grabs::hold`], but each other property of the lights stays held.
    fn take(&mut self, held: Held, fade: Duration, patch: &Patch) -> Vec<Change> {
        let Held {
            value,
            palette,
            group,
            runs,
            until,
        } = held;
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
        changes.push(Change {
            entry,
            change: GrabChange::Start { fade },
            words: Some(Arc::clone(&words)),
        });
        let held = runs.clone();
        if let Some(slot) = self.entries.get_mut(entry.index()) {
            *slot = Some(Grab {
                property,
                value,
                palette,
                group,
                runs,
                holds,
                until,
                words,
            });
        }
        changes.extend(self.rescale(Some(property), &held, patch));
        changes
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

    /// What the change from the patch `before` to `now` gives the lights that hold a palette: its new
    /// value. A control that the palette gets goes to each light that holds its colour and nothing of
    /// the control, and a control that it does not have any more goes. A light that comes into a
    /// group takes each value that the hand holds for the group.
    pub(crate) fn news(&self, before: &Patch, now: &Patch) -> News {
        let mut news = News::default();
        let of_group = |grab: &Grab| grab.group.is_some();
        let holds_a_group = !self.groups.is_empty() || self.entries.iter().flatten().any(of_group);
        let joining = holds_a_group.then(|| now.joining(before));
        for (group, runs) in joining.into_iter().flatten() {
            let is_group = |of: Text| now.group_after(before, of) == Some(group);
            let mut given = Vec::new();
            let mut give = |value: Value, palette: Option<u16>, from| {
                if given.contains(&value.property()) {
                    return;
                }
                given.push(value.property());
                let held = now.given_to(&runs, value, from).into_iter();
                news.set.extend(held.map(|(value, runs)| Held {
                    value,
                    palette,
                    group: Some(group),
                    runs,
                    until: None,
                }));
            };
            for of in self.groups.iter().filter(|of| is_group(of.group)) {
                give(of.value, of.palette, GroupValue::TRAVEL);
            }
            for (at, grab) in self.entries.iter().enumerate() {
                if let (Some(entry), Some(grab)) = (GrabEntry::new(at), grab)
                    && grab.is_of_hand()
                    && grab.group.is_some_and(is_group)
                    && let Some(first) = self.held_by(entry).first()
                {
                    give(grab.value, grab.palette, before.travel(first.first()));
                }
            }
        }
        for (at, grab) in self.entries.iter().enumerate() {
            let (Some(entry), Some(grab)) = (GrabEntry::new(at), grab) else {
                continue;
            };
            let kind = match grab.property {
                Property::Colour | Property::Control(_) => PaletteKind::Colour,
                Property::Position => PaletteKind::Position,
                Property::Intensity | Property::Gobo(_) => continue,
            };
            let Some((number, to)) = grab
                .palette
                .and_then(|number| Some((number, now.palette_after(before, kind, number)?)))
            else {
                continue;
            };
            let group = grab.group.and_then(|group| now.group_after(before, group));
            let until = grab.until;
            let runs = self.held_by(entry);
            let mut set = |value, runs: Vec<LightRun>| {
                if !runs.is_empty() {
                    news.set.push(Held {
                        value,
                        palette: Some(to),
                        group,
                        runs,
                        until,
                    });
                }
            };
            let value = match grab.property {
                Property::Position => runs
                    .first()
                    .and_then(|run| now.position_in(to, run.first()))
                    .map(Value::Position),
                Property::Control(control) => {
                    let parts = now.colour_palette(to).map(|(_, parts)| parts);
                    let setting = parts.and_then(|parts| parts.get(control));
                    if setting.is_none() {
                        news.gone.push((grab.property, runs));
                        continue;
                    }
                    setting.map(|setting| Value::Control(ControlValue { control, setting }))
                }
                Property::Colour => {
                    let Some((colour, parts)) = now.colour_palette(to) else {
                        continue;
                    };
                    let had = before.colour_palette(number);
                    let had = had.map_or(Controls::NONE, |(_, parts)| parts);
                    for part in parts.without(had.held()).values() {
                        let free = |light| !self.holds(light, part.property());
                        set(part, selected(&runs, free));
                    }
                    Some(Value::Colour(colour))
                }
                Property::Intensity | Property::Gobo(_) => None,
            };
            if let Some(value) = value.filter(|value| *value != grab.value) {
                set(value, runs);
            }
        }
        news
    }

    /// Each grab follows the change from the patch `before` to `now`: a value keeps its light, also
    /// when its group or its palette goes, or when its position palette does not have the light any
    /// more. Record then stores it as a value of its own. The lights that hold a palette take its
    /// `news`.
    pub(crate) fn follow(&mut self, before: &Patch, now: &Patch, news: News) -> Vec<Change> {
        for grab in self.entries.iter_mut().flatten() {
            grab.group = grab.group.and_then(|group| now.group_after(before, group));
            let kind = match grab.property {
                Property::Colour | Property::Control(_) => PaletteKind::Colour,
                Property::Position => PaletteKind::Position,
                Property::Intensity | Property::Gobo(_) => continue,
            };
            // a position palette holds each light in a grab of its own
            let light = grab.runs.first().map(|run| run.first());
            let has = |number: &u16| {
                kind == PaletteKind::Colour
                    || light.is_some_and(|light| now.position_in(*number, light).is_some())
            };
            grab.palette = (grab.palette)
                .and_then(|at| now.palette_after(before, kind, at))
                .filter(has);
        }
        let given = |of: &GroupValue| {
            let same = |held: &Held| {
                held.group == Some(of.group) && held.value.property() == of.value.property()
            };
            news.set.iter().any(same)
        };
        self.groups.retain_mut(|of| {
            let property = of.value.property();
            let kind = if property == Property::Position {
                PaletteKind::Position
            } else {
                PaletteKind::Colour
            };
            of.palette = (of.palette).and_then(|at| now.palette_after(before, kind, at));
            let value = of.palette.and_then(|at| now.palette_value(property, at));
            of.value = value.unwrap_or(of.value);
            let group = now.group_after(before, of.group);
            of.group = group.unwrap_or(of.group);
            group.is_some() && !given(of)
        });
        let mut changes = Vec::new();
        for (property, runs) in news.gone {
            changes.extend(self.let_go(Some(property), &runs, now, Duration::ZERO));
        }
        for held in news.set {
            changes.extend(self.take(held, Duration::ZERO, now));
        }
        changes
    }

    /// The entry is free: its box goes once the tick passed the command.
    fn free(&mut self, entry: GrabEntry) -> Change {
        if let Some(grab) = self.entries.get_mut(entry.index()).and_then(Option::take) {
            self.runs -= grab.runs.len();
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

    /// The hand holds `value` for its group, in place of a value of the same property. A colour is
    /// complete, as in [`Grabs::hold`].
    pub(crate) fn hold_group(&mut self, value: GroupValue, patch: &Patch) {
        let property = value.value.property();
        let parts = patch.colour_parts();
        self.groups.retain(|of| {
            let own = of.value.property();
            let part = matches!(own, Property::Control(part) if parts.has(part));
            of.group != value.group || own != property && !(part && property == Property::Colour)
        });
        self.groups.push(value);
        self.revision += 1;
    }

    /// The hand holds `property`, or each property when `None`, no more for the group `group`, or for
    /// each group. Gives whether it held one.
    pub(crate) fn let_go_group(&mut self, group: Option<Text>, property: Option<Property>) -> bool {
        let before = self.groups.len();
        self.groups.retain(|of| {
            group.is_some_and(|group| group != of.group)
                || property.is_some_and(|property| property != of.value.property())
        });
        let gone = self.groups.len() < before;
        self.revision += u64::from(gone);
        gone
    }

    /// The values of the hand for groups that have no light for them.
    pub fn group_values(&self) -> &[GroupValue] {
        &self.groups
    }

    /// The fades of `property`, or of each property when `None`, on the lights of `runs` end, also
    /// of a light that no grab holds.
    pub(crate) fn cut(
        property: Option<Property>,
        runs: &[LightRun],
        patch: &Patch,
    ) -> Option<Change> {
        Some(Change {
            entry: GrabEntry::new(0)?,
            change: GrabChange::Cut,
            words: Some(Arc::new(patch.fields_of(runs, property))),
        })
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
        // the intensity last: a field that a colour and its intensity both let go of fades with the
        // intensity, and a new value of each of them stops this fade
        leaving.sort_unstable_by_key(|change| {
            let grab = self.grab(change.entry);
            let of_intensity = grab.is_some_and(|grab| grab.property == Property::Intensity);
            (of_intensity, change.entry)
        });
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

    /// Each grab on a light of `runs` whose words follow `property` takes them again after a change of
    /// it there ([`Patch::follows`]). A change of all properties (`None`) leaves no grab there.
    fn rescale(
        &mut self,
        property: Option<Property>,
        runs: &[LightRun],
        patch: &Patch,
    ) -> Vec<Change> {
        let follows = property.map_or_else(Vec::new, |property| patch.follows(property));
        if follows.is_empty() {
            return Vec::new();
        }
        self.bind_holders(runs, &follows, patch)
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
            self.runs = self.runs + held.len() - grab.runs.len();
            grab.runs = held;
        }
        Change {
            entry,
            change: GrabChange::Offers,
            words: Some(words),
        }
    }

    /// Each value that the grabs hold on `light`.
    fn held_at(&self, light: usize) -> Light {
        self.held_of(light, &Property::ALL, |_| true)
    }

    /// Each value of `properties` that the grabs that count hold on `light`.
    fn held_of(&self, light: usize, properties: &[Property], counts: fn(&Grab) -> bool) -> Light {
        properties.iter().fold(Light::DARK, |values, &property| {
            match self
                .holder(light, property)
                .and_then(|entry| self.grab(entry))
                .filter(|grab| counts(grab))
            {
                Some(grab) => values.with(property, &grab.value.light()),
                None => values,
            }
        })
    }

    /// What a grab of `value` offers on the lights of `runs`. A colour and a control take the
    /// intensity that the programmer holds on each light, as a cue holds both: so the intensity
    /// scales each LED where no dimmer carries the light (A 19). A colour leaves out each part that
    /// has a value of its own, and an intensity each LED that is the light and has one.
    fn words(&self, runs: &[LightRun], value: Value, patch: &Patch) -> Words {
        let property = value.property();
        patch.grab_words(runs, property, |light| {
            let shown = value.light();
            let held = || self.held_at(usize::from(light.index()));
            match property {
                Property::Colour => {
                    let held = held();
                    Light {
                        controls: held.controls,
                        ..shown.with(Property::Intensity, &held)
                    }
                }
                Property::Control(_) => shown.with(Property::Intensity, &held()),
                Property::Intensity => Light {
                    controls: held().controls,
                    ..shown
                },
                Property::Position | Property::Gobo(_) => shown,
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
    /// one run. It is what Record takes: a value that waits for a cue is not in it.
    pub fn held_runs(&self) -> Vec<(LightRun, Light, PaletteNumbers)> {
        self.held_runs_in(0..self.holders.len(), &Property::ALL, Grab::is_of_hand)
    }

    /// What the lights of `runs` hold of `property`, as [`Grabs::held_runs`] gives it: the
    /// other properties are not in it, nor the palette that gives one of them (UPDATE-CUE). A colour
    /// comes with the controls `parts`, which are a part of it.
    pub fn held_property(
        &self,
        property: Property,
        runs: &[LightRun],
        parts: ControlSet,
    ) -> Vec<(LightRun, Light, PaletteNumbers)> {
        let mut properties = vec![property];
        if property == Property::Colour {
            properties.extend(parts.iter().map(Property::Control));
        }
        self.held_runs_in(lights(runs), &properties, |_| true)
    }

    fn held_runs_in(
        &self,
        lights: impl Iterator<Item = usize>,
        properties: &[Property],
        counts: fn(&Grab) -> bool,
    ) -> Vec<(LightRun, Light, PaletteNumbers)> {
        let mut held: Vec<(LightRun, Light, PaletteNumbers)> = Vec::new();
        for light in lights {
            let values = self.held_of(light, properties, counts);
            if values == Light::DARK {
                continue;
            }
            let number = |property| {
                properties
                    .contains(&property)
                    .then(|| {
                        self.holder(light, property)
                            .and_then(|entry| self.grab(entry))
                            .filter(|grab| counts(grab))
                            .and_then(|grab| grab.palette)
                    })
                    .flatten()
            };
            let colour = number(Property::Colour);
            let from = |control: &Control| {
                colour.is_some() && number(Property::Control(*control)) == colour
            };
            let palette = PaletteNumbers {
                colour,
                position: number(Property::Position),
                parts: values.controls.held().iter().filter(from).collect(),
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
    /// it, by entry: none that waits for a cue.
    pub fn group_holds(&self) -> Vec<GroupHold> {
        (self.entries.iter().enumerate())
            .filter_map(|(at, grab)| {
                let grab = grab.as_ref().filter(|grab| grab.is_of_hand())?;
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

    /// Each grab as the change that makes it again on the lights that it holds now (UNDO). The
    /// controls come last, because a colour takes the lights from those that are a part of it.
    pub fn again(&self) -> Vec<PatchEffect> {
        self.again_of(|_| true)
    }

    /// [`Grabs::again`] without the values that wait for a cue: what Record takes.
    pub(crate) fn hand_again(&self) -> Vec<PatchEffect> {
        self.again_of(Grab::is_of_hand)
    }

    fn again_of(&self, counts: fn(&Grab) -> bool) -> Vec<PatchEffect> {
        let mut grabs: Vec<_> = self.entries.iter().enumerate().collect();
        grabs.sort_by_key(
            |(_, grab)| matches!(grab, Some(grab) if matches!(grab.property, Property::Control(_))),
        );
        grabs
            .into_iter()
            .filter_map(|(at, grab)| {
                let grab = grab.as_ref().filter(|grab| counts(grab))?;
                let runs = self.held_by(GrabEntry::new(at)?);
                (!runs.is_empty()).then_some(PatchEffect::Grab {
                    value: grab.value,
                    runs,
                    palette: grab.palette,
                    fade: Duration::ZERO,
                    group: grab.group,
                })
            })
            .chain(self.groups.iter().copied().map(PatchEffect::GroupValue))
            .collect()
    }

    /// What the hand holds now stays until the cue `cue` takes it over.
    pub(crate) fn hold_until(&mut self, cue: NewCue) {
        for grab in self.entries.iter_mut().flatten() {
            grab.until.get_or_insert(cue);
        }
    }

    /// Each cue that takes light over is `now` of it. With `None` it is gone, and the hand holds the
    /// light.
    pub(crate) fn follow_cues(&mut self, now: impl Fn(NewCue) -> Option<NewCue>) {
        for grab in self.entries.iter_mut().flatten() {
            grab.until = grab.until.and_then(&now);
        }
    }

    /// The cues that take light over.
    pub(crate) fn waits(&self) -> impl Iterator<Item = NewCue> + '_ {
        self.entries.iter().flatten().filter_map(|grab| grab.until)
    }

    /// Record takes what the hand holds on the lights of `runs`: they let it go at once. What waits for
    /// a cue stays.
    pub(crate) fn recorded(&mut self, runs: &[LightRun], patch: &Patch) -> Vec<Change> {
        if self.waits().next().is_none() {
            return self.let_go(None, runs, patch, Duration::ZERO);
        }
        let mut changes = Vec::new();
        for property in Property::ALL {
            let of_hand = selected(runs, |light| {
                (self.holder(light, property))
                    .and_then(|entry| self.grab(entry))
                    .is_some_and(Grab::is_of_hand)
            });
            if !of_hand.is_empty() {
                changes.extend(self.let_go(Some(property), &of_hand, patch, Duration::ZERO));
            }
        }
        changes
    }

    /// What the grabs hold whose cue `counts`, `None` for the hand: the property, the group that it was
    /// set on, and the lights.
    pub(crate) fn held_until(&self, counts: impl Fn(Option<NewCue>) -> bool) -> Vec<HeldPart> {
        (self.entries.iter().enumerate())
            .filter_map(|(at, grab)| {
                let grab = grab.as_ref().filter(|grab| counts(grab.until))?;
                let runs = self.held_by(GrabEntry::new(at)?);
                (!runs.is_empty()).then_some((grab.property, grab.group, runs))
            })
            .collect()
    }

    /// The changes `held` that hold again what the programmer held before, without each value that it
    /// has a newer one of (UNDO). A newer colour is complete: an older part of a colour does not
    /// come back below it. A newer part stays above an older colour.
    pub(crate) fn below(&self, held: &[PatchEffect], patch: &Patch) -> Vec<PatchEffect> {
        let parts = patch.colour_parts();
        let is_part =
            |property| matches!(property, Property::Control(control) if parts.has(control));
        let mut back = Vec::new();
        let mut coloured: BTreeSet<usize> = BTreeSet::new();
        for effect in held {
            let PatchEffect::Grab { value, runs, .. } = effect else {
                let newer = matches!(effect, PatchEffect::GroupValue(of) if (self.groups.iter())
                    .any(|own| own.group == of.group && own.value.property() == of.value.property()));
                if !newer {
                    back.push(effect.clone());
                }
                continue;
            };
            let property = value.property();
            let newer = |light| {
                self.holds(light, property)
                    || is_part(property) && self.holds(light, Property::Colour)
            };
            let left = selected(runs, |light| !newer(light));
            if property == Property::Colour {
                coloured.extend(lights(&left));
            }
            if !left.is_empty() {
                back.push(with_runs(effect, left));
            }
        }
        for effect in self.again() {
            if let PatchEffect::Grab { value, runs, .. } = &effect
                && is_part(value.property())
            {
                let left = selected(runs, |light| coloured.contains(&light));
                if !left.is_empty() {
                    back.push(with_runs(&effect, left));
                }
            }
        }
        back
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
        self.runs = 0;
        self.groups.clear();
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

    /// Every light a grab holds, in light order: what the picture shows.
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
        Some(as_held(light, value, self.held_at(at).controls))
    }

    /// What the hand holds for each group that has no light for it, as a light with the number 0.
    /// A position is the one of a head with the travel [`GroupValue::TRAVEL`].
    pub fn held_groups(&self) -> Vec<(Text, HeldLight)> {
        let mut held: Vec<(Text, HeldLight)> = Vec::new();
        for GroupValue { group, .. } in &self.groups {
            if held.iter().any(|(of, _)| of == group) {
                continue;
            }
            let of = |property| {
                let mut own = self.groups.iter().filter(|of| of.group == *group);
                own.find(|of| of.value.property() == property)
                    .map(|of| of.value)
            };
            let mut controls = Controls::NONE;
            for of in self.groups.iter().filter(|of| of.group == *group) {
                if let Value::Control(ControlValue { control, setting }) = of.value {
                    controls.set(control, Some(setting));
                }
            }
            held.push((*group, as_held(0, of, controls)));
        }
        held
    }
}

/// The light `light` that holds `value` of each property, and `controls`.
fn as_held(light: u16, value: impl Fn(Property) -> Option<Value>, controls: Controls) -> HeldLight {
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
    HeldLight {
        light,
        intensity,
        colour,
        position,
        gobos: core::array::from_fn(|at| {
            u8::try_from(at + 1)
                .ok()
                .and_then(Wheel::new)
                .is_some_and(gobo)
        }),
        controls,
    }
}

/// The grab `effect` on the lights `to`.
fn with_runs(effect: &PatchEffect, to: Vec<LightRun>) -> PatchEffect {
    let mut effect = effect.clone();
    if let PatchEffect::Grab { runs, .. } = &mut effect {
        *runs = to;
    }
    effect
}

/// Compact the matching lights of the Rig's sorted, disjoint runs.
pub(crate) fn selected(runs: &[LightRun], matches: impl Fn(usize) -> bool) -> Vec<LightRun> {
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

    /// The hold `change` on the channels that are not held now and that no grab drives, which are
    /// `driven`: each of these has a newer value (UNDO). `None` when none is left.
    pub(crate) fn below(&self, change: RawChange, driven: &BTreeSet<usize>) -> Option<RawChange> {
        let RawChange::Hold {
            universe,
            set,
            value,
        } = change
        else {
            return Some(change);
        };
        let mut left = ChannelSet::NONE;
        let first = usize::from(universe) * ADDRESSES;
        let is_free = |at: usize| self.value(at).is_none() && !driven.contains(&at);
        for at in set.addresses().filter(|at| is_free(first + at)) {
            left.put(at, true);
        }
        left.addresses()
            .next()
            .is_some()
            .then_some(RawChange::Hold {
                universe,
                set: left,
                value,
            })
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
        leaves_of(
            channels.into_iter().filter(|at| self.value(*at).is_some()),
            fade,
        )
    }

    /// The holds after fixtures moved, all at once: each channel of `channels` ends its hold, also
    /// one that is in its Fade, and its value goes to the new channel, when there is one.
    pub(crate) fn moved(&self, channels: &[(u32, Option<u32>)]) -> Vec<RawChange> {
        let from = channels.iter().map(|(from, _)| *from as usize);
        let to = (channels.iter())
            .filter_map(|(from, to)| Some(((*to)? as usize, self.value(*from as usize)?)));
        let mut changes = leaves_of(from, Duration::ZERO);
        changes.extend(holds_of(to));
        changes
    }
}

/// The end of the hold of each of `channels`: one change for each universe that has one.
fn leaves_of(channels: impl IntoIterator<Item = usize>, fade: Duration) -> Vec<RawChange> {
    let mut sets: BTreeMap<u16, ChannelSet> = BTreeMap::new();
    for at in channels {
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
