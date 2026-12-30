//! The changes that wait until the operator accepts or rejects them: only those that can break the show, or
//! that the real rig must follow. Each other change is accepted at once, and only Undo takes it back.

use super::*;
use ::show::{Act, Did, How, Kind, Part as Of, Record};
use engine_core::Changed;

/// How many cue stacks, songs and controls of a controller use a thing.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Used {
    pub stacks: usize,
    pub songs: usize,
    pub all_songs: bool,
    pub controls: usize,
}

/// 1 change that waits: what the step changed, before it and after it. The thing itself is in it, as the
/// operator accepted it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Waits {
    pub name: String,
    pub removed: bool,
    pub used: Used,
    pub patch: Option<[Patch; 2]>,
    pub show: [Show; 2],
}

pub type Waiting = BTreeMap<Changed, Arc<Waits>>;

impl Waits {
    /// This change and a later one of the same thing.
    fn with(&self, next: Self) -> Self {
        let patch = match (&self.patch, &next.patch) {
            (Some([a, b]), Some([c, d])) => {
                let [before, after] =
                    [How::Before, How::After].map(|how| Patch::merge(how, [a, b, c, d]));
                before.step_to(&after)
            }
            (one, two) => two.clone().or_else(|| one.clone()),
        };
        let ([a, b], [c, d]) = (&self.show, &next.show);
        let [mut before, mut after] =
            [How::Before, How::After].map(|how| Show::merge(how, [a, b, c, d]));
        Show::trim(&mut before, &mut after);
        Self {
            patch,
            show: [before, after],
            name: self.name.clone(),
            used: if next.removed { next.used } else { self.used },
            removed: next.removed,
        }
    }
}

/// THE LIMIT: which changes wait. `before` and `after` are the whole show, and `patch` and `show` have what
/// the step changed. A thing that is again as he accepted it waits no more.
pub(super) fn after_step(
    waiting: &Waiting,
    [patch_before, patch_after]: [&Patch; 2],
    show_before: &Show,
    patch: Option<&[Patch; 2]>,
    show: &[Show; 2],
) -> Waiting {
    let mut next = waiting.clone();
    let stacks = Stacks(show_before);
    let mut add = |of: Changed, waits: Waits| {
        let whole = match waiting.get(&of) {
            Some(first) => first.with(waits),
            None => waits,
        };
        next.insert(of, Arc::new(whole));
    };
    let whole = |name: &str, removed: bool, used: Used| Waits {
        name: name.to_owned(),
        removed,
        used,
        patch: patch.cloned(),
        show: show.clone(),
    };
    if let Some([was, now]) = patch {
        let fixtures: Vec<(u16, bool)> = was.severe(now).collect();
        for &(number, removed) in &fixtures {
            let used = Used {
                stacks: stacks.with_fixture(patch_before, number),
                ..Used::default()
            };
            let of = Changed::Fixture(number);
            if removed && used.stacks == 0 && !waiting.contains_key(&of) {
                continue;
            }
            let fixture = patch_before
                .fixtures()
                .into_iter()
                .find(|of| of.fixture == number);
            let mut waits = whole(fixture.map_or("", |of| of.name), removed, used);
            if fixtures.len() > 1 {
                let lights = [patch_before, patch_after].map(|patch| patch.lights_of(number));
                let is_of = |light| lights.iter().any(|of| of.contains(&light));
                let [a, b] = show;
                let [a, b] = ::show::Show::step_of_lights([a.things(), b.things()], is_of, number);
                let [_, plain] = show;
                waits.patch = Some(was.step_of(now, number));
                waits.show = [plain.of_things(a), plain.of_things(b)];
            }
            add(of, waits);
        }
        for (of, removed) in was.names_changed(now) {
            let used = stacks.with_name(patch_before, &of);
            if used > usize::from(!removed) {
                let used = Used {
                    stacks: used,
                    ..Used::default()
                };
                let name = match &of {
                    Changed::Group(name)
                    | Changed::ColourPalette(name)
                    | Changed::PositionPalette(name) => name.clone(),
                    Changed::Fixture(_)
                    | Changed::CueStack(_)
                    | Changed::Output(_)
                    | Changed::Controller(_) => String::new(),
                };
                add(of, whole(&name, removed, used));
            }
        }
    }
    let [was, now] = show;
    let (songs, all_songs, controls) = was.uses_lost(now);
    for (id, is, after) in was.things().others_of(now.things(), Kind::Stack) {
        if let (Record::Stack(stack), None) = (is, after)
            && (songs + controls > 0 || all_songs)
        {
            let used = Used {
                stacks: 0,
                songs,
                all_songs,
                controls,
            };
            add(
                Changed::CueStack(id),
                whole(stack.name.as_str(), true, used),
            );
        }
    }
    for (id, is, after) in was.things().others_of(now.things(), Kind::Input) {
        if let (Record::Input(input), None) = (is, after)
            && controls > 0
        {
            let used = Used {
                controls,
                ..Used::default()
            };
            add(
                Changed::Controller(id),
                whole(input.name.as_str(), true, used),
            );
        }
    }
    for (id, is, after) in was.things().others_of(now.things(), Kind::Output) {
        let Record::Output(output) = is else { continue };
        let sends = |universe| match after {
            Some(Record::Output(now)) => now.universes.has(universe),
            _ => false,
        };
        // only a universe with fixtures: nothing hears the others
        let loses = (output.universes.iter()).any(|universe| {
            !sends(universe)
                && patch_after
                    .patched_in(UniverseSet::run(universe, 1))
                    .is_some()
        });
        if loses {
            let removed = after.is_none();
            add(
                Changed::Output(id),
                whole(output.name.as_str(), removed, Used::default()),
            );
        }
    }
    // it is again as he accepted it
    next.retain(|of, waits| match (of, &waits.patch) {
        (Changed::Fixture(number), Some([was, _])) => !was.same_settings(patch_after, *number),
        _ => waits.patch.is_some() || waits.show[0] != waits.show[1],
    });
    next
}

/// The cue stacks of a show, to say how many use a thing.
struct Stacks<'a>(&'a Show);

impl Stacks<'_> {
    fn count(&self, uses: impl Fn(&Cue) -> bool) -> usize {
        let things = self.0.things();
        let used = |stack: &u16| things.cues(*stack).any(|(_, cue)| uses(&cue.light));
        self.0.numbers().filter(used).count()
    }

    fn with_fixture(&self, patch: &Patch, fixture: u16) -> usize {
        let lights = patch.lights_of(fixture);
        let groups = patch.groups_of(fixture);
        self.count(|cue| {
            (cue.as_slice().iter()).any(|entry| {
                entry.light < lights.end && lights.start < entry.light.saturating_add(entry.count)
            }) || cue.channels().iter().any(|run| run.fixture == fixture)
                || uses_group(cue, |group| groups.contains(&group))
        })
    }

    fn with_name(&self, patch: &Patch, of: &Changed) -> usize {
        let palette = |colour: bool, name: &str| patch.palette_number(colour, name);
        match of {
            Changed::Group(name) => self.count(|cue| uses_group(cue, |group| group == name)),
            Changed::ColourPalette(name) => {
                let number = palette(true, name);
                self.count(|cue| {
                    values(cue).any(|of| number.is_some() && of.colour_palette == number)
                })
            }
            Changed::PositionPalette(name) => {
                let number = palette(false, name);
                self.count(|cue| {
                    values(cue).any(|of| number.is_some() && of.position_palette == number)
                })
            }
            Changed::Fixture(_)
            | Changed::CueStack(_)
            | Changed::Output(_)
            | Changed::Controller(_) => 0,
        }
    }
}

fn values(cue: &Cue) -> impl Iterator<Item = &engine_core::CueValues> {
    let lights = cue.as_slice().iter().map(|entry| &entry.values);
    lights.chain(cue.groups().iter().map(|entry| &entry.values))
}

fn uses_group(cue: &Cue, is: impl Fn(&str) -> bool) -> bool {
    cue.groups().iter().any(|entry| is(entry.group.as_str()))
        || cue.fx().iter().any(|fx| is(fx.group.as_str()))
}

impl Sender {
    /// The changes that wait.
    pub fn waiting(&self) -> &Arc<Waiting> {
        &self.waiting
    }
}

/// The name of the step that decides about `changes`.
pub(super) fn did(act: Act, changes: &[Changed], waiting: &Waiting) -> Did {
    let part = |of: &Changed| match of {
        Changed::Fixture(_) => Of::Fixture,
        Changed::Group(_) => Of::Group,
        Changed::ColourPalette(_) | Changed::PositionPalette(_) => Of::Palette,
        Changed::CueStack(_) => Of::CueStack,
        Changed::Output(_) => Of::Output,
        Changed::Controller(_) => Of::Controller,
    };
    let first = changes.first();
    let name = first
        .and_then(|of| waiting.get(of))
        .map_or("", |waits| &waits.name);
    Did {
        count: changes.len(),
        ..Did::one(act, first.map_or(Of::Setting, part), name)
    }
}
