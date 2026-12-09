use crate::wire_common::HANG_GUARD;
use engine::{ChannelNumbers, Command, Engine, OutputNumber, Rate, RunNumbers, Universes};
use outputs::{Device, Outcome};
use std::sync::mpsc;
use std::time::Duration;

struct HeldOutput {
    heard: mpsc::Sender<u8>,
    release_first: Option<mpsc::Receiver<()>>,
}

impl Device for HeldOutput {
    fn take(&mut self, bytes: &[u8]) -> Outcome {
        self.heard.send(bytes[0]).unwrap();
        if let Some(release_first) = self.release_first.take() {
            release_first.recv().unwrap();
        }
        Outcome::Accepted
    }
}

// proves: f-reroute
#[test]
fn stopping_cancels_a_queued_frame_even_with_a_remove_at_the_next_cutoff() {
    let (_engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();

    let (send_frame, frames) = mpsc::channel();
    let (release_first, released) = mpsc::channel();
    let output = OutputNumber::try_from(1).unwrap();
    let run = RunNumbers { first: 1, count: 1 }
        .check(Universes::ONE)
        .unwrap();
    let rate = Rate::Sixty;
    sender
        .attach(
            output,
            Box::new(HeldOutput {
                heard: send_frame,
                release_first: Some(released),
            }),
            run,
            rate,
        )
        .unwrap();

    let first = wakes.wake().unwrap();
    let first_frame = frames
        .recv_timeout(HANG_GUARD)
        .expect("hang: no first frame");
    assert_eq!(first_frame, 0);
    sender
        .send(Command::SetChannel {
            channel: ChannelNumbers {
                universe: 1,
                address: 1,
            },
            value: 91,
        })
        .unwrap();
    wakes.wake_at(first + rate.period()).unwrap();

    sender.send(Command::RemoveOutput { output }).unwrap();
    sender.stop_outputs();
    release_first.send(()).unwrap();

    // No further wake: the output is still installed on the tick. T13 must
    // prevent a new write after the already-started one is released.
    let next = frames.recv_timeout(Duration::from_secs(2));
    assert!(next.is_err(), "frame after stop: {next:?}");
}
