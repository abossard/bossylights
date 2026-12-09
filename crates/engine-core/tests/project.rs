//! From the unit tests of `project`, through the public API.

use engine_core::*;
use std::num::NonZeroU32;


fn output(number: u8) -> OutputNumber {
    OutputNumber::try_from(number).unwrap()
}

fn checked(universe: u16, address: u16) -> Channel {
    ChannelNumbers { universe, address }
        .check(Universes::ONE)
        .unwrap()
}

#[test]
fn update_checks_a_command_against_the_project_and_says_what_to_do() {
    use ProjectEvent::{Attached, Client, OpenFailed, Opened};
    let empty = Project::new(Universes::ONE);
    let kind = TEST_STREAM_KIND;
    let other = TEST_KIND;
    let one = RunNumbers { first: 1, count: 1 };
    let run = one.check(Universes::ONE).unwrap();
    let numbers = |universe, address| ChannelNumbers { universe, address };
    let set_output = |kind| {
        Client(Command::SetOutput {
            output: output(1),
            kind,
            universes: one,
            rate: None,
        })
    };
    let open = |kind| ProjectEffect::Open {
        output: output(1),
        kind,
        universes: run,
        rate: kind.default_rate(),
    };
    let opened = |kind| Opened {
        output: output(1),
        kind,
    };
    let remove = Client(Command::RemoveOutput { output: output(1) });
    // (events before, event, its effect or why not, output 1 after)
    type Done = Result<Option<ProjectEffect>, Refusal>;
    let target = Target::Fixture { fixture: 3 };
    let name = Text::new("front").unwrap();
    let members =
        Members::new(&[Member::Fixture { fixture: 3 }, Member::Light { light: 1 }]).unwrap();
    let cases: [(Vec<ProjectEvent>, ProjectEvent, Done, Option<ProjectOutput>); 27] = [
        // the patch checks what names a fixture or a light
        (
            vec![],
            Client(Command::Unpatch { fixture: 3 }),
            Ok(Some(ProjectEffect::Patch(PatchCommand::Unpatch {
                fixture: 3,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetIntensity {
                target,
                intensity: 9,
            }),
            Ok(Some(ProjectEffect::Patch(PatchCommand::Grab {
                target,
                value: Value::Intensity(9),
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::ReleaseIntensity { target }),
            Ok(Some(ProjectEffect::Patch(PatchCommand::Release {
                target,
                property: Property::Intensity,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::ReleaseColour { target }),
            Ok(Some(ProjectEffect::Patch(PatchCommand::Release {
                target,
                property: Property::Colour,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetChannel {
                channel: numbers(1, 512),
                value: 7,
            }),
            Ok(Some(ProjectEffect::Send(EngineCommand::SetChannel {
                channel: checked(1, 512),
                value: 7,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetGroup {
                name,
                members: MemberList::Fits(members),
            }),
            Ok(Some(ProjectEffect::Patch(PatchCommand::SetGroup {
                name,
                members,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetGroup {
                name,
                members: MemberList::TooMany,
            }),
            Err(Refusal::TooManyMembers { most: 512 }),
            None,
        ),
        (
            vec![],
            Client(Command::RemoveGroup { name }),
            Ok(Some(ProjectEffect::Patch(PatchCommand::RemoveGroup {
                name,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetChannel {
                channel: numbers(2, 1),
                value: 7,
            }),
            Err(Refusal::NoSuchUniverse { universes: 1 }),
            None,
        ),
        (
            vec![],
            Client(Command::ReleaseChannel {
                channel: numbers(1, 0),
            }),
            Err(Refusal::NoSuchAddress),
            None,
        ),
        (
            vec![],
            Client(Command::ReleaseChannels),
            Ok(Some(ProjectEffect::Send(EngineCommand::ReleaseChannels))),
            None,
        ),
        (
            vec![],
            Client(Command::ReleaseAll),
            Ok(Some(ProjectEffect::Look(LookCommand::ReleaseAll))),
            None,
        ),
        (
            vec![],
            Client(Command::Blackout { on: true }),
            Ok(Some(ProjectEffect::Blackout(BlackoutAsk::Hold {
                on: true,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::Blackout { on: false }),
            Ok(Some(ProjectEffect::Blackout(BlackoutAsk::Hold {
                on: false,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetBlackoutLatch { on: true }),
            Ok(Some(ProjectEffect::Blackout(BlackoutAsk::Latch {
                on: true,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetBlackoutLatch { on: false }),
            Ok(Some(ProjectEffect::Blackout(BlackoutAsk::Latch {
                on: false,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetMaster { level: 128 }),
            Ok(Some(ProjectEffect::Send(EngineCommand::Master {
                level: 128,
            }))),
            None,
        ),
        (
            vec![],
            Client(Command::SetOutput {
                output: output(1),
                kind,
                universes: RunNumbers { first: 1, count: 2 },
                rate: None,
            }),
            Err(Refusal::NoSuchUniverse { universes: 1 }),
            None,
        ),
        // a new output: open its device; the project changes once it is open
        (vec![], set_output(kind), Ok(Some(open(kind))), None),
        (
            vec![set_output(kind)],
            opened(kind),
            Ok(None),
            Some(ProjectOutput::Kind {
                kind,
                universes: run,
            }),
        ),
        (
            vec![set_output(kind)],
            OpenFailed { output: output(1) },
            Ok(None),
            None,
        ),
        // while it opens, the output takes no other device
        (
            vec![set_output(kind)],
            set_output(other),
            Err(Refusal::Opening),
            None,
        ),
        (vec![set_output(kind)], remove, Err(Refusal::Opening), None),
        // the same kind keeps its device, another kind opens one
        (
            vec![set_output(kind), opened(kind)],
            Client(Command::SetOutput {
                output: output(1),
                kind,
                universes: one,
                rate: Some(Rate::Thirty),
            }),
            Ok(Some(ProjectEffect::Keep {
                output: output(1),
                kind,
                universes: run,
                rate: Rate::Thirty,
            })),
            Some(ProjectOutput::Kind {
                kind,
                universes: run,
            }),
        ),
        (
            vec![set_output(kind), opened(kind)],
            set_output(other),
            Ok(Some(open(other))),
            Some(ProjectOutput::Kind {
                kind,
                universes: run,
            }),
        ),
        (
            vec![set_output(kind), opened(kind)],
            remove,
            Ok(Some(ProjectEffect::Send(EngineCommand::RemoveOutput {
                output: output(1),
            }))),
            None,
        ),
        (
            vec![set_output(kind), opened(kind)],
            Attached {
                output: output(1),
                universes: run,
            },
            Ok(None),
            Some(ProjectOutput::Attached { universes: run }),
        ),
    ];
    for (before, event, expected, after) in cases {
        let project = before
            .iter()
            .fold(empty, |project, event| project.update(*event).unwrap().0);
        let updated = project.update(event);
        assert_eq!(
            updated.map(|(_, effect)| effect),
            expected,
            "{event:?} after {before:?}"
        );
        let project = updated.map_or(project, |(project, _)| project);
        assert_eq!(
            project.output(output(1)),
            after,
            "{event:?} after {before:?}"
        );
    }
}

/// Every cell of "An output in the project" (`docs/engine.md`), for output 1.
#[test]
fn an_output_in_the_project_follows_its_table() {
    use ProjectEvent::{Attached, Client, OpenFailed, Opened, Restore, Routed};
    let two = Universes::new(2).unwrap();
    let numbers = |count| RunNumbers { first: 1, count };
    let (one_run, two_run) = (
        numbers(1).check(two).unwrap(),
        numbers(2).check(two).unwrap(),
    );
    let (kind, other) = (TEST_STREAM_KIND, TEST_KIND);
    let set_output = |kind, count| {
        Client(Command::SetOutput {
            output: output(1),
            kind,
            universes: numbers(count),
            rate: None,
        })
    };
    let opened = Opened {
        output: output(1),
        kind,
    };
    let events = [
        ("SetOutput, same kind and run", set_output(kind, 1)),
        ("SetOutput, same kind, new run", set_output(kind, 2)),
        ("SetOutput, other kind", set_output(other, 1)),
        (
            "RemoveOutput",
            Client(Command::RemoveOutput { output: output(1) }),
        ),
        ("Opened", opened),
        ("OpenFailed", OpenFailed { output: output(1) }),
        (
            "Attached",
            Attached {
                output: output(1),
                universes: two_run,
            },
        ),
        (
            "Routed",
            Routed {
                output: output(1),
                bounds: two_run,
            },
        ),
        ("Restore", Restore { output: output(1) }),
    ];
    // what an event did: its effect by name, or why it was refused
    let did = |done: &Result<(Project, Option<ProjectEffect>), Refusal>| match done {
        Ok((_, None)) => "-",
        Ok((_, Some(ProjectEffect::Keep { .. }))) => "Keep",
        Ok((_, Some(ProjectEffect::Restart { .. }))) => "Restart",
        Ok((_, Some(ProjectEffect::Open { .. }))) => "Open",
        Ok((_, Some(ProjectEffect::Send(EngineCommand::RemoveOutput { .. })))) => "Remove",
        Ok((_, Some(_))) => "other effect",
        Err(Refusal::Opening) => "refused Opening",
        Err(Refusal::Stale) => "refused Stale",
        Err(_) => "refused",
    };
    let k = |run| {
        Some(ProjectOutput::Kind {
            kind,
            universes: run,
        })
    };
    let a = |run| Some(ProjectOutput::Attached { universes: run });
    let (k1, k2, a1, a2) = (k(one_run), k(two_run), a(one_run), a(two_run));
    let refused = "refused Opening";
    // (state, events that make it, then per event: what it did, output 1 on the wire)
    type Cell = (&'static str, Option<ProjectOutput>);
    let rows: [(&str, Vec<ProjectEvent>, [Cell; 9]); 6] = [
        (
            "Empty",
            vec![],
            [
                ("Open", None),
                ("Open", None),
                ("Open", None),
                ("Remove", None),
                ("-", None),
                ("-", None),
                ("-", a2),
                ("-", a2),
                ("refused Stale", None),
            ],
        ),
        (
            "Kind",
            vec![set_output(kind, 1), opened],
            [
                ("Keep", k1),
                ("Restart", k1),
                ("Open", k1),
                ("Remove", None),
                ("-", k1),
                ("-", k1),
                ("-", a2),
                ("-", a2),
                ("-", None),
            ],
        ),
        (
            "Attached",
            vec![Attached {
                output: output(1),
                universes: one_run,
            }],
            [
                ("Open", a1),
                ("Open", a1),
                ("Open", a1),
                ("Remove", None),
                ("-", a1),
                ("-", a1),
                ("-", a2),
                ("-", a2),
                ("-", None),
            ],
        ),
        (
            "Routed",
            vec![Routed {
                output: output(1),
                bounds: one_run,
            }],
            [
                ("Open", a1),
                ("Open", a1),
                ("Open", a1),
                ("Remove", None),
                ("-", a1),
                ("-", a1),
                ("-", a2),
                ("-", a2),
                ("-", None),
            ],
        ),
        (
            "Opening",
            vec![set_output(kind, 1)],
            [
                (refused, None),
                (refused, None),
                (refused, None),
                (refused, None),
                ("-", k1),
                ("-", None),
                (refused, None),
                (refused, None),
                ("-", None),
            ],
        ),
        (
            "Restarting",
            vec![set_output(kind, 1), opened, set_output(kind, 2)],
            [
                (refused, k1),
                (refused, k1),
                (refused, k1),
                (refused, k1),
                ("-", k2),
                ("-", k1),
                (refused, k1),
                (refused, k1),
                ("-", k1),
            ],
        ),
    ];
    for (state, making, cells) in rows {
        let project = making
            .into_iter()
            .fold(Project::new(two), |p, e| p.update(e).unwrap().0);
        for ((event, happens), (expected, wire)) in events.iter().zip(cells) {
            let done = project.update(*happens);
            let after = done.map_or(project, |(after, _)| after);
            assert_eq!(
                (did(&done), after.output(output(1))),
                (expected, wire),
                "{state} + {event}"
            );
        }
    }
    // a restore goes back once: what the switch replaced is used up
    let restored = [set_output(kind, 1), opened, Restore { output: output(1) }]
        .into_iter()
        .fold(Project::new(two), |p, e| p.update(e).unwrap().0);
    assert_eq!(
        restored.update(Restore { output: output(1) }),
        Err(Refusal::Stale)
    );
}

/// Every cell of "An output keeps its acceptable delay" (`docs/engine.md`), for output 1:
/// what an event did, and output 1's number after it.
#[test]
fn an_output_keeps_its_acceptable_delay() {
    use ProjectEvent::{Attached, Client, OpenFailed, Opened, Restore, Routed};
    let two = Universes::new(2).unwrap();
    let numbers = |count| RunNumbers { first: 1, count };
    let two_run = numbers(2).check(two).unwrap();
    let (kind, other) = (TEST_STREAM_KIND, TEST_KIND);
    let set_output = |kind, count| {
        Client(Command::SetOutput {
            output: output(1),
            kind,
            universes: numbers(count),
            rate: None,
        })
    };
    let delay = |us| {
        Client(Command::SetAcceptableDelay {
            output: output(1),
            delay_us: NonZeroU32::new(us),
        })
    };
    let opened = Opened {
        output: output(1),
        kind,
    };
    let attached = Attached {
        output: output(1),
        universes: two_run,
    };
    let routed = Routed {
        output: output(1),
        bounds: two_run,
    };
    let events = [
        ("SetAcceptableDelay n", delay(80_000)),
        ("SetAcceptableDelay none", delay(0)),
        ("SetOutput, same kind and run", set_output(kind, 1)),
        ("SetOutput, other kind", set_output(other, 1)),
        (
            "RemoveOutput",
            Client(Command::RemoveOutput { output: output(1) }),
        ),
        ("Opened", opened),
        ("OpenFailed", OpenFailed { output: output(1) }),
        ("Attached", attached),
        ("Routed", routed),
        ("Restore", Restore { output: output(1) }),
    ];
    let did = |done: &Result<(Project, Option<ProjectEffect>), Refusal>| match done {
        Ok(_) => "-",
        Err(Refusal::NoSuchOutput) => "refused NoSuchOutput",
        Err(Refusal::Opening) => "refused Opening",
        Err(Refusal::Stale) => "refused Stale",
        Err(_) => "refused",
    };
    let (n, m) = (NonZeroU32::new(80_000), NonZeroU32::new(5_000));
    let (no, refused) = ("refused NoSuchOutput", "refused Opening");
    type Cell = (&'static str, Option<NonZeroU32>);
    let rows: [(&str, Vec<ProjectEvent>, [Cell; 10]); 8] = [
        (
            "Empty",
            vec![],
            [
                (no, None),
                (no, None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("refused Stale", None),
            ],
        ),
        (
            "Kind, no number",
            vec![set_output(kind, 1), opened],
            [
                ("-", n),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
                ("-", None),
            ],
        ),
        (
            "Kind, m (opened from empty)",
            vec![set_output(kind, 1), opened, delay(5_000)],
            [
                ("-", n),
                ("-", None),
                ("-", m),
                ("-", m),
                ("-", None),
                ("-", m),
                ("-", m),
                ("-", m),
                ("-", m),
                ("-", None),
            ],
        ),
        (
            "Attached, m",
            vec![attached, delay(5_000)],
            [
                ("-", n),
                ("-", None),
                ("-", m),
                ("-", m),
                ("-", None),
                ("-", m),
                ("-", m),
                ("-", m),
                ("-", m),
                ("-", None),
            ],
        ),
        (
            "Routed, m",
            vec![routed, delay(5_000)],
            [
                ("-", n),
                ("-", None),
                ("-", m),
                ("-", m),
                ("-", None),
                ("-", m),
                ("-", m),
                ("-", m),
                ("-", m),
                ("-", None),
            ],
        ),
        (
            "Opening from empty",
            vec![set_output(kind, 1)],
            [
                (no, None),
                (no, None),
                (refused, None),
                (refused, None),
                (refused, None),
                ("-", None),
                ("-", None),
                (refused, None),
                (refused, None),
                ("-", None),
            ],
        ),
        (
            "Restarting, m (before: Kind)",
            vec![
                set_output(kind, 1),
                opened,
                delay(5_000),
                set_output(kind, 2),
            ],
            [
                ("-", n),
                ("-", None),
                (refused, m),
                (refused, m),
                (refused, m),
                ("-", m),
                ("-", m),
                (refused, m),
                (refused, m),
                ("-", m),
            ],
        ),
        (
            "Opening from Kind, m (another kind)",
            vec![
                set_output(kind, 1),
                opened,
                delay(5_000),
                set_output(other, 1),
            ],
            [
                ("-", n),
                ("-", None),
                (refused, m),
                (refused, m),
                (refused, m),
                ("-", m),
                ("-", m),
                (refused, m),
                (refused, m),
                ("-", m),
            ],
        ),
    ];
    for (state, making, cells) in rows {
        let project = making
            .into_iter()
            .fold(Project::new(two), |p, e| p.update(e).unwrap().0);
        for ((event, happens), (expected, number)) in events.iter().zip(cells) {
            let done = project.update(*happens);
            let after = done.map_or(project, |(after, _)| after);
            assert_eq!(
                (did(&done), after.acceptable_delays_us()[0]),
                (expected, number),
                "{state} + {event}"
            );
        }
    }
}

#[test]
fn an_output_streams_universes_when_its_run_has_them_all() {
    use ProjectEvent::{Attached, Client, OpenFailed, Opened};
    let four = Universes::new(4).unwrap();
    let (kind, other) = (TEST_STREAM_KIND, TEST_KIND);
    let run = |first, count| RunNumbers { first, count }.check(four).unwrap();
    let set = |number, kind, first, count| {
        Client(Command::SetOutput {
            output: output(number),
            kind,
            universes: RunNumbers { first, count },
            rate: None,
        })
    };
    let opened = |number, kind| Opened {
        output: output(number),
        kind,
    };
    // (events, first, last, streamed)
    let cases = [
        (vec![], 1, 2, false),
        (vec![set(1, kind, 1, 3), opened(1, kind)], 1, 2, true),
        (vec![set(1, kind, 1, 3), opened(1, kind)], 2, 3, true),
        (vec![set(1, kind, 1, 3), opened(1, kind)], 3, 4, false),
        (vec![set(1, kind, 2, 2), opened(1, kind)], 1, 2, false),
        // two outputs do not make one run
        (
            vec![
                set(1, kind, 1, 1),
                opened(1, kind),
                set(2, kind, 2, 1),
                opened(2, kind),
            ],
            1,
            2,
            false,
        ),
        // A shifted run counts only after its replacement lane is ready.
        (
            vec![set(1, kind, 2, 2), opened(1, kind), set(1, kind, 1, 2)],
            1,
            2,
            false,
        ),
        (
            vec![
                set(1, kind, 2, 2),
                opened(1, kind),
                set(1, kind, 1, 2),
                opened(1, kind),
            ],
            1,
            2,
            true,
        ),
        // a new output counts once open, not while it opens or when it failed
        (vec![set(1, kind, 1, 2)], 1, 2, false),
        (
            vec![set(1, kind, 1, 2), OpenFailed { output: output(1) }],
            1,
            2,
            false,
        ),
        // while another kind opens, the old run or the new one may stay: both must
        (
            vec![set(1, kind, 1, 2), opened(1, kind), set(1, other, 1, 1)],
            1,
            2,
            false,
        ),
        (
            vec![set(1, kind, 1, 3), opened(1, kind), set(1, other, 1, 2)],
            1,
            2,
            true,
        ),
        (
            vec![
                set(1, kind, 1, 1),
                opened(1, kind),
                set(1, other, 1, 2),
                opened(1, other),
            ],
            1,
            2,
            true,
        ),
        (
            vec![Attached {
                output: output(1),
                universes: run(1, 4),
            }],
            3,
            4,
            true,
        ),
        (
            vec![
                set(1, kind, 1, 2),
                opened(1, kind),
                Client(Command::RemoveOutput { output: output(1) }),
            ],
            1,
            2,
            false,
        ),
    ];
    for (events, first, last, expected) in cases {
        let project = events.iter().fold(Project::new(four), |project, event| {
            project.update(*event).unwrap().0
        });
        assert_eq!(
            project.streams(first, last),
            expected,
            "{first} to {last} after {events:?}"
        );
    }
}
