//! The saved cue stack graph through the public API of the crate.

mod common;

use common::{Edits, set, set_timing};
use cue_stacks::{Plan, Show, Turns};
use engine_core::*;
use rig::Patch;
use serde_json::json;
use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::Duration;

fn empty() -> Patch {
    Patch::new(Universes::new(1).unwrap(), Lights::new(32).unwrap())
}

fn patch() -> Patch {
    empty()
        .update(
            PatchCommand::PatchStrip {
                name: Text::new("strip").unwrap(),
                pixels: Pixels::try_from(3).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap()
}

/// Cue stack 1 with two cues, and cue stack 2 with its own Cue 1 and a Cue 2 that refers to
/// cue stack 1, in the Order `order` and the timing `timing` of cue stack 1.
fn stacks(order: ChaseOrder, timing: StackTiming) -> Show {
    let percent = Real::of(u16::MAX, 100).unwrap();
    let cue = |colour: CueColour| {
        Cue::new([CueEntry {
            light: 1,
            count: 3,
            values: CueValues {
                colour: Some(colour),
                ..CueValues::default()
            },
        }])
    };
    let none = Real::default();
    let red = cue(CueColour {
        red: percent,
        green: none,
        blue: none,
    });
    let blue = cue(CueColour {
        red: none,
        green: none,
        blue: percent,
    });
    let saved = |stack, cue| SavedCue {
        stack,
        name: Text::new("stack").unwrap(),
        cue,
        groups: Vec::new(),
        shows: Default::default(),
    };
    let patch = patch();
    let show = Show::new()
        .put(saved(1, red), &patch)
        .unwrap()
        .record_cue(1, blue.clone(), &patch)
        .unwrap()
        .put(saved(2, blue), &patch)
        .unwrap()
        .refer(2, 1, &patch)
        .unwrap();
    let show = set(&show, 1, json!({"order": order}), &patch).unwrap();
    set_timing(&show, 1, timing, &patch).unwrap()
}

#[test]
fn start_on_audio_beats_and_the_bpm_range_are_as_the_operator_set_them() {
    let patch = patch();
    assert!(!Show::new().start_on_audio(), "a new desk");
    assert_eq!(Show::new().bpm_range(), BpmRange::From72To144, "a new desk");
    for (on, range) in [
        (false, BpmRange::From72To144),
        (true, BpmRange::From100To200),
    ] {
        let show = Show::new().with_start_on_audio(on).with_bpm_range(range);
        assert_eq!(show.start_on_audio(), on, "set to {on}");
        assert_eq!(show.bpm_range(), range, "set to {range:?}");
        let restored = Show::restore(
            Arc::clone(show.things()),
            show.rules(),
            show.default_fade_out(),
            show.tempo(),
            show.beat_offset(),
            show.start_on_audio(),
            show.layouts(),
            &patch,
        )
        .unwrap();
        assert_eq!(restored.start_on_audio(), on, "restored with {on}");
    }
}

#[test]
fn a_note_does_not_compile_the_plans_again() {
    let show = stacks(ChaseOrder::OneTime, StackTiming::Chase);
    let verse = Text::new("Verse").unwrap();
    // A cue with its own values, in the cue stack that is referred to, in the cue stack that
    // refers to it, and the cue that refers.
    for at in [(1, 1), (1, 2), (2, 1), (2, 2)] {
        let next = show.note(at, verse, &patch()).unwrap();
        assert_ne!(next.all(), show.all(), "{at:?}");
        for stack in [1, 2] {
            assert!(
                Arc::ptr_eq(&show.plan(stack).unwrap(), &next.plan(stack).unwrap()),
                "{at:?} {stack}"
            );
        }
    }
}

#[test]
fn a_fade_out_compiles_the_plan_again_only_in_the_order_one_time() {
    let none = empty();
    let patch = patch();
    let seconds = Real::of(u16::MAX, 2).unwrap();
    for (order, timing) in [
        (ChaseOrder::Loop, StackTiming::Chase),
        (ChaseOrder::PingPong, StackTiming::Chase),
        (ChaseOrder::Random, StackTiming::Chase),
        (ChaseOrder::Loop, StackTiming::Cue),
        (ChaseOrder::OneTime, StackTiming::Cue),
        (ChaseOrder::OneTime, StackTiming::Chase),
    ] {
        let case = format!("{order:?} {timing:?}");
        let show = stacks(order, timing);
        let kept = |next: &Show| {
            [1, 2]
                .into_iter()
                .all(|stack| Arc::ptr_eq(&show.plan(stack).unwrap(), &next.plan(stack).unwrap()))
        };
        if order == ChaseOrder::OneTime {
            // The plan compiles against the patch: a patch with no light refuses it.
            assert_eq!(
                set(&show, 1, json!({"fade_out": seconds}), &none).err(),
                Some(Refusal::NoSuchLight),
                "{case}"
            );
            let next = set(&show, 1, json!({"fade_out": seconds}), &patch).unwrap();
            assert_eq!(next.stack(1).fade_out, seconds, "{case}");
            // Only a play that stops by itself holds the Fade out.
            if timing == StackTiming::Chase {
                assert!(!Arc::ptr_eq(&show.plan(1).unwrap(), &next.plan(1).unwrap()));
                assert_eq!(
                    next.plan(1)
                        .unwrap()
                        .ended(&ActiveCues::default(), Duration::MAX),
                    Some(seconds.duration()),
                    "{case}"
                );
            } else {
                assert!(kept(&next), "{case}");
            }
        } else {
            // The plans do not compile: the patch with no light does not refuse it.
            let next = set(&show, 1, json!({"fade_out": seconds}), &none).unwrap();
            assert_eq!(next.stack(1).fade_out, seconds, "{case}");
            assert!(kept(&next), "{case}");
        }
    }
}

/// A patch with `universes` universes, one strip of `pixels` pixels in each, from address 1.
fn strips(universes: u16, pixels: u16) -> Patch {
    let lights = Lights::new(u32::from(universes) * u32::from(pixels)).unwrap();
    (1..=universes).fold(
        Patch::new(Universes::new(universes).unwrap(), lights),
        |patch, universe| {
            patch
                .update(
                    PatchCommand::PatchStrip {
                        name: Text::new(&format!("strip {universe}")).unwrap(),
                        pixels: Pixels::try_from(pixels).unwrap(),
                        color: Color::Rgb,
                        at: ChannelNumbers {
                            universe,
                            address: 1,
                        },
                    },
                    &[],
                )
                .unwrap()
                .0
                .unwrap()
        },
    )
}

/// The cue entry for `count` lights from `light` in red of `word`, a part of 65 535 of 100%.
fn red(light: u32, count: u32, word: u16) -> CueEntry {
    CueEntry {
        light,
        count,
        values: CueValues {
            colour: Some(CueColour {
                red: Real::of(word, 100).unwrap(),
                green: Real::default(),
                blue: Real::default(),
            }),
            ..CueValues::default()
        },
    }
}

fn cue_stack(stack: u16, entries: &[CueEntry]) -> SavedCue {
    SavedCue {
        stack,
        name: Text::new("stack").unwrap(),
        cue: Cue::new(entries),
        groups: Vec::new(),
        shows: Default::default(),
    }
}

#[test]
fn many_cues_that_refer_to_one_cue_stack_do_not_multiply_its_work() {
    let (lights, patch) = (320, strips(2, 160));
    let many = 100;
    let wide = [red(1, lights, 65535)];
    let base = Show::new()
        .put(cue_stack(1, &wide), &patch)
        .unwrap()
        .put(cue_stack(2, &[red(1, 1, 65535)]), &patch)
        .unwrap();
    let base = set_timing(&base, 2, StackTiming::Cue, &patch).unwrap();
    let mut refers = base.clone();
    let mut each = vec![];
    for at in 1..=many {
        refers = refers
            .refer(2, 1, &patch)
            .unwrap_or_else(|reason| panic!("cue {at} that refers: {reason:?}"));
        let plan = refers.plan(2).unwrap();
        each.push(plan.work());
    }
    // a cue that refers adds no work, and a cue with its own lights counts each of them
    assert!(each.iter().all(|work| *work == each[0]), "{each:?}");
    let own = base.record_cue(2, Cue::new(wide), &patch).unwrap();
    let work = |show: &Show| show.plan(2).unwrap().work();
    assert!(work(&own) >= work(&base) + lights as usize);
}

#[test]
fn cue_stacks_that_refer_twice_to_the_cue_stack_before_stay_linear() {
    let (lights, patch) = (320, strips(2, 160));
    let mut show = Show::new()
        .put(cue_stack(1, &[red(1, lights, 65535)]), &patch)
        .unwrap();
    show = set_timing(&show, 1, StackTiming::Cue, &patch).unwrap();
    // cue stack 8 has 2^7 ways to the lights of cue stack 1
    let mut works = vec![show.plan(1).unwrap().work()];
    for stack in 2..=8 {
        show = show
            .put(cue_stack(stack, &[red(1, 1, 65535)]), &patch)
            .unwrap();
        show = set_timing(&show, stack, StackTiming::Cue, &patch)
            .unwrap()
            .refer(stack, stack - 1, &patch)
            .unwrap()
            .refer(stack, stack - 1, &patch)
            .unwrap();
        let plan = show.plan(stack).unwrap();
        assert!(plan.uses(1), "cue stack {stack}");
        assert!(plan.bindings_match(&patch), "cue stack {stack}");
        works.push(plan.work());
    }
    // each cue stack more adds the same work
    let steps: Vec<usize> = works.windows(2).map(|pair| pair[1] - pair[0]).collect();
    assert!(steps.iter().all(|step| *step == steps[0]), "{steps:?}");
}

/// A play keeps the place of 8 cue stacks at a change of their Speed (CELL-SPEED). Cue 1 of the
/// cue stack 1 refers to the cue stack 2. Its Cue 2 refers to the cue stack 3, which refers to the
/// cue stack 4, and so on to the cue stack 9: 8 cue stacks show then, one inside the other. Each
/// gets the Speed Half. There is no room for all 9: the cue stack 2, which does not show, gives way.
/// The cue stack 1 changed first, but it shows, so the light stays at each change.
#[test]
fn a_cue_stack_that_does_not_show_gives_its_place_first() {
    let patch = patch();
    let refers = |stack, to| SavedCue {
        stack,
        name: Text::new("refers").unwrap(),
        cue: Cue::refers(to),
        groups: Vec::new(),
        shows: Default::default(),
    };
    let (waiting, first, second) = (red(1, 1, 300), red(1, 1, 100), red(1, 1, 200));
    let mut show = Show::new()
        .put(cue_stack(2, &[waiting]), &patch)
        .unwrap()
        .put(cue_stack(9, &[first]), &patch)
        .unwrap()
        .record_cue(9, Cue::new([second]), &patch)
        .unwrap()
        .record_cue(9, Cue::new([red(1, 1, 400)]), &patch)
        .unwrap();
    for stack in (3..9).rev() {
        show = show.put(refers(stack, stack + 1), &patch).unwrap();
    }
    show = show
        .put(refers(1, 2), &patch)
        .unwrap()
        .refer(1, 3, &patch)
        .unwrap();
    // The Hold in seconds. Cue 1 of the cue stack 1 ends 14 s after the start, as its Speed changes
    // after 2 s, and then the cue stacks 3 to 9 start. Cue 1 and Cue 2 of the cue stack 9 have 0.75 s
    // each, and its Speed changes in the middle of Cue 2.
    let quarters = |quarters: u16| Real::of(u16::MAX / 400 * quarters, 100).unwrap();
    let holds = (2..9).map(|stack| (stack, 1, quarters(400)));
    let holds = holds.chain([
        (1, 1, quarters(32)),
        (1, 2, quarters(400)),
        (9, 1, quarters(3)),
        (9, 2, quarters(3)),
        (9, 3, quarters(400)),
    ]);
    for (stack, cue, hold) in holds {
        show = show.hold((stack, cue), hold, &patch).unwrap();
    }
    for stack in 1..=9 {
        show = set_timing(&show, stack, StackTiming::Chase, &patch).unwrap();
    }
    let table = patch.prepare();
    let (_, targets) = table.parts();
    let shown = |plan: &Plan, active: ActiveCues, since: Duration| {
        let mut words = vec![];
        plan.offer(
            (since, true),
            (
                active,
                &AtPress::default(),
                &mut Pages::default(),
                &Turns::new(&Rows::default(), &Rows::default()),
            ),
            (targets, &BTreeSet::new()),
            |field, word, _| words.push((field, word)),
        );
        words
    };
    let light = |entry| {
        let mut words = vec![];
        (patch.bind_cue(&Cue::new([entry])).unwrap())
            .offer(targets, |field, word| words.push((field, word)));
        words
    };
    let (waiting, second) = (light(waiting), light(second));
    let mut active = ActiveCues::default();
    let changes = [(1, 2, &waiting), (2, 3, &waiting)];
    for (stack, at, light) in changes
        .into_iter()
        .chain((3..=9).map(|stack| (stack, 15, &second)))
    {
        let next = set(&show, stack, json!({"speed": "Half"}), &patch).unwrap();
        let (plan, half) = (show.plan(1).unwrap(), next.plan(1).unwrap());
        let since = Duration::from_secs(at);
        assert_eq!(
            &shown(&plan, active, since),
            light,
            "before the change of {stack}"
        );
        let moment = Some((since.into(), since.into()));
        (active, _) = plan.active_after(&half, active, moment);
        assert_eq!(
            &shown(&half, active, since),
            light,
            "after the change of {stack}"
        );
        show = next;
    }
}

/// A mover with a pan and a tilt of 16 bits, and a dimmer: the channels 1 to 5.
const MOVER: &[u8] = br##"<FixtureDefinition><Manufacturer>Desk</Manufacturer><Model>Mover</Model><Type>Moving Head</Type>
    <Channel Name="Pan" Preset="PositionPan"/><Channel Name="Pan fine" Preset="PositionPanFine"/>
    <Channel Name="Tilt" Preset="PositionTilt"/><Channel Name="Tilt fine" Preset="PositionTiltFine"/>
    <Channel Name="Dimmer" Preset="IntensityDimmer"/>
    <Mode Name="16 bit"><Channel Number="0">Pan</Channel><Channel Number="1">Pan fine</Channel>
        <Channel Number="2">Tilt</Channel><Channel Number="3">Tilt fine</Channel><Channel Number="4">Dimmer</Channel></Mode>
    <Physical><Focus Type="Head" PanMax="540" TiltMax="270"/></Physical>
    </FixtureDefinition>"##;

/// The channel of a field, counted from 0: the coarse channel of a pair.
fn channel_of(field: Field) -> u32 {
    match field {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    }
}

/// What a byte holds as the value of a channel at a press (A 55): its high byte.
fn at_press(field: Field, word: u16) -> u16 {
    match field {
        Field::Byte(_) => word >> 8,
        Field::Word(_) => word,
    }
}

#[test]
fn go_and_back_offer_only_the_channels_that_the_press_controlled() {
    let fixture = fixture_library::parse("mover.qxf", MOVER).unwrap();
    let text = |name| Text::new(name).unwrap();
    let patch = Patch::new(Universes::new(1).unwrap(), Lights::new(8).unwrap())
        .update(
            PatchCommand::Patch {
                name: text("mover"),
                maker: text("Desk"),
                model: text("Mover"),
                mode: text("16 bit"),
                at: ChannelNumbers {
                    universe: 1,
                    address: 1,
                },
            },
            core::slice::from_ref(&fixture),
        )
        .unwrap()
        .0
        .unwrap()
        .update(
            PatchCommand::PatchStrip {
                name: text("strip"),
                pixels: Pixels::try_from(4).unwrap(),
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: 1,
                    address: 11,
                },
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap();
    // light 1 is the mover, lights 2 to 5 are the pixels
    let mover = |position: Option<(u16, u16)>| CueEntry {
        light: 1,
        count: 1,
        values: CueValues {
            intensity: Some(Real::of(u16::MAX, 100).unwrap()),
            position: position.map(|(pan, tilt)| CuePosition {
                pan: Real::of(pan, 540).unwrap(),
                tilt: Real::of(tilt, 270).unwrap(),
            }),
            ..CueValues::default()
        },
    };
    let cues = [
        [mover(Some((36408, 24272))), red(2, 1, 65535)],
        [mover(Some((43690, 24272))), red(3, 1, 65535)],
        [mover(None), red(5, 1, 65535)],
    ];
    let second = Real::of(u16::MAX, 1).unwrap();
    let mut show = Show::new()
        .put(cue_stack(1, &cues[0]), &patch)
        .unwrap()
        .record_cue(1, Cue::new(cues[1]), &patch)
        .unwrap()
        .record_cue(1, Cue::new(cues[2]), &patch)
        .unwrap();
    show = set_timing(&show, 1, StackTiming::Cue, &patch).unwrap();
    for cue in 1..=3 {
        show = show.fade_in((1, cue), second, &patch).unwrap();
    }
    let plan = show.plan(1).unwrap();
    let table = patch.prepare();
    let (patched, targets) = table.parts();
    // the words of each cue on its fields, and of light 4, which no cue holds
    let words = |entries: &[CueEntry]| {
        let mut words = vec![];
        patch
            .bind_cue(&Cue::new(entries))
            .unwrap()
            .offer(targets, |field, word| words.push((field, word)));
        words
    };
    // tracking: each cue shows what it stores and what the cues before it set
    let moved = mover(Some((43690, 24272)));
    let shows = [
        vec![cues[0][0], cues[0][1]],
        vec![moved, red(2, 1, 65535), red(3, 1, 65535)],
        vec![moved, red(2, 1, 65535), red(3, 1, 65535), red(5, 1, 65535)],
    ];
    let held: Vec<_> = shows.iter().map(|entries| words(entries)).collect();
    let light_4 = words(&[red(4, 1, 65535)]);
    assert_eq!(light_4.len(), 3);
    // a light of the cue stack 1 holds 3 byte fields, the mover 1 pair of each of pan and tilt
    assert_eq!(held[0].len(), 2 + 1 + 3);
    assert!(
        held[0]
            .iter()
            .filter(|(field, _)| matches!(field, Field::Word(_)))
            .count()
            == 2
    );
    // (press, the cue before it, the cue it goes to)
    for (press, before, to) in [("Go", 0, 1), ("Back", 1, 0), ("Go", 1, 2)] {
        let case = format!("{press} from Cue {} to Cue {}", before + 1, to + 1);
        // the play wins each channel of the cue before it and of light 4
        let mut pressed = Channels::new(&table.rows(), &Rows::default());
        pressed.configure(&[], patched.0);
        let (mut grabs, mut raw) = (Grabs::new(0), RawHolds::default());
        let start = EngineCommand::Start {
            play: PlayId::new(0, 1).unwrap(),
            stack: 1,
            priority: PriorityLevel::Normal,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        let state = update(
            State::new(Priority::RealTime).with_room(1, 0, 0, 0),
            &mut raw,
            &mut grabs,
            start,
        );
        // the play shows the cue before, with no Fade in, and it wins the channels of light 4
        let mut unclaimed = Pages::new(&table.rows(), &Rows::default(), || ChannelSet::NONE);
        let turns = Turns::new(&table.rows(), &Rows::default());
        let mut shown = vec![];
        let showing = GoCue {
            cue: u16::try_from(before).unwrap(),
            at: None,
        };
        plan.offer(
            (Duration::ZERO, true),
            (showing, &AtPress::default(), &mut unclaimed, &turns),
            (targets, &BTreeSet::new()),
            |field, word, fade| shown.push((field, word, fade)),
        );
        let none = shown[0].2;
        let offers: Vec<_> = shown
            .iter()
            .map(|(field, word, _)| (*field, *word))
            .chain(light_4.iter().copied())
            .collect();
        frame(
            &state,
            &grabs,
            &raw,
            patched,
            (&mut pressed, &mut Scratch::default()),
            |offer| {
                for (field, word) in &offers {
                    offer.play(0, *field, *word, none);
                }
            },
        );
        let mut mixed = Pages::new(&table.rows(), &Rows::default(), || Levels::ZERO);
        pressed.copy_values(&mut mixed);
        let pages: Vec<usize> = plan.pages(&patch).into_iter().collect();
        let mut at = AtPress::new(&pages, 0);
        at.take(0, &pressed, &mixed);
        // 500 ms after the press, in the Fade in of the cue
        let step = GoCue {
            cue: u16::try_from(to).unwrap(),
            at: Some(Duration::ZERO),
        };
        let mut unclaimed = Pages::new(&table.rows(), &Rows::default(), || ChannelSet::NONE);
        let turns = Turns::new(&table.rows(), &Rows::default());
        let mut offered = vec![];
        assert!(
            plan.offer(
                (Duration::from_millis(500), false),
                (step, &at, &mut unclaimed, &turns),
                (targets, &BTreeSet::new()),
                |field, word, fade| offered.push((field, word, fade)),
            ),
            "{case}"
        );
        offered.sort_by_key(|(field, _, _)| channel_of(*field));
        // each offer is on the way in the Fade in of 1 s, as far as the same time
        let fade_in = offered[0].2.fade_in;
        assert_eq!(fade_in.time, Duration::from_secs(1), "{case}");
        let fade = |from, to_below| Fade {
            from,
            to_below,
            fade_in,
            fade_out: None,
        };
        // the cue: each field from the output at the press when the play won its channel, else
        // from the value below. Each other channel that the play won goes to the value below,
        // a pair once: no field of a light that no press controlled, and no fine channel.
        let mut expected: Vec<(Field, u16, Fade)> = held[to]
            .iter()
            .map(|(field, word)| {
                let from = offers
                    .iter()
                    .find(|(each, _)| each == field)
                    .map_or(FadeStart::Below, |(_, word)| {
                        FadeStart::Output(at_press(*field, *word))
                    });
                (*field, *word, fade(from, false))
            })
            .collect();
        expected.extend(
            offers
                .iter()
                .filter(|(field, _)| !held[to].iter().any(|(each, _)| each == field))
                .map(|(field, word)| {
                    let word = at_press(*field, *word);
                    (*field, word, fade(FadeStart::Output(word), true))
                }),
        );
        expected.sort_by_key(|(field, _, _)| channel_of(*field));
        assert_eq!(offered, expected, "{case}");
    }
}

/// 3 pixels of a strip, fixtures 1 to 3, with group 1 of fixtures 1 and 2 and group 2 with no fixture.
fn three() -> Patch {
    let pixel = |address| PatchCommand::PatchStrip {
        name: Text::new(&format!("strip {address}")).unwrap(),
        pixels: Pixels::try_from(1).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address,
        },
    };
    let group = |name, fixtures: &[u16]| {
        let members: Vec<Member> = (fixtures.iter())
            .map(|&fixture| Member::Fixture { fixture })
            .collect();
        PatchCommand::SetGroup {
            name: Text::new(name).unwrap(),
            members: Members::new(&members),
        }
    };
    let commands = [
        pixel(1),
        pixel(4),
        pixel(7),
        group("Front", &[1, 2]),
        group("Empty", &[]),
    ];
    (commands.into_iter()).fold(empty(), |patch, command| {
        patch.update(command, &[]).unwrap().0.unwrap()
    })
}

/// The lines of a cue with values on groups and on fixtures, before and after values go out of it or come into
/// it, and the intensity and the colour that the cue gives each of the 3 lights.
#[test]
fn the_contents_of_a_cue_are_its_lines_and_each_removal_leaves_the_other_values() {
    let patch = three();
    let (f, g) = (
        |id: u32| json!({"kind": "Fixture", "id": id}),
        |id: u32| json!({"kind": "Group", "id": id}),
    );
    let rgb = |red: u8, green: u8, blue: u8| json!({"red": red, "green": green, "blue": blue});
    let (red, green, blue) = (rgb(100, 0, 0), rgb(0, 100, 0), rgb(0, 0, 100));
    let own = json!({"Own": {"layers": [], "drives": ["Colour"], "white": "Rgb"}});
    let cue = json!({
        "stack": {"New": 1},
        "values": {
            "rows": [
                {"on": [f(1), f(2), f(3)], "what": {"Amount": {"of": "Intensity", "at": 100}}},
                {"on": [g(2)], "what": {"Amount": {"of": "Intensity", "at": 40}}},
                {"on": [g(1)], "what": {"Colour": red}},
                {"on": [f(3)], "what": {"Raw": {"channel": 2, "value": 200}}},
                {"on": [f(3)], "what": {"Colour": blue}},
            ],
            "fx": [{"key": 1, "on": [g(1)], "fx": own}, {"key": 2, "on": [f(3)], "fx": "Off"}],
        },
    });
    let put = [
        json!({"Put": {"new": 1, "is": {"Stack": {}}}}),
        json!({"Put": {"new": 2, "is": {"Cue": cue}}}),
    ];
    let edits = |of: &[serde_json::Value]| -> Vec<show::Edit> {
        let read = |edit: &serde_json::Value| serde_json::from_value(edit.clone()).unwrap();
        of.iter().map(read).collect()
    };
    let (before, _) = Show::new().changed(&edits(&put), &patch).unwrap();

    let at = json!({"kind": "Cue", "id": 1});
    let take = |on: &[serde_json::Value], kinds: &[&str]| json!({"Do": {"TakeOut": {"from": at, "on": on, "kinds": kinds}}});
    let give = |on: serde_json::Value, colour: &serde_json::Value| {
        let row = json!({"on": [on], "what": {"Colour": colour}});
        json!({"Do": {"Give": {"to": at, "values": {"rows": [row]}}}})
    };
    let line = |kind: &str, on: &[serde_json::Value], fixtures: u32, is: serde_json::Value| json!({"kind": kind, "on": on, "fixtures": fixtures, "is": is});
    let value = |what: serde_json::Value| json!({"Value": {"what": what}});
    let colour = |name: &str, of: &serde_json::Value| json!({"Value": {"what": {"Colour": of}, "colour": name}});
    let level = |at: u8| value(json!({"Amount": {"of": "Intensity", "at": at}}));
    let raw = value(json!({"Raw": {"channel": 2, "value": 200}}));
    let drives = |key: u32, fx: &serde_json::Value| json!({"Fx": {"key": key, "fx": fx}});
    let off = json!("Off");

    let full = |on: &[serde_json::Value], fixtures| line("Intensity", on, fixtures, level(100));
    let empty = line("Intensity", &[g(2)], 0, level(40));
    let reds =
        |on: &[serde_json::Value], fixtures| line("Colour", on, fixtures, colour("Red", &red));
    let third = line("Colour", &[f(3)], 1, colour("Blue", &blue));
    let chase = |on: &[serde_json::Value], fixtures| line("Colour", on, fixtures, drives(1, &own));
    let channel = line("Beam", &[f(3)], 1, raw);
    let stop = line("StopFx", &[f(3)], 1, drives(2, &off));
    let (r, g1, b) = ([100, 0, 0], [0, 100, 0], [0, 0, 100]);

    let cases = [
        (
            "as it is",
            vec![],
            vec![
                empty.clone(),
                full(&[g(0)], 3),
                reds(&[g(1)], 2),
                third.clone(),
                chase(&[g(1)], 2),
                channel.clone(),
                stop.clone(),
            ],
            [
                (Some(100), Some(r)),
                (Some(100), Some(r)),
                (Some(100), Some(b)),
            ],
        ),
        (
            "the colour of 1 fixture of a group",
            vec![take(&[f(1)], &["Colour"])],
            vec![
                empty.clone(),
                full(&[g(0)], 3),
                reds(&[f(2)], 1),
                third.clone(),
                chase(&[f(2)], 1),
                channel.clone(),
                stop.clone(),
            ],
            [
                (Some(100), None),
                (Some(100), Some(r)),
                (Some(100), Some(b)),
            ],
        ),
        (
            "only the values of the colour of a group",
            vec![json!(
                {"Do": {"TakeOut": {"from": at, "on": [g(1)], "kinds": ["Colour"], "values_only": true}}}
            )],
            vec![
                empty.clone(),
                full(&[g(0)], 3),
                third.clone(),
                chase(&[g(1)], 2),
                channel.clone(),
                stop.clone(),
            ],
            [(Some(100), None), (Some(100), None), (Some(100), Some(b))],
        ),
        (
            "1 value of a group only",
            vec![json!(
                {"Do": {"TakeOut": {"from": at, "on": [g(1)], "kinds": [], "of": ["Intensity"]}}}
            )],
            vec![
                empty.clone(),
                full(&[f(3)], 1),
                reds(&[g(1)], 2),
                third.clone(),
                chase(&[g(1)], 2),
                channel.clone(),
                stop.clone(),
            ],
            [(None, Some(r)), (None, Some(r)), (Some(100), Some(b))],
        ),
        (
            "all of a group",
            vec![take(&[g(1)], &[])],
            vec![
                empty.clone(),
                full(&[f(3)], 1),
                third.clone(),
                channel.clone(),
                stop.clone(),
            ],
            [(None, None), (None, None), (Some(100), Some(b))],
        ),
        (
            "2 removals in 1 change, then the group with no fixture",
            vec![
                take(&[f(1)], &["Intensity"]),
                take(&[g(1)], &["Colour"]),
                take(&[g(2)], &["Intensity"]),
            ],
            vec![
                full(&[f(2), f(3)], 2),
                third.clone(),
                channel.clone(),
                stop.clone(),
            ],
            [(None, None), (Some(100), None), (Some(100), Some(b))],
        ),
        ("all", vec![take(&[], &[])], vec![], [(None, None); 3]),
        (
            "a new colour, also over a channel value",
            vec![give(g(1), &green), give(f(3), &green)],
            vec![
                empty.clone(),
                full(&[g(0)], 3),
                line("Colour", &[g(0)], 3, colour("Green", &green)),
                stop.clone(),
            ],
            [(Some(100), Some(g1)); 3],
        ),
    ];
    for (name, deeds, lines, gives) in cases {
        let (after, _) = before.changed(&edits(&deeds), &patch).unwrap();
        let cue = after.things().cue(1).expect(name);
        let shown = rig::contents::contents(after.things(), &cue.values, &patch);
        assert_eq!(serde_json::to_value(shown).unwrap(), json!(lines), "{name}");
        let values = patch.cue_values(after.light_of(1)).unwrap();
        let lit: Vec<_> = (1..=3)
            .map(|light| {
                let own = values.get(&light).copied().unwrap_or_default();
                let part = |of: Real| of.units() as u8;
                let colour = |of: CueColour| [part(of.red), part(of.green), part(of.blue)];
                (own.intensity.map(part), own.colour.map(colour))
            })
            .collect();
        assert_eq!(lit, gives, "{name}");
    }
}
