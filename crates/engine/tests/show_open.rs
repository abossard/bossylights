//! Show changes on the running engine, with the first LED Matrix line of the garage rig.

#![deny(warnings)]

#[expect(
    clippy::disallowed_types,
    reason = "the test uses a local output receiver"
)]
#[path = "../../outputs/tests/common/stream.rs"]
mod stream;
#[path = "../../outputs/tests/common/stream_kind.rs"]
mod stream_kind;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

mod mock;

use cue_stacks::{Show, SongMaps};
use engine::{Begun, DoctorWaits, Engine, Event, Replacement, Sender, Unsent, Wakes};
use engine_core::{
    ChannelNumbers, Color, Command, Member, Members, Outcome, OutputKind, OutputNumber,
    PatchCommand, Pixels, Press, Rate, RecordOption, Refusal, Target, Text, UniverseSet, Universes,
};
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Clone, Default)]
struct FirstChannel(Arc<AtomicU8>);

impl outputs::Device for FirstChannel {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        self.0.store(frame[0], Ordering::Release);
        Outcome::Accepted
    }
}

fn desk() -> (Engine, Sender, Wakes, FirstChannel) {
    let channel = FirstChannel::default();
    let device = channel.clone();
    let (engine, sender, wakes) = Engine::start_virtual(
        Universes::new(5).unwrap(),
        Box::new(move |_| Ok(Box::new(device.clone()))),
    )
    .unwrap();
    (engine, sender, wakes, channel)
}

fn set_output(output: OutputNumber, kind: OutputKind, first: u16, count: u16) -> Command {
    Command::SetOutput {
        output,
        kind,
        universes: UniverseSet::run(first, count),
        rate: None,
    }
}

fn empty_show(sender: &mut Sender) -> Replacement {
    let base = sender.show_base().unwrap();
    let patch = base.empty_patch();
    base.prepare(patch, Show::new(), sender.group_masters())
        .unwrap()
}

fn open_matrix_in_red(sender: &mut Sender, output: OutputNumber, kind: OutputKind) {
    let base = sender.show_base().unwrap();
    let strip = PatchCommand::PatchStrip {
        name: Text::new("LED Matrix line 1").unwrap(),
        color: Color::Rgbw,
        pixels: Pixels::try_from(80).unwrap(),
        at: ChannelNumbers {
            universe: 2,
            address: 1,
        },
    };
    let patch = base.empty_patch().update(strip, &[]).unwrap().0.unwrap();
    let show = mock::show_with(&[set_output(output, kind, 2, 1)], &patch);
    let show = base.prepare(patch, show, sender.group_masters()).unwrap();
    sender.replace_show(show).unwrap();
    sender
        .send(Command::SetColour {
            target: Target::Light { light: 1 },
            red: u16::MAX,
            green: 0,
            blue: 0,
        })
        .unwrap();
}

/// @SHOW-OPEN: the same device moves to another output and universe. Its next edit
/// must show the old run until the snapshot has the new one.
#[test]
fn open_moves_the_output_and_its_first_frame_has_the_new_patch() {
    let (_receiver, kind) = stream::receiver(Color::Rgbw);
    let (mut engine, mut sender, mut wakes, channel) = desk();
    let first = OutputNumber::try_from(1).unwrap();
    let second = OutputNumber::try_from(2).unwrap();
    sender.send(set_output(first, kind, 1, 1)).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(
        sender
            .project_for_snapshot()
            .universes_at(engine.latest(), first),
        Some(engine_core::UniverseSet::of([1]))
    );
    wakes.written().unwrap();

    open_matrix_in_red(&mut sender, second, kind);
    wakes.wake().unwrap();
    let frame = engine.latest();
    assert_eq!(frame.applied(), sender.sent());
    assert!(frame.output(first).is_none());
    assert_eq!(
        sender.project_for_snapshot().universes_at(frame, second),
        Some(engine_core::UniverseSet::of([2]))
    );
    assert_eq!(frame.sent(2, 1), 255);
    assert!(
        wakes
            .events()
            .iter()
            .any(|e| matches!(e, Event::Handed { output, .. } if *output == second))
    );
    wakes.written().unwrap();
    assert_eq!(channel.0.load(Ordering::Acquire), 255);

    let old = sender.project().output(second);
    let Begun::Opening(edit) = sender.begin(set_output(second, kind, 2, 2), &[]).unwrap() else {
        panic!("the second universe needs a longer run");
    };
    wakes.wake().unwrap();
    wakes.written().unwrap();
    sender.finish(edit.open()).unwrap();
    let view = sender.project_for_snapshot();
    assert_eq!(view.at(engine.latest()).output(second), old);
    wakes.wake().unwrap();
    let frame = engine.latest();
    let run = view.universes_at(frame, second).unwrap();
    assert_eq!(run.count(), 2);
    assert_eq!(
        view.at(frame).output(second),
        sender.project().output(second)
    );
}

/// Measure the room with the clock held. Each command takes one place.
fn fill(sender: &mut Sender, command: Command) -> u64 {
    fill_with(sender, [command.clone(), command])
}

/// [`fill`], with these commands in turn.
fn fill_with(sender: &mut Sender, commands: [Command; 2]) -> u64 {
    let before = sender.sent();
    let mut commands = commands.iter().cycle();
    loop {
        let sent = sender.sent();
        match sender.send(commands.next().unwrap().clone()) {
            Ok(()) => assert!(sender.sent() > sent, "the command must enter the queue"),
            Err(Unsent::Refused(Refusal::QueueFull)) => return sent - before,
            Err(other) => panic!("unexpected refusal: {other:?}"),
        }
    }
}

/// @SHOW-OPEN @SHOW-NEW: keeping an output does not retire a device. New releases
/// the cue stack and gives back the place that the held button reserved.
#[test]
fn keeping_an_output_and_starting_a_new_show_leave_the_full_queue_available() {
    let (_receiver, kind) = stream::receiver(Color::Rgbw);
    let (mut engine, mut sender, wakes, _) = desk();
    let output = OutputNumber::try_from(1).unwrap();
    open_matrix_in_red(&mut sender, output, kind);
    assert_eq!(
        sender.begin_show(&Show::new()).map(drop),
        Err(Refusal::Stale)
    );
    sender.send(Command::Record).unwrap();
    sender.send(Command::ReleaseAll).unwrap();
    sender
        .send(Command::SetButtonPress {
            stack: 1,
            press: Press::Flash,
        })
        .unwrap();
    wakes.wake().unwrap();

    let keep = |rate| Command::SetOutput {
        output,
        kind,
        universes: UniverseSet::run(2, 1),
        rate: Some(rate),
    };
    let keep = [Rate::Thirty, Rate::Sixty].map(keep);
    let room = fill_with(&mut sender, keep.clone());
    assert!(room > 0);
    wakes.wake().unwrap();
    assert_eq!(fill_with(&mut sender, keep), room);
    wakes.wake().unwrap();

    sender.send(Command::PressButton { stack: 1 }).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(engine.latest().sent(2, 1), 255);
    let new = empty_show(&mut sender);
    sender.replace_show(new).unwrap();
    wakes.wake().unwrap();
    let frame = engine.latest();
    assert_eq!(frame.applied(), sender.sent());
    assert_eq!(frame.active_plays().count(), 0);
    assert_eq!(frame.sent(2, 1), 0);
    assert_eq!(fill(&mut sender, Command::SetMaster { level: 255 }), room);
}

/// What the front answers from the commands that it queued: why Doctor can have no light, the level
/// of the first group master, the value of a held channel, and whether Lock is on.
type Knows = (Option<DoctorWaits>, u8, Option<u8>, bool);

/// The members of a group that has only the strip.
const FIRST: [Member; 1] = [Member::Fixture { fixture: 1 }];

fn knows(sender: &mut Sender) -> Knows {
    let locked = match sender.base().prepare(Command::AddPage, &[]) {
        Ok(_) => false,
        Err(Refusal::Locked) => true,
        Err(other) => panic!("unexpected refusal: {other:?}"),
    };
    let master = sender.group_masters().first().copied().unwrap_or(u8::MAX);
    (
        sender.doctor_waits(),
        master,
        sender.held_channel(4),
        locked,
    )
}

/// @STATE-DESIGN: the front knows what the engine has after the commands in the queue. A command
/// that is queued counts before the engine takes it. A refused one changes nothing, also when it is
/// 1 of 2 that go together. New show ends PERFORM and the held channels, brings its group masters,
/// and leaves the Grand Master and Lock.
#[test]
fn the_front_follows_each_queued_command_and_no_refused_one() {
    use DoctorWaits::{Master, Perform, Plays};
    type Act = fn(&mut Sender) -> Result<(), Unsent>;
    let strip = Text::new("LED Matrix line 1").unwrap();
    let five = ChannelNumbers {
        universe: 1,
        address: 5,
    };
    let hold: Act = |sender| {
        sender.send(Command::SetChannel {
            channel: ChannelNumbers {
                universe: 1,
                address: 5,
            },
            value: 9,
        })
    };
    let perform: Act = |sender| Ok(sender.perform_song(true)?);
    let lock: Act = |sender| sender.send(Command::LockExecute { on: true });
    let rest = (None, u8::MAX, None, false);
    let performs = (Some(Perform), u8::MAX, None, false);
    /// The case, what happens before, the press, the free places of a queue that refuses it, and
    /// what the front knows before, after, and after New show.
    type Case<'a> = (&'a str, &'a [Act], Act, u64, Knows, Knows, Knows);
    let cases: [Case<'_>; 13] = [
        (
            "Grand Master",
            &[],
            |sender| sender.send(Command::SetMaster { level: 100 }),
            0,
            rest,
            (Some(Master), u8::MAX, None, false),
            (Some(Master), u8::MAX, None, false),
        ),
        (
            "group master",
            &[],
            |sender| {
                sender.send(Command::SetGroupMaster {
                    group: Text::new("LED Matrix line 1").unwrap(),
                    level: 100,
                })
            },
            0,
            rest,
            (None, 100, None, false),
            rest,
        ),
        (
            "a group master moves to the place of another one",
            &[|sender| {
                let group = Text::new("Second").unwrap();
                sender.send(Command::SetGroup {
                    name: group,
                    members: Members::new(&FIRST),
                })?;
                sender.send(Command::AddGroupMaster { group })?;
                sender.send(Command::SetGroupMaster { group, level: 100 })
            }],
            |sender| {
                sender.send(Command::RemoveGroupMaster {
                    group: Text::new("LED Matrix line 1").unwrap(),
                })
            },
            0,
            rest,
            (None, 100, None, false),
            rest,
        ),
        (
            "Lock",
            &[],
            lock,
            0,
            rest,
            (None, u8::MAX, None, true),
            (None, u8::MAX, None, true),
        ),
        (
            "Lock off",
            &[lock],
            |sender| sender.send(Command::LockExecute { on: false }),
            0,
            (None, u8::MAX, None, true),
            rest,
            rest,
        ),
        (
            "a held channel",
            &[],
            hold,
            0,
            rest,
            (None, u8::MAX, Some(9), false),
            rest,
        ),
        ("PERFORM on", &[], perform, 0, rest, performs, rest),
        (
            "PERFORM off",
            &[perform],
            |sender| Ok(sender.perform_song(false)?),
            0,
            performs,
            (Some(Plays), u8::MAX, None, false),
            rest,
        ),
        (
            "another song opens while PERFORM is on",
            &[perform],
            |sender| Ok(sender.open_song([8; 32], SongMaps::default())?),
            0,
            performs,
            performs,
            rest,
        ),
        (
            "Pause",
            &[hold],
            |sender| Ok(sender.pause_song()?),
            0,
            (None, u8::MAX, Some(9), false),
            (None, u8::MAX, Some(9), false),
            rest,
        ),
        (
            "Jump",
            &[hold],
            |sender| Ok(sender.jump_song(std::time::Duration::from_millis(900))?),
            0,
            (None, u8::MAX, Some(9), false),
            (None, u8::MAX, Some(9), false),
            rest,
        ),
        (
            "Release all",
            &[hold],
            |sender| sender.send(Command::ReleaseAll),
            0,
            (None, u8::MAX, Some(9), false),
            rest,
            rest,
        ),
        (
            "Release all while PERFORM is on",
            &[hold, perform],
            |sender| sender.send(Command::ReleaseAll),
            0,
            (Some(Perform), u8::MAX, Some(9), false),
            performs,
            rest,
        ),
    ];
    for (case, before, press, free, was, after, new) in cases {
        let (_receiver, kind) = stream::receiver(Color::Rgbw);
        let (mut engine, mut sender, wakes, _) = desk();
        open_matrix_in_red(&mut sender, OutputNumber::try_from(1).unwrap(), kind);
        sender
            .send(Command::SetGroup {
                name: strip,
                members: Members::new(&FIRST),
            })
            .unwrap();
        sender
            .send(Command::AddGroupMaster { group: strip })
            .unwrap();
        sender.open_song([7; 32], SongMaps::default()).unwrap();
        for act in before {
            act(&mut sender).unwrap();
        }
        engine.latest();
        wakes.wake().unwrap();
        engine.latest();
        assert_eq!(knows(&mut sender), was, "{case}: before the press");

        let filler = Command::ReleaseChannel { channel: five };
        let filler = if was.2.is_some() {
            Command::SetChannel {
                channel: five,
                value: 9,
            }
        } else {
            filler
        };
        let room = fill(&mut sender, filler.clone());
        wakes.wake().unwrap();
        for _ in free..room {
            sender.send(filler.clone()).unwrap();
        }
        let sent = sender.sent();
        assert_eq!(
            press(&mut sender),
            Err(Unsent::Refused(Refusal::QueueFull)),
            "{case}: the queue is full"
        );
        assert_eq!(sender.sent(), sent, "{case}: nothing is queued");
        assert_eq!(knows(&mut sender), was, "{case}: after the refusal");

        wakes.wake().unwrap();
        press(&mut sender).unwrap();
        assert!(sender.sent() > sent, "{case}: queued");
        // The clock is held, so the engine did not take the press.
        assert_eq!(knows(&mut sender), after, "{case}: after the press");

        let base = sender.show_base().unwrap();
        let patch = base.empty_patch();
        let show = base.prepare(patch, Show::new(), &[]).unwrap();
        sender.replace_show(show).unwrap();
        assert_eq!(knows(&mut sender), new, "{case}: after New show");
    }

    // Record makes the cue with the option that the front knows: the held colour, or all of the output.
    let recorded = |refused: Option<bool>| {
        let (_receiver, kind) = stream::receiver(Color::Rgbw);
        let (_engine, mut sender, wakes, _) = desk();
        open_matrix_in_red(&mut sender, OutputNumber::try_from(1).unwrap(), kind);
        let full = Command::SetRecordOption {
            option: RecordOption::FullOutput,
        };
        if refused == Some(true) {
            wakes.wake().unwrap();
            fill(&mut sender, Command::SetMaster { level: 255 });
            assert_eq!(
                sender.send(full),
                Err(Unsent::Refused(Refusal::QueueFull)),
                "Record option: the queue is full"
            );
        } else if refused == Some(false) {
            sender.send(full).unwrap();
        }
        wakes.wake().unwrap();
        sender.send(Command::Record).unwrap();
        format!("{:?}", sender.show().rows().next().unwrap().cue)
    };
    let held = recorded(None);
    assert_eq!(recorded(Some(true)), held, "Record option: refused");
    assert_ne!(recorded(Some(false)), held, "Record option: queued");
}

/// @SHOW-OPEN @SHOW-NEW: a show prepared before an output edit or a stop cannot replace the desk.
#[test]
fn an_output_edit_or_stop_invalidates_a_prepared_show() {
    let (_receiver, kind) = stream::receiver(Color::Rgbw);
    let (_engine, mut sender, _wakes, _) = desk();
    let new = empty_show(&mut sender);
    sender
        .send(set_output(1.try_into().unwrap(), kind, 1, 1))
        .unwrap();
    let sent = sender.sent();
    assert_eq!(sender.replace_show(new), Err(Refusal::Stale));
    let new = empty_show(&mut sender);
    sender.stop_outputs();
    assert_eq!(sender.replace_show(new), Err(Refusal::Stale));
    assert_eq!(sender.sent(), sent);
}

/// @SHOW-OPEN @SHOW-NEW: a new rate of an output and its removal both change the project.
#[test]
fn either_a_removal_or_a_new_attachment_invalidates_a_prepared_show() {
    let (_receiver, kind) = stream::receiver(Color::Rgbw);
    let (_engine, mut sender, wakes, _) = desk();
    let output = OutputNumber::try_from(1).unwrap();
    let matrix = set_output(output, kind, 2, 1);
    sender.send(matrix.clone()).unwrap();
    wakes.wake().unwrap();
    let slower = Command::SetOutput {
        output,
        kind,
        universes: UniverseSet::run(2, 1),
        rate: Some(Rate::Thirty),
    };

    for edit in [slower, Command::RemoveOutput { output }] {
        let original = sender.project();
        let new = empty_show(&mut sender);
        sender.send(edit.clone()).unwrap();
        let edited = sender.project();
        assert_ne!(edited, original);
        let sent = sender.sent();
        assert_eq!(sender.replace_show(new), Err(Refusal::Stale), "{edit:?}");
        assert_eq!(sender.project(), edited);
        assert_eq!(sender.sent(), sent);
    }
}

fn rerouted_show(sender: &mut Sender, outputs: &[Command]) -> Replacement {
    let base = sender.show_base().unwrap();
    let patch = (*sender.patch()).clone();
    let show = mock::show_with(outputs, &patch);
    base.prepare(patch, show, sender.group_masters()).unwrap()
}

/// @SHOW-OPEN: A full queue must leave the LED Matrix on its old output and
/// permit a second attempt to move it and add the next universe.
#[test]
fn a_refused_move_can_retry_with_a_longer_run_on_the_same_receiver() {
    let (_receiver, kind) = stream::receiver(Color::Rgbw);
    let (mut engine, mut sender, wakes, channel) = desk();
    let [first, second] = [1, 2].map(|n| OutputNumber::try_from(n).unwrap());
    open_matrix_in_red(&mut sender, first, kind);
    engine.latest();
    wakes.wake().unwrap();
    wakes.written().unwrap();
    let before = sender.project();
    let longer = [set_output(second, kind, 2, 2)];
    let show = rerouted_show(&mut sender, &longer);
    fill(&mut sender, Command::SetMaster { level: 255 });
    let sent = sender.sent();
    assert_eq!(sender.replace_show(show), Err(Refusal::QueueFull));
    assert_eq!(sender.sent(), sent);
    assert_eq!(sender.project(), before);
    assert!(!sender.cutover_pending(first));
    wakes.wake().unwrap();
    wakes.written().unwrap();
    assert_eq!(channel.0.load(Ordering::Acquire), 255);

    let retry = rerouted_show(&mut sender, &longer);
    let pending = sender.publish_show(retry).unwrap();
    assert!(sender.cutover_pending(second));
    assert_eq!(sender.project().output(second), before.output(first));
    pending.wait();
    sender
        .send(Command::SetChannel {
            channel: ChannelNumbers {
                universe: 3,
                address: 1,
            },
            value: 91,
        })
        .unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert!(!sender.cutover_pending(second));
    let frame = engine.latest();
    assert!(frame.output(first).is_none());
    let view = sender.project_for_snapshot();
    let run = view.universes_at(frame, second).unwrap();
    assert_eq!(run, engine_core::UniverseSet::run(2, 2));
    wakes.written().unwrap();
    let bytes = engine.sends().last(kind).unwrap();
    assert_eq!(bytes.len(), 1024);
    assert_eq!((bytes[0], bytes[512]), (0, 91));
}

/// @SHOW-OPEN: A change from RGBW to RGB ends both old streams. The two
/// blocking device calls need separate threads so neither can delay the other.
#[test]
fn two_receivers_change_pixel_format_independently_before_the_first_rgb_frame() {
    use std::sync::mpsc;
    use std::thread;

    struct Matrix {
        kind: OutputKind,
        #[expect(
            clippy::disallowed_types,
            reason = "only the device termination reports to the test, outside the tick thread"
        )]
        ended: mpsc::Sender<(OutputKind, thread::ThreadId)>,
    }
    impl outputs::Device for Matrix {
        fn take(&mut self, _: &[u8]) -> Outcome {
            Outcome::Accepted
        }
        fn terminate(&mut self) {
            let _ = self.ended.send((self.kind, thread::current().id()));
        }
    }

    let (ended, reports) = mpsc::channel();
    let (engine, mut sender, wakes) = Engine::start_virtual(
        Universes::new(5).unwrap(),
        Box::new(move |kind| {
            Ok(Box::new(Matrix {
                kind,
                ended: ended.clone(),
            }))
        }),
    )
    .unwrap();
    let (_left, left) = stream::receiver(Color::Rgbw);
    let (_right, right) = stream::receiver(Color::Rgbw);
    let [first, second] = [1, 2].map(|n| OutputNumber::try_from(n).unwrap());
    sender.send(set_output(first, left, 2, 1)).unwrap();
    sender.send(set_output(second, right, 3, 1)).unwrap();
    wakes.wake().unwrap();
    wakes.written().unwrap();
    let [a, b] = [left, right].map(|kind| stream_kind::with_color(kind, Color::Rgb));
    let show = rerouted_show(
        &mut sender,
        &[set_output(first, a, 2, 1), set_output(second, b, 3, 1)],
    );
    sender.publish_show(show).unwrap().wait();
    let (one, worker) = reports.try_recv().unwrap();
    let (two, other) = reports.try_recv().unwrap();
    assert!([one, two] == [left, right] || [one, two] == [right, left]);
    assert_ne!(worker, other, "the two receivers must not wait in series");

    for (universe, value) in [(2, 71), (3, 93)] {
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
    wakes.wake().unwrap();
    wakes.written().unwrap();
    for (kind, expected) in [(a, 71), (b, 93)] {
        let bytes = engine.sends().last(kind).unwrap();
        assert_eq!(bytes.len(), 510);
        assert_eq!(bytes[0], expected);
    }
}
