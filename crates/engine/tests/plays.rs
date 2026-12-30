//! From the unit tests of the front: what the front books for each play, through the
//! engine: a release, `StopPlay`, `SetOtherEnd` and #416.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use cue_stacks::{Deed, Pass, PhaseMap, SongMaps};
use engine::*;
use engine_core::{
    Bpm, ChannelNumbers, ChannelRuns, ChaseOrder, Color, Command, Control, ControlValue, HeldPress,
    Kind, LONG_PRESS, Member, MemberList, Members, OtherEnd, PaletteKind, PhaseCell, PhaseLabel,
    PlayId, Press, Property, Rate, Refusal, SelectedGrid, Setting, SongCueEdit, SongScope,
    StackRuns, StackTiming, Target, Text, TimeUnit, Transport, UniverseSet, Universes, Value, When,
};
use engine_core::{PLAYS, Pixels, Real};
use std::time::Duration;

/// A strip of `pixels` RGB pixels at address 1 of universe 1.
fn strip(name: &str, pixels: u16) -> Command {
    Command::PatchStrip {
        name: Text::new(name).unwrap(),
        pixels: Pixels::try_from(pixels).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    }
}

/// Records a cue on `target`: `red`, or no colour. A cue with no colour holds a full
/// brightness alone, which offers nothing on a strip with no dimmer. Returns the play:
/// Record starts the cue.
fn red_cue(sender: &mut Sender, target: Target, red: Option<u16>) -> PlayId {
    let value = match red {
        Some(red) => Command::SetColour {
            target,
            red,
            green: 0,
            blue: 0,
        },
        None => Command::SetIntensity {
            target,
            intensity: u16::MAX,
        },
    };
    sender.send(value).unwrap();
    begun(sender, Command::Record)
}

fn rules(other_end: OtherEnd) -> Command {
    Command::SetOtherEnd { other_end }
}

fn start(stack: u16) -> Command {
    Command::StartStack {
        stack,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    }
}

fn begun(sender: &mut Sender, command: Command) -> PlayId {
    let Ok(Begun::Started { play }) = sender.begin(command, &[]) else {
        panic!("{command:?} starts no play");
    };
    play
}

/// If the command queue is full, drain it in one step and try once more.
/// Then the return queue decides.
fn once_drained(
    desk: &mut mock::SingleOutput,
    sender: &mut Sender,
    command: Command,
) -> Result<Begun, Refusal> {
    let first = sender.begin(command, &[]);
    if !matches!(first, Err(Refusal::QueueFull)) {
        return first;
    }
    desk.step(sender);
    sender.begin(command, &[])
}

/// A gesture that lets go of what is held, sent with every play slot taken and no
/// return free.
#[derive(Clone, Debug)]
enum Gesture {
    ReleaseHold,
    StopPlay,
    ReleaseProperty(Box<Target>),
    ReleaseAll,
}

/// A release needs only a place in the queue, also while
/// no box on its way back is freed.
#[test]
fn with_reclamation_stalled_every_release_needs_only_a_place_in_the_queue() {
    // a strip of three pixels: every play red on the middle one, a grab green on the
    // grabbed lights
    let one = Target::Light { light: 1 };
    let ends = Target::Group {
        group: Text::new("ends").unwrap(),
    };
    let (red, green, dark) = ([255, 0, 0], [0, 255, 0], [0, 0, 0]);
    let frame = |pixels: [[u8; 3]; 3]| -> [u8; 9] { pixels.concat().try_into().unwrap() };
    // (grabbed, gesture, DMX after, plays after, lights the book holds a colour on after).
    // Under Reveal a stopped play leaves nothing, a grab stays until released (#416).
    let cases: [(_, _, _, _, &[u16]); 5] = [
        (
            one,
            Gesture::ReleaseHold,
            frame([green, dark, dark]),
            0,
            &[1],
        ),
        (one, Gesture::StopPlay, frame([green, dark, dark]), 0, &[1]),
        (
            one,
            Gesture::ReleaseProperty(Box::new(one)),
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
        (
            ends,
            Gesture::ReleaseProperty(Box::new(ends)),
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
        (ends, Gesture::ReleaseAll, frame([dark, dark, dark]), 0, &[]),
    ];
    for (grabbed, gesture, expected, plays_after, coloured) in cases {
        let case = format!("{grabbed:?} {gesture:?}");
        let (mut desk, mut sender) = mock::single_output(Universes::ONE);
        assert!(sender.begin(strip("strip", 3), &[]).is_ok(), "{case}");
        let group = Command::SetGroup {
            name: Text::new("ends").unwrap(),
            members: MemberList::Fits(
                Members::new(&[Member::Light { light: 1 }, Member::Light { light: 3 }]).unwrap(),
            ),
        };
        sender.send(group).unwrap();
        let middle = Target::Light { light: 2 };
        let mut plays: Vec<PlayId> = (0..PLAYS)
            .map(|_| red_cue(&mut sender, middle, Some(u16::MAX)))
            .collect();
        // Record takes each value of the programmer into its cue: the full intensity comes
        // after the cues.
        let full = Command::SetIntensity {
            target: Target::Fixture { fixture: 1 },
            intensity: u16::MAX,
        };
        sender.send(full).unwrap();
        let grab = Command::SetColour {
            target: grabbed,
            red: 0,
            green: u16::MAX,
            blue: 0,
        };
        sender.send(grab).unwrap();
        let held = if matches!(grabbed, Target::Group { .. }) {
            frame([green, red, green])
        } else {
            frame([green, red, dark])
        };
        assert_eq!(desk.step(&sender).dmx.first(), held, "{case}: before");
        desk.engine.stall_reclamation(true);
        // restarts send old plans back that are never freed, until no more may go
        let restart = start(1);
        let refused = loop {
            assert!(sender.sent() < 10_000, "{case}: the returns never filled"); // guard
            match once_drained(&mut desk, &mut sender, restart) {
                Ok(Begun::Started { play }) => plays[0] = play,
                Ok(_) => panic!("{case}: the restart starts no play"),
                Err(refusal) => break refusal,
            }
        };
        assert_eq!(refused, Refusal::QueueFull, "{case}: the returns are full");
        let commands: Vec<Command> = match gesture {
            Gesture::ReleaseHold => plays
                .iter()
                .map(|&play| Command::ReleaseHold { play })
                .collect(),
            Gesture::StopPlay => plays
                .iter()
                .map(|&play| Command::StopPlay { play })
                .collect(),
            Gesture::ReleaseProperty(target) => vec![Command::ReleaseProperty {
                target: *target,
                property: Property::Colour,
                fade: Real::default(),
            }],
            Gesture::ReleaseAll => vec![Command::ReleaseAll],
        };
        for command in commands {
            assert!(
                once_drained(&mut desk, &mut sender, command).is_ok(),
                "{case}: {command:?}"
            );
        }
        let frame = desk.step(&sender);
        assert_eq!(frame.dmx.first(), expected, "{case}: after");
        let picture = frame.picture;
        let left = (0..PLAYS).filter(|&slot| picture.has_play(slot)).count();
        assert_eq!(left, plays_after, "{case}: plays");
        let held: Vec<u16> = sender
            .held_lights()
            .iter()
            .filter(|held| held.colour.is_some())
            .map(|held| held.light)
            .collect();
        assert_eq!(held, coloured, "{case}: the book");
        desk.engine.stall_reclamation(false);
    }
}

/// The pixels of the panel of `wall`: it fills exactly 24 universes. The cue
/// stack of `full_stack` over all of them needs more than the room of the cue stacks.
const PANEL: u16 = 4096;

/// The same rig of 4097 lights for each `pixels`: the panel is a strip of `pixels` pixels
/// at 1/1 and a strip of the other pixels after it. The extra pixel begins universe 25.
/// The group "wall" holds each strip. Cue stack 1, a `full_stack`, is on the first strip, and
/// cue stack 2 on the extra pixel.
fn wall(pixels: u16) -> (Engine, Sender, Wakes) {
    let universes = Universes::new(25).unwrap();
    let (engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let run = UniverseSet::run(1, 25);
    mock::attach(&mut sender, universes, 1, run, Rate::Sixty);
    let name = Text::new("wall").unwrap();
    let after = 3 * pixels;
    let strips = [
        (pixels, 1, 1),
        (1, 25, 1),
        (PANEL - pixels, after / 512 + 1, after % 512 + 1),
    ];
    let mut members = Vec::new();
    for (pixels, universe, address) in strips.into_iter().filter(|strip| strip.0 > 0) {
        sender
            .send(Command::PatchStrip {
                name,
                pixels: Pixels::try_from(pixels).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers { universe, address },
            })
            .unwrap();
        members.push(Member::Fixture {
            fixture: u16::try_from(members.len() + 1).unwrap(),
        });
    }
    sender
        .send(Command::SetGroup {
            name,
            members: MemberList::Fits(Members::new(&members).unwrap()),
        })
        .unwrap();
    mock::full_stack(&mut sender, &wakes, 1, 1);
    let play = red_cue(&mut sender, Target::Fixture { fixture: 2 }, Some(u16::MAX));
    sender.send(Command::ReleaseHold { play }).unwrap();
    (engine, sender, wakes)
}

/// A cue stack plays alone at the room of the cue stacks (`WorkLimit`);
/// a stop under `Stay` samples it at the stop. The reserve of the programmer, a palette
/// store and Record comes out of the work limit (WORK-RESERVE), so a cue stack over the full
/// panel does not start.
#[test]
fn a_cue_stack_can_start_alone_at_the_room_of_the_cue_stacks() {
    let edge = mock::room_of_one_stack(PANEL, |pixels| {
        let (_engine, mut sender, wakes) = wall(pixels);
        let started = match sender.send(start(1)) {
            Ok(()) => true,
            Err(refused) => {
                assert_eq!(refused, Unsent::Refused(Refusal::WorkLimit), "{pixels}");
                false
            }
        };
        wakes.run();
        started
    });
    let (mut engine, mut sender, wakes) = wall(edge);
    let name = Text::new("wall").unwrap();
    // One more cue in cue stack 1, with the red that the programmer holds on the wall.
    let grown = Command::RecordCue { stack: 1 };
    assert!(
        matches!(grown.kind(), Kind::Edit),
        "the compilation of a cue stack belongs in off-lock edit preparation"
    );
    let clock = wakes.wake().unwrap();
    let play = begun(&mut sender, start(1));
    let hold = Command::SetColour {
        target: Target::Group { group: name },
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    sender.send(hold).unwrap();
    // The red of the last pixel of cue stack 1.
    let last = 3 * (edge - 1);
    let applying_frame = |engine: &mut Engine| {
        engine.latest();
        wakes.wake_at(clock).unwrap();
        let snapshot = engine.latest();
        (
            snapshot
                .active_plays()
                .map(|row| row.play)
                .collect::<Vec<_>>(),
            snapshot.sent(last / 512 + 1, last % 512 + 1),
        )
    };
    let before = applying_frame(&mut engine);
    assert_eq!(before, (vec![play], 255));
    let saved = sender.show().all();
    let tail = sender.sent();
    for command in [start(2), grown] {
        assert_eq!(
            sender.send(command),
            Err(Unsent::Refused(Refusal::WorkLimit)),
            "{command:?}"
        );
        assert_eq!(sender.sent(), tail, "{command:?}");
        assert_eq!(sender.show().all(), saved, "{command:?}");
        assert_eq!(applying_frame(&mut engine), before, "{command:?}");
    }
    let target = Target::Group { group: name };
    sender.send(Command::ReleaseColour { target }).unwrap();
    assert_eq!(applying_frame(&mut engine), before);
    sender.send(Command::ReleaseHold { play }).unwrap();
    // release frees the loop's frame reservation
    let next = begun(&mut sender, start(2));
    assert_eq!(applying_frame(&mut engine), (vec![next], 0));

    // A stop that keeps the cue stack (a play under Stay) must still sample it at the stop.
    // Releasing it in that prefix only frees the following frame sample.
    sender.send(Command::ReleaseHold { play: next }).unwrap();
    sender.send(rules(OtherEnd::Stay)).unwrap();
    let play = begun(&mut sender, start(1));
    let intensity = Command::SetIntensity {
        target: Target::Light { light: 1 },
        intensity: u16::MAX,
    };
    sender.send(intensity).unwrap();
    assert_eq!(applying_frame(&mut engine).0, [play]);
    sender.send(Command::StopPlay { play }).unwrap();
    // Moving a sample from the live cue stack into the stop event preserves
    // the headroom to write the same light property again.
    assert_eq!(sender.send(intensity), Ok(()));
    sender.send(Command::ReleaseHold { play }).unwrap();
    assert_eq!(
        sender.send(start(1)),
        Err(Unsent::Refused(Refusal::WorkLimit))
    );
    assert_eq!(applying_frame(&mut engine), (vec![], 0));
    sender.send(start(1)).unwrap();
    assert_eq!(applying_frame(&mut engine).0.len(), 1);
    wakes.run();
}

/// A removal of a cue stack that the engine refuses changes nothing (SONG-SHOW): a cue
/// stack that runs keeps its light. A song that the engine refuses to open changes nothing
/// too. The cue stack is also the hit of This song. Without it the hit of the show file
/// comes back in the show of the open song, and this hit is over the room of the cue
/// stacks.
#[test]
fn a_refused_removal_of_a_cue_stack_keeps_its_light() {
    let (mut engine, mut sender, wakes) = wall(1);
    let clock = wakes.wake().unwrap();
    let frame = |engine: &mut Engine| {
        engine.latest();
        wakes.wake_at(clock).unwrap();
        let snapshot = engine.latest();
        let plays: Vec<_> = snapshot.active_plays().map(|row| row.play).collect();
        (plays, snapshot.sent(25, 1))
    };
    let phase = |label, start, end| {
        (
            label,
            Duration::from_millis(start)..Duration::from_millis(end),
        )
    };
    let open = PhaseMap {
        phases: vec![
            phase(PhaseLabel::Intro, 0, 500),
            phase(PhaseLabel::Drop, 500, 1000),
        ],
        bars: [0, 500, 1000].map(Duration::from_millis).into(),
        beat: Duration::from_millis(500),
        saved: Vec::new(),
    };
    let maps = |map| SongMaps(vec![(SelectedGrid::Analysis, map)]);
    sender.open_song([7; 32], maps(open.clone())).unwrap();
    let label = PhaseLabel::Drop;
    let hit = |cell, stack| Command::PutPhaseStack {
        cell,
        stack,
        alone: false,
    };
    let of = SongScope::Each { label };
    let small = 3;
    let play = red_cue(&mut sender, Target::Fixture { fixture: 2 }, Some(u16::MAX));
    let own = hit(PhaseCell::Song { of, hit: true }, small);
    sender.send(own).unwrap();
    // Each cue stack of the hit of the show file is on each light of the wall.
    let name = Text::new("wall").unwrap();
    for stack in small + 1..small + 9 {
        let wide = red_cue(&mut sender, Target::Group { group: name }, Some(u16::MAX));
        sender.send(Command::ReleaseHold { play: wide }).unwrap();
        let show = hit(PhaseCell::Show { label, hit: true }, stack);
        sender.send(show).unwrap();
        frame(&mut engine);
    }
    sender.play_song().unwrap();
    let before = frame(&mut engine);
    assert_eq!((before.0.len(), before.1), (2, 255), "the song and the cue");
    assert!(before.0.contains(&play));
    // Only the server knows the Playhead: without it no bar gets the label.
    assert!(sender.send(Command::LabelPlayhead { label }).is_err());

    let (saved, tail) = (sender.show().all(), sender.sent());
    assert_eq!(
        sender.send(Command::RemoveStack { stack: small }),
        Err(Unsent::Refused(Refusal::WorkLimit))
    );
    assert_eq!(frame(&mut engine), before);
    assert_eq!(sender.show().all(), saved);
    assert_eq!(sender.sent(), tail);

    // While PERFORM is on, a song that opens starts its show (SONG-FOLLOW). This song has no hit
    // of its own, so its show is over the room too: the first song stays open and keeps its light.
    sender.perform_song(true).unwrap();
    let (phases, tail) = (sender.phases().cloned(), sender.sent());
    let next = maps(PhaseMap {
        beat: Duration::from_millis(400),
        ..open
    });
    assert_eq!(
        sender.open_song([8; 32], next.clone()),
        Err(Refusal::WorkLimit)
    );
    assert_eq!(frame(&mut engine), before);
    assert_eq!((sender.phases().cloned(), sender.sent()), (phases, tail));
    // With fewer cue stacks its show fits, and only just. Another song with the same show then
    // opens in its place: the show that ends gives its room.
    let fits = (small + 1..small + 9).any(|stack| {
        sender.send(Command::RemoveStack { stack }).unwrap();
        frame(&mut engine);
        sender.open_song([8; 32], next.clone()).is_ok()
    });
    assert!(fits, "the show of the song fits with fewer cue stacks");
    frame(&mut engine);
    sender.open_song([9; 32], next).unwrap();
    wakes.run();
}

/// A cue stack of a phase gets a Fade out of 2 s while the song plays it. As the hit of the phase it plays
/// 1 round of 1 s, and then fades with the new Fade out. As a cue stack of the phase it goes on.
#[test]
fn a_cue_stack_of_a_song_phase_takes_a_new_fade_out_while_it_plays() {
    for (hit, faded) in [(true, 128), (false, 255)] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("phase", 1)).unwrap();
        let play = red_cue(&mut sender, Target::Fixture { fixture: 1 }, Some(u16::MAX));
        sender.send(Command::ReleaseHold { play }).unwrap();
        let label = PhaseLabel::Drop;
        let phase = Command::PutPhaseStack {
            cell: PhaseCell::Show { label, hit },
            stack: 1,
            alone: false,
        };
        sender.send(phase).unwrap();
        let beat = Duration::from_millis(500);
        let phases = PhaseMap {
            phases: vec![(label, Duration::ZERO..16 * beat)],
            bars: [0, 4, 8, 12, 16].map(|beats| beats * beat).into(),
            beat,
            saved: Vec::new(),
        };
        let maps = SongMaps(vec![(SelectedGrid::Analysis, phases)]);
        sender.open_song([7; 32], maps).unwrap();
        let begun = wakes.wake().unwrap();
        wakes.set_time(begun);
        sender.play_song().unwrap();
        let mut red = |ms| {
            engine.latest();
            wakes.wake_at(begun + Duration::from_millis(ms)).unwrap();
            engine.latest().sent(1, 1)
        };
        // the song starts in the first frame
        assert_eq!([0, 500].map(&mut red), [255; 2], "hit {hit}: before");
        let seconds = Real::of(u16::MAX, 2).unwrap();
        (sender.send(Command::SetFadeOut { stack: 1, seconds })).unwrap();
        let shown = [600, 2000].map(&mut red);
        assert_eq!(shown[0], 255, "hit {hit}: after the change");
        assert!(shown[1].abs_diff(faded) <= 1, "hit {hit}: {shown:?}");
        wakes.run();
    }
}

/// A kept play holds the place in its plan where it stopped: when the tempo doubles after
/// the stop, its bytes stay, while a playing chase in beats moves with time.
#[test]
fn a_kept_chase_keeps_its_bytes_when_the_tempo_doubles() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    sender.send(strip("kept chase", 8)).unwrap();
    let tempo = |bpm| Command::SetInternalTempo {
        bpm: Bpm::new(bpm).unwrap(),
    };
    sender.send(tempo(60)).unwrap();
    sender.send(rules(OtherEnd::Stay)).unwrap();
    // Two cues in beats, red on pixels 1 and 2, each with a Fade in of 4 beats and no Hold.
    let play = red_cue(&mut sender, Target::Light { light: 1 }, Some(u16::MAX));
    sender.send(Command::ReleaseHold { play }).unwrap();
    (sender.send(Command::SetColour {
        target: Target::Light { light: 2 },
        red: u16::MAX,
        green: 0,
        blue: 0,
    }))
    .unwrap();
    sender.send(Command::RecordCue { stack: 1 }).unwrap();
    let unit = TimeUnit::Beats;
    sender
        .send(Command::SetTimeUnit { stack: 1, unit })
        .unwrap();
    for cue in [1, 2] {
        let (stack, seconds) = (1, Real::of(u16::MAX, 4).unwrap());
        for command in [
            Command::SetFadeIn {
                stack,
                cue,
                seconds,
            },
            Command::SetHold {
                stack,
                cue,
                seconds: Real::default(),
            },
        ] {
            sender.send(command).unwrap();
        }
    }
    let at = wakes.wake().unwrap();
    wakes.set_time(at);
    let play = begun(&mut sender, start(1));
    // The red bytes of the 8 pixels in the frame at `at`.
    let mut reds = |at| {
        engine.latest();
        wakes.wake_at(at).unwrap();
        let snapshot = engine.latest();
        (1..=8)
            .map(|pixel| snapshot.sent(1, 3 * pixel - 2))
            .collect::<Vec<_>>()
    };
    let second = |tenths: u64| at + Duration::from_millis(100 * tenths);
    let playing = reds(second(50));
    let stopped = reds(second(55));
    assert_ne!(playing, stopped, "a playing chase moves");
    wakes.set_time(second(55));
    sender.send(Command::StopPlay { play }).unwrap();
    assert_eq!(reds(second(55)), stopped, "kept where it stopped");
    sender.send(tempo(120)).unwrap();
    assert_eq!(
        reds(second(65)),
        stopped,
        "the tempo doubled, the kept bytes stay"
    );
    wakes.run();
}

/// BUTTON-HAND-RELEASE: each button that a hand holds keeps a place in the queue for its
/// let-go. With the queue full, the release of each button or the drop of the hand still
/// goes in. Flash and a long press on Hybrid stop with the rules of a release, At once, and
/// a Toggle press stays on.
#[test]
fn each_held_button_keeps_a_place_in_the_queue_for_its_let_go() {
    // (case, press, how long the hand holds, the hand releases each button (else the hand
    // drops), red of each light after the let-go)
    let cases = [
        ("Flash, release", Press::Flash, 0, true, 0),
        ("Flash, drop", Press::Flash, 0, false, 0),
        ("Hybrid long press, drop", Press::Hybrid, 400, false, 0),
        ("Toggle, drop", Press::Toggle, 0, false, 255),
    ];
    for (case, press, hold, release, red) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("buttons", 2)).unwrap();
        // Cue stack 1 is red on light 1, and Cue stack 2 is red on light 2.
        let show = [1, 2];
        for stack in show {
            red_cue(&mut sender, Target::Light { light: stack }, Some(u16::MAX));
            sender.send(Command::ReleaseAll).unwrap();
            sender
                .send(Command::SetButtonPress { stack, press })
                .unwrap();
        }
        let mut reds = |at: Duration| {
            engine.latest();
            wakes.wake_at(at).unwrap();
            let snapshot = engine.latest();
            [snapshot.sent(1, 1), snapshot.sent(1, 4)]
        };
        let at = wakes.wake().unwrap();
        assert_eq!(reds(at), [0, 0], "{case}: at rest");
        let hand = sender.hand();
        for stack in show {
            sender
                .begin_as(hand, Command::PressButton { stack }, &[])
                .unwrap();
        }
        let held = at + Duration::from_millis(hold);
        assert_eq!(reds(held), [255, 255], "{case}: held");
        let filler = Command::SetMaster { level: 255 };
        loop {
            match sender.send(filler) {
                Ok(()) => {}
                Err(Unsent::Refused(Refusal::QueueFull)) => break,
                Err(other) => panic!("{case}: {other:?}"),
            }
        }
        if release {
            for stack in show {
                let released = sender.begin_as(hand, Command::ReleaseButton { stack }, &[]);
                assert_eq!(
                    released.err(),
                    None,
                    "{case}: the release of Cue stack {stack}"
                );
            }
        } else {
            assert_eq!(sender.drop_hand(hand), Ok(()), "{case}: the drop");
        }
        assert_eq!(reds(held), [red, red], "{case}: after the let-go");
        wakes.run();
    }
}

/// @TAKE-REST: a press that takes something from the take of the open song needs a place in the queue
/// for each thing that it takes. With one place less it is refused: the light stays, nothing is
/// recorded, and the free places stay free. After the next frame the same press works.
#[test]
fn a_press_that_has_no_place_for_all_that_it_takes_from_the_take_changes_nothing() {
    const SONG: [u8; 32] = [7; 32];
    /// Cameo FLAT PRO 7: red, green, blue, white and amber, and no dimmer.
    const FLAT_PRO: &[u8] = include_bytes!("../../../fixtures/qlcplus/Cameo/Cameo-FLAT-PRO-7.qxf");
    /// The address of its amber LED.
    const AMBER: u16 = 205;
    let (first, second) = (Text::new("First").unwrap(), Text::new("Second").unwrap());
    let light = |light| Target::Light { light };
    let blue = |at| Deed::Value {
        target: light(at),
        value: Value::Colour(engine_core::Rgb {
            red: 0,
            green: 0,
            blue: u16::MAX,
        }),
    };
    let each: Vec<Deed> = (1..=40).map(blue).collect();
    let (full, holds) = (None, None);
    let on = Deed::On {
        stack: 1,
        full,
        holds,
    };
    let at_102 = Deed::Level {
        stack: 1,
        level: 102,
    };
    let master = Deed::Master { level: 204 };
    let group = Deed::GroupMaster {
        group: first,
        level: 204,
    };
    let fader = |level| Command::SetFader { stack: 1, level };
    let release = Command::Release {
        target: None,
        fade: Real::default(),
    };
    let to_51 = Command::SetGroupMaster {
        group: first,
        level: 51,
    };
    let solo = [1, 2].map(|stack| Command::SetSoloGroup {
        stack,
        group: Text::new("solo").unwrap(),
    });
    let flat = Target::Fixture { fixture: 2 };
    let control = |amount| {
        Value::Control(ControlValue {
            control: Control::new(10).unwrap(),
            setting: Setting::Amount(amount),
        })
    };
    let half = control(0x8000);
    let [full, amber] = [Value::Intensity(u16::MAX), control(u16::MAX)].map(|value| Deed::Value {
        target: flat,
        value,
    });
    let in_channels = Command::SetChannels {
        target: flat,
        channels: ChannelRuns::new(&[(5, 5)]).unwrap(),
        value: 10,
    };
    let cue_timing = Command::SetTiming {
        stack: 1,
        timing: StackTiming::Cue,
    };
    let flash = Command::SetButtonPress {
        stack: 1,
        press: Press::Flash,
    };
    // Cue stack 1 is red on light 1, and cue stack 2 on light 2. (the press, what the operator does
    // before Play, what the take has, the press with the play of cue stack 1 in Execute, the places
    // that it needs, red of light 1, blue of lights 1 and 2 and the amber LED before it and after it and its release)
    type Sends<'a> = &'a dyn Fn(Option<PlayId>) -> Command;
    type Case<'a> = (
        &'a str,
        &'a [Command],
        &'a [Deed],
        Sends<'a>,
        usize,
        [u8; 4],
        [u8; 4],
    );
    let cases: [Case<'_>; 25] = [
        (
            "Stop",
            &[],
            &[on],
            &|_| Command::StopStack { stack: 1 },
            1,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "the fader to 102",
            &[],
            &[on],
            &|_| fader(102),
            1,
            [255, 0, 0, 0],
            [102, 0, 0, 0],
        ),
        (
            "the fader to 0",
            &[],
            &[on],
            &|_| fader(0),
            1,
            [255, 0, 0, 0],
            [0; 4],
        ),
        // the press keeps a place for its release
        (
            "a press on Toggle",
            &[],
            &[on],
            &|_| Command::PressButton { stack: 1 },
            2,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "the Grand Master",
            &[],
            &[on, master],
            &|_| Command::SetMaster { level: 51 },
            2,
            [204, 0, 0, 0],
            [51, 0, 0, 0],
        ),
        (
            "a group master",
            &[],
            &[on, group],
            &|_| to_51,
            2,
            [204, 0, 0, 0],
            [51, 0, 0, 0],
        ),
        (
            "Release of 1 value",
            &[],
            &[blue(2)],
            &|_| release,
            3,
            [0, 0, 255, 0],
            [0; 4],
        ),
        (
            "Release of 2 values",
            &[],
            &[blue(1), blue(2)],
            &|_| release,
            4,
            [0, 255, 255, 0],
            [0; 4],
        ),
        (
            "Start",
            &[],
            &[on, at_102],
            &|_| start(1),
            2,
            [102, 0, 0, 0],
            [255, 0, 0, 0],
        ),
        (
            "Release of 40 values",
            &[],
            &each,
            &|_| release,
            42,
            [0, 255, 255, 0],
            [0; 4],
        ),
        (
            "Release of an amber and its intensity",
            &[],
            &[full, amber],
            &|_| release,
            4,
            [0, 0, 0, 255],
            [0; 4],
        ),
        // the last hand takes the channel from Channels
        (
            "the fader Amber over a value of Channels",
            &[in_channels],
            &[on],
            &|_| Command::SetProperty {
                target: flat,
                value: half,
            },
            2,
            [255, 0, 0, 10],
            [255, 0, 0, 128],
        ),
        // these need no place for what the take has
        (
            "Release all",
            &[],
            &[on, blue(2)],
            &|_| Command::ReleaseAll,
            1,
            [255, 0, 255, 0],
            [0; 4],
        ),
        (
            "Stop of a cue stack that is off",
            &[],
            &[on],
            &|_| Command::StopStack { stack: 2 },
            0,
            [255, 0, 0, 0],
            [255, 0, 0, 0],
        ),
        (
            "the Grand Master that the hand has",
            &[],
            &[on],
            &|_| Command::SetMaster { level: 51 },
            1,
            [255, 0, 0, 0],
            [51, 0, 0, 0],
        ),
        // cue stack 1 is on in Execute also
        (
            "Stop, on in both",
            &[start(1)],
            &[on],
            &|_| Command::StopStack { stack: 1 },
            2,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "the fader to 0, on in both",
            &[start(1)],
            &[on],
            &|_| fader(0),
            2,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "a press on Toggle, on in both",
            &[start(1)],
            &[on],
            &|_| Command::PressButton { stack: 1 },
            3,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "the end of the play, on in both",
            &[start(1)],
            &[on],
            &|play| Command::ReleaseHold {
                play: play.unwrap(),
            },
            2,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "Go, on in both",
            &[cue_timing, start(1)],
            &[on],
            &|_| Command::Go { stack: 1 },
            2,
            [255, 0, 0, 0],
            [255, 0, 0, 0],
        ),
        (
            "Back, on in both",
            &[cue_timing, start(1), Command::Go { stack: 1 }],
            &[on],
            &|play| Command::Back {
                play: play.unwrap(),
            },
            2,
            [255, 0, 0, 0],
            [255, 0, 0, 0],
        ),
        (
            "Go of a cue stack that only the take has on",
            &[cue_timing],
            &[on],
            &|_| Command::Go { stack: 1 },
            2,
            [255, 0, 0, 0],
            [255, 0, 0, 0],
        ),
        // a start stops the other cue stack of its solo group, which only the take has on
        (
            "Start in a solo group",
            &solo,
            &[on],
            &|_| start(2),
            2,
            [255, 0, 0, 0],
            [0; 4],
        ),
        (
            "the fader of a cue stack in a solo group",
            &solo,
            &[on],
            &|_| Command::SetFader {
                stack: 2,
                level: 102,
            },
            2,
            [255, 0, 0, 0],
            [0; 4],
        ),
        // the release stops what the press took
        (
            "a press on Flash and its release",
            &[flash],
            &[on],
            &|_| Command::PressButton { stack: 1 },
            3,
            [255, 0, 0, 0],
            [0; 4],
        ),
    ];
    let library = [fixture_library::parse("Cameo-FLAT-PRO-7.qxf", FLAT_PRO).unwrap()];
    let flat_pro = Command::Patch {
        name: Text::new("flat").unwrap(),
        maker: Text::new("Cameo").unwrap(),
        model: Text::new("FLAT PRO 7").unwrap(),
        mode: Text::new("5 Channel RGBWA").unwrap(),
        at: ChannelNumbers {
            universe: 1,
            address: AMBER - 4,
        },
    };
    for (case, before_play, take, command, needs, before, after) in cases {
        for short in [true, false] {
            if short && needs == 0 {
                continue;
            }
            let (mut engine, mut sender, wakes) =
                Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
            wakes.hold().unwrap();
            let member =
                |light| MemberList::Fits(Members::new(&[Member::Light { light }]).unwrap());
            let edits = [
                strip("take", 40),
                Command::SetGroup {
                    name: first,
                    members: member(1),
                },
                Command::SetGroup {
                    name: second,
                    members: member(3),
                },
                Command::AddGroupMaster { group: first },
                Command::AddGroupMaster { group: second },
            ];
            for edit in edits {
                sender.send(edit).unwrap();
            }
            for stack in [1, 2] {
                red_cue(&mut sender, light(stack), Some(u16::MAX));
                sender.send(Command::ReleaseAll).unwrap();
                let press = Press::Toggle;
                sender
                    .send(Command::SetButtonPress { stack, press })
                    .unwrap();
            }
            sender.begin(flat_pro, &library).unwrap();
            let mut play = None;
            for command in before_play {
                let begun = sender.begin(*command, &[]).unwrap();
                if let Begun::Started { play: started } = begun {
                    play = Some(started);
                }
            }
            let command = command(play);
            // the programmer holds no light on light 3, so that a Release has something to release
            let dark = Command::SetColour {
                target: light(3),
                red: 0,
                green: 0,
                blue: 0,
            };
            sender.send(dark).unwrap();
            let beat = Duration::from_millis(500);
            let map = PhaseMap {
                phases: Vec::new(),
                bars: (0..10).map(|bar| bar * 4 * beat).collect(),
                beat,
                saved: Vec::new(),
            };
            let maps = SongMaps(vec![(SelectedGrid::Analysis, map)]);
            sender.open_song(SONG, maps).unwrap();
            let mut pass = Pass::starting(Duration::ZERO, []);
            for deed in take {
                pass.press(Duration::ZERO, *deed, |_| Text::new("stack").unwrap());
            }
            pass.end(20 * beat);
            let prepared = sender.base().prepare_take(SONG, 1, &pass, true);
            sender.admit(prepared).unwrap();

            let from = wakes.wake().unwrap();
            let mut time = from;
            let mut lights = |wakes: &Wakes| {
                time += Duration::from_millis(100);
                engine.latest();
                wakes.wake_at(time).unwrap();
                let snapshot = engine.latest();
                [1, 3, 6, AMBER].map(|address| snapshot.sent(1, address))
            };
            sender.play_song().unwrap();
            sender.jump_song(beat).unwrap();
            lights(&wakes);
            assert_eq!(lights(&wakes), before, "{case}: the light of the take");

            // the group Second has only light 3, which is dark
            let filler = Command::SetGroupMaster {
                group: second,
                level: 255,
            };
            let fill = |sender: &mut Sender| {
                let refused = |sent| match sent {
                    Ok(()) => false,
                    Err(Unsent::Refused(Refusal::QueueFull)) => true,
                    Err(other) => panic!("{case}: {other:?}"),
                };
                let filled = (0..).take_while(|_| !refused(sender.send(filler))).count();
                sender.take_done();
                filled
            };
            let places = fill(&mut sender);
            lights(&wakes);
            let free = needs - usize::from(short);
            for _ in free..places {
                sender.send(filler).unwrap();
            }
            sender.take_done();
            let hand = sender.hand();
            let pressed = sender.begin_as(hand, command, &[]).map(drop);
            if short {
                let refused = Err(Refusal::QueueFull);
                assert_eq!(pressed, refused, "{case}, {free} free places");
                assert_eq!(
                    sender.take_done().len(),
                    0,
                    "{case}: a refused press is no action"
                );
                assert_eq!(
                    fill(&mut sender),
                    free,
                    "{case}: the places after a refused press"
                );
                assert_eq!(lights(&wakes), before, "{case}: after a refused press");
                let again = sender.begin_as(hand, command, &[]).map(drop);
                assert_eq!(again, Ok(()), "{case}: the same press after a frame");
            } else {
                assert_eq!(pressed, Ok(()), "{case}, {free} free places");
            }
            if let Command::PressButton { stack } = command {
                let release = sender.begin_as(hand, Command::ReleaseButton { stack }, &[]);
                assert_eq!(release.map(drop), Ok(()), "{case}: the release");
            }
            lights(&wakes);
            assert_eq!(
                lights(&wakes),
                after,
                "{case}, {free} free places: after the press"
            );
            wakes.run();
        }
    }
}

/// REPAIR-PRESSES: Release takes each value that the programmer has from the take, or it changes
/// nothing: no light of the take stays on after a Release that worked, with any count of values. Each
/// light has a value of its own in the take, as after a colour for each head of the 4 LED Matrix lines.
/// The Grand Master that the hand set before stays with the hand. A Release of the lines one after the
/// other takes all values too, also while Pause holds the Playhead, and none of them comes back when a
/// new cue takes the light of the hand over (REPAIR-RECORDING).
#[test]
fn release_takes_all_values_of_the_take_or_none() {
    const SONG: [u8; 32] = [7; 32];
    /// The pixels of each strip: strip 1 is in universe 1, and strip 2 in universe 2.
    const PIXELS: u16 = 160;
    /// Who has the Grand Master: nobody, the take at 204, or the take and then the hand at 102.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Master {
        Full,
        OfTake,
        OfHand,
    }
    let blue = |light, blue| {
        let (target, red, green) = (Target::Light { light }, 0, 0);
        Command::SetColour {
            target,
            red,
            green,
            blue,
        }
    };
    let all = [None].as_slice();
    let lines = [1, 2].map(|fixture| Some(Target::Fixture { fixture }));
    let at_once = [Master::Full, Master::OfTake, Master::OfHand]
        .into_iter()
        .flat_map(|master| {
            [127, 128, 129, 2 * PIXELS].map(|count| (count, master, all, Transport::Play))
        });
    let in_parts = [Transport::Play, Transport::Pause]
        .map(|playhead| (2 * PIXELS, Master::Full, lines.as_slice(), playhead));
    let mut wrong = Vec::new();
    for (count, master, parts, playhead) in at_once.chain(in_parts) {
        let case = format!(
            "{count} values, Grand Master {master:?}, {} Release, {playhead:?}",
            parts.len()
        );
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::new(2).unwrap(), Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        for universe in [1, 2] {
            let strip = Command::PatchStrip {
                name: Text::new(&format!("line {universe}")).unwrap(),
                pixels: Pixels::try_from(PIXELS).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe,
                    address: 1,
                },
            };
            sender.send(strip).unwrap();
        }
        // the programmer holds the third light of each line dark, so that a Release has something to
        // release there
        for light in [3, PIXELS + 3] {
            sender.send(blue(light, 0)).unwrap();
        }
        let beat = Duration::from_millis(500);
        let map = PhaseMap {
            phases: Vec::new(),
            bars: (0..10).map(|bar| bar * 4 * beat).collect(),
            beat,
            saved: Vec::new(),
        };
        let maps = SongMaps(vec![(SelectedGrid::Analysis, map)]);
        sender.open_song(SONG, maps).unwrap();
        let mut pass = Pass::starting(Duration::ZERO, []);
        let of_take = (master != Master::Full).then_some(Deed::Master { level: 204 });
        let each = (1..=count).map(|light| Deed::Value {
            target: Target::Light { light },
            value: Value::Colour(engine_core::Rgb {
                red: 0,
                green: 0,
                blue: u16::MAX,
            }),
        });
        for deed in of_take.into_iter().chain(each) {
            pass.press(Duration::ZERO, deed, |_| Text::default());
        }
        pass.end(20 * beat);
        let prepared = sender.base().prepare_take(SONG, 1, &pass, true);
        sender.admit(prepared).unwrap();

        let mut time = wakes.wake().unwrap();
        // blue of each light with a value in the take
        let mut blues = |wakes: &Wakes| -> Vec<u8> {
            time += Duration::from_millis(100);
            engine.latest();
            wakes.wake_at(time).unwrap();
            let snapshot = engine.latest();
            (0..count)
                .map(|at| snapshot.sent(at / PIXELS + 1, 3 * (at % PIXELS) + 3))
                .collect()
        };
        sender.play_song().unwrap();
        sender.jump_song(beat).unwrap();
        blues(&wakes);
        let mut level = match master {
            Master::Full => 255,
            Master::OfTake | Master::OfHand => 204,
        };
        if master == Master::OfHand {
            level = 102;
            sender.send(Command::SetMaster { level }).unwrap();
            blues(&wakes);
        }
        if playhead == Transport::Pause {
            sender.pause_song().unwrap();
            blues(&wakes);
        }
        let mut want = vec![level; usize::from(count)];
        for dark in want.iter_mut().skip(2).step_by(usize::from(PIXELS)) {
            *dark = 0;
        }
        assert_eq!(blues(&wakes), want, "{case}: the light of the take");

        let mut released = Ok(());
        for (part, target) in (1..).zip(parts) {
            released = sender.send(Command::Release {
                target: *target,
                fade: Real::default(),
            });
            // the desk has room for the values of all heads up to the limit of its reports, and 1
            // more, and for each line on its own
            if count <= 129 || target.is_some() {
                assert_eq!(released, Ok(()), "{case}: Release {part}");
            }
            if released.is_ok() {
                let line = usize::from(PIXELS);
                match target {
                    None => want.fill(0),
                    Some(_) => want[(part - 1) * line..part * line].fill(0),
                }
            }
            for frame in 1..=2 {
                let lit = blues(&wakes);
                let differs = (1..)
                    .zip(lit.iter().zip(&want))
                    .filter(|(_, (is, want))| is != want);
                let differs: Vec<(u16, u8)> =
                    differs.map(|(light, (is, _))| (light, *is)).collect();
                if !differs.is_empty() {
                    wrong.push(format!(
                        "{case}, frame {frame} after Release {part} {released:?}: {} wrong, the first (light, blue) {:?}",
                        differs.len(),
                        differs[0]
                    ));
                }
            }
        }
        if released.is_ok() {
            sender.send(blue(3, u16::MAX)).unwrap();
            let is = blues(&wakes)[2];
            let want = if master == Master::Full { 255 } else { level };
            if is != want {
                wrong.push(format!(
                    "{case}: blue of light 3 under the Grand Master is {is} and not {want}"
                ));
            }
        }
        // Record as cue before the bar at 2 s: the light of the hand waits for the cue. The handover
        // lets only light 3 go, and no value of the take that the hand let go comes back.
        if parts.len() == 2 && playhead == Transport::Play {
            want[2] = level;
            let base = sender.base().at_playhead(3 * beat);
            let recorded = base.prepare(Command::RecordSongCue, &[]).unwrap();
            sender.admit(recorded).unwrap();
            assert!(sender.waits_for_cue().is_some(), "{case}: the light waits");
            let waits = blues(&wakes);
            (0..20).for_each(|_| drop(blues(&wakes)));
            sender.hand_over(Some(SONG), 4 * beat).unwrap();
            assert!(sender.programmer().is_empty(), "{case}: the hand is empty");
            for (when, lit) in [("in the wait", waits), ("in the cue", blues(&wakes))] {
                if lit != want {
                    wrong.push(format!(
                        "{case}, {when}: the light is not the one of the hand"
                    ));
                }
            }
        }
        wakes.run();
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// REPAIR-PRESSES: each control that holds a cue stack down is a hand. With Flash the cue stack is on
/// until the last hand that holds this play lets it go. A hand from before a stop ends no later start,
/// also not when it goes away. Hybrid and Toggle belong to the hand that started the cue stack.
#[test]
fn a_flash_goes_off_when_the_last_hand_lets_it_go() {
    #[derive(Clone, Copy, Debug)]
    enum Step {
        Down(usize),
        Up(usize),
        /// The control goes away, as after the loss of its cable.
        Gone(usize),
        Start,
        Stop,
        ReleaseAll,
    }
    use Step::*;
    /// (case, press, what the hands do, each a long press after the one before, and red of the light after it)
    type Case<'a> = (&'a str, Press, &'a [(Step, u8)]);
    let cases: [Case; 13] = [
        (
            "the first hand lets go first",
            Press::Flash,
            &[(Down(0), 255), (Down(1), 255), (Up(0), 255), (Up(1), 0)],
        ),
        (
            "the last hand lets go first",
            Press::Flash,
            &[(Down(0), 255), (Down(1), 255), (Up(1), 255), (Up(0), 0)],
        ),
        (
            "the first hand goes away",
            Press::Flash,
            &[(Down(0), 255), (Down(1), 255), (Gone(0), 255), (Up(1), 0)],
        ),
        (
            "the last hand goes away, and then the first one",
            Press::Flash,
            &[(Down(0), 255), (Down(1), 255), (Gone(1), 255), (Gone(0), 0)],
        ),
        (
            "3 hands, and one presses again",
            Press::Flash,
            &[
                (Down(0), 255),
                (Down(1), 255),
                (Up(0), 255),
                (Down(2), 255),
                (Up(1), 255),
                (Down(0), 255),
                (Up(2), 255),
                (Up(0), 0),
            ],
        ),
        (
            "the cue stack was on before the presses",
            Press::Flash,
            &[
                (Start, 255),
                (Down(0), 255),
                (Down(1), 255),
                (Up(0), 255),
                (Up(1), 0),
            ],
        ),
        (
            "2 presses of one hand are one hold",
            Press::Flash,
            &[(Down(0), 255), (Down(0), 255), (Up(0), 0)],
        ),
        (
            "a hand from before a Stop does not hold or end the next press",
            Press::Flash,
            &[
                (Down(0), 255),
                (Stop, 0),
                (Down(1), 255),
                (Up(0), 255),
                (Down(0), 255),
                (Up(1), 255),
                (Up(0), 0),
            ],
        ),
        (
            "the next press ends while a hand from before the Stop is down",
            Press::Flash,
            &[
                (Down(0), 255),
                (Stop, 0),
                (Down(1), 255),
                (Up(1), 0),
                (Up(0), 0),
            ],
        ),
        (
            "2 hands from before Release all do not end a later start",
            Press::Flash,
            &[
                (Down(0), 255),
                (Down(1), 255),
                (ReleaseAll, 0),
                (Start, 255),
                (Up(0), 255),
                (Gone(1), 255),
            ],
        ),
        (
            "Hybrid: a press of another hand stops the cue stack",
            Press::Hybrid,
            &[(Down(0), 255), (Down(1), 0), (Up(1), 0), (Up(0), 0)],
        ),
        (
            "Hybrid: a hand from before a Stop does not end the next press",
            Press::Hybrid,
            &[
                (Down(0), 255),
                (Stop, 0),
                (Down(1), 255),
                (Up(0), 255),
                (Up(1), 0),
            ],
        ),
        (
            "Toggle: each press starts or stops, and no release does",
            Press::Toggle,
            &[
                (Down(0), 255),
                (Up(0), 255),
                (Down(1), 0),
                (Down(0), 255),
                (Up(1), 255),
                (Gone(0), 255),
            ],
        ),
    ];
    let mut wrong = Vec::new();
    for (case, press, steps) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("button", 1)).unwrap();
        red_cue(&mut sender, Target::Light { light: 1 }, Some(u16::MAX));
        sender.send(Command::ReleaseAll).unwrap();
        let settings = Command::SetButtonPress { stack: 1, press };
        sender.send(settings).unwrap();
        let mut time = wakes.wake().unwrap();
        let mut red = |wakes: &Wakes| {
            time += LONG_PRESS;
            engine.latest();
            wakes.wake_at(time).unwrap();
            engine.latest().sent(1, 1)
        };
        assert_eq!(red(&wakes), 0, "{case}: at rest");
        let hands = [sender.hand(), sender.hand(), sender.hand()];
        let mut reds = Vec::new();
        for (step, _) in steps {
            let (hand, command) = match *step {
                Down(at) => (hands[at], Command::PressButton { stack: 1 }),
                Up(at) => (hands[at], Command::ReleaseButton { stack: 1 }),
                Gone(at) => {
                    sender.drop_hand(hands[at]).unwrap();
                    reds.push(red(&wakes));
                    continue;
                }
                Start => (hands[2], start(1)),
                Stop => (hands[2], Command::StopStack { stack: 1 }),
                ReleaseAll => (hands[2], Command::ReleaseAll),
            };
            sender.begin_as(hand, command, &[]).unwrap();
            reds.push(red(&wakes));
        }
        let want: Vec<u8> = steps.iter().map(|(_, red)| *red).collect();
        if reds != want {
            wrong.push(format!("{case}: {steps:?} gave {reds:?}"));
        }
        wakes.run();
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// SOLO (A 48): a press that starts a cue stack takes the other cue stack of its solo group from the
/// take of the open song in the frame of the start. A frame runs after each chunk that the front
/// queues, so a press that comes in 2 chunks has a frame with the light of both. A start on the next
/// beat takes the cue stack from the take at the press.
#[test]
fn a_start_and_the_end_of_its_solo_group_in_the_take_are_in_one_frame() {
    const SONG: [u8; 32] = [4; 32];
    let presses = [
        start(2),
        Command::SetFader {
            stack: 2,
            level: u8::MAX,
        },
        Command::PressButton { stack: 2 },
    ];
    let presses = presses
        .map(|press| (press, When::Now))
        .into_iter()
        .chain([(Command::PressButton { stack: 2 }, When::Beat)]);
    let mut wrong = Vec::new();
    for (press, when) in presses {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("LED", 2)).unwrap();
        for stack in [1, 2] {
            red_cue(&mut sender, Target::Light { light: stack }, Some(u16::MAX));
            sender.send(Command::ReleaseAll).unwrap();
            let group = Text::new("pair").unwrap();
            sender.send(Command::SetSoloGroup { stack, group }).unwrap();
        }
        let button = Command::SetButtonStart {
            stack: 2,
            start: when,
        };
        sender.send(button).unwrap();
        sender.open_song(SONG, SongMaps::default()).unwrap();
        let mut pass = Pass::starting(Duration::ZERO, []);
        let (stack, full, holds) = (1, None, None);
        let on = Deed::On { stack, full, holds };
        pass.press(Duration::ZERO, on, |_| Text::new("stack").unwrap());
        pass.end(20 * Duration::from_millis(500));
        let prepared = sender.base().prepare_take(SONG, 1, &pass, true);
        sender.admit(prepared).unwrap();
        sender.play_song().unwrap();
        let mut time = wakes.wake().unwrap();
        // the red of pixel 1 and of pixel 2 in the next frame
        let mut frame = || {
            time += Duration::from_millis(50);
            engine.latest();
            wakes.wake_at(time).unwrap();
            let snapshot = engine.latest();
            [1, 4].map(|address| snapshot.sent(1, address))
        };
        frame();
        let mut frames = vec![frame()];

        /// Where the press is: it queued a chunk and waits for the frame, or it is done.
        enum At {
            Chunk,
            End,
        }
        let (at, reached) = std::sync::mpsc::channel();
        // a send on it returns when the test takes it
        let (wait, framed) = std::sync::mpsc::sync_channel(0);
        let chunk = at.clone();
        wakes.after_each_chunk(move || {
            chunk.send(At::Chunk).unwrap();
            wait.send(()).unwrap();
        });
        std::thread::scope(|scope| {
            scope.spawn(move || {
                let begun = sender.begin(press, &[]).map(drop);
                at.send(At::End).unwrap();
                begun.unwrap();
            });
            while let At::Chunk = reached.recv().unwrap() {
                frames.push(frame());
                framed.recv().unwrap();
            }
        });
        // 1 beat has 10 frames
        frames.extend(std::iter::repeat_with(&mut frame).take(11));
        frames.dedup();
        let wanted: &[_] = match when {
            When::Now => &[[255, 0], [0, 255]],
            // the take lets its cue stack go at the press
            When::Beat | When::Bar => &[[255, 0], [0, 0], [0, 255]],
        };
        if frames != wanted {
            wrong.push(format!("{press:?}, {when:?}: {frames:?}"));
        }
        wakes.run();
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// SONG-CUES: Record as cue is for the song that is open at the press, at its Playhead. When another
/// song opened before the front admits it, it is refused: no song gets the cue, and the light stays.
#[test]
fn record_as_cue_goes_into_the_song_of_the_press_or_changes_nothing() {
    const SONG: [u8; 32] = [1; 32];
    const OTHER: [u8; 32] = [2; 32];
    let at = 16 * Duration::from_millis(500);
    for opens_other in [false, true] {
        let (mut desk, mut sender) = mock::single_output(Universes::ONE);
        sender.send(strip("LED", 2)).unwrap();
        sender.open_song(SONG, SongMaps::default()).unwrap();
        sender.jump_song(at).unwrap();
        let red = Command::SetColour {
            target: Target::Light { light: 1 },
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        sender.send(red).unwrap();
        assert_eq!(desk.step(&sender).dmx.first(), [255, 0, 0]);
        let base = sender.base().at_playhead(at);
        let prepared = base.prepare(Command::RecordSongCue, &[]).unwrap();
        if opens_other {
            sender.open_song(OTHER, SongMaps::default()).unwrap();
        }
        let recorded = sender.admit(prepared).is_ok();
        let times = [SONG, OTHER].map(|song| {
            let cues = sender.show().song_cues(&song, None);
            Vec::from_iter(cues.into_iter().map(|(_, cue)| cue.time))
        });
        let red = desk.step(&sender).dmx.first::<3>();
        let cues = if opens_other { vec![] } else { vec![8_000] };
        assert_eq!(
            (recorded, times, red),
            (!opens_other, [cues, vec![]], [255, 0, 0]),
            "another song opens: {opens_other}"
        );
    }
}

/// SONG-OPEN: the light follows the song that plays, and never the song that the operator opens to
/// edit it. Play starts the light of the open song, and ends the one of the other song.
#[test]
fn the_light_of_the_song_that_plays_goes_on_while_another_song_is_open() {
    let [plays, edits, third] = [[1; 32], [2; 32], [3; 32]];
    let [red, green, blue, dark] = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 0, 0]];
    let (mut desk, mut sender) = mock::single_output(Universes::ONE);
    sender.send(strip("LED", 1)).unwrap();
    // A cue of the open song at `at`, which lasts 8 s, with the light of the programmer.
    let record = |sender: &mut Sender, at: Duration, [red, green, blue]: [u8; 3]| {
        let word = |byte| u16::from(byte) * 257;
        let colour = Command::SetColour {
            target: Target::Light { light: 1 },
            red: word(red),
            green: word(green),
            blue: word(blue),
        };
        sender.send(colour).unwrap();
        let base = sender.base().at_playhead(at);
        let prepared = base.prepare(Command::RecordSongCue, &[]).unwrap();
        sender.admit(prepared).unwrap();
    };
    let second = Duration::from_secs(1);
    let mut frame = |sender: &Sender, at: u32| {
        desk.time_to(at * second);
        desk.step(sender);
        desk.step(sender).dmx.first::<3>()
    };
    sender.open_song(plays, SongMaps::default()).unwrap();
    record(&mut sender, Duration::ZERO, red);
    sender.jump_song(8 * second).unwrap();
    record(&mut sender, 8 * second, blue);
    sender.jump_song(Duration::ZERO).unwrap();
    sender.play_song().unwrap();
    assert_eq!(frame(&sender, 1), red, "the song plays");

    sender.open_song(edits, SongMaps::default()).unwrap();
    assert_eq!(frame(&sender, 2), red, "another song is open");
    record(&mut sender, Duration::ZERO, green);
    assert_eq!(frame(&sender, 3), red, "the open song has a new cue");
    sender.jump_song(second).unwrap();
    sender.pause_song().unwrap();
    assert_eq!(frame(&sender, 10), blue, "the song that plays goes on");
    sender.open_song(third, SongMaps::default()).unwrap();
    assert_eq!(frame(&sender, 11), blue, "a third song is open");

    sender.open_song(edits, SongMaps::default()).unwrap();
    sender.play_song().unwrap();
    assert_eq!(frame(&sender, 12), green, "Play of the open song");
    sender.open_song(plays, SongMaps::default()).unwrap();
    sender.open_song(edits, SongMaps::default()).unwrap();
    assert_eq!(
        frame(&sender, 13),
        green,
        "the song that plays is open again"
    );
    sender.send(Command::ReleaseAll).unwrap();
    assert_eq!(frame(&sender, 14), dark, "Release all");
}

/// SONG-CUES: a cue at a place of the song starts at the bar nearest to it, and its cue stack fades in as
/// the cue says. Fill the phases puts the cue stacks of the page on each phase.
#[test]
fn a_cue_has_its_own_fade_in_and_fill_the_phases_gives_each_phase_light() {
    let song = [1; 32];
    let (mut desk, mut sender) = mock::single_output(Universes::ONE);
    sender.send(strip("LED", 2)).unwrap();
    for (light, [red, green, blue]) in [(1, [u16::MAX, 0, 0]), (2, [0, u16::MAX, 0])] {
        let target = Target::Light { light };
        let colour = Command::SetColour {
            target,
            red,
            green,
            blue,
        };
        let intensity = u16::MAX;
        sender.send(colour).unwrap();
        sender
            .send(Command::SetIntensity { target, intensity })
            .unwrap();
        sender.send(Command::Record).unwrap();
        sender.send(Command::StopStack { stack: light }).unwrap();
    }
    let second = Duration::from_secs(1);
    let label = |at| [PhaseLabel::Intro, PhaseLabel::Buildup, PhaseLabel::Drop][at];
    let map = PhaseMap {
        phases: (0..3)
            .map(|at| {
                (
                    label(at as usize),
                    (at * 16 * second)..((at + 1) * 16 * second),
                )
            })
            .collect(),
        bars: (0..24).map(|bar| bar * 2 * second).collect(),
        beat: second / 2,
        saved: Vec::new(),
    };
    let maps = SongMaps(vec![(SelectedGrid::Analysis, map)]);
    sender.open_song(song, maps).unwrap();
    let stacks = StackRuns::new(&[(1, 1)]).unwrap();
    let edits = [
        SongCueEdit::Add {
            stacks,
            at: Some(4_100),
        },
        SongCueEdit::FadeIn {
            cue: 0,
            seconds: Some(Real::of_millis(2_000)),
        },
    ];
    for edit in edits {
        sender.send(Command::EditSongCues { edit }).unwrap();
    }
    sender.play_song().unwrap();
    sender.pause_song().unwrap();
    let mut at = |sender: &mut Sender, seconds: u32| {
        sender.jump_song(seconds * second).unwrap();
        desk.step(sender);
        let [red, _, _, _, green, _] = desk.step(sender).dmx.first::<6>();
        [red, green]
    };
    let lit = [3, 5, 6, 15, 16].map(|seconds| at(&mut sender, seconds));
    // half of the Fade in: the red at 50 %, with the intensity at 50 %
    assert_eq!(lit, [[0, 0], [64, 0], [255, 0], [255, 0], [0, 0]]);

    let delete = SongCueEdit::Delete { cue: 0 };
    sender.send(Command::EditSongCues { edit: delete }).unwrap();
    sender.send(Command::FillPhases { all: false }).unwrap();
    let lit = [1, 17, 33].map(|seconds| at(&mut sender, seconds));
    assert_eq!(lit, [[255, 0], [0, 255], [255, 0]], "round the phases");
}

/// RECORD-LIVE: the front says what each press did, at the time of the press, so that Record live can
/// make an action of it. An edit, a refused press and a stop that a start causes are no actions, and
/// a release that ends nothing is none.
#[test]
fn the_front_says_what_each_accepted_press_did() {
    #[derive(Clone, Copy, Debug)]
    enum Hands {
        Down(u16),
        Up(u16),
        /// The control goes away while it holds its buttons.
        Gone,
        Start(u16),
        Stop,
        /// From now on a cue stack that stops keeps its values.
        Stays,
        ReleaseHold,
        ReleaseAll,
        /// Play again of the Grand Master at 204, and of Cue stack 3 at the level 51 in its Cue 2.
        PlayAgain,
        Remove,
        Fader(u16, u8),
        PlayLevel(u8),
        Go(u16),
        Back,
        GoRow,
        BackRow,
        Master(u8),
        GroupMaster(u8),
        Blackout(bool),
        /// A press on Blackout with Toggle: it changes the latch.
        Latch,
        Song,
        /// This palette with a Fade of 1 s, on the group.
        Palette(Text),
        /// An intensity on the group, or on this light.
        Intensity(Option<u16>, u16),
        /// A control gives this intensity to the group and to a fixture that is not in the show.
        Hold(u16),
        ReleaseIntensity,
        Release,
        Record,
        /// Record a cue into Cue stack 3.
        RecordCue,
    }
    use Hands::*;
    let on = |stack, full, holds| Some(Deed::On { stack, full, holds });
    let up = |at_once| Some(Deed::Up { stack: 1, at_once });
    let off = |at_once| Some(Deed::Off { stack: 1, at_once });
    let tap = |stack| Some(Deed::Tap { stack });
    let level = |stack, level| Some(Deed::Level { stack, level });
    let dark = |on| Some(Deed::Blackout { on });
    let heads = Text::new("Heads").unwrap();
    let group = Target::Group { group: heads };
    let palette = Text::new("Red").unwrap();
    let on_light = |light: Option<u16>| light.map_or(group, |light| Target::Light { light });
    let value = |light, level| {
        let (target, value) = (on_light(light), Value::Intensity(level));
        Some(Deed::Value { target, value })
    };
    let release = |target, property| Some(Deed::Release { target, property });
    let mut second = [0; engine_core::LEVELS];
    second[0] = 1;
    let at_once = Some(Duration::ZERO);
    let long = Some(LONG_PRESS);
    /// What the front says: the time in ms, and the deed, or `None` for a Playhead that has another
    /// course.
    type Said = (u64, Option<Deed>);
    /// The case, the settings Press and Held press of the buttons, what the hands do, each at its
    /// time in ms, and what the front says.
    type Case<'a> = (&'a str, Press, HeldPress, &'a [(u64, Hands)], &'a [Said]);
    let cases: [Case<'_>; 19] = [
        (
            "Toggle",
            Press::Toggle,
            HeldPress::AtOnce,
            &[(0, Down(1)), (100, Up(1)), (900, Down(1)), (950, Up(1))],
            &[(0, on(1, None, None)), (100, tap(1)), (900, off(false))],
        ),
        (
            "Flash, At once",
            Press::Flash,
            HeldPress::AtOnce,
            &[(0, Down(1)), (500, Up(1))],
            &[(0, on(1, at_once, at_once)), (500, up(true))],
        ),
        (
            "Flash, Fade times",
            Press::Flash,
            HeldPress::FadeTimes,
            &[(0, Down(1)), (500, Up(1))],
            &[(0, on(1, None, at_once)), (500, up(false))],
        ),
        (
            "Hybrid, a tap",
            Press::Hybrid,
            HeldPress::AtOnce,
            &[(0, Down(1)), (100, Up(1))],
            &[(0, on(1, long, long)), (100, tap(1))],
        ),
        (
            "Hybrid, a long press on a control that goes away",
            Press::Hybrid,
            HeldPress::AtOnce,
            &[(0, Down(1)), (400, Gone)],
            &[(0, on(1, long, long)), (400, up(true))],
        ),
        (
            "a start that stops the other cue stack of the solo group",
            Press::Toggle,
            HeldPress::AtOnce,
            &[(0, Down(1)), (500, Down(2))],
            &[(0, on(1, None, None)), (500, on(2, None, None))],
        ),
        (
            "a start, a Stop, a Stop of what is gone, and Release",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Start(1)),
                (100, Stop),
                (200, Stop),
                (300, Start(1)),
                (400, ReleaseHold),
            ],
            &[
                (0, on(1, None, None)),
                (100, off(false)),
                (300, on(1, None, None)),
                (400, off(true)),
            ],
        ),
        (
            "a Stop that keeps the values, and a Stop and a press of the button of what is kept",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Stays),
                (0, Start(1)),
                (100, Stop),
                (200, Stop),
                (300, Down(1)),
            ],
            &[(0, on(1, None, None)), (100, off(false))],
        ),
        (
            "Release all while a button is down",
            Press::Flash,
            HeldPress::AtOnce,
            &[(0, Down(1)), (100, ReleaseAll), (200, Up(1))],
            &[(0, on(1, at_once, at_once)), (100, Some(Deed::ReleaseAll))],
        ),
        (
            "Play again",
            Press::Toggle,
            HeldPress::AtOnce,
            &[(0, PlayAgain)],
            &[
                (0, Some(Deed::Master { level: 204 })),
                (0, on(3, None, None)),
                (
                    0,
                    Some(Deed::Shows {
                        stack: 3,
                        level: 51,
                        cues: second,
                    }),
                ),
            ],
        ),
        (
            "a fader starts, moves and stops its cue stack, and at 0 it does nothing on one that is off",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Fader(1, 51)),
                (100, Fader(1, 204)),
                (200, PlayLevel(40)),
                (300, Fader(1, 0)),
                (400, Fader(1, 0)),
                (500, Down(1)),
                (600, Fader(1, 100)),
            ],
            &[
                (0, level(1, 51)),
                (100, level(1, 204)),
                (200, level(1, 40)),
                (300, level(1, 0)),
                (500, on(1, None, None)),
                (600, level(1, 100)),
            ],
        ),
        (
            "Go starts a cue stack and then goes to its next cue, and Back goes to the one before",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Go(3)),
                (100, Go(3)),
                (200, Back),
                (300, GoRow),
                (400, BackRow),
            ],
            &[
                (0, on(3, None, None)),
                (100, Some(Deed::Go { stack: 3, row: 0 })),
                (200, Some(Deed::Back { stack: 3, row: 0 })),
                (300, Some(Deed::Go { stack: 3, row: 0 })),
                (400, Some(Deed::Back { stack: 3, row: 0 })),
            ],
        ),
        (
            "Go does nothing with chase timing, and a cue stack in its Fade out takes no level and no Back",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Start(1)),
                (100, Go(1)),
                (200, Go(3)),
                (300, Fader(3, 0)),
                (400, PlayLevel(10)),
                (500, Back),
            ],
            &[
                (0, on(1, None, None)),
                (200, on(3, None, None)),
                (300, level(3, 0)),
            ],
        ),
        (
            "the masters, and Blackout when it changes between on and off",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Master(51)),
                (100, GroupMaster(102)),
                (200, Blackout(true)),
                (300, Latch),
                (400, Blackout(false)),
                (500, Latch),
                (600, Blackout(true)),
                (700, Gone),
            ],
            &[
                (0, Some(Deed::Master { level: 51 })),
                (
                    100,
                    Some(Deed::GroupMaster {
                        group: heads,
                        level: 102,
                    }),
                ),
                (200, dark(true)),
                (500, dark(false)),
                (600, dark(true)),
                (700, dark(false)),
            ],
        ),
        (
            "a refused press, then an edit that stops a cue stack",
            Press::Toggle,
            HeldPress::AtOnce,
            &[(0, Down(9)), (100, Down(1)), (200, Remove)],
            &[(100, on(1, None, None))],
        ),
        (
            "a palette with its Fade, the values of a drag, and Release of what the programmer holds",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Palette(palette)),
                (100, Intensity(None, 100)),
                (200, Intensity(None, 200)),
                (300, Intensity(Some(2), 50)),
                (400, Intensity(Some(2), 60)),
                (500, ReleaseIntensity),
                (700, ReleaseIntensity),
                (800, Release),
                (900, Release),
            ],
            &[
                (
                    0,
                    Some(Deed::Palette {
                        kind: PaletteKind::Colour,
                        palette,
                        target: group,
                        fade: Duration::from_secs(1),
                    }),
                ),
                (100, value(None, 100)),
                (200, value(None, 200)),
                (300, value(Some(2), 50)),
                (400, value(Some(2), 60)),
                (500, release(Some(group), Some(Property::Intensity))),
                (800, release(None, None)),
            ],
        ),
        (
            "Record is the On of the new cue stack and a Release, and a new cue is a Release",
            Press::Toggle,
            HeldPress::AtOnce,
            &[
                (0, Intensity(None, 100)),
                (100, Record),
                (200, Intensity(None, 200)),
                (300, RecordCue),
            ],
            &[
                (0, value(None, 100)),
                (100, on(4, None, None)),
                (100, release(None, None)),
                (200, value(None, 200)),
                (300, release(None, None)),
            ],
        ),
        (
            "a palette that is not in the show, and a control with a value for a fixture that is not in the show",
            Press::Toggle,
            HeldPress::AtOnce,
            &[(0, Palette(heads)), (100, Hold(100))],
            &[(100, value(None, 100))],
        ),
        (
            "Play, a jump and Pause",
            Press::Toggle,
            HeldPress::AtOnce,
            &[(0, Song)],
            &[(0, None), (0, None), (0, None)],
        ),
    ];
    for (case, press, held, does, said) in cases {
        let (_engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("buttons", 2)).unwrap();
        for stack in [1, 2] {
            red_cue(&mut sender, Target::Light { light: stack }, Some(u16::MAX));
            sender.send(Command::ReleaseAll).unwrap();
            for command in [
                Command::SetButtonPress { stack, press },
                Command::SetHeldPress { stack, held },
                Command::SetSoloGroup {
                    stack,
                    group: Text::new("solo").unwrap(),
                },
            ] {
                sender.send(command).unwrap();
            }
        }
        // Cue stack 3 has 2 cues, cue timing and a Fade out.
        let light = Target::Light { light: 1 };
        red_cue(&mut sender, light, Some(u16::MAX));
        let red = Command::SetColour {
            target: light,
            red: u16::MAX,
            green: 0,
            blue: 0,
        };
        let strip = [Member::Fixture { fixture: 1 }];
        for command in [
            red,
            Command::RecordCue { stack: 3 },
            Command::SetTiming {
                stack: 3,
                timing: StackTiming::Cue,
            },
            Command::SetFadeOut {
                stack: 3,
                seconds: Real::of(u16::MAX, 2).unwrap(),
            },
            Command::SetGroup {
                name: heads,
                members: MemberList::Fits(Members::new(&strip).unwrap()),
            },
            Command::AddGroupMaster { group: heads },
            Command::SetColourPalette {
                name: palette,
                red: u16::MAX,
                green: 0,
                blue: 0,
            },
            Command::ReleaseAll,
        ] {
            sender.send(command).unwrap();
        }
        sender.open_song([7; 32], SongMaps::default()).unwrap();
        let begun_at = wakes.wake().unwrap();
        sender.take_done();
        let hand = sender.hand();
        let mut play = None;
        for (at, hands) in does {
            wakes.set_time(begun_at + Duration::from_millis(*at));
            let command = match *hands {
                Down(stack) => Command::PressButton { stack },
                Up(stack) => Command::ReleaseButton { stack },
                Start(stack) => start(stack),
                Stop => Command::StopPlay {
                    play: play.unwrap(),
                },
                Stays => rules(OtherEnd::Stay),
                ReleaseHold => Command::ReleaseHold {
                    play: play.unwrap(),
                },
                ReleaseAll => Command::ReleaseAll,
                Remove => Command::RemoveStack { stack: 1 },
                Fader(stack, level) => Command::SetFader { stack, level },
                PlayLevel(level) => Command::SetPlayLevel {
                    play: play.unwrap(),
                    level,
                },
                Go(stack) => Command::Go { stack },
                Back => Command::Back {
                    play: play.unwrap(),
                },
                GoRow => Command::GoRow {
                    play: play.unwrap(),
                    level: 0,
                    stack: 3,
                },
                BackRow => Command::BackRow {
                    play: play.unwrap(),
                    level: 0,
                    stack: 3,
                },
                Master(level) => Command::SetMaster { level },
                GroupMaster(level) => Command::SetGroupMaster {
                    group: heads,
                    level,
                },
                Blackout(on) => Command::Blackout {
                    on,
                    press: Press::Flash,
                },
                Latch => Command::Blackout {
                    on: true,
                    press: Press::Toggle,
                },
                Gone => {
                    sender.drop_hand(hand).unwrap();
                    continue;
                }
                PlayAgain => {
                    sender.play_again(204, [(3, 51, second)]).unwrap();
                    continue;
                }
                Song => {
                    sender.play_song().unwrap();
                    sender.jump_song(Duration::from_secs(1)).unwrap();
                    sender.pause_song().unwrap();
                    continue;
                }
                Palette(palette) => Command::ApplyPalette {
                    target: group,
                    palette,
                    fade: Real::of(u16::MAX, 1).unwrap(),
                },
                Intensity(light, intensity) => Command::SetIntensity {
                    target: on_light(light),
                    intensity,
                },
                ReleaseIntensity => Command::ReleaseIntensity { target: group },
                Release => Command::Release {
                    target: None,
                    fade: Real::default(),
                },
                Record => Command::Record,
                RecordCue => Command::RecordCue { stack: 3 },
                Hold(level) => {
                    let gone = Target::Fixture { fixture: 9 };
                    let values = [gone, group].map(|target| (target, Value::Intensity(level)));
                    sender.hold(&values).unwrap();
                    continue;
                }
            };
            let taken = sender.begin_as(hand, command, &[]);
            assert_eq!(
                taken.is_err(),
                matches!(hands, Down(9)) || matches!(hands, Palette(palette) if *palette == heads),
                "{case}: {hands:?}"
            );
            if let Ok(Begun::Started { play: started }) = taken {
                play = Some(started);
            }
        }
        let done: Vec<Said> = (sender.take_done().into_iter())
            .map(|done| {
                let at = done.at - begun_at;
                let deed = match done.what {
                    What::Did(deed) => Some(deed),
                    What::Moved => None,
                };
                (u64::try_from(at.as_millis()).unwrap(), deed)
            })
            .collect();
        assert_eq!(done, said, "{case}");
        wakes.run();
    }
}

/// ACTION-DECISION: a Back of a play that is not there, is kept or has chase timing is a
/// harmless no-op (docs of `Command::Back`): the front queues nothing and the output stays.
/// Only a play of a cue stack with cue timing that plays goes to the cue before. Cue 1 is red
/// on light 1, and Cue 2 is red on light 2.
#[test]
fn back_queues_a_step_only_for_a_play_with_cue_timing_that_plays() {
    #[derive(Clone, Copy, Debug)]
    enum Then {
        Plays,
        Kept,
        Ended,
    }
    // (case, timing, what became of the play, reds of light 1 and light 2 before Back,
    // Back queued, the same after Back)
    let cases = [
        (
            "Cue timing, plays",
            StackTiming::Cue,
            Then::Plays,
            [0, 255],
            true,
            [255, 0],
        ),
        (
            "Chase timing, plays",
            StackTiming::Chase,
            Then::Plays,
            [255, 0],
            false,
            [255, 0],
        ),
        (
            "Cue timing, kept",
            StackTiming::Cue,
            Then::Kept,
            [0, 255],
            false,
            [0, 255],
        ),
        (
            "Cue timing, ended",
            StackTiming::Cue,
            Then::Ended,
            [0, 0],
            false,
            [0, 0],
        ),
    ];
    for (case, timing, then, before, queued, after) in cases {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        sender.send(strip("steps", 2)).unwrap();
        sender.send(rules(OtherEnd::Stay)).unwrap();
        let play = red_cue(&mut sender, Target::Light { light: 1 }, Some(u16::MAX));
        sender
            .send(Command::SetColour {
                target: Target::Light { light: 2 },
                red: u16::MAX,
                green: 0,
                blue: 0,
            })
            .unwrap();
        sender.send(Command::RecordCue { stack: 1 }).unwrap();
        sender
            .send(Command::SetTiming { stack: 1, timing })
            .unwrap();
        sender.send(Command::Go { stack: 1 }).unwrap();
        match then {
            Then::Plays => {}
            Then::Kept => sender.send(Command::StopPlay { play }).unwrap(),
            Then::Ended => sender.send(Command::ReleaseHold { play }).unwrap(),
        }
        let mut reds = || {
            engine.latest();
            wakes.wake().unwrap();
            let snapshot = engine.latest();
            [snapshot.sent(1, 1), snapshot.sent(1, 4)]
        };
        assert_eq!(reds(), before, "{case}: before Back");
        let sent = sender.sent();
        assert_eq!(sender.send(Command::Back { play }), Ok(()), "{case}: Back");
        assert_eq!(sender.sent() - sent, u64::from(queued), "{case}: queued");
        assert_eq!(reds(), after, "{case}: after Back");
        wakes.run();
    }
}

/// The front answers a press before the tick applies it, so it keeps a state of its own for each
/// play. After each command and its frame, both must give the same answer about the play: whether
/// it runs, whether its cues go on, and whether Stop changes it. A press asks the front: the fader
/// starts a cue stack that does not run, and Back and Stop send nothing when they change nothing.
#[test]
fn the_front_and_the_tick_say_the_same_about_a_play_after_each_command() {
    #[derive(Clone, Copy, Debug)]
    enum Act {
        Stay,
        FadeOut,
        OneTime,
        Start(When),
        Again,
        Stop,
        Later,
    }
    use Act::{Again, FadeOut, Later, OneTime, Start, Stay, Stop};
    let paths: [&[Act]; 10] = [
        &[Start(When::Now), Stop],
        &[FadeOut, Start(When::Now), Stop, Stop, Later],
        &[FadeOut, Start(When::Now), Stop, Again, Stop, Later],
        &[Stay, Start(When::Now), Stop, Stop, Again],
        &[Start(When::Bar), Later, Stop],
        &[Start(When::Bar), Stop, Later],
        &[FadeOut, Start(When::Bar), Later, Stop, Later],
        &[FadeOut, OneTime, Start(When::Now), Later, Later],
        &[Stay, OneTime, Start(When::Now), Later, Stop],
        &[FadeOut, OneTime, Start(When::Bar), Later, Later, Later],
    ];
    let mut seen = std::collections::BTreeSet::new();
    let prefixes = paths
        .iter()
        .flat_map(|path| (1..=path.len()).map(|length| &path[..length]));
    for acts in prefixes {
        let answers = [0, 1, 2].map(|question| {
            let (mut engine, mut sender, wakes) =
                Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
            wakes.hold().unwrap();
            sender.send(strip("answers", 2)).unwrap();
            let mut play = red_cue(&mut sender, Target::Light { light: 1 }, Some(u16::MAX));
            (sender.send(Command::SetIntensity {
                target: Target::Light { light: 2 },
                intensity: u16::MAX,
            }))
            .unwrap();
            sender.send(Command::RecordCue { stack: 1 }).unwrap();
            let timing = StackTiming::Cue;
            sender
                .send(Command::SetTiming { stack: 1, timing })
                .unwrap();
            sender.send(Command::ReleaseHold { play }).unwrap();
            let mut at = wakes.wake().unwrap();
            wakes.set_time(at);
            for act in acts {
                match *act {
                    Stay => sender.send(rules(OtherEnd::Stay)).unwrap(),
                    FadeOut => (sender.send(Command::SetFadeOut {
                        stack: 1,
                        seconds: Real::of(u16::MAX, 3).unwrap(),
                    }))
                    .unwrap(),
                    OneTime => {
                        let timing = StackTiming::Chase;
                        sender
                            .send(Command::SetTiming { stack: 1, timing })
                            .unwrap();
                        let order = ChaseOrder::OneTime;
                        (sender.send(Command::SetChaseOrder { stack: 1, order })).unwrap();
                    }
                    Start(when) => {
                        let start = Command::StartStack {
                            stack: 1,
                            when,
                            at_once: false,
                            level: u8::MAX,
                        };
                        play = begun(&mut sender, start);
                    }
                    Again => play = begun(&mut sender, start(1)),
                    Stop => sender.send(Command::StopPlay { play }).unwrap(),
                    Later => at += Duration::from_millis(2_100),
                }
                wakes.wake_at(at).unwrap();
                wakes.set_time(at);
            }
            engine.latest();
            wakes.wake_at(at).unwrap();
            let there = (engine.latest().play_at(play.slot())).filter(|there| there.play == play);
            let cues = !acts.iter().any(|act| matches!(act, OneTime));
            let tick = there.is_some_and(|there| match question {
                0 => there.state.runs(),
                1 => there.state.plays() && cues,
                _ => there.state.takes_stop(),
            });
            let sent = sender.sent();
            let front = match question {
                0 => {
                    let fader = Command::SetFader { stack: 1, level: 9 };
                    !matches!(sender.begin(fader, &[]), Ok(Begun::Started { .. }))
                }
                1 => {
                    sender.send(Command::Back { play }).unwrap();
                    sender.sent() > sent
                }
                _ => {
                    sender.send(Command::StopPlay { play }).unwrap();
                    sender.sent() > sent
                }
            };
            wakes.run();
            assert_eq!(front, tick, "question {question} after {acts:?}");
            tick
        });
        seen.insert(answers);
    }
    // waits (as chase timing that plays), plays, kept, in its Fade out or gone
    assert_eq!(seen.len(), 4, "{seen:?}");
}
