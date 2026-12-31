//! The output before the Grand Master, the group masters and Blackout (A 126): the tick
//! writes it after each frame, and the front reads it when Record stores the output (Record
//! option Touched fixtures or Full output). A sequence lock of atomics: the tick never
//! waits, and the front reads again while the tick writes.
//!
//! With it comes what the take of the song that has the hand has in the frame (RECORD-LIVE): the front reads it
//! for a press, because the hand then takes the thing from the take.

use crate::grown::Grown;
use cue_stacks::light::Size;
use engine_core::{
    ADDRESSES, ChannelSet, Field, GROUP_MASTER, Held, HoldName, LIGHTS_OF_PAGE, Levels,
    LightNumber, Pages, PlayId, Property,
};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering, fence};
use std::time::Duration;

/// Bytes in one word of [`Universe::bytes`].
const BYTES: usize = 8;

/// Channels in one word of [`Universe::direct`].
const BITS: usize = 64;

/// The things of the take in 1 place of [`BeforeMasters::take`].
const THINGS: usize = 256;

/// A universe before the masters.
struct Universe {
    /// The byte of each channel after the offers, before limits, raw holds and modifiers,
    /// 8 in each word.
    bytes: [AtomicU64; ADDRESSES / BYTES],
    /// Which channels a play holds with a channel value of its cue, 64 in each word
    /// (PROGRAMMER-CHANNELS).
    direct: [AtomicU64; ADDRESSES / BITS],
}

impl Default for Universe {
    fn default() -> Self {
        Self {
            bytes: [const { AtomicU64::new(0) }; _],
            direct: [const { AtomicU64::new(0) }; _],
        }
    }
}

/// The intensities of some lights.
struct Lights([AtomicU32; LIGHTS_OF_PAGE]);

impl Default for Lights {
    fn default() -> Self {
        Self([const { AtomicU32::new(0) }; _])
    }
}

/// Some things of the take, each as [`code`] gives it.
struct Things([(AtomicU64, AtomicU32); THINGS]);

impl Default for Things {
    fn default() -> Self {
        Self([const { (AtomicU64::new(0), AtomicU32::new(0)) }; _])
    }
}

/// The values that the Mixer decided before the modifiers, as the tick writes them.
#[derive(Default)]
pub(crate) struct BeforeMasters {
    /// Odd while the tick writes.
    sequence: AtomicU64,
    /// By universe, counted from 0.
    universes: Grown<Universe>,
    /// The intensity of each light that no dimmer carries, by light index: 0 when no source
    /// offered one, else `OFFERED` with the word.
    lights: Grown<Lights>,
    /// What the take has from the first place on, and 0 in each other place.
    take: Grown<Things>,
    /// The show of the song that has this take, as [`play_code`] gives it.
    led: AtomicU64,
    /// Its place in the song in the last frame, in ns.
    place: AtomicU64,
    /// Whether a deck of VirtualDJ plays.
    deck_plays: AtomicBool,
    /// Whether the player of the desk has the song.
    player_leads: AtomicBool,
    /// How many things of the take the hand has.
    hands: AtomicUsize,
    /// The commands applied before the last frame.
    applied: AtomicU64,
}

/// The marks of a modifier slot and of values in [`code`].
const MODIFIER: u64 = 1 << 62;
const VALUES: u64 = 1 << 63;

/// Where the property and the number of values are in [`code`], and the bits of the property.
const PROPERTY: u32 = 32;
const PROPERTIES: u64 = 0x3F;
const AMONG: u32 = 40;
const _: () = assert!(Property::ALL.len() as u64 <= PROPERTIES + 1);

/// A thing as 2 numbers, where the first one is not 0: a cue stack has its own number. Values have their
/// time in the lowest 32 bits, then their property and their number. Their light is the second number.
fn code(thing: Held) -> (u64, u32) {
    match thing {
        Held::Stack(stack) => (u64::from(stack), 0),
        Held::Modifier(slot) => (MODIFIER | slot as u64, 0),
        Held::Values(HoldName {
            property,
            from,
            light,
            among,
        }) => {
            let property = property.index() as u64;
            let values = u64::from(among) << AMONG | property << PROPERTY | u64::from(from);
            (VALUES | values, light)
        }
    }
}

/// A play as a number, which is never 0.
fn play_code(play: PlayId) -> u64 {
    (u64::from(play.slot) + 1) << 32 | u64::from(play.generation)
}

fn thing_of((code, light): (u64, u32)) -> Option<Held> {
    if code & MODIFIER != 0 {
        usize::try_from(code & !MODIFIER).ok().map(Held::Modifier)
    } else if code & VALUES != 0 {
        let place = usize::try_from(code >> PROPERTY & PROPERTIES).ok()?;
        Some(Held::Values(HoldName {
            property: *Property::ALL.get(place)?,
            // each cast takes its own bits
            from: code as u32,
            light,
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

/// What the front read: the bytes of each universe with its channels that a play holds, and the intensity of
/// each light.
#[derive(Default)]
pub(crate) struct Before {
    universes: BTreeMap<usize, (Levels, [u64; ADDRESSES / BITS])>,
    lights: BTreeMap<usize, [u32; LIGHTS_OF_PAGE]>,
}

impl BeforeMasters {
    /// Makes the places for a show of the size `size`. The front does it before the tick writes them.
    pub(crate) fn make(&self, size: &Size) {
        for universe in size.rows.universes() {
            self.universes.make(usize::from(*universe));
        }
        for page in 0..size.rows.lights() {
            self.lights.make(page);
        }
        // both shows of the decks can have a take, with 2 levels each
        for place in 0..(GROUP_MASTER + size.masters + 4 * size.parts).div_ceil(THINGS) {
            self.take.make(place);
        }
    }

    /// The front: how many things of the take the hand had in the last frame, and the commands applied
    /// before it.
    pub(crate) fn hands(&self) -> (usize, u64) {
        self.settled(|| {
            let applied = self.applied.load(Ordering::Relaxed);
            (self.hands.load(Ordering::Relaxed), applied)
        })
    }

    /// The front: the show of the song that had the take in the last frame.
    pub(crate) fn led(&self) -> Option<PlayId> {
        let code = self.led.load(Ordering::Relaxed);
        // each cast takes its own bits
        PlayId::new((code >> 32).checked_sub(1)? as usize, code as u32)
    }

    /// The front: the place in this song in the last frame.
    pub(crate) fn place(&self) -> Duration {
        Duration::from_nanos(self.place.load(Ordering::Relaxed))
    }

    /// The front: whether a deck of VirtualDJ played in the last frame.
    pub(crate) fn deck_plays(&self) -> bool {
        self.deck_plays.load(Ordering::Relaxed)
    }

    /// The front: whether the player of the desk had the song in the last frame
    /// ([`engine_core::State::player_leads`]).
    pub(crate) fn player_leads(&self) -> bool {
        self.player_leads.load(Ordering::Relaxed)
    }

    /// The tick, after a frame.
    pub(crate) fn set_player_leads(&self, leads: bool) {
        self.player_leads.store(leads, Ordering::Relaxed);
    }

    /// The tick, after a frame.
    pub(crate) fn set_deck_plays(&self, plays: bool) {
        self.deck_plays.store(plays, Ordering::Relaxed);
    }

    /// The front: what the take had in the last frame.
    pub(crate) fn take(&self) -> Vec<Held> {
        self.settled(|| {
            let places = self.take.iter().flat_map(|(_, things)| &things.0);
            let codes = places
                .map(|(code, light)| (code.load(Ordering::Relaxed), light.load(Ordering::Relaxed)));
            codes.map_while(thing_of).collect()
        })
    }

    /// The tick, after a frame: the take of the show `led` has `things` at its place in the song. The hand
    /// has `hands` things of it after `applied` commands. `rows` are the
    /// bytes of the universes, `direct` the channels that a play holds with a channel value of its cue, and
    /// `intensities` the intensity of each light that it names. Never waits.
    pub(crate) fn write<'a>(
        &self,
        led: Option<(PlayId, Duration)>,
        (things, hands, applied): (impl Iterator<Item = Held>, usize, u64),
        rows: &Pages<Levels>,
        direct: impl Iterator<Item = (usize, &'a ChannelSet)>,
        intensities: impl Iterator<Item = (u32, Option<u16>)>,
    ) {
        let sequence = self.sequence.load(Ordering::Relaxed);
        self.sequence
            .store(sequence.wrapping_add(1), Ordering::Relaxed);
        fence(Ordering::Release);
        self.hands.store(hands, Ordering::Relaxed);
        self.applied.store(applied, Ordering::Relaxed);
        let (play, place) = led.map_or((0, Duration::ZERO), |(play, place)| {
            (play_code(play), place)
        });
        self.led.store(play, Ordering::Relaxed);
        let place = u64::try_from(place.as_nanos()).unwrap_or(u64::MAX);
        self.place.store(place, Ordering::Relaxed);
        let codes = things.map(code).chain(std::iter::repeat((0, 0)));
        let places = self.take.iter().flat_map(|(_, things)| &things.0);
        for ((place, of), (code, light)) in places.zip(codes) {
            // the places from here on are free since an earlier frame
            if code == 0 && place.load(Ordering::Relaxed) == 0 {
                break;
            }
            place.store(code, Ordering::Relaxed);
            of.store(light, Ordering::Relaxed);
        }
        for (universe, row) in rows.universes() {
            let to = self.universes.get(universe).map(|universe| &universe.bytes);
            for (word, bytes) in to.into_iter().flatten().zip(row.0.as_chunks::<BYTES>().0) {
                word.store(u64::from_ne_bytes(*bytes), Ordering::Relaxed);
            }
        }
        for (universe, set) in direct {
            let to = self
                .universes
                .get(universe)
                .map(|universe| &universe.direct);
            for (word, direct) in to.into_iter().flatten().zip(set.words()) {
                word.store(*direct, Ordering::Relaxed);
            }
        }
        for (light, intensity) in intensities {
            if let Some(slot) = self.light(light) {
                let value = intensity.map_or(0, |word| OFFERED | u32::from(word));
                slot.store(value, Ordering::Relaxed);
            }
        }
        self.sequence
            .store(sequence.wrapping_add(2), Ordering::Release);
    }

    fn light(&self, light: u32) -> Option<&AtomicU32> {
        let light = light as usize;
        let page = self.lights.get(light / LIGHTS_OF_PAGE)?;
        page.0.get(light % LIGHTS_OF_PAGE)
    }

    /// A client: the byte of the channel `at` now, counted from 0 over the full space. Each byte is
    /// right on its own, so 2 bytes can be of 2 frames.
    fn byte(&self, at: u32) -> u8 {
        let at = at as usize;
        let word = (self.universes.get(at / ADDRESSES))
            .and_then(|universe| universe.bytes.get(at % ADDRESSES / BYTES));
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
        offered(self.light(light.index())?.load(Ordering::Relaxed))
    }

    /// The front: what the tick wrote after its last frame. It reads again while the tick
    /// writes.
    pub(crate) fn read(&self) -> Before {
        self.settled(|| Before {
            universes: (self.universes.iter())
                .map(|(at, universe)| {
                    let mut row = Levels::ZERO;
                    let to = row.0.as_chunks_mut::<BYTES>().0;
                    for (bytes, word) in to.iter_mut().zip(&universe.bytes) {
                        *bytes = word.load(Ordering::Relaxed).to_ne_bytes();
                    }
                    let direct = universe.direct.each_ref();
                    (at, (row, direct.map(|word| word.load(Ordering::Relaxed))))
                })
                .collect(),
            lights: (self.lights.iter())
                .map(|(at, page)| {
                    (
                        at,
                        page.0.each_ref().map(|slot| slot.load(Ordering::Relaxed)),
                    )
                })
                .collect(),
        })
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

impl Before {
    fn byte(&self, at: usize) -> Option<u8> {
        let (row, _) = self.universes.get(&(at / ADDRESSES))?;
        row.0.get(at % ADDRESSES).copied()
    }

    /// The word on `field`: the byte of a channel, or the word of a pair. 0 outside the
    /// universes of the show.
    pub(crate) fn word(&self, field: Field) -> u16 {
        let byte = |at: u32| self.byte(at as usize).unwrap_or(0);
        match field {
            Field::Byte(at) => u16::from(byte(at)),
            Field::Word(pair) => u16::from_be_bytes([byte(pair.coarse), byte(pair.fine)]),
        }
    }

    /// The value of the channel `at`, counted from 0 over the whole space, when a play holds it
    /// with a channel value of its cue.
    pub(crate) fn direct(&self, at: usize) -> Option<u8> {
        let (_, direct) = self.universes.get(&(at / ADDRESSES))?;
        let held = direct.get(at % ADDRESSES / BITS)? & (1 << (at % BITS)) != 0;
        self.byte(at).filter(|_| held)
    }

    /// The intensity of `light`, a light that no dimmer carries: `None` when no source
    /// offered one (A 19).
    pub(crate) fn intensity(&self, light: LightNumber) -> Option<u16> {
        let light = light.index() as usize;
        let page = self.lights.get(&(light / LIGHTS_OF_PAGE))?;
        offered(*page.get(light % LIGHTS_OF_PAGE)?)
    }
}
