//! The Clock of the engine program (`../engine/1-time.vm`) against the Clock of the engine
//! of today (`crates/engine-core/src/clock.rs`): the same settles, taps, releases, feed
//! tempos, feed lists, locks and heard beats, and after each one the same grid, elapsed
//! count, pace, driver, source, crossings and next beats. Evidence for #519, Phase 1.
//!
//! The first test uses `engine_core::Clock`. The second uses `old_clock::Clock`: the same
//! source file with the parts that `engine-core` does not export (`oracle/Cargo.toml`).

use std::time::Duration;
use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine};
use vm_reference::{program, sexp};

struct Gen(u64);
impl Gen {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    /// How far the next stamp is: a musical time, or a limit of the tap rules.
    fn jump(&mut self) -> u64 {
        match self.below(16) {
            0 => self.below(50_000_000),
            1 => 200_000_000 + self.below(1_900_000_000),
            2 => 1_900_000_000 + self.below(300_000_000),
            3 => self.below(20_000_000_000),
            4 => 0,
            5 => 199_999_999,
            6 => 200_000_000,
            7 => 2_000_000_000,
            8 => 2_000_000_001,
            9 => 2_000_000_002,
            _ => 300_000_000 + self.below(700_000_000),
        }
    }
}

/// The block of the Clock as the engine program has it, and a port that reads it.
const PROBE: &str = r#"
  (port settle (rec)) (port tap (rec)) (port release (rec)) (port feed (int 30 300))
  (port feeds feeds) (port lock (rec (f (int 0 4)) (t lock)))
  (port beat (rec (f (int 0 4)) (t tempo)))
  (port probe (rec (b asked) (t time) (e time)))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k
    (cell c clock (rec (now 0) (sent 0)
      (origin (rec (from 0) (elapsed (rec (whole 0) (part 0))) (grid (rec (whole 0) (part 0)))
                   (tempo (rec (span 60000000000) (beats 124)))))
      (dating (tag dating current)) (changed 0) (feed 124)
      (feeds (rec (slots (arr 0 0 0 0 0)) (len 1))) (locks (build i 5 (tag lock none)))
      (anchor (tag anchor none)) (source (tag tempo-source feed))))
    (cell grid u64 0) (cell elapsed u64 0) (cell later u64 0) (cell earlier u64 0) (cell cross far 0)
    (cell reached bool false) (cell source tempo-source (tag tempo-source feed))
    (cell pace (int 0 3) 0) (cell driver driver (tag driver none))
    (cell n0 opt-beat (tag opt-beat none)) (cell n1 opt-beat (tag opt-beat none))
    (cell n2 opt-beat (tag opt-beat none))
    (each (set c (call settle (cell c) sent)))
    (on tap x (set c (call tap (cell c))))
    (on release x (set c (call release (cell c))))
    (on feed x (set c (call set-feed (cell c) x)))
    (on feeds x (if (call feeds-valid x) ((set c (call set-feeds (cell c) (call feeds-clean x)))) ()))
    (on lock x
      (if (match (get x t) (none u true) (some t (call tempo-valid t)))
        ((set c (call lock (cell c) (get x f) (get x t))))
        ()))
    (on beat x
      (if (call tempo-valid (get x t))
        ((set c (call beat (cell c) (get x f) sent (get x t))))
        ()))
    (on probe x
      (set grid (call grid (cell c)))
      (set elapsed (get (get (call beat-at (cell c) (get (cell c) now)) count) whole))
      (set later (get (get (call beat-at (cell c) (get x t)) count) whole))
      (set earlier (get (get (call beat-at (cell c) (get x e)) count) whole))
      (set cross (call crossing (cell c) (get x b)))
      (set reached (call reached (cell c) (get x b)))
      (set source (call source-now (cell c)))
      (set pace (call pace (cell c)))
      (set driver (call driving (cell c)))
      (set n0 (call next (cell c) 0))
      (set n1 (call next (cell c) 1))
      (set n2 (call next (cell c) 2))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))
"#;

fn int(v: &Value) -> i128 {
    match v {
        Value::Int(i) => *i,
        other => panic!("not a number: {other:?}"),
    }
}

fn some(v: &Value) -> Option<u64> {
    match v {
        Value::Variant(tag, value) if tag == "some" => Some(int(value) as u64),
        _ => None,
    }
}

/// The words of a state that both sides have: each number, and each name of a case.
const CASES: [(&str, &str); 7] = [
    ("none", "None"),
    ("some", "Some"),
    ("current", "Current"),
    ("lapsed", "Lapsed"),
    ("feed", "Feed"),
    ("one-tap", "OneTap"),
    ("tapped", "Tapped"),
];

/// The state of the Clock of the program as a list of words.
fn state(v: &Value) -> Vec<String> {
    fn walk(v: &Value, out: &mut Vec<String>) {
        match v {
            Value::Int(i) => out.push(i.to_string()),
            Value::Bool(b) => out.push(b.to_string()),
            Value::Rec(fields) => fields.iter().for_each(|(_, field)| walk(field, out)),
            Value::Arr(items) => items.iter().for_each(|item| walk(item, out)),
            Value::Variant(tag, value) => {
                let case = CASES.iter().find(|(mine, _)| mine == tag).unwrap();
                out.push(case.1.to_string());
                walk(value, out);
            }
        }
    }
    let mut out = Vec::new();
    walk(v, &mut out);
    out
}

/// The state that the old Clock prints (`{:?}`) as the same list of words. A time is
/// printed with a unit ("1.5s", "20ms"): here it is a number of nanoseconds.
fn printed(text: &str) -> Vec<String> {
    const FEEDS: [&str; 5] = ["Tap", "Audio", "MidiClock", "VirtualDJ", "Timecode"];
    let chars: Vec<char> = text.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let from = i;
        if chars[i].is_ascii_digit() {
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            let number: String = chars[from..i].iter().collect();
            let unit_from = i;
            while i < chars.len() && (chars[i].is_alphabetic() || chars[i] == 'µ') {
                i += 1;
            }
            let unit: String = chars[unit_from..i].iter().collect();
            let digits = match unit.as_str() {
                "" => {
                    out.push(number);
                    continue;
                }
                "ns" => 0,
                "µs" => 3,
                "ms" => 6,
                "s" => 9,
                other => panic!("the unit {other} in {text}"),
            };
            let (whole, part) = number.split_once('.').unwrap_or((&number, ""));
            assert!(part.len() <= digits, "{number}{unit}");
            let nanos = format!("{whole}{part:0<digits$}").parse::<u128>().unwrap();
            out.push(nanos.to_string());
        } else if chars[i].is_alphabetic() {
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let word: String = chars[from..i].iter().collect();
            let is_field = chars.get(i) == Some(&':');
            if let Some(feed) = FEEDS.iter().position(|feed| *feed == word) {
                out.push(feed.to_string());
            } else if !is_field && CASES.iter().any(|(_, theirs)| *theirs == word) {
                out.push(word);
            }
        } else {
            i += 1;
        }
    }
    out
}

fn unit() -> Value {
    Value::Rec(Vec::new())
}

fn tagged(tag: &str, value: Value) -> Value {
    Value::Variant(tag.into(), Box::new(value))
}

fn rec(fields: &[(&str, Value)]) -> Value {
    Value::Rec(
        fields
            .iter()
            .map(|(n, v)| (n.to_string(), v.clone()))
            .collect(),
    )
}

fn tempo(span: u64, beats: u64) -> Value {
    rec(&[
        ("span", Value::Int(span.into())),
        ("beats", Value::Int(beats.into())),
    ])
}

fn machine() -> Machine {
    let time = std::fs::read_to_string("../engine/1-time.vm").unwrap();
    let text = format!("(program probe {time} {PROBE})");
    let parsed = sexp::parse(&text).unwrap();
    Machine::start(program::load(&parsed[0]).unwrap(), 8)
}

/// One entry in its own wake, at the frame time `now`.
fn give(machine: &mut Machine, now: u64, queue: u32, stamp: u64, port: &str, value: Value) {
    let item = Entry::Item {
        stamp: i128::from(stamp),
        port: port.into(),
        value,
        owes: None,
    };
    machine
        .wake(i128::from(now), vec![(queue, vec![item])])
        .unwrap();
    assert_eq!(
        machine.counts.get("refused-item").copied().unwrap_or(0),
        0,
        "{port}"
    );
}

/// Ask the program for what it tells of its Clock, and state each answer of the old Clock.
macro_rules! same {
    ($machine:expr, $clock:expr, $generator:expr, $now:expr, $context:expr, $source:path) => {{
        let near = $clock.grid() >> 32;
        let asked = near + $generator.below(6);
        let later = $now + $generator.below(5_000_000_000);
        let earlier = $now.saturating_sub($generator.below(5_000_000_000));
        let probe = rec(&[
            ("b", Value::Int(asked.into())),
            ("t", Value::Int(later.into())),
            ("e", Value::Int(earlier.into())),
        ]);
        give(&mut $machine, $now, 5, $now, "probe", probe);
        let cell = |name: &str| $machine.cells[&("k".to_string(), name.to_string())].clone();
        let context = $context;
        assert_eq!(int(&cell("grid")) as u64, $clock.grid(), "grid, {context}");
        assert_eq!(
            int(&cell("elapsed")) as u64,
            $clock.elapsed_now(),
            "elapsed, {context}"
        );
        assert_eq!(
            int(&cell("later")) as u64,
            $clock.elapsed_at(Duration::from_nanos(later)),
            "elapsed later, {context}"
        );
        assert_eq!(
            int(&cell("earlier")) as u64,
            $clock.elapsed_at(Duration::from_nanos(earlier)),
            "elapsed earlier, {context}"
        );
        // The whole state: each field of the old Clock, with each part of each count.
        assert_eq!(
            state(&cell("c")),
            printed(&format!("{:?}", $clock)),
            "state, {context}"
        );
        assert_eq!(
            int(&cell("cross")) as u128,
            $clock.crossing(asked).as_nanos(),
            "crossing of {asked}, {context}"
        );
        assert_eq!(
            cell("reached"),
            Value::Bool($clock.reached(asked)),
            "reached {asked}, {context}"
        );
        {
            use $source as S;
            let source = match $clock.source() {
                S::Feed => tagged("feed", unit()),
                S::OneTap { at } => tagged("one-tap", Value::Int(at.as_nanos() as i128)),
                S::Tapped { at } => tagged("tapped", Value::Int(at.as_nanos() as i128)),
            };
            assert_eq!(cell("source"), source, "source, {context}");
        }
        (
            cell("n0"),
            cell("n1"),
            cell("n2"),
            cell("pace"),
            cell("driver"),
        )
    }};
}

fn public(seed: u64, steps: usize) {
    use engine_core as old;
    let mut machine = machine();
    let mut clock = old::Clock::START;
    let mut generator = Gen(seed);
    let (mut now, mut late): (u64, u64) = (0, 0);
    for step in 0..steps {
        // Mostly forward. Sometimes from a second connection, with a stamp before now.
        let (queue, stamp) = if generator.below(10) == 0 {
            late = late.max(now.saturating_sub(generator.below(400_000_000)));
            (4, late)
        } else {
            now += generator.jump();
            (3, now)
        };
        clock = clock.settle(Duration::from_nanos(stamp));
        let (port, value) = match generator.below(10) {
            0..=4 => {
                clock = clock.tap();
                ("tap", unit())
            }
            5 => {
                clock = clock.release();
                ("release", unit())
            }
            6 | 7 => {
                let bpm = 30 + generator.below(271) as u16;
                clock = clock.set_feed(old::Bpm::new(bpm).unwrap());
                ("feed", Value::Int(i128::from(bpm)))
            }
            _ => ("settle", unit()),
        };
        give(&mut machine, now, queue, stamp, port, value);
        clock = clock.settle(Duration::from_nanos(now));
        let context = format!("seed {seed} step {step} {port} at {stamp}");
        let (n0, n1, n2, _, _) = same!(machine, clock, generator, now, &context, old::Source);
        assert_eq!(some(&n0), clock.next(old::When::Now), "{context}");
        assert_eq!(some(&n1), clock.next(old::When::Beat), "{context}");
        assert_eq!(some(&n2), clock.next(old::When::Bar), "{context}");
    }
}

#[test]
fn the_clock_of_the_engine_program_is_the_clock_of_today() {
    for seed in 0..20 {
        public(seed, 250);
    }
}

/// A feed that gives beats: its number, the time from beat to beat, the next heard time.
struct Train {
    feed: u64,
    period: u64,
    next: u64,
}

const FEEDS: [old_clock::TempoFeed; 5] = [
    old_clock::TempoFeed::Tap,
    old_clock::TempoFeed::Audio,
    old_clock::TempoFeed::MidiClock,
    old_clock::TempoFeed::VirtualDJ,
    old_clock::TempoFeed::Timecode,
];

/// How many steps had a pace that is not Free, and how many had a driver that is not Tap.
fn whole(seed: u64, steps: usize) -> (usize, usize) {
    use old_clock as old;
    let mut machine = machine();
    let mut clock = old::Clock::START;
    let mut generator = Gen(seed);
    let (mut now, mut late, mut heard_before): (u64, u64, u64) = (0, 0, 0);
    let mut trains = [
        Train {
            feed: 1 + seed % 4,
            period: 500_000_000,
            next: 0,
        },
        Train {
            feed: 1 + (seed + 1) % 4,
            period: 461_538_461,
            next: 0,
        },
    ];
    let (mut paced, mut driven) = (0, 0);
    for step in 0..steps {
        let kind = generator.below(20);
        let context;
        if kind < 9 {
            // A heard beat of a train. The stamp of a beat is its heard time (N5).
            let train = &mut trains[generator.below(2) as usize];
            if generator.below(40) == 0 {
                train.period = 200_000_000 + generator.below(1_800_000_000);
            }
            if train.next + 3 * train.period < now || generator.below(25) == 0 {
                train.next = now.saturating_sub(generator.below(60_000_000));
            }
            // Near its time, or late, or at a crossing of the grid, or in the middle of two.
            let near = clock.grid() >> 32;
            let crossing = |beat: u64| {
                clock
                    .crossing(beat)
                    .as_nanos()
                    .min(u128::from(u64::MAX / 4)) as u64
            };
            let heard = match generator.below(12) {
                0 => now.saturating_sub(generator.below(3_000_000_000)),
                1 => crossing(near + generator.below(3)),
                2 => (crossing(near) + crossing(near + 1)) / 2,
                3 => crossing(near + 1).saturating_sub(1 + generator.below(2)),
                // Half a beat late: with a slower tempo the grid would go back more than half a beat.
                4 => now.saturating_sub(
                    clock.period().as_nanos() as u64 * (3 + generator.below(5)) / 10,
                ),
                _ => train.next + generator.below(6_000_000),
            };
            // A crossing of a beat that the grid waits for is not a time.
            let heard = if heard > now + 4_000_000_000 {
                now
            } else {
                heard
            };
            // Late by a part of a beat, with a tempo that is much slower: the lower limit of
            // the move (half a beat back) is the answer.
            let slow = generator.below(6) == 0;
            let period = clock.period().as_nanos() as u64;
            let heard = if slow {
                now.saturating_sub(period * (3 + generator.below(6)) / 10)
            } else {
                heard
            };
            let heard = heard.max(heard_before);
            heard_before = heard;
            train.next += train.period * (1 + u64::from(generator.below(12) == 0));
            now = now.max(heard);
            let (span, beats) = match if slow { 8 } else { generator.below(8) } {
                8 => (
                    (period * (5 + generator.below(8)) + generator.below(1000))
                        .clamp(100_000_000, 4_000_000_000),
                    1,
                ),
                0 => (60_000_000_000, 30 + generator.below(271)),
                1 => (
                    generator.below(5_000_000_000_000),
                    1 + generator.below(1000),
                ),
                2 => (train.period + generator.below(3_000_000), 1),
                3 => (
                    (train.period * (2 + generator.below(3)) + generator.below(1000))
                        .min(4_000_000_000),
                    1,
                ),
                _ => (train.period, 1),
            };
            clock = clock.settle(Duration::from_nanos(heard));
            if let Some(tempo) = old::Tempo::new(span, beats) {
                clock = clock.beat(
                    FEEDS[train.feed as usize],
                    Duration::from_nanos(heard),
                    tempo,
                );
            }
            let value = rec(&[
                ("f", Value::Int(train.feed.into())),
                ("t", tempo(span.clamp(1, 4_000_000_000_000), beats)),
            ]);
            give(&mut machine, now, 0, heard, "beat", value);
            context = format!(
                "seed {seed} step {step} beat of {} heard {heard} now {now}",
                train.feed
            );
        } else {
            let (queue, stamp) = if generator.below(10) == 0 {
                late = late.max(now.saturating_sub(generator.below(400_000_000)));
                (4, late)
            } else {
                now += if generator.below(3) == 0 {
                    generator.jump()
                } else {
                    generator.below(400_000_000)
                };
                (3, now)
            };
            clock = clock.settle(Duration::from_nanos(stamp));
            let (port, value) = match kind {
                9 | 10 => {
                    clock = clock.tap();
                    ("tap", unit())
                }
                11 => {
                    clock = clock.release();
                    ("release", unit())
                }
                12 => {
                    let bpm = 30 + generator.below(271) as u16;
                    clock = clock.set_feed(old::Bpm::new(bpm).unwrap());
                    ("feed", Value::Int(i128::from(bpm)))
                }
                13 | 14 => {
                    // A list of 1 to 5 feeds. Some lists are not valid: the Clock keeps its list.
                    let len = 1 + generator.below(5) as usize;
                    let mut slots = [0u64; 5];
                    let mut list = Vec::new();
                    for slot in slots.iter_mut().take(len) {
                        *slot = generator.below(5);
                        list.push(FEEDS[*slot as usize]);
                    }
                    if generator.below(2) == 0 {
                        // Mostly valid: no feed two times, Tap last.
                        let mut seen = Vec::new();
                        list.retain(|feed| {
                            let fresh = !seen.contains(feed) && *feed != old::TempoFeed::Tap;
                            seen.push(*feed);
                            fresh
                        });
                        if generator.below(2) == 0 || list.is_empty() {
                            list.push(old::TempoFeed::Tap);
                        }
                        slots = [0; 5];
                        for (slot, feed) in slots.iter_mut().zip(&list) {
                            *slot = FEEDS.iter().position(|f| f == feed).unwrap() as u64;
                        }
                    }
                    if let Ok(feeds) = old::FeedList::new(&list) {
                        clock = clock.set_feeds(feeds);
                    }
                    // A slot that is not used holds any feed: the program must not read it.
                    for slot in slots.iter_mut().skip(list.len()) {
                        *slot = generator.below(5);
                    }
                    let value = rec(&[
                        (
                            "slots",
                            Value::Arr(slots.iter().map(|s| Value::Int((*s).into())).collect()),
                        ),
                        ("len", Value::Int(list.len() as i128)),
                    ]);
                    ("feeds", value)
                }
                15 | 16 => {
                    let feed = generator.below(5);
                    let (span, beats) = match generator.below(4) {
                        0 => (
                            generator.below(5_000_000_000_000),
                            1 + generator.below(1000),
                        ),
                        1 => (60_000_000_000, 30 + generator.below(271)),
                        _ => (trains[0].period, 1),
                    };
                    let lock = if generator.below(3) == 0 {
                        clock = clock.lock(FEEDS[feed as usize], None);
                        tagged("none", unit())
                    } else {
                        if let Some(tempo) = old::Tempo::new(span, beats) {
                            clock = clock.lock(FEEDS[feed as usize], Some(tempo));
                        }
                        tagged("some", tempo(span.clamp(1, 4_000_000_000_000), beats))
                    };
                    ("lock", rec(&[("f", Value::Int(feed.into())), ("t", lock)]))
                }
                _ => ("settle", unit()),
            };
            give(&mut machine, now, queue, stamp, port, value);
            context = format!("seed {seed} step {step} {port} at {stamp} now {now}");
        }
        clock = clock.settle(Duration::from_nanos(now));
        let (n0, n1, n2, pace, driver) =
            same!(machine, clock, generator, now, &context, old::Source);
        assert_eq!(some(&n0), clock.next(old::When::Now), "{context}");
        assert_eq!(some(&n1), clock.next(old::When::Beat), "{context}");
        assert_eq!(some(&n2), clock.next(old::When::Bar), "{context}");
        assert_eq!(int(&pace), clock.pace() as i128, "pace, {context}");
        let driving = clock.driving().map(|feed| feed as u64);
        assert_eq!(some(&driver), driving, "driver, {context}");
        paced += usize::from(int(&pace) != 0);
        driven += usize::from(driving.is_some_and(|feed| feed != 0));
    }
    (paced, driven)
}

#[test]
fn the_feed_list_the_lock_and_the_heard_beat_are_those_of_today() {
    let (mut paced, mut driven, mut steps) = (0, 0, 0);
    for seed in 0..30 {
        let (p, d) = whole(seed, 300);
        paced += p;
        driven += d;
        steps += 300;
    }
    println!("steps {steps}, a feed drives in {driven}, the pace is not Free in {paced}");
    // The cases are not empty: a feed drives the grid, and the grid listens, slows and stops.
    assert!(
        driven > steps / 5 && paced > steps / 10,
        "driven {driven}, paced {paced}"
    );
}
