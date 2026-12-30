//! Doctor (DOCTOR): it does the checks of the real rig with the operator. This task owns the run,
//! the permission of a rehearsal, the results and the limits of the operator.
//!
//! ```text
//! pictures --> Watch (doctor_watch.rs) --> events --+
//! desk windows --> acts of the operator ------------+--> Run --> results.jsonl, only facts
//! the view Engine --> missed frames                 |            own.rules, his limits
//!                                                   +--> what each window shows: wire::Doctor
//!                                                   +--> now.json, the results for an agent
//! normal work --> doctor_work.rs --> memories and facts of the desk alone --> results.jsonl
//! ```
//!
//! The rules of a check and its result are calculations (`projection::check`). The task has no
//! timer: a picture or an act of the operator wakes it.

use crate::doctor_watch::{Named, Watch, kind_name, outputs, outputs_of, rig};
use crate::doctor_work::{Listener, MISSES, listeners, outcome};
use crate::record_live::name_of;
use crate::rules_file::replace;
use crate::songs::in_list;
use crate::{Api, DoctorFolders, Picture, engine_view};
use engine::{DoctorWaits, Hand, Sender};
use engine_core::record::{Condition, Need, Part, PartKind};
use engine_core::{Light, Playback, Refusal, SavedCue};
use projection::Question;
use projection::check::{
    Ask, Check, Checks, ENGINE, Entry, Event, Fact, Form, Judged, JudgedPart, Kept, Mark, Memory,
    Moment, Now, Permit, Results, Run, Seen, Standing, Step, Takes, Verdict, judge,
};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, Write};
use std::iter;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::{mpsc, oneshot};
use wire::{
    DeviceState, Doctor as Shown, DoctorAct, DoctorAnswer, DoctorCheck, DoctorForm, DoctorFound,
    DoctorGroup, DoctorLater, DoctorLeft, DoctorLimit, DoctorNow, DoctorPart, DoctorPermit,
    DoctorQuestion, DoctorResult, DoctorRule, DoctorStep, DoctorStuck, DoctorTonight,
};

/// The question of a press on Keep this, and its answers.
const WRONG: &str = "What was wrong?";
const WRONGS: [&str; 4] = ["Too dark", "Late", "Wrong light", "My mistake"];

/// What the operator did, and where the outcome goes: `false` when the engine could not write.
pub(crate) struct Act {
    /// Who did it, and what. `None`: Doctor only looks at the picture of now.
    did: Option<(Hand, DoctorAct)>,
    done: oneshot::Sender<Result<bool, Refusal>>,
}

/// Gives `act` to Doctor. The answer comes when the file has what the engine stores of it.
pub(crate) async fn act(api: &Api, hand: Hand, act: DoctorAct) -> Result<bool, Refusal> {
    give(api, Some((hand, act))).await
}

/// Returns when Doctor saw the picture of now, and at once with no Doctor. Virtual time can go on
/// before Doctor looks, and then Doctor misses what a person did.
#[cfg(debug_assertions)]
pub(crate) async fn looked(api: &Api) {
    let _ = give(api, None).await;
}

async fn give(api: &Api, did: Option<(Hand, DoctorAct)>) -> Result<bool, Refusal> {
    let (done, answer) = oneshot::channel();
    // With no Doctor nobody hears it.
    api.doctor_acts
        .send(Act { did, done })
        .map_err(|_| Refusal::NotACommand)?;
    answer.await.unwrap_or(Ok(false))
}

/// Runs until the engine stops. With no folders the desk has no Doctor.
pub(crate) async fn run(
    api: Arc<Api>,
    mut acts: mpsc::UnboundedReceiver<Act>,
    folders: Option<DoctorFolders>,
) {
    let Some(folders) = folders else { return };
    let opened = tokio::task::spawn_blocking(move || Doctor::open(&folders));
    let Ok(mut doctor) = opened.await else { return };
    let mut pictures = api.pictures.clone();
    pictures.mark_changed();
    let mut life = api.life.subscribe();
    loop {
        let said = tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            Some(said) = acts.recv() => Some(said),
            Ok(()) = pictures.changed() => None,
        };
        // An act of the operator is about the desk of now, as each other request.
        if said.is_some() {
            api.newest().await;
        }
        let picture = Arc::clone(&pictures.borrow_and_update());
        let news = doctor.look(&api, &picture).await | doctor.light(&api).await;
        let (did, done) = said.map_or((None, None), |said| (said.did, Some(said.done)));
        let answer = match did {
            Some((hand, act)) => {
                let answer = doctor.take(&api, &picture, hand, act).await;
                doctor.light(&api).await;
                doctor.show(&api, &picture).await;
                answer
            }
            None => {
                if news {
                    doctor.show(&api, &picture).await;
                }
                Ok(true)
            }
        };
        if let Some(done) = done {
            let _ = done.send(answer);
        }
    }
}

/// The run of a check that waits for the operator.
struct Active {
    check: String,
    run: Run,
    /// `None` when the operator answers from his memory: then the run has its events.
    watch: Option<Watch>,
    /// The outputs of the check, by number.
    its: Vec<Named>,
    /// The cue stack that gives the light of the check.
    stack: String,
    /// The lights that Doctor lights since the operator permitted it, each with its values. `None`
    /// without a permission.
    lights: Option<Vec<(String, Light)>>,
    /// Why Doctor can have no light, while the run waits for the permission.
    waits: Option<DoctorWaits>,
}

impl Active {
    /// The output of the step that the run is at.
    fn it(&self) -> Option<Named> {
        let name = self.run.it()?;
        let mut its = self.its.iter().copied();
        its.find(|output| output.name() == name)
    }
}

/// A part that the show of tonight plays with, in the state that the view Engine gives it.
#[derive(Clone, Debug, PartialEq)]
struct TonightPart {
    name: String,
    need: Need,
    state: Condition,
}

struct Doctor {
    checks: Checks,
    results: Results,
    folder: PathBuf,
    /// The commit of the engine.
    build: Option<String>,
    /// The checks that hear the normal work. There is none while Doctor keeps no facts of it.
    listeners: Vec<Listener>,
    /// What the file `now.json` has.
    told: Vec<Told>,
    /// The last write failed.
    unwritten: bool,
    active: Option<Active>,
    /// The check that waits for the answer to "Is this a rehearsal?": a new one, or the one that was
    /// open while PERFORM was on.
    asks: Option<String>,
    /// The operator said that this is a rehearsal. It ends with the engine or with PERFORM.
    rehearsal: bool,
    /// Each check that ended while the desk was not as before it, with its output.
    open: Vec<(String, Option<Named>)>,
    /// What the operator said of each part that is not there, for this evening.
    needs: BTreeMap<String, String>,
    last: Option<Last>,
}

/// The result of a check for the next agent (`scripts/doctor.mjs`). It has no name of the rig.
#[derive(Clone, Debug, PartialEq, Serialize)]
struct Told {
    check: String,
    result: Option<Verdict>,
    /// The rules that find a fault, and those whose fault the operator accepted.
    finds: Vec<String>,
    accepted: Vec<String>,
    /// Why the operator has to do it.
    open: Option<String>,
    build: Option<String>,
}

/// What a play plays. The cue stacks come first in the names.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Plays {
    Stack(u16),
    /// The show of the song with this audio hash.
    Song([u8; 32]),
}

impl Plays {
    /// Its name in `picture`, with `the` as the first word of the show of a song.
    fn name(self, picture: &Picture, the: &str) -> String {
        match self {
            Self::Stack(stack) => name_of(picture, stack).as_str().to_owned(),
            Self::Song(song) => in_list(&picture.finds.songs.0, &song).map_or_else(
                || format!("{the} show of a song"),
                |(_, song)| format!("{the} show of {}", song.title.as_str()),
            ),
        }
    }
}

/// What the last picture had of what Doctor shows.
struct Last {
    performs: bool,
    blackout: bool,
    plays: Vec<Plays>,
    patch: Arc<rig::Patch>,
    project: engine_core::Project,
    /// The way of each light and each output, from the patch and the project.
    rig: Arc<BTreeMap<String, String>>,
    cues: Arc<[SavedCue]>,
    /// The state of each input that the show uses, and of each output.
    inputs: engine_view::Inputs,
    outputs: Vec<(Named, Condition)>,
    /// The parts that the show plays with, those that it needs first.
    parts: Vec<TonightPart>,
}

impl Last {
    fn of(picture: &Picture, before: Option<&Self>) -> Self {
        let performance = picture.snapshot.performance();
        let state = |output: Named| {
            let state = picture.snapshot.output(output.number);
            (
                output,
                state.map_or(Condition::Absent, Condition::of_output),
            )
        };
        let same_rig = |before: &&Self| {
            Arc::ptr_eq(&before.patch, &picture.patch) && before.project == picture.project
        };
        let rig = before
            .filter(same_rig)
            .map_or_else(|| Arc::new(rig(picture)), |before| Arc::clone(&before.rig));
        let before = before.map_or(&[][..], |before| &before.inputs);
        let mut plays: Vec<_> = (picture.snapshot.active_plays())
            .filter(|play| play.state.runs())
            .filter_map(|play| match play.song {
                Some(song) => (performance.lit(&song))
                    .filter(|lit| lit.level() > 0)
                    .map(|_| Plays::Song(song)),
                None => play.stack().map(Plays::Stack),
            })
            .collect();
        plays.sort_unstable();
        let outputs: Vec<_> = outputs(picture).map(state).collect();
        let inputs = engine_view::inputs(picture, before).0;
        Self {
            performs: performance.playhead().perform(),
            blackout: picture.snapshot.blackout(),
            plays,
            patch: Arc::clone(&picture.patch),
            project: picture.project.clone(),
            rig,
            cues: Arc::clone(&picture.cues),
            parts: Self::parts(picture, &outputs, &inputs),
            outputs,
            inputs,
        }
    }

    fn parts(
        picture: &Picture,
        outputs: &[(Named, Condition)],
        inputs: &engine_view::Inputs,
    ) -> Vec<TonightPart> {
        let outputs = outputs.iter();
        let outputs = outputs.map(|&(output, state)| (Part::output(output.number), state));
        let parts = outputs.chain(inputs.iter().copied());
        parts
            .filter_map(|(part, state)| {
                Some(TonightPart {
                    name: part_name(part, picture),
                    need: part.kind.row().need?,
                    state,
                })
            })
            .collect()
    }

    fn same(&self, other: &Self) -> bool {
        self.outputs == other.outputs
            && self.inputs == other.inputs
            && self.parts == other.parts
            && self.performs == other.performs
            && self.blackout == other.blackout
            && self.plays == other.plays
            && Arc::ptr_eq(&self.rig, &other.rig)
            && Arc::ptr_eq(&self.cues, &other.cues)
    }
}

fn results_in(folder: &Path) -> PathBuf {
    folder.join("results.jsonl")
}

fn told_in(folder: &Path) -> PathBuf {
    folder.join("now.json")
}

fn limits_in(folder: &Path) -> PathBuf {
    folder.join("own.rules")
}

/// Adds the line of `entry` to the file of the results.
fn add_line(folder: &Path, entry: &Entry) -> io::Result<()> {
    fs::create_dir_all(folder)?;
    let mut file = File::options()
        .append(true)
        .create(true)
        .open(results_in(folder))?;
    let mut line = serde_json::to_string(entry)?;
    line.push('\n');
    file.write_all(line.as_bytes())
}

impl Doctor {
    /// Reads the checks, the limits of the operator and the facts of his checks.
    fn open(folders: &DoctorFolders) -> Self {
        let files = fs::read_dir(&folders.checks).into_iter().flatten();
        let texts = files.filter_map(|file| {
            let path = file.ok()?.path();
            let ending = path.extension()?.to_str()?;
            let name = path.file_name()?.to_str()?.to_owned();
            (["check", "rules"].contains(&ending)).then_some((name, fs::read_to_string(path).ok()?))
        });
        let mut texts: Vec<_> = texts.collect();
        texts.sort();
        let mut checks = Checks::parse(&texts);
        for error in &checks.errors {
            eprintln!("bossylights-engine: Doctor: {error}");
        }
        if let Ok(own) = fs::read_to_string(limits_in(&folders.own)) {
            checks.limits.read_own(&own);
        }
        let mut results = Results::default();
        let lines = fs::read_to_string(results_in(&folders.own)).unwrap_or_default();
        for entry in lines
            .lines()
            .filter_map(|line| serde_json::from_str(line).ok())
        {
            results.add(&checks, entry);
        }
        Self {
            checks,
            results,
            folder: folders.own.clone(),
            build: folders.build.clone(),
            listeners: Vec::new(),
            told: Vec::new(),
            unwritten: false,
            active: None,
            asks: None,
            rehearsal: false,
            open: Vec::new(),
            needs: BTreeMap::new(),
            last: None,
        }
    }

    /// Keeps `entry` and writes its line. `false` when the engine could not write.
    async fn keep(&mut self, entry: Entry) -> bool {
        let (folder, line) = (self.folder.clone(), entry.clone());
        let written = tokio::task::spawn_blocking(move || add_line(&folder, &line)).await;
        self.results.add(&self.checks, entry);
        self.wrote(written)
    }

    fn wrote(&mut self, written: Result<io::Result<()>, tokio::task::JoinError>) -> bool {
        let written = written.map_err(io::Error::other).flatten();
        if let Err(error) = &written {
            eprintln!("bossylights-engine: cannot write the results of Doctor: {error}");
        }
        self.unwritten = written.is_err();
        written.is_ok()
    }

    /// Takes what is new in `picture`. `true` when the windows can show something else.
    async fn look(&mut self, api: &Api, picture: &Picture) -> bool {
        let now = Last::of(picture, self.last.as_ref());
        let before = self.last.as_ref();
        let mut news = !before.is_some_and(|before| before.same(&now));
        let performs = now.performs;
        let performed = before.is_some_and(|before| before.performs);
        let same_rig = before.is_some_and(|before| Arc::ptr_eq(&before.rig, &now.rig));
        self.last = Some(now);
        if performs {
            (self.rehearsal, self.asks) = (false, None);
        } else if performed {
            // The permission of the rehearsal ended with PERFORM.
            let takes = |id: &String| {
                self.checks
                    .get(id)
                    .is_some_and(|check| check.takes.is_some())
            };
            let runs = self.active.as_ref().filter(|active| active.watch.is_some());
            self.asks = runs.map(|active| active.check.clone()).filter(takes);
        }
        if !performs
            && self.asks.is_none()
            && let Some(mut active) = self.active.take()
        {
            let (turn, it) = (active.run.it().map(str::to_owned), active.it());
            if let Some(watch) = &mut active.watch {
                for mut event in watch.see(picture, &api.sends, turn.as_deref()) {
                    news = true;
                    let check = self.checks.get(&active.check);
                    let lost_at = watch.lost_at(turn.as_deref());
                    add_missed(api, picture, check, it, lost_at, &mut event).await;
                    active.run.hear(event);
                }
            }
            self.active = Some(active);
            self.end_run(api, picture).await;
        }
        // The events of a run are not of the normal work.
        if !self.results.facts() || (self.active.is_some() && !performs) {
            self.listeners.clear();
        } else {
            if self.listeners.is_empty() || !same_rig {
                self.listeners = listeners(&self.checks, picture, &api.sends);
            }
            news |= self.hear(api, picture).await;
        }
        if performed && !performs {
            self.decide(api, picture).await;
            news = true;
        }
        let open = self.open.len();
        self.open.retain(|(check, it)| {
            let check = self.checks.get(check);
            check.is_some_and(|check| {
                check
                    .after
                    .iter()
                    .any(|(seen, _)| !holds(*seen, *it, picture))
            })
        });
        news || open != self.open.len()
    }

    /// Keeps what the normal work gave for the memory of the operator. `true` when it gave
    /// something.
    async fn hear(&mut self, api: &Api, picture: &Picture) -> bool {
        let mut listeners = std::mem::take(&mut self.listeners);
        let heard: Vec<_> = (listeners.iter_mut())
            .flat_map(|listener| listener.hear(picture, &api.sends))
            .collect();
        self.listeners = listeners;
        let mut news = false;
        for heard in heard {
            let Some(check) = self.checks.get(&heard.check) else {
                continue;
            };
            let mut event = heard.event;
            add_missed(
                api,
                picture,
                Some(check),
                heard.it,
                heard.lost_at,
                &mut event,
            )
            .await;
            let before = self.results.left(&check.id);
            let memory = Memory::with(check, before, event, now_ms(), heard.expects);
            if let Some(memory) = memory.filter(|memory| self.wants(check, memory)) {
                let check = check.id.clone();
                self.keep(Entry::Left { check, memory }).await;
                news = true;
            }
        }
        news
    }

    /// Whether `memory` can say something that the operator did not say of `check`.
    fn wants(&self, check: &Check, memory: &Memory) -> bool {
        let kept = self.results.get(&check.id);
        if check.by_light {
            return memory.has_light(|light| !self.saw(check, kept, light));
        }
        kept.is_none_or(|kept| kept.at < memory.at)
    }

    /// Whether the operator answered each question of `check` for the light `light`.
    fn saw(&self, check: &Check, kept: Option<&Kept>, light: &str) -> bool {
        let last = self.last.as_ref().zip(kept);
        last.is_some_and(|(last, kept)| check.saw(kept, light, &last.rig))
    }

    /// What waits for the memory of the operator: each check with its events.
    fn left(&self) -> impl Iterator<Item = (&Check, &Memory)> {
        self.checks.iter().filter_map(|check| {
            let memory = self.results.left(&check.id)?;
            self.wants(check, memory).then_some((check, memory))
        })
    }

    /// Decides what the desk can decide alone from the normal work. While PERFORM is on, it waits.
    /// `false` when the engine could not write.
    async fn decide(&mut self, api: &Api, picture: &Picture) -> bool {
        if !self.results.facts() || self.last.as_ref().is_some_and(|last| last.performs) {
            return true;
        }
        let Some((worked, lost)) = engine_view::worked(api).await else {
            return true;
        };
        let new = |check: &Check| {
            let outcome = outcome(check, picture, &worked, lost)?;
            let before = self.results.get(&check.id);
            let same = before.is_some_and(|before| before.outcome == outcome);
            (!same).then(|| (check.id.clone(), outcome))
        };
        let alone = self.checks.iter().filter(|check| check.alone());
        let new: Vec<_> = alone.filter_map(new).collect();
        let mut written = true;
        for (check, outcome) in new {
            written &= self.ended(check, outcome).await;
        }
        written
    }

    /// Keeps the facts of the run when it ended.
    async fn end_run(&mut self, api: &Api, picture: &Picture) -> bool {
        let ended = |active: &mut Active| active.run.ended().is_some();
        let Some(active) = self.active.take_if(ended) else {
            return true;
        };
        self.asks = None;
        let Active {
            check, run, its, ..
        } = active;
        // Nothing has to say why: with a full queue the front keeps the place of this end.
        let _ = api.at_front(Sender::end_doctor).await;
        if active.watch.is_some() {
            self.open.retain(|(open, _)| *open != check);
            // A check with no output has 1 thing that it can leave open.
            let mut its: Vec<_> = its.into_iter().map(Some).collect();
            if its.is_empty() {
                its.push(None);
            }
            let left = its.into_iter().map(|it| (check.clone(), it));
            self.open.extend(left);
        }
        let outcome = run.ended().cloned().unwrap_or_default();
        let written = self.ended(check, outcome).await;
        self.decide(api, picture).await && written
    }

    async fn ended(&mut self, check: String, outcome: projection::check::Outcome) -> bool {
        let (at, build) = (now_ms(), self.build.clone());
        self.keep(Entry::Ended {
            check,
            at,
            outcome,
            build,
        })
        .await
    }

    /// Marks this moment: what plays, and what each output sent last.
    fn mark(&self, api: &Api, picture: &Picture) -> Mark {
        let plays = self.last.as_ref().map_or(&[][..], |last| &last.plays);
        let plays = plays.iter().map(|plays| plays.name(picture, "the"));
        let sent = outputs(picture).map(|output| {
            let bytes = output.last(&api.sends).into_iter();
            let bytes = bytes.map(|byte| format!("{byte:02x}")).collect();
            (output.name(), bytes)
        });
        Mark {
            at: now_ms(),
            plays: plays.filter(|name| !name.is_empty()).collect(),
            outputs: sent.collect(),
            said: None,
        }
    }

    /// Does what the operator asks. `Ok(false)` when the engine could not write.
    async fn take(
        &mut self,
        api: &Api,
        picture: &Picture,
        hand: Hand,
        act: DoctorAct,
    ) -> Result<bool, Refusal> {
        let performs = self.last.as_ref().is_some_and(|last| last.performs);
        match act {
            DoctorAct::Start { check } => {
                let found = self.checks.get(&check).ok_or(Refusal::NotACommand)?;
                if performs {
                    return Err(Refusal::DoctorReads);
                }
                if away(found, picture).is_some() {
                    return Err(Refusal::NoSuchOutput);
                }
                if self.active.is_none() && !found.steps.is_empty() {
                    if found.takes.is_some() && !self.rehearsal {
                        self.asks = Some(check);
                    } else {
                        self.start(api, picture, &check);
                    }
                }
            }
            DoctorAct::Rehearsal { check, yes } => {
                if self.asks.take_if(|asks| *asks == check).is_some() {
                    self.rehearsal = yes;
                    match &mut self.active {
                        Some(active) if !yes => active.run.end(),
                        None if yes => self.start(api, picture, &check),
                        Some(_) | None => {}
                    }
                }
            }
            DoctorAct::Need { part, value } => {
                self.needs.insert(part.clone(), value.clone());
                let at = now_ms();
                let needed = value;
                return Ok(self.keep(Entry::Tonight { part, needed, at }).await);
            }
            DoctorAct::Allow { limit, value } => {
                return self.allow(&limit, value.units()).await;
            }
            DoctorAct::Accept { check, rule, part } => {
                let found = self.checks.get(&check);
                if !found.is_some_and(|check| check.accepts(&rule)) {
                    return Err(Refusal::NotACommand);
                }
                return Ok(self.keep(Entry::Accepted { check, rule, part }).await);
            }
            // What the operator remembers waits for later.
            DoctorAct::End => match &mut self.active {
                Some(active) if active.watch.is_none() => self.active = None,
                Some(active) => active.run.end(),
                None => {}
            },
            DoctorAct::Look => return Ok(self.decide(api, picture).await),
            DoctorAct::Keep => {
                let mark = self.mark(api, picture);
                return Ok(self.keep(Entry::Marked(mark)).await);
            }
            DoctorAct::Facts { on } => return Ok(self.keep(Entry::Facts { on }).await),
            DoctorAct::Remember { .. }
            | DoctorAct::Say { .. }
            | DoctorAct::Answer { .. }
            | DoctorAct::Unseen { .. }
            | DoctorAct::Nothing
            | DoctorAct::Again
            | DoctorAct::Never
                if performs =>
            {
                return Err(Refusal::DoctorReads);
            }
            DoctorAct::Answer { place, value } => {
                if let Some(active) = self.at_step(&place) {
                    match value {
                        DoctorAnswer::Choice(word) => active.run.choose(&word),
                        DoctorAnswer::Lights(lights) => active.run.press(&lights),
                        DoctorAnswer::Percent(percent) => active.run.slide(percent),
                    }
                }
            }
            DoctorAct::Light => {
                let permit = |sender: &mut Sender| sender.permit_doctor(hand);
                match self.works() {
                    Some(active) if matches!(active.run.now(), Some(Now::Permit)) => {
                        api.at_front(permit).await.unwrap_or(Ok(()))?;
                        active.run.permit();
                        active.lights = Some(Vec::new());
                    }
                    Some(_) | None => {}
                }
            }
            DoctorAct::Remember { check } => {
                let found = self.checks.get(&check).ok_or(Refusal::NotACommand)?;
                let memory = self.results.left(&check).ok_or(Refusal::NotACommand)?;
                if self.active.is_none() {
                    self.asks = None;
                    // The memory is of 1 output.
                    let mut its = outputs_of(picture, found);
                    its.retain(|output| memory.it() == Some(&output.name()));
                    self.active = Some(Active {
                        run: Run::remember(found, memory.clone()),
                        check,
                        watch: None,
                        its,
                        stack: String::new(),
                        lights: None,
                        waits: None,
                    });
                }
            }
            DoctorAct::Say { at, value } => {
                let mark = self.results.marks().iter().find(|mark| mark.at == at);
                let mark = mark.filter(|_| WRONGS.contains(&value.as_str()));
                let mut mark = mark.ok_or(Refusal::NotACommand)?.clone();
                mark.said = Some(value);
                return Ok(self.keep(Entry::Marked(mark)).await);
            }
            DoctorAct::Unseen { place } => {
                if let Some(active) = self.at_step(&place) {
                    active.run.unseen();
                }
            }
            DoctorAct::Nothing => self.run(|run| run.nothing(false)),
            DoctorAct::Again => self.run(|run| run.nothing(true)),
            DoctorAct::Never => self.run(Run::never),
        }
        Ok(self.end_run(api, picture).await)
    }

    fn run(&mut self, act: impl FnOnce(&mut Run)) {
        if let Some(active) = self.works() {
            act(&mut active.run);
        }
    }

    /// The run, when the operator can work in it: it waits for nobody to say that this is a
    /// rehearsal.
    fn works(&mut self) -> Option<&mut Active> {
        self.active.as_mut().filter(|_| self.asks.is_none())
    }

    /// The run, while it is at the step `place`: a second press of an answer is no answer for the
    /// next step.
    fn at_step(&mut self, place: &str) -> Option<&mut Active> {
        self.works().filter(|active| active.run.place() == place)
    }

    async fn allow(&mut self, limit: &str, value: f64) -> Result<bool, Refusal> {
        if !self.checks.limits.allow(limit, value) {
            return Err(Refusal::NotACommand);
        }
        let (folder, text) = (self.folder.clone(), self.checks.limits.own_text());
        let written = tokio::task::spawn_blocking(move || {
            fs::create_dir_all(&folder)?;
            replace(&limits_in(&folder), &text)
        });
        let written = written.await;
        Ok(self.wrote(written))
    }

    fn start(&mut self, api: &Api, picture: &Picture, id: &str) {
        let Some(check) = self.checks.get(id) else {
            return;
        };
        let its = outputs_of(picture, check);
        let watch = Watch::new(picture, &api.sends, check, &its);
        let expects = watch.expects(picture);
        let unseen = self.unseen(picture, check);
        let mut wanted: Vec<&str> = (expects.lights.iter().map(String::as_str))
            .filter(|light| unseen.contains(light))
            .collect();
        if wanted.is_empty() {
            wanted = expects.lights.iter().map(String::as_str).collect();
        }
        let stack = stack_for(picture, &wanted);
        self.open.retain(|(open, _)| open != id);
        self.asks = None;
        self.active = Some(Active {
            run: Run::start(check, watch.has().as_slice(), expects, now_ms()),
            check: id.to_owned(),
            watch: Some(watch),
            its,
            stack,
            lights: None,
            waits: None,
        });
    }

    /// Gives the light of the step, or ends the light when no step has one. The front ends it too:
    /// then the run waits until the operator permits it again. `true` when the windows can show
    /// something else.
    async fn light(&mut self, api: &Api) -> bool {
        let Some(active) = &mut self.active else {
            return false;
        };
        if matches!(active.run.now(), Some(Now::Permit)) {
            let waits = api.at_front(Sender::doctor_waits).await.flatten();
            return std::mem::replace(&mut active.waits, waits) != waits;
        }
        let Some(sent) = &mut active.lights else {
            return false;
        };
        let lights = active.run.lights();
        let lit = |sender: &mut Sender| {
            if lights != *sent {
                // A refusal is a full queue: the next picture tries it again.
                sender.light_doctor(&lights)?;
                *sent = lights;
            }
            Ok::<_, Refusal>(sender.doctor_is_permitted())
        };
        if !matches!(api.at_front(lit).await, Some(Ok(false))) {
            return false;
        }
        active.lights = None;
        active.run.dark();
        Box::pin(self.light(api)).await;
        true
    }

    /// Gives the windows what they show, and the next agent the results, when they changed.
    async fn show(&mut self, api: &Api, picture: &Picture) {
        let shown = Arc::new(self.shown(picture));
        let told: Vec<_> = (shown.checks.iter())
            .map(|check| self.told_of(check))
            .collect();
        if told != self.told {
            let folder = self.folder.clone();
            self.told.clone_from(&told);
            let written = tokio::task::spawn_blocking(move || {
                fs::create_dir_all(&folder)?;
                replace(&told_in(&folder), &serde_json::to_string(&told)?)
            });
            if let Err(error) = written.await.map_err(io::Error::other).flatten() {
                eprintln!("bossylights-engine: cannot write the results for an agent: {error}");
            }
        }
        api.doctor.send_if_modified(|last| {
            let changed = last.as_ref() != Some(&shown);
            if changed {
                *last = Some(shown);
            }
            changed
        });
    }

    fn shown(&self, picture: &Picture) -> Shown {
        let plays = plays_now(picture, self.last.as_ref().map_or(&[], |last| &last.plays));
        let tonight = self.tonight(picture);
        let stays: Vec<_> = (self.open.iter())
            .filter_map(|(id, it)| Some((self.checks.get(id)?, *it)))
            .flat_map(|(check, it)| check.after.iter().map(move |after| (check, after, it)))
            .filter(|(_, (seen, _), it)| !holds(*seen, *it, picture))
            .map(|(check, (_, says), it)| fill(says, "", &it_name(check, it)))
            .collect();
        let later = self.later();
        Shown {
            open: self.one_thing(&tonight, !stays.is_empty(), later.len()),
            reads: self.last.as_ref().is_some_and(|last| last.performs),
            unwritten: self.unwritten,
            stays,
            now: self.now(&plays),
            next: (self.checks.iter())
                .filter(|check| check.when.contains(&Moment::Rehearsal))
                .filter(|check| !check.steps.is_empty() && away(check, picture).is_none())
                .find(|check| self.due(check).is_some())
                .map(|check| check.id.clone()),
            checks: (self.checks.iter())
                .map(|check| self.shown_check(check, &tonight, &plays, picture))
                .collect(),
            tonight,
            found: self.found(),
            later,
            facts: self.results.facts(),
            build: self.build.clone(),
        }
    }

    fn told_of(&self, check: &DoctorCheck) -> Told {
        let rules = || check.result.iter().flat_map(|result| &result.rules);
        let with = |standing| {
            let has = |rule: &&DoctorRule| rule.parts.iter().any(|part| part.standing == standing);
            rules().filter(has).map(|rule| rule.name.clone()).collect()
        };
        let kept = self.results.get(&check.id);
        Told {
            check: check.id.clone(),
            result: check.result.as_ref().map(|result| result.verdict),
            finds: with(Standing::Fault),
            accepted: with(Standing::Accepted),
            open: check.news.clone(),
            build: kept.map_or_else(|| self.build.clone(), |kept| kept.build.clone()),
        }
    }

    /// The build of facts, in words, and the build of this engine when it is another one.
    fn build_in_words(&self, build: Option<&String>) -> String {
        let words = |build: Option<&String>| {
            build.map_or_else(
                || "a development build".to_owned(),
                |build| format!("build {build}"),
            )
        };
        let now = self.build.as_ref();
        if build == now {
            format!("On {}.", words(build))
        } else {
            format!("On {}. This is {}.", words(build), words(now))
        }
    }

    /// The faults that the desk found alone.
    fn found(&self) -> Vec<DoctorFound> {
        let alone = self.checks.iter().filter(|check| check.alone());
        let found = alone.filter_map(|check| {
            let judged = self.judged(check)?;
            let mut parts = (judged.rules.iter())
                .flat_map(|rule| rule.parts.iter().map(move |part| (rule, part)))
                .filter(|(_, part)| part.standing == Standing::Fault);
            let (rule, part) = parts.next()?;
            Some(DoctorFound {
                id: check.id.clone(),
                name: check.name.clone(),
                says: match (&part.many, &check.last) {
                    (Some(many), Some((_, word))) => {
                        format!("{} of {} {word} came late", many.over, many.of)
                    }
                    _ => sentence(part, &rule.says),
                },
            })
        });
        found.collect()
    }

    /// What the normal work left for later, the newest one last. The questions before the show have
    /// their own place.
    fn later(&self) -> Vec<DoctorLater> {
        let left = self
            .left()
            .filter(|(check, _)| !check.when.contains(&Moment::Show));
        let left = left.map(|(check, memory)| DoctorLater {
            at: memory.at,
            says: memory.in_words(),
            what: DoctorLeft::Check(check.id.clone()),
        });
        let marks = self.results.marks().iter().map(|mark| DoctorLater {
            at: mark.at,
            says: "You pressed Keep this".to_owned(),
            what: DoctorLeft::Mark {
                plays: match mark.plays.as_slice() {
                    [] => "No cue stack played.".to_owned(),
                    plays => format!("It played: {}.", plays.join(", ")),
                },
                question: DoctorQuestion {
                    text: WRONG.to_owned(),
                    unseen: String::new(),
                    form: DoctorForm::Choice(
                        (WRONGS.iter())
                            .map(|&word| (word.to_owned(), word.to_owned()))
                            .collect(),
                    ),
                },
            },
        });
        let mut later: Vec<_> = left.chain(marks).collect();
        later.sort_by_key(|each| each.at);
        later
    }

    /// The names of the lights that nobody saw in `check`: a question of it has no answer for them.
    fn unseen<'a>(&self, picture: &'a Picture, check: &Check) -> Vec<&'a str> {
        let kept = self.results.get(&check.id);
        let fixtures = picture.patch.lit_fixtures();
        let of = fixtures.filter(|light| check.takes_light(light.pixels, light.excluded));
        of.map(|fixture| fixture.name)
            .filter(|light| !self.saw(check, kept, light))
            .collect()
    }

    /// Why the operator has to do `check`, or do it again.
    fn due<'a>(&'a self, check: &'a Check) -> Option<&'a str> {
        let last = self.last.as_ref()?;
        check.due(self.results.get(&check.id), &last.rig)
    }

    /// The 1 thing that is open, for the button Doctor.
    fn one_thing(&self, tonight: &DoctorTonight, stays: bool, later: usize) -> String {
        if let Some(active) = &self.active {
            return active.run.place();
        }
        if stays {
            return "Not as before".to_owned();
        }
        match tonight {
            DoctorTonight::NotRight(result) => {
                let mut parts = result.rules.iter().flat_map(|rule| &rule.parts);
                let part = parts.next().map_or("", |part| &part.part);
                format!("Not right: {part}")
            }
            DoctorTonight::Question { part, .. } => format!("Open: {part}"),
            _ if later > 0 => format!("From the show: {later}"),
            DoctorTonight::Remembered { check: id, .. } | DoctorTonight::Check(id) => {
                let check = self.checks.get(id);
                let name = check.map_or("", |check| &check.name);
                let wrong = check.is_some_and(|check| self.is_wrong(check));
                format!("{}: {name}", if wrong { "Not right" } else { "Open" })
            }
            DoctorTonight::Ready { .. } => "Ready".to_owned(),
        }
    }

    fn judged(&self, check: &Check) -> Option<Judged> {
        let kept = self.results.get(&check.id)?;
        Some(judge(check, kept, &self.checks.limits))
    }

    fn is_wrong(&self, check: &Check) -> bool {
        (self.judged(check)).is_some_and(|judged| judged.verdict == Verdict::NotRight)
    }

    /// The checks before the show, in their order: a part that is not there, a question, and the
    /// first check that has a fault or is open.
    fn tonight(&self, picture: &Picture) -> DoctorTonight {
        let before = || (self.checks.iter()).filter(|check| check.when.contains(&Moment::Show));
        let evening = before().find_map(|check| Some((check, check.ask.as_ref()?)));
        if let Some((check, ask)) = evening {
            let result = self.evening(check);
            if result.verdict == Verdict::NotRight {
                return DoctorTonight::NotRight(result);
            }
            let absent = |part: &&TonightPart| {
                part.need == Need::Optional && part.state == Condition::Absent
            };
            let mut parts = self.parts().iter().filter(absent);
            if let Some(part) = parts.find(|part| !self.needs.contains_key(&part.name)) {
                return DoctorTonight::Question {
                    part: part.name.clone(),
                    question: DoctorQuestion {
                        text: ask.text.replace("{part}", &part.name),
                        unseen: UNSEEN.to_owned(),
                        form: DoctorForm::Choice(ask.choices().to_vec()),
                    },
                };
            }
        }
        let remembered = |&(check, memory): &(&Check, &Memory)| {
            check.when.contains(&Moment::Show) && memory.is_whole(check)
        };
        if let Some((check, memory)) = self.left().find(remembered) {
            return DoctorTonight::Remembered {
                check: check.id.clone(),
                at: memory.at,
                says: memory.in_words(),
                questions: check.questions().count(),
            };
        }
        let lights = picture.patch.lit_fixtures().next().is_some();
        let open = before().find(|check| {
            let due = lights && self.due(check).is_some();
            !check.steps.is_empty() && (due || self.is_wrong(check))
        });
        if let Some(check) = open {
            return DoctorTonight::Check(check.id.clone());
        }
        let by_light = before().find(|check| check.by_light && lights);
        DoctorTonight::Ready {
            says: self.ready(by_light.map(|check| self.unseen(picture, check))),
        }
    }

    /// What the desk knows when nothing is open. `unseen` has the lights that nobody saw in
    /// Blackout, and is `None` when the patch has no light.
    fn ready(&self, unseen: Option<Vec<&str>>) -> String {
        let absent = self
            .parts()
            .iter()
            .filter(|part| part.state == Condition::Absent);
        let mut says: Vec<_> = absent
            .map(|part| {
                let asked = self.needs.contains_key(&part.name);
                let need = if asked {
                    " You do not need it tonight."
                } else {
                    ""
                };
                format!("{} is not there.{need}", part.name)
            })
            .collect();
        if says.is_empty() {
            says.push("All parts are there.".to_owned());
        }
        says.push(match unseen.as_deref() {
            None => "The patch has no light.".to_owned(),
            Some([]) => "You saw each light in Blackout.".to_owned(),
            Some(unseen) => format!("Not seen in Blackout: {}.", unseen.join(", ")),
        });
        says.join(" ")
    }

    fn parts(&self) -> &[TonightPart] {
        self.last.as_ref().map_or(&[], |last| &last.parts)
    }

    /// The result of the show of tonight: each part that was there and is gone, from the view
    /// Engine, and each part that is not there and that the operator needs.
    fn evening(&self, check: &Check) -> DoctorResult {
        let absent = self
            .parts()
            .iter()
            .filter(|part| part.state == Condition::Absent);
        let answers = absent.filter_map(|part| {
            let word = self.needs.get(&part.name)?;
            Some((part.name.as_str(), word.as_str()))
        });
        let judged = judge(check, &check.tonight(answers), &self.checks.limits);
        let build = self.build_in_words(self.build.as_ref());
        let mut result = shown_result(check, judged, None, build);
        result.reach = "The desk looked at each part that the show plays with.".to_owned();
        let lost = self
            .parts()
            .iter()
            .filter(|part| part.state == Condition::Lost);
        let parts: Vec<_> = lost
            .map(|part| DoctorPart {
                part: part.name.clone(),
                says: format!("{} is not connected.", part.name),
                standing: Standing::Fault,
                accept: false,
            })
            .collect();
        if !parts.is_empty() {
            result.verdict = Verdict::NotRight;
            let rule = DoctorRule {
                name: "Not connected".to_owned(),
                parts,
                limits: Vec::new(),
                open: None,
            };
            result.rules.insert(0, rule);
        }
        result
    }

    fn now(&self, plays: &str) -> DoctorNow {
        let asks = (self.asks.as_ref()).and_then(|id| Some((id, self.checks.get(id)?)));
        if let Some((id, check)) = asks {
            return DoctorNow::Rehearsal {
                check: id.clone(),
                name: check.name.clone(),
                can: can(check).to_owned(),
                plays: plays.to_owned(),
            };
        }
        let now = |active: &Active| {
            let Active { run, stack, .. } = active;
            let check = self.checks.get(&active.check)?;
            let it = it_name(check, active.it());
            let count = run.count();
            let named = |text: &str| fill(text, stack, &it).replace("{count}", &count.to_string());
            let step = DoctorStep {
                name: check.name.clone(),
                place: run.place(),
                does: None,
                look: String::new(),
                until: None,
                permit: None,
                others: Vec::new(),
                stuck: None,
                question: None,
                memory: run.memory(),
            };
            let (at, stuck, ask) = match run.now()? {
                Now::Permit => {
                    let permit = check.permit.as_ref()?;
                    let button = named(&permit.button);
                    return Some(DoctorStep {
                        does: Some(permit_in_words(&button, active.waits)),
                        look: "The lights, not this screen.".to_owned(),
                        permit: Some(shown_permit(permit, button, active.waits, plays)),
                        ..step
                    });
                }
                Now::Do { step, stuck } => (step, stuck, None),
                Now::Ask { step, ask } => (step, false, Some(ask)),
            };
            let others = run.heard().iter().filter(|seen| Some(**seen) != at.until);
            // A step with no event has its question at once.
            let does = (ask.is_none() || at.until.is_none()).then(|| named(&at.does));
            Some(DoctorStep {
                does,
                look: named(&at.look),
                until: at.until.map(|until| until.in_words(&it)),
                others: others.map(|seen| seen.in_words(&it)).collect(),
                stuck: stuck.then(|| DoctorStuck {
                    missing: run.not_seen().unwrap_or_default(),
                    tries: at.tries.as_deref().map(named),
                    ends: if at.never.is_some() {
                        Verdict::NotRight
                    } else {
                        Verdict::NotKnown
                    },
                }),
                question: ask.map(|ask| DoctorQuestion {
                    text: named(&ask.text),
                    unseen: UNSEEN.to_owned(),
                    form: form(ask, run),
                }),
                ..step
            })
        };
        let step = self.active.as_ref().and_then(now);
        step.map_or(DoctorNow::Nothing, |step| DoctorNow::Step(Box::new(step)))
    }

    fn shown_check(
        &self,
        check: &Check,
        tonight: &DoctorTonight,
        plays: &str,
        picture: &Picture,
    ) -> DoctorCheck {
        let kept = self.results.get(&check.id);
        // With light on, the check does not ask for light.
        let lit = self
            .last
            .as_ref()
            .is_some_and(|last| !last.plays.is_empty());
        let steps = (check.steps.iter()).filter(|step| !(lit && step.until == Some(Seen::Light)));
        let permits = check.permit.iter().map(|permit| permit.says.clone());
        let result = if check.ask.is_some() {
            let asks = matches!(tonight, DoctorTonight::Question { .. });
            (!asks).then(|| self.evening(check))
        } else {
            let judged = self.judged(check);
            judged.zip(kept).map(|(judged, kept)| {
                let build = self.build_in_words(kept.build.as_ref());
                shown_result(check, judged, Some(kept.at), build)
            })
        };
        let news = match &check.last {
            Some((count, word)) => {
                let needs = format!("The desk needs {count} {word} of normal work");
                result.is_none().then_some(needs)
            }
            // The show of tonight has its answer for this evening.
            None if check.ask.is_some() && result.is_some() => None,
            None => self.due(check).map(ToOwned::to_owned),
        };
        let its = outputs_of(picture, check);
        // A step that names the output is there for each output of the check.
        let names_it = |step: &Step| step.does.contains("{it}");
        let turns = if steps.clone().any(names_it) {
            its.len().max(1)
        } else {
            1
        };
        let steps = (0..turns).flat_map(|at| {
            let it = it_name(check, its.get(at).copied());
            let own = steps.clone().filter(move |step| step.is_in_turn(at));
            own.map(move |step| fill(&step.does, "a cue stack", &it))
        });
        DoctorCheck {
            id: check.id.clone(),
            name: check.name.clone(),
            group: if check.alone() {
                DoctorGroup::Alone
            } else if check.when.contains(&Moment::Show) {
                DoctorGroup::Show
            } else {
                DoctorGroup::Rehearsal
            },
            news,
            time: check.time.clone(),
            does: permits.chain(steps).collect(),
            can: format!("{plays} {}", can(check)),
            away: away(check, picture),
            result,
        }
    }
}

/// The time in ms since 1970.
fn now_ms() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |time| {
        u64::try_from(time.as_millis()).unwrap_or(u64::MAX)
    })
}

/// Whether the desk is in the state `seen` now, for a check on the output `it`.
fn holds(seen: Seen, it: Option<Named>, picture: &Picture) -> bool {
    match seen {
        // Only the watch of a run knows it, and no check has to leave it.
        Seen::Light => true,
        Seen::Blackout(on) => picture.snapshot.blackout() == on,
        // An output that the operator removed is not open.
        Seen::Connected(there) => it.is_none_or(|it| {
            it.runs(picture) == there || outputs(picture).all(|output| output != it)
        }),
    }
}

/// The name of a part that the show plays with, as the view Engine shows it.
fn part_name(part: Part, picture: &Picture) -> String {
    let mut outputs = outputs(picture);
    let output = outputs.find(|output| part == Part::output(output.number));
    if let Some(output) = output {
        return output.name();
    }
    if part.kind == PartKind::Controller {
        let mut used = picture.finds.place.controllers();
        let lost = picture
            .finds
            .place
            .controllers()
            .find(|each| each.state == DeviceState::Lost);
        let name = lost.or_else(|| used.next()).map(|each| each.name.clone());
        return name.unwrap_or("MIDI controller".to_owned());
    }
    if part.kind == PartKind::VirtualDj {
        return "VirtualDJ".to_owned();
    }
    if part.kind == PartKind::Audio {
        return "Audio input".to_owned();
    }
    part.kind.row().word.to_owned()
}

/// Adds to `event`, the return of a device, the frames that the other outputs missed since it went,
/// when `check` has a rule for them.
async fn add_missed(
    api: &Api,
    picture: &Picture,
    check: Option<&Check>,
    it: Option<Named>,
    lost_at: Option<Duration>,
    event: &mut Event,
) {
    let measures = check.is_some_and(|check| check.measures("missed"));
    if event.seen == Seen::Connected(true) && measures {
        event.facts.extend(missed(api, picture, it, lost_at).await);
    }
}

/// For each other output that runs, whether it missed frames since `from`: a finding of the view
/// Engine. With no such rule the outputs have no fact.
async fn missed(
    api: &Api,
    picture: &Picture,
    it: Option<Named>,
    from: Option<Duration>,
) -> Vec<Fact> {
    let view = engine_view::ask(api, Question::default()).await;
    let Some((view, from)) = view.zip(from) else {
        return Vec::new();
    };
    if view.answer.rules.iter().all(|rule| **rule != *MISSES) {
        return Vec::new();
    }
    let from = u64::try_from(from.as_millis()).unwrap_or(u64::MAX);
    let others = outputs(picture).filter(|output| Some(*output) != it && output.runs(picture));
    others
        .map(|output| {
            let part = Part::output(output.number);
            let incidents = view.answer.incidents.iter();
            let findings = incidents.flat_map(|incident| &incident.findings);
            let missed = findings.filter(|finding| {
                finding.part == part && &*finding.rule == MISSES && finding.end > from
            });
            let missed = u32::try_from(missed.count()).unwrap_or(u32::MAX);
            Fact::measured("missed", &output.name(), f64::from(missed))
        })
        .collect()
}

/// The output that `check` needs and that is not there: one that lost its device, or the first one
/// when none runs.
fn away(check: &Check, picture: &Picture) -> Option<String> {
    check.on.as_ref()?;
    let outputs = outputs_of(picture, check);
    // An output that was just added has no frame yet, so it does not run, and it is not lost.
    let lost = outputs.iter().find(|output| output.lost(picture));
    if lost.is_none() && outputs.iter().any(|output| output.runs(picture)) {
        return None;
    }
    Some(it_name(check, lost.or(outputs.first()).copied()))
}

/// The name of the output of `check`: `output`, or the name of its kind when the show has none.
fn it_name(check: &Check, output: Option<Named>) -> String {
    output.map_or_else(
        || kind_name(check.on.as_deref().unwrap_or_default()).to_owned(),
        Named::name,
    )
}

/// The cue stack with a button whose first cue lights the most of `lights`.
fn stack_for(picture: &Picture, lights: &[&str]) -> String {
    let buttons = picture.buttons.iter();
    let lit = |stack: u16| {
        let mut rows = picture.cues.iter().filter(|saved| saved.stack == stack);
        rows.next().map_or(0, |saved| {
            let by = picture.patch.lit_by(&saved.cue);
            lights.iter().filter(|light| by.contains(**light)).count()
        })
    };
    let stacks = buttons
        .filter(|button| button.playback == Playback::Button)
        .map(|button| (lit(button.stack), button.stack));
    // Of 2 with the same number of lights, the first one.
    let most = stacks
        .filter(|&(lights, _)| lights > 0)
        .max_by_key(|&(lights, stack)| (lights, std::cmp::Reverse(stack)));
    most.map_or_else(
        || "a cue stack".to_owned(),
        |(_, stack)| name_of(picture, stack).as_str().to_owned(),
    )
}

/// `text` with the names of the open show, and without the brackets around the name of a control.
fn fill(text: &str, stack: &str, it: &str) -> String {
    let text = text.replace(['[', ']'], "");
    text.replace("{stack}", stack).replace("{it}", it)
}

/// "Cue stack 1 and Cue stack 2 play now."
fn plays_now(picture: &Picture, plays: &[Plays]) -> String {
    let names: Vec<_> = (["The"].into_iter().chain(iter::repeat("the")))
        .zip(plays)
        .map(|(the, plays)| plays.name(picture, the))
        .collect();
    match names.as_slice() {
        [] => "No cue stack plays now.".to_owned(),
        [one] => format!("{one} plays now."),
        [first @ .., last] => format!("{} and {last} play now.", first.join(", ")),
    }
}

/// What the check can take away.
fn can(check: &Check) -> &'static str {
    match check.takes {
        Some(Takes::Light) => "The lights go dark.",
        Some(Takes::Connection) => "Lights can go dark.",
        Some(Takes::Sound) => "The music stops.",
        None => "",
    }
}

/// What the operator does so that Doctor can light the lights.
fn permit_in_words(button: &str, waits: Option<DoctorWaits>) -> String {
    let first = match waits {
        None => return format!("Press {button}."),
        Some(DoctorWaits::Plays) => "Press Release all in Execute.",
        Some(DoctorWaits::Master) => "Set the Grand Master to 100%.",
        Some(DoctorWaits::Blackout) => "Press Blackout.",
        Some(DoctorWaits::Perform) => "Turn PERFORM off.",
    };
    format!("{first} Then Doctor can light the lights.")
}

fn shown_permit(
    permit: &Permit,
    button: String,
    waits: Option<DoctorWaits>,
    plays: &str,
) -> DoctorPermit {
    DoctorPermit {
        button,
        says: format!("{} Blackout ends this light at once.", permit.says),
        off: waits.map(|why| match why {
            DoctorWaits::Plays => plays.to_owned(),
            DoctorWaits::Master => "The Grand Master is below 100%.".to_owned(),
            DoctorWaits::Blackout => "Blackout is on.".to_owned(),
            DoctorWaits::Perform => "PERFORM is on.".to_owned(),
        }),
    }
}

/// The answer of an operator who cannot answer.
const UNSEEN: &str = "I did not see this";

/// The answers of a question of `run`.
fn form(ask: &Ask, run: &Run) -> DoctorForm {
    match &ask.form {
        Form::Picture { shows, none } => DoctorForm::Picture {
            lights: (run.pictured(*shows).into_iter())
                .map(ToOwned::to_owned)
                .collect(),
            none: none.clone(),
        },
        Form::Choice(answers) => DoctorForm::Choice(answers.clone()),
        Form::Compare { pictures, none } => DoctorForm::Compare {
            pictures: (pictures.iter().zip(run.pictures()))
                .map(|(name, colours)| {
                    let colours = colours.into_iter().map(ToOwned::to_owned);
                    (name.clone(), colours.collect())
                })
                .collect(),
            none: none.clone(),
        },
        Form::Slider => DoctorForm::Slider,
    }
}

/// What a rule that `says` something says of `part`.
fn sentence(part: &JudgedPart, says: &str) -> String {
    let (says, then) = match part.standing {
        Standing::Right => ("is inside the limit", ""),
        Standing::Fault => (says.trim_end_matches('.'), ""),
        Standing::Accepted => (says.trim_end_matches('.'), " You accepted it."),
    };
    let colon = if part.part == ENGINE { ":" } else { "" };
    format!("{}{colon} {says}.{then}", part.part)
}

/// What `many` values of a part say beside the sentence of the rule: `word` names them, and `unit`
/// is the unit of the worst one.
fn many_in_words(part: &JudgedPart, says: &str, word: &str, unit: &str) -> String {
    let says = sentence(part, says);
    let Some(many) = &part.many else { return says };
    let says = says.trim_end_matches('.');
    let (over, of) = (many.over, many.of);
    let (worst, middle) = (many.worst, many.middle);
    format!(
        "{says}: {over} of {of} {word}. The worst is {worst:.1} {unit}, the middle is {middle:.1} {unit}."
    )
}

fn shown_result(check: &Check, judged: Judged, at: Option<u64>, build: String) -> DoctorResult {
    let word = check.last.as_ref().map_or("", |(_, word)| word);
    let rules = judged.rules.into_iter().filter_map(|rule| {
        // A rule with a limit always shows its number.
        let shows = |standing| !rule.limits.is_empty() || standing != Standing::Right;
        let unit = rule.limits.first().map_or("", |limit| &limit.limit.unit);
        let parts: Vec<_> = (rule.parts.iter())
            .filter(|part| shows(part.standing))
            .map(|part| DoctorPart {
                part: part.part.clone(),
                says: many_in_words(part, &rule.says, word, unit),
                standing: part.standing,
                accept: part.standing == Standing::Fault && check.accepts(&rule.name),
            })
            .collect();
        let fault = parts.iter().any(|part| part.standing == Standing::Fault);
        let limits = rule.limits.into_iter().map(|judged| DoctorLimit {
            step: judged.limit.step(),
            allow: judged.allow,
            name: judged.limit.name,
            value: judged.limit.value,
            unit: judged.limit.unit,
            from: judged.limit.from,
            to: judged.limit.to,
            first: judged.first,
            measured: judged.measured,
        });
        (!parts.is_empty()).then(|| DoctorRule {
            name: rule.name,
            parts,
            limits: limits.collect(),
            open: rule.open.filter(|_| fault),
        })
    });
    DoctorResult {
        verdict: judged.verdict,
        at,
        reach: judged.reach.to_owned(),
        build,
        rules: rules.collect(),
        missing: judged.missing,
        unused: judged.unused,
    }
}
