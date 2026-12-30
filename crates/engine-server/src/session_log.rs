//! The session log (SESSION-LOG): the file that the engine writes of one session while the choice
//! of the operator is not Off. A session is one run of the engine.
//!
//! ```text
//! thread "records": records --> projection::Traces --+
//!      messages of the MIDI controller, previews --+--> room for 4,096 lines --> thread "session log" --> file
//!                   each 10 s: what GET /load says ---+                                          |
//!                                                                    collector.rs <----------------+
//! ```
//!
//! A full room or a slow disk loses lines and holds nobody up: each load says how many. A disk that
//! refuses a line ends the log: the choice goes to Off, and the window says why. At a new
//! choice the thread "records" waits for the file, so that the file has each line up to it.
//! The file has numbers and words of the glossary: no name of the show, no path and no audio.
//! With a collector it gets the loads and the traces of the file too.
//! At Off there is no thread, no line, no trace and no request.

use crate::collector::{Collector, Spans};
use crate::controller::without_names;
use crate::{Api, load_report};
use axum::extract::ws::Utf8Bytes;
use engine::LightWay;
use engine_core::record::{Part, Record};
use projection::{Trace, Traces};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs::{self, File};
use std::hash::{BuildHasher, Hasher, RandomState};
use std::io::{self, BufWriter, ErrorKind, Read as _, Seek as _, SeekFrom, Write as _};
use std::net::SocketAddrV4;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::sync::{Arc, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::broadcast::{self, error::TryRecvError};
use wire::{LogChoice, LogSetting};

/// The time between two loads in the file.
const LOADS: Duration = Duration::from_secs(10);
/// The lines that wait for the file.
const ROOM: usize = 4096;
/// The sessions whose files the folder keeps.
const KEPT: usize = 10;
/// The bytes at the end of the file that have the start of its last line.
const TAIL: u64 = 1 << 20;
const EXTENSION: &str = "jsonl";

/// One line of the file.
#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Line {
    /// The operator made a choice.
    Session {
        id: String,
        /// The Unix time of the engine time 0, in ms.
        start: u64,
        version: &'static str,
        choice: LogChoice,
    },
    Load {
        /// The engine time, in ns.
        at: u64,
        #[serde(flatten)]
        load: Load,
    },
    /// A line of the trace of the MIDI controller.
    Midi(Value),
    #[serde(untagged)]
    Trace(Trace),
}

#[derive(Serialize)]
struct Load {
    /// The records that the engine lost, and the lines that the file did not get.
    records_lost: u64,
    lines_lost: u64,
    /// The spans that the collector did not take. The thread that writes the line counts them, so
    /// that they are of the traces before it.
    #[serde(skip_serializing_if = "Option::is_none")]
    spans: Option<Spans>,
    #[serde(flatten)]
    parts: Option<Value>,
}

#[derive(Clone, Copy)]
pub(crate) struct Session {
    pub(crate) id: u64,
    /// The Unix time of the engine time 0, in ms.
    pub(crate) start: u64,
}

impl Session {
    fn new(engine_time: Duration) -> Self {
        let unix = SystemTime::now().duration_since(UNIX_EPOCH);
        let start = unix.unwrap_or_default().saturating_sub(engine_time);
        Self {
            id: RandomState::new().build_hasher().finish(),
            start: u64::try_from(start.as_millis()).unwrap_or(u64::MAX),
        }
    }

    /// The ID as the file and the collector have it.
    pub(crate) fn name(self) -> String {
        format!("{:016x}", self.id)
    }
}

/// The session log of this run of the engine.
pub(crate) struct SessionLog {
    api: Arc<Api>,
    folder: Option<PathBuf>,
    session: Session,
    /// The file, from the first choice that is not Off.
    path: Option<PathBuf>,
    /// The lines that the file has.
    lines: u64,
    lost: Arc<AtomicU64>,
    running: Option<Running>,
}

/// The log while the choice is not Off.
struct Running {
    choice: LogChoice,
    lines: SyncSender<Line>,
    writer: JoinHandle<LogFile>,
    lost: Arc<AtomicU64>,
    refused: Arc<OnceLock<io::Error>>,
    /// The engine time of the last load.
    loaded: Duration,
    traced: Option<Traced>,
}

/// What only Metrics and traces has.
struct Traced {
    /// The presses, the reports of a deck and the beats of the sound.
    traces: Traces,
    /// The messages of the MIDI controller.
    midi: broadcast::Receiver<Utf8Bytes>,
    /// The first light of each topic that a client watches.
    previews: broadcast::Receiver<LightWay>,
}

struct LogFile {
    file: BufWriter<File>,
    lines: u64,
    lost: Arc<AtomicU64>,
    /// Why the disk refused a line, the first time.
    refused: Arc<OnceLock<io::Error>>,
    collector: Option<Collector>,
}

impl SessionLog {
    /// The files are in `folder`.
    pub(crate) fn new(api: Arc<Api>, folder: Option<PathBuf>) -> Self {
        Self {
            session: Session::new(api.waits.now()),
            api,
            folder,
            path: None,
            lines: 0,
            lost: Arc::default(),
            running: None,
        }
    }

    /// Logs with `setting` from now on, and with the other setting as it is. `outputs` are there
    /// now, and the engine lost `records` up to now. The file has each line up to now after it. At
    /// Off, and for the collector from before, no request starts after it.
    /// `false` when the engine cannot write the file: then the log is off, or stays off.
    pub(crate) fn choose(
        &mut self,
        setting: LogSetting,
        records: u64,
        outputs: impl FnOnce() -> BTreeSet<Part>,
    ) -> bool {
        let now = Arc::clone(&self.api.session_log.borrow());
        let (choice, collector) = match setting {
            LogSetting::Choice(choice) => (choice, now.collector),
            LogSetting::Collector(collector) => (now.choice, collector),
        };
        let ran = self.running.is_some();
        let changed = self.change(choice, collector, records, outputs);
        if let Err(error) = &changed {
            eprintln!("bossylights-engine: no session log: {error}");
        }
        let running = self.running.as_ref();
        let path = self.path.as_ref();
        let refused = match &changed {
            Ok(()) => now.refused && !ran && running.is_none(),
            Err(_) => now.refused || ran,
        };
        self.api.session_log.send_modify(|shown| {
            // `answers` is of the collector.
            *shown = Arc::new(wire::SessionLog {
                choice: running.map_or(LogChoice::Off, |running| running.choice),
                file: path.map(|path| path.display().to_string()),
                collector,
                answers: shown.answers,
                refused,
            });
        });
        changed.is_ok()
    }

    fn change(
        &mut self,
        choice: LogChoice,
        collector: Option<SocketAddrV4>,
        records: u64,
        outputs: impl FnOnce() -> BTreeSet<Part>,
    ) -> io::Result<()> {
        let mut file = match self.running.take() {
            Some(running) => {
                let file = running.end()?;
                self.lines = file.lines;
                if let Some(error) = file.refused.get() {
                    return Err(io::Error::new(error.kind(), error.to_string()));
                }
                file
            }
            None if choice == LogChoice::Off => return Ok(()),
            None => self.open()?,
        };
        if choice != LogChoice::Off {
            let same = (file.collector.take()).filter(|old| Some(old.to()) == collector);
            file.collector = same.or_else(|| collector.map(|to| self.sends(to)));
            file.write(Line::Session {
                id: self.session.name(),
                start: self.session.start,
                version: env!("CARGO_PKG_VERSION"),
                choice,
            });
        }
        let loaded = self.api.waits.now();
        file.write(load(&self.api, loaded, records, &self.lost));
        let written = file.flush();
        self.lines = file.lines;
        written?;
        if choice != LogChoice::Off {
            let traced = (choice == LogChoice::Traces).then(|| Traced {
                traces: Traces::new(outputs()),
                midi: self.api.trace.subscribe(),
                previews: self.api.preview_ways.subscribe(),
            });
            self.running = Some(Running::start(choice, file, loaded, traced)?);
        }
        Ok(())
    }

    /// The tick wrote `record`.
    pub(crate) fn add(&mut self, record: &Record) {
        if let Some(running) = &mut self.running {
            running.add(record);
        }
    }

    /// Writes what came besides the records, and the load when its time came. The engine lost
    /// `records` up to now. The log ends when the disk refused a line.
    pub(crate) fn turn(&mut self, records: u64) {
        let Some(running) = &mut self.running else {
            return;
        };
        if running.refused.get().is_some() {
            self.choose(LogSetting::Choice(LogChoice::Off), records, BTreeSet::new);
            return;
        }
        let traced = running.traced.as_mut();
        for line in traced.map_or_else(Vec::new, |traced| traced.heard(&self.lost)) {
            running.write(line);
        }
        let now = self.api.waits.now();
        if now >= running.loaded + LOADS {
            running.loaded = now;
            running.write(load(&self.api, now, records, &self.lost));
        }
    }

    fn sends(&self, to: SocketAddrV4) -> Collector {
        let api = Arc::clone(&self.api);
        Collector::start(to, self.session, move |answers| {
            api.session_log.send_if_modified(|shown| {
                let new = shown.answers != answers;
                if new {
                    Arc::make_mut(shown).answers = answers;
                }
                new
            });
        })
    }

    /// The file of this session, after its last line. The first time also the oldest files go.
    fn open(&mut self) -> io::Result<LogFile> {
        let folder = self.folder.as_ref().ok_or(ErrorKind::Unsupported)?;
        fs::create_dir_all(folder)?;
        let path = folder.join(self.session.name()).with_extension(EXTENSION);
        let mut options = File::options();
        let mut file = options.read(true).append(true).create(true).open(&path)?;
        cut_part(&mut file)?;
        if self.path.is_none() {
            remove_old(folder, &path)?;
        }
        self.path = Some(path);
        Ok(LogFile {
            file: BufWriter::new(file),
            lines: self.lines,
            lost: Arc::clone(&self.lost),
            refused: Arc::default(),
            collector: None,
        })
    }
}

impl Running {
    fn start(
        choice: LogChoice,
        file: LogFile,
        loaded: Duration,
        traced: Option<Traced>,
    ) -> io::Result<Self> {
        let (lost, refused) = (Arc::clone(&file.lost), Arc::clone(&file.refused));
        let (lines, waiting) = sync_channel(ROOM);
        let writer = thread::Builder::new()
            .name("session log".into())
            .spawn(move || file.write_all(&waiting))?;
        Ok(Self {
            choice,
            lines,
            writer,
            lost,
            refused,
            loaded,
            traced,
        })
    }

    fn add(&mut self, record: &Record) {
        let traced = self.traced.as_mut();
        for trace in traced.map_or_else(Vec::new, |traced| traced.traces.add(record)) {
            self.write(Line::Trace(trace));
        }
    }

    /// Gives `line` to the thread. A full room loses it.
    fn write(&self, line: Line) {
        if self.lines.try_send(line).is_err() {
            self.lost.fetch_add(1, Ordering::Relaxed);
        }
    }

    /// Ends the thread. The file has each line then, also of each press that waits.
    fn end(self) -> io::Result<LogFile> {
        drop(self.lines);
        let ended = |_| io::Error::other("the thread of the session log ended");
        let mut file = self.writer.join().map_err(ended)?;
        if let Some(mut traced) = self.traced {
            let waiting = traced.traces.end().into_iter().map(Line::Trace);
            for line in traced.heard(&self.lost).into_iter().chain(waiting) {
                file.write(line);
            }
        }
        Ok(file)
    }
}

impl Traced {
    /// The messages of the MIDI controller and the previews since the last call. `lost` counts each
    /// one that this thread was too late for.
    fn heard(&mut self, lost: &AtomicU64) -> Vec<Line> {
        let midi = came(&mut self.midi, lost);
        let mut lines: Vec<Line> = (midi.iter())
            .flat_map(|text| without_names(text).map(Line::Midi))
            .collect();
        let previews = came(&mut self.previews, lost).into_iter();
        lines.extend(previews.map(|way| {
            let ns = |time: Duration| u64::try_from(time.as_nanos()).unwrap_or(u64::MAX);
            Line::Trace(Trace::Preview {
                at: ns(way.asked),
                begun: ns(way.begun),
                made: ns(way.made),
                taken: ns(way.taken),
            })
        }));
        lines
    }
}

/// What came on `from` since the last call. `lost` counts each one that this thread was too late for.
fn came<T: Clone>(from: &mut broadcast::Receiver<T>, lost: &AtomicU64) -> Vec<T> {
    let mut came = Vec::new();
    loop {
        match from.try_recv() {
            Ok(one) => came.push(one),
            Err(TryRecvError::Lagged(missed)) => {
                lost.fetch_add(missed, Ordering::Relaxed);
            }
            Err(TryRecvError::Empty | TryRecvError::Closed) => return came,
        }
    }
}

impl LogFile {
    /// Runs in the thread "session log" until nobody gives lines.
    fn write_all(mut self, lines: &Receiver<Line>) -> Self {
        while let Ok(line) = lines.recv() {
            self.write(line);
            for line in lines.try_iter() {
                self.write(line);
            }
            let flushed = self.flush();
            self.count(flushed);
        }
        self
    }

    fn write(&mut self, mut line: Line) {
        #[derive(Serialize)]
        struct Numbered<'a> {
            n: u64,
            #[serde(flatten)]
            line: &'a Line,
        }
        if let Line::Load { load, .. } = &mut line {
            load.spans = self.collector.as_ref().map(Collector::spans);
        }
        self.lines += 1;
        let n = self.lines;
        let written = serde_json::to_string(&Numbered { n, line: &line })
            .map_err(io::Error::from)
            .and_then(|line| writeln!(self.file, "{line}"));
        self.count(written);
        if let Some(collector) = &self.collector {
            match &line {
                Line::Load { load, .. } => collector.load(load),
                Line::Trace(trace) => collector.trace(n, trace),
                Line::Session { .. } | Line::Midi(_) => {}
            }
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }

    /// What the disk does not take is lost.
    fn count(&self, written: io::Result<()>) {
        if let Err(error) = written {
            self.lost.fetch_add(1, Ordering::Relaxed);
            let _ = self.refused.set(error); // the first one stays
        }
    }
}

/// What `GET /load` says at the engine time `now`, and what is lost up to then.
fn load(api: &Api, now: Duration, records_lost: u64, lines_lost: &AtomicU64) -> Line {
    let picture = Arc::clone(&api.pictures.borrow());
    let answer = load_report(api, &picture);
    let mut answer = answer.and_then(|text| serde_json::from_str::<Value>(&text).ok());
    let scripts = (answer.as_mut()).and_then(|answer| answer.pointer_mut("/Load/scripts"));
    let scripts = scripts.and_then(Value::as_array_mut).into_iter().flatten();
    for script in scripts.filter_map(Value::as_object_mut) {
        script.retain(|field, _| field != "file" && field != "fault"); // the texts of the operator
    }
    Line::Load {
        at: u64::try_from(now.as_nanos()).unwrap_or(u64::MAX),
        load: Load {
            records_lost,
            lines_lost: lines_lost.load(Ordering::Relaxed),
            spans: None,
            parts: (answer.as_mut())
                .and_then(|answer| answer.get_mut("Load"))
                .map(Value::take),
        },
    }
}

/// Cuts the part of a line at the end of `file`, which a disk with no more room leaves there.
fn cut_part(file: &mut File) -> io::Result<()> {
    let length = file.metadata()?.len();
    let start = length.saturating_sub(TAIL);
    file.seek(SeekFrom::Start(start))?;
    let mut tail = Vec::new();
    file.read_to_end(&mut tail)?;
    match tail.iter().rev().position(|byte| *byte == b'\n') {
        None | Some(0) => Ok(()),
        Some(part) => file.set_len(length - part as u64),
    }
}

/// Keeps the files of the last [`KEPT`] sessions in `folder`: `new` and the newest others. No other
/// file goes.
fn remove_old(folder: &Path, new: &Path) -> io::Result<()> {
    let mut others = Vec::new();
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let path = entry.path();
        if path != new && is_log(&path) {
            others.push((entry.metadata()?.modified()?, path));
        }
    }
    others.sort_unstable();
    let old = others.len().saturating_sub(KEPT - 1);
    others
        .iter()
        .take(old)
        .try_for_each(|(_, path)| fs::remove_file(path))
}

/// Whether the engine gave the file at `path` its name.
fn is_log(path: &Path) -> bool {
    let id = path.file_stem().and_then(OsStr::to_str).unwrap_or_default();
    path.extension() == Some(OsStr::new(EXTENSION))
        && id.len() == 16
        && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}
