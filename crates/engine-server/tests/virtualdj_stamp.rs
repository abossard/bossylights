//! The link to VirtualDJ stamps each beat with the engine time (VDJ-OS2L-LINK): `Way`, the
//! sink of `beat_input::Link` over the way of the beats to the clock, tells the engine time in
//! nanoseconds. The engine runs on a clock that the test steps, so the time stands still until
//! the test moves it.

use beat_input::Sink;
use engine::Engine;
use engine_core::Universes;
use engine_server::Way;
use std::time::Duration;

#[test]
fn the_link_to_virtualdj_tells_the_engine_time_in_nanoseconds() {
    let (mut engine, _sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    let way = Way(engine.beats().unwrap());
    for time in [
        Duration::ZERO,
        Duration::from_millis(250),
        Duration::from_millis(700),
    ] {
        wakes.set_time(time);
        assert_eq!(way.now(), i64::try_from(time.as_nanos()).unwrap());
    }
}
