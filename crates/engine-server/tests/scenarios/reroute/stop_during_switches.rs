use engine::Engine;
use engine_core::Outcome;
use engine_core::{ChannelNumbers, Command, OutputNumber, Rate, RunNumbers, Universes};
use outputs::Device;
use std::cell::RefCell;
use std::sync::mpsc;

thread_local! {
    /// Held by the thread of an output that took a frame: it says when that thread ends.
    static ENDS: RefCell<Option<Ends>> = const { RefCell::new(None) };
}

/// Says `None` on its channel when the thread of the output ends: no write comes after it.
struct Ends(mpsc::Sender<Option<u8>>);

impl Drop for Ends {
    fn drop(&mut self) {
        let _ = self.0.send(None);
    }
}

struct HeldOutput {
    heard: mpsc::Sender<Option<u8>>,
    release_first: Option<mpsc::Receiver<()>>,
}

impl Device for HeldOutput {
    fn take(&mut self, bytes: &[u8]) -> Outcome {
        ENDS.with_borrow_mut(|ends| {
            ends.get_or_insert_with(|| Ends(self.heard.clone()));
        });
        self.heard.send(Some(bytes[0])).unwrap();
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
    let first_frame = frames.recv().unwrap();
    assert_eq!(first_frame, Some(0));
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

    // No further wake: the output is still installed on the tick. T13 must prevent the
    // queued write after the already-started one is released. The thread of the output ends
    // at the stop, and the last write before that is dark (@DARK-QUIT).
    let last: Vec<u8> = std::iter::from_fn(|| frames.recv().unwrap()).collect();
    assert_eq!(last, [0], "the frames after the stop");
}
