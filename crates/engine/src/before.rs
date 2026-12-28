//! The output before the Grand Master, the group masters and Blackout (A 126): the tick
//! writes it after each frame, and the front reads it when Record stores the output (Record
//! option Touched fixtures or Full output). A sequence lock of atomics: the tick never
//! waits, and the front reads again while the tick writes.
//!
//! With it comes what the take of the open song has in the frame (RECORD-LIVE): the front reads it
//! for a press, because the hand then takes the thing from the take.

use crate::shared::Shared;
use engine_core::{
    ADDRESSES, CHANNELS, ChannelSet, Field, Held, HoldName, Levels, LightNumber, MAX_LIGHTS,
    MODIFIERS, Property,
};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicUsize, Ordering, fence};

/// Bytes in one word of [`BeforeMasters::channels`].
const BYTES: usize = 8;

/// Channels in one word of [`BeforeMasters::direct`].
const BITS: usize = 64;

/// The cue stacks and the values that a take has in one frame at most: each visits a light or more,
/// and a play books its frame twice ([`cue_stacks::play_work`]).
pub(crate) const TAKE: usize = cue_stacks::WORK_LIMIT / 2;

/// The values that the Mixer decided before the modifiers, as the tick writes them.
pub(crate) struct BeforeMasters {
    /// Odd while the tick writes.
    sequence: AtomicU64,
    /// The byte of each channel after the offers, before limits, raw holds and modifiers,
    /// 8 in each word, universe by universe.
    channels: Box<[AtomicU64]>,
    /// Which channels a play holds with a channel value of its cue, 64 in each word, universe by
    /// universe (PROGRAMMER-CHANNELS).
    direct: Box<[AtomicU64]>,
    /// The intensity of each light that no dimmer carries, by light index: 0 when no source
    /// offered one, else `OFFERED` with the word.
    intensities: Box<[AtomicU32]>,
    /// What the take has ([`code`]) from the first place on, and 0 in each other place. Each place is right on its own, so
    /// it needs no lock.
    take: Box<[AtomicU64]>,
    /// How many values of the take the hand let go.
    gone: AtomicUsize,
}

/// The marks of a modifier slot and of values in [`code`].
const MODIFIER: u64 = 1 << 62;
const VALUES: u64 = 1 << 63;

/// Where the property and the number of values are in [`code`], and the bits of the property.
const PROPERTY: u32 = 48;
const PROPERTIES: u64 = 0x3F;
const AMONG: u32 = 54;
const _: () = assert!(Property::ALL.len() as u64 <= PROPERTIES + 1);

/// A thing as one number, which is not 0: a cue stack has its own number. Values have their time in
/// the lowest 32 bits, then their light, their property and their number.
fn code(thing: Held) -> u64 {
    match thing {
        Held::Stack(stack) => u64::from(stack),
        Held::Modifier(slot) => MODIFIER | slot as u64,
        Held::Values(HoldName {
            property,
            from,
            light,
            among,
        }) => {
            let property = property.index() as u64;
            let lights = u64::from(light) << 32 | u64::from(from);
            VALUES | u64::from(among) << AMONG | property << PROPERTY | lights
        }
    }
}

fn thing_of(code: u64) -> Option<Held> {
    if code & MODIFIER != 0 {
        usize::try_from(code & !MODIFIER).ok().map(Held::Modifier)
    } else if code & VALUES != 0 {
        let place = usize::try_from(code >> PROPERTY & PROPERTIES).ok()?;
        Some(Held::Values(HoldName {
            property: *Property::ALL.get(place)?,
            // each cast takes its own bits
            from: code as u32,
            light: (code >> 32) as u16,
            among: (code >> AMONG) as u8,
        }))
    } else {
        let stack = u16::try_from(code).ok()?;
        (stack > 0).then_some(Held::Stack(stack))
    }
}

/// The mark of an intensity that a source offered.
const OFFERED: u32 = 1 << 16;

/// The intensity in `value`, when a source offered one.
fn offered(value: u32) -> Option<u16> {
    (value & OFFERED != 0).then(|| u16::try_from(value & u32::from(u16::MAX)).unwrap_or(0))
}

/// What the front read: the bytes of each channel and the intensity of each light.
pub(crate) struct Before {
    rows: Vec<Levels>,
    direct: Vec<u64>,
    intensities: Vec<u32>,
}

impl BeforeMasters {
    /// All channels at 0, and no intensity offered.
    pub(crate) fn new() -> Self {
        Self {
            sequence: AtomicU64::new(0),
            channels: (0..CHANNELS / BYTES).map(|_| AtomicU64::new(0)).collect(),
            direct: (0..CHANNELS / BITS).map(|_| AtomicU64::new(0)).collect(),
            intensities: (0..MAX_LIGHTS).map(|_| AtomicU32::new(0)).collect(),
            take: (0..MODIFIERS + TAKE).map(|_| AtomicU64::new(0)).collect(),
            gone: AtomicUsize::new(0),
        }
    }

    /// The tick, after a frame: the take has `things`, and the hand let `gone` values of it go.
    pub(crate) fn write_take(&self, things: impl Iterator<Item = Held>, gone: usize) {
        self.gone.store(gone, Ordering::Relaxed);
        let codes = things.map(code).chain(std::iter::repeat(0));
        for (slot, code) in self.take.iter().zip(codes) {
            // the places from here on are free since an earlier frame
            if code == 0 && slot.load(Ordering::Relaxed) == 0 {
                break;
            }
            slot.store(code, Ordering::Relaxed);
        }
    }

    /// The front: how many values of the take the hand had let go after the last frame.
    pub(crate) fn gone(&self) -> usize {
        self.gone.load(Ordering::Relaxed)
    }

    /// The front: what the take had in the last frame.
    pub(crate) fn take(&self) -> impl Iterator<Item = Held> + '_ {
        (self.take.iter()).map_while(|slot| thing_of(slot.load(Ordering::Relaxed)))
    }

    /// The tick, after a frame: `rows`, the bytes of the universes, `direct`, the channels
    /// that a play holds with a channel value of its cue, and the intensity of each light that
    /// `intensities` names. Never waits.
    pub(crate) fn write(
        &self,
        (rows, direct): (&[Levels], &[ChannelSet]),
        intensities: impl Iterator<Item = (u16, Option<u16>)>,
    ) {
        let sequence = self.sequence.load(Ordering::Relaxed);
        self.sequence
            .store(sequence.wrapping_add(1), Ordering::Relaxed);
        fence(Ordering::Release);
        let bytes = rows.iter().flat_map(|row| row.0.as_chunks::<BYTES>().0);
        for (word, bytes) in self.channels.iter().zip(bytes) {
            word.store(u64::from_ne_bytes(*bytes), Ordering::Relaxed);
        }
        let words = direct.iter().flat_map(ChannelSet::words);
        for (word, direct) in self.direct.iter().zip(words) {
            word.store(*direct, Ordering::Relaxed);
        }
        for (light, intensity) in intensities {
            if let Some(slot) = self.intensities.get(usize::from(light)) {
                let value = intensity.map_or(0, |word| OFFERED | u32::from(word));
                slot.store(value, Ordering::Relaxed);
            }
        }
        self.sequence
            .store(sequence.wrapping_add(2), Ordering::Release);
    }

    /// A client: the byte of the channel `at` now, counted from 0 over the full space. Each byte is
    /// right on its own, so 2 bytes can be of 2 frames.
    fn byte(&self, at: u32) -> u8 {
        let at = usize::try_from(at).unwrap_or(usize::MAX);
        let word = self.channels.get(at / BYTES);
        let word = word.map_or(0, |word| word.load(Ordering::Relaxed));
        (word.to_ne_bytes().get(at % BYTES)).copied().unwrap_or(0)
    }

    /// A client: the word on `field` now, below the values `raw` of Channels.
    pub(crate) fn word(&self, field: Field, raw: impl Fn(usize) -> Option<u8>) -> u16 {
        let held = |at: u32| raw(usize::try_from(at).ok()?);
        let byte = |at: u32| held(at).unwrap_or_else(|| self.byte(at));
        match field {
            Field::Byte(at) => u16::from(byte(at)),
            Field::Word(pair) => u16::from_be_bytes([byte(pair.coarse), byte(pair.fine)]),
        }
    }

    /// A client: the intensity of `light` now, when no dimmer carries it and a source offered one.
    pub(crate) fn intensity(&self, light: LightNumber) -> Option<u16> {
        let slot = self.intensities.get(usize::from(light.index()))?;
        offered(slot.load(Ordering::Relaxed))
    }

    /// The front: what the tick wrote after its last frame. It reads again while the tick
    /// writes.
    pub(crate) fn read(&self) -> Before {
        let mut before = Before {
            rows: vec![Levels::ZERO; self.channels.len() * BYTES / ADDRESSES],
            direct: vec![0; self.direct.len()],
            intensities: vec![0; self.intensities.len()],
        };
        self.settled(|| {
            let rows = before
                .rows
                .iter_mut()
                .flat_map(|row| row.0.as_chunks_mut::<BYTES>().0);
            for (bytes, word) in rows.zip(self.channels.iter()) {
                *bytes = word.load(Ordering::Relaxed).to_ne_bytes();
            }
            for (value, word) in before.direct.iter_mut().zip(self.direct.iter()) {
                *value = word.load(Ordering::Relaxed);
            }
            for (value, slot) in before.intensities.iter_mut().zip(self.intensities.iter()) {
                *value = slot.load(Ordering::Relaxed);
            }
        });
        before
    }

    /// What `copy` reads of 1 frame: it reads again while the tick writes.
    fn settled<T>(&self, mut copy: impl FnMut() -> T) -> T {
        loop {
            let sequence = self.sequence.load(Ordering::Acquire);
            if sequence.is_multiple_of(2) {
                let copied = copy();
                fence(Ordering::Acquire);
                if self.sequence.load(Ordering::Relaxed) == sequence {
                    return copied;
                }
            }
            std::hint::spin_loop();
        }
    }
}

/// The values before the masters, for a reader off the tick.
#[derive(Clone)]
pub struct ValuesBefore(pub(crate) Arc<Shared>);

impl ValuesBefore {
    /// The bytes of the channels `channels`, counted from 0 over the space, in the last frame of the
    /// tick: what the Mixer decided before raw channels, their Fade and the masters. 0 outside the
    /// space.
    pub fn bytes<const N: usize>(&self, channels: [usize; N]) -> [u8; N] {
        let before = &self.0.before_masters;
        before.settled(|| channels.map(|at| before.byte(u32::try_from(at).unwrap_or(u32::MAX))))
    }
}

impl Before {
    /// The word on `field`: the byte of a channel, or the word of a pair. 0 outside the
    /// rows.
    pub(crate) fn word(&self, field: Field) -> u16 {
        let byte = |at: u32| {
            let at = usize::try_from(at).unwrap_or(usize::MAX);
            self.rows
                .get(at / ADDRESSES)
                .and_then(|row| row.0.get(at % ADDRESSES))
                .copied()
                .unwrap_or(0)
        };
        match field {
            Field::Byte(at) => u16::from(byte(at)),
            Field::Word(pair) => u16::from_be_bytes([byte(pair.coarse), byte(pair.fine)]),
        }
    }

    /// The value of the channel `at`, counted from 0 over the whole space, when a play holds it
    /// with a channel value of its cue.
    pub(crate) fn direct(&self, at: usize) -> Option<u8> {
        let held = self.direct.get(at / BITS)? & (1 << (at % BITS)) != 0;
        let value = self.rows.get(at / ADDRESSES)?.0.get(at % ADDRESSES)?;
        held.then_some(*value)
    }

    /// The intensity of `light`, a light that no dimmer carries: `None` when no source
    /// offered one (A 19).
    pub(crate) fn intensity(&self, light: LightNumber) -> Option<u16> {
        let value = self
            .intensities
            .get(usize::from(light.index()))
            .copied()
            .unwrap_or(0);
        offered(value)
    }
}
