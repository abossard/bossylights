//! The saved look graph through the public API of the crate.

use engine_core::*;
use looks::{CueMove, Looks, Plan, WORK_LIMIT, play_work};
use rig::{Patch, Whole};
use std::num::NonZeroU16;
use std::sync::Arc;
use std::time::Duration;

fn empty() -> Patch {
    Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(32).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    )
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

fn wave(
    look: u16,
    target: engine_core::WaveTarget,
    period: u8,
    palette: engine_core::Palette,
) -> SavedLook {
    SavedLook {
        look,
        name: Text::new("wave").unwrap(),
        definition: Definition::Pattern(engine_core::Pattern::Wave {
            target,
            period: Period::new(period).unwrap(),
            palette,
        }),
    }
}

#[test]
fn wave_checks_every_target_even_with_a_single_swatch() {
    use engine_core::{Member, Members, Palette, Property, Rgb, Swatches, WaveTarget};
    let definition = br##"<FixtureDefinition><Manufacturer>Desk</Manufacturer><Model>Wash</Model><Type>Other</Type>
        <Channel Name="Wheel"><Group Byte="0">Colour</Group><Capability Min="0" Max="255" Preset="ColorMacro" Res1="#ff0000">Red</Capability></Channel>
        <Channel Name="Dimmer" Preset="IntensityDimmer"/>
        <Mode Name="Wheel"><Channel Number="0">Wheel</Channel></Mode>
        <Mode Name="Dimmer"><Channel Number="0">Dimmer</Channel></Mode>
        </FixtureDefinition>"##;
    let fixture = fixture_library::parse("desk.qxf", definition).unwrap();
    let name = Text::new("wash").unwrap();
    let palette = Palette::Inline(
        Swatches::new(&[Rgb {
            red: 65535,
            green: 0,
            blue: 0,
        }])
        .unwrap(),
    );
    for mode in ["Wheel", "Dimmer"] {
        let with_wash = patch()
            .update(
                PatchCommand::Patch {
                    name,
                    maker: Text::new("Desk").unwrap(),
                    model: Text::new("Wash").unwrap(),
                    mode: Text::new(mode).unwrap(),
                    at: ChannelNumbers {
                        universe: 1,
                        address: 44,
                    },
                },
                core::slice::from_ref(&fixture),
            )
            .unwrap()
            .0
            .unwrap();
        let combined = with_wash
            .update(
                PatchCommand::SetGroup {
                    name,
                    members: Members::new(&[
                        Member::Light { light: 1 },
                        Member::Fixture { fixture: 2 },
                    ])
                    .unwrap(),
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap();
        for (target, reason) in [
            (WaveTarget::Matrix { fixture: 2 }, Refusal::NoMatrix),
            (
                WaveTarget::Group { group: name },
                Refusal::Unsupported {
                    light: 4,
                    property: Property::Colour,
                },
            ),
        ] {
            assert_eq!(
                Looks::new().put(wave(8, target, 4, palette), &combined),
                Err(reason),
                "{mode}"
            );
        }
    }
}

/// Cue stack 1 with two cues, and cue stack 2 with its own Cue 1 and a Cue 2 that refers to
/// cue stack 1, in the Order `order` and the timing `timing` of cue stack 1.
fn stacks(order: ChaseOrder, timing: StackTiming) -> Looks {
    let percent = Real::of(u16::MAX, 100).unwrap();
    let cue = |colour: CueColour| {
        Cue::new(&[CueEntry {
            light: 1,
            count: 3,
            values: CueValues {
                colour: Some(colour),
                ..CueValues::default()
            },
        }])
        .unwrap()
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
    let saved = |look, cue| SavedLook {
        look,
        name: Text::new("stack").unwrap(),
        definition: Definition::Cue(cue),
    };
    let patch = patch();
    Looks::new()
        .put(saved(1, red), &patch)
        .unwrap()
        .record_cue(1, blue, &patch)
        .unwrap()
        .put(saved(2, blue), &patch)
        .unwrap()
        .refer(2, 1, &patch)
        .unwrap()
        .with_chase_order(1, order, &patch)
        .unwrap()
        .with_timing(1, timing, &patch)
        .unwrap()
}

#[test]
fn start_on_audio_beats_and_the_bpm_range_are_as_the_operator_set_them() {
    let patch = patch();
    assert!(!Looks::new().start_on_audio(), "a new desk");
    assert_eq!(
        Looks::new().bpm_range(),
        BpmRange::From72To144,
        "a new desk"
    );
    for (on, range) in [
        (false, BpmRange::From72To144),
        (true, BpmRange::From100To200),
    ] {
        let looks = Looks::new().with_start_on_audio(on).with_bpm_range(range);
        assert_eq!(looks.start_on_audio(), on, "set to {on}");
        assert_eq!(looks.bpm_range(), range, "set to {range:?}");
        let restored = Looks::restore(
            looks.all(),
            looks.rules(),
            [],
            [],
            looks.execute_pages(),
            [],
            [],
            [],
            [],
            [],
            [],
            looks.default_fade_out(),
            looks.tempo(),
            looks.tempo_source(),
            looks.beat_offset(),
            looks.start_on_audio(),
            looks.layouts(),
            &patch,
        )
        .unwrap();
        assert_eq!(restored.start_on_audio(), on, "restored with {on}");
    }
}

#[test]
fn a_note_does_not_compile_the_plans_again() {
    let looks = stacks(ChaseOrder::OneTime, StackTiming::Chase);
    let verse = Text::new("Verse").unwrap();
    // A cue with its own values, in the cue stack that is referred to, in the cue stack that
    // refers to it, and the cue that refers.
    for at in [(1, 1), (1, 2), (2, 1), (2, 2)] {
        let next = looks.note(at, verse).unwrap();
        assert_ne!(next.all(), looks.all(), "{at:?}");
        for look in [1, 2] {
            assert!(
                Arc::ptr_eq(&looks.plan(look).unwrap(), &next.plan(look).unwrap()),
                "{at:?} {look}"
            );
        }
        assert_eq!(looks.replaced_bytes(&next), 0, "{at:?}");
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
        let looks = stacks(order, timing);
        let kept = |next: &Looks| {
            [1, 2]
                .into_iter()
                .all(|look| Arc::ptr_eq(&looks.plan(look).unwrap(), &next.plan(look).unwrap()))
        };
        if order == ChaseOrder::OneTime {
            // The plan compiles against the patch: a patch with no light refuses it.
            assert_eq!(
                looks.with_fade_out(1, seconds, &none).err(),
                Some(Refusal::NoSuchLight),
                "{case}"
            );
            let next = looks.with_fade_out(1, seconds, &patch).unwrap();
            assert_eq!(next.fade_out(1), seconds, "{case}");
            // Only a play that stops by itself holds the Fade out.
            if timing == StackTiming::Chase {
                assert!(!Arc::ptr_eq(
                    &looks.plan(1).unwrap(),
                    &next.plan(1).unwrap()
                ));
                assert!(looks.replaced_bytes(&next) > 0, "{case}");
                assert_eq!(
                    next.plan(1)
                        .unwrap()
                        .ended(&CueSteps::default(), Duration::MAX),
                    Some(seconds.duration()),
                    "{case}"
                );
            } else {
                assert!(kept(&next), "{case}");
                assert_eq!(looks.replaced_bytes(&next), 0, "{case}");
            }
        } else {
            // The plans do not compile: the patch with no light does not refuse it.
            let next = looks.with_fade_out(1, seconds, &none).unwrap();
            assert_eq!(next.fade_out(1), seconds, "{case}");
            assert!(kept(&next), "{case}");
            assert_eq!(looks.replaced_bytes(&next), 0, "{case}");
        }
    }
}

/// A patch with `universes` universes, one strip of `pixels` pixels in each, from address 1.
fn strips(universes: u16, pixels: u16) -> Patch {
    let lights = Lights::new(universes * pixels).unwrap();
    (1..=universes).fold(
        Patch::new(
            Universes::new(universes).unwrap(),
            lights,
            Whole(|_| NonZeroU16::MIN),
        ),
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
fn red(light: u16, count: u16, word: u16) -> CueEntry {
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

fn cue_stack(look: u16, entries: &[CueEntry]) -> SavedLook {
    SavedLook {
        look,
        name: Text::new("stack").unwrap(),
        definition: Definition::Cue(Cue::new(entries).unwrap()),
    }
}

/// The bytes that a plan holds for the cue stack 2 when it has `refers` cues that refer to cue
/// stack 1, and for each count, whether the plan uses cue stack 1. Cue stack 1 has `colours`
/// lights, each in its own colour, so its words do not merge to one.
fn bytes_with_references(
    (colours, refers): (u16, usize),
    timing: StackTiming,
    patch: &Patch,
) -> (usize, Vec<(usize, bool)>) {
    let each: Vec<CueEntry> = (1..=colours).map(|n| red(n, 1, 1000 * n)).collect();
    let mut looks = Looks::new()
        .put(cue_stack(1, &each), patch)
        .unwrap()
        .put(cue_stack(2, &[red(colours + 1, 1, 1000)]), patch)
        .unwrap()
        .with_timing(2, timing, patch)
        .unwrap();
    let child = looks.plan(1).unwrap().bytes();
    let mut plans = vec![];
    for each in 0..=refers {
        let plan = looks.plan(2).unwrap();
        plans.push((plan.bytes(), plan.uses(1)));
        if each < refers {
            looks = looks.refer(2, 1, patch).unwrap();
        }
    }
    (child, plans)
}

#[test]
fn a_cue_that_refers_shares_the_plan_of_the_cue_stack_and_does_not_copy_it() {
    let patch = strips(1, 64);
    for timing in [StackTiming::Chase, StackTiming::Cue] {
        let mut later = vec![];
        for colours in [1, 60] {
            let (child, plans) = bytes_with_references((colours, 3), timing, &patch);
            let case = format!("{timing:?} {colours} lights");
            let steps: Vec<usize> = plans.windows(2).map(|pair| pair[1].0 - pair[0].0).collect();
            // the first cue that refers brings cue stack 1 into the plan, once: no more than its
            // own plan. Each next cue that refers adds only its own step.
            assert!(steps[0] > steps[1], "{case}: {steps:?}");
            assert!(steps[0] - steps[1] <= child, "{case}: {steps:?} {child}");
            assert_eq!(steps[1], steps[2], "{case}: {steps:?}");
            // only the plan with a cue that refers uses cue stack 1
            let uses: Vec<bool> = plans.iter().map(|plan| plan.1).collect();
            assert_eq!(uses, [false, true, true, true], "{case}");
            later.push((child, steps[1]));
        }
        // 60 lights have more words than 1 light, and a cue that refers adds the same bytes
        assert!(later[1].0 > later[0].0, "{timing:?}");
        assert_eq!(
            later[0].1, later[1].1,
            "{timing:?}: a copy of the words adds more bytes"
        );
    }
}

#[test]
fn many_cues_that_refer_to_one_cue_stack_do_not_multiply_its_work() {
    let (lights, patch) = (320, strips(2, 160));
    // so many cues that each would need its own copy of the 320 lights in a play that
    // has the work limit
    let many = WORK_LIMIT / play_work(lights.into()) + 1;
    let wide = [red(1, lights, 65535)];
    let base = Looks::new()
        .put(cue_stack(1, &wide), &patch)
        .unwrap()
        .put(cue_stack(2, &[red(1, 1, 65535)]), &patch)
        .unwrap()
        .with_timing(2, StackTiming::Cue, &patch)
        .unwrap();
    let mut refers = base.clone();
    let mut each = vec![];
    for at in 1..=many {
        refers = refers
            .refer(2, 1, &patch)
            .unwrap_or_else(|reason| panic!("cue {at} that refers: {reason:?}"));
        let plan = refers.plan(2).unwrap();
        each.push((plan.work(), plan.bytes()));
    }
    // a cue that refers adds no work, and the bytes of its step
    assert!(each.iter().all(|(work, _)| *work == each[0].0), "{each:?}");
    let steps: Vec<usize> = each.windows(2).map(|pair| pair[1].1 - pair[0].1).collect();
    assert!(steps.iter().all(|step| *step == steps[0]), "{steps:?}");
    // cues with their own lights count each, so the limit stays
    let own = (1..=many).try_fold(base, |looks, _| {
        looks.record_cue(2, Cue::new(&wide).unwrap(), &patch)
    });
    assert_eq!(own.err(), Some(Refusal::WorkLimit));
}

#[test]
fn cue_stacks_that_refer_twice_to_the_cue_stack_before_stay_linear() {
    let (lights, patch) = (320, strips(2, 160));
    let mut looks = Looks::new()
        .put(cue_stack(1, &[red(1, lights, 65535)]), &patch)
        .unwrap()
        .with_timing(1, StackTiming::Cue, &patch)
        .unwrap();
    // cue stack 8 has 2^7 ways to the lights of cue stack 1
    let mut sizes = vec![(
        1,
        looks.plan(1).unwrap().work(),
        looks.plan(1).unwrap().bytes(),
    )];
    for look in 2..=8 {
        looks = looks
            .put(cue_stack(look, &[red(1, 1, 65535)]), &patch)
            .unwrap()
            .with_timing(look, StackTiming::Cue, &patch)
            .unwrap()
            .refer(look, look - 1, &patch)
            .unwrap()
            .refer(look, look - 1, &patch)
            .unwrap();
        let plan = looks.plan(look).unwrap();
        assert!(plan.uses(1), "cue stack {look}");
        assert!(plan.bindings_match(&patch), "cue stack {look}");
        sizes.push((look, plan.work(), plan.bytes()));
    }
    // each cue stack more adds the same work and the same bytes
    for index in [1, 2] {
        let steps: Vec<usize> = sizes
            .windows(2)
            .map(|pair| {
                let (before, after) = (pair[0], pair[1]);
                if index == 1 {
                    after.1 - before.1
                } else {
                    after.2 - before.2
                }
            })
            .collect();
        assert!(
            steps.iter().all(|step| *step == steps[0]),
            "{index}: {steps:?}"
        );
    }
    assert!(!looks.plan(1).unwrap().uses(8));
}

/// A play keeps the place of 8 cue stacks at a change of their Speed (CELL-SPEED). Cue 1 of the
/// cue stack 1 refers to the cue stack 2. Its Cue 2 refers to the cue stack 3, which refers to the
/// cue stack 4, and so on to the cue stack 9: 8 cue stacks show then, one inside the other. Each
/// gets the Speed Half. There is no room for all 9: the cue stack 2, which does not show, gives way.
/// The cue stack 1 changed first, but it shows, so the light stays at each change.
#[test]
fn a_cue_stack_that_does_not_show_gives_its_place_first() {
    let patch = patch();
    let refers = |look, to| SavedLook {
        look,
        name: Text::new("refers").unwrap(),
        definition: Definition::Cue(Cue::refers(to)),
    };
    let (waiting, first, second) = (red(1, 1, 300), red(1, 1, 100), red(1, 1, 200));
    let mut looks = Looks::new()
        .put(cue_stack(2, &[waiting]), &patch)
        .unwrap()
        .put(cue_stack(9, &[first]), &patch)
        .unwrap()
        .record_cue(9, Cue::new(&[second]).unwrap(), &patch)
        .unwrap()
        .record_cue(9, Cue::new(&[red(1, 1, 400)]).unwrap(), &patch)
        .unwrap();
    for look in (3..9).rev() {
        looks = looks.put(refers(look, look + 1), &patch).unwrap();
    }
    looks = looks
        .put(refers(1, 2), &patch)
        .unwrap()
        .refer(1, 3, &patch)
        .unwrap();
    // The Hold in seconds. Cue 1 of the cue stack 1 ends 14 s after the start, as its Speed changes
    // after 2 s, and then the cue stacks 3 to 9 start. Cue 1 and Cue 2 of the cue stack 9 have 0.75 s
    // each, and its Speed changes in the middle of Cue 2.
    let quarters = |quarters: u16| Real::of(u16::MAX / 400 * quarters, 100).unwrap();
    let holds = (2..9).map(|look| (look, 1, quarters(400)));
    let holds = holds.chain([
        (1, 1, quarters(32)),
        (1, 2, quarters(400)),
        (9, 1, quarters(3)),
        (9, 2, quarters(3)),
        (9, 3, quarters(400)),
    ]);
    for (look, cue, hold) in holds {
        looks = looks.hold((look, cue), hold, &patch).unwrap();
    }
    for look in 1..=9 {
        looks = looks.with_timing(look, StackTiming::Chase, &patch).unwrap();
    }
    let mut table = patch.prepare();
    let (_, targets, scratch) = table.parts();
    let mut shown = |plan: &Plan, steps: CueSteps, since: Duration| {
        let mut words = vec![];
        plan.offer(
            (Elapsed::from(0), Use::default()),
            (since, true),
            (steps, &AtPress::NONE, &mut [ChannelSet::NONE; 1]),
            (targets, &mut *scratch),
            |field, word, _| words.push((field, word)),
        );
        words
    };
    let light = |entry| {
        let mut words = vec![];
        (patch.bind_cue(&Cue::new(&[entry]).unwrap()).unwrap())
            .offer(targets, |field, word| words.push((field, word)));
        words
    };
    let (waiting, second) = (light(waiting), light(second));
    let mut steps = CueSteps::default();
    let changes = [(1, 2, &waiting), (2, 3, &waiting)];
    for (look, at, light) in changes
        .into_iter()
        .chain((3..=9).map(|look| (look, 15, &second)))
    {
        let next = looks.with_speed(look, Speed::Half, &patch).unwrap();
        let (plan, half) = (looks.plan(1).unwrap(), next.plan(1).unwrap());
        let since = Duration::from_secs(at);
        assert_eq!(
            &shown(&plan, steps, since),
            light,
            "before the change of {look}"
        );
        let moment = Some((since.into(), since.into()));
        (steps, _) = plan.steps_after(CueMove::in_place(look), &half, steps, moment);
        assert_eq!(
            &shown(&half, steps, since),
            light,
            "after the change of {look}"
        );
        looks = next;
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
    let patch = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(8).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    )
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
    let mut looks = Looks::new()
        .put(cue_stack(1, &cues[0]), &patch)
        .unwrap()
        .record_cue(1, Cue::new(&cues[1]).unwrap(), &patch)
        .unwrap()
        .record_cue(1, Cue::new(&cues[2]).unwrap(), &patch)
        .unwrap()
        .with_timing(1, StackTiming::Cue, &patch)
        .unwrap();
    for cue in 1..=3 {
        looks = looks.fade_in((1, cue), second, &patch).unwrap();
    }
    let plan = looks.plan(1).unwrap();
    let mut table = patch.prepare();
    let (patched, targets, scratch) = table.parts();
    // the words of each cue on its fields, and of light 4, which no cue holds
    let words = |entries: &[CueEntry]| {
        let mut words = vec![];
        patch
            .bind_cue(&Cue::new(entries).unwrap())
            .unwrap()
            .offer(targets, |field, word| words.push((field, word)));
        words
    };
    let held: Vec<_> = cues.iter().map(|entries| words(entries)).collect();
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
        let mut pressed = Box::new(Channels::NEW);
        pressed.configure(&[], patched.0);
        let mut grabs = Box::new(Grabs::NONE);
        let (mut raw, mut holds) = ([Levels::ZERO; 1], [ChannelSet::NONE; 1]);
        let start = EngineCommand::Start {
            play: PlayId::new(0, 1).unwrap(),
            look: 1,
            priority: PriorityLevel::Normal,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        };
        let state = update(
            State::new(Priority::RealTime),
            &mut raw,
            &mut holds,
            &mut grabs,
            start,
        );
        // the play shows the cue before, with no Fade in, and it wins the channels of light 4
        let mut unclaimed = [ChannelSet::NONE; 1];
        let mut shown = vec![];
        let showing = CueStep {
            cue: u16::try_from(before).unwrap(),
            at: None,
        };
        plan.offer(
            (Elapsed::from(0), Use::default()),
            (Duration::ZERO, true),
            (showing, &AtPress::NONE, &mut unclaimed),
            (targets, &mut *scratch),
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
            (&raw, &holds),
            patched,
            &mut pressed,
            |offer| {
                for (field, word) in &offers {
                    offer.play(0, *field, *word, none);
                }
            },
        );
        let mut at = AtPress::NONE;
        at.take(0, &pressed, pressed.values());
        // 500 ms after the press, in the Fade in of the cue
        let step = CueStep {
            cue: u16::try_from(to).unwrap(),
            at: Some(Duration::ZERO),
        };
        let mut unclaimed = [ChannelSet::NONE; 1];
        let mut offered = vec![];
        assert!(
            plan.offer(
                (Elapsed::from(0), Use::default()),
                (Duration::from_millis(500), false),
                (step, &at, &mut unclaimed),
                (targets, &mut *scratch),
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
