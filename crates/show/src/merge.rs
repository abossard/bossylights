//! A step of Undo is 2 versions of the things that it changed: before it and after it. Undo takes this
//! difference out of the show of now and keeps all that somebody else changed.

use crate::{Cue, Kind, Record, Ref, Row, Show, Values, What};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{Cue as Light, CueChannels, CueEntry, CueFx, CueGroupEntry, CueValues};

/// What a merge of 4 versions gives.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    /// Of `[before, after, now, now]`: the version `now` without the step from `before` to `after`. A
    /// part that is no longer as the step left it stays as it is.
    Back,
    /// As `Back`, but a part that is no longer as the step left it goes back too.
    Over,
    /// Of `[before 1, after 1, before 2, after 2]`: what 1 step for both has as its version before.
    Before,
    /// Of the same 4: what this step has as its version after.
    After,
}

/// The version at `place` of 4.
const fn at<T>(of: &[T; 4], place: usize) -> &T {
    let [first, second, third, last] = of;
    match place {
        0 => first,
        1 => second,
        2 => third,
        _ => last,
    }
}

impl How {
    /// The place of the version that a part gets. `same` says whether 2 versions of the part are equal.
    fn pick(self, same: impl Fn(usize, usize) -> bool) -> usize {
        match self {
            Self::Back if same(0, 1) || !same(1, 2) => 2,
            Self::Over | Self::Before if same(0, 1) => 2,
            Self::Back | Self::Over | Self::Before => 0,
            Self::After if same(2, 3) && !same(0, 1) => 1,
            Self::After => 3,
        }
    }

    /// A part that changes as a whole.
    pub fn one<T: PartialEq + Clone>(self, of: [&T; 4]) -> T {
        (*at(&of, self.pick(|a, b| at(&of, a) == at(&of, b)))).clone()
    }

    /// A thing that is not in each version. `each` merges it when it is.
    fn thing<T: PartialEq + Clone>(
        self,
        of: [Option<&T>; 4],
        each: impl Fn(Self, [&T; 4]) -> T,
    ) -> Option<T> {
        if let [Some(a), Some(b), Some(c), Some(d)] = of {
            let changed = a != b || c != d;
            return Some(if changed {
                each(self, [a, b, c, d])
            } else {
                d.clone()
            });
        }
        let is = of.map(|version| version.is_some());
        // The step made the thing or removed it. What is in the thing now does not count.
        if matches!(self, Self::Back | Self::Over) && is[0] != is[1] && is[1] == is[2] {
            return of[0].cloned();
        }
        at(&of, self.pick(|a, b| at(&of, a) == at(&of, b))).cloned()
    }

    /// Things by their ids.
    pub fn map<K: Ord + Clone, T: PartialEq + Clone>(
        self,
        of: [&BTreeMap<K, T>; 4],
        each: impl Fn(Self, [&T; 4]) -> T,
    ) -> BTreeMap<K, T> {
        if of[0] == of[1] && of[2] == of[3] {
            return of[3].clone();
        }
        let keys: BTreeSet<&K> = of.iter().flat_map(|version| version.keys()).collect();
        (keys.into_iter())
            .filter_map(|key| {
                let thing = self.thing(of.map(|version| version.get(key)), &each)?;
                Some((key.clone(), thing))
            })
            .collect()
    }

    /// A list of things with 1 id each.
    pub fn list<K: Ord + Clone, T: PartialEq + Clone>(
        self,
        of: [&[T]; 4],
        id: impl Fn(&T) -> K,
        each: impl Fn(Self, [&T; 4]) -> T,
    ) -> Vec<T> {
        if of[0] == of[1] && of[2] == of[3] {
            return of[3].to_vec();
        }
        let ids = of.map(|version| version.iter().map(&id).collect::<Vec<K>>());
        let things: [BTreeMap<K, T>; 4] = of.map(|version| {
            version
                .iter()
                .map(|thing| (id(thing), thing.clone()))
                .collect()
        });
        let mut merged = self.map(things.each_ref(), each);
        (self
            .order(ids.each_ref(), |id| merged.contains_key(id))
            .iter())
        .filter_map(|id| merged.remove(id))
        .collect()
    }

    /// The order of the ids of 4 versions that `stays` keeps. Only the ids that each version has say which
    /// order it is. Each other one goes behind the id that it follows in its version.
    pub fn order<K: Ord + Clone>(self, of: [&Vec<K>; 4], stays: impl Fn(&K) -> bool) -> Vec<K> {
        let sets = of.map(|version| version.iter().collect::<BTreeSet<_>>());
        let in_all = |id: &&K| sets.iter().all(|set| set.contains(id));
        let common = of.map(|version| version.iter().filter(in_all).collect::<Vec<_>>());
        let base = self.pick(|a, b| at(&common, a) == at(&common, b));
        let mut order: Vec<K> = at(&of, base)
            .iter()
            .filter(|id| stays(id))
            .cloned()
            .collect();
        let mut has: BTreeSet<K> = order.iter().cloned().collect();
        for version in of {
            let mut last = None;
            for id in version {
                if stays(id) && has.insert(id.clone()) {
                    let after = last.and_then(|last| order.iter().position(|id| id == last));
                    order.insert(after.map_or(0, |at| at + 1), id.clone());
                }
                if has.contains(id) {
                    last = Some(id);
                }
            }
        }
        order
    }
}

/// Takes each thing out that both versions of a step have, so that a step has only its own changes.
pub fn trim_map<K: Ord + Clone, T: PartialEq>(
    was: &mut BTreeMap<K, T>,
    after: &mut BTreeMap<K, T>,
) {
    let mut same = Vec::new();
    was.retain(|id, thing| {
        let is_same = after.get(id) == Some(&*thing);
        if is_same {
            same.push(id.clone());
        }
        !is_same
    });
    for id in same {
        after.remove(&id);
    }
}

/// As [`trim_map`] for a list. When the step changed which things the list has or their order, the step
/// keeps both lists.
pub fn trim_list<T: PartialEq, K: PartialEq>(
    was: &mut Vec<T>,
    after: &mut Vec<T>,
    id: impl Fn(&T) -> K,
) {
    if was.iter().map(&id).eq(after.iter().map(&id)) {
        let is_same: Vec<bool> = was.iter().zip(&*after).map(|(a, b)| a == b).collect();
        for list in [was, after] {
            let mut same = is_same.iter();
            list.retain(|_| same.next() != Some(&true));
        }
    }
}

/// The values of a cue by what has them.
struct Parts {
    lights: BTreeMap<u32, CueValues>,
    channels: BTreeMap<(u16, u16), u8>,
}

impl Parts {
    fn of(light: &Light) -> Self {
        let lights = light.as_slice().iter().flat_map(|entry| {
            let all = entry.light..entry.light.saturating_add(entry.count);
            all.map(|light| (light, entry.values))
        });
        let channels = light.channels().iter().flat_map(|run| {
            let all = run.channel..run.channel.saturating_add(run.count);
            all.map(|channel| ((run.fixture, channel), run.value))
        });
        Self {
            lights: lights.collect(),
            channels: channels.collect(),
        }
    }

    fn light(self, groups: Vec<CueGroupEntry>, fx: &[CueFx], of: &Light) -> Light {
        let mut entries: Vec<CueEntry> = Vec::new();
        for (light, values) in self.lights {
            match entries.last_mut() {
                Some(last) if last.values == values && last.light + last.count == light => {
                    last.count += 1;
                }
                _ => entries.push(CueEntry {
                    light,
                    count: 1,
                    values,
                }),
            }
        }
        let mut channels: Vec<CueChannels> = Vec::new();
        for ((fixture, channel), value) in self.channels {
            match channels.last_mut() {
                Some(last)
                    if (last.fixture, last.value) == (fixture, value)
                        && last.channel + last.count == channel =>
                {
                    last.count += 1;
                }
                _ => channels.push(CueChannels {
                    fixture,
                    channel,
                    count: 1,
                    value,
                }),
            }
        }
        let light = Light::new(entries)
            .with_groups(groups)
            .with_channels(channels);
        light.with_fx(fx).with_own(of.own())
    }
}

/// The light of a cue in 4 versions. When 2 steps changed it, each light, each group and each channel
/// counts for itself.
fn merge_light(how: How, of: [&Arc<Light>; 4]) -> Arc<Light> {
    let alone = match how {
        How::Back | How::Over => of[0] == of[1] || of[1] == of[2],
        How::Before | How::After => of[0] == of[1] || of[2] == of[3] || of[1] == of[2],
    };
    if alone {
        return how.one(of);
    }
    let parts = of.map(|light| Parts::of(light));
    let merged = Parts {
        lights: how.map(parts.each_ref().map(|of| &of.lights), How::one),
        channels: how.map(parts.each_ref().map(|of| &of.channels), How::one),
    };
    let groups = how.list(
        of.map(|light| light.groups()),
        |entry| String::from(entry.group.as_str()),
        How::one,
    );
    let fx = how.one(of.map(|light| light.fx().to_vec()).each_ref());
    Arc::new(merged.light(groups, &fx, of[3]))
}

/// `after` with the values that `before` has for the lights that `is_of` names and for the fixture
/// `fixture`.
pub fn light_with(
    before: &Light,
    after: &Light,
    is_of: impl Fn(u32) -> bool,
    fixture: u16,
) -> Light {
    let (was, mut is) = (Parts::of(before), Parts::of(after));
    is.lights.retain(|light, _| !is_of(*light));
    is.lights
        .extend(was.lights.into_iter().filter(|(light, _)| is_of(*light)));
    is.channels.retain(|(of, _), _| *of != fixture);
    is.channels.extend(
        was.channels
            .into_iter()
            .filter(|((of, _), _)| *of == fixture),
    );
    is.light(after.groups().to_vec(), after.fx(), after)
}

/// The rows by what they set and where, and the FX by their keys. A version with 2 rows for the same is merged
/// as a whole.
fn merge_values(how: How, of: [&Values; 4]) -> Values {
    let id = |row: &Row| {
        let palette = if let What::Palette(id) = row.what {
            Some(id)
        } else {
            None
        };
        (row.on.clone(), row.what.of(), palette)
    };
    let is_whole = of.iter().any(|values| {
        let rows: BTreeSet<_> = values.rows.iter().map(id).collect();
        let fx: BTreeSet<_> = values.fx.iter().map(|row| row.key).collect();
        rows.len() < values.rows.len() || fx.len() < values.fx.len()
    });
    if is_whole {
        return how.one(of);
    }
    Values {
        rows: how.list(of.map(|values| &*values.rows), id, How::one),
        fx: how.list(of.map(|values| &*values.fx), |row| row.key, How::one),
    }
}

impl Record {
    /// The record with each field as `how` gives it.
    fn merge(how: How, of: [&Arc<Self>; 4]) -> Arc<Self> {
        let fields = of.map(|record| record.fields().unwrap_or_default().into_iter().collect());
        let fields = how.map(fields.each_ref(), How::one);
        let merged = Self::read(of[3].kind(), fields.into_iter().collect());
        let mut merged = merged.unwrap_or_else(|_| (*how.one(of)).clone());
        if let (Self::Cue(cue), [Self::Cue(a), Self::Cue(b), Self::Cue(c), Self::Cue(d)]) =
            (&mut merged, of.map(|record| &**record))
        {
            cue.values = merge_values(how, [&a.values, &b.values, &c.values, &d.values]);
            cue.light = merge_light(how, [&a.light, &b.light, &c.light, &d.light]);
        }
        Arc::new(merged)
    }
}

impl Show {
    /// The changes of 2 steps as 1 step. Each version has only the things that its step changed.
    #[must_use]
    pub fn merge(how: How, of: [&Self; 4]) -> Self {
        Self {
            things: how.map(of.map(|show| &show.things), Record::merge),
            cues: how.map(of.map(|show| &show.cues), How::one),
            rules: how.one(of.map(|show| &show.rules)),
            next: BTreeMap::new(),
        }
    }

    /// Takes all out that both versions of a step have.
    pub fn trim(was: &mut Self, after: &mut Self) {
        trim_map(&mut was.things, &mut after.things);
        trim_map(&mut was.cues, &mut after.cues);
        if was.rules == after.rules {
            (was.rules, after.rules) = (Vec::new(), Vec::new());
        }
        (was.next, after.next) = (BTreeMap::new(), BTreeMap::new());
    }

    /// The memory of these things.
    pub fn bytes(&self) -> usize {
        let more = |is: &Record| {
            if let Record::Cue(_) = is {
                size_of::<engine_core::Cue>()
            } else if let Record::Input(input) = is {
                input.own.as_ref().map_or(0, String::len)
            } else {
                0
            }
        };
        let records = (self.things.values()).map(|is| size_of::<Record>() + more(is));
        let lists = self.cues.values().chain([&self.rules]);
        records.chain(lists.map(|ids| size_of_val(&**ids))).sum()
    }

    /// This show without the step from `was` to `after`, as `how` says: [`How::Back`] or [`How::Over`]. The ids of the next things stay, so no id comes
    /// back. [`Self::check`] comes after it.
    #[must_use]
    pub fn without_step(&self, how: How, was: &Self, after: &Self) -> Self {
        let of = [was, after, self, self];
        let mut things = how.map(of.map(|show| &show.things), Record::merge);
        let stacks = things
            .iter()
            .filter(|(_, is)| matches!(***is, Record::Stack(_)));
        let numbers = stacks.filter_map(|(id, _)| u16::try_from(id.id).ok());
        let mut cues: BTreeMap<u16, Vec<u32>> = numbers.map(|stack| (stack, Vec::new())).collect();
        // a cue goes with its cue stack
        things.retain(|_, is| !matches!(&**is, Record::Cue(cue) if !cues.contains_key(&cue.stack)));
        for (id, is) in &things {
            if let Record::Cue(cue) = &**is {
                cues.entry(cue.stack).or_default().push(id.id);
            }
        }
        let none = Vec::new();
        for (stack, list) in &mut cues {
            let has: BTreeSet<u32> = core::mem::take(list).into_iter().collect();
            let of = of.map(|show| show.cues.get(stack).unwrap_or(&none));
            *list = how.order(of, |cue| has.contains(cue));
            let last: Vec<u32> = has.into_iter().filter(|cue| !list.contains(cue)).collect();
            list.extend(last);
        }
        let is_rule = |id: &u32| things.contains_key(&Ref::new(Kind::Rule, *id));
        let mut rules = how.order(of.map(|show| &show.rules), is_rule);
        let ids = things.keys().filter(|of| of.kind == Kind::Rule);
        let last: Vec<u32> = ids
            .map(|of| of.id)
            .filter(|id| !rules.contains(id))
            .collect();
        rules.extend(last);
        let mut next = Self {
            cues,
            rules,
            things,
            next: self.next.clone(),
        };
        next.drop_cells();
        next.drop_from_rules();
        next
    }

    /// Each cue with its cue stack whose light is other here than in `was`, the other version of a step. A
    /// cue that only 1 of them has counts.
    pub fn other_lights<'a>(&'a self, was: &'a Self) -> impl Iterator<Item = (u16, u32)> + 'a {
        let ids: BTreeSet<_> = self.things.keys().chain(was.things.keys()).collect();
        ids.into_iter().filter_map(move |of| {
            let cues = [self, was].map(|show| {
                let is = show.things.get(of)?;
                if let Record::Cue(cue) = &**is {
                    Some(cue)
                } else {
                    None
                }
            });
            let light = cues.map(|cue| cue.map(|cue| (&cue.light, &cue.contains)));
            let [a, b] = cues;
            (light[0] != light[1]).then_some((a.or(b)?.stack, of.id))
        })
    }

    /// The step from `was` to `after` for 1 fixture of several: only the values that the cues have for the
    /// lights that `is_of` names and for the channels of `fixture`.
    pub fn step_of_lights(
        [was, after]: [&Self; 2],
        is_of: impl Fn(u32) -> bool,
        fixture: u16,
    ) -> [Self; 2] {
        let mut versions = [Self::empty(), Self::empty()];
        for (of, is) in &after.things {
            if let (Record::Cue(new), Some(Record::Cue(old))) =
                (&**is, was.things.get(of).map(|is| &**is))
            {
                let light = light_with(&old.light, &new.light, &is_of, fixture);
                if light != *new.light {
                    let old = Cue {
                        light: Arc::new(light),
                        ..new.clone()
                    };
                    let [before, now] = &mut versions;
                    before.things.insert(*of, Arc::new(Record::Cue(old)));
                    now.things.insert(*of, Arc::clone(is));
                }
            }
        }
        versions
    }

    /// Each cue that both versions of a step have, with its id.
    pub fn cues_of_step<'a>(
        &'a self,
        after: &'a Self,
    ) -> impl Iterator<Item = (u32, &'a Cue, &'a Cue)> + 'a {
        self.things.iter().filter_map(move |(of, is)| {
            match (&**is, after.things.get(of).map(|is| &**is)) {
                (Record::Cue(was), Some(Record::Cue(now))) => Some((of.id, was, now)),
                _ => None,
            }
        })
    }

    /// The records of `kind` that are only in this version of a step, or other in `after`.
    pub fn others_of<'a>(
        &'a self,
        after: &'a Self,
        kind: Kind,
    ) -> impl Iterator<Item = (u32, &'a Record, Option<&'a Record>)> + 'a {
        let things = self.things.iter().filter(move |(of, _)| of.kind == kind);
        things.map(|(of, is)| (of.id, &**is, after.things.get(of).map(|is| &**is)))
    }
}
