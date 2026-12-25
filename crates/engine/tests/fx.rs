//! FX-MOVE: a movement FX of a cue, from the commands to the bytes of the frame. The pan and the
//! tilt of each head follow the path of `fx_move` around the position of the cue.
//!
//! SCRIPT-FX: a script in place of the movement. The script of these tests is Rust, and tells what
//! the engine gives it.

#![deny(warnings)]
#![expect(
    clippy::disallowed_types,
    reason = "a script of a test waits for the test, on the thread of its FX"
)]
#![expect(clippy::result_large_err, reason = "the fault of a `Draw`")]

use engine::*;
use engine_core::{
    ActionRuns, Bpm, ChannelNumbers, ChannelRuns, Color, Command, CueFx, FxFault, FxItem, FxKind,
    FxMove, FxShape, FxSpeed, Gobo, Member, MemberList, Members, PaletteKind, Percent, PhaseCell,
    PhaseChange, PhaseLabel, Pixels, Position, Press, Real, Refusal, Rgb, StackTiming, TakeEdit,
    Target, Text, Universes, Value, Wheel,
};
use fx_move::{Move, Shape};
use looks::{Deed, FxDrawing, Pass, PhaseMap};
use serde_json::json;
use std::ops::Range;
use std::sync::{Arc, Barrier};
use std::time::Duration;

/// Ayrton Mistral: a pan of 540 and a tilt of 270 degrees, on 2 channels each in its mode
/// Standard, on 1 channel each in its mode Basic.
const MISTRAL: &[u8] = include_bytes!("../../rig/tests/definitions/Ayrton-Mistral.qxf");
const PAN: f64 = 540.0;
const TILT: f64 = 270.0;
/// The first address of the Mistral with 2 channels for each axis, and of the one with 1 channel.
const FINE: u16 = 101;
const COARSE: u16 = 201;
/// The channel of the zoom in the mode Standard.
const ZOOM: u16 = 11;
/// One beat, at 120 beats a minute and in the song.
const BEAT: Duration = Duration::from_millis(500);

const SHAPES: [(FxShape, Shape); 9] = [
    (FxShape::Circle, Shape::Circle),
    (FxShape::Eight, Shape::Eight),
    (FxShape::Line, Shape::Line),
    (FxShape::Line2, Shape::Line2),
    (FxShape::Diamond, Shape::Diamond),
    (FxShape::Square, Shape::Square),
    (FxShape::SquareChoppy, Shape::SquareChoppy),
    (FxShape::SquareTrue, Shape::SquareTrue),
    (FxShape::Leaf, Shape::Leaf),
];

fn text(text: &str) -> Text {
    Text::new(text).unwrap()
}

fn real(value: u16) -> Real {
    Real::of(u16::MAX, value).unwrap()
}

/// An engine that waits for each wake, with the group `all`: a strip of 2 pixels, which has no
/// pan and no tilt, then the 2 Mistrals. Cue stack 1 runs and holds them at the middle of their
/// travel.
fn movers() -> (Engine, Sender, Wakes) {
    let (engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    let library = [fixture_library::parse("Ayrton-Mistral.qxf", MISTRAL).unwrap()];
    let at = |address| ChannelNumbers {
        universe: 1,
        address,
    };
    let mistral = |mode, address| Command::Patch {
        name: text(mode),
        maker: text("Ayrton"),
        model: text("Mistral"),
        mode: text(mode),
        at: at(address),
    };
    let strip = Command::PatchStrip {
        name: text("strip"),
        pixels: Pixels::try_from(2).unwrap(),
        color: Color::Rgb,
        at: at(1),
    };
    let all = [1, 2, 3].map(|fixture| Member::Fixture { fixture });
    let group = Command::SetGroup {
        name: text("all"),
        members: MemberList::Fits(Members::new(&all).unwrap()),
    };
    let middle = |fixture| Command::SetProperty {
        target: Target::Fixture { fixture },
        value: Value::Position(Position {
            pan: 0x8000,
            tilt: 0x8000,
        }),
    };
    for command in [
        strip,
        mistral("Standard", FINE),
        mistral("Basic", COARSE),
        group,
        middle(2),
        middle(3),
        Command::Record,
    ] {
        sender.begin(command, &library).unwrap();
    }
    (engine, sender, wakes)
}

/// Puts `shape` with the speed 150% and the size 80% as the FX 1 of Cue 1.
fn put(shape: FxShape) -> Command {
    put_at((1, 1, 1), shape)
}

/// As [`put`], as the FX `at` of the cue `cue` of the cue stack `look`.
fn put_at((look, cue, at): (u16, u16, u16), shape: FxShape) -> Command {
    Command::PutFx {
        look,
        cue,
        at,
        fx: CueFx {
            group: text("all"),
            kind: FxKind::Move(FxMove {
                shape,
                width: real(90),
                height: real(50),
                turn: real(30),
                spread: Percent::new(70).unwrap(),
            }),
            speed: FxSpeed::new(150).unwrap(),
            size: Percent::new(80).unwrap(),
        },
    }
}

/// The words of pan and tilt of the first Mistral, then the bytes of the second one, in the frame
/// at `at`.
fn frame_at(engine: &mut Engine, wakes: &Wakes, at: Duration) -> [u16; 4] {
    engine.latest();
    wakes.wake_at(at).unwrap();
    heads(engine)
}

/// The same in the last frame.
fn heads(engine: &mut Engine) -> [u16; 4] {
    let frame = engine.latest();
    let word = |at| u16::from_be_bytes([frame.sent(1, at), frame.sent(1, at + 1)]);
    let byte = |at| u16::from(frame.sent(1, at));
    [word(FINE), word(FINE + 2), byte(COARSE), byte(COARSE + 1)]
}

/// Checks that `found` is the nearest value to the path of `shape` at `run`, the time since the
/// start of the FX. A cycle is 4 beats at the speed 100%. The heads of the group are the 2 pixels,
/// then the 2 Mistrals. A byte has 1/256 of the step of a word.
fn assert_on_path(found: [u16; 4], shape: Shape, run: Duration) {
    let path = Move {
        shape,
        width: 90.0,
        height: 50.0,
        turn: 30.0,
        spread: 0.7,
    };
    let cycles = run.as_secs_f64() / BEAT.as_secs_f64() / 4.0 * 1.5;
    let of = |head, step: f64| {
        let by = path.offset(cycles, head, 4);
        [(by.pan, PAN), (by.tilt, TILT)]
            .map(|(by, travel)| (32_768.0 + f64::from(by) / travel * 65_535.0 * 0.8) / step)
    };
    let ([pan, tilt], [coarse_pan, coarse_tilt]) = (of(2, 1.0), of(3, 256.0));
    let path = [pan, tilt, coarse_pan, coarse_tilt];
    // half a step, and the rounding of the crate to an `f32`
    let near = (found.iter().zip(path)).all(|(found, at)| (f64::from(*found) - at).abs() < 0.51);
    assert!(
        near,
        "{shape:?} at {run:?}: {found:?}, and the path has {path:?}"
    );
}

#[test]
fn each_head_follows_the_path_of_each_shape_on_channels_of_16_and_of_8_bits() {
    let (mut engine, mut sender, wakes) = movers();
    let bpm = Bpm::new(120).unwrap();
    sender.send(Command::SetInternalTempo { bpm }).unwrap();
    sender.send(put(FxShape::Circle)).unwrap();
    let start = wakes.wake().unwrap();
    // each 0.11 cycles: a frame is never on a corner of a shape with jumps
    let step = 4 * BEAT * 11 / 150;
    let mut run = Duration::ZERO;
    for (shape, path) in SHAPES {
        sender.send(put(shape)).unwrap();
        for _ in 0..10 {
            run += step;
            let found = frame_at(&mut engine, &wakes, start + run);
            assert_on_path(found, path, run);
        }
    }
    wakes.run();
}

/// What plays Cue stack 1 in the song.
#[derive(Clone, Copy, Debug, PartialEq)]
enum By {
    Phase,
    /// A take, from this beat of the song to the end of the Drop.
    TakeFrom(u32),
}

/// Plays a song that has 2 beats of Intro, then 8 beats of Drop, in which `by` has Cue stack 1. There
/// is a bar at beat 2 and at beat 6.
fn play_drop(sender: &mut Sender, by: By) {
    let drop = 2 * BEAT..10 * BEAT;
    let phases = PhaseMap {
        phases: vec![
            (PhaseLabel::Intro, Duration::ZERO..drop.start),
            (PhaseLabel::Drop, drop.clone()),
        ],
        bars: [0, 2, 6, 10].map(|beat| beat * BEAT).into(),
        beat: BEAT,
    };
    sender.open_song(SONG, Some(phases)).unwrap();
    if let By::TakeFrom(beat) = by {
        let (look, at_once) = (1, true);
        let (full, holds) = (None, None);
        let pass = pass_of([
            (beat * BEAT, Deed::On { look, full, holds }),
            (drop.end, Deed::Off { look, at_once }),
        ]);
        let take = sender.base().prepare_take(SONG, 1, &pass, true);
        sender.admit(take).unwrap();
    } else {
        let cell = PhaseCell::Show {
            label: PhaseLabel::Drop,
            hit: false,
        };
        let command = Command::PutPhaseStack {
            cell,
            look: 1,
            alone: false,
        };
        sender.send(command).unwrap();
    }
    sender.play_song().unwrap();
}

/// The beat of the song counts, not the tempo of the desk, so a jump gives the same frame as the run to this place. Outside the
/// Drop the heads are at rest, also after the Drop gets another start. A take stays at its time.
#[test]
fn an_fx_in_a_song_follows_the_beat_of_the_song_through_jumps_the_end_and_a_correction_of_its_phase()
 {
    for by in [By::Phase, By::TakeFrom(2)] {
        let (mut engine, mut sender, wakes) = movers();
        let (name, path) = (FxShape::Eight, Shape::Eight);
        sender.send(put(name)).unwrap();
        sender.send(Command::ReleaseAll).unwrap();
        play_drop(&mut sender, by);
        let begun = wakes.wake().unwrap();
        let places = [1_100, 1_700, 2_900, 4_600].map(Duration::from_millis);
        let runs = places.map(|place| {
            let found = frame_at(&mut engine, &wakes, begun + place);
            assert_on_path(found, path, place - 2 * BEAT);
            found
        });
        let mut now = begun + places[3];
        let mut jump = |sender: &mut Sender, place| {
            now += BEAT;
            wakes.set_time(now);
            sender.jump_song(place).unwrap();
            frame_at(&mut engine, &wakes, now)
        };
        for at in [2, 0, 3, 1] {
            let found = jump(&mut sender, places[at]);
            assert_eq!(found, runs[at], "{by:?}: after a jump to {:?}", places[at]);
        }
        let rest = jump(&mut sender, BEAT);
        let after = jump(&mut sender, 11 * BEAT);
        assert_eq!(after, rest, "{by:?}: after the Drop");
        assert_ne!(rest, runs[2], "{by:?}: the FX moves the heads");
        let change = PhaseChange::Move { from: 1, to: 2 };
        sender.send(Command::CorrectPhase { change }).unwrap();
        let (before, start) = match by {
            By::Phase => (rest, 6 * BEAT),
            By::TakeFrom(start) => (runs[2], start * BEAT),
        };
        assert_eq!(
            jump(&mut sender, places[2]),
            before,
            "{by:?}: before the new Drop"
        );
        let found = jump(&mut sender, places[3]);
        assert_on_path(found, path, places[3] - start);
        wakes.run();
    }
}

/// 2 presses come before the next frame: Go of Cue stack 2, whose Cue 2 refers to Cue stack 1, then
/// Go in the row of Cue stack 3, which showed before. The tick ignores the second press, so Cue
/// stack 1 stays on its Cue 1, which has no FX: each of the 8 places is free, until its own Go.
#[test]
fn a_go_in_a_row_that_went_away_takes_no_place() {
    let (mut engine, mut sender, wakes) = movers();
    let middle = Command::SetProperty {
        target: Target::Fixture { fixture: 2 },
        value: Value::Position(Position {
            pan: 0x8000,
            tilt: 0x8000,
        }),
    };
    // Cue stacks 2, 3 and 4 hold the first Mistral. Cue stack 1 and Cue stack 3 have 2 cues.
    for record in [
        Command::Record,
        Command::Record,
        Command::Record,
        Command::RecordCue { look: 1 },
        Command::RecordCue { look: 3 },
    ] {
        sender.send(middle).unwrap();
        sender.send(record).unwrap();
    }
    sender.send(Command::ReleaseAll).unwrap();
    // Cue 1 and Cue 2 of Cue stack 2 refer to Cue stack 3 and to Cue stack 1
    for to in [3, 1] {
        sender.send(Command::ReferCue { look: 2, to }).unwrap();
    }
    sender.send(Command::RemoveCue { look: 2, cue: 1 }).unwrap();
    for look in 1..=4 {
        let timing = StackTiming::Cue;
        sender.send(Command::SetTiming { look, timing }).unwrap();
    }
    let shape = FxShape::Circle;
    for at in 1..=8 {
        sender.send(put_at((1, 2, at), shape)).unwrap();
    }
    sender.send(put_at((4, 1, 1), shape)).unwrap();
    let Begun::Started { play } = sender.begin(Command::Go { look: 2 }, &[]).unwrap() else {
        panic!("Go starts Cue stack 2");
    };
    engine.latest();
    wakes.wake().unwrap();
    let row_of = |look| Command::GoRow {
        play,
        level: 1,
        look,
    };
    sender.send(Command::Go { look: 2 }).unwrap();
    sender.send(row_of(3)).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    assert_eq!(sender.send(Command::Go { look: 4 }), Ok(()));
    // 1 FX runs, and Cue 2 of Cue stack 1 has 8
    let full = Err(Unsent::Refused(Refusal::NoFreeFx));
    assert_eq!(sender.send(row_of(1)), full);
    wakes.run();
}

/// Puts a script as the FX `at` of the cue `cue` of the cue stack `look`.
fn put_script_at((look, cue, at): (u16, u16, u16)) -> Command {
    let script = json!({
        "file": "test.js", "colours": [], "settings": {}, "turn": "None", "white": "Rgb",
        "mirror": {"horizontal": false, "vertical": false, "blend": "Flip"}, "on_beat": null,
    });
    Command::PutFx {
        look,
        cue,
        at,
        fx: CueFx {
            group: text("all"),
            kind: FxKind::Script(serde_json::from_value(script).unwrap()),
            speed: FxSpeed::new(100).unwrap(),
            size: Percent::new(100).unwrap(),
        },
    }
}

/// A script that shows in the first pixel its step, its beat and how many pictures it drew. When it
/// has `gate`, it draws its first picture only after the test comes to the gate.
struct Tells {
    drawn: u8,
    gate: Option<Arc<Barrier>>,
}

impl Draw for Tells {
    fn draw(
        &mut self,
        _: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault> {
        if let Some(gate) = self.gate.take() {
            gate.wait();
        }
        self.drawn += 1;
        cells[0] = [frame.count as u8 + 1, frame.beat as u8 + 1, self.drawn];
        Ok(())
    }
}

/// Cue 1 has the script [`Tells`] in place of the movement of [`put`], for the strip too.
fn put_tells(engine: &mut Engine, sender: &mut Sender, gate: Option<Arc<Barrier>>) {
    let load: LoadDraw = Arc::new(move |_| {
        let gate = gate.clone();
        Ok(Box::new(Tells { drawn: 0, gate }))
    });
    engine.draw_with(&load).unwrap();
    sender.send(put_script_at((1, 1, 1))).unwrap();
}

/// The step, the beat and the count of pictures that the script shows at the output in the last
/// frame.
fn told(engine: &mut Engine) -> [u8; 3] {
    let frame = engine.latest();
    [1, 2, 3].map(|address| frame.sent(1, address))
}

/// What the script shows in the frame after the one at `at`: it draws while the engine waits for this
/// frame. On the way to `at` the engine wakes 10 times a second, because a longer time is a jump.
fn told_at(engine: &mut Engine, wakes: &Wakes, at: Duration) -> [u8; 3] {
    let mut next = Duration::ZERO;
    while next < at {
        next = at.min(wakes.now() + BEAT / 5);
        engine.latest();
        wakes.wake_at(next).unwrap();
        wakes.written().unwrap();
    }
    engine.latest();
    wakes.wake().unwrap();
    told(engine)
}

/// After a jump in the song the script starts again: it draws its first picture. Its step and its
/// beat are those of the song, so they are the same as in the run to this place. The step counts from
/// the start of the cue stack, and the beat from the bar of the song before it. Until this picture
/// comes the last one stays, so a loop of the deck gives no dark frame. The cue has a movement too, and
/// after the end of the cue stack neither of them runs.
#[test]
fn a_script_starts_again_after_a_jump_in_the_song_at_the_step_of_the_song() {
    let on_bar = [[1; 2], [2; 2], [4; 2], [8; 2]];
    for (by, first, shows) in [
        (By::Phase, 1_100, on_bar),
        (By::TakeFrom(2), 1_100, on_bar),
        (By::TakeFrom(3), 1_600, [[1, 2], [1, 2], [3, 4], [7, 8]]),
    ] {
        let (mut engine, mut sender, wakes) = movers();
        put_tells(&mut engine, &mut sender, None);
        sender.send(put_at((1, 1, 2), FxShape::Eight)).unwrap();
        sender.send(Command::ReleaseAll).unwrap();
        play_drop(&mut sender, by);
        let begun = wakes.wake().unwrap();
        // beats 0.2 or 1.2, 1.4, 3.8 and 7.2 of the Drop
        let places = [first, 1_700, 2_900, 4_600].map(Duration::from_millis);
        told_at(&mut engine, &wakes, begun + BEAT);
        let rest = heads(&mut engine);
        let mut before = 0;
        let runs = places.map(|place| {
            let [step, beat, drawn] = told_at(&mut engine, &wakes, begun + place);
            assert!(drawn > before, "{by:?}: the script goes on at {place:?}");
            before = drawn;
            [step, beat]
        });
        assert_eq!(runs, shows, "{by:?}");
        let (mut now, mut last) = (begun + places[3], runs[3]);
        for at in [2, 0, 3, 1] {
            now += BEAT;
            wakes.set_time(now);
            sender.jump_song(places[at]).unwrap();
            engine.latest();
            wakes.wake_at(now).unwrap();
            let [step, beat, _] = told(&mut engine);
            assert_eq!(
                [step, beat],
                last,
                "in the frame of the jump the last picture stays"
            );
            last = runs[at];
            let [step, beat, drawn] = told_at(&mut engine, &wakes, now);
            assert_eq!(
                [step, beat],
                runs[at],
                "{by:?}: after a jump to {:?}",
                places[at]
            );
            assert_eq!(drawn, 1, "the script starts again");
            assert_ne!(heads(&mut engine), rest, "{by:?}: the movement runs too");
        }
        let item = FxItem {
            look: Some(1),
            cue: 0,
            at: 0,
        };
        assert!(engine.latest().fx_picture(item).is_some(), "{by:?}");
        let end = now + 10 * BEAT - places[1];
        assert_eq!(told_at(&mut engine, &wakes, end), [0; 3], "{by:?}: the end");
        assert_eq!(heads(&mut engine), rest, "{by:?}: the movement at the end");
        assert!(engine.latest().fx_picture(item).is_none(), "{by:?}");
        wakes.run();
    }
}

/// The script needs more time for its first picture than the engine has for its frames. Each frame
/// comes, and the FX is dark in it. Then the script goes on with the newest frame, and the FX tells
/// how many it missed.
#[test]
fn a_slow_script_holds_up_no_frame_and_tells_the_frames_that_it_missed() {
    let (mut engine, mut sender, wakes) = movers();
    let gate = Arc::new(Barrier::new(2));
    put_tells(&mut engine, &mut sender, Some(Arc::clone(&gate)));
    let frame = Duration::from_nanos(16_666_667);
    let begun = wakes.wake().unwrap();
    for count in 1..=5 {
        engine.latest();
        wakes.wake_at(begun + count * frame).unwrap();
        assert_eq!(engine.latest().sent(1, 3), 0, "no picture in frame {count}");
    }
    gate.wait();
    wakes.written().unwrap();
    engine.latest();
    wakes.wake_at(begun + 6 * frame).unwrap();
    let last = engine.latest();
    assert_eq!(last.sent(1, 3), 2, "the script drew the newest frame");
    let item = FxItem {
        look: Some(1),
        cue: 0,
        at: 0,
    };
    let (picture, _) = last.fx_picture(item).unwrap();
    assert_eq!((picture.missed, picture.fault), (4, None));
    wakes.run();
}

/// A script whose picture is the same in each frame.
struct Same;

impl Draw for Same {
    fn draw(&mut self, _: &FxDrawing, _: FxFrame, cells: &mut [[u8; 3]]) -> Result<(), FxFault> {
        cells.fill([200, 100, 40]);
        Ok(())
    }
}

/// Each channel of the frame at `at`. A script that runs has its picture for the next frame then.
fn channels_at(engine: &mut Engine, wakes: &Wakes, at: Duration) -> Vec<u8> {
    engine.latest();
    wakes.wake_at(at).unwrap();
    wakes.written().unwrap();
    let frame = engine.latest();
    (1..=512).map(|at| frame.sent(1, at)).collect()
}

/// An address, with its values in the busk and in the take.
type Unlike = (u16, u8, u8);

/// Each address where `live` and `again` have another light. A Fade in after a press starts live from
/// the output, whose values are whole numbers, and in a take from the exact values. So a channel can
/// differ by 1, and the pan and the tilt on 2 channels by a tenth of this, which is 25 of 65535.
fn unlike(live: &[u8], again: &[u8]) -> Vec<Unlike> {
    let word = |frame: &[u8], at: u16| {
        let at = usize::from(at) - 1;
        u16::from_be_bytes([frame[at], frame[at + 1]])
    };
    let axis = |at: u16| (FINE..FINE + 4).contains(&at).then(|| at - (at - FINE) % 2);
    (1..)
        .zip(live.iter().zip(again))
        .filter(|(at, (one, other))| match axis(*at) {
            Some(at) => word(live, at).abs_diff(word(again, at)) > 25,
            None => one.abs_diff(**other) > 1,
        })
        .map(|(at, (live, again))| (at, *live, *again))
        .collect()
}

/// What the operator does in a busk.
#[derive(Clone)]
enum Does {
    Go,
    Back,
    Fader(u8),
    /// In a box, because a command is large.
    Sends(Box<Command>),
    /// The last value that the programmer took goes to this one.
    Drag(Value),
}

fn sends(command: Command) -> Does {
    Does::Sends(Box::new(command))
}

/// The lights of `target` take the values of the colour palette in `fade` seconds.
fn apply(target: Target, palette: Text, fade: u16) -> Does {
    sends(Command::ApplyPalette {
        target,
        palette,
        fade: Real::of(u16::MAX, fade).unwrap_or_default(),
    })
}

struct Busk<'a> {
    name: &'a str,
    /// What the programmer holds at the start of the pass.
    held: &'a [Command],
    /// What the operator does, each at its time in ms.
    does: &'a [(u64, Does)],
    /// Those of `does` that the hand does over a take that has only the others. None: no such run.
    hand: Range<usize>,
    /// What the take has too, and what does nothing after `changes`.
    gone: &'a [(u64, Deed)],
    /// The changes of the show between the recording and the replay.
    changes: &'a [Command],
}

const SONG: [u8; 32] = [7; 32];

/// A song with no phases, and with the tempo of the desk.
fn no_phases() -> PhaseMap {
    PhaseMap {
        phases: Vec::new(),
        bars: (0..10).map(|bar| bar * 4 * BEAT).collect(),
        beat: BEAT,
    }
}

/// The cue stack of the busk.
const STACK: u16 = 2;

/// Records [`STACK`], with Cue timing, a Fade in of 2 s for each cue and a Fade out of 1 s. Cue 2 has
/// a movement, a script and no intensity, and Cue 3 has a channel value. The show then has the colour palettes Red
/// and Blue, and the position palette Side of the 2 Mistrals. The programmer holds nothing.
fn record_3_cues(engine: &mut Engine, sender: &mut Sender) {
    let load: LoadDraw = Arc::new(|_| Ok(Box::new(Same)));
    engine.draw_with(&load).unwrap();
    let both = Target::Group { group: text("all") };
    let [first, second] = [2, 3].map(|fixture| Target::Fixture { fixture });
    let position = |target, pan, tilt| Command::SetProperty {
        target,
        value: Value::Position(Position { pan, tilt }),
    };
    let intensity = |percent| Command::SetIntensity {
        target: both,
        intensity: u16::MAX / 100 * percent,
    };
    let zoom = Command::SetChannels {
        target: first,
        channels: ChannelRuns::new(&[(ZOOM, ZOOM)]).unwrap(),
        value: 200,
    };
    let seconds = |count| Real::of(u16::MAX, count).unwrap();
    let fade_in = |cue| Command::SetFadeIn {
        look: STACK,
        cue,
        seconds: seconds(2),
    };
    let palette = |name, red, blue| Command::SetColourPalette {
        name: text(name),
        red,
        green: 0,
        blue,
    };
    let heads = [2, 3].map(|fixture| Member::Fixture { fixture });
    for command in [
        Command::ReleaseAll,
        Command::SetInternalTempo {
            bpm: Bpm::new(120).unwrap(),
        },
        intensity(100),
        position(both, 0x4000, 0x4000),
        Command::Record,
        position(both, 0x8000, 0x8000),
        Command::RecordCue { look: STACK },
        intensity(80),
        position(both, 0xa000, 0x6000),
        zoom,
        Command::RecordCue { look: STACK },
        put_at((STACK, 2, 1), FxShape::Circle),
        put_script_at((STACK, 2, 2)),
        fade_in(1),
        fade_in(2),
        fade_in(3),
        Command::SetFadeOut {
            look: STACK,
            seconds: seconds(1),
        },
        Command::SetTiming {
            look: STACK,
            timing: StackTiming::Cue,
        },
        palette("Red", u16::MAX, 0),
        palette("Blue", 0, u16::MAX),
        position(first, 0x2000, 0xc000),
        position(second, 0xe000, 0x5000),
        Command::SetPositionPalette {
            name: text("Side"),
            members: MemberList::Fits(Members::new(&heads).unwrap()),
        },
        Command::Release {
            target: None,
            fade: Real::default(),
        },
        Command::ReleaseAll,
    ] {
        sender.send(command).unwrap();
    }
}

/// The frames of each 100 ms after `from`, while the operator does `does`. The desk starts a Fade in
/// from the frame before the press, so there is a frame at the time of each press before it.
fn busk(
    (engine, sender, wakes): (&mut Engine, &mut Sender, &Wakes),
    from: Duration,
    does: &[(u64, Does)],
) -> Vec<Vec<u8>> {
    let (mut play, mut grab) = (None, None);
    (0..115)
        .map(|at| {
            let time = from + Duration::from_millis(at * 100);
            for (_, press) in does.iter().filter(|(when, _)| *when == at * 100) {
                channels_at(engine, wakes, time);
                let command = match press {
                    Does::Go => Command::Go { look: STACK },
                    Does::Back => Command::Back {
                        play: play.unwrap(),
                    },
                    Does::Fader(level) => Command::SetFader {
                        look: STACK,
                        level: *level,
                    },
                    Does::Sends(command) => **command,
                    Does::Drag(value) => Command::UpdateGrab {
                        grab: grab.unwrap(),
                        value: *value,
                    },
                };
                let begun = sender.begin(command, &[]).unwrap();
                if let Begun::Started { play: started } = begun {
                    play = Some(started);
                } else if let Begun::Grabbed { grab: grabbed } = begun {
                    grab = Some(grabbed);
                }
            }
            channels_at(engine, wakes, time)
        })
        .collect()
}

/// What the front said since the last call, each with its time after `start`.
fn deeds(sender: &mut Sender, start: Duration) -> Vec<(Duration, Deed)> {
    (sender.take_done().into_iter())
        .map(|done| {
            let What::Did(deed) = done.what else {
                panic!("the Playhead holds in the busk");
            };
            (done.at - start, deed)
        })
        .collect()
}

/// The pass over the whole song with `presses`.
fn pass_of(presses: impl IntoIterator<Item = (Duration, Deed)>) -> Pass {
    let mut pass = Pass::starting(Duration::ZERO, []);
    for (at, deed) in presses {
        pass.press(at, deed, |_| text("stack"));
    }
    pass
}

/// The song plays from its start, and the engine time is `from`.
fn play_from(sender: &mut Sender, wakes: &Wakes, from: Duration) {
    wakes.set_time(from);
    sender.play_song().unwrap();
    sender.jump_song(Duration::ZERO).unwrap();
    sender.take_done();
}

/// Each time in ms at which `live` and `again` have another light, with each channel.
fn wrong(live: &[Vec<u8>], again: &[Vec<u8>]) -> Vec<(usize, Vec<Unlike>)> {
    (live.iter().zip(again).enumerate())
        .map(|(at, (live, again))| (at * 100, unlike(live, again)))
        .filter(|(_, wrong)| !wrong.is_empty())
        .collect()
}

/// RECORD-LIVE: the take of what the front said gives each frame of the busk again, in a run and after
/// a jump, and the light is the same when the hand does some presses over a take that has only the
/// others. The strip has no dimmer.
#[test]
fn a_take_gives_the_frames_of_the_busk() {
    let ms = Duration::from_millis;
    let both = Target::Group { group: text("all") };
    let [strip, first, second] = [1, 2, 3].map(|fixture| Target::Fixture { fixture });
    let share = |percent| u16::MAX / 100 * percent;
    let seconds = |count| Real::of(u16::MAX, count).unwrap_or_default();
    let [red, blue, side] = ["Red", "Blue", "Side"].map(text);
    let (colour, positions) = (PaletteKind::Colour, PaletteKind::Position);
    let to_side = |fade| {
        Does::Sends(Box::new(Command::ApplyPositionPalette {
            target: both,
            palette: side,
            fade: seconds(fade),
        }))
    };
    let green = |level| Rgb {
        red: 0,
        green: share(level),
        blue: 0,
    };
    let set = |target, value| Does::Sends(Box::new(Command::SetProperty { target, value }));
    let release = |target| {
        let fade = Real::default();
        Does::Sends(Box::new(Command::Release { target, fade }))
    };
    let busks = [
        Busk {
            name: "Each Go but the first one, and Back, come in the middle of a Fade in, and so do 2 levels of the fader. Cue 2 has an FX, and Cue 3 has a channel value",
            held: &[],
            does: &[
                (500, Does::Go),
                (1_000, Does::Go),
                (2_000, Does::Go),
                (3_000, Does::Back),
                (4_300, Does::Go),
                (5_000, Does::Fader(128)),
                (6_500, Does::Fader(60)),
                (7_000, Does::Go),
                (7_500, Does::Fader(200)),
                (9_500, Does::Fader(100)),
                (10_000, Does::Fader(0)),
            ],
            hand: 9..11,
            gone: &[],
            changes: &[],
        },
        Busk {
            name: "The programmer holds values at the start. Palettes with a Fade, one of them in the Fade of the other, a drag, each property, Release, and Record, which starts a cue stack",
            held: &[
                Command::ApplyPalette {
                    target: both,
                    palette: blue,
                    fade: Real::default(),
                },
                Command::SetIntensity {
                    target: first,
                    intensity: share(60),
                },
            ],
            does: &[
                (500, Does::Go),
                (1_000, apply(both, red, 2)),
                (2_000, apply(strip, blue, 1)),
                (3_500, set(both, Value::Intensity(share(80)))),
                (3_600, Does::Drag(Value::Intensity(share(60)))),
                (3_700, Does::Drag(Value::Intensity(share(40)))),
                (4_500, to_side(1)),
                (
                    5_000,
                    set(
                        first,
                        Value::Position(Position {
                            pan: 0x9000,
                            tilt: 0x3000,
                        }),
                    ),
                ),
                (5_500, set(both, Value::Zoom(share(70)))),
                (
                    6_000,
                    set(
                        second,
                        Value::Gobo(Gobo {
                            wheel: Wheel::new(1).unwrap(),
                            slot: 3,
                        }),
                    ),
                ),
                (6_500, sends(Command::ReleaseColour { target: both })),
                (7_000, Does::Go),
                // a Go starts live from the value below on what the programmer holds, and in a take
                // from the cue before, so the Release comes after its Fade in
                (9_100, release(None)),
                (9_300, apply(strip, red, 1)),
                (10_300, set(strip, Value::Colour(green(50)))),
                (10_500, sends(Command::Record)),
                (11_000, sends(Command::ReleaseAll)),
            ],
            hand: 0..0,
            gone: &[],
            changes: &[],
        },
        Busk {
            name: "The palettes and the group of the take have other names in the replay. A palette, a group and a fixture that are not in the show do nothing",
            held: &[],
            does: &[
                (500, apply(both, red, 0)),
                (1_500, to_side(1)),
                (3_000, apply(strip, red, 2)),
                (6_000, release(Some(both))),
                (7_000, set(both, Value::Intensity(share(50)))),
                (8_000, sends(Command::ReleaseAll)),
            ],
            hand: 0..0,
            gone: &[
                (
                    2_000,
                    Deed::Palette {
                        kind: colour,
                        palette: blue,
                        target: both,
                        fade: Duration::ZERO,
                    },
                ),
                (
                    3_500,
                    Deed::Value {
                        target: Target::Group { group: side },
                        value: Value::Colour(green(100)),
                    },
                ),
                (
                    4_000,
                    Deed::Value {
                        target: Target::Fixture { fixture: 9 },
                        value: Value::Colour(green(100)),
                    },
                ),
            ],
            changes: &[
                Command::RenamePalette {
                    kind: colour,
                    from: red,
                    to: text("Rot"),
                },
                Command::RenamePalette {
                    kind: positions,
                    from: side,
                    to: text("Seite"),
                },
                Command::RenameGroup {
                    from: text("all"),
                    to: text("every"),
                },
                Command::RemovePalette {
                    kind: colour,
                    name: blue,
                },
            ],
        },
        Busk {
            name: "The hand holds a colour and lets each value go: those of the take go too, on each light up to the next palette on it",
            held: &[],
            does: &[
                (500, apply(both, red, 0)),
                (700, to_side(0)),
                (1_000, Does::Go),
                (2_000, set(both, Value::Colour(green(100)))),
                (2_100, Does::Drag(Value::Colour(green(40)))),
                (3_000, release(None)),
                (4_500, apply(strip, blue, 0)),
                (6_000, to_side(0)),
                (8_000, sends(Command::ReleaseAll)),
            ],
            hand: 3..6,
            gone: &[],
            changes: &[],
        },
        Busk {
            name: "After a Release by the hand, the next palette of the take fades from the light that the lights have then",
            held: &[],
            does: &[
                (500, apply(both, red, 0)),
                (1_000, Does::Go),
                (2_000, set(both, Value::Colour(green(100)))),
                (3_000, release(None)),
                (4_500, apply(both, blue, 2)),
                (8_000, sends(Command::ReleaseAll)),
            ],
            hand: 2..4,
            gone: &[],
            changes: &[],
        },
    ];
    for Busk {
        name,
        held,
        does,
        hand,
        gone,
        changes,
    } in busks
    {
        let (mut engine, mut sender, wakes) = movers();
        record_3_cues(&mut engine, &mut sender);
        sender.open_song(SONG, Some(no_phases())).unwrap();
        for command in held {
            sender.send(*command).unwrap();
        }

        let start = wakes.wake().unwrap() + ms(1_000);
        let programmer = sender.programmer();
        sender.take_done();
        let live = busk((&mut engine, &mut sender, &wakes), start, does);
        let done = deeds(&mut sender, start);

        // the presses of the take, and the hand does the others over it
        let by_hand = (!hand.is_empty()).then(|| {
            let of_hand: Vec<(u64, Does)> = does[hand.clone()].to_vec();
            ("a take with the hand over it", 20, of_hand)
        });
        for (case, later, over) in by_hand.into_iter().chain([("the take", 60, Vec::new())]) {
            let hands = |at: Duration| over.iter().any(|(when, _)| ms(*when) == at);
            let recorded = done.iter().copied().filter(|(at, _)| !hands(*at));
            let mut presses: Vec<(Duration, Deed)> = (programmer.iter())
                .map(|deed| (Duration::ZERO, *deed))
                .chain(recorded)
                .chain(gone.iter().map(|(at, deed)| (ms(*at), *deed)))
                .collect();
            presses.sort_by_key(|(at, _)| *at);
            let take = (sender.base()).prepare_take(SONG, 1, &pass_of(presses), true);
            sender.admit(take).unwrap();
            for command in changes {
                sender.send(*command).unwrap();
            }
            let from = start + ms(later * 1_000);
            play_from(&mut sender, &wakes, from);
            let again = busk((&mut engine, &mut sender, &wakes), from, &over);
            assert_eq!(
                wrong(&live, &again),
                [],
                "{name}: {case}: the time in ms, and each channel, live and again"
            );
        }
        // a jump gives the frame of the run
        let begun = start + ms(100_000);
        for (now, at) in (0..).zip([52, 7, 78, 36, 15, 104, 25, 59, 97]) {
            let now = begun + ms(now * 100);
            wakes.set_time(now);
            sender.jump_song(ms(at as u64 * 100)).unwrap();
            // the first picture of a script comes in the frame after the jump
            channels_at(&mut engine, &wakes, now);
            let jumped = channels_at(&mut engine, &wakes, now);
            let found = unlike(&live[at], &jumped);
            assert_eq!(found, [], "{name}: after a jump to {at}00 ms");
        }
        wakes.run();
    }
}

/// A second pass over a take.
struct Second<'a> {
    name: &'a str,
    /// What the operator does in the first pass, each at its time in ms. This is the take.
    take: &'a [(u64, Does)],
    /// What the hand does while the song plays the take.
    hand: &'a [(u64, Does)],
    /// The busk that has the light of the second pass. None: the test reads this light in the pass.
    like: Option<&'a [(u64, Does)]>,
}

/// RECORD-LIVE: the hand goes over a take in a second pass, and the new take gives each frame that the
/// operator saw in this pass. What the hand has on is above the take from its press to its release.
/// Cue stack 1 and [`STACK`] are Flash buttons, and each has a position of the 2 Mistrals.
#[test]
fn a_second_pass_gives_the_frames_that_the_operator_saw() {
    let both = Target::Group { group: text("all") };
    let [red, blue] = ["Red", "Blue"].map(text);
    let green = || {
        let (red, green, blue) = (0, u16::MAX, 0);
        let value = Value::Colour(Rgb { red, green, blue });
        sends(Command::SetProperty {
            target: both,
            value,
        })
    };
    let release = || {
        sends(Command::Release {
            target: None,
            fade: Real::default(),
        })
    };
    let down = |look| sends(Command::PressButton { look });
    let up = |look| sends(Command::ReleaseButton { look });
    let release_all = || sends(Command::ReleaseAll);
    for Second {
        name,
        take,
        hand,
        like,
    } in [
        Second {
            name: "The hand has a cue stack on from before the On of the take to after its Off",
            take: &[(4_500, Does::Go), (6_000, Does::Fader(0))],
            hand: &[(2_000, Does::Go), (8_000, Does::Fader(0))],
            like: Some(&[(2_000, Does::Go), (8_000, Does::Fader(0))]),
        },
        Second {
            name: "The take starts another cue stack while the hand has one on",
            take: &[(3_000, down(1)), (7_000, up(1))],
            hand: &[(2_000, Does::Go), (5_000, Does::Fader(0))],
            like: None,
        },
        Second {
            name: "The programmer holds a colour while the take has its next palette",
            take: &[(500, apply(both, red, 0)), (4_000, apply(both, blue, 2))],
            hand: &[(2_000, green()), (6_000, release())],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, green()),
                (6_000, release()),
            ]),
        },
        Second {
            name: "The hand presses a Flash button that the take holds, and lets it go after the take and before it",
            take: &[
                (2_000, down(STACK)),
                (3_000, up(STACK)),
                (6_000, down(STACK)),
                (9_000, up(STACK)),
            ],
            hand: &[
                (2_500, down(STACK)),
                (5_000, up(STACK)),
                (7_000, down(STACK)),
                (8_000, up(STACK)),
            ],
            like: Some(&[
                (2_000, down(STACK)),
                (5_000, up(STACK)),
                (6_000, down(STACK)),
                (8_000, up(STACK)),
            ]),
        },
        Second {
            name: "The hand presses Release all before a level of the take",
            take: &[(1_000, Does::Fader(255)), (6_000, Does::Fader(150))],
            hand: &[(4_000, release_all())],
            like: None,
        },
        Second {
            name: "The hand stops a cue stack before the Release all of the take, and a fader starts it again after it",
            take: &[
                (1_000, Does::Fader(255)),
                (5_000, release_all()),
                (8_000, Does::Fader(255)),
            ],
            hand: &[(3_000, Does::Fader(0))],
            like: Some(&[
                (1_000, Does::Fader(255)),
                (3_000, Does::Fader(0)),
                (8_000, Does::Fader(255)),
            ]),
        },
    ] {
        let (mut engine, mut sender, wakes) = movers();
        record_3_cues(&mut engine, &mut sender);
        for look in [1, STACK] {
            let press = Press::Flash;
            sender
                .send(Command::SetButtonPress { look, press })
                .unwrap();
        }
        sender.open_song(SONG, Some(no_phases())).unwrap();
        let begun = wakes.wake().unwrap();
        // the light of each pass, and the take that comes from it
        let passes = [
            (like, None),
            (Some(take), Some(1)),
            (Some(hand), Some(2)),
            (Some(&[][..]), None),
        ];
        let mut seen: Vec<Vec<Vec<u8>>> = Vec::new();
        for (number, (does, stores)) in (1..).zip(passes) {
            // the engine time goes on by the 40 beats of the song
            let from = begun + number * 40 * BEAT;
            play_from(&mut sender, &wakes, from);
            let does = does.unwrap_or_default();
            seen.push(busk((&mut engine, &mut sender, &wakes), from, does));
            let said = deeds(&mut sender, from);
            for command in [
                Command::Release {
                    target: None,
                    fade: Real::default(),
                },
                Command::ReleaseAll,
            ] {
                sender.send(command).unwrap();
            }
            sender.pause_song().unwrap();
            if let Some(number) = stores {
                let take = (sender.base()).prepare_take(SONG, number, &pass_of(said), true);
                sender.admit(take).unwrap();
            }
        }
        let [live, _, second, again] = &seen[..] else {
            panic!("4 passes");
        };
        if like.is_some() {
            assert_eq!(wrong(live, second), [], "{name}: the hand over the take");
        }
        assert_eq!(wrong(second, again), [], "{name}: the new take");
        wakes.run();
    }
}

/// RECORD-LIVE: the take holds the zoom of the first Mistral, a colour on the strip and the zoom of the
/// second Mistral. The hand lets the colour go in the replay. It stays away after an edit that takes
/// the first zoom out of the take, and after Undo, and each other light stays as it is.
#[test]
fn values_that_the_hand_let_go_stay_away_after_an_edit_of_the_take() {
    let (mut engine, mut sender, wakes) = movers();
    record_3_cues(&mut engine, &mut sender);
    sender.open_song(SONG, Some(no_phases())).unwrap();
    let [strip, first, second] = [1, 2, 3].map(|fixture| Target::Fixture { fixture });
    let set = |target, value| Command::SetProperty { target, value };
    let colour = |red, green| {
        let blue = 0;
        set(strip, Value::Colour(Rgb { red, green, blue }))
    };
    let zoom = |target| set(target, Value::Zoom(u16::MAX));
    let mut now = wakes.wake().unwrap() + Duration::from_secs(1);
    play_from(&mut sender, &wakes, now);
    let start = now;
    let go = Command::Go { look: STACK };
    for command in [go, zoom(first), colour(u16::MAX, 0), zoom(second)] {
        now += Duration::from_secs(1);
        channels_at(&mut engine, &wakes, now);
        sender.send(command).unwrap();
    }
    let said = deeds(&mut sender, start);
    sender.pause_song().unwrap();
    let release = Command::Release {
        target: None,
        fade: Real::default(),
    };
    for command in [release, Command::ReleaseAll] {
        sender.send(command).unwrap();
    }
    let take = (sender.base()).prepare_take(SONG, 1, &pass_of(said), true);
    sender.admit(take).unwrap();

    play_from(&mut sender, &wakes, now);
    channels_at(&mut engine, &wakes, now);
    // the engine time goes on by 10 beats of the song
    now += 10 * BEAT;
    let mut light = |sender: &mut Sender, commands: &[Command]| {
        for command in commands {
            sender.send(*command).unwrap();
        }
        now += Duration::from_millis(100);
        channels_at(&mut engine, &wakes, now)
    };
    let held = light(&mut sender, &[]);
    // the hand has the strip, and then lets it go
    light(&mut sender, &[colour(0, u16::MAX)]);
    let let_go = light(&mut sender, &[Command::ReleaseColour { target: strip }]);
    let delete = Command::EditTake {
        take: 1,
        edit: TakeEdit::Delete {
            actions: ActionRuns::new(&[(1, 1)]).unwrap(),
        },
    };
    let deleted = light(&mut sender, &[delete]);
    let undone = light(&mut sender, &[Command::Undo]);
    let changed = |one: &[u8], other: &[u8]| -> Vec<u16> {
        let both = one.iter().zip(other);
        (1..)
            .zip(both)
            .filter(|(_, (one, other))| one != other)
            .map(|(at, _)| at)
            .collect()
    };
    assert_eq!(
        changed(&held, &let_go),
        [1, 4],
        "the hand lets the red of the strip go"
    );
    assert_eq!(
        changed(&let_go, &deleted),
        [FINE - 1 + ZOOM],
        "after Delete of the first zoom"
    );
    assert_eq!(undone, let_go, "after Undo");
    wakes.run();
}

/// RECORD-LIVE: 8 FX run at the same time, and each of the 2 cue stacks of the take has 5. The desk
/// refuses an edit after which they run together, and the take and its light stay.
#[test]
fn an_edit_of_a_take_with_no_room_for_its_fx_changes_nothing() {
    let (mut engine, mut sender, wakes) = movers();
    let middle = Command::SetProperty {
        target: Target::Fixture { fixture: 2 },
        value: Value::Position(Position {
            pan: 0x8000,
            tilt: 0x8000,
        }),
    };
    for command in [middle, Command::Record, Command::ReleaseAll] {
        sender.send(command).unwrap();
    }
    for look in [1, 2] {
        for at in 1..=5 {
            sender.send(put_at((look, 1, at), FxShape::Circle)).unwrap();
        }
    }
    sender.open_song(SONG, Some(no_phases())).unwrap();
    let ms = Duration::from_millis;
    let on = |look| Deed::On {
        look,
        full: None,
        holds: None,
    };
    let off = |look| Deed::Off {
        look,
        at_once: false,
    };
    let mut pass = Pass::starting(Duration::ZERO, []);
    for (at, deed) in [(1_000, on(1)), (3_000, off(1)), (4_000, on(2))] {
        pass.press(ms(at), deed, |_| text("stack"));
    }
    let take = sender.base().prepare_take(SONG, 1, &pass, true);
    sender.admit(take).unwrap();
    sender.play_song().unwrap();
    let mut now = wakes.wake().unwrap();
    let mut light = |sender: &mut Sender| {
        [2_200, 3_500, 4_200].map(|at| {
            now += ms(100);
            wakes.set_time(now);
            sender.jump_song(ms(at)).unwrap();
            channels_at(&mut engine, &wakes, now)
        })
    };
    let start_2 = |by| Command::EditTake {
        take: 1,
        edit: TakeEdit::Move {
            actions: ActionRuns::new(&[(2, 2)]).unwrap(),
            by,
        },
    };
    let before = light(&mut sender);
    let [first, nothing, second] = &before;
    assert!(first != nothing && second != nothing);
    let refused = Err(Unsent::Refused(Refusal::NoFreeFx));
    assert_eq!(sender.send(start_2(-2_000)), refused);
    assert_eq!(light(&mut sender), before);
    sender.send(start_2(500)).unwrap();
    let later = [first, nothing, nothing].map(Clone::clone);
    assert_eq!(light(&mut sender), later);
    wakes.run();
}
