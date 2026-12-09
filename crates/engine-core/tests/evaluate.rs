//! From the unit tests of `evaluate`, through the public API.

use engine_core::*;

const BEAT: u64 = 1 << 32;
const UNIT: u64 = BEAT / 16;

/// A light's parts as the fields of one target: intensity, red, green, blue, pan,
/// tilt, zoom, the three gobo wheels.
const FIELDS: usize = 10;

fn words(light: &Light) -> [Option<u16>; FIELDS] {
    let colour = light.colour;
    let position = light.position;
    let gobo = |wheel: usize| light.gobos.get(wheel).copied().flatten().map(u16::from);
    [
        light.intensity,
        colour.map(|c| c.red),
        colour.map(|c| c.green),
        colour.map(|c| c.blue),
        position.map(|p| p.pan),
        position.map(|p| p.tilt),
        light.zoom,
        gobo(0),
        gobo(1),
        gobo(2),
    ]
}

fn light(words: &[Option<u16>; FIELDS]) -> Light {
    let [intensity, red, green, blue, pan, tilt, zoom, g1, g2, g3] = *words;
    Light {
        intensity,
        colour: red
            .zip(green)
            .zip(blue)
            .map(|((red, green), blue)| Rgb { red, green, blue }),
        position: pan.zip(tilt).map(|(pan, tilt)| Position { pan, tilt }),
        zoom,
        gobos: [g1, g2, g3].map(|g| g.and_then(|g| u8::try_from(g).ok())),
    }
}

/// The old shape of a sample, a light, for the tests written with lights: the gobos
/// cut, and the colour too when it is on a wheel.
trait Lit {
    fn light_at(&self, bindings: &[Binding], at: impl Into<Elapsed>, settings: Use) -> Light;
    fn wheel_at(
        &self,
        bindings: &[Binding],
        at: impl Into<Elapsed>,
        settings: Use,
        wheel: bool,
    ) -> Light;
}

impl Lit for Program<'_> {
    fn light_at(&self, bindings: &[Binding], at: impl Into<Elapsed>, settings: Use) -> Light {
        self.wheel_at(bindings, at, settings, false)
    }

    fn wheel_at(
        &self,
        bindings: &[Binding],
        at: impl Into<Elapsed>,
        settings: Use,
        wheel: bool,
    ) -> Light {
        let fades = [
            true, !wheel, !wheel, !wheel, true, true, true, false, false, false,
        ];
        let target = Sampled {
            bindings,
            fades: &fades,
        };
        let mut out = [None; FIELDS];
        let mut spare = [None; FIELDS * MAX_DEPTH];
        self.sample(target, at, settings, &mut out, &mut spare);
        light(&out)
    }
}

#[derive(Default)]
struct Graph {
    nodes: Vec<Node>,
    items: Vec<Item>,
    words: Vec<Option<u16>>,
    /// Where each node's words start.
    starts: Vec<usize>,
}

impl Graph {
    fn step(&mut self, level: Option<u16>) -> usize {
        self.light(Light {
            intensity: level,
            ..Light::DARK
        })
    }

    fn light(&mut self, values: Light) -> usize {
        self.nodes.push(Node::Step);
        self.starts.push(self.words.len());
        self.words.extend(words(&values));
        self.nodes.len() - 1
    }

    // Each row: referenced node, width in sixteenths, child use, transition percent.
    fn sequence(&mut self, rows: &[(usize, u16, Use, u8)]) -> usize {
        let first = self.items.len();
        let mut measure = 0;
        for &(child, width, settings, transition) in rows {
            measure += u64::from(width) * UNIT;
            self.items.push(Item {
                child,
                end: measure,
                settings,
                transition,
            });
        }
        self.nodes.push(Node::Sequence {
            first,
            count: rows.len(),
            measure,
        });
        self.starts.push(0);
        self.nodes.len() - 1
    }

    fn program(&self, root: usize) -> Program<'_> {
        Program {
            nodes: &self.nodes,
            items: &self.items,
            root,
            words: &self.words,
        }
    }

    fn bindings(&self, index: u16, count: u16) -> Vec<Binding> {
        (0..self.nodes.len())
            .map(|node| Binding {
                node: node as u32,
                index,
                count,
                words: self.starts.get(node).copied().unwrap_or(0) as u32,
            })
            .collect()
    }
}

#[test]
fn sequence_edges_use_the_current_item_and_once_holds_its_left_limit() {
    let mut graph = Graph::default();
    let (a, b, rest) = (
        graph.step(Some(100)),
        graph.step(Some(200)),
        graph.step(None),
    );
    let normal = Use::default();
    let once = Use {
        repeat: Repeat::Once,
        ..normal
    };
    let double = Use {
        speed: Speed::Double,
        ..normal
    };
    let short = graph.sequence(&[(a, 1, normal, 0), (b, 32, normal, 0)]);
    let with_rest = graph.sequence(&[(a, 1, normal, 0), (rest, 32, normal, 0)]);
    let nested = graph.sequence(&[(short, 48, double, 0)]);
    let nested_once = graph.sequence(&[(
        short,
        48,
        Use {
            speed: Speed::Double,
            ..once
        },
        0,
    )]);
    let bindings = graph.bindings(0, 1);
    // Wakes deliberately skip the whole last item in the once/rest rows.
    for (name, root, settings, at, expected, ended) in [
        ("first sixteenth", short, normal, UNIT - 1, Some(100), false),
        ("two beats start", short, normal, UNIT, Some(200), false),
        (
            "two beats end",
            short,
            normal,
            33 * UNIT - 1,
            Some(200),
            false,
        ),
        ("loop edge", short, normal, 33 * UNIT, Some(100), false),
        (
            "once before end",
            short,
            once,
            33 * UNIT - 1,
            Some(200),
            false,
        ),
        ("once at end", short, once, 33 * UNIT, Some(200), true),
        (
            "once ended between wakes",
            short,
            once,
            8 * BEAT,
            Some(200),
            true,
        ),
        ("stop during rest", with_rest, normal, 2 * BEAT, None, false),
        (
            "once ends during rest",
            with_rest,
            once,
            8 * BEAT,
            None,
            true,
        ),
        (
            "double before edge",
            nested,
            normal,
            UNIT / 2 - 1,
            Some(100),
            false,
        ),
        ("double at edge", nested, normal, UNIT / 2, Some(200), false),
        (
            "child wraps within parent item",
            nested,
            normal,
            33 * UNIT / 2,
            Some(100),
            false,
        ),
        (
            "nested once holds through parent item",
            nested_once,
            normal,
            33 * UNIT / 2,
            Some(200),
            false,
        ),
        (
            "half speed root",
            short,
            Use {
                speed: Speed::Half,
                ..normal
            },
            UNIT,
            Some(100),
            false,
        ),
    ] {
        let p = graph.program(root);
        assert_eq!(
            (
                p.light_at(&bindings, at, settings).intensity,
                p.finished(at, settings)
            ),
            (expected, ended),
            "{name}"
        );
    }
}

#[test]
fn sequence_spread_uses_saved_order_for_steps_and_timed_uses() {
    let mut graph = Graph::default();
    let (a, b) = (graph.step(Some(0)), graph.step(Some(1000)));
    let normal = Use::default();
    let spread = Use {
        spread: Percent::MOST,
        ..normal
    };
    let steps = graph.sequence(&[(a, 16, normal, 0), (b, 32, spread, 100)]);
    let timed = graph.sequence(&[(a, 16, normal, 0), (b, 16, normal, 0)]);
    let nested = graph.sequence(&[(timed, 64, spread, 0)]);
    let first = graph.sequence(&[(b, 16, spread, 0)]);
    for (name, root, settings, index, at, expected) in [
        (
            "first light starts fading on edge",
            steps,
            normal,
            0,
            24 * UNIT,
            Some(250),
        ),
        (
            "second holds through delay",
            steps,
            normal,
            1,
            24 * UNIT,
            Some(0),
        ),
        (
            "second fits fade into remaining beat",
            steps,
            normal,
            1,
            40 * UNIT,
            Some(500),
        ),
        (
            "first item has no predecessor during delay",
            first,
            normal,
            1,
            UNIT,
            None,
        ),
        ("first light at its own phase", timed, spread, 0, 0, Some(0)),
        (
            "second light offset by half a pass",
            timed,
            spread,
            1,
            0,
            Some(1000),
        ),
        ("offset loops at measure", timed, spread, 1, BEAT, Some(0)),
        (
            "offset once clamps at measure",
            timed,
            Use {
                repeat: Repeat::Once,
                ..spread
            },
            1,
            BEAT,
            Some(1000),
        ),
        (
            "nested use has its own spread",
            nested,
            normal,
            1,
            BEAT,
            Some(0),
        ),
    ] {
        assert_eq!(
            graph
                .program(root)
                .light_at(&graph.bindings(index, 2), at, settings)
                .intensity,
            expected,
            "{name}"
        );
    }
}

#[test]
fn a_spread_step_fade_rounds_at_the_midpoint_and_at_its_left_limit() {
    let mut graph = Graph::default();
    let dark = graph.step(Some(0));
    let lit = graph.step(Some(1));
    let normal = Use::default();
    let once = Use {
        repeat: Repeat::Once,
        ..normal
    };
    for (percent, transition, count, width) in [
        // Offset 2/3, delay 1/3. At beat 1 the full fade is halfway.
        (100, 100, 3, 16),
        // Offset 1/400, delay 1/300. At beat 1.25 the 50% fade is halfway.
        (1, 50, 8, 20),
    ] {
        let spread = Use {
            spread: Percent::new(percent).unwrap(),
            ..normal
        };
        let fade = graph.sequence(&[(dark, 16, normal, 0), (lit, 16, spread, transition)]);
        let parent = graph.sequence(&[(fade, width, spread, 0)]);
        let mut bindings = graph.bindings(1, 3);
        bindings[fade].count = count;
        for (root, settings, expected) in [(fade, spread, 1), (parent, once, 0)] {
            assert_eq!(
                graph
                    .program(root)
                    .light_at(&bindings, u64::from(width) * UNIT, settings)
                    .intensity,
                Some(expected)
            );
        }
    }
}

#[test]
fn sequence_spread_cuts_on_the_first_clock_count_that_reaches_the_delay() {
    let mut graph = Graph::default();
    let lit = graph.step(Some(1));
    let normal = Use::default();
    let spread = Use {
        spread: Percent::MOST,
        ..normal
    };
    let root = graph.sequence(&[(lit, 16, spread, 0)]);
    for (index, count, expected) in [
        (1, BEAT / 3, None),
        (1, BEAT / 3 + 1, Some(1)),
        (2, 2 * BEAT / 3, None),
        (2, 2 * BEAT / 3 + 1, Some(1)),
    ] {
        assert_eq!(
            graph
                .program(root)
                .light_at(&graph.bindings(index, 3), count, normal)
                .intensity,
            expected
        );
    }
}

#[test]
fn combined_spread_wraps_at_an_exact_child_edge() {
    let mut graph = Graph::default();
    let first = graph.step(Some(100));
    let last = graph.step(Some(200));
    let normal = Use::default();
    let spread = Use {
        spread: Percent::MOST,
        ..normal
    };
    let child = graph.sequence(&[(first, 8, normal, 0), (last, 8, normal, 0)]);
    let parent = graph.sequence(&[(child, 32, spread, 0)]);

    // Parent and child offsets combine to zero, one and two beats.
    // All three lights therefore start in the child's first item.
    let levels = [0, 1, 2].map(|light| {
        graph
            .program(parent)
            .light_at(&graph.bindings(light, 3), 0, spread)
            .intensity
    });
    assert_eq!(levels, [Some(100); 3]);
}

#[test]
fn linked_spread_carries_between_different_targets_at_each_speed() {
    let mut graph = Graph::default();
    let first = graph.step(Some(100));
    let last = graph.step(Some(200));
    let normal = Use::default();
    let spread = Use {
        spread: Percent::MOST,
        ..normal
    };
    let child = graph.sequence(&[(first, 8, normal, 0), (last, 8, normal, 0)]);

    // Parent target 1/9 and child target 1/3: after scaling the parent
    // offset, 2/3 + 1/3 wraps the child exactly on the starting frame.
    for (speed, parent_width, half_beat) in [
        (Speed::Half, 192, 16),
        (Speed::Normal, 96, 8),
        (Speed::Double, 48, 4),
    ] {
        let parent = graph.sequence(&[(child, parent_width, Use { speed, ..spread }, 0)]);
        let fade = graph.sequence(&[(parent, half_beat, spread, 0), (last, 16, normal, 100)]);
        let mut bindings = graph.bindings(1, 3);
        bindings[parent].count = 9;

        let edge = u64::from(half_beat) * UNIT;
        for (root, settings, at, expected) in [
            (parent, spread, 0, 100),
            (parent, spread, edge - 1, 100),
            (parent, spread, edge, 200),
            // The outgoing parent freezes the first item just before the cut.
            (fade, normal, edge, 100),
        ] {
            assert_eq!(
                graph
                    .program(root)
                    .light_at(&bindings, at, settings)
                    .intensity,
                Some(expected),
                "{speed:?} at {at}"
            );
        }
    }
}

#[test]
fn a_tempo_change_preserves_the_exact_sixteenth_edge() {
    use crate::{Bpm, Clock};
    use core::time::Duration;

    let mut graph = Graph::default();
    let first = graph.step(Some(100));
    let second = graph.step(Some(200));
    let normal = Use::default();
    let root = graph.sequence(&[(first, 1, normal, 0), (second, 16, normal, 0)]);
    let program = graph.program(root);
    let bindings = graph.bindings(0, 1);

    // The first 12.5 ms at 120 BPM provide 0.025 beat. Another 37.5 ms at
    // 60 BPM adds 0.0375 beat, so the item changes at exactly 50 ms.
    let clock = Clock::START
        .set_feed(Bpm::new(120).unwrap())
        .settle(Duration::from_micros(12_500))
        .set_feed(Bpm::new(60).unwrap());
    let actual = [49_999, 50_000, 50_001].map(|micros| {
        let elapsed = clock.elapsed_at(Duration::from_micros(micros));
        (
            elapsed >= UNIT,
            program.light_at(&bindings, elapsed, normal).intensity,
        )
    });
    assert_eq!(
        actual,
        [(false, Some(100)), (true, Some(200)), (true, Some(200))]
    );
}

#[test]
fn sequence_transitions_freeze_the_outgoing_child_and_follow_the_incoming_child() {
    let mut graph = Graph::default();
    let normal = Use::default();
    let (a, b, c, d) = (
        graph.step(Some(0)),
        graph.step(Some(24000)),
        graph.step(Some(36000)),
        graph.step(Some(52000)),
    );
    let outgoing = graph.sequence(&[(a, 16, normal, 0), (b, 16, normal, 100)]);
    let incoming = graph.sequence(&[(c, 1, normal, 0), (d, 16, normal, 100)]);
    let parent = graph.sequence(&[(outgoing, 24, normal, 0), (incoming, 16, normal, 100)]);
    let exactly = graph.sequence(&[(outgoing, 32, normal, 0), (c, 16, normal, 100)]);
    let wraps = graph.sequence(&[(a, 16, normal, 100), (b, 16, normal, 0)]);
    let bindings = graph.bindings(0, 1);
    for (name, root, at, expect) in [
        ("outgoing moves", parent, 20 * UNIT, 6000),
        ("outgoing at edge inside its fade", parent, 24 * UNIT, 12000),
        (
            "frozen 12000 blended halfway to current 43000",
            parent,
            32 * UNIT,
            27500,
        ),
        (
            "both children at transition end",
            parent,
            40 * UNIT - 1,
            51000,
        ),
        (
            "child ends exactly on wrap, left limit is 24000",
            exactly,
            32 * UNIT,
            24000,
        ),
        ("no predecessor on first pass", wraps, 8 * UNIT, 0),
        ("loop uses last item at edge", wraps, 32 * UNIT, 24000),
        ("loop transition progresses", wraps, 40 * UNIT, 12000),
    ] {
        assert_eq!(
            graph
                .program(root)
                .light_at(&bindings, at, normal)
                .intensity,
            Some(expect),
            "{name}"
        );
    }
}

#[test]
fn sequence_falls_through_outside_a_childs_targets() {
    let mut graph = Graph::default();
    let normal = Use::default();
    let (a, b) = (graph.step(Some(40)), graph.step(Some(70)));
    let root = graph.sequence(&[(a, 16, normal, 0), (b, 16, normal, 100)]);
    for (missing, at, expected) in [
        (a, 0, None),
        (a, BEAT, Some(70)), // a new property enters immediately
        (b, BEAT, None),     // a property omitted by the incoming look falls through
        (root, 0, None),
    ] {
        let mut bindings = graph.bindings(0, 1);
        bindings.retain(|b| b.node as usize != missing);
        assert_eq!(
            graph
                .program(root)
                .light_at(&bindings, at, normal)
                .intensity,
            expected
        );
    }
}

#[test]
fn sequence_only_blends_common_continuous_properties() {
    let mut graph = Graph::default();
    let normal = Use::default();
    let rgb = |red| Rgb {
        red,
        green: 0,
        blue: 0,
    };
    let start = Light {
        intensity: Some(50),
        colour: Some(rgb(300)),
        position: Some(Position { pan: 20, tilt: 40 }),
        gobos: [Some(1), None, None],
        ..Light::DARK
    };
    let end = Light {
        colour: Some(rgb(600)),
        zoom: Some(0),
        position: Some(Position { pan: 40, tilt: 10 }),
        gobos: [Some(3), None, None],
        ..Light::DARK
    };
    let a = graph.light(start);
    let b = graph.light(end);
    let root = graph.sequence(&[(a, 16, normal, 0), (b, 16, normal, 100)]);
    for (wheel, at, red, pan, tilt) in [
        (false, BEAT, 300, 20, 40),
        (true, BEAT, 600, 20, 40),
        (false, BEAT + BEAT / 2, 450, 30, 25),
        (true, BEAT + BEAT / 2, 600, 30, 25),
    ] {
        let bindings = graph.bindings(0, 1);
        assert_eq!(
            graph.program(root).wheel_at(&bindings, at, normal, wheel),
            Light {
                colour: Some(rgb(red)),
                position: Some(Position { pan, tilt }),
                ..end
            },
            "wheel {wheel}, at {at}"
        );
    }
}
