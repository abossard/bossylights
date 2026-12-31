//! The queue of the tick thread: the one way into it, and what the tick thread has once it applied
//! each command in it.

use super::{Arrived, Brings, arrival_of, require_tick};
use crate::capacity::{self, Room};
use crate::*;
use cue_stacks::light::Size;
use engine_core::record::Act;
use engine_core::{RawHolds, RecordOption, Transport};

/// A command, when it was sent, when its press arrived at the engine, and what it brings.
pub(crate) struct Sent {
    pub(crate) command: EngineCommand,
    pub(crate) at: Duration,
    /// Load counts from here ([`Sender::arrived`]). It is `at` for all but a press.
    pub(crate) arrived: Arrived,
    pub(crate) brings: Brings,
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
        if let Brings::StopAll(commands) = brings {
            for command in commands {
                self.follow(*command, &Brings::Nothing);
            }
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
                | Transport::Show
                | Transport::End(_) => {}
            }
        }
    }
}

/// Each replacement that opens reserves one command and one retirement so its prepared
/// lane can always be committed. Other commands, including multi-command edits, share
/// the rest.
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
}

/// Free places of the queue for one chunk. Only [`CommandQueue::places`] gives it, so
/// [`Places::send`] is never refused.
pub(super) struct Places<'a> {
    chunk: rtrb::chunks::WriteChunkUninit<'a, Sent>,
    sent: &'a mut u64,
    universes: Universes,
    size: &'a mut Size,
    desk: &'a mut Desk,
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
        }
    }

    pub(super) const fn desk(&self) -> &Desk {
        &self.desk
    }

    pub(super) const fn sent(&self) -> u64 {
        self.sent
    }

    /// The places that are free and not kept.
    pub(super) fn slots(&self) -> usize {
        self.fifo.slots().saturating_sub(self.reserved + self.held)
    }

    /// Places for `count` commands.
    pub(super) fn places<'a>(
        &'a mut self,
        count: usize,
        shared: &'a Shared,
    ) -> Result<Places<'a>, Refusal> {
        require_tick(&shared.life)?;
        if count > self.slots() {
            return Err(Refusal::QueueFull);
        }
        Ok(Places {
            chunk: (self.fifo.write_chunk_uninit(count)).map_err(|_| Refusal::QueueFull)?,
            sent: &mut self.sent,
            universes: self.universes,
            size: &mut self.size,
            desk: &mut self.desk,
            shared,
        })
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

impl Places<'_> {
    /// Queues `commands` in one chunk at the time `at`: the tick takes all of them in one wake. They
    /// arrived with the press `arrival`, or at `at` when no press gave them.
    pub(super) fn send(
        mut self,
        commands: Vec<(EngineCommand, Brings)>,
        at: Duration,
        arrival: Option<Arrived>,
    ) {
        let arrived = arrival_of(arrival, at);
        let mut room = self.grow(&commands);
        for (command, brings) in &commands {
            self.desk.follow(*command, brings);
        }
        let presses = commands.iter().filter(|(of, _)| Act::of(of).is_some());
        // before the tick can see the chunk
        self.shared.waits.admitted(presses.count(), arrived.at);
        let sent = commands.into_iter().map(|(command, brings)| Sent {
            command,
            at,
            arrived,
            brings,
            room: room.take(),
        });
        *self.sent += self.chunk.fill_from_iter(sent) as u64;
    }

    /// The memory that the tick needs for `commands`, when it has less. The only place where it grows.
    fn grow(&mut self, commands: &[(EngineCommand, Brings)]) -> Option<Box<Room>> {
        let needs = (commands.iter()).map(|(command, brings)| capacity::needs(command, brings));
        let mut needs = needs.reduce(|all, needs| all.with(&needs))?;
        let sent = *self.sent + commands.len() as u64;
        let hands = self.desk.hands(commands, sent, self.shared);
        needs.hands = needs.hands.max(hands);
        let grown = capacity::grown(self.size, &needs)?;
        capacity::share(self.shared, &grown);
        self.desk
            .raw
            .take_room(&mut RawHolds::new(&grown.rows, &self.size.rows));
        let made = Box::new(Room::new(self.universes, &grown, self.size));
        *self.size = grown;
        Some(made)
    }
}
