//! Record live (RECORD-LIVE): what the hands do while the Playhead of the open song runs becomes a
//! take of the song.
//!
//! ```text
//! the front: what each press did, and when --> Told --+
//! RecordLive { on }, and its show -------------> Told --+--> Recorder --> View --> each picture
//! each picture: the Playhead, the cue stacks that run -+       |
//!                                                              +--> a pass that ended --> 1 edit: the take
//! ```
//!
//! The tick thread does nothing for it. A press has its song time from the Playhead of the first
//! picture that has what the press did. A pass is one run of the Playhead forward: Pause, a jump, a
//! loop, reverse and another song end it. All passes that one use of Record live gives a song go into 1 take, and they
//! are 1 step of Undo. A quit ends the pass too: the take goes straight into the show that the last
//! save writes (QUIT-KEEPS-TAKE). New, Open and a copy end it too, before the last save of the show
//! that they leave.
//!
//! While a pass runs, the show file gets it after each action and each half second, as a take that ends
//! there ([`show::Kept::follow_recording`]). So a crash or a power cut keeps it up to that moment.

use crate::show::Recording;
use crate::{Api, Edited, Picture, Turn, admit};
use cue_stacks::{Deed, Pass};
use engine::{Arrived, Done, Hand, What};
use engine_core::{BLACKOUT, GROUP_MASTER, MASTER, NameChange, Play, Playhead, Refusal, Text};
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot, watch};
use wire::Recorded;

/// A Playhead that is this far from its course jumped. A deck that follows its pitch stays nearer.
const JUMP: Duration = Duration::from_millis(250);

/// The show file gets the pass that runs again after this time with no action, so it has how long
/// the hand held the last ones. It is shorter than the time for which the window still shows
/// "saving…" after a save, so the window does not change back and forth.
const HELD: Duration = Duration::from_millis(500);

/// What the recorder hears, in the order in which it happened.
pub(crate) enum Told {
    /// Record live turns on or off in the show `show_id`. `answer` hears `Stale` when the recorder is
    /// in another show, and nothing changes.
    On {
        on: bool,
        show_id: u32,
        answer: oneshot::Sender<Result<(), Refusal>>,
    },
    Done(Vec<Done>),
    /// Another show opens.
    Leaves(Leaves),
}

/// The pass that runs ends and goes into the show that the desk leaves.
pub(crate) struct Leaves {
    /// Hears when the show has the pass.
    stored: oneshot::Sender<()>,
    /// Closes once the other show is open or refused. No pass changes the show until then.
    decided: oneshot::Receiver<()>,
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

    /// Turns Record live `on` or off in the show `show_id`: `None` once the server stops.
    pub(crate) async fn turn(&self, on: bool, show_id: u32) -> Option<Result<(), Refusal>> {
        let (answer, hears) = oneshot::channel();
        self.tell(Told::On {
            on,
            show_id,
            answer,
        });
        hears.await.ok()
    }

    /// Puts the pass that runs into its take before another show opens. A later pass waits until the
    /// caller drops what this gives.
    pub(crate) async fn leave(&self) -> oneshot::Sender<()> {
        let (stored, hears) = oneshot::channel();
        let (decides, decided) = oneshot::channel();
        self.tell(Told::Leaves(Leaves { stored, decided }));
        // A recorder that stopped has no pass.
        let _ = hears.await;
        decides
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
    /// Takes the newest picture, and that Record live `turns` on or off. Gives the passes that ended.
    fn hear(&mut self, turns: Option<bool>, picture: &Picture) -> Vec<Run> {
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
            if let What::Did(deed) = done.what.clone() {
                self.press(seen.playhead.at(done.at), deed, picture);
            }
            named(ended.as_mut(), done);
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
            match done.what.clone() {
                What::Did(deed) => self.press(at, deed, picture),
                What::Moved => ended = ended.or(self.end(at)),
            }
            named(ended.as_mut(), done);
        }
        ended
    }

    /// The engine stops or leaves the show at the engine time `now`, and gives the pass that ends.
    /// What no picture has yet has its place on the course of the last one.
    fn stop(&mut self, now: Duration, picture: &Picture) -> Option<Run> {
        let last = self.last?;
        let waiting = std::mem::take(&mut self.waiting);
        let ended = self.on_course(last, &Vec::from(waiting), picture);
        let ended = ended.or(self.end(last.playhead.at(now)));
        self.tail = self.recorded();
        ended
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
                let on = matches!(done.what, What::Did(Deed::On { stack: number, .. }) if number == stack);
                let level =
                    matches!(done.what, What::Did(Deed::Level { stack: number, .. }) if number == stack);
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
        for (number, play) in plays {
            let (level, cues) = (play.level, play.active.cues);
            self.press(
                at,
                Deed::Shows {
                    stack: number,
                    level,
                    cues,
                },
                picture,
            );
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
            run.pass.press(at, deed, |stack| name_of(picture, stack));
        }
    }

    /// The pass that runs, as if it ended on the course of the Playhead now.
    fn so_far(&self) -> Option<Run> {
        let (last, run) = (self.last?, self.run.as_ref()?);
        let mut pass = run.pass.clone();
        pass.end(last.place());
        (!pass.is_empty()).then_some(Run {
            song: run.song,
            pass,
        })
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

/// The name of the cue stack `stack` in `picture`.
pub(crate) fn name_of(picture: &Picture, stack: u16) -> Text {
    (picture.cues.iter())
        .find(|saved| saved.stack == stack)
        .map_or_else(Text::default, |saved| saved.name)
}

/// What the recorder hears, and what it did not take yet.
struct Hears {
    told: mpsc::UnboundedReceiver<Told>,
    /// What came while a pass went into its take: it is before all of `told`.
    later: VecDeque<Told>,
}

impl Hears {
    async fn next(&mut self) -> Option<Told> {
        match self.later.pop_front() {
            None => self.told.recv().await,
            told => told,
        }
    }

    fn now(&mut self) -> Option<Told> {
        self.later.pop_front().or_else(|| self.told.try_recv().ok())
    }

    /// The new names in all that came up to now. The recorder still takes each of them.
    fn names(&mut self) -> impl Iterator<Item = NameChange> {
        while let Ok(told) = self.told.try_recv() {
            self.later.push_back(told);
        }
        (self.later.iter())
            .filter_map(|told| match told {
                Told::Done(done) => Some(done),
                Told::On { .. } | Told::Leaves(_) => None,
            })
            .flatten()
            .filter_map(name_in)
    }
}

/// The new name that `done` gave.
const fn name_in(done: &Done) -> Option<NameChange> {
    match done.what {
        What::Did(Deed::Named(change)) => Some(change),
        What::Did(_) | What::Moved => None,
    }
}

/// A pass that `ended` has the new name that `done` gave after its end.
fn named(ended: Option<&mut Run>, done: &Done) {
    if let (Some(run), Some(change)) = (ended, name_in(done)) {
        run.pass.rename(change);
    }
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
    /// While another show opens: the next pass waits for this.
    leaving: Option<oneshot::Receiver<()>>,
    /// The actions of the pass that the show file gets, and the engine time of that. `None` while it
    /// gets no pass.
    written: Option<(Arc<[Recorded]>, Duration)>,
}

impl Takes {
    /// The next pass goes into a new take, as a new step of Undo.
    fn next(&mut self) {
        self.step = self.step.wrapping_add(1);
        self.last = None;
    }

    /// Whether another show opens now.
    fn leaves(&mut self) -> bool {
        use oneshot::error::TryRecvError::Empty;
        let undecided = |decided: &mut oneshot::Receiver<()>| decided.try_recv() == Err(Empty);
        let leaves = self.leaving.as_mut().is_some_and(undecided);
        if !leaves {
            self.leaving = None;
        }
        leaves
    }

    /// The show file gets what `recorder` has up to now. A pass that ended is in the show already, so
    /// the file needs it no more.
    fn write(&mut self, api: &Api, recorder: &Recorder, show_id: u32) {
        if self.leaves() {
            return;
        }
        if recorder.run.is_some()
            && let (Some((actions, at)), Some(seen)) = (&self.written, recorder.last)
            && Arc::ptr_eq(actions, &recorder.tail)
            && seen.now.saturating_sub(*at) < HELD
        {
            return;
        }
        let run = recorder.last.zip(recorder.so_far());
        if run.is_none() && self.written.is_none() {
            return;
        }
        self.written = (run.as_ref()).map(|(seen, _)| (Arc::clone(&recorder.tail), seen.now));
        let last = self.last;
        api.change_kept(|kept| {
            let recording = run.map(|(_, Run { song, pass })| {
                let last = last.filter(|(of, _)| *of == song).map(|(_, take)| take);
                let take = kept.show().take_for(&song, last);
                Recording { song, take, pass }
            });
            kept.follow_recording(show_id, recording)
        });
    }
}

/// Records until the engine stops. A pass that runs then ends there, and is in its take when this
/// returns.
pub(crate) async fn keep(api: Arc<Api>, told: mpsc::UnboundedReceiver<Told>) {
    let later = VecDeque::new();
    let mut hears = Hears { told, later };
    let mut life = api.life.subscribe();
    let mut pictures = api.pictures.clone();
    let mut show_id = pictures.borrow().show_id;
    let mut recorder = Recorder::default();
    let mut takes = Takes {
        hand: api.hand().await,
        step: 0,
        last: None,
        passes: 0,
        leaving: None,
        written: None,
    };
    let mut stops = false;
    loop {
        let told = if stops {
            hears.now()
        } else {
            tokio::select! {
                biased;
                _ = life.wait_for(|life| life.ending()) => {
                    stops = true;
                    continue;
                }
                told = hears.next() => told,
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
        let (mut turns, mut answers, mut leaves) = (None, None, None);
        match told {
            Some(Told::On {
                on,
                show_id: of,
                answer,
            }) => {
                let turned = if of == show_id {
                    turns = Some(on);
                    Ok(())
                } else {
                    Err(Refusal::Stale)
                };
                answers = Some((answer, turned));
            }
            Some(Told::Done(done)) => recorder.waiting.extend(done),
            Some(Told::Leaves(left)) => leaves = Some(left),
            None => {}
        }
        let mut ended = recorder.hear(turns, &picture);
        if let Some(at) = recorder.begun.take() {
            let held = (api.turn(Turn::Press).await.publisher.sender).programmer();
            recorder.holds(at, held, &picture);
        }
        if last || leaves.is_some() {
            // the stop takes these too, and only for a pass that runs
            for change in recorder.waiting.iter().filter_map(name_in) {
                (ended.iter_mut()).for_each(|run| run.pass.rename(change));
            }
            ended.extend(recorder.stop(api.waits.now(), &picture));
        }
        let (on, tail) = (recorder.on, Arc::clone(&recorder.tail));
        let begins = on && !was;
        if begins {
            takes.next();
        }
        if ended.is_empty() {
            // before the view, so no client sees an action while the show counts as saved
            takes.write(&api, &recorder, show_id);
        }
        api.record_live.view.send_if_modified(|view| {
            let refused = view.refused.filter(|_| !begins);
            let next = View { on, refused, tail };
            let changed = *view != next;
            *view = next;
            changed
        });
        if let Some((answer, turned)) = answers {
            let _ = answer.send(turned);
        }
        for run in ended {
            takes.passes = takes.passes.wrapping_add(1);
            let mut names = || {
                let waiting = recorder.waiting.iter().filter_map(name_in);
                waiting.chain(hears.names()).collect()
            };
            let refused = store(&api, &mut takes, &mut pictures, show_id, &run, &mut names).await;
            let refused = refused.map(|reason| (takes.passes, reason));
            (api.record_live.view)
                .send_if_modified(|view| std::mem::replace(&mut view.refused, refused) != refused);
        }
        takes.write(&api, &recorder, show_id);
        if let Some(Leaves { stored, decided }) = leaves {
            takes.leaving = Some(decided);
            let _ = stored.send(());
        }
        if last {
            return;
        }
    }
}

/// Puts `run` into the take of this use of Record live. Gives the reason when the song cannot play
/// it: then the take is in the show and does not play. `names` gives the new names since the end of
/// the pass, so the pass has the names of the show that it goes into.
async fn store(
    api: &Api,
    takes: &mut Takes,
    pictures: &mut watch::Receiver<Arc<Picture>>,
    show_id: u32,
    run: &Run,
    names: &mut (dyn FnMut() -> Vec<NameChange> + Send),
) -> Option<Refusal> {
    if let Some(decided) = takes.leaving.take() {
        let _ = decided.await;
    }
    let song = run.song;
    if takes.last.is_some_and(|(of, _)| of != song) {
        takes.next();
    }
    let last = takes.last.map(|(_, take)| take);
    let mut life = api.life.subscribe();
    let mut refused = None;
    loop {
        let mut pass = run.pass.clone();
        let base = {
            let front = api.turn(Turn::Edit).await;
            if front.publisher.show_id != show_id {
                return refused;
            }
            // each change of the show before this turn is told already
            names().into_iter().for_each(|change| pass.rename(change));
            if !api.running() {
                // The front admits nothing more, so the pass goes straight to the last save.
                api.change_kept(|kept| {
                    let take = kept.show().take_for(&song, last);
                    while let Err(reason) = kept.record(song, take, &pass, refused.is_none()) {
                        if refused.replace(reason).is_some() {
                            return false;
                        }
                    }
                    takes.last = Some((song, take));
                    true
                });
                return refused;
            }
            front.publisher.sender.base()
        };
        let take = base.show().take_for(&song, last);
        let plays = refused.is_none();
        let by = (takes.hand, Some(takes.step));
        let arrived = Arrived {
            at: api.waits.now(),
            from: None,
            ago: None,
        };
        let stored = admit(api, base, by, arrived, show_id, move |base| {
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
