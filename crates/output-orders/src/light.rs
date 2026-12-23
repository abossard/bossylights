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
}

impl Light {
    pub const NEW: Self = Self {
        plugged: true,
        last: None,
        due: None,
    };

    /// Whether a frame with this many presses is dark: press 1, 3 and so on turn Blackout on.
    pub const fn dark(presses: u8) -> bool {
        presses % 2 == 1
    }

    /// The port is open again. `offered`: the newest frame that the device was offered so far.
    pub fn returns(&mut self, offered: u8) {
        self.due = Some(offered);
    }

    /// The device has a whole frame. `pressed`: the presses that the operator made so far.
    pub fn takes(&mut self, presses: u8, pressed: u8) -> Option<Rule> {
        let due = self.due.take();
        let last = self.last.replace(presses);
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
        (self.plugged && lit).then_some(Rule::DarkAtStop)
    }
}
