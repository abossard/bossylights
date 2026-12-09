//! From the unit tests of the front: what the front books for each play, through the
//! engine. Expected values from docs/engine.md ("Released", `StopLook`, `SetMixRules`,
//! `use.repeat`) and #416.

mod mock;

use engine::*;
use engine_core::{PLAYS, Percent, Period, Pixels, Step, Width};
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

/// A look of one step on `target`: `red`, or no colour.
fn red_step(look: u16, name: Text, target: Target, red: Option<u16>) -> Command {
    Command::PutStep {
        look,
        name,
        step: Step {
            target,
            values: Light {
                colour: red.map(|red| Rgb { red, ..Rgb::BLACK }),
                ..Light::DARK
            },
        }
        .into(),
    }
}

fn rules(other_end: OtherEnd) -> Command {
    Command::SetMixRules {
        rules: MixRules {
            other_end,
            ..MixRules::default()
        },
    }
}

fn start(look: u16, rank: Rank, repeat: Repeat) -> Command {
    Command::StartLook {
        look,
        rank,
        when: When::Now,
        usage: Use {
            repeat,
            ..Default::default()
        },
    }
}

fn begun(sender: &mut Sender, command: Command) -> PlayId {
    let Ok(Begun::Started { play }) = sender.begin(command, &[]) else {
        panic!("{command:?} starts no play");
    };
    play
}

/// docs/engine.md, `SetMixRules`: a switch to `Reveal` ends the kept Show plays, and
/// the front lets the look go.
#[test]
fn new_mix_rules_release_a_kept_hold_they_no_longer_keep() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    sender.send(strip("strip", 1)).unwrap();
    let name = Text::new("s").unwrap();
    // A colour: the strip has no dimmer, so a brightness alone offers nothing to keep.
    let red = Some(u16::MAX);
    sender
        .send(red_step(1, name, Target::Light { light: 1 }, red))
        .unwrap();
    sender.send(rules(OtherEnd::Stay)).unwrap();
    let play = begun(&mut sender, start(1, Rank::Show, Repeat::Loop));
    sender.send(Command::StopLook { play }).unwrap();
    // (step, the rules, the plays of the picture, what a remove of the look gets)
    let steps = [
        (
            "Stay keeps the stopped play",
            OtherEnd::Stay,
            vec![(play, PlayState::Kept)],
            Err(Unsent::Refused(Refusal::LookInUse { look: 1 })),
        ),
        ("Reveal releases it", OtherEnd::Reveal, vec![], Ok(())),
    ];
    for (step, other_end, plays, remove) in steps {
        sender.send(rules(other_end)).unwrap();
        engine.latest();
        wakes.wake().unwrap();
        let picture: Vec<_> = engine
            .latest()
            .active_plays()
            .map(|play| (play.play, play.state))
            .collect();
        assert_eq!(picture, plays, "{step}");
        assert_eq!(
            sender.send(Command::RemoveLook { look: 1 }),
            remove,
            "{step}"
        );
    }
}

/// Sends `command`. Refused for a full queue, it waits until the tick drained the
/// queue and sends it once more: then the return queue decides.
fn once_drained(
    engine: &mut Engine,
    sender: &mut Sender,
    command: Command,
) -> Result<Begun, Refusal> {
    let first = sender.begin(command, &[]);
    if !matches!(first, Err(Refusal::QueueFull)) {
        return first;
    }
    drained(engine, sender);
    sender.begin(command, &[])
}

fn drained(engine: &mut Engine, sender: &Sender) {
    mock::wait_until("the tick never drained the queue", || {
        engine.fresh().unwrap().applied() >= sender.sent()
    });
}

/// The first nine channels of a frame made after every command sent so far was applied.
fn after(engine: &mut Engine, sender: &Sender, heard: &mock::Heard) -> [u8; 9] {
    drained(engine, sender);
    heard.two_more_frames();
    std::array::from_fn(|at| heard.level(1, at as u16 + 1))
}

/// A gesture that lets go of what is held, sent with every play slot taken and no
/// return free.
#[derive(Clone, Copy, Debug)]
enum Gesture {
    ReleaseHold,
    StopLook,
    EndFlash,
    ReleaseProperty(Target),
    EndGrab,
    ReleaseAll,
    /// The grab ends and is kept, then its property is released.
    ReleaseKept,
}

/// docs/engine.md, "Released": a release needs only a place in the queue, also while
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
    // A stopped Manual play leaves nothing, an ended grab stays until released (#416).
    let cases: [(_, _, _, _, &[u16]); 9] = [
        (
            one,
            Gesture::ReleaseHold,
            frame([green, dark, dark]),
            0,
            &[1],
        ),
        (one, Gesture::StopLook, frame([green, dark, dark]), 0, &[1]),
        (one, Gesture::EndFlash, frame([green, dark, dark]), 0, &[1]),
        (
            one,
            Gesture::ReleaseProperty(one),
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
        (
            ends,
            Gesture::ReleaseProperty(ends),
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
        (
            one,
            Gesture::EndGrab,
            frame([green, red, dark]),
            PLAYS,
            &[1],
        ),
        (
            ends,
            Gesture::EndGrab,
            frame([green, red, green]),
            PLAYS,
            &[1, 3],
        ),
        (ends, Gesture::ReleaseAll, frame([dark, dark, dark]), 0, &[]),
        (
            one,
            Gesture::ReleaseKept,
            frame([dark, red, dark]),
            PLAYS,
            &[],
        ),
    ];
    for (grabbed, gesture, expected, plays_after, coloured) in cases {
        let case = format!("{grabbed:?} {gesture:?}");
        let universes = Universes::ONE;
        let (mut engine, mut sender) = Engine::start(universes).unwrap();
        let run = RunNumbers { first: 1, count: 1 };
        let heard = mock::attach(&mut sender, universes, 1, run, Rate::Sixty);
        assert!(sender.begin(strip("strip", 3), &[]).is_ok(), "{case}");
        let group = Command::SetGroup {
            name: Text::new("ends").unwrap(),
            members: MemberList::Fits(
                Members::new(&[Member::Light { light: 1 }, Member::Light { light: 3 }]).unwrap(),
            ),
        };
        sender.send(group).unwrap();
        let full = Command::SetIntensity {
            target: Target::Fixture { fixture: 1 },
            intensity: u16::MAX,
        };
        sender.send(full).unwrap();
        let mut plays = Vec::new();
        for look in 1..=PLAYS as u16 {
            let name = Text::new("s").unwrap();
            let middle = Target::Light { light: 2 };
            sender
                .send(red_step(look, name, middle, Some(u16::MAX)))
                .unwrap();
            plays.push(begun(&mut sender, start(look, Rank::Manual, Repeat::Loop)));
        }
        let grab = Command::SetColour {
            target: grabbed,
            red: 0,
            green: u16::MAX,
            blue: 0,
        };
        let Ok(Begun::Grabbed { grab }) = sender.begin(grab, &[]) else {
            panic!("{case}: grabbed");
        };
        let held = if matches!(grabbed, Target::Group { .. }) {
            frame([green, red, green])
        } else {
            frame([green, red, dark])
        };
        assert_eq!(after(&mut engine, &sender, &heard), held, "{case}: before");
        engine.stall_reclamation(true);
        // restarts send old plans back that are never freed, until no more may go
        let restart = start(1, Rank::Manual, Repeat::Loop);
        let refused = loop {
            assert!(sender.sent() < 10_000, "{case}: the returns never filled"); // guard
            match once_drained(&mut engine, &mut sender, restart) {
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
            Gesture::StopLook => plays
                .iter()
                .map(|&play| Command::StopLook { play })
                .collect(),
            Gesture::EndFlash => plays
                .iter()
                .map(|&play| Command::EndFlash { play })
                .collect(),
            Gesture::ReleaseProperty(target) => vec![Command::ReleaseProperty {
                target,
                property: Property::Colour,
            }],
            Gesture::EndGrab => vec![Command::EndGrab { grab }],
            Gesture::ReleaseAll => vec![Command::ReleaseAll],
            Gesture::ReleaseKept => vec![
                Command::EndGrab { grab },
                Command::ReleaseProperty {
                    target: grabbed,
                    property: Property::Colour,
                },
            ],
        };
        for command in commands {
            assert!(
                once_drained(&mut engine, &mut sender, command).is_ok(),
                "{case}: {command:?}"
            );
        }
        assert_eq!(
            after(&mut engine, &sender, &heard),
            expected,
            "{case}: after"
        );
        let picture = engine.fresh().unwrap();
        let left = (0..PLAYS).filter(|&slot| picture.has_play(slot)).count();
        assert_eq!(left, plays_after, "{case}: plays");
        let held: Vec<u16> = sender
            .held_lights()
            .iter()
            .filter(|held| held.colour.is_some())
            .map(|held| held.light)
            .collect();
        assert_eq!(held, coloured, "{case}: the book");
        engine.stall_reclamation(false);
    }
}

/// docs/engine.md, `use.repeat` and `StopLook`: linked plans as the edits and the ends
/// fall at the cutoff of the queue.
#[test]
fn linked_plans_at_the_fifo_cutoff() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let name = Text::new("sequence").unwrap();
    sender.send(strip("sequence", 1)).unwrap();
    // A red marker: the strip has no dimmer, so a brightness alone offers nothing.
    let put = |look, red: Option<u16>| {
        red_step(
            look,
            name,
            Target::Light { light: 1 },
            red.map(|red| red << 8),
        )
    };
    let sequence = |look, children: &[u16]| Command::PutSequence {
        look,
        name,
        sequence: Sequence::new(
            &children
                .iter()
                .map(|&child| SequenceItem {
                    look: child,
                    width: Width::new(16).unwrap(),
                    ..Default::default()
                })
                .collect::<Vec<_>>(),
        )
        .unwrap(),
    };
    sender
        .send(Command::SetInternalTempo {
            bpm: Bpm::new(60).unwrap(),
        })
        .unwrap();
    // A stopped Show play stays, a stopped Manual one leaves nothing (#416).
    sender.send(rules(OtherEnd::Stay)).unwrap();
    sender.send(put(1, Some(12))).unwrap();
    sender.send(put(2, None)).unwrap();
    sender.send(put(3, Some(65))).unwrap();
    for root in 10..10 + PLAYS as u16 {
        sender.send(sequence(root, &[1, 3])).unwrap();
    }
    let time = wakes.wake().unwrap() + Duration::from_secs(1);
    wakes.set_time(time);
    let first = begun(&mut sender, start(10, Rank::Manual, Repeat::Once));
    sender.send(put(1, Some(45))).unwrap();
    let mut ids = vec![first];
    for root in 11..10 + PLAYS as u16 {
        ids.push(begun(&mut sender, start(root, Rank::Show, Repeat::Once)));
    }
    // Ask before each wake so latest() receives that exact frame.
    let picture = |engine: &mut Engine, at| {
        engine.latest();
        wakes.wake_at(at).unwrap();
        let snap = engine.latest();
        (snap.active_plays().collect::<Vec<_>>(), snap.sent(1, 1))
    };
    let (plays, intensity) = picture(&mut engine, time);
    assert_eq!(plays.len(), PLAYS);
    assert_eq!(intensity, 45);
    assert_eq!(plays.first().map(|play| play.play), Some(first));
    // All ends preceded the edit's timestamp, with no wake at the end.
    // The queued plans must be returned even for a removed or already-kept slot.
    let end = time + Duration::from_secs(3);
    wakes.set_time(end);
    sender.send(put(3, Some(78))).unwrap();
    let (plays, intensity) = picture(&mut engine, end);
    assert_eq!(intensity, 65);
    assert_eq!(plays.len(), PLAYS - 1);
    assert!(
        plays
            .iter()
            .all(|p| p.state == PlayState::Kept && ids.contains(&p.play))
    );
    sender.send(Command::RemoveLook { look: 10 }).unwrap();
    assert_eq!(
        sender.send(Command::RemoveLook { look: 11 }),
        Err(Unsent::Refused(Refusal::LookInUse { look: 11 }))
    );
    for play in ids {
        sender.send(Command::ReleaseHold { play }).unwrap();
    }
    sender.send(sequence(11, &[1, 2])).unwrap();
    let play = begun(&mut sender, start(11, Rank::Manual, Repeat::Loop));
    assert_eq!(picture(&mut engine, end).1, 45);
    let rest = end + Duration::from_millis(1500);
    wakes.set_time(rest);
    sender.send(Command::StopLook { play }).unwrap();
    // The stop was in the rest, although the next frame would be in the first item again.
    assert_eq!(
        picture(&mut engine, end + Duration::from_secs(2)),
        (vec![], 0)
    );
    sender.send(Command::RemoveLook { look: 11 }).unwrap();

    let from = end + Duration::from_secs(2);
    sender.send(sequence(11, &[1, 3, 2])).unwrap();
    let once = begun(&mut sender, start(11, Rank::Show, Repeat::Once));
    assert_eq!(picture(&mut engine, from).1, 45);
    let shortened = from + Duration::from_millis(1500);
    assert_eq!(picture(&mut engine, shortened).1, 78);
    sender.send(sequence(11, &[1])).unwrap();
    let (plays, sample) = picture(&mut engine, shortened);
    assert_eq!(
        plays.first().map(|play| (play.play, play.state)),
        Some((once, PlayState::Kept))
    );
    assert_eq!(sample, 45);
    wakes.run();
}

/// Two roots share three nested transitions over a hundred lights: the front books
/// their work until the queue drains (`WorkLimit`, docs/engine.md).
#[test]
fn linked_roots_book_aggregate_work_until_the_fifo_drains() {
    for repeat in [Repeat::Loop, Repeat::Once] {
        let (mut engine, mut sender, wakes) =
            Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
        wakes.hold().unwrap();
        let name = Text::new("linked fades").unwrap();
        sender.send(strip("linked fades", 100)).unwrap();
        // A red marker: the strip has no dimmer, so a brightness alone offers nothing.
        let leaf = |red: u16| red_step(1, name, Target::Fixture { fixture: 1 }, Some(red << 8));
        sender.send(leaf(11)).unwrap();
        sender.send(rules(OtherEnd::Stay)).unwrap();
        // Each fits alone. Three plays fit with their terminal samples reserved.
        for (look, child) in [(2, 1), (3, 2), (4, 3), (5, 3), (6, 4)] {
            sender
                .send(Command::PutSequence {
                    look,
                    name,
                    sequence: Sequence::new(&[SequenceItem {
                        look: child,
                        transition: Percent::MOST,
                        ..Default::default()
                    }])
                    .unwrap(),
                })
                .unwrap();
        }
        let start = |look, rank| start(look, rank, repeat);
        let clock = wakes.wake().unwrap() + Duration::from_secs(1);
        wakes.set_time(clock);
        let picture = |engine: &mut Engine| {
            engine.latest();
            wakes.wake_at(clock).unwrap();
            let snapshot = engine.latest();
            (
                snapshot.active_plays().collect::<Vec<_>>(),
                (0..100)
                    .map(|light| snapshot.sent(1, 3 * light + 1))
                    .collect::<Vec<_>>(),
            )
        };
        let ids = [Rank::Manual, Rank::Show, Rank::Autopilot]
            .map(|rank| begun(&mut sender, start(4, rank)));
        let before = picture(&mut engine);
        let plays: Vec<_> = before.0.iter().map(|p| p.play).collect();
        assert_eq!(plays, ids, "{repeat:?}");
        assert_eq!(before.1, vec![11; 100], "{repeat:?}");
        let saved = sender.looks().all();
        let tail = sender.sent();
        for (case, command) in [
            ("another linked root", start(5, Rank::Manual)),
            ("restart a reserved root", start(4, Rank::Manual)),
            (
                "expand every parent's shared sequence",
                Command::PutSequence {
                    look: 2,
                    name,
                    sequence: Sequence::new(
                        &[SequenceItem {
                            look: 1,
                            transition: Percent::MOST,
                            ..Default::default()
                        }; 4],
                    )
                    .unwrap(),
                },
            ),
        ] {
            let case = format!("{repeat:?}: {case}");
            assert_eq!(
                sender.send(command),
                Err(Unsent::Refused(Refusal::WorkLimit)),
                "{case}"
            );
            assert_eq!(sender.sent(), tail, "{case}");
            assert_eq!(sender.looks().all(), saved, "{case}");
            assert_eq!(picture(&mut engine), before, "{case}");
        }
        // Expanded groups share the FIFO prefix with these roots. One hundred
        // lights fit once, but a queueful would exhaust the remaining visits.
        let mut refusal = None;
        for _ in 0..QUEUE - PLAYS {
            let tail = sender.sent();
            if let Err(reason) = sender.send(Command::SetColour {
                target: Target::Fixture { fixture: 1 },
                red: 0,
                green: 0,
                blue: 0,
            }) {
                assert_eq!(sender.sent(), tail, "{repeat:?}");
                refusal = Some(reason);
                break;
            }
        }
        assert_eq!(
            refusal,
            Some(Unsent::Refused(Refusal::WorkLimit)),
            "{repeat:?}"
        );
        for play in ids {
            if repeat == Repeat::Loop {
                sender.send(Command::StopLook { play }).unwrap();
            }
            sender.send(Command::ReleaseHold { play }).unwrap();
        }
        // A loop stopped under Stay and a once-use can sample before release.
        // Together with the queued group writes, a larger root still cannot fit.
        assert_eq!(
            sender.send(start(6, Rank::Manual)),
            Err(Unsent::Refused(Refusal::WorkLimit)),
            "{repeat:?}"
        );
        // The queued colour grabs hold black.
        assert_eq!(picture(&mut engine), (vec![], vec![0; 100]), "{repeat:?}");
        let retry = begun(&mut sender, start(6, Rank::Manual));
        sender.send(leaf(22)).unwrap();
        let (plays, reds) = picture(&mut engine);
        let plays: Vec<_> = plays.iter().map(|p| p.play).collect();
        assert_eq!(plays, [retry], "{repeat:?}");
        // The later start wins over the older colour grabs.
        assert_eq!(reds, vec![22; 100], "{repeat:?}");
        wakes.run();
    }
}

/// A saved Wave over 4096 lights plays alone at the work limit (`WorkLimit`,
/// docs/engine.md); a stop under `Stay` samples it at the stop.
#[test]
fn a_saved_wave_can_start_alone_at_the_work_limit() {
    let universes = Universes::new(25).unwrap();
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let run = RunNumbers {
        first: 1,
        count: 25,
    };
    mock::attach(&mut sender, universes, 1, run, Rate::Sixty);
    let name = Text::new("wall").unwrap();
    // The panel fills exactly 24 universes. The extra pixel begins the next one.
    for (pixels, universe) in [(4096, 1), (1, 25)] {
        sender
            .send(Command::PatchStrip {
                name,
                pixels: Pixels::try_from(pixels).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe,
                    address: 1,
                },
            })
            .unwrap();
    }
    sender
        .send(Command::SetGroup {
            name,
            members: MemberList::Fits(
                Members::new(&[
                    Member::Fixture { fixture: 1 },
                    Member::Fixture { fixture: 2 },
                ])
                .unwrap(),
            ),
        })
        .unwrap();
    const RED: Rgb = Rgb {
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    let wave = |look, target| Command::PutPattern {
        look,
        name,
        pattern: Pattern::Wave {
            target,
            period: Period::new(1).unwrap(),
            palette: Palette::Inline(Swatches::new(&[RED]).unwrap()),
        },
    };
    let wall = wave(1, WaveTarget::Matrix { fixture: 1 });
    assert!(
        edits(&wall),
        "Wave compilation belongs in off-lock edit preparation"
    );
    sender.send(wall).unwrap();
    sender
        .send(wave(2, WaveTarget::Matrix { fixture: 2 }))
        .unwrap();
    let start = |look| start(look, Rank::Show, Repeat::Loop);
    let clock = wakes.wake().unwrap();
    let play = begun(&mut sender, start(1));
    let applying_frame = |engine: &mut Engine| {
        engine.latest();
        wakes.wake_at(clock).unwrap();
        let snapshot = engine.latest();
        (
            snapshot
                .active_plays()
                .map(|row| row.play)
                .collect::<Vec<_>>(),
            // Light 4096's red: universe 24, address 3 * 4095 - 23 * 512 + 1.
            snapshot.sent(24, 510),
        )
    };
    let before = applying_frame(&mut engine);
    assert_eq!(before, (vec![play], 255));
    let saved = sender.looks().all();
    let tail = sender.sent();
    for command in [start(2), wave(3, WaveTarget::Group { group: name })] {
        assert_eq!(
            sender.send(command),
            Err(Unsent::Refused(Refusal::WorkLimit)),
            "{command:?}"
        );
        assert_eq!(sender.sent(), tail, "{command:?}");
        assert_eq!(sender.looks().all(), saved, "{command:?}");
        assert_eq!(applying_frame(&mut engine), before, "{command:?}");
    }
    sender.send(Command::ReleaseHold { play }).unwrap();
    // release frees the loop's frame reservation
    let next = begun(&mut sender, start(2));
    assert_eq!(applying_frame(&mut engine), (vec![next], 0));

    // A stop that keeps the Wave (Show under Stay) must still sample it at the stop.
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
    sender.send(Command::StopLook { play }).unwrap();
    // Moving a sample from the live Wave into the stop event preserves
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

/// docs/engine.md, `use.repeat`: a kept once parent keeps the looks it reached through
/// its old definitions in use until it is released.
#[test]
fn a_kept_once_parent_retains_its_nested_look_ids_until_release() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let name = Text::new("held links").unwrap();
    sender.send(strip("held links", 1)).unwrap();
    // Colours: the strip has no dimmer, so a brightness alone offers nothing to keep.
    for (look, red) in [(1, 10_u16), (2, 20)] {
        sender
            .send(red_step(
                look,
                name,
                Target::Light { light: 1 },
                Some(red << 8),
            ))
            .unwrap();
    }
    let link = |look, child| Command::PutSequence {
        look,
        name,
        sequence: Sequence::new(&[SequenceItem {
            look: child,
            ..Default::default()
        }])
        .unwrap(),
    };
    sender.send(link(3, 1)).unwrap();
    sender.send(link(4, 3)).unwrap();
    // A once Show play ends kept under Stay; a Manual one would leave nothing (#416).
    sender.send(rules(OtherEnd::Stay)).unwrap();
    let at = wakes.wake().unwrap();
    let play = begun(&mut sender, start(4, Rank::Show, Repeat::Once));
    wakes.wake_at(at).unwrap();
    engine.latest();
    wakes.wake_at(at + Duration::from_secs(2)).unwrap();
    assert_eq!(
        engine.latest().active_plays().next().unwrap().state,
        PlayState::Kept
    );
    // Both saved sequences now reference step 2. The frozen generation reached
    // sequence 3 and step 1 through the old definitions.
    sender.send(link(4, 2)).unwrap();
    sender.send(link(3, 2)).unwrap();
    for look in [1, 3] {
        assert_eq!(
            sender.send(Command::RemoveLook { look }),
            Err(Unsent::Refused(Refusal::LookInUse { look: 4 })),
            "look {look}"
        );
    }
    sender.send(Command::ReleaseHold { play }).unwrap();
    for look in [1, 3] {
        sender.send(Command::RemoveLook { look }).unwrap();
    }
    wakes.run();
}

/// A kept play holds the place in its plan where it stopped: when the tempo doubles after
/// the stop, its bytes stay, while a playing Wave moves with time.
#[test]
fn a_kept_wave_keeps_its_bytes_when_the_tempo_doubles() {
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let name = Text::new("kept wave").unwrap();
    sender.send(strip("kept wave", 8)).unwrap();
    let tempo = |bpm| Command::SetInternalTempo {
        bpm: Bpm::new(bpm).unwrap(),
    };
    sender.send(tempo(60)).unwrap();
    sender.send(rules(OtherEnd::Stay)).unwrap();
    let red = Rgb {
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    sender
        .send(Command::PutPattern {
            look: 1,
            name,
            pattern: Pattern::Wave {
                target: WaveTarget::Matrix { fixture: 1 },
                period: Period::new(4).unwrap(),
                palette: Palette::Inline(Swatches::new(&[red, Rgb::BLACK]).unwrap()),
            },
        })
        .unwrap();
    let at = wakes.wake().unwrap();
    wakes.set_time(at);
    let play = begun(&mut sender, start(1, Rank::Show, Repeat::Loop));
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
    let playing = reds(second(10));
    let stopped = reds(second(15));
    assert_ne!(playing, stopped, "a playing Wave moves");
    wakes.set_time(second(15));
    sender.send(Command::StopLook { play }).unwrap();
    assert_eq!(reds(second(15)), stopped, "kept where it stopped");
    sender.send(tempo(120)).unwrap();
    assert_eq!(
        reds(second(25)),
        stopped,
        "the tempo doubled, the kept bytes stay"
    );
    wakes.run();
}
