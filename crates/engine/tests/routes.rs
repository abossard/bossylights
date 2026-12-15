#![deny(warnings)]

use engine::Unsent;
use engine::{Begun, Engine};
use engine_core::{
    ChannelNumbers, Color, Command, OutputNumber, Refusal, Rgb, RunNumbers, Target, Text,
    Universes, Value,
};

#[expect(clippy::disallowed_types, reason = "the test listens to a real output")]
#[path = "../../outputs/tests/common/stream.rs"]
mod stream;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

#[test]
fn a_grab_update_can_fill_the_last_place_left_by_an_output_resize() {
    let (_receiver, kind) = stream::receiver(Color::Rgb);
    let output = OutputNumber::try_from(1).unwrap();
    let set_output = |count| Command::SetOutput {
        output,
        kind,
        universes: RunNumbers { first: 1, count },
        rate: None,
    };
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::new(2).unwrap(), Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    sender.send(set_output(1)).unwrap();
    sender
        .send(Command::PatchStrip {
            name: Text::new("pixel").unwrap(),
            pixels: engine_core::Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        })
        .unwrap();
    let press = Command::SetColour {
        target: Target::Light { light: 1 },
        red: 0,
        green: 0,
        blue: 0,
    };
    let Begun::Grabbed { grab } = sender.begin(press, &[]).unwrap() else {
        panic!("a press starts a grab");
    };
    let Begun::Opening(resize) = sender.begin(set_output(2), &[]).unwrap() else {
        panic!("a longer route needs a new lane");
    };
    let opened = resize.open();
    let filler = Command::SetMaster { level: 255 };
    let update = |red| Command::UpdateGrab {
        grab,
        value: Value::Colour(Rgb {
            red,
            green: 0,
            blue: 0,
        }),
    };

    // One place belongs to finish. The room that is left from an empty queue is as
    // many fillers as fit. The grab update must fit in the last of those places.
    let mut room = 0;
    engine.latest();
    wakes.wake().unwrap();
    loop {
        match sender.send(filler) {
            Ok(()) => room += 1,
            Err(Unsent::Refused(Refusal::QueueFull)) => break,
            Err(other) => panic!("unexpected refusal: {other:?}"),
        }
    }
    engine.latest();
    wakes.wake().unwrap();
    for _ in 1..room {
        sender.send(filler).unwrap();
    }
    assert_eq!(sender.send(update(0x1234)), Ok(()));
    // Neither another chunk nor a single command may take finish's place.
    for command in [update(0x4321), filler] {
        assert_eq!(
            sender.send(command),
            Err(Unsent::Refused(Refusal::QueueFull))
        );
    }
    sender.finish(opened).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let snapshot = engine.latest();
    assert_eq!(snapshot.applied(), sender.sent());
    assert_eq!(snapshot.sent(1, 1), 0x12);
    assert_eq!(
        snapshot
            .output(output)
            .expect("output is attached")
            .universes
            .count(),
        2
    );
}

/// A test of a route checks the change that its action causes, not a count of queue places.
/// So no word of this file gives the size of the queue.
#[test]
fn the_route_tests_count_no_queue_places() {
    let source = include_str!("routes.rs");
    let size = concat!("QUE", "UE");
    assert!(!source.is_empty(), "tests/routes.rs has text");
    let counts_places = source.match_indices(size).any(|(at, _)| {
        let before = source[..at].bytes().next_back();
        let after = source[at + size.len()..].bytes().next();
        let word = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'_';
        !before.is_some_and(word) && !after.is_some_and(word)
    });
    assert!(
        !counts_places,
        "tests/routes.rs counts queue places: the loop over the places and the comment on the last place give the size of the queue"
    );
}
