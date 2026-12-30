//! Record and the light that the audience sees.

#![deny(warnings)]

use engine::{Begun, Engine};
use engine_core::{
    ChannelNumbers, Color, Command, Pixels, StackTiming, Target, Text, Universes, When,
};
use std::time::Duration;

/// Record with Go: the light of the programmer stays in each frame, also over a cue stack that shows another
/// value, and then the cue stack is on the new cue, which has the light of the cue before it too. With a
/// cue, this one gets the values. Then Go to a cue starts this cue, and the cue stack goes on from it.
#[test]
fn record_keeps_the_light_and_go_to_a_cue_starts_it() {
    for (timing, runs, into) in [
        (StackTiming::Cue, true, None),
        (StackTiming::Cue, true, Some(1)),
        (StackTiming::Cue, false, None),
        (StackTiming::Chase, true, None),
        (StackTiming::Chase, true, Some(2)),
        (StackTiming::Chase, false, None),
    ] {
        let case = format!("{timing:?}, runs: {runs}, into: {into:?}");
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let strip = Command::PatchStrip {
            name: Text::new("strip").unwrap(),
            pixels: Pixels::try_from(3).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        };
        sender.send(strip).unwrap();
        let red = |light, red| Command::SetColour {
            target: Target::Light { light },
            red,
            green: 0,
            blue: 0,
        };
        // Cue 1 has red at pixels 1 and 2, and Cue 2 has it at pixels 2 and 3
        sender.send(red(1, u16::MAX)).unwrap();
        sender.send(red(2, u16::MAX)).unwrap();
        let Ok(Begun::Started { play }) = sender.begin(Command::Record, &[]) else {
            panic!("{case}: Record starts the new cue stack");
        };
        sender.send(Command::ReleaseHold { play }).unwrap();
        sender.send(red(2, u16::MAX)).unwrap();
        sender.send(red(3, u16::MAX)).unwrap();
        sender.send(Command::RecordCue { stack: 1 }).unwrap();
        sender
            .send(Command::SetTiming { stack: 1, timing })
            .unwrap();
        let mut at = wakes.wake().unwrap();
        let mut reds = || {
            engine.latest();
            at += Duration::from_millis(20);
            wakes.wake_at(at).unwrap();
            let frame = engine.latest();
            [1, 4, 7].map(|address| frame.sent(1, address))
        };
        if runs {
            let start = Command::StartStack {
                stack: 1,
                when: When::Now,
                at_once: false,
                level: u8::MAX,
            };
            sender.send(start).unwrap();
            assert_eq!(reds(), [255, 255, 0], "{case}: Cue 1");
        }
        sender.send(red(1, 0x8080)).unwrap();
        let before = reds();
        assert_eq!(before[0], 128, "{case}: the programmer");
        let cue = into;
        sender.send(Command::RecordAndGo { stack: 1, cue }).unwrap();
        // with no cue stack on, the last cue gives its light to the new one, and Replace keeps no old value
        let after = match (runs, into) {
            (_, Some(_)) => [128, 0, 0],
            (true, None) => [128, 255, 0],
            (false, None) => [128, 255, 255],
        };
        for frame in 1..=3 {
            assert_eq!(reds(), after, "{case}: frame {frame} after Record");
        }
        let cues = sender.show().things().cues(1).count();
        assert_eq!(cues, 2 + usize::from(into.is_none()), "{case}");
        let (cue, shows) = match into {
            Some(1) => (2, [0, 255, 255]),
            _ => (1, [255, 255, 0]),
        };
        sender.send(Command::GoToCue { stack: 1, cue }).unwrap();
        assert_eq!(reds(), shows, "{case}: Go to cue {cue}");
        assert_eq!(reds(), shows, "{case}: Go to cue {cue} stays");
    }
}
