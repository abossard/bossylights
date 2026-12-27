//! Record live (RECORD-LIVE): what the hands do while the Playhead of the open song runs becomes a
//! take of the song.
//!
//! ```text
//! the front: what each press did, and when --> Told --+
//! RecordLive { on } --------------------------> Told --+--> Recorder --> View --> each picture
//! each picture: the Playhead, the cue stacks that run -+       |
//!                                                              +--> a pass that ended --> 1 edit: the take
//! ```
//!
//! The tick thread does nothing for it. A press has its song time from the Playhead of the first
//! picture that has what the press did. A pass is one run of the Playhead forward: Pause, a jump, a
//! loop, reverse and another song end it. All passes that one use of Record live gives a song go into 1 take, and they
//! are 1 step of Undo. A quit ends the pass too: the take goes straight into the show that the last
//! save writes (QUIT-KEEPS-TAKE).

use crate::{Api, Edited, Picture, Turn, admit};
use engine::{Arrived, Done, Hand, What};
use engine_core::{BLACKOUT, GROUP_MASTER, MASTER, Play, Playhead, Refusal, Text};
use looks::{Deed, Pass};
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use wire::Recorded;

/// A Playhead that is this far from its course jumped. A deck that follows its pitch stays nearer.
const JUMP: Duration = Duration::from_millis(250);

/// What the recorder hears, in the order in which it happened.
pub(crate) enum Told {
    /// Record live turns on or off.
    On(bool),
    Done(Vec<Done>),
}

/// Record live as a picture shows it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct View {
    pub(crate) on: bool,
    /// Why the song does not play a pass, and the number of this pass. So the next pass with the same
    /// reason is another view, and each page drops the actions of the pass.
    pub(crate) refused: Option<(u32, Refusal)>,
    /// The actions of the pass that runs, each at its number.
    pub(crate) tail: Arc<[Recorded]>,
}

/// The way to the recorder, and what it shows. Only [`keep`] changes the view.
pub(crate) struct RecordLive {
    told: mpsc::UnboundedSender<Told>,
    view: watch::Sender<View>,
}

impl RecordLive {
    pub(crate) fn new() -> (Self, mpsc::UnboundedReceiver<Told>) {
        let (told, hears) = mpsc::unbounded_channel();
        let view = watch::channel(View::default()).0;
        (Self { told, view }, hears)
    }

    pub(crate) fn watch(&self) -> watch::Receiver<View> {
        self.view.subscribe()
    }

    /// The recorder is gone only once the server stops.
    pub(crate) fn tell(&self, told: Told) {
        let _ = self.told.send(told);
    }
}

/// A pass and the audio hash of its song.
struct Run {
    song: [u8; 32],
    pass: Pass,
}

/// The song time on the course of a Playhead at an engine time.
#[derive(Clone, Copy)]
struct Seen {
    playhead: Playhead,
    now: Duration,
}

impl Seen {
    fn of(picture: &Picture) -> Self {
        Self {
            playhead: picture.snapshot.performance().playhead(),
            now: picture.snapshot.now(),
        }
    }

    fn place(self) -> Duration {
        self.playhead.at(self.now)
    }

    /// Whether the Playhead ran on from here to `next` with no jump, no loop, no hold and not in
    /// reverse.
    fn runs_on_to(self, next: Self) -> bool {
        let expected = self.playhead.at(next.now);
        next.playhead.runs_forward()
            && self.place() <= next.place()
            && expected.abs_diff(next.place()) <= JUMP
    }
}

/// What the presses and the pictures came to so far. It changes nothing outside itself.
#[derive(Default)]
struct Recorder {
    on: bool,
    run: Option<Run>,
    /// The actions of `run`, made again when it changes.
    tail: Arc<[Recorded]>,
    /// The picture before.
    last: Option<Seen>,
    /// What no picture has yet.
    waiting: VecDeque<Done>,
    /// The song time at which the pass started that does not know yet what the programmer holds.
    begun: Option<Duration>,
}

impl Recorder {
    /// Takes what came, and the newest picture. Gives the passes that ended.
    fn hear(&mut self, told: Option<Told>, picture: &Picture) -> Vec<Run> {
        let turns = match told {
            Some(Told::On(on)) => Some(on),
            Some(Told::Done(done)) => {
                self.waiting.extend(done);
                None
            }
            None => None,
        };
        let mut ended: Vec<Run> = self.see(picture).into_iter().collect();
        if let Some(on) = turns.filter(|on| *on != self.on) {
            ended.extend(self.turn(on));
            // the Playhead can run already
            ended.extend(self.see(picture));
        }
        ended
    }

    /// Takes `picture`, and gives the pass that ended.
    fn see(&mut self, picture: &Picture) -> Option<Run> {
        let seen = Seen::of(picture);
        let last = self.last.replace(seen).unwrap_or(seen);
        let applied = picture.snapshot.applied();
        let has = (self.waiting).partition_point(|done| done.sent <= applied);
        let done: Vec<Done> = self.waiting.drain(..has).collect();
        let moved = done
            .iter()
            .rposition(|done| matches!(done.what, What::Moved));
        // what happened up to the last move has its place on the course before it
        let (before, after) = done.split_at(moved.map_or(0, |at| at + 1));
        let mut ended = self.on_course(last, before, picture);
        if !last.runs_on_to(seen) {
            ended = ended.or(self.end(last.place()));
        }
        let starts = self.on && self.run.is_none() && seen.playhead.runs_forward();
        if starts {
            let from = before.last().map_or(seen.now, |moved| moved.at);
            self.start(from, seen.playhead, after, picture);
        }
        for done in after {
            if let What::Did(deed) = done.what {
                self.press(seen.playhead.at(done.at), deed, picture);
            }
        }
        if starts || ended.is_some() || !done.is_empty() {
            self.tail = self.recorded();
        }
        ended
    }

    /// `done` has its place on the course of `last`. Gives the pass that a move ends.
    fn on_course(&mut self, last: Seen, done: &[Done], picture: &Picture) -> Option<Run> {
        let mut ended = None;
        for done in done {
            let at = last.playhead.at(done.at);
            match done.what {
                What::Did(deed) => self.press(at, deed, picture),
                What::Moved => ended = ended.or(self.end(at)),
            }
        }
        ended
    }

    /// The engine stops at the engine time `now`, and gives the pass that ends. What no picture has
    /// yet has its place on the course of the last one: no picture comes for it.
    fn stop(&mut self, now: Duration, picture: &Picture) -> Option<Run> {
        let last = self.last?;
        let waiting = std::mem::take(&mut self.waiting);
        let ended = self.on_course(last, &Vec::from(waiting), picture);
        ended.or(self.end(last.playhead.at(now)))
    }

    /// Record live turns `on` or off, and gives the pass that ends.
    fn turn(&mut self, on: bool) -> Option<Run> {
        self.on = on;
        let at = self.last.filter(|_| !on)?.place();
        let ended = self.end(at);
        self.tail = self.recorded();
        ended
    }

    /// A pass starts at the engine time `from`: each cue stack that runs is on from there, with the
    /// level of its fader and its cues. What `after` changes comes after the start.
    fn start(&mut self, from: Duration, playhead: Playhead, after: &[Done], picture: &Picture) {
        let Some(song) = playhead.song() else {
            return;
        };
        let new = |stack: u16, play: &Play| {
            after.iter().any(|done| {
                let on = matches!(done.what, What::Did(Deed::On { look, .. }) if look == stack);
                let level =
                    matches!(done.what, What::Did(Deed::Level { look, .. }) if look == stack);
                // a fader can start it too
                on || level && play.begun > from
            })
        };
        let mut plays: Vec<_> = (picture.snapshot.active_plays())
            .filter(|play| play.state.plays())
            .filter_map(|play| Some((play.stack()?, play)))
            .filter(|(stack, play)| !new(*stack, play))
            .collect();
        plays.sort_unstable_by_key(|(_, play)| play.order);
        let on = plays.iter().map(|&(stack, play)| {
            let age = from.saturating_sub(play.begun);
            (stack, name_of(picture, stack), age)
        });
        let at = playhead.at(from);
        let phases = picture.phases_of(&song).cloned();
        let pass = (Pass::starting(at, on).in_song(phases)).with_masters(at, masters_of(picture));
        self.run = Some(Run { song, pass });
        self.begun = Some(at);
        for (look, play) in plays {
            let (level, cues) = (play.level, play.steps.cues);
            self.press(at, Deed::Shows { look, level, cues }, picture);
        }
    }

    /// The programmer held what `held` gives when the pass started at `at`.
    fn holds(&mut self, at: Duration, held: Vec<Deed>, picture: &Picture) {
        for deed in held {
            self.press(at, deed, picture);
        }
        self.tail = self.recorded();
    }

    fn press(&mut self, at: Duration, deed: Deed, picture: &Picture) {
        if let Some(run) = &mut self.run {
            run.pass.press(at, deed, |look| name_of(picture, look));
        }
    }

    fn end(&mut self, at: Duration) -> Option<Run> {
        let mut run = self.run.take()?;
        run.pass.end(at);
        (!run.pass.is_empty()).then_some(run)
    }

    fn recorded(&self) -> Arc<[Recorded]> {
        let actions = self.run.iter().flat_map(|run| run.pass.actions());
        (0..)
            .zip(actions)
            .map(|(number, (thing, action))| Recorded {
                number,
                thing,
                at: action.at,
                did: action.did,
            })
            .collect()
    }
}

/// The masters, and Blackout when it is on, as the hand has them in `picture`. A master that the
/// take gives its level already is not in it.
fn masters_of(picture: &Picture) -> Vec<Deed> {
    let state = picture.snapshot.performance();
    let hand = |slot: usize| state.take_level(slot).is_none();
    let grand = hand(MASTER).then_some(Deed::Master {
        level: state.master,
    });
    let blackout = (state.blackout && hand(BLACKOUT)).then_some(Deed::Blackout { on: true });
    let groups = picture.patch.group_masters(&state.group_masters);
    let groups = (GROUP_MASTER..).zip(groups).filter_map(|(slot, master)| {
        let group = Text::new(master.group).filter(|_| hand(slot))?;
        let level = master.level;
        Some(Deed::GroupMaster { group, level })
    });
    grand.into_iter().chain(blackout).chain(groups).collect()
}

/// The name of the cue stack `look` in `picture`.
pub(crate) fn name_of(picture: &Picture, look: u16) -> Text {
    (picture.looks.iter())
        .find(|saved| saved.look == look)
        .map_or_else(Text::default, |saved| saved.name)
}

/// The take of this use of Record live.
struct Takes {
    /// The recorder's own hand, so that its steps of Undo join no other.
    hand: Hand,
    /// The number of the step of Undo.
    step: u32,
    /// The song and the number of the take, once the first pass is in it.
    last: Option<([u8; 32], u16)>,
    /// How many passes ended.
    passes: u32,
}

impl Takes {
    /// The next pass goes into a new take, as a new step of Undo.
    fn next(&mut self) {
        self.step = self.step.wrapping_add(1);
        self.last = None;
    }
}

/// Records until the engine stops. A pass that runs then ends there, and is in its take when this
/// returns.
pub(crate) async fn keep(api: Arc<Api>, mut told: mpsc::UnboundedReceiver<Told>) {
    let mut life = api.life.subscribe();
    let mut pictures = api.pictures.clone();
    let mut show_id = pictures.borrow().show_id;
    let mut recorder = Recorder::default();
    let mut takes = Takes {
        hand: api.hand().await,
        step: 0,
        last: None,
        passes: 0,
    };
    let mut stops = false;
    loop {
        let told = if stops {
            told.try_recv().ok()
        } else {
            tokio::select! {
                biased;
                _ = life.wait_for(|life| life.ending()) => {
                    stops = true;
                    continue;
                }
                told = told.recv() => told,
                changed = pictures.changed() => {
                    stops = changed.is_err();
                    None
                }
            }
        };
        // Each act before the stop is in the channel already.
        let last = stops && told.is_none();
        let picture = Arc::clone(&pictures.borrow_and_update());
        if picture.show_id != show_id {
            show_id = picture.show_id;
            recorder = Recorder::default();
            takes.next();
            api.record_live.view.send_replace(View::default());
        }
        let was = recorder.on;
        let mut ended = recorder.hear(told, &picture);
        if let Some(at) = recorder.begun.take() {
            let held = (api.turn(Turn::Press).await.publisher.sender).programmer();
            recorder.holds(at, held, &picture);
        }
        if last {
            ended.extend(recorder.stop(api.waits.now(), &picture));
        }
        let (on, tail) = (recorder.on, Arc::clone(&recorder.tail));
        let begins = on && !was;
        if begins {
            takes.next();
        }
        api.record_live.view.send_if_modified(|view| {
            let refused = view.refused.filter(|_| !begins);
            let next = View { on, refused, tail };
            let changed = *view != next;
            *view = next;
            changed
        });
        for run in ended {
            takes.passes = takes.passes.wrapping_add(1);
            let refused = store(&api, &mut takes, &mut pictures, show_id, &run).await;
            let refused = refused.map(|reason| (takes.passes, reason));
            (api.record_live.view)
                .send_if_modified(|view| std::mem::replace(&mut view.refused, refused) != refused);
        }
        if last {
            return;
        }
    }
}

/// Puts `run` into the take of this use of Record live. Gives the reason when the song cannot play
/// it: then the take is in the show and does not play.
async fn store(
    api: &Api,
    takes: &mut Takes,
    pictures: &mut watch::Receiver<Arc<Picture>>,
    show_id: u32,
    run: &Run,
) -> Option<Refusal> {
    let song = run.song;
    if takes.last.is_some_and(|(of, _)| of != song) {
        takes.next();
    }
    let last = takes.last.map(|(_, take)| take);
    let mut life = api.life.subscribe();
    let mut refused = None;
    loop {
        let base = {
            let front = api.turn(Turn::Edit).await;
            if front.publisher.show_id != show_id {
                return refused;
            }
            if !api.running() {
                // The front admits nothing more, so the pass goes straight to the last save.
                api.patch.send_modify(|kept| {
                    let take = kept.looks().take_for(&song, last);
                    while let Err(reason) = kept.record(song, take, &run.pass, refused.is_none()) {
                        if refused.replace(reason).is_some() {
                            return;
                        }
                    }
                    takes.last = Some((song, take));
                });
                return refused;
            }
            front.publisher.sender.base()
        };
        let take = base.looks().take_for(&song, last);
        let (pass, plays) = (run.pass.clone(), refused.is_none());
        let by = (takes.hand, Some(takes.step));
        let arrived = Arrived {
            at: api.waits.now(),
            from: None,
            ago: None,
        };
        let stored = admit(api, base, by, arrived, show_id, &mut None, move |base| {
            Ok(base.prepare_take(song, take, &pass, plays))
        })
        .await;
        match stored {
            Edited::Begun(_) => {
                takes.last = Some((song, take));
                return refused;
            }
            Edited::Failed => return refused,
            // the engine stops, or another edit came first
            Edited::Stopped | Edited::Refused(Refusal::Stale) => {}
            Edited::Refused(reason) if plays => refused = Some(reason),
            // no room in this frame: a take is never lost
            Edited::Refused(_) => {
                tokio::select! {
                    _ = life.wait_for(|life| life.ending()) => {}
                    changed = pictures.changed() => if changed.is_err() { return refused },
                }
            }
        }
    }
}
