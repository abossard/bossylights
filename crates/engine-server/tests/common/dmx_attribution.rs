use engine::Outcome;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Night,
    Replay,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Attribution {
    RemovedOpening,
    ActiveOrdinal,
    Unknown,
}

#[derive(Clone, Copy, Debug)]
pub struct DmxPosition {
    pub phase: Phase,
    pub removed: Option<usize>,
    pub reset_index: usize,
    pub active: Option<usize>,
    pub active_port: Option<usize>,
    pub index: usize,
    pub ordinal: usize,
    pub prefix_agrees: bool,
}

impl DmxPosition {
    pub fn identify(self, selected: Option<(usize, usize, usize)>) -> Attribution {
        let (Some(active), Some(active_port), Some((opening, port, ordinal))) =
            (self.active, self.active_port, selected)
        else {
            return Attribution::Unknown;
        };
        match (self.phase, self.removed) {
            (Phase::Night, None) if active == 1 => {}
            (Phase::Replay, Some(old))
                if old.checked_add(1) == Some(active) && self.index >= self.reset_index =>
            {
                if opening == old {
                    return Attribution::RemovedOpening;
                }
            }
            _ => return Attribution::Unknown,
        }
        if self.prefix_agrees && opening == active && port == active_port && ordinal == self.ordinal
        {
            Attribution::ActiveOrdinal
        } else {
            Attribution::Unknown
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TakeState {
    NotSeen,
    InFlight,
    Returned {
        outcome: Outcome,
        slots_1_to_6: Option<[u8; 6]>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TakeEvidence {
    Unknown,
    Queued([u8; 6]),
    Declined(Outcome),
}

impl DmxPosition {
    pub fn missing_capture(
        self,
        still_missing: bool,
        prior_takes_accepted: bool,
        take: TakeState,
    ) -> TakeEvidence {
        let active_is_bound = match (self.phase, self.removed, self.active) {
            (Phase::Night, None, Some(1)) => true,
            (Phase::Replay, Some(old), Some(active)) => old.checked_add(1) == Some(active),
            _ => false,
        };
        if !still_missing
            || !prior_takes_accepted
            || !self.prefix_agrees
            || !active_is_bound
            || self.active_port.is_none()
            || self.index < self.reset_index
            || self.ordinal == 0
        {
            return TakeEvidence::Unknown;
        }
        match take {
            TakeState::Returned {
                outcome: Outcome::Accepted,
                slots_1_to_6: Some(bytes),
            } => TakeEvidence::Queued(bytes),
            TakeState::Returned {
                outcome: outcome @ (Outcome::Dropped | Outcome::Failed),
                ..
            } => TakeEvidence::Declined(outcome),
            TakeState::NotSeen
            | TakeState::InFlight
            | TakeState::Returned {
                outcome: Outcome::Accepted,
                slots_1_to_6: None,
            } => TakeEvidence::Unknown,
        }
    }
}
