//! The light behind a device, and the rules on what a person sees of it. The search and the
//! runs of the real code use the same rules.

use crate::words::Rule;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Light {
    pub plugged: bool,
    /// The presses in the last frame that it took.
    pub last: Option<u8>,
    /// It came back and took nothing yet. The newest frame that it was offered before that.
    due: Option<u8>,
    /// The engine has its port open since a moment before the stop.
    there: bool,
    stopped: bool,
}

impl Light {
    /// The presses in the last frame of a stop: a person sees the dark frame of press 1.
    pub const LAST: u8 = 1;
    pub const NEW: Self = Self {
        plugged: true,
        last: None,
        due: None,
        there: true,
        stopped: false,
    };

    /// Whether a frame with this many presses is dark: press 1, 3 and so on turn Blackout on.
    pub const fn dark(presses: u8) -> bool {
        presses % 2 == 1
    }

    pub fn unplug(&mut self) {
        self.plugged = false;
        self.there = false;
    }

    /// The port is open again. `offered`: the newest frame that the device was offered so far.
    pub fn returns(&mut self, offered: u8) {
        self.due = Some(offered);
        self.there = !self.stopped;
    }

    /// Its output has another device now, and the engine closes its port.
    pub fn leaves(&mut self) {
        self.there = false;
    }

    /// Another device of the engine is behind it, with no port to find.
    pub fn opens(&mut self) {
        self.there = !self.stopped;
    }

    /// The operator stops the engine: from now on, a dark frame is the last one.
    pub fn stops(&mut self) {
        self.stopped = true;
    }

    /// The device has a whole frame. `pressed`: the presses that the operator made so far.
    pub fn takes(&mut self, presses: u8, pressed: u8) -> Option<Rule> {
        let due = self.due.take();
        let last = self.last.replace(presses);
        if self.stopped && presses == Self::LAST {
            return None;
        }
        if due.is_some_and(|due| presses < due) {
            return Some(Rule::NewestAfterReturn);
        }
        let last = last?;
        // After a dark frame, one more press is the release.
        if Self::dark(last) && !Self::dark(presses) && pressed == last {
            return Some(Rule::DarkInBlackout);
        }
        (presses < last).then_some(Rule::PressesInOrder)
    }

    /// The engine is gone after a normal stop.
    pub fn ends(&self) -> Option<Rule> {
        let lit = self.last.is_some_and(|last| !Self::dark(last));
        (self.there && lit).then_some(Rule::DarkAtStop)
    }
}
