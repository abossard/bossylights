//! The memory of the output thread. It has room for the show as it is, and grows with it: the front sees in 1
//! place what the commands of a chunk need ([`needs`]), makes larger memory, and sends it with the first
//! command of the chunk. The output thread goes on in it and sends its old memory back.
//!
//! ```text
//! front: Size::covers? no --> Room::new --Sent::room--> tick: Ticker::take_room --Retired::Room--> free thread
//! ```

use crate::cutover::Effect;
use crate::doctor_light::DoctorHolds;
use crate::front::{Brings, Retired};
use crate::lane::Lane;
use crate::lit::Shines;
use crate::publication::BOXES;
use crate::snapshot::{OutputHealth, Snapshot};
use crate::tick::{Accepted, Switch};
use crate::{
    EngineCommand, Levels, OutputNumber, PlayId, Priority, QUEUE, Shared, Universes, lane,
};
use cue_stacks::light::{Frame, Live, Plans, Size, longer};
use engine_core::record::Told;
use engine_core::{RawChange, RawHolds, Rows, Stop};
use std::iter;
use std::time::Duration;

/// All memory of the output thread whose size depends on the show.
pub(crate) struct Room {
    pub plans: Plans,
    pub live: Live,
    /// The last frame.
    pub out: Frame,
    /// The raw channels that the programmer holds.
    pub held: RawHolds,
    /// The light of Doctor, over the raw channels.
    pub doctor: DoctorHolds,
    /// The light of Find and Highlight, over that of Doctor.
    pub shines: Shines,
    /// What the reader of the records knows.
    pub told: Told,
    pub plays: Plays,
    pub outputs: Outputs,
    /// Pictures of this size, for those that go round with less room.
    pub pictures: Vec<Box<Snapshot>>,
    /// The 2 ends of a longer way back, for more plays: the output thread takes the first one, and the
    /// free thread takes the second one from the room that comes back.
    pub back: Option<rtrb::Producer<Retired>>,
    pub next: Option<rtrb::Consumer<Retired>>,
}

/// The boxes (devices, writers, plans) that may be on their way back from the output thread, with room for
/// `plays`. The plan of each play goes back once when the play ends: its return is kept for it when it
/// starts. The sender sends nothing that adds one while this many are not freed yet, so the queue back cannot
/// fill up, and a release needs only a place in the command queue.
pub const fn returns(plays: usize) -> usize {
    (1 << 13) + 4 * plays
}

/// The queue back for [`returns`]. It has more places for the memory that goes back when the show grew.
pub(crate) fn way_back(plays: usize) -> (rtrb::Producer<Retired>, rtrb::Consumer<Retired>) {
    rtrb::RingBuffer::new(returns(plays) + 4 * QUEUE)
}

/// What the output thread has for each play, by slot.
pub(crate) struct Plays {
    /// The time that it took in the last frame.
    pub took: Vec<Option<Duration>>,
    /// The stop that waits for the launch of a play, by the slot of the play that stops: the
    /// play that launches, and how the other play stops (A 134).
    pub stops: Vec<Option<(PlayId, Stop)>>,
    /// Whether 1 of `stops` can wait.
    pub stops_wait: bool,
}

/// What the output thread has for each output, by slot.
pub(crate) struct Outputs {
    /// Its own thread.
    pub devices: Vec<Option<Box<Lane>>>,
    /// The channels of its test, for as long as it sends its test.
    pub tests: Vec<Levels>,
    pub switching: Vec<Option<Switch>>,
    pub health: Vec<OutputHealth>,
    /// The commands applied before its last frame, or before it was attached.
    pub carried: Vec<u64>,
    /// Prefix of its last accepted frame in this attachment.
    pub accepted: Vec<u64>,
    /// What a wake does with its lanes.
    pub actions: Vec<Effect>,
    /// Those that a wake serves.
    pub serve: Vec<OutputNumber>,
    /// Results waiting until all due outputs have been served. Room for every lane
    /// box plus one immediate result per output.
    pub staged: Vec<Option<Accepted>>,
}

impl Outputs {
    fn new(count: usize) -> Self {
        Self {
            devices: (0..count).map(|_| None).collect(),
            tests: vec![Levels::ZERO; count],
            switching: (0..count).map(|_| None).collect(),
            health: vec![OutputHealth::ZERO; count],
            carried: vec![0; count],
            accepted: vec![0; count],
            actions: vec![Effect::Nothing; count],
            serve: Vec::with_capacity(count),
            staged: vec![None; (lane::BOXES + 1) * count],
        }
    }

    fn take_room(&mut self, room: &mut Self) {
        longer(&mut self.devices, &mut room.devices);
        longer(&mut self.tests, &mut room.tests);
        longer(&mut self.switching, &mut room.switching);
        longer(&mut self.health, &mut room.health);
        longer(&mut self.carried, &mut room.carried);
        longer(&mut self.accepted, &mut room.accepted);
        longer(&mut self.actions, &mut room.actions);
        longer(&mut self.staged, &mut room.staged);
        std::mem::swap(&mut self.serve, &mut room.serve);
    }
}

impl Room {
    /// Room for `size`, but not for what `had` has: the output thread has that memory already.
    pub(crate) fn new(universes: Universes, size: &Size, had: &Size) -> Self {
        let (rows, had_rows) = (&size.rows, &had.rows);
        let (back, next) = (size.plays > had.plays)
            .then(|| way_back(size.plays))
            .unzip();
        Self {
            back,
            next,
            plans: Plans::new(size.plays),
            live: Live::new(Priority::RealTime, size, had),
            out: Frame::new(size, had),
            held: RawHolds::new(rows, had_rows),
            doctor: DoctorHolds::new(rows, had_rows),
            shines: Shines::new(rows, had_rows),
            told: Told::new(rows, had_rows, (size.outputs, size.sounds())),
            plays: Plays {
                took: vec![None; size.plays],
                stops: vec![None; size.plays],
                stops_wait: false,
            },
            outputs: Outputs::new(size.outputs),
            pictures: iter::repeat_with(|| Snapshot::with_room(universes, size))
                .take(BOXES)
                .map(Box::new)
                .collect(),
        }
    }

    /// Goes on in the memory of `room`, which is larger, and leaves its own there. Allocates nothing and
    /// frees nothing.
    pub(crate) fn take_room(&mut self, room: &mut Self) {
        self.plans.take_room(&mut room.plans);
        self.live.take_room(&mut room.live);
        self.out.take_room(&mut room.out);
        self.held.take_room(&mut room.held);
        self.doctor.take_room(&mut room.doctor);
        self.shines.take_room(&mut room.shines);
        self.told.take_room(&mut room.told);
        longer(&mut self.plays.took, &mut room.plays.took);
        longer(&mut self.plays.stops, &mut room.plays.stops);
        self.outputs.take_room(&mut room.outputs);
        std::mem::swap(&mut self.pictures, &mut room.pictures);
    }
}

/// What `command` needs with what it brings.
pub(crate) fn needs(command: &EngineCommand, brings: &Brings) -> Size {
    let mut size = match brings {
        Brings::Fields(table, _) => Size::of(table, 0),
        Brings::GroupMasters(levels) => Size {
            masters: levels.len(),
            ..Size::default()
        },
        Brings::Plan(version, _) => Size {
            parts: version.plan.take_parts(),
            sounding: version.plan.parts(),
            // so that a press seldom needs more: a take has its parts in 2 levels
            hands: 2 * version.plan.take_parts(),
            presses: version.plan.most_presses(),
            ..Size::default()
        },
        Brings::Grabs(changes) => Size {
            grabs: (changes.iter().map(|set| set.entry.index() + 1).max()).unwrap_or(0),
            ..Size::default()
        },
        // the queue counts them, because the hand can have things already
        Brings::HandTakes(_)
        | Brings::Nothing
        | Brings::ProgrammerFx(_)
        | Brings::Reroute(..)
        | Brings::Device(_)
        | Brings::Probe(_)
        | Brings::Reuse { .. } => Size::default(),
    };
    if let EngineCommand::Start { play, .. } = command {
        size.plays = play.slot() + 1;
    }
    if let EngineCommand::Attach { output, .. } = command {
        size.outputs = output.slot() + 1;
    }
    let raw = if let EngineCommand::Doctor(change) | EngineCommand::Shine { change, .. } = *command
    {
        Some(change)
    } else {
        command.raw()
    };
    if let Some(RawChange::Hold { universe, .. }) = raw {
        size.rows = Rows::new([universe], 0);
    }
    size
}

/// The size for `needs` beside `now`: what grows gets twice the room, so that a show that grows step by step
/// makes few new tables. `None` when there is room.
pub(crate) fn grown(now: &Size, needs: &Size) -> Option<Size> {
    if now.covers(needs) {
        return None;
    }
    let more = |now: usize, needs: usize| {
        if needs > now {
            needs.next_power_of_two()
        } else {
            now
        }
    };
    Some(Size {
        rows: now.rows.with(&needs.rows),
        plays: more(now.plays, needs.plays),
        outputs: more(now.outputs, needs.outputs),
        masters: more(now.masters, needs.masters),
        grabs: more(now.grabs, needs.grabs),
        highest: more(now.highest, needs.highest),
        parts: more(now.parts, needs.parts),
        sounding: more(now.sounding, needs.sounding),
        hands: more(now.hands, needs.hands),
        presses: more(now.presses, needs.presses),
    })
}

/// Makes the places of `size` in the memory between the threads.
pub(crate) fn share(shared: &Shared, size: &Size) {
    for slot in 0..size.plays {
        shared.plays.make(slot);
    }
    for slot in 0..size.outputs {
        shared.waits.make(slot);
    }
    shared.before_masters.make(size);
}
