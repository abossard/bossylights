//! A reader of the records across a reroute, until the same USB port returns.

use crate::output_common as usb;

use engine::{Begun, Engine, Event, Records, Wakes};
use engine_core::health::HealthSample;
use engine_core::record::{Condition, Part, What};
use engine_core::{
    Adapter, ChannelNumbers, Command, Outcome, OutputKind, OutputNumber, Rate, RunNumbers, Status,
    Universes,
};
use outputs::Device;
use outputs::dmx_usb_pro::DmxUsbPro;
use std::sync::atomic::Ordering;
use std::time::Duration;

const RATE: Rate = Rate::FortyFour;

fn output() -> OutputNumber {
    OutputNumber::try_from(1).unwrap()
}

/// Each state of the output in the records that are new. A test takes them often, so the
/// ring loses none.
fn take(records: &mut Records, states: &mut Vec<Condition>) {
    let lost = records.take(|record| {
        if let What::State { part, state } = record.what
            && part == Part::output(output())
        {
            states.push(state);
        }
    });
    assert_eq!(lost, 0, "the ring lost records");
}

fn status_until(
    engine: &mut Engine,
    records: &mut Records,
    states: &mut Vec<Condition>,
    wakes: &Wakes,
    at: Duration,
    ready: impl Fn(Status) -> bool,
) -> HealthSample {
    loop {
        take(records, states);
        let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
        if engine.latest().health_sample(output(), &mut sample) && ready(sample.status) {
            return sample;
        }
        wakes.wake_at(at).unwrap();
    }
}

fn frame_with(wakes: &mut Wakes, mut at: Duration, expected: Outcome) -> Duration {
    loop {
        at = wakes.wake_at(at + RATE.period()).unwrap();
        loop {
            if let Some(outcome) = wakes.events().into_iter().find_map(|event| match event {
                Event::Came { outcome, due, .. } if due == at => Some(outcome),
                Event::Came { .. } | Event::Handed { .. } | Event::Counted { .. } => None,
            }) {
                if outcome == expected {
                    return at;
                }
                break;
            }
            wakes.wake_at(at).unwrap();
        }
    }
}

// proves: f-health
#[test]
fn the_records_tell_the_loss_and_the_return_of_a_usb_output_across_a_reroute() {
    let (find, mut fake) = usb::Fake::new(true);
    let mut find = Some(find);
    let (mut engine, mut sender, mut wakes) = Engine::start_stepped(
        Universes::new(2).unwrap(),
        Box::new(move |_| {
            let device = DmxUsbPro::open(find.take().unwrap())?;
            usb::until_answered(&device);
            Ok(Box::new(device) as Box<dyn Device>)
        }),
    )
    .unwrap();
    let mut records = engine.records().expect("the first call gets the ring");
    let mut states = Vec::new();
    wakes.hold().unwrap();
    let set = |first| Command::SetOutput {
        output: output(),
        kind: OutputKind::DmxUsbPro {
            adapter: Adapter::FIRST,
        },
        universes: RunNumbers { first, count: 1 },
        rate: Some(RATE),
    };
    for (universe, value) in [(1, 11), (2, 91)] {
        sender
            .send(Command::SetChannel {
                channel: ChannelNumbers {
                    universe,
                    address: 1,
                },
                value,
            })
            .unwrap();
    }
    sender.send(set(1)).unwrap();
    let mut port = fake.next_end();
    let at = wakes.wake().unwrap();
    assert_eq!(usb::read_message(&mut port)[5], 11);
    status_until(
        &mut engine,
        &mut records,
        &mut states,
        &wakes,
        at,
        |status| status == Status::Connecting,
    );

    fake.plugged().store(false, Ordering::Release);
    drop(port);
    let at = frame_with(&mut wakes, at, Outcome::Failed);
    status_until(
        &mut engine,
        &mut records,
        &mut states,
        &wakes,
        at,
        |status| matches!(status, Status::Reconnecting { .. }),
    );
    // Finish the outstanding reader request on the old route. All the wakes until
    // the port is writing again happen before the reader can ask for another sample.
    let Begun::Opening(opening) = sender.begin(set(2), &[]).unwrap() else {
        panic!("USB reroute must prepare a lane");
    };
    wakes.wake_at(at).unwrap();
    sender.finish(opening.open()).unwrap();
    fake.plugged().store(true, Ordering::Release);
    let mut port = fake.next_end();
    let mut at = at;
    for _ in 0..2 {
        at = frame_with(&mut wakes, at, Outcome::Accepted);
        assert_eq!(usb::read_message(&mut port)[5], 91);
    }
    status_until(
        &mut engine,
        &mut records,
        &mut states,
        &wakes,
        at,
        |status| status == Status::Running,
    );
    take(&mut records, &mut states);
    let lost = states.iter().position(|state| *state == Condition::Lost);
    let lost = lost.unwrap_or_else(|| panic!("no loss in {states:?}"));
    assert_eq!(states.last(), Some(&Condition::Ok), "{states:?}");
    assert!(lost < states.len() - 1, "{states:?}");
}
