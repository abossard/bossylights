//! A device written in a test, through the same door every output kind uses: the
//! `Device` trait and `Sender::attach`. It takes every frame, counts it and keeps the
//! last one (up to two universes) in atomics, and the first channel of each frame and how
//! many of its channels are not zero.

#![allow(dead_code, reason = "each test binary uses only part of it")]

use cue_stacks::Show;
use engine::{Engine, Sender, Snapshot, Wakes};
use engine_core::health::HealthSample;
use engine_core::{
    ADDRESSES, Command, DeckFile, DeckNews, DeckSays, Moves, Outcome, OutputNumber, Rate,
    StackTiming, Status, Target, UniverseSet, Universes,
};
use outputs::Device;
use rig::Patch;
use show::{Edit, Fields, Kind, Named, New, Ref};
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, AtomicU64, AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

/// Frames whose first channel is kept: the last this many.
const HISTORY: usize = 4096;

pub struct Heard {
    frames: AtomicU64,
    levels: [AtomicU8; 2 * ADDRESSES],
    /// The first channel of frame `n` (counted from 1) at `n % HISTORY`.
    history: [AtomicU8; HISTORY],
    /// The channels not zero in frame `n` at `n % HISTORY`.
    lit: [AtomicUsize; HISTORY],
    output: OutputNumber,
    /// The presses the sender had queued once this mock was attached.
    attached: AtomicU64,
}

impl Heard {
    pub fn frames(&self) -> u64 {
        self.frames.load(Ordering::Acquire)
    }

    /// The level of a channel in the last frame, counted from 1 within the run.
    pub fn level(&self, universe: u16, address: u16) -> u8 {
        let at = usize::from(universe - 1) * ADDRESSES + usize::from(address - 1);
        self.levels[at].load(Ordering::Relaxed)
    }

    /// The first channel of frame `n`, counted from 1, if it is one of the last kept.
    pub fn first_channel_of(&self, n: u64) -> Option<u8> {
        let kept = (1..=self.frames()).contains(&n) && self.frames() - n < HISTORY as u64;
        kept.then(|| self.history[(n % HISTORY as u64) as usize].load(Ordering::Relaxed))
    }

    /// How many channels of frame `n` are not zero, counted from 1, if it is one of the
    /// last kept.
    pub fn lit_of(&self, n: u64) -> Option<usize> {
        let kept = (1..=self.frames()).contains(&n) && self.frames() - n < HISTORY as u64;
        kept.then(|| self.lit[(n % HISTORY as u64) as usize].load(Ordering::Relaxed))
    }

    /// The first `N` channels the device took.
    pub fn first<const N: usize>(&self) -> [u8; N] {
        std::array::from_fn(|at| self.levels[at].load(Ordering::Relaxed))
    }

    /// Waits until two more frames arrived: the one that may have been computed while
    /// the commands were sent, and the next one.
    pub fn two_more_frames(&self) {
        let before = self.frames();
        wait_until(|| self.frames() >= before + 2);
    }

    /// Waits until the device took a frame that carries every command `sender` queued
    /// since this mock was attached. The engine counts a press once the device accepted the first frame that
    /// carries it, so a frame made before the commands, still on its way, never counts.
    /// [`Heard::two_more_frames`] can count two such frames when the output's thread is
    /// behind: one in `take`, the newest waiting.
    pub fn took_everything_sent(&self, engine: &mut Engine, sender: &Sender) {
        let presses = sender.pressed() - self.attached.load(Ordering::Acquire);
        let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
        wait_until(|| {
            engine.latest().health_sample(self.output, &mut sample)
                && sample.press.summary().map_or(0, |press| press.count) + sample.press_missing
                    >= presses
        });
    }
}

/// One accepting output on a clock held from the start. Its attachment never changes.
pub struct SingleOutput {
    pub engine: Engine,
    wakes: Wakes,
    heard: Arc<Heard>,
    /// The presses in the last frame.
    pressed: u64,
}

/// Both views stay fixed until the next step.
pub struct Frame<'a> {
    pub picture: &'a Snapshot,
    pub dmx: &'a Heard,
}

pub fn single_output(universes: Universes) -> (SingleOutput, Sender) {
    single_output_of(universes, |_| {})
}

/// As [`single_output`], after `open` opened a show.
pub fn single_output_of(
    universes: Universes,
    open: impl FnOnce(&mut Sender),
) -> (SingleOutput, Sender) {
    let (engine, mut sender, wakes) =
        Engine::start_virtual(universes, Box::new(outputs::open)).unwrap();
    open(&mut sender);
    let run = UniverseSet::run(1, universes.count());
    let heard = attach(&mut sender, universes, 1, run, Rate::Sixty);
    (
        SingleOutput {
            engine,
            wakes,
            heard,
            pressed: 0,
        },
        sender,
    )
}

impl SingleOutput {
    /// The time goes on to `at`, with no frame. A press then comes at `at`.
    pub fn time_to(&self, at: Duration) {
        self.wakes.set_time(at);
    }

    /// The first frame is due on attachment. Each later wake serves this output.
    #[track_caller]
    pub fn step(&mut self, sender: &Sender) -> Frame<'_> {
        let output = self.heard.output;
        let before = self.engine.latest(); // Request the picture before the wake.
        let frame = before.frame() + 1;
        let handed = before.handed(output);
        let written = self.heard.frames();
        let sent = sender.sent();
        // The first wake has no receipt.
        let presses = std::mem::replace(&mut self.pressed, sender.pressed())
            .saturating_sub(self.heard.attached.load(Ordering::Acquire));

        let at = self.wakes.wake().unwrap_or_else(|error| {
            panic!("frame {frame}: tick exited before the snapshot: {error}")
        });
        let picture = self.engine.latest();
        assert_eq!(picture.frame(), frame, "frame {frame}: missing snapshot");
        assert_eq!(picture.now(), at, "frame {frame}: wrong virtual time");
        assert_eq!(picture.applied(), sent, "frame {frame}: pending commands");
        assert_eq!(
            picture.handed(output),
            handed + 1,
            "frame {frame}: no handoff"
        );

        // The device queues its receipt before it signals completion. This wake
        // must count the previous frame, not the commands in the new one.
        let counters = picture.output(output).unwrap().counters;
        assert_eq!(
            counters.accepted, written,
            "frame {frame}: missing previous receipt"
        );
        let mut health = HealthSample::new(at, 0, Status::NotFound);
        assert!(
            picture.health_sample(output, &mut health),
            "frame {frame}: no output health"
        );
        assert_eq!(health.press_missing, 0, "frame {frame}: missing presses");
        assert_eq!(
            health.press.summary().map_or(0, |s| s.count),
            presses,
            "frame {frame}: wrong press count for the previous receipt"
        );

        // The output can finish a frame without a call to Device::take.
        self.wakes
            .written()
            .unwrap_or_else(|error| panic!("frame {frame}: tick exited before delivery: {error}"));
        assert_eq!(
            self.heard.frames(),
            written + 1,
            "frame {frame}: no DMX delivery"
        );
        Frame {
            picture,
            dmx: &self.heard,
        }
    }
}

/// Waits until `done` holds. It has no time limit and no pause: the wait ends with its
/// event, and between two looks it lets the other threads run.
pub fn wait_until(mut done: impl FnMut() -> bool) {
    while !done() {
        thread::yield_now();
    }
}

struct Mock(Arc<Heard>);

impl Device for Mock {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        for (cell, level) in self.0.levels.iter().zip(frame) {
            cell.store(*level, Ordering::Relaxed);
        }
        let n = self.0.frames.load(Ordering::Relaxed) + 1;
        let first = frame.first().copied().unwrap_or(0);
        self.0.history[(n % HISTORY as u64) as usize].store(first, Ordering::Relaxed);
        let lit = frame.iter().filter(|l| **l > 0).count();
        self.0.lit[(n % HISTORY as u64) as usize].store(lit, Ordering::Relaxed);
        self.0.frames.store(n, Ordering::Release);
        Outcome::Accepted
    }
}

/// Attaches a mock as `output` for the run, and returns what it hears.
pub fn attach(
    sender: &mut Sender,
    universes: Universes,
    output: u16,
    run: UniverseSet,
    rate: Rate,
) -> Arc<Heard> {
    let output = OutputNumber::try_from(output).unwrap();
    let heard = Arc::new(Heard {
        frames: AtomicU64::new(0),
        levels: [const { AtomicU8::new(0) }; 2 * ADDRESSES],
        history: [const { AtomicU8::new(0) }; HISTORY],
        lit: [const { AtomicUsize::new(0) }; HISTORY],
        output,
        attached: AtomicU64::new(0),
    });
    let run = run.check(universes).unwrap();
    let mock = Box::new(Mock(Arc::clone(&heard)));
    sender.attach(output, mock, run, rate).unwrap();
    heard.attached.store(sender.pressed(), Ordering::Release);
    heard
}

/// The cues of [`full_stack`].
const CUES: usize = 7;

/// Records the next cue stack, `stack`, with cue timing. Each of its [`CUES`] cues has red on
/// each light of `fixture`, and a sample books the lights of all of them. So a strip of fewer
/// pixels than a panel of 24 universes takes the whole room of the cue stacks
/// (WORK-RESERVE). The cue stack does not play.
pub fn full_stack(sender: &mut Sender, wakes: &Wakes, stack: u16, fixture: u16) {
    for cue in 0..CUES {
        let red = Command::SetColour {
            target: Target::Fixture { fixture },
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        sender.send(red).unwrap();
        if cue > 0 {
            sender.send(Command::RecordCue { stack }).unwrap();
        } else {
            let engine::Begun::Started { play } = sender.begin(Command::Record, &[]).unwrap()
            else {
                panic!("Record starts the cue stack {stack}")
            };
            sender.send(Command::ReleaseHold { play }).unwrap();
        }
        wakes.wake().unwrap();
        wakes.written().unwrap();
    }
    let timing = StackTiming::Cue;
    sender.send(Command::SetTiming { stack, timing }).unwrap();
}

/// Makes `edit` as 1 change of the show, as the desk does it.
pub fn change(sender: &mut Sender, edit: Edit) {
    let prepared = sender.base().prepare_change(&[edit], Ok).unwrap();
    sender.admit(prepared).unwrap();
}

/// Sets the fields `to` of the first button of the cue stack `stack`.
pub fn set_button(sender: &mut Sender, stack: u16, to: Fields) {
    let (id, _) = sender.show().things().first_cell(stack).unwrap();
    let of = Named::from(Ref::new(Kind::Cell, id));
    change(sender, Edit::Set { of, to });
}

/// The empty show with each of `outputs`, which are `SetOutput`.
pub fn show_with(outputs: &[Command], patch: &Patch) -> Show {
    let put = |command: &Command| {
        let Command::SetOutput {
            output,
            kind,
            universes,
            rate,
        } = command.clone()
        else {
            panic!("{command:?} sets no output");
        };
        let fields = Fields::one("number", output).unwrap();
        let fields = fields.and("device", kind).unwrap();
        let fields = fields.and("universes", universes).unwrap();
        Edit::Put {
            new: 1,
            is: New::Output(fields.and("rate", rate).unwrap()),
        }
    };
    let edits: Vec<Edit> = outputs.iter().map(put).collect();
    Show::new().changed(&edits, patch).unwrap().0
}

/// The deck `number` has a file with `song`, and it is at the song time `told` in ns.
pub fn on_deck(number: u8, song: Option<[u8; 32]>, plays: bool, told: i64) -> DeckNews {
    let pitch = 1_000_000;
    DeckNews::Deck(DeckSays {
        number,
        file: Some(DeckFile(song.map_or(0, |song| song[0].into()))),
        song,
        plays,
        master: false,
        volume: None,
        pitch,
        grid: None,
        moves: Moves {
            speed: if plays { pitch } else { 0 },
            ..Moves::default()
        },
        touched: false,
        told: Some(told),
    })
}

/// The end of a read of VirtualDJ.
pub const READ: DeckNews = DeckNews::Read {
    count: None,
    crossfader: None,
};
