//! Who has each channel, from the records of control: the cue stack that gives it a value, and
//! whether the programmer holds it over this cue stack.

use alloc::collections::BTreeMap;
use alloc::sync::Arc;
use alloc::vec::Vec;
use core::ops::Range;
use engine_core::record::{Part, PartKind, Sound};
use engine_core::{SongLevel, SongPart, SourceTag};

/// The default is a frame in which nothing gives a value.
#[derive(Clone, Default)]
pub(crate) struct Control {
    /// Each source with a channel, by its entry of the source table.
    sources: BTreeMap<usize, Source>,
    /// The copies of the projection share them until one of them changes.
    channels: Arc<Vec<Channel>>,
}

#[derive(Clone, Copy)]
struct Channel {
    /// Who has it while the programmer does not hold it.
    play: SourceTag,
    held: bool,
}

#[derive(Clone, Default)]
struct Source {
    /// Its cue stack, while it gives values.
    stack: Option<u16>,
    /// The channels that it has while the programmer does not hold them.
    has: usize,
    /// Those that the programmer holds.
    held: usize,
}

impl Control {
    /// A cue stack starts or ends to give values.
    pub(crate) fn play(&mut self, sound: Sound, on: bool) {
        let source = self.sources.entry(sound.entry.into()).or_default();
        source.stack = on.then_some(sound.stack);
        self.sources.retain(|_, source| source.counts());
    }

    /// `count` channels from the channel `first` on go to the play `to`.
    pub(crate) fn moved(&mut self, first: u16, count: u16, to: SourceTag) {
        self.change(first, count, |channel| channel.play = to);
    }

    /// The programmer takes `count` channels from the channel `first` on, or lets them go.
    pub(crate) fn hold(&mut self, first: u16, count: u16, on: bool) {
        self.change(first, count, |channel| channel.held = on);
    }

    fn change(&mut self, first: u16, count: u16, change: impl Fn(&mut Channel)) {
        let (first, end) = (usize::from(first), usize::from(first) + usize::from(count));
        let channels = Arc::make_mut(&mut self.channels);
        channels.resize(channels.len().max(end), Channel::FREE);
        for channel in channels.get_mut(first..end).unwrap_or_default() {
            let of = |channel: &Channel| (channel.play.entry(), usize::from(channel.held));
            let (entry, held) = of(channel);
            if let Some(source) = entry.and_then(|entry| self.sources.get_mut(&entry)) {
                source.has = source.has.saturating_sub(1);
                source.held = source.held.saturating_sub(held);
            }
            change(channel);
            let (entry, held) = of(channel);
            if let Some(entry) = entry {
                let source = self.sources.entry(entry).or_default();
                source.has += 1;
                source.held += held;
            }
        }
        self.sources.retain(|_, source| source.counts());
    }

    /// Each of `channels` that somebody has now: the programmer, a cue stack, or the open song for
    /// its own cues.
    pub(crate) fn holders(&self, channels: Range<u32>) -> impl Iterator<Item = (u32, Part)> {
        let end = self.channels.len().min(channels.end as usize);
        let known = self.channels.get(channels.start as usize..end);
        let known = channels.zip(known.unwrap_or_default());
        known.filter_map(|(at, channel)| {
            let holder = if channel.held {
                Part::only(PartKind::Programmer)
            } else {
                self.cue_stack(channel.play)
                    .or_else(|| cues_of_song(channel.play))?
            };
            Some((at, holder))
        })
    }

    /// Whether the programmer holds the channel `at`.
    pub(crate) fn is_held(&self, at: u32) -> bool {
        (self.channels.get(at as usize)).is_some_and(|channel| channel.held)
    }

    /// The cue stacks that give values now.
    pub(crate) fn running(&self) -> impl Iterator<Item = Part> {
        let stacks = self.sources.values().filter_map(|source| source.stack);
        stacks.map(Part::cue_stack)
    }

    /// The cue stack with the tag `tag`. `None` for one that ended.
    pub(crate) fn cue_stack(&self, tag: SourceTag) -> Option<Part> {
        let source = self.sources.get(&tag.entry()?)?;
        source.stack.map(Part::cue_stack)
    }

    /// For each cue stack, the part of its channels that the programmer does not hold, in percent.
    /// A cue stack with no channel, for example under another one, has no value.
    pub(crate) fn shares(&self) -> impl Iterator<Item = (Part, f64)> {
        let running = self.sources.values().filter(|source| source.has > 0);
        running.filter_map(|source| {
            let free = source.has.saturating_sub(source.held);
            let share = 100.0 * free as f64 / source.has as f64;
            Some((Part::cue_stack(source.stack?), share))
        })
    }

    /// The channels of the cue stack `part` that the programmer holds.
    pub(crate) fn held_of(&self, part: Part) -> impl Iterator<Item = u16> {
        let channels = (0..).zip(self.channels.iter());
        let held = channels
            .filter(move |(_, channel)| channel.held && self.cue_stack(channel.play) == Some(part));
        held.map(|(at, _)| at)
    }
}

/// The open song, when `tag` is one of its own cues, which are in no cue stack.
fn cues_of_song(tag: SourceTag) -> Option<Part> {
    let part = SongPart::at(tag.entry()?)?;
    matches!(part.level, SongLevel::Cues | SongLevel::Values).then_some(Part::only(PartKind::Song))
}

impl Channel {
    const FREE: Self = Self {
        play: SourceTag::REST,
        held: false,
    };
}

impl Source {
    fn counts(&self) -> bool {
        self.stack.is_some() || self.has > 0
    }
}
