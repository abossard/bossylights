//! Proves the tick thread and each output's own thread allocate nothing per wake, also
//! while they serve two outputs at different rates, resolve 512 patched lights and a strip
//! of 100 pixels over two universes, take commands, swap in new writers, take a group of
//! 256 runs, start, restart, replan and release a play of a step over that group, grab,
//! update, end (kept or let go) and release a direct hold on one run and on two, clear the
//! kept ones by a change of the rules, mix it with the direct holds and hand a reader a
//! snapshot on every frame. A Wave runs over two strip pixels. The stepped clock starts
//! an Autopilot play on the beat, takes full command bursts, replans 32 live roots
//! near the visit limit and ends all 32 while retirement is stalled. Linked sequences run,
//! replan and end inside the counting window. The test also reads
//! output health through a device loss, return, refused restart and replacement with all frees counted.
//! Blackout is held by the engine's hand and by a connection's hand that drops, latched
//! and let go, and Master moves, on every value.
//! Every grab entry is live and let go by `ReleaseAll`, and a burst grabs and releases in
//! one frame: the front keeps each box until the tick applied the command that let it go.
//! The tick frees nothing: the old writers, runs, plans and a replaced device with its thread go to
//! the free thread. A
//! counting allocator sees every allocation in this process, except those of the front
//! while it sends: a light, patch, look or attach command allocates there (the patch and a
//! plan are calculations on the heap, a device is boxed and gets a thread and frame boxes), never on
//! the tick thread. A new output's thread allocates as the system starts it, on itself,
//! before the attach returns: those count as the front's too. It counts the frees of the tick thread apart, by its
//! name. The outputs are attached and the lights patched before the window (the writers
//! compiled on the sending thread). In the window the main thread sends and reads
//! snapshots, which allocates nothing, and sleeps, so any allocation counted is the tick's
//! or the reader's. That each real device's `take` allocates nothing is proved in
//! `crates/outputs/tests/no_alloc.rs`.

#[path = "../../outputs/tests/counting/mod.rs"]
mod counting;
mod mock;

use engine::Unsent;
use engine::{
    Begun, Brightness, ChannelNumbers, Color, Command, Engine, Fixture, Light, Member, MemberList,
    Members, MixRules, OtherEnd, OutputNumber, PlayId, Property, Rank, Rate, Refusal, Rgb,
    RunNumbers, Sender, Target, Text, Universes, Value,
};
use engine_core::{Pixels, Step};
use std::time::Duration;

/// 512 lights: Generic RGB in its mode RGB, 170 to a universe.
const LIGHTS: u16 = 512;
const UNIVERSES: u16 = 4;

/// Sends `command` as the front, its allocations not counted. Whether it is taken.
fn send(sender: &mut Sender, command: Command, library: &[Fixture]) -> bool {
    let begun = counting::uncounted(|| sender.begin(command, library));
    matches!(
        begun,
        Ok(Begun::Queued | Begun::Patched { .. } | Begun::Grabbed { .. })
    )
}

/// Begins `command` as the front, its allocations not counted.
fn begin(sender: &mut Sender, command: Command, library: &[Fixture]) -> Result<Begun, Refusal> {
    counting::uncounted(|| sender.begin(command, library))
}

/// Look 1: the lights of the group "even" in `red` and full blue.
fn step(red: u16) -> Command {
    Command::PutStep {
        look: 1,
        name: text("even"),
        step: Step {
            target: Target::Group {
                group: text("even"),
            },
            values: Light {
                colour: Some(Rgb {
                    red,
                    green: 0,
                    blue: u16::MAX,
                }),
                ..Light::DARK
            },
        }
        .into(),
    }
}

fn text(text: &str) -> Text {
    Text::new(text).expect("a short text")
}

/// The test definition of a Generic RGB, read when the test is built.
const GENERIC_RGB: &[u8] =
    include_bytes!("../../fixture-library/tests/definitions/Generic-Generic-RGB.qxf");

fn library() -> Vec<Fixture> {
    vec![fixture_library::parse("Generic-Generic-RGB.qxf", GENERIC_RGB).expect("it reads")]
}

/// Light `n` of the 512 (from 0) at its place, 3 channels each: 170 to each of universes
/// 1 to 3, the last two at the end of universe 4, after the strip (no two fixtures share
/// a channel).
fn place(n: u16) -> ChannelNumbers {
    if n < 510 {
        ChannelNumbers {
            universe: 1 + n / 170,
            address: 1 + 3 * (n % 170),
        }
    } else {
        ChannelNumbers {
            universe: 4,
            address: 507 + 3 * (n - 510),
        }
    }
}

/// The green byte of light `light` (from 1) on the wire: a PAR at its place, then a
/// strip pixel, the strip starting at universe 3, address 511.
fn green_byte(picture: &engine::Snapshot, light: u16) -> u8 {
    let index = if light <= LIGHTS {
        let at = place(light - 1);
        (at.universe - 1) * 512 + at.address
    } else {
        2 * 512 + 510 + 3 * (light - LIGHTS - 1) + 1
    };
    picture.sent(index / 512 + 1, index % 512 + 1)
}

fn main() {
    output_health();
    output_cutover();
    output_edits_during_a_cutover();
    let universes = Universes::new(UNIVERSES).expect("4 universes");
    let (mut engine, mut sender) = Engine::start(universes).expect("the tick thread starts");
    let run = RunNumbers { first: 1, count: 1 };
    mock::attach(&mut sender, universes, 1, run, Rate::Sixty);
    // the second streams universes 3 and 4, which the strip below runs over
    let three_four = RunNumbers { first: 3, count: 2 };
    mock::attach(&mut sender, universes, 2, three_four, Rate::Thirty);
    let library = library();
    for n in 0..LIGHTS {
        let patch = Command::Patch {
            name: text("PAR"),
            maker: text("Generic"),
            model: text("Generic RGB"),
            mode: text("RGB"),
            at: place(n),
        };
        assert!(send(&mut sender, patch, &library), "light {n} is patched");
        let full = Command::SetIntensity {
            target: Target::Fixture { fixture: n + 1 },
            intensity: u16::MAX,
        };
        assert!(send(&mut sender, full, &library), "light {n} is lit");
        if n % 64 == 63 {
            // the queue takes a wake's worth: let the tick apply them
            let seen = engine.latest().frame();
            mock::wait_until("no frame went by", || engine.latest().frame() > seen);
        }
    }
    // and a strip of 100 pixels that runs from universe 3 into 4, lit
    let strip = Command::PatchStrip {
        name: text("Strip"),
        pixels: Pixels::try_from(100).expect("100 pixels"),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 3,
            address: 511,
        },
    };
    assert!(send(&mut sender, strip, &library), "the strip is patched");
    let full = Command::SetIntensity {
        target: Target::Fixture {
            fixture: LIGHTS + 1,
        },
        intensity: u16::MAX,
    };
    assert!(send(&mut sender, full, &library), "the strip is lit");
    // every second light, from light 2: 256 runs of one light, sent as one command
    let even: Vec<Member> = (2..=LIGHTS)
        .step_by(2)
        .map(|light| Member::Light { light })
        .collect();
    let group = Command::SetGroup {
        name: text("even"),
        members: MemberList::Fits(Members::new(&even).expect("256 members")),
    };
    assert!(send(&mut sender, group, &library), "the group is made");
    // two pixels of the strip apart: a grab of two runs
    let ends = Command::SetGroup {
        name: text("ends"),
        members: MemberList::Fits(
            Members::new(&[
                Member::Light { light: LIGHTS + 1 },
                Member::Light { light: LIGHTS + 3 },
            ])
            .expect("2 members"),
        ),
    };
    assert!(send(&mut sender, ends, &library), "the group is made");
    assert!(send(&mut sender, step(0), &library), "look 1 is saved");
    let green = Command::SetColour {
        target: Target::Group {
            group: text("even"),
        },
        red: 0,
        green: u16::MAX,
        blue: 0,
    };
    // Thread start-up may allocate: wait until both outputs were served.
    mock::wait_until("the outputs were never served", || {
        let picture = engine.latest();
        (1..=2).all(|number| {
            OutputNumber::try_from(number)
                .ok()
                .and_then(|output| picture.output(output))
                .is_some_and(|output| output.counters.accepted > 0)
        })
    });

    let (allocations, tick_frees) = (counting::allocations(), counting::tick_frees());
    let mut attaching = 0;
    let mut play: Option<PlayId> = None;
    let frame = engine.latest().frame();
    for value in 0..=255 {
        let channel = ChannelNumbers {
            universe: 1,
            address: 1 + u16::from(value),
        };
        let _ = sender.send(Command::SetChannel { channel, value });
        if value % 3 == 0 {
            let _ = sender.send(Command::ReleaseChannel { channel });
        }
        let _ = sender.send(Command::Blackout { on: value % 2 == 0 });
        // a connection's hand holds Blackout and drops; the latch flips; Master moves
        let hand = sender.hand();
        let _ = sender.begin_as(hand, Command::Blackout { on: true }, &[]);
        let _ = sender.drop_hand(hand);
        let _ = sender.send(Command::SetBlackoutLatch { on: value % 4 == 1 });
        let _ = sender.send(Command::SetMaster { level: value });
        let light = u16::from(value) * 2;
        let colour = Command::SetColour {
            target: Target::Light { light: light + 1 },
            red: u16::from(value) << 8,
            green: 0,
            blue: u16::MAX,
        };
        assert!(
            send(&mut sender, colour, &library),
            "a colour for light {light}"
        );
        if value % 16 == 8 {
            // the runs of the group, in place: applied in one wake
            assert!(send(&mut sender, green, &library), "the group goes green");
        }
        if value % 16 == 2 {
            // the tempo: a feed, taps, a release; an Autopilot play on the next beat or
            // bar, started afresh (the waiting one's plan goes back), stopped every other
            // time under Reveal: ended
            let bpm = engine::Bpm::new(30 + u16::from(value)).unwrap();
            assert!(
                send(&mut sender, Command::SetInternalTempo { bpm }, &library),
                "the feed"
            );
            assert!(send(&mut sender, Command::TapTempo, &library), "a tap");
            if value % 32 == 18 {
                assert!(
                    send(&mut sender, Command::ReleaseTempo, &library),
                    "released"
                );
            }
            let start = Command::StartLook {
                look: 1,
                rank: Rank::Autopilot,
                when: if value % 64 < 32 {
                    engine::When::Beat
                } else {
                    engine::When::Bar
                },
                usage: Default::default(),
            };
            let Ok(Begun::Started { play: waits }) = begin(&mut sender, start, &library) else {
                panic!("look 1 waits at Autopilot");
            };
            if value % 32 == 2 {
                let stop = Command::StopLook { play: waits };
                assert!(
                    send(&mut sender, stop, &library),
                    "the Autopilot play stops"
                );
            }
        }
        if value % 16 == 4 {
            // a start, or a fresh start in the play's slot: the old plan goes back
            let start = begin(
                &mut sender,
                Command::StartLook {
                    look: 1,
                    rank: Rank::Manual,
                    when: engine::When::Now,
                    usage: Default::default(),
                },
                &library,
            );
            let Ok(Begun::Started { play: started }) = start else {
                panic!("look 1 starts");
            };
            play = Some(started);
        }
        if value % 16 == 6 {
            // the playing look saved anew: the tick swaps in its plan, the old one goes back
            let replan = step(u16::from(value) << 8);
            assert!(send(&mut sender, replan, &library), "look 1 is saved anew");
        }
        if value % 32 == 12
            && let Some(play) = play.take()
        {
            // released: its plan goes back
            let release = Command::ReleaseHold { play };
            assert!(send(&mut sender, release, &library), "the play is released");
        }
        if value % 32 == 28
            && let Some(play) = play.take()
        {
            // a flash let go: its plan goes back
            let end = Command::EndFlash { play };
            assert!(send(&mut sender, end, &library), "the flash ends");
        }
        if value % 16 == 10 {
            // the rules change: Stay keeps a stopped Show play, Reveal ends it, and a
            // change to Reveal ends the one kept: its plan goes back
            let stay = value % 32 == 10;
            let rules = MixRules {
                brightness: if stay {
                    Brightness::Highest
                } else {
                    Brightness::Latest
                },
                other_end: if stay {
                    OtherEnd::Stay
                } else {
                    OtherEnd::Reveal
                },
            };
            assert!(
                send(&mut sender, Command::SetMixRules { rules }, &library),
                "the rules change"
            );
            let start = Command::StartLook {
                look: 1,
                rank: Rank::Show,
                when: engine::When::Now,
                usage: Default::default(),
            };
            let Ok(Begun::Started { play: shown }) = begin(&mut sender, start, &library) else {
                panic!("look 1 starts at Show");
            };
            let stop = Command::StopLook { play: shown };
            assert!(send(&mut sender, stop, &library), "the Show play stops");
            if stay {
                // an Autopilot play waiting for the next bar, stopped under Stay:
                // cancelled, its plan goes back
                let start = Command::StartLook {
                    look: 1,
                    rank: Rank::Autopilot,
                    when: engine::When::Bar,
                    usage: Default::default(),
                };
                let Ok(Begun::Started { play: waits }) = begin(&mut sender, start, &library) else {
                    panic!("look 1 waits at Autopilot");
                };
                let stop = Command::StopLook { play: waits };
                assert!(send(&mut sender, stop, &library), "the waiting play stops");
            }
        }
        if value % 16 == 14 {
            // a grab on one run and on two: updated, then ended and kept until a release
            // or a newer grab; a rules change leaves the kept ones (#416)
            let rules = MixRules {
                brightness: Brightness::Latest,
                other_end: OtherEnd::Reveal,
            };
            assert!(
                send(&mut sender, Command::SetMixRules { rules }, &library),
                "the rules change"
            );
            let strip = Target::Fixture {
                fixture: LIGHTS + 1,
            };
            let ends = Target::Group {
                group: text("ends"),
            };
            for target in [strip, ends] {
                let blue = Value::Colour(Rgb {
                    red: 0,
                    green: 0,
                    blue: u16::MAX,
                });
                let set = Command::SetProperty {
                    target,
                    value: blue,
                };
                let Ok(Begun::Grabbed { grab }) = begin(&mut sender, set, &library) else {
                    panic!("{target:?} is grabbed");
                };
                let red = Value::Colour(Rgb {
                    red: u16::from(value) << 8,
                    ..Rgb::BLACK
                });
                let update = Command::UpdateGrab { grab, value: red };
                assert!(send(&mut sender, update, &library), "the grab is updated");
                let end = Command::EndGrab { grab };
                assert!(send(&mut sender, end, &library), "the grab ends");
            }
            let release = Command::ReleaseProperty {
                target: ends,
                property: Property::Colour,
            };
            assert!(send(&mut sender, release, &library), "the colour is let go");
        }
        if value % 16 == 0 {
            // new writers: the tick swaps them in and sends the old ones back
            let back = Command::Move {
                fixture: light + 1,
                at: place(light),
            };
            assert!(send(&mut sender, back, &library), "fixture {light} moves");
        }
        if value % 64 == 32 {
            // a new device for output 1: the tick swaps it in and sends the old one back
            let before = counting::allocations();
            counting::uncounted(|| mock::attach(&mut sender, universes, 1, run, Rate::Sixty));
            attaching += counting::allocations() - before;
        }
        // Pace the commands by the tick: a reader on every frame waits for the next picture.
        let seen = engine.latest().frame();
        mock::wait_until("no frame went by", || engine.latest().frame() > seen);
    }
    // The raw channels let go, so the picture shows the Mixer's bytes on universe 1.
    let _ = sender.send(Command::ReleaseChannels);
    let seen = engine.latest().frame();
    mock::wait_until("no frame went by", || engine.latest().frame() > seen);
    let state = engine.latest().performance();
    let picture = engine.latest();
    // A brightness alone on a light without a dimmer offers nothing: what the grabs hold.
    let held = counting::uncounted(|| sender.held_lights());
    let lit = held
        .iter()
        .filter(|light| light.intensity == Some(u16::MAX))
        .count();
    let green_lights = (2..=LIGHTS)
        .step_by(2)
        .filter(|&light| green_byte(picture, light) == u8::MAX)
        .count();
    // Nested transition, a shared step replan, and a once-use frozen between wakes: a Show
    // play under Stay (a Manual one leaves nothing, #416).
    // Start and finish inside the allocator window on the production tick.
    counting::uncounted(|| {
        use engine_core::{Repeat, Sequence, SequenceItem, Use};
        sender
            .send(Command::SetMixRules {
                rules: MixRules {
                    other_end: OtherEnd::Stay,
                    ..MixRules::default()
                },
            })
            .unwrap();
        for (look, child) in [(2, 1), (3, 2)] {
            let item = SequenceItem {
                look: child,
                width: engine_core::Width::new(1).unwrap(),
                transition: engine_core::Percent::MOST,
                ..Default::default()
            };
            sender
                .send(Command::PutSequence {
                    look,
                    name: text("linked"),
                    sequence: Sequence::new(&[item, item]).unwrap(),
                })
                .unwrap();
        }
        sender
            .send(Command::StartLook {
                look: 3,
                rank: Rank::Show,
                when: engine::When::Now,
                usage: Use {
                    repeat: Repeat::Once,
                    ..Default::default()
                },
            })
            .unwrap();
        sender.send(step(12345)).unwrap();
    });
    mock::wait_until("the linked sequence finished and kept its sample", || {
        engine
            .latest()
            .active_plays()
            .any(|p| p.look == 3 && p.state == engine::PlayState::Kept)
    });
    // Sample a moving Wave on the two ends of the strip while counting.
    // Both swatches carry the same green, so every phase identifies this source.
    counting::uncounted(|| {
        use engine_core::{Palette, Pattern, Swatches, Use, WaveTarget};
        let swatches = Swatches::new(&[
            Rgb {
                red: u16::MAX,
                green: 0x4321,
                blue: 0,
            },
            Rgb {
                red: 0,
                green: 0x4321,
                blue: u16::MAX,
            },
        ])
        .unwrap();
        sender
            .send(Command::PutPattern {
                look: 4,
                name: text("wave"),
                pattern: Pattern::Wave {
                    target: WaveTarget::Group {
                        group: text("ends"),
                    },
                    period: engine_core::Period::new(2).unwrap(),
                    palette: Palette::Inline(swatches),
                },
            })
            .unwrap();
        sender
            .send(Command::StartLook {
                look: 4,
                rank: Rank::Manual,
                when: engine::When::Now,
                usage: Use {
                    spread: engine_core::Percent::MOST,
                    ..Use::default()
                },
            })
            .unwrap();
    });
    mock::wait_until("both strip pixels receive Wave", || {
        let picture = engine.latest();
        [LIGHTS + 1, LIGHTS + 3]
            .iter()
            .all(|&light| green_byte(picture, light) == 0x43)
    });
    // a Manual play live as all is released
    let start = Command::StartLook {
        look: 1,
        rank: Rank::Manual,
        when: engine::When::Now,
        usage: Default::default(),
    };
    assert!(
        matches!(
            begin(&mut sender, start, &library),
            Ok(Begun::Started { .. })
        ),
        "look 1 plays"
    );
    mock::wait_until("the Manual play never started", || {
        engine
            .latest()
            .active_plays()
            .any(|play| play.rank == Rank::Manual)
    });
    // every Manual play, direct hold and raw channel let go: the plans go back
    assert!(
        send(&mut sender, Command::ReleaseAll, &library),
        "all is released"
    );
    let seen = engine.latest().frame();
    mock::wait_until("no frame went by", || engine.latest().frame() > seen + 1);
    assert!(
        engine
            .latest()
            .active_plays()
            .all(|play| play.rank != Rank::Manual),
        "no Manual play is left"
    );
    let ticks = state.frame - frame;
    let new_allocations = counting::allocations() - allocations - attaching;
    let new_tick_frees = counting::tick_frees() - tick_frees;
    drop(engine);

    assert!(ticks >= 5, "too few ticks to prove anything: {ticks}");
    assert!(
        ticks >= 256,
        "a frame went by for each of 256 commands: {ticks}"
    );
    assert_eq!(
        lit,
        usize::from(LIGHTS) + 100,
        "every patched light is held lit"
    );
    assert_eq!(
        green_lights,
        even.len(),
        "every light of the group is green"
    );
    assert_eq!(
        state
            .active_plays()
            .filter(|p| p.rank == Rank::Manual)
            .map(|p| p.play)
            .collect::<Vec<_>>(),
        play.into_iter().collect::<Vec<_>>(),
        "the last Manual play started and not let go still plays"
    );
    let accepted = [
        state
            .attached_output(OutputNumber::try_from(1).unwrap())
            .map(|output| output.counters.accepted),
        state
            .attached_output(OutputNumber::try_from(2).unwrap())
            .map(|output| output.counters.accepted),
    ];
    assert!(
        accepted[..2].iter().all(|n| n.is_some_and(|n| n > 5)),
        "both outputs were served: {accepted:?}"
    );
    assert_eq!(
        new_allocations, 0,
        "{ticks} ticks made {new_allocations} allocations"
    );
    assert_eq!(
        new_tick_frees, 0,
        "{ticks} ticks made {new_tick_frees} frees on the tick thread"
    );
    linked_ends();
    every_grab_let_go();
}

/// With reclamation held, a free anywhere (including on either output thread) fails.
fn output_health() {
    use engine::{Device, Outcome, OutputNumber, Route, Span, Status};
    use engine_core::health::HealthSample;
    use std::time::Duration;

    struct UnplugOnOne;
    impl Device for UnplugOnOne {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            if frame[0] == 1 {
                Outcome::Failed
            } else {
                Outcome::Accepted
            }
        }
    }

    let universes = Universes::new(2).unwrap();
    let mut opens = 0;
    let open = Box::new(move |_| {
        opens += 1;
        if opens == 2 {
            // The first restart cannot get the old device or open a fresh one.
            return Err(std::io::ErrorKind::NotFound.into());
        }
        Ok(Box::new(UnplugOnOne) as Box<dyn Device>)
    });
    let (mut engine, mut sender, wakes) = Engine::start_stepped(universes, open).unwrap();
    wakes.hold().unwrap();
    engine.stall_reclamation(true);
    let one = OutputNumber::try_from(1).unwrap();
    let kind = engine_core::TEST_STREAM_KIND;
    let spans = [Span { start: 0, len: 2 }, Span { start: 512, len: 1 }];
    let channel = ChannelNumbers {
        universe: 1,
        address: 1,
    };
    let counts = || (counting::allocations(), counting::frees());
    let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
    for generation in 1..=2 {
        // The front makes the lane and its boxes. Count from before the tick applies it.
        sender
            .attach_route(
                one,
                Box::new(UnplugOnOne),
                Route::new(outputs::limits(kind), &spans).unwrap(),
                Rate::Sixty,
            )
            .unwrap();
        let before = counts();
        let mut initial_presses = 0;
        for (value, outages) in [(0, 0), (1, 1), (0, 1)] {
            sender.send(Command::SetChannel { channel, value }).unwrap();
            mock::wait_until("the output did not take the new level", || {
                engine.latest();
                wakes.wake().unwrap();
                let snapshot = engine.latest();
                snapshot.applied() == sender.sent()
                    && snapshot.output(one).is_some_and(|o| {
                        if value == 1 {
                            o.counters.failed >= 2
                        } else {
                            o.connection() == Status::Running
                        }
                    })
            });
            assert!(engine.latest().health_sample(one, &mut sample));
            assert_eq!((sample.generation, sample.outages), (generation, outages));
            let presses = sample.press.iter().sum::<u64>();
            match (value, outages) {
                (0, 0) => initial_presses = presses,
                (1, _) => assert_eq!(presses, initial_presses),
                _ => assert_eq!(presses, initial_presses + 2),
            }
        }
        assert_eq!(
            counts(),
            before,
            "allocation or free during output health service"
        );
    }

    // A reconfigure that keeps the lane, with a frame of the old generation in flight.
    let two = OutputNumber::try_from(2).unwrap();
    let set_two = |count, rate| Command::SetOutput {
        output: two,
        kind,
        universes: RunNumbers { first: 1, count },
        rate: Some(rate),
    };
    let Begun::Opening(opening) = begin(&mut sender, set_two(1, Rate::Thirty), &[]).unwrap() else {
        panic!("the new device needs an opening");
    };
    let opened = opening.open();
    let before = counts();
    sender.finish(opened).unwrap();
    assert_eq!(
        counts(),
        before,
        "publishing a ready lane allocated or freed"
    );
    let runs = |engine: &mut Engine, sender: &Sender, generation, presses| {
        let mut sample = HealthSample::new(Duration::ZERO, 0, Status::NotFound);
        mock::wait_until("output 2 did not run", || {
            wakes.wake().unwrap();
            let snapshot = engine.latest();
            snapshot.applied() == sender.sent()
                && snapshot.health_sample(two, &mut sample)
                && (sample.generation, sample.status) == (generation, Status::Running)
                && sample.press.iter().sum::<u64>() == presses
        });
    };
    runs(&mut engine, &sender, 1, 0);
    let before = counts();
    wakes.wake().unwrap(); // hands a frame of generation 1
    assert!(
        send(&mut sender, set_two(1, Rate::Sixty), &[]),
        "output 2 changes rate on its existing lane"
    );
    sender
        .send(Command::SetChannel { channel, value: 0 })
        .unwrap();
    runs(&mut engine, &sender, 2, 1);
    assert_eq!(
        counts(),
        before,
        "allocation or free during a reconfigure that keeps the lane"
    );
    // A refused restart keeps the old generation and its press history.
    // A successful restart serves the first press of a new generation.
    for (hand_back, result, generation, presses) in [
        (
            false,
            Err(Refusal::CannotOpen {
                why: engine::OpenFailure::Device { with: None },
            }),
            2,
            2,
        ),
        (true, Ok(()), 3, 1),
    ] {
        let Begun::Opening(restart) = begin(&mut sender, set_two(2, Rate::Sixty), &[]).unwrap()
        else {
            panic!("a longer route needs new boxes");
        };
        let before = counts();
        wakes.wake().unwrap();
        assert_eq!(
            counts(),
            before,
            "checking for device reuse allocated or freed"
        );

        engine.stall_reclamation(!hand_back);
        let opened = restart.open();
        // Count both the refusal and the accepted switch through the next press.
        engine.stall_reclamation(true);
        let before = counts();
        assert_eq!(sender.finish(opened), result.map_err(Unsent::Refused));
        sender
            .send(Command::SetChannel { channel, value: 73 })
            .unwrap();
        runs(&mut engine, &sender, generation, presses);
        assert_eq!(counts(), before, "allocation or free after {result:?}");
    }
    // Let the tick install the new lane before the blocking worker delivers its
    // device. The prepared boxes retain a press through the handoff.
    let Begun::Opening(opening) = begin(&mut sender, set_two(1, Rate::Sixty), &[]).unwrap() else {
        panic!("a shorter run needs a new lane");
    };
    wakes.wake().unwrap();
    engine.stall_reclamation(false);
    let ready = opening.open();
    engine.stall_reclamation(true);
    let before = counts();
    let handoff = sender.publish_output(ready).unwrap().unwrap();
    assert!(matches!(
        sender.begin(set_two(2, Rate::Sixty), &[]),
        Err(Refusal::Opening)
    ));
    sender
        .send(Command::SetChannel { channel, value: 91 })
        .unwrap();
    wakes.wake().unwrap();
    handoff.wait();
    runs(&mut engine, &sender, 4, 1);
    assert_eq!(
        counts(),
        before,
        "allocation or free during the device handoff"
    );
}

/// Keep a write in flight across six due wakes. This fixes the order of T2, T3,
/// T6, T7 and T9 independently of how the system schedules the output worker.
fn output_cutover() {
    use engine::{Device, Outcome, OutputNumber};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};

    struct Adapter {
        byte: Arc<AtomicU8>,
        release: Arc<AtomicBool>,
    }
    impl Device for Adapter {
        fn take(&mut self, frame: &[u8]) -> Outcome {
            self.byte.store(frame[0], Ordering::Release);
            if frame[0] == 17 {
                mock::wait_until("release the old write", || {
                    self.release.load(Ordering::Acquire)
                });
            }
            Outcome::Accepted
        }
    }
    let byte = Arc::new(AtomicU8::new(0));
    let release = Arc::new(AtomicBool::new(false));
    let open = {
        let byte = Arc::clone(&byte);
        let release = Arc::clone(&release);
        Box::new(move |_| {
            Ok(Box::new(Adapter {
                byte: Arc::clone(&byte),
                release: Arc::clone(&release),
            }) as Box<dyn Device>)
        })
    };
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
    wakes.hold().unwrap();
    let output = OutputNumber::try_from(1).unwrap();
    let set = |first| Command::SetOutput {
        output,
        kind: engine_core::TEST_STREAM_KIND,
        universes: RunNumbers { first, count: 1 },
        rate: Some(Rate::Sixty),
    };
    let press = |universe, value| Command::SetChannel {
        channel: ChannelNumbers {
            universe,
            address: 1,
        },
        value,
    };
    let counts = || (counting::allocations(), counting::frees());
    sender.send(press(1, 11)).unwrap();
    sender.send(set(1)).unwrap();
    let at = wakes.wake().unwrap();
    mock::wait_until("the first run sends", || byte.load(Ordering::Acquire) == 11);
    let Begun::Opening(opening) = sender.begin(set(2), &[]).unwrap() else {
        panic!("a changed run needs a new lane");
    };
    wakes.wake_at(at).unwrap();
    let prepared = opening.open();
    engine.stall_reclamation(true);

    // T2 and T3: the old run sends and then counts the new byte before publication.
    let before = counts();
    sender.send(press(1, 12)).unwrap();
    let at = wakes.wake().unwrap();
    mock::wait_until("the old run counts its second frame", || {
        engine.latest();
        wakes.wake_at(at).unwrap();
        engine
            .latest()
            .output(output)
            .is_some_and(|out| out.universes.first() == 1 && out.counters.accepted == 2)
    });
    assert_eq!(byte.load(Ordering::Acquire), 12);
    assert_eq!(counts(), before, "T2 and T3");

    sender.send(press(1, 17)).unwrap();
    wakes.wake().unwrap();
    mock::wait_until("the old write is in flight", || {
        byte.load(Ordering::Acquire) == 17
    });
    let handoff = sender.publish_output(prepared).unwrap().unwrap();
    // T6 and T7: more frames than boxes on the held lane, only the old run visible.
    let before = counts();
    for marker in 26..=31 {
        sender.send(press(2, marker)).unwrap();
        engine.latest();
        wakes.wake().unwrap();
        assert_eq!(
            engine
                .latest()
                .output(output)
                .expect("output is attached")
                .universes
                .first(),
            1
        );
        assert_eq!(byte.load(Ordering::Acquire), 17);
    }
    assert_eq!(counts(), before, "T6 and T7");
    release.store(true, Ordering::Release);
    assert!(handoff.wait(), "T8 accepts the new run");
    mock::wait_until("the new lane sends the newest held frame", || {
        byte.load(Ordering::Acquire) == 31
    });

    // T9: the first wake after the device returns collects and publishes the new run.
    let before = counts();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(
        engine
            .latest()
            .output(output)
            .expect("output is attached")
            .universes
            .first(),
        2
    );
    assert_eq!(counts(), before, "T9");

    // T13: stop while a second cutover holds a due frame. Thread exit can
    // free on the worker or reclaimer; count all allocations and tick frees.
    engine.stall_reclamation(false);
    let Begun::Opening(opening) = sender.begin(set(1), &[]).unwrap() else {
        panic!("returning to the first run needs a new lane");
    };
    let at = wakes.wake().unwrap();
    let prepared = opening.open();
    engine.stall_reclamation(true);
    release.store(false, Ordering::Release);
    sender.send(press(2, 17)).unwrap();
    wakes.wake_at(at + Rate::Sixty.period()).unwrap();
    mock::wait_until("the last write is in flight", || {
        byte.load(Ordering::Acquire) == 17
    });
    let handoff = sender.publish_output(prepared).unwrap().unwrap();
    wakes.wake().unwrap();
    let tick_counts = || (counting::allocations(), counting::tick_frees());
    let before = tick_counts();
    sender.stop_outputs();
    release.store(true, Ordering::Release);
    assert!(!handoff.wait(), "T13 cancels the new run");
    wakes.wake().unwrap();
    assert_eq!(
        byte.load(Ordering::Acquire),
        17,
        "a held frame went after stop"
    );
    assert_eq!(tick_counts(), before, "T13");

    // Joining runs the tick's terminal transition. The runtime releases its
    // thread bookkeeping even for an empty desk. Compare the two joins.
    let joined = |engine| {
        let before = tick_counts();
        counting::uncounted(|| drop(engine));
        let after = tick_counts();
        (after.0 - before.0, after.1 - before.1)
    };
    let stopping_cutover = joined(engine);
    let (idle, _sender, held) =
        Engine::start_stepped(Universes::new(2).unwrap(), Box::new(outputs::open)).unwrap();
    held.hold().unwrap();
    held.wake().unwrap();
    assert_eq!(
        stopping_cutover,
        joined(idle),
        "T13 on the joined tick thread"
    );
}

/// Starts look 1 on a known beat and releases it while the caller's counters run.
fn beat_launch(
    engine: &mut Engine,
    sender: &mut Sender,
    wakes: &engine::Wakes,
    tap_at: Duration,
) -> Duration {
    use engine::{Bpm, PlayState, When};

    assert!(send(
        sender,
        Command::SetInternalTempo {
            bpm: Bpm::new(120).unwrap(),
        },
        &[],
    ));
    assert!(send(sender, Command::TapTempo, &[]));
    wakes.set_time(tap_at + Duration::from_millis(250));
    let Ok(Begun::Started { play }) = begin(
        sender,
        Command::StartLook {
            look: 1,
            rank: Rank::Autopilot,
            when: When::Beat,
            usage: Default::default(),
        },
        &[],
    ) else {
        panic!("look 1 must wait for a beat");
    };

    // At 120 BPM the next beat is 500 ms after the tap.
    let beat_at = tap_at + Duration::from_millis(500);
    for (ms, playing, red) in [(250, false, 0), (499, false, 0), (500, true, 1)] {
        engine.latest();
        wakes.wake_at(tap_at + Duration::from_millis(ms)).unwrap();
        let picture = engine.latest();
        let state = picture
            .play_at(play.slot())
            .filter(|p| p.play == play && p.rank == Rank::Autopilot)
            .map(|p| p.state);
        if playing {
            assert_eq!(
                state,
                Some(PlayState::Playing),
                "the play starts on the beat"
            );
        } else {
            assert!(
                matches!(state, Some(PlayState::Waiting { .. })),
                "the play waits at {ms} ms after the tap: {state:?}"
            );
        }
        assert_eq!(picture.sent(1, 1), red, "red at {ms} ms after the tap");
    }

    assert!(send(sender, Command::ReleaseHold { play }, &[]));
    engine.latest();
    wakes.wake_at(beat_at).unwrap();
    let picture = engine.latest();
    assert!(
        picture.play_at(play.slot()).is_none(),
        "the play is released"
    );
    assert_eq!(picture.sent(1, 1), 0, "no red after release");
    beat_at
}

/// Queue two replacement revisions while every once-use crosses its end between wakes.
fn linked_ends() {
    use engine_core::{PLAYS, PlayState, Repeat, Sequence, SequenceItem, Use, When};
    use std::sync::Arc;

    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::new(1).unwrap(), Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let name = text("once");
    let strip = Target::Fixture { fixture: 1 };
    // A red marker: the strip has no dimmer, so a brightness alone offers nothing.
    let leaf = |marker: u16, target| Command::PutStep {
        look: 0,
        name,
        step: Step {
            target,
            values: Light {
                colour: Some(Rgb {
                    red: marker << 8,
                    green: 0,
                    blue: 0,
                }),
                ..Light::DARK
            },
        }
        .into(),
    };
    let red = |snapshot: &engine::Snapshot, light: u16| snapshot.sent(1, 3 * light - 2);
    let start = |sender: &mut Sender, slot: usize, rank| match begin(
        sender,
        Command::StartLook {
            look: slot as u16 + 1,
            rank,
            when: When::Now,
            usage: Use {
                repeat: Repeat::Once,
                ..Default::default()
            },
        },
        &[],
    ) {
        Ok(Begun::Started { play }) => play,
        _ => panic!("once-use must start"),
    };
    sender
        .send(Command::PatchStrip {
            name,
            pixels: Pixels::try_from(93).unwrap(),
            color: Color::Rgb,
            at: ChannelNumbers {
                universe: 1,
                address: 1,
            },
        })
        .unwrap();
    sender.send(leaf(0, strip)).unwrap();
    let sequence = Sequence::new(&[SequenceItem::default()]).unwrap();
    for look in 1..=PLAYS as u16 {
        sender
            .send(Command::PutSequence {
                look,
                name,
                sequence,
            })
            .unwrap();
    }
    // Warm the worker threads and wait for a complete return trip before counting.
    let old = Arc::downgrade(&sender.looks().plan(1).unwrap());
    let prime = start(&mut sender, 0, Rank::Manual);
    sender.send(Command::ReleaseHold { play: prime }).unwrap();
    sender.send(leaf(1, strip)).unwrap();
    let at = wakes.wake().unwrap();
    mock::wait_until("the priming plan was never reclaimed", || {
        old.strong_count() == 0
    });

    // Each one-item root reserves two samples of eleven visits per pixel.
    // This is the largest common strip all 32 of these sequences can play.
    let root_work = looks::play_work(sender.looks().plan(1).unwrap().work());
    assert!(root_work * PLAYS <= looks::WORK_LIMIT);
    assert!(root_work * PLAYS + (root_work / 93) * PLAYS > looks::WORK_LIMIT);
    let counters = || (counting::allocations(), counting::tick_frees());
    let before = counters();
    let mut at = beat_launch(&mut engine, &mut sender, &wakes, at);
    let mut previous = [prime; PLAYS];
    let mut value = 1;
    // (rank, what a stopped Show or Autopilot play leaves, release one first). Kept: an
    // Autopilot play under Stay. A Manual one, a pad's once look, leaves nothing under any
    // rules (#416).
    for (rank, other_end, release_first) in [
        (Rank::Autopilot, OtherEnd::Stay, false),
        (Rank::Manual, OtherEnd::Stay, false),
        (Rank::Show, OtherEnd::Reveal, true),
        (Rank::Show, OtherEnd::Reveal, false),
    ] {
        let rules = MixRules {
            other_end,
            ..MixRules::default()
        };
        assert!(send(&mut sender, Command::SetMixRules { rules }, &[]));
        let ids: [PlayId; PLAYS] = std::array::from_fn(|slot| start(&mut sender, slot, rank));
        engine.latest();
        wakes.wake_at(at).unwrap();
        assert_eq!(engine.latest().active_plays().count(), PLAYS);
        assert!(
            engine
                .latest()
                .active_plays()
                .all(|p| p.state == PlayState::Playing && ids.contains(&p.play))
        );
        if rank == Rank::Show {
            for (fresh, old) in ids.iter().zip(previous) {
                assert_eq!(fresh.slot, old.slot);
                assert_ne!(fresh.generation, old.generation);
            }
        }
        let sent = sender.sent();
        let extra_root = Command::StartLook {
            look: 0,
            rank,
            when: When::Now,
            usage: Default::default(),
        };
        assert!(matches!(
            begin(&mut sender, extra_root, &[]),
            Err(Refusal::PlayFull)
        ));
        let too_large = Command::SetIntensity {
            target: strip,
            intensity: u16::MAX,
        };
        assert!(matches!(
            begin(&mut sender, too_large, &[]),
            Err(Refusal::WorkLimit)
        ));
        assert_eq!(sender.sent(), sent);
        // Stall retirement on the last pass, before its swaps and all 32 ends.
        let stall = rank == Rank::Show && !release_first;
        if stall {
            engine.stall_reclamation(true);
            assert!(send(&mut sender, leaf(value + 3, strip), &[]));
            engine.latest();
            wakes.wake_at(at).unwrap();
            let live = engine.latest();
            assert_eq!(live.active_plays().count(), PLAYS);
            assert!(
                (1..=93).all(|light| u16::from(red(live, light)) == value + 3),
                "the replacement lights every pixel while the 32 plays are still running"
            );
        }
        let sent = sender.sent();
        at += Duration::from_secs(2);
        wakes.set_time(at);
        for next in [value + 1, value + 2] {
            assert!(send(&mut sender, leaf(next, strip), &[]));
        }
        // Let the front forget one Show generation before the queued swaps arrive.
        // Only the tick now owns its superseded middle plan.
        if release_first {
            assert!(send(
                &mut sender,
                Command::ReleaseHold { play: ids[0] },
                &[]
            ));
        }
        // The two revisions queue one swap per root. Fill the remaining FIFO
        // exactly; a refused Blackout changes nothing.
        for _ in (sender.sent() - sent) as usize..engine::QUEUE {
            assert!(send(&mut sender, Command::SetMaster { level: 255 }, &[]));
        }
        let full = sender.sent();
        assert!(matches!(
            begin(&mut sender, Command::Blackout { on: true }, &[]),
            Err(Refusal::QueueFull)
        ));
        assert_eq!(sender.sent(), full);
        engine.latest();
        wakes.wake_at(at).unwrap();
        let snapshot = engine.latest();
        assert_eq!(snapshot.applied(), full);
        if rank != Rank::Manual && other_end == OtherEnd::Stay {
            assert_eq!(snapshot.active_plays().count(), PLAYS);
            assert!(snapshot.active_plays().all(|p| p.state == PlayState::Kept));
            assert!((1..=93).all(|light| u16::from(red(snapshot, light)) == value));
            for play in ids {
                assert!(send(&mut sender, Command::ReleaseHold { play }, &[]));
            }
        } else {
            assert_eq!(snapshot.active_plays().count(), 0);
            assert!((1..=93).all(|light| red(snapshot, light) == 0));
        }
        if stall {
            engine.stall_reclamation(false);
        }
        previous = ids;
        value += 2;
    }
    // Shrink the plans to one pixel before testing the independent retirement
    // slot limit. All generations that ended must be reusable.
    assert!(send(
        &mut sender,
        leaf(value, Target::Light { light: 1 }),
        &[]
    ));
    for (slot, old) in previous.iter().enumerate() {
        let fresh = start(&mut sender, slot, Rank::Show);
        assert_eq!(fresh.slot, old.slot);
        assert_ne!(fresh.generation, old.generation);
    }
    wakes.wake_at(at).unwrap();
    assert_eq!(
        counters(),
        before,
        "linked ends allocated or freed on the tick"
    );
    // Each live play holds one return place. With the tick paused, every restart
    // reserves another until these commands fill all the remaining places.
    let restart = Command::StartLook {
        look: 1,
        rank: Rank::Show,
        when: When::Now,
        usage: Default::default(),
    };
    for _ in PLAYS..engine::QUEUE + engine::MAX_OUTPUTS {
        mock::wait_until(
            "a once-end plan swap never returned its place",
            || match sender.send(restart) {
                Ok(()) => true,
                Err(Unsent::Refused(Refusal::QueueFull)) => false,
                Err(reason) => panic!("restart refused: {reason:?}"),
            },
        );
    }
    assert_eq!(
        sender.send(restart),
        Err(Unsent::Refused(Refusal::QueueFull))
    );
    wakes.run();
}

/// Every grab entry live (992), then `ReleaseAll`; then a burst of a grab and its
/// release on 100 lights in one frame. The tick lets each box go without freeing it: the
/// front keeps its own until the tick applied the command that let the box go.
fn every_grab_let_go() {
    use engine_core::GRABS;

    let universes = Universes::new(6).unwrap();
    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(universes, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let all = RunNumbers { first: 1, count: 6 };
    mock::attach(&mut sender, universes, 1, all, Rate::Sixty);
    let pixels = u16::try_from(GRABS).unwrap();
    let strip = Command::PatchStrip {
        name: text("grabs"),
        pixels: Pixels::try_from(pixels).unwrap(),
        color: Color::Rgb,
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
    };
    let patched = begin(&mut sender, strip, &[]);
    assert!(
        matches!(patched, Ok(Begun::Patched { .. })),
        "{:?}",
        patched.err()
    );
    let red = |light| Command::SetColour {
        target: Target::Light { light },
        red: u16::MAX,
        green: 0,
        blue: 0,
    };
    let release = |light| Command::ReleaseColour {
        target: Target::Light { light },
    };
    // The red byte of pixel `light` (from 1).
    let shown = |engine: &mut Engine, light: u16| {
        let index = 3 * (light - 1);
        engine.latest().sent(index / 512 + 1, index % 512 + 1)
    };
    // Warm the tick on one grab and its release.
    assert!(send(&mut sender, red(1), &[]));
    assert!(send(&mut sender, release(1), &[]));
    engine.latest(); // asked before the wake: the next read is its frame
    wakes.wake().unwrap();
    engine.latest();

    let counters = || (counting::allocations(), counting::tick_frees());
    let before = counters();
    for light in 1..=pixels {
        assert!(
            send(&mut sender, red(light), &[]),
            "light {light} is grabbed"
        );
        if light % 128 == 0 {
            engine.latest(); // asked before the wake: the next read is its frame
            wakes.wake().unwrap();
        }
    }
    engine.latest(); // asked before the wake: the next read is its frame
    wakes.wake().unwrap();
    let held = counting::uncounted(|| sender.held_lights().len());
    assert_eq!(held, GRABS, "every grab entry is live");
    assert_eq!([1, pixels].map(|light| shown(&mut engine, light)), [255; 2]);
    assert!(send(&mut sender, Command::ReleaseAll, &[]));
    engine.latest(); // asked before the wake: the next read is its frame
    wakes.wake().unwrap();
    assert_eq!([1, pixels].map(|light| shown(&mut engine, light)), [0; 2]);
    // A grab and its release in one frame, 100 times.
    for light in 1..=100 {
        assert!(send(&mut sender, red(light), &[]));
        assert!(send(&mut sender, release(light), &[]));
    }
    engine.latest(); // asked before the wake: the next read is its frame
    wakes.wake().unwrap();
    assert_eq!([1, 100].map(|light| shown(&mut engine, light)), [0; 2]);
    assert_eq!(
        counters(),
        before,
        "letting the grabs go allocated or freed on the tick"
    );
    wakes.run();
}

/// C4: apply each kind of output edit while another output has a held schedule.
fn output_edits_during_a_cutover() {
    struct Sink;
    impl engine::Device for Sink {
        fn take(&mut self, _: &[u8]) -> engine::Outcome {
            engine::Outcome::Accepted
        }
    }
    let (engine, mut sender, wakes) =
        Engine::start_stepped(Universes::new(2).unwrap(), Box::new(|_| Ok(Box::new(Sink))))
            .unwrap();
    wakes.hold().unwrap();
    let set = |number, kind, first, rate| Command::SetOutput {
        output: OutputNumber::try_from(number).unwrap(),
        kind,
        universes: RunNumbers { first, count: 1 },
        rate: Some(rate),
    };
    let open = |sender: &mut Sender, command| {
        let Begun::Opening(opening) = sender.begin(command, &[]).unwrap() else {
            panic!("an added or shifted run needs a lane");
        };
        opening
    };
    let check_wake = |row| {
        engine.stall_reclamation(true);
        let counts = || (counting::allocations(), counting::tick_frees());
        let before = counts();
        wakes.wake().unwrap();
        assert_eq!(counts(), before, "{row}");
        engine.stall_reclamation(false);
    };
    let first_kind = engine_core::TEST_STREAM_KIND;
    let second_kind = engine_core::TEST_KIND;
    sender.send(set(1, first_kind, 1, Rate::Thirty)).unwrap();
    wakes.wake().unwrap();
    let switch = open(&mut sender, set(1, first_kind, 2, Rate::FortyFour));
    wakes.wake().unwrap();
    let first = sender.publish_output(switch.open()).unwrap().unwrap();
    wakes.wake().unwrap(); // T6

    let add = open(&mut sender, set(2, second_kind, 1, Rate::FortyFour));
    sender.finish(add.open()).unwrap();
    check_wake("E1: attach a device during a switch");
    sender.send(set(2, second_kind, 1, Rate::Thirty)).unwrap();
    wakes.wake().unwrap();
    sender
        .send(set(2, second_kind, 1, Rate::FortyFour))
        .unwrap();
    check_wake("E2: change the rate without a new device during a switch");
    let shift = open(&mut sender, set(2, second_kind, 2, Rate::FortyFour));
    let second = sender.publish_output(shift.open()).unwrap().unwrap();
    check_wake("E3: apply T6 of the second output during a switch");

    assert!(first.wait());
    assert!(second.wait());
    wakes.wake().unwrap(); // T9
}
