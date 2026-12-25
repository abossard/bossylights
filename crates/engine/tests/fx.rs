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
    Bpm, ChannelNumbers, Color, Command, CueFx, FxFault, FxItem, FxKind, FxMove, FxShape, FxSpeed,
    Member, MemberList, Members, Percent, PhaseCell, PhaseChange, PhaseLabel, Pixels, Position,
    Real, Refusal, StackTiming, Target, Text, Universes, Value,
};
use fx_move::{Move, Shape};
use looks::{FxDrawing, PhaseMap};
use serde_json::json;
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

/// Plays a song that has 2 beats of Intro, then 8 beats of Drop, which has Cue stack 1.
fn play_drop(sender: &mut Sender) {
    let cell = PhaseCell::Show {
        label: PhaseLabel::Drop,
        hit: false,
    };
    let drop = Command::PutPhaseStack {
        cell,
        look: 1,
        alone: false,
    };
    sender.send(drop).unwrap();
    let phases = PhaseMap {
        phases: vec![
            (PhaseLabel::Intro, Duration::ZERO..2 * BEAT),
            (PhaseLabel::Drop, 2 * BEAT..10 * BEAT),
        ],
        bars: [0, 2, 6, 10].map(|beat| beat * BEAT).into(),
        beat: BEAT,
    };
    sender.open_song([7; 32], Some(phases)).unwrap();
    sender.play_song().unwrap();
}

/// The beat of the song counts, not the tempo of the desk, so a jump gives the same frame as the run to this place. Outside the
/// Drop the heads are at rest, also after the Drop gets another start.
#[test]
fn an_fx_in_a_song_follows_the_beat_of_the_song_through_jumps_the_end_and_a_correction_of_its_phase()
 {
    let (mut engine, mut sender, wakes) = movers();
    let (name, path) = (FxShape::Eight, Shape::Eight);
    sender.send(put(name)).unwrap();
    sender.send(Command::ReleaseAll).unwrap();
    play_drop(&mut sender);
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
        assert_eq!(found, runs[at], "after a jump to {:?}", places[at]);
    }
    let rest = jump(&mut sender, BEAT);
    assert_eq!(jump(&mut sender, 11 * BEAT), rest, "after the Drop");
    let change = PhaseChange::Move { from: 1, to: 2 };
    sender.send(Command::CorrectPhase { change }).unwrap();
    assert_eq!(jump(&mut sender, places[2]), rest, "before the new Drop");
    let found = jump(&mut sender, places[3]);
    assert_on_path(found, path, places[3] - 6 * BEAT);
    wakes.run();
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

/// Puts a script as the FX 1 of Cue 1.
fn put_script() -> Command {
    let script = json!({
        "file": "test.js", "colours": [], "settings": {}, "turn": "None", "white": "Rgb",
        "mirror": {"horizontal": false, "vertical": false, "blend": "Flip"}, "on_beat": null,
    });
    Command::PutFx {
        look: 1,
        cue: 1,
        at: 1,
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
    sender.send(put_script()).unwrap();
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
/// beat are those of the song, so they are the same as in the run to this place. Until this picture
/// comes the last one stays, so a loop of the deck gives no dark frame.
#[test]
fn a_script_starts_again_after_a_jump_in_the_song_at_the_step_of_the_song() {
    let (mut engine, mut sender, wakes) = movers();
    put_tells(&mut engine, &mut sender, None);
    sender.send(Command::ReleaseAll).unwrap();
    play_drop(&mut sender);
    let begun = wakes.wake().unwrap();
    // beats 0.2, 1.4, 3.8 and 7.2 of the Drop
    let places = [1_100, 1_700, 2_900, 4_600].map(Duration::from_millis);
    let mut before = 0;
    let runs = places.map(|place| {
        let [step, beat, drawn] = told_at(&mut engine, &wakes, begun + place);
        assert!(drawn > before, "the script goes on at {place:?}");
        before = drawn;
        [step, beat]
    });
    assert_eq!(runs, [[1; 2], [2; 2], [4; 2], [8; 2]]);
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
        assert_eq!([step, beat], runs[at], "after a jump to {:?}", places[at]);
        assert_eq!(drawn, 1, "the script starts again");
    }
    wakes.run();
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
