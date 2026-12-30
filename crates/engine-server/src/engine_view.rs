//! The view Engine (ENGINE-VIEW): keeps the records of the engine, and answers what the
//! projection says of them.
//!
//! ```text
//! tick, inputs ----------------------- rings -----> thread "records": history --> projection
//! pictures --> follow: each change of the show and     ^                             |
//!              of the state of an input --- channel ---+                 a copy each 10 s
//! a desk window that drew a picture --> follow --------+
//! a question --> follow, after the newest picture -----+--> its answer
//! ```
//!
//! The thread takes the records at each message, and each second while no message comes. In virtual
//! time it takes them only at a message. The projection reads them only when somebody asks, or
//! before they leave the history. A question about the past reads them again, from the copy before
//! that time on. The priority of the thread is lower than the priority of the threads that send
//! frames.
//! The thread also owns the own file of rules (`rules_file.rs`) and reads it at a question, and the
//! session log (`session_log.rs`), which gets each record too.

use crate::engine_history::{Kept, ShowParts, Shown};
use crate::rules_file::RulesFile;
use crate::session_log::SessionLog;
use crate::{Api, Picture};
use engine::Records;
use engine_core::record::{Condition, Part, PartKind, Record, What, nanos, number};
use engine_core::{InputState, OutputNumber, ProjectOutput, TempoSource};
use projection::{Question, Worked};
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};
use wire::{DeviceState, EngineView, LogChoice, LogSetting};

/// How often the thread takes the records of the tick while no message comes. The ring has room
/// for 26 s.
const TAKES: Duration = Duration::from_secs(1);
/// A screen shows a picture in its next frame, so a shorter time is no delay: 60 frames a second.
const SCREEN_FRAME: Duration = Duration::from_nanos(1_000_000_000 / 60);

/// What a connection tells the view Engine.
pub(crate) enum Said {
    Ask(Ask),
    Worked(oneshot::Sender<(Worked, u64)>),
    Record(Record),
    Write(Write),
    Choose(Choose),
}

/// What the operator changed of the session log, and where the outcome goes.
pub(crate) struct Choose {
    setting: LogSetting,
    done: oneshot::Sender<bool>,
}

/// A new text of the own file of rules, `None` to remove it, and where the outcome goes.
pub(crate) struct Write {
    text: Option<String>,
    done: oneshot::Sender<bool>,
}

/// A question, and where its answer goes.
pub(crate) struct Ask {
    question: Question,
    answer: oneshot::Sender<EngineView>,
}

/// The answer to `question`. `None` once the engine stops.
pub(crate) async fn ask(api: &Api, question: Question) -> Option<EngineView> {
    let (answer, answered) = oneshot::channel();
    let ask = Ask { question, answer };
    api.engine_view.send(Said::Ask(ask)).ok()?;
    let mut view = answered.await.ok()?;
    let picture = Arc::clone(&api.pictures.borrow());
    let outputs = view.answer.parts.iter_mut();
    for part in outputs.filter(|part| part.part.kind == PartKind::Output) {
        let number = u8::try_from(part.part.number).ok();
        let output = number.and_then(|number| OutputNumber::try_from(number).ok());
        let (kind, patched) = match output.and_then(|output| picture.project.output(output)) {
            Some(ProjectOutput::Kind { kind, universes }) => {
                (Some(kind), picture.patch.patched_in(universes))
            }
            Some(ProjectOutput::Attached { .. }) | None => (None, None),
        };
        part.after_handoff = Some(api.readings.after_handoff(kind, patched));
    }
    Some(view)
}

/// What Doctor reads of the normal work, and how many records nobody read in time. `None` once the
/// engine stops.
pub(crate) async fn worked(api: &Api) -> Option<(Worked, u64)> {
    let (answer, worked) = oneshot::channel();
    api.engine_view.send(Said::Worked(answer)).ok()?;
    worked.await.ok()
}

/// Writes the own file of rules, `None` to remove it. `false` when the engine could not.
pub(crate) async fn write(api: &Api, text: Option<String>) -> bool {
    let (done, written) = oneshot::channel();
    let write = Write { text, done };
    api.engine_view.send(Said::Write(write)).is_ok() && written.await == Ok(true)
}

/// Changes `setting` of the session log. `false` when the engine could not: then the log is off.
pub(crate) async fn choose(api: &Api, setting: LogSetting) -> bool {
    let (done, chosen) = oneshot::channel();
    let choose = Choose { setting, done };
    api.engine_view.send(Said::Choose(choose)).is_ok() && chosen.await == Ok(true)
}

/// A desk window drew the changes that the engine sent at `sent`. The engine knows it at `now`.
pub(crate) fn drew(api: &Api, sent: Duration, now: Duration) {
    let time = now.saturating_sub(sent).max(SCREEN_FRAME);
    let part = Part::only(PartKind::Window);
    let ns = nanos(time);
    let took = Record::new(now, 0, What::Took { part, ns });
    let _ = api.engine_view.send(Said::Record(took));
}

/// What the thread "records" gets.
enum Tell {
    /// An input changed its state.
    Record(Record),
    /// The engine plays another show.
    Show(Box<Shown>),
    /// A question, asked at this engine time.
    Ask(Ask, Duration),
    Worked(oneshot::Sender<(Worked, u64)>),
    Write(Write),
    Choose(Choose),
}

/// Runs until the engine stops and the session log has its last line. `again` says that the engine
/// starts after an end by force. The session logs are in the folder `logs`.
pub(crate) async fn run(
    api: Arc<Api>,
    records: Option<Records>,
    mut said: mpsc::UnboundedReceiver<Said>,
    again: bool,
    rules: Option<PathBuf>,
    logs: Option<PathBuf>,
) {
    let Some(records) = records else { return };
    let (tell, told) = std::sync::mpsc::channel();
    let (end, ended) = oneshot::channel::<()>();
    let takes = api.clock.is_none().then_some(TAKES);
    let log = SessionLog::new(Arc::clone(&api), logs);
    let thread = std::thread::Builder::new()
        .name("records".into())
        .spawn(move || {
            keep(records, &told, takes, again, RulesFile::new(rules), log);
            drop(end);
        });
    if let Err(error) = thread {
        return eprintln!("bossylights-engine: no view Engine: {error}");
    }
    let mut pictures = api.pictures.clone();
    pictures.mark_changed();
    let mut life = api.life.subscribe();
    let mut seen = Seen::default();
    loop {
        let said = tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            Some(said) = said.recv() => Some(said),
            Ok(()) = pictures.changed() => None,
        };
        let now = api.waits.now();
        // The answer to a question has all that the newest picture shows.
        let picture = Arc::clone(&pictures.borrow_and_update());
        let mut tells = seen.news(&picture, now);
        tells.extend(said.map(|said| match said {
            Said::Ask(ask) => Tell::Ask(ask, now),
            Said::Worked(answer) => Tell::Worked(answer),
            Said::Record(record) => Tell::Record(record),
            Said::Write(write) => Tell::Write(write),
            Said::Choose(choose) => Tell::Choose(choose),
        }));
        for each in tells {
            if tell.send(each).is_err() {
                return;
            }
        }
    }
    drop(tell);
    let _ = tokio::time::timeout(api.reply_wait, ended).await;
}

/// The inputs and the show as the last picture had them.
#[derive(Default)]
struct Seen {
    inputs: Inputs,
    show: Option<ShowParts>,
}

impl Seen {
    /// What is new in `picture` at the engine time `now`.
    fn news(&mut self, picture: &Picture, now: Duration) -> Vec<Tell> {
        let (inputs, lines) = inputs(picture, &self.inputs);
        let changed = inputs.iter().filter(|each| !self.inputs.contains(each));
        let mut news: Vec<_> = changed
            .map(|&(part, state)| Tell::Record(Record::new(now, 0, What::State { part, state })))
            .collect();
        let show = ShowParts {
            patch: Arc::clone(&picture.patch),
            project: picture.project,
            source: picture.source.clone(),
            cues: Arc::clone(&picture.cues),
            time_units: Arc::clone(&picture.time_units),
            inputs: lines,
        };
        if !self.show.as_ref().is_some_and(|before| before.same(&show)) {
            let revision = number(picture.snapshot.revision());
            news.push(Tell::Show(Box::new(Shown::new(revision, show.clone()))));
            self.show = Some(show);
        }
        self.inputs = inputs;
        news
    }
}

/// The state of each input that the show uses.
pub(crate) type Inputs = Vec<(Part, Condition)>;

/// The state of each input that `picture` uses, after its state in `before`, and the lines to the
/// parts that get its data.
pub(crate) fn inputs(
    picture: &Picture,
    before: &[(Part, Condition)],
) -> (Inputs, Vec<(Part, Part)>) {
    let (mut inputs, mut lines) = (Vec::new(), Vec::new());
    for (kind, input) in INPUTS {
        let part = Part::only(kind);
        let state = before.iter().find(|(each, _)| *each == part);
        let state = state.map_or_else(Condition::default, |&(_, state)| state);
        if let Some((state, to)) = input(picture, state) {
            inputs.push((part, state));
            lines.extend(to.iter().map(|&to| (part, Part::only(to))));
        }
    }
    (inputs, lines)
}

/// What a picture says of an input, after its state before: its state, and the parts that get its
/// data. `None` when nothing uses it.
type Input = fn(&Picture, Condition) -> Option<(Condition, &'static [PartKind])>;

const INPUTS: [(PartKind, Input); 3] = [
    (PartKind::Controller, |picture, before| {
        let used = picture.things.inputs().next().is_some();
        let controllers = || picture.finds.place.controllers();
        let connected = controllers().next().is_some()
            && controllers().all(|each| each.state != DeviceState::Lost);
        let state = connected_or_lost(connected, before);
        used.then_some((state, &[PartKind::Press]))
    }),
    (PartKind::VirtualDj, |picture, before| {
        let state = picture.snapshot.performance();
        let tempo = state.tempo().selected == TempoSource::VirtualDJ;
        let to: &[PartKind] = match (tempo, state.playhead().perform()) {
            (true, true) => &[PartKind::Tempo, PartKind::Playhead],
            (true, false) => &[PartKind::Tempo],
            (false, true) => &[PartKind::Playhead],
            (false, false) => return None,
        };
        let connected = picture.finds.mixer.is_some();
        Some((connected_or_lost(connected, before), to))
    }),
    (PartKind::Audio, |picture, before| {
        picture.audio_input?;
        let connected = picture.finds.input.state != InputState::Lost;
        let state = connected_or_lost(connected, before);
        Some((state, &[PartKind::Tempo]))
    }),
];

/// An input is lost only after it was there.
fn connected_or_lost(connected: bool, before: Condition) -> Condition {
    match (connected, before) {
        (true, _) => Condition::Ok,
        (false, Condition::Absent) => Condition::Absent,
        (false, _) => Condition::Lost,
    }
}

/// The thread "records": until nobody tells it any more.
fn keep(
    mut records: Records,
    told: &Receiver<Tell>,
    takes: Option<Duration>,
    again: bool,
    mut rules: RulesFile,
    mut log: SessionLog,
) {
    let mut kept = Kept::new();
    if again {
        let (part, state) = (Part::ENGINE, Condition::Again);
        kept.add(Record::new(Duration::ZERO, 0, What::State { part, state }));
    }
    loop {
        let tell = match takes {
            Some(takes) => told.recv_timeout(takes),
            None => told.recv().map_err(RecvTimeoutError::from),
        };
        // At each message: windows can tell more often than `takes`.
        let lost = records.take(|record| {
            log.add(&record);
            if !projection::is_only_traced(record.what) {
                kept.add(record);
            }
        });
        log.turn(lost);
        match tell {
            Err(RecvTimeoutError::Disconnected) => {
                log.choose(LogSetting::Choice(LogChoice::Off), lost, BTreeSet::new);
                return;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Ok(Tell::Record(record)) => kept.add(record),
            Ok(Tell::Show(shown)) => kept.shows(shown),
            Ok(Tell::Ask(ask, now)) => {
                if let Some(rules) = rules.changed() {
                    kept.rules(rules);
                }
                let at = now.as_secs_f64() * 1e3;
                let text = ask.question.text.then(|| rules.text().to_owned());
                let answer = kept.answer(&ask.question);
                let _ = ask.answer.send(EngineView {
                    at,
                    lost,
                    text,
                    own: rules.own(),
                    answer,
                });
            }
            Ok(Tell::Worked(answer)) => {
                let _ = answer.send((kept.worked(), lost));
            }
            Ok(Tell::Write(write)) => {
                let written = rules.write(write.text.as_deref());
                if let Err(error) = &written {
                    eprintln!("bossylights-engine: the file of rules is not written: {error}");
                }
                let _ = write.done.send(written.is_ok());
            }
            Ok(Tell::Choose(Choose { setting, done })) => {
                let _ = done.send(log.choose(setting, lost, || kept.outputs()));
            }
        }
    }
}
