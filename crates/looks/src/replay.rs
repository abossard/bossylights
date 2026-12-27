//! The replay of a take (RECORD-LIVE): when each cue stack of it is on. Only calculations.
//!
//! ```text
//! the actions of a take --> events in the order of time --> Replay, with the cue stacks of today --> TakeRun
//! ```

use crate::line::{Levels, Line};
use crate::song_show::Run;
use crate::take::{Did, PassLayer, Start, Take, Thing, ms};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use core::time::Duration;
use engine_core::{LEVELS, Text};

impl Take {
    /// Each time in which a cue stack is on, in the order of the starts.
    pub(crate) fn runs(&self, stacks: &impl Stacks) -> Vec<TakeRun> {
        self.runs_over(stacks, Vec::new()).0
    }

    /// As [`Self::runs`], while the hand does these actions over a take that has the cue stacks of
    /// `below` on: with each time of `below` as the hand cut it.
    pub(crate) fn runs_over(
        &self,
        stacks: &impl Stacks,
        below: Vec<Below>,
    ) -> (Vec<TakeRun>, Vec<Below>) {
        let mut replay = Replay {
            stacks,
            runs: Vec::new(),
            last: BTreeMap::new(),
            waits: Vec::new(),
            below,
        };
        for (at, event) in self.events() {
            replay.launch(at);
            replay.hear(at, event);
        }
        replay.launch(Duration::MAX);
        let mut runs = replay.runs;
        runs.retain(|of| of.run.plays());
        runs.sort_by_key(|of| of.run.start);
        (runs, replay.below)
    }

    /// What happens to the cue stacks that are in the show, in the order of its time. At one time a
    /// stop comes before a start, so a release does not stop the next press.
    fn events(&self) -> Vec<(Duration, Event)> {
        let mut events: Vec<(Duration, Event)> = Vec::new();
        for action in &self.actions {
            let (at, layer) = (action.at(), action.layer());
            if action.did == Did::ReleaseAll {
                events.push((at, Event::ReleaseAll { layer }));
                continue;
            }
            let Some(look) = self.thing(action).and_then(Thing::look) else {
                continue;
            };
            let on = |start| Event::On {
                look,
                start,
                layer: layer.clone(),
            };
            let off = |at_once| Event::Off { look, at_once };
            let step = |row, back| Event::Step(look, Press { at, row, back });
            match &action.did {
                Did::On(start) => events.push((at, on(*start))),
                Did::Off { at_once } => events.push((at, off(*at_once))),
                Did::Held { full, at_once, .. } => {
                    let start = Start {
                        full: *full,
                        ..Start::default()
                    };
                    events.push((at, on(start)));
                    events.push((ms(action.end()), off(*at_once)));
                }
                Did::Line(line) => {
                    for (from, to) in line.lit() {
                        let line = (at, line.clone());
                        let layer = layer.clone();
                        events.push((at + ms(from), Event::Level { look, line, layer }));
                        events.extend(to.map(|to| (at + ms(to), off(false))));
                    }
                    if line.level(0) == 0 {
                        events.push((at, off(false)));
                    }
                }
                Did::Go { row } => events.push((at, step(*row, false))),
                Did::Back { row } => events.push((at, step(*row, true))),
                // `holds.rs` has the values of the programmer
                Did::Apply { .. } | Did::Values(_) | Did::Release | Did::ReleaseAll => {}
            }
        }
        events.sort_by_key(|(at, event)| (*at, event.rank()));
        events
    }
}

/// A Go or Back at the song time `at`, in the row `row`, counted from 0.
#[derive(Clone, Copy)]
pub(crate) struct Press {
    pub(crate) at: Duration,
    pub(crate) row: u8,
    pub(crate) back: bool,
}

/// A time in which a take has a cue stack on, and what the operator did with it.
pub(crate) struct TakeRun {
    pub(crate) run: Run,
    /// The song time of the action that started it: its start can wait for a beat.
    pub(crate) on: Duration,
    /// The cue of each row of Go and Back at its start.
    pub(crate) cues: [u16; LEVELS],
    pub(crate) presses: Vec<Press>,
    /// The level of its fader, from `on` or before it.
    pub(crate) levels: Levels,
    /// Its layer in the take at its start.
    pub(crate) layer: PassLayer,
}

/// A time in which a take has a cue stack on below the hand.
pub(crate) struct Below {
    pub(crate) look: u16,
    /// The song time of the action that started it, and of its start.
    on: Duration,
    start: Duration,
    stops: Duration,
    /// The song time at which the hand stopped it.
    cut: Duration,
}

impl From<&TakeRun> for Below {
    fn from(of: &TakeRun) -> Self {
        Self {
            look: of.run.look,
            on: of.on,
            start: of.run.start,
            stops: of.run.stops(),
            cut: Duration::MAX,
        }
    }
}

impl Below {
    /// Whether it is on at `at`.
    fn has(&self, at: Duration) -> bool {
        self.start <= at && at < self.stops.min(self.cut)
    }

    /// Whether it is off at `at` only because the hand stopped it.
    pub(crate) fn stopped_at(&self, at: Duration) -> bool {
        self.on <= at && at < self.stops && self.cut <= at
    }
}

/// What happens to a cue stack in the replay.
enum Event {
    /// It starts in this layer of the take.
    On {
        look: u16,
        start: Start,
        layer: PassLayer,
    },
    Off {
        look: u16,
        at_once: bool,
    },
    /// Its fader has the levels of `line`, which starts at the song time beside it. A start by it is
    /// as On.
    Level {
        look: u16,
        line: (Duration, Line),
        layer: PassLayer,
    },
    Step(u16, Press),
    /// Each cue stack stops that is not in a higher layer.
    ReleaseAll {
        layer: PassLayer,
    },
}

impl Event {
    /// The order of the events of one time.
    const fn rank(&self) -> u8 {
        match self {
            Self::Off { .. } | Self::ReleaseAll { .. } => 0,
            Self::On { .. } | Self::Level { .. } => 1,
            Self::Step(..) => 2,
        }
    }
}

/// What the replay must know of the cue stacks of today.
pub(crate) trait Stacks {
    /// When the cue stack starts after a press on its button at `at`.
    fn start(&self, look: u16, at: Duration) -> Duration;
    /// How long it plays when it stops by itself.
    fn pass(&self, look: u16) -> Option<Duration>;
    fn solo_group(&self, look: u16) -> Option<Text>;
}

/// The cue stacks of a take while its events come one after the other.
struct Replay<'a, S> {
    stacks: &'a S,
    runs: Vec<TakeRun>,
    /// The place in `runs` of the last run of each cue stack.
    last: BTreeMap<u16, usize>,
    /// The runs that did not start yet. A start stops the others of its solo group.
    waits: Vec<usize>,
    /// The runs of the take while these events are those of the hand over it.
    below: Vec<Below>,
}

impl<S: Stacks> Replay<'_, S> {
    fn hear(&mut self, at: Duration, event: Event) {
        match event {
            Event::On { look, start, layer } => {
                let level = Line::still(start.level.unwrap_or(u8::MAX));
                let from = self.stacks.start(look, at);
                self.start(look, (at, from, layer), start, (at, level));
            }
            Event::Off { look, at_once } => {
                if let Some(of) = self.last(look) {
                    of.run.stop(at, at_once);
                }
                self.stop_below(at, |other| other == look);
            }
            Event::Level { look, line, layer } => {
                if let Some(of) = self.last(look).filter(|of| at < of.run.stops()) {
                    of.levels.push(line.0, line.1);
                } else if !(self.below.iter()).any(|of| of.look == look && of.has(at)) {
                    self.start(look, (at, at, layer), Start::default(), line);
                }
            }
            Event::Step(look, press) => {
                let on = |of: &&mut TakeRun| of.run.start <= at && at < of.run.stops();
                if let Some(of) = self.last(look).filter(on) {
                    of.presses.push(press);
                }
            }
            Event::ReleaseAll { layer } => {
                for of in &mut self.runs {
                    if !of.layer.stays((at, &layer)) {
                        of.run.stop(at, true);
                    }
                }
                self.stop_below(at, |_| true);
            }
        }
    }

    /// The hand stops each cue stack at `at` that the take below has on and that `which` gives.
    fn stop_below(&mut self, at: Duration, which: impl Fn(u16) -> bool) {
        for of in (self.below.iter_mut()).filter(|of| of.on <= at && which(of.look)) {
            of.cut = of.cut.min(at);
        }
    }

    /// The cue stack `look` starts at `from` after an action at `on`, in the layer `layer`,
    /// and its fader has the levels of `line`. It takes the place of the run that it has.
    fn start(
        &mut self,
        look: u16,
        (on, from, layer): (Duration, Duration, PassLayer),
        start: Start,
        (at, line): (Duration, Line),
    ) {
        if let Some(of) = self.last(look) {
            of.run.stop(on, true);
        }
        self.stop_below(on, |other| other == look);
        let age = ms(start.age);
        let end = (self.stacks.pass(look)).map_or(Duration::MAX, |pass| {
            from.saturating_add(pass.saturating_sub(age))
        });
        let mut levels = Levels::default();
        levels.push(at, line);
        self.last.insert(look, self.runs.len());
        self.waits.push(self.runs.len());
        self.runs.push(TakeRun {
            run: Run {
                age,
                full: (start.full).map_or(Duration::MAX, |full| on.saturating_add(ms(full))),
                ..Run::new(look, from, end)
            },
            on,
            cues: start.cues,
            presses: Vec::new(),
            levels,
            layer,
        });
    }

    fn last(&mut self, look: u16) -> Option<&mut TakeRun> {
        self.runs.get_mut(*self.last.get(&look)?)
    }

    /// Each run whose start came up to `at` stops the others of its solo group.
    fn launch(&mut self, at: Duration) {
        let mut starts: Vec<(Duration, u16, PassLayer)> = Vec::new();
        self.waits.retain(|place| {
            let of = self.runs.get(*place);
            let comes = of.filter(|of| of.run.start <= at);
            starts.extend(
                comes
                    .filter(|of| of.run.plays())
                    .map(|of| (of.run.start, of.run.look, of.layer.clone())),
            );
            of.is_some() && comes.is_none()
        });
        starts.sort_by_key(|(start, ..)| *start);
        for (start, look, layer) in starts {
            let Some(group) = self.stacks.solo_group(look) else {
                continue;
            };
            for (other, place) in &self.last {
                if *other != look
                    && self.stacks.solo_group(*other) == Some(group)
                    && let Some(of) = self.runs.get_mut(*place)
                    && of.run.start <= start
                    && !of.layer.stays((start, &layer))
                {
                    of.run.stop(start, false);
                }
            }
            let stacks = self.stacks;
            self.stop_below(start, |other| {
                other != look && stacks.solo_group(other) == Some(group)
            });
        }
    }
}
