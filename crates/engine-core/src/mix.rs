//! Who wins: the one place that decides between two values for one channel
//! (`docs/design/who-wins.md`, `docs/design/channel-model.md`). Nothing else compares or
//! overrides a level. Each channel is won on its own.
//!
//! | Step | Rule |
//! |---|---|
//! | 1 Offers | a live source offers a byte, or a 16-bit pair as one word. A source may offer nothing at a moment (a gap): a lower source shows through. A channel nobody offers keeps its rest |
//! | 2 Rank | Manual over Show over Autopilot. A direct grab is Manual |
//! | 3 Among equals | the latest start. A channel with `highest`: the greater brightness (the distance from `dark`, 16 bits on a pair), the latest on a tie |
//! | 4 Raw hold | replaces the byte, also with 0 (`Channels`) |
//! | 6 Modifiers | each follower moves toward `dark` by the levels it follows: Blackout (`Channels`) |
//!
//! [`Offers`] is steps 1 to 3. The source table has [`SOURCES`] entries: the plays by
//! slot, then the grabs by [`GrabEntry`]. A channel's source tag names its entry.
//!
//! | A source ends | [`MixRules`] | What is left |
//! |---|---|---|
//! | Manual, `StopLook` | any | nothing: what is underneath shows |
//! | Manual, a once look reaches its end | any | nothing: what is underneath shows |
//! | Show or Autopilot, `StopLook` | [`OtherEnd::Reveal`] | nothing |
//! | Show or Autopilot, `StopLook` | [`OtherEnd::Stay`] | kept; a channel in a gap keeps none |
//! | Manual, `EndFlash`; any, `ReleaseHold` | any | nothing |
//! | a grab, `EndGrab` | any | kept: its offers at its start, until released |
//! | a grab, `ReleaseProperty`, `ReleaseAll` | any | nothing; `ReleaseProperty` leaves the plays |
//! | a kept Show or Autopilot play, rules change to `Reveal` | | nothing. A kept grab stays |

use crate::channel::{ADDRESSES, CHANNELS, Channels, Field, Levels, Pair, SourceTag};
use crate::playback::{PLAYS, PlayState, Plays, Rank};
use crate::{MixRules, OtherEnd};

/// What a stop leaves of a play.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    /// The play is kept: its values stay.
    Keep,
    /// The play ends: what is underneath shows.
    Remove,
}

/// What `StopLook` leaves of a play at `rank` under `rules`.
pub const fn stops(rank: Rank, rules: MixRules) -> End {
    match (rank, rules.other_end) {
        (Rank::Show | Rank::Autopilot, OtherEnd::Stay) => End::Keep,
        (Rank::Manual, _) | (Rank::Show | Rank::Autopilot, OtherEnd::Reveal) => End::Remove,
    }
}

/// Whether a play at `rank` in `state` is kept and `rules` no longer keep it: switching
/// to `Reveal` clears the stopped holds of Show and Autopilot.
pub const fn unkept(rank: Rank, state: PlayState, rules: MixRules) -> bool {
    matches!(state, PlayState::Kept) && matches!(stops(rank, rules), End::Remove)
}

/// Whether a source started at `order` wins over one started at `over`: the latest start.
pub const fn wins(order: u64, over: u64) -> bool {
    order > over
}

/// Entries of the source table: plays and grabs (later Identify). Entry `i` sets the
/// source tag `2 + i` of each channel it wins. The plays come first, by slot.
pub const SOURCES: usize = 1024;

/// Direct grabs at once: the entries of the source table after the plays.
pub const GRABS: usize = SOURCES - PLAYS;

/// What the Mixer compares between two offers for one channel: rank, then start.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Source {
    rank: Rank,
    order: u64,
}

/// A grab's place in the source table, below [`GRABS`]. The front picks it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct GrabEntry(u16);

impl GrabEntry {
    /// `None` at or past [`GRABS`].
    pub const fn new(index: usize) -> Option<Self> {
        if index < GRABS {
            Some(Self(index as u16))
        } else {
            None
        }
    }

    pub const fn index(self) -> usize {
        self.0 as usize
    }
}

/// How a direct grab holds its offers.
///
/// ```text
/// (free) --Start--> Live --Keep--> Kept
///                     |  --Offers--> Live, same start
/// any --Free, ReleaseAll--> (free)
/// ```
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Holding {
    /// Its finger is down: updates reach it.
    Live,
    /// It ended: its offers stay until released.
    Kept,
}

/// A direct grab as the tick keeps it: Manual, its start, how it holds. Its offers are
/// the tick's, by the grab's entry.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Grab {
    pub order: u64,
    pub holding: Holding,
}

/// What a command does to one grab entry.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GrabChange {
    /// A new grab takes the entry, live, as the latest start. Its offers come with it.
    Start,
    /// Its offers are replaced (an update, or lights a newer grab took); its start and
    /// holding stay. Nothing on a free entry.
    Offers,
    /// Its end: kept. Nothing on a free entry.
    Keep,
    /// The entry is free: its offers go.
    Free,
}

/// The direct grabs, by entry. A buffer the caller owns beside the state: a command
/// changes it in place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Grabs([Option<Grab>; GRABS]);

impl Grabs {
    pub const NONE: Self = Self([None; GRABS]);

    /// The grab at `entry`, if any.
    pub fn get(&self, entry: GrabEntry) -> Option<Grab> {
        self.0.get(entry.index()).copied().flatten()
    }

    /// Whether `change` takes the start order `order`: it does exactly when it starts a grab.
    pub(crate) fn change(&mut self, entry: GrabEntry, change: GrabChange, order: u64) -> bool {
        let Some(slot) = self.0.get_mut(entry.index()) else {
            return false;
        };
        match (change, *slot) {
            (GrabChange::Start, _) => {
                *slot = Some(Grab {
                    order,
                    holding: Holding::Live,
                });
                return true;
            }
            (GrabChange::Keep, Some(grab)) => {
                *slot = Some(Grab {
                    holding: Holding::Kept,
                    ..grab
                });
            }
            (GrabChange::Free, _) => *slot = None,
            (GrabChange::Offers | GrabChange::Keep, _) => {}
        }
        false
    }

    /// Every grab let go.
    pub(crate) fn release_all(&mut self) {
        self.0.fill(None);
    }
}

/// One frame's steps 1 to 3: each source offers its words, and each offer takes its
/// channel, or its pair, from what holds it when it wins. The order of the offers does not
/// matter. An offer past the space, or of a source that is not sounding, does nothing.
pub struct Offers<'a> {
    pub(crate) channels: &'a mut Channels,
    pub(crate) plays: &'a Plays,
    pub(crate) grabs: &'a Grabs,
}

impl Offers<'_> {
    /// `word` on `at` from the play in `slot`: a byte takes its high byte.
    pub fn play(&mut self, slot: usize, at: Field, word: u16) {
        if slot < PLAYS {
            self.offer(slot, at, word);
        }
    }

    /// `word` on `at` from the grab at `entry`.
    pub fn grab(&mut self, entry: GrabEntry, at: Field, word: u16) {
        self.offer(PLAYS + entry.index(), at, word);
    }

    /// Entry `by` of the source table, while it sounds.
    fn source(&self, by: usize) -> Option<Source> {
        match by.checked_sub(PLAYS) {
            None => self
                .plays
                .at(by)
                .filter(|play| matches!(play.state, PlayState::Playing | PlayState::Kept))
                .map(|play| Source {
                    rank: play.rank,
                    order: play.order,
                }),
            Some(entry) => self
                .grabs
                .0
                .get(entry)
                .copied()
                .flatten()
                .map(|grab| Source {
                    rank: Rank::Manual,
                    order: grab.order,
                }),
        }
    }

    fn offer(&mut self, by: usize, at: Field, word: u16) {
        let (Some(new), Some(tag)) = (self.source(by), SourceTag::of(by)) else {
            return;
        };
        let place = |at: u32| usize::try_from(at).ok().filter(|at| *at < CHANNELS);
        let (Some(coarse), fine) = (match at {
            Field::Byte(at) => (place(at), None),
            Field::Word(Pair { coarse, fine }) => (place(coarse), Some(place(fine))),
        }) else {
            return;
        };
        let fine = match fine {
            None => None,
            Some(Some(fine)) => Some(fine),
            Some(None) => return,
        };
        let held = self
            .channels
            .source
            .get(coarse)
            .and_then(|tag| tag.entry())
            .and_then(|entry| self.source(entry));
        let channels = &mut *self.channels;
        let Some(flags) = channels.flags.get(coarse) else {
            return;
        };
        let dark = word_at(coarse, fine, |at| channels.dark.get(at).copied());
        let now = word_at(coarse, fine, |at| byte(&channels.value, at));
        let [high, low] = word.to_be_bytes();
        let offered = if fine.is_some() {
            word
        } else {
            u16::from(high)
        };
        if !takes(
            new,
            held,
            flags.highest(),
            (offered.abs_diff(dark), now.abs_diff(dark)),
        ) {
            return;
        }
        for (at, byte) in core::iter::once((coarse, high)).chain(fine.map(|fine| (fine, low))) {
            if let (Some(row), Some(source)) = (
                channels.value.get_mut(at / ADDRESSES),
                channels.source.get_mut(at),
            ) && let Some(value) = row.0.get_mut(at % ADDRESSES)
            {
                (*value, *source) = (byte, tag);
            }
        }
    }
}

/// Whether `new` takes a channel `held` has (if anyone): steps 2 and 3. `bright` is the
/// offer's distance from the channel's dark value and the held one's.
fn takes(new: Source, held: Option<Source>, highest: bool, (bright, over): (u16, u16)) -> bool {
    let Some(held) = held else {
        return true;
    };
    if new.rank != held.rank {
        return new.rank > held.rank;
    }
    if highest && bright != over {
        return bright > over;
    }
    wins(new.order, held.order)
}

/// A channel's byte, or its pair's word, as `bytes` reads them.
fn word_at(at: usize, fine: Option<usize>, bytes: impl Fn(usize) -> Option<u8>) -> u16 {
    let byte = |at: usize| bytes(at).map_or(0, u16::from);
    match fine {
        Some(fine) => (byte(at) << 8) | byte(fine),
        None => byte(at),
    }
}

/// The byte of channel `at` (counted from 0 over the space) in rows of a universe.
fn byte(rows: &[Levels], at: usize) -> Option<u8> {
    rows.get(at / ADDRESSES)?.0.get(at % ADDRESSES).copied()
}

#[cfg(test)]
mod tests {
    use crate::channel::{
        BLACKOUT, ChannelNumbers, ChannelSet, Channels, Configured, Field, Flags, Follows, Levels,
        MODIFIERS, SourceTag, Universes,
    };

    /// The modifier levels with Blackout on or off, the others full.
    fn blackout(on: bool) -> [u8; MODIFIERS] {
        let mut levels = [u8::MAX; MODIFIERS];
        levels[BLACKOUT] = if on { 0 } else { u8::MAX };
        levels
    }

    #[test]
    fn rows_1_and_2_decide_each_channel() {
        let play = SourceTag::of(0).unwrap();
        // (row, what a play offered, raw hold, blackout, byte out, source)
        let cases = [
            ("nothing", None, None, false, 0, SourceTag::REST),
            ("a light", Some(255), None, false, 255, play),
            (
                "2 raw over a light",
                Some(255),
                Some(9),
                false,
                9,
                SourceTag::RAW,
            ),
            (
                "2 raw at 0 over a light",
                Some(255),
                Some(0),
                false,
                0,
                SourceTag::RAW,
            ),
            (
                "2 raw over nothing",
                None,
                Some(9),
                false,
                9,
                SourceTag::RAW,
            ),
            (
                "1 blackout over a raw hold",
                None,
                Some(9),
                true,
                0,
                SourceTag::RAW,
            ),
            ("1 blackout over a light", Some(255), None, true, 0, play),
            (
                "1 blackout over nothing",
                None,
                None,
                true,
                0,
                SourceTag::REST,
            ),
        ];
        let at = ChannelNumbers {
            universe: 1,
            address: 7,
        }
        .check(Universes::ONE)
        .unwrap();
        let beside = ChannelNumbers {
            universe: 1,
            address: 8,
        }
        .check(Universes::ONE)
        .unwrap();
        // channels 7 and 8 of universe 1 are patched, at rest 0, following Blackout
        let patched = [6, 7].map(|at| Configured {
            at,
            rest: 0,
            dark: 0,
            flags: Flags::NONE,
            follows: Follows::BLACKOUT,
        });
        let followers = [6, 7].map(Field::Byte);
        for (row, wrote, hold, dark, out, source) in cases {
            let mut all = Box::new(Channels::NEW);
            all.configure(&[], &patched);
            all.value[0].0[7] = 3; // whatever the frame before left
            all.reset(&patched);
            if let Some(byte) = wrote {
                all.value[0].0[6] = byte;
                all.source[6] = play;
            }
            let (mut raw, mut holds) = ([Levels::ZERO], [ChannelSet::NONE]);
            if let Some(level) = hold {
                raw[0].0[6] = level;
                at.mark(&mut holds, true);
            }
            all.apply_winners(&followers, &raw, &holds, blackout(dark));
            assert_eq!(
                (all.values()[0].0[6], all.source(at)),
                (out, source),
                "{row}"
            );
            assert_eq!(
                (all.values()[0].0[7], all.source(beside)),
                (0, SourceTag::REST)
            );
        }
    }

    #[test]
    fn a_released_hold_gives_the_channel_back_to_rest_in_the_next_frame() {
        let at = ChannelNumbers {
            universe: 1,
            address: 7,
        }
        .check(Universes::ONE)
        .unwrap();
        let mut all = Box::new(Channels::NEW);
        all.rest[6] = 40;
        // (frame, raw hold, byte out, source)
        let frames = [
            ("held", Some(9), 9, SourceTag::RAW),
            ("released", None, 40, SourceTag::REST),
        ];
        for (frame, hold, out, source) in frames {
            all.reset(&[]);
            let (mut raw, mut holds) = ([Levels::ZERO], [ChannelSet::NONE]);
            if let Some(level) = hold {
                raw[0].0[6] = level;
                at.mark(&mut holds, true);
            }
            all.apply_winners(&[], &raw, &holds, blackout(false));
            assert_eq!(
                (all.values()[0].0[6], all.source(at)),
                (out, source),
                "{frame}"
            );
        }
    }

    #[test]
    fn a_patched_channel_a_raw_hold_sets_moves_by_its_levels_once() {
        // channel 7 of universe 1, patched, fades, follows Master at half: the held 200
        // shows 200 x 128 / 255 = 100.4, so 100; moved twice it would be 50
        let patched = [Configured {
            at: 6,
            rest: 0,
            dark: 0,
            flags: Flags::FADE,
            follows: Follows::MASTER,
        }];
        let at = ChannelNumbers {
            universe: 1,
            address: 7,
        }
        .check(Universes::ONE)
        .unwrap();
        let mut all = Box::new(Channels::NEW);
        all.configure(&[], &patched);
        all.reset(&patched);
        let (mut raw, mut holds) = ([Levels::ZERO], [ChannelSet::NONE]);
        raw[0].0[6] = 200;
        at.mark(&mut holds, true);
        all.apply_winners(&[Field::Byte(6)], &raw, &holds, levels(&[(0, 128)]));
        assert_eq!(
            (all.values()[0].0[6], all.source(at)),
            (100, SourceTag::RAW)
        );
    }

    /// The levels with `slots` set, the others full.
    fn levels(slots: &[(usize, u8)]) -> [u8; MODIFIERS] {
        let mut levels = [u8::MAX; MODIFIERS];
        for (slot, level) in slots {
            levels[*slot] = *level;
        }
        levels
    }

    #[test]
    fn a_pair_follower_moves_as_one_word() {
        use crate::channel::Pair;
        // Master at 128 (half) is slot 0. Worked by hand (docs/design/channel-model.md,
        // Rules): 0xB333 = 45,875; x 128 / 255 = 23,027.45, so 0x59F3: 89, 243. Byte by
        // byte it would be 90, 26. A reverse dimmer, dark 0xFFFF, at 0x4C00 = 19,456:
        // 65,535 - round(46,079 x 128 / 255) = 42,405 = 0xA5A5.
        let both = Follows::MASTER.with(Follows::BLACKOUT);
        let (fade, jump) = (Flags::FADE.with(Flags::PAIR), Flags::PAIR);
        let master = levels(&[(0, 128)]);
        // (case, flags, dark bytes, value bytes, levels, out)
        let cases = [
            ("master half", fade, [0, 0], [0xB3, 0x33], master, [89, 243]),
            (
                "blackout",
                fade,
                [0, 0],
                [0xB3, 0x33],
                blackout(true),
                [0, 0],
            ),
            (
                "master and blackout full",
                fade,
                [0, 0],
                [0xB3, 0x33],
                blackout(false),
                [0xB3, 0x33],
            ),
            (
                "reverse, master half",
                fade,
                [255, 255],
                [0x4C, 0],
                master,
                [165, 165],
            ),
            (
                "reverse, blackout",
                fade,
                [255, 255],
                [0x4C, 0],
                blackout(true),
                [255, 255],
            ),
            (
                "jump, master half",
                jump,
                [0, 0],
                [0xB3, 0x33],
                master,
                [0xB3, 0x33],
            ),
            (
                "jump, master 0",
                jump,
                [3, 0],
                [0xB3, 0x33],
                levels(&[(0, 0)]),
                [3, 0],
            ),
        ];
        for (case, flags, dark, value, levels, out) in cases {
            let pair = [0, 1].map(|at| Configured {
                at,
                rest: 0,
                dark: dark[at as usize],
                flags,
                follows: both,
            });
            let followers = [Field::Word(Pair { coarse: 0, fine: 1 })];
            let mut all = Box::new(Channels::NEW);
            all.configure(&[], &pair);
            all.reset(&pair);
            all.value[0].0[..2].copy_from_slice(&value);
            all.apply_winners(&followers, &[Levels::ZERO], &[ChannelSet::NONE], levels);
            assert_eq!(all.values()[0].0[..2], out, "{case}");
        }
    }

    #[test]
    fn a_channel_follows_only_the_slots_it_names() {
        // channels 1 to 4 patched at 200, fading, following nothing, Master, Blackout,
        // both. Channel 5 is unpatched and has a raw hold of 200. It follows Blackout only.
        let follows = [
            Follows::NONE,
            Follows::MASTER,
            Follows::BLACKOUT,
            Follows::MASTER.with(Follows::BLACKOUT),
        ];
        let patched: Vec<Configured> = (0..4)
            .map(|at| Configured {
                at,
                rest: 200,
                dark: 0,
                flags: Flags::FADE,
                follows: follows[at as usize],
            })
            .collect();
        let followers = [1, 2, 3].map(Field::Byte);
        let held = ChannelNumbers {
            universe: 1,
            address: 5,
        }
        .check(Universes::ONE)
        .unwrap();
        // (case, levels, bytes of channels 1 to 5): 200 x 128 / 255 = 100.4
        let cases = [
            ("all full", levels(&[]), [200, 200, 200, 200, 200]),
            (
                "master half",
                levels(&[(0, 128)]),
                [200, 100, 200, 100, 200],
            ),
            ("blackout", blackout(true), [200, 200, 0, 0, 0]),
        ];
        for (case, levels, out) in cases {
            let mut all = Box::new(Channels::NEW);
            all.configure(&[], &patched);
            all.reset(&patched);
            let (mut raw, mut holds) = ([Levels::ZERO], [ChannelSet::NONE]);
            raw[0].0[4] = 200;
            held.mark(&mut holds, true);
            all.apply_winners(&followers, &raw, &holds, levels);
            assert_eq!(all.values()[0].0[..5], out, "{case}");
        }
    }

    #[test]
    fn a_follower_moves_toward_dark_by_its_levels() {
        let (fade, jump) = (Flags::FADE, Flags::NONE);
        let blackout_bit = Follows::BLACKOUT;
        let (master, group) = (Follows(1), Follows(1 << 2));
        let master_and_group = Follows(1 | 1 << 2);
        let with = |slots: &[(usize, u8)]| {
            let mut levels = [u8::MAX; MODIFIERS];
            for (slot, level) in slots {
                levels[*slot] = *level;
            }
            levels
        };
        // (case, value, dark, flags, follows, levels, out)
        let cases = [
            (
                "jump, blackout on",
                200,
                0,
                jump,
                blackout_bit,
                blackout(true),
                0,
            ),
            (
                "jump, blackout off",
                200,
                0,
                jump,
                blackout_bit,
                blackout(false),
                200,
            ),
            (
                "fade, blackout on",
                200,
                0,
                fade,
                blackout_bit,
                blackout(true),
                0,
            ),
            (
                "fade, blackout off",
                200,
                0,
                fade,
                blackout_bit,
                blackout(false),
                200,
            ),
            (
                "reverse dimmer dark",
                10,
                255,
                fade,
                blackout_bit,
                blackout(true),
                255,
            ),
            (
                "master at half",
                200,
                0,
                fade,
                master,
                with(&[(0, 128)]),
                100,
            ),
            // 255 x 128 / 255 = 128
            (
                "full at master 128",
                255,
                0,
                fade,
                master,
                with(&[(0, 128)]),
                128,
            ),
            // 200 x 64 / 255 = 50.20
            (
                "master at a quarter",
                200,
                0,
                fade,
                master,
                with(&[(0, 64)]),
                50,
            ),
            // a level at 0: dark, wherever dark is
            (
                "jump at master 0",
                200,
                10,
                jump,
                master,
                with(&[(0, 0)]),
                10,
            ),
            // a slot it does not follow moves nothing
            (
                "blackout on, follows master",
                200,
                0,
                fade,
                master,
                blackout(true),
                200,
            ),
            (
                "half rounds away from dark",
                1,
                0,
                fade,
                master,
                with(&[(0, 128)]),
                1,
            ),
            (
                "under half rounds to dark",
                1,
                0,
                fade,
                master,
                with(&[(0, 127)]),
                0,
            ),
            (
                "toward a dark of 255",
                0,
                255,
                fade,
                master,
                with(&[(0, 128)]),
                127,
            ),
            (
                "jump at 1 stays",
                200,
                0,
                jump,
                master,
                with(&[(0, 1)]),
                200,
            ),
            (
                "one rounding for two",
                255,
                0,
                fade,
                master_and_group,
                with(&[(0, 128), (2, 128)]),
                64,
            ),
            (
                "a slot not followed",
                200,
                0,
                fade,
                group,
                with(&[(0, 0), (1, 0)]),
                200,
            ),
            (
                "follows nothing",
                200,
                0,
                fade,
                Follows(0),
                [0; MODIFIERS],
                200,
            ),
            (
                "all eight full",
                255,
                0,
                fade,
                Follows(0xff),
                [255; MODIFIERS],
                255,
            ),
            (
                // Blackout is on only at 0: 255 x (254 / 255)^7 = 248.08
                "all eight at 254",
                255,
                0,
                fade,
                Follows(0xff),
                [254; MODIFIERS],
                248,
            ),
            (
                // one rounding: 1 x 128 x 128 / 255^2 = 0.25; one per level gives 1
                "one rounding for all levels",
                1,
                0,
                fade,
                master_and_group,
                with(&[(0, 128), (2, 128)]),
                0,
            ),
            (
                "blackout after master and group",
                200,
                9,
                fade,
                Follows(0xff),
                with(&[(0, 128), (1, 0), (2, 128)]),
                9,
            ),
        ];
        for (case, value, dark, flags, follows, levels, out) in cases {
            // one channel as the mixer left it, through the frame's own pass
            let mut all = Box::new(Channels::NEW);
            all.value[0].0[6] = value;
            (all.dark[6], all.flags[6], all.follows[6]) = (dark, flags, follows);
            let (raw, holds) = ([Levels::ZERO], [ChannelSet::NONE]);
            all.apply_winners(&[Field::Byte(6)], &raw, &holds, levels);
            assert_eq!(all.values()[0].0[6], out, "{case}");
        }
    }
}

#[cfg(test)]
mod offers {
    use super::*;
    use crate::channel::{Configured, Flags, Follows};
    use crate::clock::{Clock, When};
    use crate::playback::{Launches, PlayId};
    use Rank::Show;
    use core::time::Duration;

    /// Who offers: a play in a slot at a rank, kept or not, a slot where no play
    /// started, or a grab at an entry.
    #[derive(Clone, Copy, Debug)]
    enum By {
        Play(usize, Rank),
        Waiting(usize),
        NoPlay(usize),
        Grab(usize),
    }
    use By::{Play, Waiting};
    const fn grab(entry: usize) -> By {
        By::Grab(entry)
    }

    /// One offer: by whom, its start order, where, the word.
    type Sent = (By, u64, Field, u16);

    const DIMMER: u32 = 0;
    const PAIR: Field = Field::Word(Pair { coarse: 1, fine: 2 });

    /// Channel 0 a dimmer, 1 and 2 a pair, as `dark` and `flags` say.
    fn config(dark: u8, flags: Flags) -> [Configured; 3] {
        [0, 1, 2].map(|at| Configured {
            at,
            rest: 7,
            dark,
            flags,
            follows: Follows::NONE,
        })
    }

    /// The channels once `sent` is offered in its order, before raw holds and modifiers.
    fn offered(config: &[Configured], sent: &[Sent]) -> Box<Channels> {
        let mut channels = Box::new(Channels::NEW);
        channels.configure(&[], config);
        channels.reset(config);
        let (mut plays, mut grabs) = (Plays::NONE, Grabs::NONE);
        for (by, order, _, _) in sent {
            let (slot, rank, when) = match *by {
                Play(slot, rank) => (slot, rank, When::Now),
                Waiting(slot) => (slot, Show, When::Beat),
                By::NoPlay(_) => continue,
                By::Grab(entry) => {
                    grabs.change(GrabEntry::new(entry).unwrap(), GrabChange::Start, *order);
                    continue;
                }
            };
            let id = PlayId::new(slot, 1).unwrap();
            let clock = Clock::START.settle(Duration::from_millis(1));
            let mut launches = Launches::from(0).0;
            plays.start(
                (id, 7, rank),
                when,
                &clock,
                Duration::ZERO,
                (*order, &mut launches),
            );
        }
        let mut offers = Offers {
            channels: &mut channels,
            plays: &plays,
            grabs: &grabs,
        };
        for (by, _, at, word) in sent {
            match *by {
                Play(slot, _) | Waiting(slot) | By::NoPlay(slot) => {
                    offers.play(slot, *at, *word);
                }
                By::Grab(entry) => offers.grab(GrabEntry::new(entry).unwrap(), *at, *word),
            }
        }
        channels
    }

    #[test]
    fn a_source_that_does_not_sound_offers_nothing() {
        let config = config(0, Flags::FADE);
        let byte = Field::Byte(DIMMER);
        let last = CHANNELS as u32 - 1;
        let past = Field::Word(Pair {
            coarse: last,
            fine: last + 1,
        });
        let grab_0 = (grab(0), 1, PAIR, 0x5000);
        // (case, offers, the ones of them that sound: the space is as if only they offered)
        let cases: [(&str, Vec<Sent>, Vec<Sent>); 4] = [
            (
                "a waiting play",
                vec![(Waiting(4), 1, byte, 0x5000)],
                vec![],
            ),
            (
                "past the space",
                vec![(Play(1, Show), 1, Field::Byte(u32::MAX), 0x5000)],
                vec![],
            ),
            (
                "a pair whose fine byte is past the space",
                vec![(Play(1, Show), 1, past, 0x5000)],
                vec![],
            ),
            (
                "a slot past the play table, while grab 0 sounds",
                vec![grab_0, (By::NoPlay(PLAYS), 2, byte, 0x5000)],
                vec![grab_0],
            ),
        ];
        for (case, sent, sounding) in cases {
            let (seen, only) = (offered(&config, &sent), offered(&config, &sounding));
            assert!(seen.value == only.value, "{case}: bytes");
            assert!(seen.source == only.source, "{case}: sources");
        }
    }

    #[test]
    fn a_grab_entry_follows_its_changes() {
        let entry = GrabEntry::new(3).unwrap();
        let live = |order| {
            Some(Grab {
                order,
                holding: Holding::Live,
            })
        };
        let kept = |order| {
            Some(Grab {
                order,
                holding: Holding::Kept,
            })
        };
        // (case, before, change, after, takes the order)
        let cases = [
            ("start on free", None, GrabChange::Start, live(9), true),
            (
                "start on a kept one",
                kept(2),
                GrabChange::Start,
                live(9),
                true,
            ),
            (
                "offers keep the start",
                live(2),
                GrabChange::Offers,
                live(2),
                false,
            ),
            ("offers on free", None, GrabChange::Offers, None, false),
            ("keep", live(2), GrabChange::Keep, kept(2), false),
            ("keep on free", None, GrabChange::Keep, None, false),
            ("free", kept(2), GrabChange::Free, None, false),
        ];
        for (case, before, change, after, takes) in cases {
            let mut grabs = Grabs::NONE;
            grabs.0[3] = before;
            assert_eq!(grabs.change(entry, change, 9), takes, "{case}");
            assert_eq!(grabs.get(entry), after, "{case}");
        }
        assert_eq!(GrabEntry::new(GRABS), None);
        assert_eq!(GRABS + PLAYS, SOURCES);
    }
}
