//! The show without a step of Undo, and 2 steps as 1 ([`How`]).

use crate::{PhaseStacks, Screens, Show, SongShow, Take};
use alloc::borrow::ToOwned;
use alloc::string::String;
use alloc::sync::Arc;
use engine_core::{Mapping, Refusal};
use rig::Patch;
use rig::room::Venue;
use show::{Act, Did, How, Part, trim_list, trim_map};

/// A struct with each of these fields as a whole.
macro_rules! fields {
    ($how:expr, $of:expr, $is:ident { $($field:ident),* $(; $($rest:tt)*)? }) => {
        $is { $($field: $how.one($of.map(|version| &version.$field)),)* $($($rest)*)? }
    };
}

fn phase(how: How, of: [&PhaseStacks; 4]) -> PhaseStacks {
    fields!(how, of, PhaseStacks { cue_stacks, hit })
}

fn song(how: How, of: [&Arc<SongShow>; 4]) -> Arc<SongShow> {
    Arc::new(fields!(how, of, SongShow {
        cues, grid, corrections, saved_phases, takes, plays;
        stacks: how.map(of.map(|song| &song.stacks), How::one),
    }))
}

/// Which control of which controller a mapping is for.
fn control_of(of: &Mapping) -> (u32, String, bool) {
    (of.input, of.control.as_str().to_owned(), of.shift)
}

impl Show {
    /// The changes of 2 steps as 1 step. Each version has only the things that its step changed.
    #[must_use]
    pub fn merge(how: How, of: [&Self; 4]) -> Self {
        let things = show::Show::merge(how, of.map(|show| &*show.things));
        Self {
            things: Arc::new(things),
            ..Self::merge_rest(how, of)
        }
    }

    /// [`Self::merge`] of all but the cue stacks, the cues, the pages and the controllers. The plans, the
    /// layouts of the old window and the next ids are those of the last version.
    fn merge_rest(how: How, of: [&Self; 4]) -> Self {
        fields!(how, of, Self {
            rules, default_fade_out, tempo, tempo_source, beat_offset, start_on_audio, bpm_range,
            audio_input, vdj_report_period;
            screens: Arc::new(Screens::merge(how, of.map(|show| &*show.screens))),
            venue: Arc::new(Venue::merge(how, of.map(|show| &*show.venue))),
            mappings: how.list(of.map(|show| &*show.mappings), control_of, How::one),
            phases: how.map(of.map(|show| &show.phases), phase),
            song_shows: how.map(of.map(|show| &show.song_shows), song),
            takes: how.map(of.map(|show| &show.takes), How::one),
            ..of[3].clone()
        })
    }

    /// Takes all out that both versions of a step have.
    pub fn trim(was: &mut Self, after: &mut Self) {
        show::Show::trim(
            Arc::make_mut(&mut was.things),
            Arc::make_mut(&mut after.things),
        );
        Screens::trim(
            Arc::make_mut(&mut was.screens),
            Arc::make_mut(&mut after.screens),
        );
        Venue::trim(
            Arc::make_mut(&mut was.venue),
            Arc::make_mut(&mut after.venue),
        );
        trim_list(&mut was.mappings, &mut after.mappings, control_of);
        trim_map(&mut was.phases, &mut after.phases);
        trim_map(&mut was.song_shows, &mut after.song_shows);
        trim_map(&mut was.takes, &mut after.takes);
    }

    /// The memory of a version of a step.
    pub fn bytes(&self) -> usize {
        let songs = self.song_shows.values();
        let songs = songs.map(|song| size_of::<SongShow>() + size_of_val(&*song.cues));
        let takes = self.takes.values();
        let takes = takes.map(|take| {
            size_of::<Take>() + size_of_val(&*take.things) + size_of_val(&*take.actions)
        });
        size_of::<Self>()
            + self.things.bytes()
            + self.screens.bytes()
            + self.venue.bytes()
            + size_of_val(&*self.mappings)
            + songs.chain(takes).sum::<usize>()
    }

    /// Whether a part of this show is no longer as the step from `was` to `after` left it, so that it stays
    /// without the step.
    pub fn keeps_of(&self, was: &Self, after: &Self) -> bool {
        let of = [was, after, self, self];
        let [back, over] = [How::Back, How::Over].map(|how| Self::merge_rest(how, of));
        let things = |how| self.things.without_step(how, &was.things, &after.things);
        back != over || things(How::Back) != things(How::Over)
    }

    /// This show without the step from `was` to `after`, compiled against `patch` as [`Self::rebind`]
    /// does. A part that is no longer as the step left it stays. A plan that stays the same keeps its
    /// place, so a play of it goes on.
    pub fn without_step(&self, was: &Self, after: &Self, patch: &Patch) -> Result<Self, Refusal> {
        let things = self.things.without_step(How::Back, &was.things, &after.things);
        things.check(&self.things)?;
        let mut next = Self {
            things: Arc::new(things),
            ..Self::merge_rest(How::Back, [was, after, self, self])
        };
        let things = Arc::clone(&next.things);
        next.plans.retain(|stack, _| things.stack(*stack).is_some());
        next.venue = Arc::new(next.venue.kept_on(patch));
        next.rebind(patch)
    }

    /// What the step from `was` to this show did.
    pub fn did(&self, was: &Self) -> Did {
        let both = [was, self];
        let [a, b] = both.map(|show| {
            show.takes.iter().map(|(number, take)| (*number, String::new(), take))
        });
        let takes = Did::compare(Part::Take, a, b);
        let [a, b] = both.map(|show| {
            show.mappings.iter().map(|of| {
                let id = (of.input, String::from(of.control.as_str()), of.shift);
                (id, String::from(of.control.as_str()), of)
            })
        });
        let mappings = Did::compare(Part::Mapping, a, b);
        let [a, b] = both.map(|show| {
            show.screens().iter().map(|screen| (screen.id, screen.name.clone(), &screen.data))
        });
        let layouts = Did::compare(Part::Layout, a, b);
        let whole = |changed: bool, part| changed.then(|| Did::one(Act::Change, part, ""));
        (self.things.did(&was.things))
            .or(takes)
            .or_else(|| whole(self.phases != was.phases, Part::Phase))
            .or_else(|| whole(self.song_shows != was.song_shows, Part::Song))
            .or(mappings)
            .or_else(|| whole(self.venue != was.venue, Part::Stage))
            .or(layouts)
            .unwrap_or_else(|| Did::one(Act::Change, Part::Setting, ""))
    }
}
