use engine::Unsent;
use engine::{
    Begun, ChannelNumbers, Color, Command, Engine, OutputNumber, QUEUE, Refusal, Rgb, RunNumbers,
    Target, Text, Universes, Value,
};

mod mock;

#[expect(clippy::disallowed_types, reason = "the test listens to a real output")]
#[path = "../../outputs/tests/common/stream.rs"]
mod stream;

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
    let (mut engine, mut sender) = Engine::start(Universes::new(2).unwrap()).unwrap();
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

    // One place belongs to finish. From an empty FIFO the other QUEUE - 1
    // places must fit QUEUE - 2 single commands and the grab update's chunk.
    mock::wait_until("a wake drained every burst before the queue filled", || {
        engine.fresh().unwrap();
        for _ in 2..QUEUE {
            sender.send(filler).unwrap();
        }
        assert_eq!(sender.send(update(0x1234)), Ok(()));
        // Neither another chunk nor a single command may take finish's place.
        // If a wake made room in between, repeat from an empty FIFO.
        [update(0x4321), filler]
            .into_iter()
            .all(|command| match sender.send(command) {
                Err(Unsent::Refused(Refusal::QueueFull)) => true,
                Ok(()) => false,
                Err(other) => panic!("unexpected refusal: {other:?}"),
            })
    });
    sender.finish(opened).unwrap();
    let snapshot = engine.fresh().unwrap();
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
