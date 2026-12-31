//! The cue stacks that run in 1 picture, by their numbers. A cue stack has one play at most
//! ([`engine_core::PlayId::next`]).

use engine_core::{Play, Rgb, State};

#[derive(Default)]
pub(super) struct Running(Vec<Run>);

#[derive(Clone, Copy)]
struct Run {
    stack: u16,
    slot: usize,
    /// The number of the cue that it plays now, and the colour of this cue. A cue stack whose colour the
    /// operator chose has none here.
    cue: Option<u32>,
    colour: Option<Rgb>,
}

impl Running {
    /// `last` is the answer of the picture before, for the same show and the same patch: `colour` gives only
    /// the colour of a cue that did not play there.
    pub(super) fn of(
        state: &State,
        last: Option<&Self>,
        colour: impl Fn((u16, u32)) -> Option<Rgb>,
    ) -> Self {
        let run = |play: &Play| {
            Some(Run {
                stack: play.stack()?,
                slot: play.play.slot(),
                cue: play.cue,
                colour: None,
            })
        };
        let mut runs: Vec<Run> = state.active_plays().filter_map(run).collect();
        runs.sort_unstable_by_key(|run| run.stack);
        let mut last = last.map_or(&[][..], |last| &last.0).iter().peekable();
        for run in &mut runs {
            while last.next_if(|was| was.stack < run.stack).is_some() {}
            let known = last
                .peek()
                .filter(|was| (was.stack, was.cue) == (run.stack, run.cue));
            run.colour = known.map_or_else(|| colour((run.stack, run.cue?)), |was| was.colour);
        }
        Self(runs)
    }

    fn get(&self, stack: u16) -> Option<&Run> {
        let at = self.0.binary_search_by_key(&stack, |run| run.stack).ok()?;
        self.0.get(at)
    }

    /// The play of the cue stack `stack` in the `state` of the picture, also in its Fade out.
    pub(super) fn play<'a>(&self, stack: u16, state: &'a State) -> Option<&'a Play> {
        state.play_at(self.get(stack)?.slot)
    }

    /// The colour of the cue that the cue stack `stack` plays now.
    pub(super) fn cue_colour(&self, stack: u16) -> Option<Rgb> {
        self.get(stack)?.colour
    }
}
