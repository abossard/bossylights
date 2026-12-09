//! The saved look graph through the public API of the crate.

use engine_core::*;
use looks::{Looks, Plan, WORK_LIMIT, play_work};
use rig::{Patch, Whole};
use std::collections::BTreeMap;
use std::num::NonZeroU16;

fn patch() -> Patch {
    let empty = Patch::new(
        Universes::new(1).unwrap(),
        Lights::new(32).unwrap(),
        Whole(|_| NonZeroU16::MIN),
    );
    empty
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

/// What `plan` offers at `at` under `usage` on `patch`, through its field table:
/// each light that has a word (counted from 1) and its words in field order.
fn offered(
    plan: &Plan,
    patch: &Patch,
    at: u64,
    usage: Use,
) -> Vec<(u16, Vec<Option<u16>>)> {
    use engine_core::Field;
    let coarse = |field: Field| match field {
        Field::Byte(at) => at,
        Field::Word(pair) => pair.coarse,
    };
    let mut table = patch.prepare();
    let mut got = BTreeMap::new();
    let (targets, scratch) = table.split();
    let any = plan.offer((at.into(), usage), (targets, scratch), |field, word| {
        got.insert(coarse(field), word);
    });
    assert_eq!(any, !got.is_empty(), "offered anything");
    (0..32)
        .filter_map(|light| {
            let (fields, _) = table.targets().of(light);
            let words: Vec<_> = fields
                .iter()
                .map(|f| got.get(&coarse(*f)).copied())
                .collect();
            words
                .iter()
                .any(Option::is_some)
                .then_some((light + 1, words))
        })
        .collect()
}

/// The step of a leaf look: fixture 1 dark.
const REST: Step = Step {
    target: Target::Fixture { fixture: 1 },
    values: Light::DARK,
};

fn step_look(look: u16, step: Step) -> SavedLook {
    SavedLook {
        look,
        name: Text::new("rest").unwrap(),
        definition: Definition::Step(step.into()),
    }
}

fn leaf(look: u16) -> SavedLook {
    step_look(look, REST)
}

fn item(look: u16) -> SequenceItem {
    SequenceItem {
        look,
        width: Width::new(16).unwrap(),
        transition: Percent::LEAST,
        usage: Use::default(),
    }
}

fn sequence(look: u16, items: &[SequenceItem]) -> SavedLook {
    SavedLook {
        look,
        name: Text::new("sequence").unwrap(),
        definition: Definition::Sequence(Sequence::new(items).unwrap()),
    }
}

#[test]
fn an_invalid_edit_is_refused_as_a_whole() {
    let patch = patch();
    let looks = Looks::new().put(leaf(1), &patch).unwrap();
    let looks = looks.put(sequence(2, &[item(1)]), &patch).unwrap();
    let looks = looks.put(sequence(3, &[item(2); 64]), &patch).unwrap();
    let looks = looks.put(sequence(4, &[item(3); 64]), &patch).unwrap();
    for (name, invalid, reason) in [
        (
            "cycle through a parent",
            sequence(2, &[item(4)]),
            Refusal::LookCycle,
        ),
        (
            "step to sequence",
            sequence(1, &[item(2)]),
            Refusal::WrongLookKind,
        ),
        ("sequence to step", leaf(2), Refusal::WrongLookKind),
        ("absent child", sequence(2, &[item(9)]), Refusal::NoSuchLook),
        (
            "reverse expansion past limit",
            sequence(2, &[item(1); 64]),
            Refusal::WorkLimit,
        ),
    ] {
        let before = looks.clone();
        assert_eq!(looks.put(invalid, &patch), Err(reason), "{name}");
        assert_eq!(before, looks, "{name}");
    }
    assert_eq!(looks.remove(1), Err(Refusal::LookInUse { look: 2 }));
}

#[test]
fn compiled_spread_uses_each_looks_own_order_and_skips_repeated_lights() {
    use engine_core::{Member, Members, Rgb};
    const BEAT: u64 = 1 << 32;
    let group = Text::new("front").unwrap();
    let spread = Use {
        spread: Percent::MOST,
        ..Use::default()
    };
    for (members, sequence_phase, step_entry) in [
        ([3, 1, 3, 2], [22, 22, 11], [11, 11, 22]),
        ([1, 2, 2, 3], [11, 22, 22], [22, 11, 11]),
    ] {
        let patch = patch()
            .update(
                PatchCommand::SetGroup {
                    name: group,
                    members: Members::new(&members.map(|light| Member::Light { light }))
                        .unwrap(),
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap();
        let mut looks = Looks::new();
        for (id, value, target) in [
            (1, 11, Target::Group { group }),
            (2, 22, Target::Group { group }),
            (3, 11, Target::Fixture { fixture: 1 }),
        ] {
            let mut step = REST;
            step.target = target;
            step.values.colour = Some(Rgb {
                red: value,
                ..Rgb::BLACK
            });
            looks = looks.put(step_look(id, step), &patch).unwrap();
        }
        let delayed = SequenceItem {
            usage: spread,
            ..item(2)
        };
        for (items, at, usage, expected) in [
            ([item(1), item(2)], BEAT / 2, spread, sequence_phase),
            // The fixture gives the parent order 1, 2, 3. A quarter into the
            // group step, only its first distinct light should have entered.
            (
                [item(3), delayed],
                BEAT + BEAT / 4,
                Use::default(),
                step_entry,
            ),
        ] {
            let looks = looks.put(sequence(4, &items), &patch).unwrap();
            let plan = looks.plan(4).unwrap();
            // each light's red word
            let red: Vec<_> = offered(&plan, &patch, at, usage)
                .into_iter()
                .map(|(_, words)| words[0])
                .collect();
            assert_eq!(red, expected.map(Some), "members {members:?} at {at}");
        }
    }
}

#[test]
fn a_shared_subgraph_cannot_hide_a_path_past_eight_looks() {
    let patch = patch();
    let mut looks = Looks::new().put(leaf(1), &patch).unwrap();
    for id in 2..=8 {
        looks = looks.put(sequence(id, &[item(id - 1)]), &patch).unwrap();
    }
    for children in [[item(2), item(8)], [item(8), item(2)]] {
        assert_eq!(
            looks.put(sequence(9, &children), &patch),
            Err(Refusal::WorkLimit)
        );
    }
}


#[test]
fn an_item_books_its_outgoing_child_only_when_it_can_show_it() {
    let patch = patch();
    // look 1 a step, look 3 a sequence of it
    let looks = Looks::new()
        .put(leaf(1), &patch)
        .unwrap()
        .put(sequence(3, &[item(1)]), &patch)
        .unwrap();
    let half = Percent::new(50).unwrap();
    // sequence 4: a plain item of step 1, then `second`. Its work with `second`
    // used plain is the baseline.
    let work = |second: SequenceItem| {
        let looks = looks.put(sequence(4, &[item(1), second]), &patch).unwrap();
        looks.plan(4).unwrap().work()
    };
    // (case, second item, it shows its outgoing child): docs/history/looks-slice-3.md,
    // a transition blends from the outgoing child, a spread step shows it before its
    // delayed entry, a spread sequence only offsets its phase
    for (case, second, shows_outgoing) in [
        (
            "a transition into a step",
            SequenceItem {
                transition: half,
                ..item(1)
            },
            true,
        ),
        (
            "a spread step",
            SequenceItem {
                usage: Use {
                    spread: half,
                    ..Use::default()
                },
                ..item(1)
            },
            true,
        ),
        (
            "a transition into a sequence",
            SequenceItem {
                transition: half,
                ..item(3)
            },
            true,
        ),
        (
            "a spread sequence",
            SequenceItem {
                usage: Use {
                    spread: half,
                    ..Use::default()
                },
                ..item(3)
            },
            false,
        ),
    ] {
        let plain = work(item(second.look));
        assert_eq!(work(second) > plain, shows_outgoing, "{case}");
    }
}

/// Words of red, green and blue as a colour.
fn rgb(words: &[Option<u16>]) -> Option<engine_core::Rgb> {
    Some(engine_core::Rgb {
        red: (*words.first()?)?,
        green: (*words.get(1)?)?,
        blue: (*words.get(2)?)?,
    })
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
fn wave_rebinds_group_order_and_every_palette_reference_in_one_revision() {
    use engine_core::{AuthoredStep, Member, Members, Palette, Rgb, Swatches, WaveTarget};

    const BEAT: u64 = 1 << 32;
    let row = Text::new("row").unwrap();
    let group = WaveTarget::Group { group: row };
    let grouped = |patch: &Patch, order: [u16; 3]| {
        patch
            .update(
                PatchCommand::SetGroup {
                    name: row,
                    members: Members::new(&order.map(|light| Member::Light { light })).unwrap(),
                },
                &[],
            )
            .unwrap()
            .0
            .unwrap()
    };
    let original = grouped(&patch(), [3, 1, 3]);
    let reversed = grouped(&original, [1, 3, 1]);
    let colour = |red| Rgb {
        red,
        green: 0,
        blue: 0,
    };
    let palette = |swatches: &[u16]| {
        let mut saved = leaf(1);
        saved.definition = Definition::Step(AuthoredStep {
            swatches: Swatches::new(&swatches.iter().copied().map(colour).collect::<Vec<_>>())
                .unwrap(),
            ..AuthoredStep::from(REST)
        });
        saved
    };
    let spread = Use {
        spread: Percent::MOST,
        ..Use::default()
    };
    let looks = Looks::new()
        .put(palette(&[0, 65535]), &original)
        .unwrap()
        .put(wave(2, group, 2, Palette::Step { look: 1 }), &original)
        .unwrap()
        .put(
            sequence(
                3,
                &[SequenceItem {
                    usage: spread,
                    width: Width::new(32).unwrap(),
                    ..item(2)
                }],
            ),
            &original,
        )
        .unwrap();
    let reordered = looks.rebind(&reversed).unwrap();
    let edited = reordered.put(palette(&[3000, 2000]), &reversed).unwrap();
    assert_eq!(
        edited.put(palette(&[]), &reversed),
        Err(Refusal::EmptyPalette)
    );
    assert_eq!(edited.remove(1), Err(Refusal::LookInUse { look: 2 }));
    for (case, (revision, on), elapsed, expected) in [
        ("first distinct member", (&looks, &original), 0, [65535, 0]),
        ("wrap", (&looks, &original), 2 * BEAT, [65535, 0]),
        (
            "half-way, round to nearest",
            (&looks, &original),
            BEAT / 2,
            [32768, 32768],
        ),
        ("reverse", (&reordered, &reversed), 0, [0, 65535]),
        ("replace the palette", (&edited, &reversed), 0, [3000, 2000]),
    ] {
        for (root, usage) in [(2, spread), (3, Use::default())] {
            let plan = revision.plan(root).unwrap();
            assert!(plan.uses(1), "{case}, root {root} retains the palette id");
            let samples: Vec<_> = offered(&plan, on, elapsed, usage)
                .into_iter()
                .map(|(light, words)| (light, rgb(&words)))
                .collect();
            assert_eq!(
                samples,
                [
                    (1, Some(colour(expected[0]))),
                    (3, Some(colour(expected[1])))
                ],
                "{case} root {root}"
            );
        }
    }
    let changed_members = grouped(&original, [3, 2, 3]);
    let retained = looks.plan(3).unwrap();
    assert!(retained.bindings_match(&reversed));
    assert!(!retained.bindings_match(&changed_members));
}

#[test]
fn a_three_column_one_row_matrix_uses_its_width_for_spread() {
    use engine_core::{Rgb, Swatches};
    let patch = patch();
    let colours = [
        Rgb {
            red: 65535,
            ..Rgb::BLACK
        },
        Rgb {
            green: 65535,
            ..Rgb::BLACK
        },
        Rgb {
            blue: 65535,
            ..Rgb::BLACK
        },
    ];
    let saved = wave(
        1,
        WaveTarget::Matrix { fixture: 1 },
        4,
        Palette::Inline(Swatches::new(&colours).unwrap()),
    );
    let plan = Looks::new().put(saved, &patch).unwrap().plan(1).unwrap();
    let spread = Use {
        spread: Percent::MOST,
        ..Use::default()
    };
    assert_eq!(
        offered(&plan, &patch, 0, spread)
            .into_iter()
            .map(|(light, words)| (light, rgb(&words)))
            .collect::<Vec<_>>(),
        [
            (1, Some(colours[0])),
            (2, Some(colours[1])),
            (3, Some(colours[2]))
        ]
    );
}

#[test]
fn retained_plans_distinguish_a_palette_from_an_ordinary_step_item() {
    use engine_core::{AuthoredStep, Rgb, Swatches};
    let patch = patch();
    let mut saved = leaf(1);
    saved.definition = Definition::Step(AuthoredStep {
        swatches: Swatches::new(&[Rgb::BLACK]).unwrap(),
        ..REST.into()
    });
    let looks = Looks::new()
        .put(saved, &patch)
        .unwrap()
        .put(
            wave(
                2,
                WaveTarget::Matrix { fixture: 1 },
                1,
                Palette::Step { look: 1 },
            ),
            &patch,
        )
        .unwrap();
    for (children, uses_palette) in [
        (&[item(1)][..], false),
        (&[item(2)][..], true),
        (&[item(1), item(2)][..], true),
        (&[item(2), item(1)][..], true),
    ] {
        let revision = looks.put(sequence(3, children), &patch).unwrap();
        let play = revision.plan(3).unwrap();
        assert!(play.uses(1));
        assert_eq!(play.uses_palette(1), uses_palette);
        assert!(!play.uses_palette(2));
    }
    assert!(!looks.plan(1).unwrap().uses_palette(1));
}

#[test]
fn wave_refuses_bad_timing_targets_and_palettes_before_saving() {
    use engine_core::{Palette, Rgb, Swatches, WaveTarget};

    let empty = Text::new("empty").unwrap();
    let patch = patch()
        .update(
            PatchCommand::SetGroup {
                name: empty,
                members: engine_core::Members::new(&[]).unwrap(),
            },
            &[],
        )
        .unwrap()
        .0
        .unwrap();
    let matrix = WaveTarget::Matrix { fixture: 1 };
    let one = Palette::Inline(
        Swatches::new(&[Rgb {
            red: 1,
            green: 2,
            blue: 3,
        }])
        .unwrap(),
    );
    let looks = Looks::new()
        .put(leaf(1), &patch)
        .unwrap()
        .put(sequence(2, &[item(1)]), &patch)
        .unwrap();
    for (target, period, palette, reason) in [
        (
            WaveTarget::Group { group: empty },
            1,
            one,
            Refusal::EmptyGroup,
        ),
        (
            matrix,
            1,
            Palette::Inline(Swatches::default()),
            Refusal::EmptyPalette,
        ),
        (matrix, 1, Palette::Step { look: 1 }, Refusal::EmptyPalette),
        (matrix, 1, Palette::Step { look: 2 }, Refusal::WrongLookKind),
        (matrix, 1, Palette::Step { look: 99 }, Refusal::NoSuchLook),
        (
            WaveTarget::Matrix { fixture: 99 },
            1,
            one,
            Refusal::NotPatched,
        ),
        (
            WaveTarget::Group {
                group: Text::new("absent").unwrap(),
            },
            1,
            one,
            Refusal::NoSuchGroup,
        ),
    ] {
        assert_eq!(
            looks.put(wave(3, target, period, palette), &patch),
            Err(reason)
        );
    }
    for period in [1, 32] {
        let valid = looks.put(wave(3, matrix, period, one), &patch).unwrap();
        assert_eq!(valid.put(leaf(3), &patch), Err(Refusal::WrongLookKind));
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

#[test]
fn a_linked_palette_counts_toward_the_authored_depth_limit() {
    use engine_core::{AuthoredStep, Rgb, Swatches};
    let patch = patch();
    let swatches = Swatches::new(&[Rgb::BLACK]).unwrap();
    let mut saved = leaf(1);
    saved.definition = Definition::Step(AuthoredStep {
        swatches,
        ..REST.into()
    });
    // Look 2 is one timed instruction. Reading look 1 adds an authored edge.
    // The inline control runs at the same cost with one fewer authored look.
    for palette in [Palette::Step { look: 1 }, Palette::Inline(swatches)] {
        let mut looks = Looks::new()
            .put(saved, &patch)
            .unwrap()
            .put(
                wave(2, WaveTarget::Matrix { fixture: 1 }, 1, palette),
                &patch,
            )
            .unwrap();
        for id in 3..=8 {
            looks = looks.put(sequence(id, &[item(id - 1)]), &patch).unwrap();
        }
        for children in [&[item(8)][..], &[item(2), item(8)], &[item(8), item(2)]] {
            let ninth = looks.put(sequence(9, children), &patch).map(drop);
            if matches!(palette, Palette::Step { .. }) {
                assert_eq!(ninth, Err(Refusal::WorkLimit), "{children:?}");
            } else {
                assert!(ninth.is_ok(), "{children:?}");
            }
        }
    }
}

#[test]
fn wave_books_both_swatch_reads_and_its_terminal_sample_before_saving() {
    use engine_core::{Palette, Rgb, Swatches, WaveTarget};
    let one = Swatches::new(&[Rgb {
        red: 1,
        green: 2,
        blue: 3,
    }])
    .unwrap();
    let wave = wave(
        1,
        WaveTarget::Matrix { fixture: 1 },
        1,
        Palette::Inline(one),
    );
    for (pixels, expected) in [(4096, Ok(WORK_LIMIT)), (4097, Err(Refusal::WorkLimit))] {
        let patch = Patch::new(
            Universes::new(32).unwrap(),
            Lights::MOST,
            Whole(|_| NonZeroU16::MIN),
        )
        .update(
            PatchCommand::PatchStrip {
                name: Text::new("panel").unwrap(),
                pixels: Pixels::try_from(pixels).unwrap(),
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
        .unwrap();
        let result = Looks::new()
            .put(wave, &patch)
            .and_then(|looks| looks.plan(1))
            .map(|plan| play_work(plan.work()));
        assert_eq!(result, expected, "{pixels} pixels");
    }
}

#[test]
fn a_kept_wave_binds_while_its_lights_keep_their_fields() {
    use engine_core::{Palette, Rgb, Swatches};
    let patch = patch();
    let saved = wave(
        1,
        WaveTarget::Matrix { fixture: 1 },
        4,
        Palette::Inline(Swatches::new(&[Rgb::BLACK]).unwrap()),
    );
    let plan = Looks::new().put(saved, &patch).unwrap().plan(1).unwrap();
    let edit = |patch: &Patch, command| patch.update(command, &[]).unwrap().0.unwrap();
    let unpatched = edit(&patch, PatchCommand::Unpatch { fixture: 1 });
    let strip = |color| PatchCommand::PatchStrip {
        name: Text::new("strip").unwrap(),
        pixels: Pixels::try_from(3).unwrap(),
        color,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    let moved = PatchCommand::Move {
        fixture: 1,
        at: ChannelNumbers {
            universe: 1,
            address: 101,
        },
    };
    // (edit, the same lights after it, the plan still binds)
    for (case, patch, binds) in [
        ("moved", edit(&patch, moved), true),
        (
            "patched again as RGB",
            edit(&unpatched, strip(Color::Rgb)),
            true,
        ),
        (
            "patched again as RGBW",
            edit(&unpatched, strip(Color::Rgbw)),
            false,
        ),
    ] {
        assert_eq!(plan.bindings_match(&patch), binds, "{case}");
    }
}
