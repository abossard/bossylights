//! A device written in a test, through the same door every output kind uses: the
//! `Device` trait and `Sender::attach`. It takes every frame, counts it and keeps the
//! last one (up to two universes) in atomics, and the first channel of each frame and how
//! many of its channels are not zero.

#![allow(dead_code, reason = "each test binary uses only part of it")]

use engine::{Engine, Sender, Wakes};
use engine_core::health::HealthSample;
use engine_core::{ADDRESSES, Outcome, OutputNumber, Rate, RunNumbers, Status, Universes};
use outputs::Device;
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
    /// The commands the sender had queued once this mock was attached.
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

    /// Step a held clock with this device as the only output. The first frame is due
    /// on attachment. Each later wake serves this output.
    #[track_caller]
    pub fn next_frame(&self, engine: &mut Engine, sender: &Sender, wakes: &Wakes) {
        let before = engine.latest(); // Request the picture before the wake.
        let frame = before.frame() + 1;
        let handed = before.handed(self.output) + 1;
        let written = self.frames() + 1;
        let sent = sender.sent();

        // The tick publishes the picture before it waits for the next wake.
        wakes.wake().unwrap();
        let picture = engine.latest();
        assert_eq!(picture.frame(), frame, "missing snapshot");
        assert_eq!(picture.applied(), sent, "frame {frame}: pending commands");
        assert_eq!(
            picture.handed(self.output),
            handed,
            "frame {frame}: no handoff"
        );

        // The output can finish a frame without a call to Device::take.
        wakes.written().unwrap();
        assert_eq!(self.frames(), written, "frame {frame}: no DMX");
    }

    /// Waits until two more frames arrived: the one that may have been computed while
    /// the commands were sent, and the next one.
    pub fn two_more_frames(&self) {
        let before = self.frames();
        wait_until(|| self.frames() >= before + 2);
    }

    /// Waits until the device took a frame that carries every command `sender` queued
    /// since this mock was attached, each one a press (no output attached or removed
    /// since). The engine counts a press once the device accepted the first frame that
    /// carries it, so a frame made before the commands, still on its way, never counts.
    /// [`Heard::two_more_frames`] can count two such frames when the output's thread is
    /// behind: one in `take`, the newest waiting.
    pub fn took_everything_sent(&self, engine: &mut Engine, sender: &Sender) {
        let presses = sender.sent() - self.attached.load(Ordering::Acquire);
        let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
        wait_until(|| {
            engine.latest().health_sample(self.output, &mut sample)
                && sample.press.summary().map_or(0, |press| press.count) + sample.press_missing
                    >= presses
        });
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
    output: u8,
    run: RunNumbers,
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
    heard.attached.store(sender.sent(), Ordering::Release);
    heard
}
