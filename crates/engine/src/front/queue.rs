//! The queue of the tick thread: the one way into it, and what the tick thread has once it applied
//! each command in it.

use super::{Arrived, Brings, arrival_of, require_tick};
use crate::grabs::RawHolds;
use crate::output_wait::OutputWaits;
use crate::*;
use engine_core::record::Act;
use engine_core::{RecordOption, Transport};

/// A command, when it was sent, when its press arrived at the engine, and what it brings.
pub(crate) struct Sent {
    pub(crate) command: EngineCommand,
    pub(crate) at: Duration,
    /// Load counts from here ([`Sender::arrived`]). It is `at` for all but a press.
    pub(crate) arrived: Arrived,
    pub(crate) brings: Brings,
}

/// What the tick thread has once it applied each command sent. The show file keeps none of it but
/// the group masters.
pub(super) struct Desk {
    /// The Grand Master, 255 full.
    pub(super) master: u8,
    /// The level of each group master slot of the patch: full where it has no group master.
    pub(super) group_masters: [u8; GROUP_MASTERS],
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
}

impl Desk {
    fn follow(&mut self, command: EngineCommand) {
        if let Some(change) = command.raw() {
            self.raw.apply(change);
        }
        if let EngineCommand::Master { level } = command {
            self.master = level;
        }
        if let EngineCommand::GroupMasters { levels } = command {
            self.group_masters = levels;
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
                Transport::Play | Transport::Pause | Transport::Jump(_) | Transport::Show => {}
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
    desk: Desk,
}

/// Free places of the queue for one chunk. Only [`CommandQueue::places`] gives it, so
/// [`Room::send`] is never refused.
pub(super) struct Room<'a> {
    chunk: rtrb::chunks::WriteChunkUninit<'a, Sent>,
    sent: &'a mut u64,
    desk: &'a mut Desk,
    waits: &'a OutputWaits,
}

impl CommandQueue {
    pub(super) fn new(fifo: rtrb::Producer<Sent>, universes: Universes) -> Self {
        Self {
            fifo,
            reserved: 0,
            held: 0,
            sent: 0,
            desk: Desk {
                master: u8::MAX,
                group_masters: [u8::MAX; GROUP_MASTERS],
                locked: false,
                record_option: RecordOption::ChangedAttributes,
                perform: false,
                song: None,
                raw: RawHolds::new(universes),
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

    /// Room for `count` commands.
    pub(super) fn places<'a>(
        &'a mut self,
        count: usize,
        shared: &'a Shared,
    ) -> Result<Room<'a>, Refusal> {
        require_tick(&shared.life)?;
        if count > self.slots() {
            return Err(Refusal::QueueFull);
        }
        Ok(Room {
            chunk: (self.fifo.write_chunk_uninit(count)).map_err(|_| Refusal::QueueFull)?,
            sent: &mut self.sent,
            desk: &mut self.desk,
            waits: &shared.waits,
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

impl Room<'_> {
    /// Queues `commands` in one chunk at the time `at`: the tick takes all of them in one wake. They
    /// arrived with the press `arrival`, or at `at` when no press gave them.
    pub(super) fn send(
        self,
        commands: Vec<(EngineCommand, Brings)>,
        at: Duration,
        arrival: Option<Arrived>,
    ) {
        let arrived = arrival_of(arrival, at);
        for (command, _) in &commands {
            self.desk.follow(*command);
        }
        let presses = commands.iter().filter(|(of, _)| Act::of(of).is_some());
        // before the tick can see the chunk
        self.waits.admitted(presses.count(), arrived.at);
        let sent = commands.into_iter().map(|(command, brings)| Sent {
            command,
            at,
            arrived,
            brings,
        });
        *self.sent += self.chunk.fill_from_iter(sent) as u64;
    }
}
