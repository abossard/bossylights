//! The sink of the link to VirtualDJ (`beat_input::Link`) in real time: the way of the beats
//! to the clock, which stamps each beat with the engine time.

use beat_input::Sink;
use engine::Beats;
use engine_core::{Decoded, SourceBeat};

/// The beats of VirtualDJ on their way to the clock, stamped with the engine time.
pub struct Way(pub Beats);

impl Sink for Way {
    fn now(&self) -> i64 {
        i64::try_from(self.0.now().as_nanos()).unwrap_or(i64::MAX)
    }

    fn send(&mut self, beat: SourceBeat) {
        // A full way loses the beat: the clock takes the next one.
        let _ = self.0.send(beat);
    }

    fn decoded_load(&mut self, decoded: Decoded) {
        self.0.read_load(decoded);
    }

    fn sound(&mut self, until: i64) {
        self.0.sound(until);
    }
}
