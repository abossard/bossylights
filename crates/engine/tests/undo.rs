//! What the light does when a part of the show goes and Undo brings it back, through the public API to
//! the DMX values of an output.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::{
    ChannelNumbers, Color, Command, GridCell, Pixels, Refusal, StackTiming, Target, Text,
    Universes, When,
};
use show::{Act, Edit, Fields, Named, Part, Ref};

const RED: [u8; 3] = [255, 0, 0];
const GREEN: [u8; 3] = [0, 255, 0];
const BLUE: [u8; 3] = [0, 0, 255];
const DARK: [u8; 3] = [0; 3];

fn text(name: &str) -> Text {
    Text::new(name).unwrap()
}

fn colour([red, green, blue]: [u8; 3]) -> Command {
    let wide = |level| u16::from(level) * 257;
    Command::SetColour {
        target: Target::Light { light: 1 },
        red: wide(red),
        green: wide(green),
        blue: wide(blue),
    }
}

/// A strip of 1 pixel. Cue stack 1 has the cues red, green and blue, and Go steps them. Cue stack 2 is
/// green, and its button is on page 2. Nothing plays.
fn desk() -> (mock::SingleOutput, Sender) {
    let (desk, mut sender) = mock::single_output(Universes::ONE);
    let strip = Command::PatchStrip {
        name: text("LED"),
        pixels: Pixels::try_from(1).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    let timing = Command::SetTiming {
        stack: 1,
        timing: StackTiming::Cue,
    };
    for command in [
        strip,
        colour(RED),
        Command::Record,
        colour(GREEN),
        Command::RecordCue { stack: 1 },
        colour(BLUE),
        Command::RecordCue { stack: 1 },
        timing,
        Command::AddPage,
        colour(GREEN),
        Command::Record,
        Command::ReleaseAll,
    ] {
        sender.send(command).unwrap();
    }
    let page = sender.show().things().page_id(2).unwrap();
    let to = Fields::one("page", page).unwrap();
    let to = to.and("cell", GridCell(1, 1)).unwrap();
    mock::set_button(&mut sender, 2, to);
    (desk, sender)
}

fn start(stack: u16) -> Command {
    Command::StartStack {
        stack,
        when: When::Now,
        at_once: true,
        level: u8::MAX,
    }
}

/// The DMX values after `commands`.
fn light(desk: &mut mock::SingleOutput, sender: &mut Sender, commands: &[Command]) -> [u8; 3] {
    for command in commands {
        sender.send(command.clone()).unwrap();
    }
    desk.step(sender).dmx.first()
}

/// Remove page takes only the buttons: the cue stack of a button stays in the show and plays on.
#[test]
fn a_removed_page_keeps_its_cue_stacks_and_what_plays() {
    let (mut desk, mut sender) = desk();
    assert_eq!(light(&mut desk, &mut sender, &[]), DARK);
    assert_eq!(light(&mut desk, &mut sender, &[start(2)]), GREEN);
    let gone = [Command::RemovePage { page: 2 }];
    assert_eq!(light(&mut desk, &mut sender, &gone), GREEN);
    let show = sender.show();
    assert_eq!(show.numbers().collect::<Vec<_>>(), [1, 2]);
    assert_eq!(show.button(2), None);
    assert_eq!(light(&mut desk, &mut sender, &[Command::Undo]), GREEN);
    assert!(
        sender
            .show()
            .button(2)
            .is_some_and(|button| button.page == 2)
    );
}

/// Undo gives back what played before the step, and Redo takes it again. What somebody started or
/// stopped after the step stays.
#[test]
fn undo_gives_back_what_the_step_took_from_the_light() {
    let remove_cue = |id| Edit::Remove(Ref::cue(id).into());
    let remove_stack = || Edit::Remove(Ref::stack(1).into());
    let go = || Command::Go { stack: 1 };
    // the light with cue 2 on, after the step, after Undo and after Redo
    for (step, taken) in [
        (remove_cue(2), BLUE),
        (remove_cue(1), GREEN),
        (remove_cue(3), GREEN),
        (remove_stack(), DARK),
    ] {
        let (mut desk, mut sender) = desk();
        let at_first = sender.show().authored();
        assert_eq!(light(&mut desk, &mut sender, &[start(1), go()]), GREEN);
        mock::change(&mut sender, step.clone());
        let mut light = |commands: &[Command]| light(&mut desk, &mut sender, commands);
        assert_eq!(light(&[]), taken, "{step:?}");
        assert_eq!(light(&[Command::Undo]), GREEN, "Undo of {step:?}");
        assert_eq!(light(&[Command::Redo]), taken, "Redo of {step:?}");
        assert_eq!(light(&[Command::Undo]), GREEN, "2nd Undo of {step:?}");
        // the cue plays on from its place
        assert_eq!(light(&[go()]), BLUE, "Go after Undo of {step:?}");
        assert_eq!(sender.show().authored(), at_first);
    }
    // 2 steps: the cue goes, and then its cue stack
    let (mut desk, mut sender) = desk();
    assert_eq!(light(&mut desk, &mut sender, &[start(1), go()]), GREEN);
    for step in [remove_cue(2), remove_stack()] {
        mock::change(&mut sender, step);
    }
    assert_eq!(light(&mut desk, &mut sender, &[]), DARK);
    let mut undo = || light(&mut desk, &mut sender, &[Command::Undo]);
    assert_eq!([undo(), undo()], [BLUE, GREEN]);
    drop((desk, sender));
    for (step, then, stays) in [
        (remove_stack(), Command::ReleaseAll, DARK),
        (remove_cue(2), Command::BackStack { stack: 1 }, RED),
        (remove_cue(2), Command::StopStack { stack: 1 }, DARK),
    ] {
        let (mut desk, mut sender) = self::desk();
        assert_eq!(light(&mut desk, &mut sender, &[start(1), go()]), GREEN);
        mock::change(&mut sender, step);
        let after = light(&mut desk, &mut sender, std::slice::from_ref(&then));
        assert_eq!(after, stays, "{then:?}");
        let undone = light(&mut desk, &mut sender, &[Command::Undo]);
        assert_eq!(undone, stays, "Undo after {then:?}");
    }
}

/// Record takes the values of the programmer. Undo gives them back, and Redo takes them again. No
/// frame is dark.
#[test]
fn undo_and_redo_of_record_keep_the_light() {
    let (mut desk, mut sender) = desk();
    let mut light = |commands: &[Command]| light(&mut desk, &mut sender, commands);
    assert_eq!(light(&[colour(BLUE), Command::Record]), BLUE);
    assert_eq!(light(&[Command::Undo]), BLUE);
    assert_eq!(light(&[Command::Redo]), BLUE);
    let release = Command::Release {
        target: None,
        fade: engine_core::Real::default(),
    };
    assert_eq!(
        light(&[release]),
        BLUE,
        "the cue gives the light after Redo"
    );
    assert_eq!(light(&[Command::StopStack { stack: 3 }]), DARK);
}

/// Record live hears what Undo and Redo change, so its take has the light that the stage had.
#[test]
fn record_live_hears_undo_and_redo() {
    let release = || Command::Release {
        target: None,
        fade: engine_core::Real::default(),
    };
    let record = |cue| Command::RecordAndGo {
        stack: 1,
        cue,
        name: Text::default(),
    };
    let go = || Command::Go { stack: 1 };
    let (value, gone) = ("Value", "Release");
    for (first, step, undone, redone) in [
        (vec![], colour(BLUE), vec![gone], vec![value]),
        (vec![colour(BLUE)], release(), vec![value], vec![gone]),
        (
            vec![colour(BLUE)],
            Command::Record,
            vec!["Off", value],
            vec!["On", gone],
        ),
        (
            vec![start(1), go(), colour(BLUE)],
            record(None),
            vec!["GoTo", value],
            vec!["GoTo", gone],
        ),
        (
            vec![start(1), colour(BLUE)],
            record(Some(2)),
            vec!["GoTo", value],
            vec!["GoTo", gone],
        ),
        (
            vec![colour(BLUE)],
            record(Some(2)),
            vec!["Off", value],
            vec!["On", "Shows", gone],
        ),
    ] {
        let (mut desk, mut sender) = desk();
        light(&mut desk, &mut sender, &first);
        let hand = sender.hand();
        sender
            .values_by(hand, None, |sender| {
                sender.begin_as(hand, step.clone(), &[])
            })
            .unwrap();
        for (way, heard) in [(Command::Undo, undone), (Command::Redo, redone)] {
            sender.take_done();
            light(&mut desk, &mut sender, std::slice::from_ref(&way));
            let done = sender.take_done().into_iter().map(|done| match done.what {
                What::Did(deed) => format!("{deed:?}"),
                What::Moved => panic!("the Playhead stays"),
            });
            let done: Vec<_> = done
                .map(|deed| deed.split([' ', '{', '(']).next().unwrap().to_owned())
                .collect();
            assert_eq!(done, heard, "{way:?} of {step:?} after {first:?}");
        }
    }
}

/// 2 people drag at the same time, 30 changes each. Each drag is 1 step, so Undo comes to the older
/// steps, and it takes back only what the step changed. Redo gives all of them again.
#[test]
fn two_drags_at_one_time_are_2_steps_and_undo_comes_to_the_older_ones() {
    let (_, mut sender) = desk();
    let hands = [sender.hand(), sender.hand()];
    let at_first = sender.show().authored();
    let cue = |id| Named::from(Ref::cue(id));
    let mut change = |hand, step, edit: Edit| {
        let prepared = sender.base().prepare_change(&[edit], Ok).unwrap();
        (sender.admit_as(hand, prepared.part_of(step))).unwrap();
    };
    let name = Fields::one("name", "Important").unwrap();
    let stack = Named::from(Ref::stack(2));
    change(
        hands[0],
        None,
        Edit::Set {
            of: stack,
            to: name,
        },
    );
    change(hands[0], None, Edit::Remove(cue(3)));
    for seconds in 2..32 {
        // both also change 1 cue: the Hold and the Fade in are 2 fields
        for (hand, of, field) in [
            (hands[0], 1, "hold"),
            (hands[1], 2, "hold"),
            (hands[0], 2, "fade_in"),
        ] {
            let to = Fields::one(field, seconds).unwrap();
            change(hand, Some(7), Edit::Set { of: cue(of), to });
        }
    }
    let at_last = sender.show().authored();
    let did = |sender: &Sender| {
        sender
            .undoes()
            .map(|did| (did.act, did.of, did.name.clone()))
    };
    let mut steps = Vec::new();
    while let Some(step) = did(&sender) {
        steps.push(step);
        sender.send(Command::Undo).unwrap();
        if steps.len() == 4 {
            break;
        }
    }
    let text = String::from;
    assert_eq!(
        steps,
        [
            (Act::Change, Part::Cue, text("Cue stack 1")),
            (Act::Change, Part::Cue, text("Cue stack 1")),
            (Act::Remove, Part::Cue, text("Cue stack 1")),
            (Act::Rename, Part::CueStack, text("Important")),
        ]
    );
    assert_eq!(sender.show().authored(), at_first);
    for _ in 0..4 {
        sender.send(Command::Redo).unwrap();
    }
    assert_eq!(sender.redoes(), None);
    assert_eq!(sender.show().authored(), at_last);
}

/// 2 clients read cue 1, and both make its light new from what they read. The second one is refused, so
/// the values of the first one stay.
#[test]
fn a_change_from_an_old_light_is_refused_and_keeps_the_values_of_the_other_client() {
    let (mut desk, mut sender) = desk();
    let [read, green, blue] = [1, 2, 3].map(|cue| {
        let show = sender.show();
        let values = &show.things().cue(cue).unwrap().values;
        Fields::one("values", values).unwrap()
    });
    let mut change = |to| {
        let (of, is) = (Named::from(Ref::cue(1)), read.clone());
        let edits = [Edit::Saw { of, is }, Edit::Set { of, to }];
        let prepared = sender.base().prepare_change(&edits, Ok)?;
        sender.admit(prepared).map(drop)
    };
    assert_eq!(change(green), Ok(()));
    assert_eq!(change(blue), Err(Refusal::Stale));
    assert_eq!(light(&mut desk, &mut sender, &[start(1)]), GREEN);
}

/// Undo goes back over all steps since the show opened, and the engine says how many there are.
#[test]
fn undo_has_all_steps_since_the_show_opened() {
    let (_, mut sender) = desk();
    let at_first = sender.show().authored();
    let (steps, _) = sender.steps_load();
    for name in 1..=300 {
        let name = text(&format!("Name {name}"));
        sender.send(Command::SetName { stack: 1, name }).unwrap();
    }
    assert_eq!(sender.steps_load().0, steps + 300);
    for _ in 1..=300 {
        sender.send(Command::Undo).unwrap();
    }
    assert_eq!(sender.show().authored(), at_first);
}

/// Each value of the Programmer and each Release is a step, and 1 drag is 1 step. Undo changes the light
/// at once, and says so before the press. A value that another client set later stays.
#[test]
fn undo_takes_a_value_of_the_programmer_back() {
    let (mut desk, mut sender) = desk();
    let hands = [sender.hand(), sender.hand()];
    let mut set = |sender: &mut Sender, hand: usize, gesture, command: Command| {
        let hand = hands[hand];
        sender
            .values_by(hand, Some(gesture), |sender| {
                sender.begin_as(hand, command, &[])
            })
            .unwrap();
        desk.step(sender).dmx.first()
    };
    let release = Command::Release {
        target: None,
        fade: engine_core::Real::default(),
    };
    let steps = |sender: &Sender| sender.steps_load().0;
    let first = steps(&sender);
    assert_eq!(set(&mut sender, 0, 1, colour(RED)), RED);
    for level in 0..=255 {
        let light = set(&mut sender, 0, 2, colour([0, level, 0]));
        assert_eq!(light, [0, level, 0]);
    }
    assert_eq!(set(&mut sender, 0, 3, release), DARK);
    assert_eq!(steps(&sender), first + 3);
    let did = sender.undoes().cloned().unwrap();
    assert_eq!((did.act, did.of), (Act::Release, Part::Values));
    let mut light = |command| light(&mut desk, &mut sender, &[command]);
    let undone = [(); 3].map(|()| light(Command::Undo));
    assert_eq!(undone, [GREEN, RED, DARK]);
    let again = [(); 3].map(|()| light(Command::Redo));
    assert_eq!(again, [RED, GREEN, DARK]);
}

#[test]
fn undo_says_when_it_changes_the_light_and_when_a_later_value_stays() {
    let (mut desk, mut sender) = desk();
    let hands = [sender.hand(), sender.hand()];
    let set = |sender: &mut Sender, hand: usize, command: Command| {
        let hand = hands[hand];
        (sender.values_by(hand, Some(1), |sender| sender.begin_as(hand, command, &[]))).unwrap();
    };
    // an edit of a cue that does not play changes no light now
    let to = Fields::one("name", "Blue").unwrap();
    let of = Named::from(Ref::cue(3));
    let rename = sender.base().prepare_change(&[Edit::Set { of, to }], Ok);
    sender.admit(rename.unwrap()).unwrap();
    assert!(!sender.undo_is_live());
    set(&mut sender, 0, colour(RED));
    assert!(sender.undo_is_live());
    // the 2 people change the same light: the step of the first one is under the newer value
    set(&mut sender, 1, colour(BLUE));
    set(&mut sender, 0, colour(GREEN));
    assert_eq!(light(&mut desk, &mut sender, &[]), GREEN);
    assert!(matches!(sender.begin(Command::Undo, &[]), Ok(Begun::Kept)));
    assert_eq!(light(&mut desk, &mut sender, &[]), GREEN);
}

/// The Grand Master, a group master and the fader of a cue stack: 1 drag is 1 step, also for a controller
/// that has no gesture. At 0 the cue stack stops, and Undo starts it again at its cue.
#[test]
fn undo_takes_a_level_back() {
    type Level = fn(u8) -> Command;
    let group = || text("Front");
    let cases: [(Level, Part, &str); 3] = [
        (|level| Command::SetMaster { level }, Part::GrandMaster, ""),
        (
            |level| Command::SetGroupMaster {
                group: text("Front"),
                level,
            },
            Part::GroupMaster,
            "Front",
        ),
        (
            |level| Command::SetFader { stack: 1, level },
            Part::Level,
            "Cue stack 1",
        ),
    ];
    for (to, of, name) in cases {
        for gestures in [[Some(1), Some(2)], [None, None]] {
            let (mut desk, mut sender) = desk();
            // without gestures, the 2 drags are of 2 controllers
            let hands = [sender.hand(), sender.hand()];
            let members = engine_core::Members::new(&[engine_core::Member::Light { light: 1 }]);
            let first = [
                Command::SetGroup {
                    name: group(),
                    members,
                },
                Command::AddGroupMaster { group: group() },
                start(1),
                Command::Go { stack: 1 },
            ];
            assert_eq!(light(&mut desk, &mut sender, &first), GREEN, "{of:?}");
            let steps = sender.steps_load().0;
            let drags = [
                (128..255).rev().collect::<Vec<u8>>(),
                (0..128).rev().collect(),
            ];
            for ((levels, gesture), hand) in drags.iter().zip(gestures).zip(hands) {
                for &level in levels {
                    (sender.begin_part(hand, gesture, to(level), &[])).unwrap();
                    assert_eq!(light(&mut desk, &mut sender, &[]), [0, level, 0], "{of:?}");
                }
            }
            assert_eq!(sender.steps_load().0, steps + 2, "{of:?}");
            let did = sender.undoes().cloned().unwrap();
            assert_eq!((did.of, did.name.as_str()), (of, name));
            assert!(sender.undo_is_live(), "{of:?}");
            let mut light = |command| light(&mut desk, &mut sender, &[command]);
            let undone = [(); 2].map(|()| light(Command::Undo));
            assert_eq!(undone, [[0, 128, 0], GREEN], "{of:?}");
            let again = [(); 2].map(|()| light(Command::Redo));
            assert_eq!(again, [[0, 128, 0], DARK], "{of:?}");
        }
    }
}

/// What somebody stopped after a step stays, and so does a level that another client set later.
#[test]
fn undo_of_a_level_keeps_what_came_after_it() {
    let to = |level| Command::SetFader { stack: 1, level };
    let stop = Command::StopStack { stack: 1 };
    let cases = [
        (vec![(0, to(128)), (1, stop)], DARK),
        (vec![(0, to(0)), (1, Command::ReleaseAll)], DARK),
        // the last step is the one of the second client, and its level is not the last one
        (vec![(0, to(128)), (1, to(10)), (0, to(50))], [50, 0, 0]),
    ];
    for (presses, after) in cases {
        let (mut desk, mut sender) = desk();
        let hands = [sender.hand(), sender.hand()];
        light(&mut desk, &mut sender, &[start(1)]);
        for (hand, command) in presses.clone() {
            (sender.begin_part(hands[hand], Some(1), command, &[])).unwrap();
        }
        assert_eq!(light(&mut desk, &mut sender, &[]), after, "{presses:?}");
        assert!(!sender.undo_is_live(), "{presses:?}");
        assert_eq!(light(&mut desk, &mut sender, &[Command::Undo]), after);
    }
}
