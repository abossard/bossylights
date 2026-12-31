//! The words of a report: who did what, and which rule it broke.

use std::fmt;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Who {
    Operator,
    Outside,
    Tick,
    /// The thread of lane `n`.
    Output(u8),
    /// The port thread of device `n`.
    Port(u8),
    Opener,
    Free,
    Recovery,
    Stopper,
    Second,
}

/// The rules that every run must keep.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Rule {
    DarkInBlackout,
    NewestAfterReturn,
    DarkAtStop,
    AcceptedArrives,
    OneLane,
    PressesInOrder,
    EachPressArrives,
    SecondOutputGoesOn,
    NoWaitWithoutEnd,
}

impl fmt::Display for Rule {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::DarkInBlackout => {
                "after a device took a dark frame of a Blackout, it takes no lit frame until the operator releases Blackout"
            }
            Self::NewestAfterReturn => {
                "the first frame that a device takes after its return is not older than one that it was offered before"
            }
            Self::DarkAtStop => "at a normal stop, the last frame of each device that is there is dark",
            Self::AcceptedArrives => "a device that is there takes a frame that it accepted, also when its route ends",
            Self::OneLane => "one lane at a time writes to a device, and an old lane never writes after its successor",
            Self::PressesInOrder => "a device never goes back to the DMX values of an older press",
            Self::EachPressArrives => "each press reaches the device while the device is there",
            Self::SecondOutputGoesOn => "when one output blocks, the other outputs still get their frames",
            Self::NoWaitWithoutEnd => "no thread of the engine waits without end",
        })
    }
}

/// What a step does.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Act {
    /// What a run of the real code shows too.
    Shows(Seen),
    Stalls,
    TickEnds,
    Wakes,
    CountsCommands,
    ReadsActions,
    CollectsBoxes,
    AppliesPress,
    AppliesLane,
    CutsOver,
    RetiresOldLane,
    ShowsNewLane,
    ServesNothing,
    HasNoBox {
        presses: u8,
    },
    WritesHeld {
        presses: u8,
    },
    PublishesHeld {
        presses: u8,
    },
    Hands {
        presses: u8,
        lane: u8,
    },
    ServesSecond,
    WakeEnds,
    Show,
    TakesFrame {
        presses: u8,
    },
    Sleeps,
    WakesUp,
    GivesBack,
    Ends,
    SaysFilled,
    HasNoDevice,
    DeviceFails,
    DeviceDrops,
    PassesGate,
    Queues {
        presses: u8,
    },
    ClosesPort,
    HearsFinish,
    AnswersFinish,
    LosesPort,
    Asks {
        question: u8,
    },
    HearsAnswer,
    StoresSettings,
    HearsNothing {
        question: u8,
    },
    Writes {
        presses: u8,
    },
    WritesToNobody {
        presses: u8,
    },
    /// A frame with the number of another port.
    ThrowsAway,
    BeginsSwitch,
    OpensNothing,
    StartsLane {
        lane: u8,
        reuse: bool,
    },
    QueuesLane {
        lane: u8,
    },
    RefusesEdit,
    ReadsWake,
    SeesWakeEnd,
    PublishesSwitch,
    GivesUp,
    GetsDevice,
    GetsNoDevice,
    AsksFinish,
    RouteEnds,
    GivesUpFinish,
    CarriesStream,
    SeesNoStop,
    Installs,
    Seals,
    Releases {
        lane: u8,
    },
    WakesLane {
        lane: u8,
    },
    StopsLane {
        lane: u8,
    },
    TakesHandle,
    JoinsLane,
    StopsPort,
    FreesDevice,
    FreesLane {
        lane: u8,
    },
    HearsRequest,
    ForgetsLane,
    SeesNoDevice {
        lane: u8,
    },
    Reopens,
    LooksAgain,
    StopsCutover,
    DropsEngine,
    FreesTick,
    SecondTakes,
}

/// What a run shows from outside, in the search and in the real code alike.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Seen {
    Pressed(u8),
    SetOutput {
        other: bool,
    },
    Stopped,
    Unplugged,
    Plugged,
    /// The port thread opened the port of an adapter that was away.
    Found,
    /// The output thread offers a frame to its device.
    Offered(u8),
    /// The device that has the frame ends by a panic.
    DeviceEnds,
    Took {
        light: usize,
        presses: u8,
    },
    /// The engine is gone, and every thread of it.
    Ended,
}

impl Act {
    pub fn seen(self) -> Option<Seen> {
        if let Self::Shows(seen) = self {
            Some(seen)
        } else {
            None
        }
    }
}
