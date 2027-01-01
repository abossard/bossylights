//! The queue of the tick thread: the one way into it, and what the tick thread has once it applied
//! each command in it.

use super::{Arrived, Brings, arrival_of, require_tick};
use crate::capacity::{self, Room};
use crate::*;
use cue_stacks::light::Size;
use engine_core::record::Act;
use engine_core::{RawHolds, RecordOption, Transport};

/// The commands of one chunk, when it was sent and when its press arrived at the engine. It takes 1 place
/// of the queue, for any number of commands.
pub(crate) struct Sent {
    pub(crate) first: Queued,
    /// The commands after the first one. Only a chunk of 2 or more commands has memory that goes back.
    pub(crate) rest: Box<[Queued]>,
    pub(crate) at: Duration,
    /// Load counts from here ([`Sender::arrived`]). It is `at` for all but a press.
    pub(crate) arrived: Arrived,
}

/// A command of a chunk, and what it brings.
pub(crate) struct Queued {
    pub(crate) command: EngineCommand,
    pub(crate) brings: Brings,
    /// What Load counts and the records show: only the first command of a chunk that does this has it. So a
    /// press is 1 press, also when it changes many parts.
    pub(crate) act: Option<Act>,
    /// The larger memory that the commands from this one on need.
    pub(crate) room: Option<Box<Room>>,
}

/// What the tick thread has once it applied each command sent. The show file keeps none of it but
/// the group masters.
pub(super) struct Desk {
    /// The Grand Master, 255 full.
    pub(super) master: u8,
    /// The level of each group master of the patch, by its slot: full where it has none.
    pub(super) group_masters: Vec<u8>,
    /// Whether Execute is locked (Q23): a press changes it, so an edit prepared before
    /// is checked again when it is admitted.
    pub(super) locked: bool,
    /// The Record option of the programmer (M7, A 126): what Record stores.
    pub(super) record_option: RecordOption,
    /// Whether PERFORM is on (SONG-PERFORM, A 175): Play, Pause and Jump of the open song are
    /// refused.
    pub(super) perform: bool,
    /// The audio hash of the open song.
    pub(super) song: Option<[u8; 32]>,
    /// The raw channels that are held.
    pub(super) raw: RawHolds,
    /// How many things the hand takes from the take of the open song with the commands that the last frame
    /// did not have yet: the number of the last command of each chunk, and its things.
    taken: Vec<(u64, usize)>,
}

impl Desk {
    /// How many things the hand can have once the tick thread applied `commands`, which `sent` counts
    /// already. 0 when they take none.
    fn hands(&mut self, commands: &[(EngineCommand, Brings)], sent: u64, shared: &Shared) -> usize {
        let of = |(_, brings): &(EngineCommand, Brings)| {
            if let Brings::HandTakes(taken) = brings {
                taken.len()
            } else {
                0
            }
        };
        let more: usize = commands.iter().map(of).sum();
        if more == 0 {
            return 0;
        }
        let (had, applied) = shared.before_masters.hands();
        self.taken.retain(|(sent, _)| *sent > applied);
        self.taken.push((sent, more));
        had + self.taken.iter().map(|(_, more)| more).sum::<usize>()
    }

    fn follow(&mut self, command: EngineCommand, brings: &Brings) {
        if let Some(change) = command.raw() {
            self.raw.change(change);
        }
        if let EngineCommand::Master { level } = command {
            self.master = level;
        }
        if let Brings::GroupMasters(levels) = brings {
            self.group_masters = levels.to_vec();
        }
        if let EngineCommand::Lock { on } = command {
            self.locked = on;
        }
        if let EngineCommand::RecordOption { option } = command {
            self.record_option = option;
        }
        if let EngineCommand::Transport(transport) = command {
            match transport {
                Transport::Perform(on) => self.perform = on,
                Transport::Open(song) => self.song = song,
                Transport::Play
                | Transport::Pause
                | Transport::Jump(_)
                | Transport::Speed(_)
                | Transport::Sound { .. }
                | Transport::Show
                | Transport::Stop(_)
                | Transport::StopStack { .. }
                | Transport::End(_) => {}
            }
        }
    }
}

/// Each replacement that opens reserves one place and one retirement so its prepared
/// lane can always be committed. Other chunks share the rest.
pub(super) struct CommandQueue {
    fifo: rtrb::Producer<Sent>,
    /// The places of the replacements that open now: one for each.
    reserved: usize,
    /// One place for the let-go of each hand that holds Blackout, one for the release of each
    /// button that a hand holds, and one for the end of the light of Doctor: none of them is
    /// refused for room.
    held: usize,
    /// Commands sent so far: [`Snapshot::applied`] counts the same.
    sent: u64,
    universes: Universes,
    /// How much memory the tick has once it applied each command sent.
    size: Size,
    desk: Desk,
    /// The commands since [`Self::gather`], which has their place.
    gathered: Option<Vec<Queued>>,
}

/// The free place of the queue for one chunk. Only [`CommandQueue::place`] gives it, so
/// [`Place::send`] is never refused.
pub(super) struct Place<'a> {
    queue: &'a mut CommandQueue,
    shared: &'a Shared,
}

impl CommandQueue {
    pub(super) fn new(fifo: rtrb::Producer<Sent>, universes: Universes) -> Self {
        Self {
            fifo,
            reserved: 0,
            held: 0,
            sent: 0,
            universes,
            size: Size::default(),
            desk: Desk {
                master: u8::MAX,
                group_masters: Vec::new(),
                locked: false,
                record_option: RecordOption::ChangedAttributes,
                perform: false,
                song: None,
                raw: RawHolds::default(),
                taken: Vec::new(),
            },
            gathered: None,
        }
    }

    pub(super) const fn desk(&self) -> &Desk {
        &self.desk
    }

    pub(super) const fn sent(&self) -> u64 {
        self.sent
    }

    /// The plays that the tick has room for once it applied each command sent.
    pub(super) const fn plays(&self) -> usize {
        self.size.plays
    }

    /// The places that are free and not kept. Commands that are gathered need none.
    pub(super) fn slots(&self) -> usize {
        if self.gathered.is_some() {
            return usize::MAX;
        }
        self.fifo.slots().saturating_sub(self.reserved + self.held)
    }

    /// The place for one chunk.
    pub(super) fn place<'a>(&'a mut self, shared: &'a Shared) -> Result<Place<'a>, Refusal> {
        require_tick(&shared.life)?;
        if self.slots() == 0 {
            return Err(Refusal::QueueFull);
        }
        Ok(Place {
            queue: self,
            shared,
        })
    }

    /// From now on [`Place::send`] gathers its commands for 1 chunk, up to [`Self::end_gather`]. The caller
    /// found a free place.
    pub(super) fn gather(&mut self) {
        self.gathered = Some(Vec::new());
    }

    /// Queues the gathered commands as [`Place::send`] does.
    pub(super) fn end_gather(&mut self, at: Duration, arrival: Option<Arrived>, shared: &Shared) {
        let queued = self.gathered.take().unwrap_or_default();
        self.queue(queued, at, arrival, shared);
    }

    fn queue(
        &mut self,
        queued: Vec<Queued>,
        at: Duration,
        arrival: Option<Arrived>,
        shared: &Shared,
    ) {
        let arrived = arrival_of(arrival, at);
        let presses = queued.iter().filter(|each| each.act.is_some()).count();
        let mut queued = queued.into_iter();
        let Some(first) = queued.next() else {
            return;
        };
        // before the tick can see the chunk
        shared.waits.admitted(presses, arrived.at);
        let _ = self.fifo.push(Sent {
            first,
            rest: queued.collect(),
            at,
            arrived,
        });
    }

    /// Keeps `count` places for commands that must not be refused.
    pub(super) const fn keep(&mut self, count: usize) {
        self.held += count;
    }

    pub(super) const fn give_back(&mut self, count: usize) {
        self.held -= count;
    }

    /// Keeps the place of a replacement that opens.
    pub(super) const fn reserve(&mut self) {
        self.reserved += 1;
    }

    pub(super) const fn end_reserve(&mut self) {
        self.reserved -= 1;
    }

    pub(super) const fn reserved(&self) -> usize {
        self.reserved
    }
}

impl Place<'_> {
    /// Queues `commands` in one chunk at the time `at`: the tick takes all of them in one wake. They
    /// arrived with the press `arrival`, or at `at` when no press gave them.
    pub(super) fn send(
        mut self,
        commands: Vec<(EngineCommand, Brings)>,
        at: Duration,
        arrival: Option<Arrived>,
    ) {
        let mut room = self.grow(&commands);
        let Self { queue, shared } = self;
        queue.sent += commands.len() as u64;
        let gathered = queue.gathered.take();
        let gathers = gathered.is_some();
        let mut queued = gathered.unwrap_or_default();
        queued.reserve(commands.len());
        for (command, brings) in commands {
            queue.desk.follow(command, &brings);
            let act = Act::of(&command);
            let act = act.filter(|_| !queued.iter().any(|each: &Queued| each.act == act));
            queued.push(Queued {
                command,
                brings,
                act,
                room: room.take(),
            });
        }
        if gathers {
            queue.gathered = Some(queued);
        } else {
            queue.queue(queued, at, arrival, shared);
        }
    }

    /// The memory that the tick needs for `commands`, when it has less. The only place where it grows.
    fn grow(&mut self, commands: &[(EngineCommand, Brings)]) -> Option<Box<Room>> {
        let needs = (commands.iter()).map(|(command, brings)| capacity::needs(command, brings));
        let mut needs = needs.reduce(|all, needs| all.with(&needs))?;
        let queue = &mut *self.queue;
        let sent = queue.sent + commands.len() as u64;
        let hands = queue.desk.hands(commands, sent, self.shared);
        needs.hands = needs.hands.max(hands);
        let grown = capacity::grown(&queue.size, &needs)?;
        capacity::share(self.shared, &grown);
        let raw = &mut queue.desk.raw;
        raw.take_room(&mut RawHolds::new(&grown.rows, &queue.size.rows));
        let made = Box::new(Room::new(queue.universes, &grown, &queue.size));
        queue.size = grown;
        Some(made)
    }
}
