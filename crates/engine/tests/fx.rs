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

use cue_stacks::light::FxFrame;
use cue_stacks::preview::{At, Of, ScriptShown, ScriptShows, Topic, TopicLight};
use cue_stacks::{Deed, FxDrawing, Pass, PhaseMap, SongCue, SongMaps, SongShow};
use engine::*;
use engine_core::{
    ActionRuns, Bpm, ChannelNumbers, ChannelRuns, ChaseOrder, Color, Command, Control,
    ControlValue, Controls, Course, Cue, CueColour, Follow, Followed, FxChange, FxFault, FxGives,
    FxItem, FxJoin, FxPlaces, FxShape, FxSpeed, FxWhite, Gobo, GridCell, Heard, Member, MemberList,
    Members, OtherEnd, PaletteKind, Percent, PhaseCell, PhaseChange, PhaseLabel, Pixels, PlayId,
    Position, Press, PriorityLevel, Real, Refusal, Rgb, SelectedGrid, Setting, SongCueEdit,
    SongOnDeck, SongScope, StackRuns, StackTiming, TakeEdit, Target, Text, TimeUnit, Universes,
    Value, Wheel, When,
};
use fx_move::{Move, Shape};
use std::ops::{Range, RangeInclusive};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Barrier, Mutex};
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
const GIG_BAR: &[u8] = include_bytes!("../../../fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf");
/// The first address of the GigBAR 2.
const BAR: u16 = 301;
/// The channel of the GigBAR 2 that dims from 0 to 127 and strobes above, with a strobe.
const STROBE: (u16, u8) = (5, 200);
/// The channel of its red laser, with its "On".
const RED_LASER: (u16, u8) = (7, 30);
/// The channel of its green laser: only a colour, an intensity and the value at rest go to it.
const GREEN_LASER: u16 = 8;
/// Cameo FLAT PRO 7: red, green, blue, white and amber, and no dimmer.
const FLAT_PRO: &[u8] = include_bytes!("../../../fixtures/qlcplus/Cameo/Cameo-FLAT-PRO-7.qxf");
/// Its first address.
const FLAT: u16 = 401;
/// The numbers of the lines White, Amber, Zoom and Iris.
const WHITE_LED: u8 = 7;
const AMBER: u8 = 10;
const ZOOM_LINE: u8 = 18;
const IRIS: u8 = 20;
/// The most FX that run at the same time.
const MOST: usize = FxPlaces::MOST;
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

/// The amount `amount` for the control `number`.
fn control(number: u8, amount: u16) -> Value {
    Value::Control(ControlValue {
        control: Control::new(number).unwrap(),
        setting: Setting::Amount(amount),
    })
}

/// An engine that waits for each wake, with the group `all`: a strip of 2 pixels, which has no
/// pan and no tilt, then the 2 Mistrals. Cue stack 1 runs and holds them at the middle of their
/// travel.
fn movers() -> (Engine, Sender, Wakes) {
    movers_with(&[])
}

/// The same, and the cue has `values` too.
fn movers_with(values: &[Value]) -> (Engine, Sender, Wakes) {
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
    let commands = [
        strip,
        mistral("Standard", FINE),
        mistral("Basic", COARSE),
        group,
        middle(2),
        middle(3),
    ];
    let values = values.iter().map(|value| to_all(*value));
    for command in (commands.into_iter().chain(values)).chain([Command::Record]) {
        sender.begin(command, &library).unwrap();
    }
    (engine, sender, wakes)
}

/// Gives `value` to each light of the group `all`.
fn to_all(value: Value) -> Command {
    let target = Target::Group { group: text("all") };
    Command::SetProperty { target, value }
}

/// Gives the FX `at` of the cue `cue` of the cue stack `stack` this setting.
fn set((stack, cue, at): (u16, u16, u16), change: FxChange) -> Command {
    Command::SetFx {
        stack,
        cue,
        at,
        change,
    }
}

/// Adds a movement along `shape` with the speed 150% and the size 80% as the FX 1 of Cue 1.
fn put(shape: FxShape) -> Vec<Command> {
    put_at((1, 1, 1), shape)
}

/// As [`put`], as the FX `at` of the cue `cue` of the cue stack `stack`: the next one of the cue.
fn put_at(place: (u16, u16, u16), shape: FxShape) -> Vec<Command> {
    let changes = [
        FxChange::Shape(shape),
        FxChange::Width(real(90)),
        FxChange::Height(real(50)),
        FxChange::Turn(real(30)),
        FxChange::Spread(Percent::new(70).unwrap()),
        FxChange::Speed(FxSpeed::new(150).unwrap()),
        FxChange::Size(Percent::new(80).unwrap()),
    ];
    add(place, changes)
}

/// Adds the FX `at` of the cue, which is the next one, and gives it `changes`.
fn add(place: (u16, u16, u16), changes: impl IntoIterator<Item = FxChange>) -> Vec<Command> {
    let (stack, cue, _) = place;
    let add = Command::AddFx {
        stack,
        cue,
        group: text("all"),
    };
    let changes = changes.into_iter().map(|change| set(place, change));
    [add].into_iter().chain(changes).collect()
}

fn send_all(sender: &mut Sender, commands: Vec<Command>) {
    for command in commands {
        sender.send(command).unwrap();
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
/// start of the FX. A cycle is 4 beats at the speed 100%. The 2 Mistrals are the heads `heads` of
/// the 4 in the group, counted from 0. A byte has 1/256 of the step of a word.
fn assert_on_path(found: [u16; 4], shape: Shape, run: Duration, heads: [u16; 2]) {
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
    let ([pan, tilt], [coarse_pan, coarse_tilt]) = (of(heads[0], 1.0), of(heads[1], 256.0));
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
    send_all(&mut sender, put(FxShape::Circle));
    let start = wakes.wake().unwrap();
    // each 0.11 cycles: a frame is never on a corner of a shape with jumps
    let step = 4 * BEAT * 11 / 150;
    let mut run = Duration::ZERO;
    for (shape, path) in SHAPES {
        sender.send(set((1, 1, 1), FxChange::Shape(shape))).unwrap();
        for _ in 0..10 {
            run += step;
            let found = frame_at(&mut engine, &wakes, start + run);
            assert_on_path(found, path, run, [2, 3]);
        }
    }
    wakes.run();
}

/// The FX that plays goes over the heads in the order of the cells of the group: a new order
/// reaches it at the next frame, with no new start.
#[test]
fn a_new_order_of_the_group_reaches_an_fx_that_plays() {
    let (mut engine, mut sender, wakes) = movers();
    let bpm = Bpm::new(120).unwrap();
    sender.send(Command::SetInternalTempo { bpm }).unwrap();
    send_all(&mut sender, put(FxShape::Circle));
    let start = wakes.wake().unwrap();
    let step = 4 * BEAT * 11 / 150;
    let name = text("all");
    let grid = Command::SetGroupGrid {
        name,
        columns: Some(5),
        rows: None,
    };
    sender.send(grid).unwrap();
    // the first Mistral goes behind the second one, then the strip behind both: the column that
    // the fixture goes to, and the heads of the 2 Mistrals after it
    for ((fixture, column, heads), run) in [(2, 4, [3, 2]), (1, 5, [1, 0])]
        .into_iter()
        .zip([step, 2 * step])
    {
        let place = Command::MoveInGroup {
            name,
            member: Member::Fixture { fixture },
            cell: GridCell(column, 1),
        };
        sender.send(place).unwrap();
        let found = frame_at(&mut engine, &wakes, start + run);
        assert_on_path(found, Shape::Circle, run, heads);
    }
    wakes.run();
}

/// A client of `previews`.
struct Client<'a> {
    previews: &'a Previews,
    hand: Hand,
    told: Receiver<()>,
}

impl<'a> Client<'a> {
    fn new(previews: &'a Previews, sender: &mut Sender) -> Self {
        let hand = sender.hand();
        let (tell, told) = mpsc::channel();
        let wake = move || tell.send(()).unwrap_or_default();
        previews.open(hand, Arc::new(wake));
        Self {
            previews,
            hand,
            told,
        }
    }

    fn watch(&self, topics: Vec<Topic>) {
        self.previews.watch(self.hand, topics);
    }

    /// Waits for its next light.
    fn light(&self) -> TopicLight {
        loop {
            if let Some(taken) = self.previews.light(self.hand) {
                return taken.light;
            }
            self.told.recv().unwrap();
        }
    }

    /// The lights that it did not take yet.
    fn lights(&self) -> Vec<TopicLight> {
        std::iter::from_fn(|| self.previews.light(self.hand))
            .map(|taken| taken.light)
            .collect()
    }

    /// Waits for its next light with a picture of each script.
    fn drawn(&self) -> TopicLight {
        loop {
            let light = self.light();
            if light.at.iter().all(|at| at.scripts.is_empty()) {
                return light;
            }
        }
    }

    /// Waits until the previews gave each light that they can give without a new picture. It watches
    /// Cue 1 of cue stack 1, which has no script, as a new topic each time: the first one has its light
    /// in or after the calculation that takes all of the inbox, and the second one after its end.
    fn wait(&self) {
        for id in [1, 2] {
            self.watch(vec![cue_at(id, (1, 1), At::After(vec![0]))]);
            self.light();
        }
    }
}

/// The topic `id`, which shows the cue `cue` of the cue stack `stack`.
fn cue_at(id: u32, (stack, cue): (u16, u16), at: At) -> Topic {
    let light = Of::Cue { stack, cue };
    Topic { id, light, at }
}

/// The previews show the cues on the last frame.
fn stage(engine: &mut Engine, sender: &Sender, previews: &Previews) {
    previews.stage(|| Stage {
        show: sender.show(),
        patch: sender.patch(),
        state: engine.latest().performance(),
    });
}

/// The same on the frame at `at`.
fn stage_at(
    (engine, sender, wakes): (&mut Engine, &Sender, &Wakes),
    previews: &Previews,
    at: Duration,
) {
    frame_at(engine, wakes, at);
    stage(engine, sender, previews);
}

/// 2 topics get a new light before the client takes the next one. The client gets the light of each of
/// them, and not only that of the lowest id.
#[test]
fn a_client_that_takes_its_lights_slowly_gets_the_light_of_each_topic() {
    let (mut engine, mut sender, wakes) = movers();
    send_all(&mut sender, put(FxShape::Circle));
    let previews = Previews::start(Universes::ONE, &scripts(0).1, engine.output_waits()).unwrap();
    let [slow, fast] = [(); 2].map(|()| Client::new(&previews, &mut sender));
    // 250 ms after the press the head is at another place of the circle with each tempo
    let topic = |id| cue_at(id, (1, 1), At::After(vec![250]));
    slow.watch(vec![topic(1), topic(2)]);
    fast.watch(vec![topic(1)]);
    let mut at = wakes.wake().unwrap();
    let mut taken = Vec::new();
    for _ in 0..4 {
        // when `fast` has its light at the second tempo, each topic of `slow` got one at the first
        for bpm in [60, 120] {
            let bpm = Bpm::new(bpm).unwrap();
            sender.send(Command::SetInternalTempo { bpm }).unwrap();
            at += BEAT;
            stage_at((&mut engine, &sender, &wakes), &previews, at);
            fast.light();
        }
        taken.extend(previews.light(slow.hand).map(|taken| taken.light.id));
    }
    assert!(
        [1, 2].iter().all(|id| taken.contains(id)),
        "4 lights are those of the topics {taken:?}"
    );
    wakes.run();
}

/// Records Cue stack 2, a chase of 4 colours, and Cue stack 3, a chase of 1 colour and then of Cue stack 2.
fn put_colours(sender: &mut Sender) {
    let of = |rgb| vec![to_all(colour(rgb)), to_all(intensity(255))];
    for (cue, rgb) in (1..).zip([[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]]) {
        record_values(sender, (2, cue), of(rgb));
    }
    record_values(sender, (3, 1), of([255, 0, 255]));
    sender.send(Command::ReferCue { stack: 3, to: 2 }).unwrap();
    for stack in [2, 3] {
        let timing = StackTiming::Chase;
        sender.send(Command::SetTiming { stack, timing }).unwrap();
    }
}

/// A preview of a cue stack shows in each frame what the stage shows, when both start at the same time.
/// With the order One time both go dark in the Fade out after the last cue, also the still preview. A cue
/// alone does not end. After a new tempo, a cue stack in beats inside one in seconds goes on at the same
/// cue.
#[test]
fn a_preview_of_a_cue_stack_shows_what_the_stage_shows() {
    let step = BEAT / 5;
    let hold = |stack, cue, seconds| Command::SetHold {
        stack,
        cue,
        seconds: real(seconds),
    };
    let order = ChaseOrder::OneTime;
    let once = vec![
        Command::SetChaseOrder { stack: 2, order },
        Command::SetFadeOut {
            stack: 2,
            seconds: real(1),
        },
    ];
    let unit = TimeUnit::Beats;
    let beats = vec![Command::SetTimeUnit { stack: 2, unit }];
    for (stack, setup, new_tempo) in [(2, once, false), (3, beats, true)] {
        let (mut engine, mut sender, wakes) = movers();
        sender.send(Command::ReleaseAll).unwrap();
        put_colours(&mut sender);
        send_all(&mut sender, setup);
        let holds = (1..=4).map(|cue| hold(2, cue, 1));
        let holds = holds.chain([hold(3, 1, 1), hold(3, 2, 10)]);
        send_all(&mut sender, holds.collect());
        load(&mut engine, &wakes);
        let previews =
            Previews::start(Universes::ONE, &load_still(), engine.output_waits()).unwrap();
        let [moving, still, other] = [(); 3].map(|()| Client::new(&previews, &mut sender));
        let light = Of::Stack { stack };
        let topic = |id, at| Topic { id, light, at };
        let times = (0..90).map(|steps| steps * 100).collect();
        moving.watch(vec![topic(1, At::Now)]);
        still.watch(vec![
            topic(1, At::After(times)),
            cue_at(2, (2, 1), At::After(vec![8000])),
        ]);
        let press = wakes.now() + step;
        start(&mut sender, stack);
        stage_at((&mut engine, &sender, &wakes), &previews, press);
        let [each, alone] = [(); 2].map(|()| still.light().at);
        let mut last = moving.light();
        let mut on_stage = Vec::new();
        for steps in 1..90 {
            if new_tempo && steps == 33 {
                let bpm = Bpm::new(60).unwrap();
                sender.send(Command::SetInternalTempo { bpm }).unwrap();
            }
            stage_at(
                (&mut engine, &sender, &wakes),
                &previews,
                press + step * steps,
            );
            other.wait();
            last = moving.lights().pop().unwrap_or(last);
            let shown = sender.patch().lights(engine.latest().bytes());
            assert_eq!(
                last.at[0].fixtures, shown,
                "Cue stack {stack} after {steps} steps"
            );
            on_stage.push(shown);
        }
        if !new_tempo {
            let each: Vec<_> = each[1..].iter().map(|at| at.fixtures.clone()).collect();
            assert_eq!(each, on_stage, "the still preview");
            let dark = on_stage.last().unwrap();
            assert_eq!(dark[0].rgb, [0; 6], "after the Fade out");
            assert_eq!(alone[0].fixtures[0].rgb, [255, 0, 0, 255, 0, 0]);
        }
        wakes.run();
    }
}

/// What plays a cue stack in the song.
#[derive(Clone, Copy, Debug, PartialEq)]
enum By {
    Phase,
    /// A cue of the song over the Drop.
    Cue,
    /// A take, from this beat of the song to the end of the Drop.
    TakeFrom(u32),
}

/// Plays a song that has 2 beats of Intro, then 8 beats of Drop, in which `by` has the cue stack
/// `stack`, then 4 beats of Outro. There is a bar at beat 2 and at beat 6.
fn play_drop(sender: &mut Sender, by: By, stack: u16) {
    let drop = 2 * BEAT..10 * BEAT;
    let phases = PhaseMap {
        phases: vec![
            (PhaseLabel::Intro, Duration::ZERO..drop.start),
            (PhaseLabel::Drop, drop.clone()),
            (PhaseLabel::Outro, drop.end..14 * BEAT),
        ],
        bars: [0, 2, 6, 10, 14].map(|beat| beat * BEAT).into(),
        beat: BEAT,
        saved: Vec::new(),
    };
    let maps = SongMaps(vec![(SelectedGrid::Analysis, phases)]);
    sender.open_song(SONG, maps).unwrap();
    match by {
        By::TakeFrom(beat) => {
            let at_once = true;
            let (full, holds) = (None, None);
            let pass = pass_of([
                (beat * BEAT, Deed::On { stack, full, holds }),
                (drop.end, Deed::Off { stack, at_once }),
            ]);
            let take = sender.base().prepare_take(SONG, 1, &pass, true);
            sender.admit(take).unwrap();
        }
        By::Cue => {
            let stacks = StackRuns::new(&[(stack, stack)]).unwrap();
            let edit = SongCueEdit::Add { stacks, at: None };
            let base = sender.base().at_playhead(drop.start);
            let cue = base.prepare(Command::EditSongCues { edit }, &[]).unwrap();
            sender.admit(cue).unwrap();
        }
        By::Phase => {
            let cell = PhaseCell::Show {
                label: PhaseLabel::Drop,
                hit: false,
            };
            let command = Command::PutPhaseStack {
                cell,
                stack,
                alone: false,
            };
            sender.send(command).unwrap();
        }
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
        send_all(&mut sender, put(name));
        sender.send(Command::ReleaseAll).unwrap();
        play_drop(&mut sender, by, 1);
        let begun = wakes.wake().unwrap();
        let places = [1_100, 1_700, 2_900, 4_600].map(Duration::from_millis);
        let runs = places.map(|place| {
            let found = frame_at(&mut engine, &wakes, begun + place);
            assert_on_path(found, path, place - 2 * BEAT, [2, 3]);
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
            By::Phase | By::Cue => (rest, 6 * BEAT),
            By::TakeFrom(start) => (runs[2], start * BEAT),
        };
        assert_eq!(
            jump(&mut sender, places[2]),
            before,
            "{by:?}: before the new Drop"
        );
        let found = jump(&mut sender, places[3]);
        assert_on_path(found, path, places[3] - start, [2, 3]);
        wakes.run();
    }
}

/// 2 presses come before the next frame: Go of Cue stack 2, whose Cue 2 refers to Cue stack 1, then
/// Go in the row of Cue stack 3, which showed before. The tick ignores the second press, so Cue
/// stack 1 stays on its Cue 1, which has no FX: each of the last 8 places is free, until its own Go.
#[test]
fn a_go_in_a_row_that_went_away_takes_no_place() {
    let (mut engine, mut sender, wakes) = movers();
    let middle = hold_middle();
    // Cue stacks 2, 3 and 4 hold the first Mistral. Cue stack 1 and Cue stack 3 have 2 cues.
    for record in [
        Command::Record,
        Command::Record,
        Command::Record,
        Command::RecordCue { stack: 1 },
        Command::RecordCue { stack: 3 },
    ] {
        sender.send(middle).unwrap();
        sender.send(record).unwrap();
    }
    sender.send(Command::ReleaseAll).unwrap();
    // Cue 1 and Cue 2 of Cue stack 2 refer to Cue stack 3 and to Cue stack 1
    for to in [3, 1] {
        sender.send(Command::ReferCue { stack: 2, to }).unwrap();
    }
    sender
        .send(Command::RemoveCue { stack: 2, cue: 1 })
        .unwrap();
    for stack in 1..=4 {
        let timing = StackTiming::Cue;
        sender.send(Command::SetTiming { stack, timing }).unwrap();
    }
    let shape = FxShape::Circle;
    for at in 1..=8 {
        send_all(&mut sender, put_at((1, 2, at), shape));
    }
    send_all(&mut sender, put_at((4, 1, 1), shape));
    let desk = (&mut engine, &mut sender, &wakes);
    fill(desk, 5, MOST - Cue::FX, &[]);
    let play = start(&mut sender, 2);
    engine.latest();
    wakes.wake().unwrap();
    let row_of = |stack| Command::GoRow {
        play,
        level: 1,
        stack,
    };
    sender.send(Command::Go { stack: 2 }).unwrap();
    sender.send(row_of(3)).unwrap();
    engine.latest();
    wakes.wake().unwrap();
    let one = start(&mut sender, 4);
    load(&mut engine, &wakes);
    assert_eq!(waiting(&mut engine), [0; 0], "Cue 1 of Cue stack 1 shows");
    // 1 FX of the last places runs, and Cue 2 of Cue stack 1 has 8
    sender.send(row_of(1)).unwrap();
    load(&mut engine, &wakes);
    assert_eq!(waiting(&mut engine), [2], "after its own Go");
    sender.send(Command::StopPlay { play: one }).unwrap();
    load(&mut engine, &wakes);
    assert_eq!(waiting(&mut engine), [0; 0], "after Stop of Cue stack 4");
    wakes.run();
}

/// DESIGN-DEBT: a cue stack in its Fade out keeps its cues and the places of its FX until its end,
/// also when the operator removes the cue with the FX. Until then the heads of the next cue stack stand
/// still at the position of its cue, and then its Circle moves them.
#[test]
fn a_cue_stack_in_its_fade_out_keeps_the_places_of_the_fx_of_a_cue_that_goes() {
    let (mut engine, mut sender, wakes) = movers();
    let middle = hold_middle();
    for record in [Command::RecordCue { stack: 1 }, Command::Record] {
        sender.send(middle).unwrap();
        sender.send(record).unwrap();
    }
    sender.send(Command::ReleaseAll).unwrap();
    for at in 1..=8 {
        send_all(&mut sender, put_at((1, 1, at), FxShape::Circle));
    }
    send_all(&mut sender, put_at((2, 1, 1), FxShape::Circle));
    let timing = StackTiming::Cue;
    sender
        .send(Command::SetTiming { stack: 2, timing })
        .unwrap();
    let seconds = real(10);
    sender
        .send(Command::SetFadeOut { stack: 1, seconds })
        .unwrap();
    let desk = (&mut engine, &mut sender, &wakes);
    fill(desk, 3, MOST - Cue::FX, &[]);
    // a movement moves no value of a higher priority level
    let priority = PriorityLevel::High;
    let high = Command::SetPriorityLevel { stack: 2, priority };
    sender.send(high).unwrap();
    let play = start(&mut sender, 1);
    let begun = wakes.now();
    let mut pan_and_tilt = |ms| {
        let [pan, tilt, ..] = frame_at(&mut engine, &wakes, begun + Duration::from_millis(ms));
        ([pan, tilt], waiting(&mut engine))
    };
    // the Stop comes while Cue 1 shows: Cue 2 has no FX
    pan_and_tilt(400);
    sender.send(Command::StopPlay { play }).unwrap();
    for ms in [500, 2_000] {
        pan_and_tilt(ms);
    }

    let still = ([0x8000; 2], vec![2]);
    start(&mut sender, 2);
    assert_eq!(pan_and_tilt(2_100), still, "in the Fade out");
    sender
        .send(Command::RemoveCue { stack: 1, cue: 1 })
        .unwrap();
    assert_eq!(pan_and_tilt(2_200), still, "after its cue is gone");
    pan_and_tilt(13_000);
    let (moves, waits) = pan_and_tilt(13_100);
    assert_ne!(moves, [0x8000; 2], "after the Fade out");
    assert_eq!(waits, [0; 0], "after the Fade out");
    wakes.run();
}

/// Adds the script `file` as the FX 1 of the cue `cue` of the cue stack `stack`.
fn put_script((stack, cue): (u16, u16), file: &str) -> Vec<Command> {
    put_script_at((stack, cue, 1), file)
}

/// Adds the script `file`, with the White Rgb, as the FX `at` of the cue `cue` of the cue stack
/// `stack`.
fn put_script_at(place: (u16, u16, u16), file: &str) -> Vec<Command> {
    let changes = [FxChange::Script(text(file)), FxChange::White(FxWhite::Rgb)];
    add(place, changes)
}

/// A script that shows in the first pixel its step, its beat and how many pictures it drew, and in the
/// second one whether its White is Rgb (1) or not (2). When it has `gate`, it meets the test
/// there 2 times in its first picture: when it begins to draw, and before it goes on.
struct Tells {
    drawn: u8,
    gate: Option<Arc<Barrier>>,
}

impl Draw for Tells {
    fn draw(
        &mut self,
        drawing: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault> {
        if let Some(gate) = self.gate.take() {
            gate.wait();
            gate.wait();
        }
        self.drawn += 1;
        cells[0] = [frame.count as u8 + 1, frame.beat as u8 + 1, self.drawn];
        cells[1][0] = 1 + u8::from(drawing.script.white != FxWhite::Rgb);
        Ok(())
    }
}

/// Draws each FX with a script as [`Tells`].
fn draw_tells(engine: &mut Engine, gate: Option<Arc<Barrier>>) {
    let load: LoadDraw = Arc::new(move |_| {
        let gate = gate.clone();
        Ok(Box::new(Tells { drawn: 0, gate }))
    });
    engine.draw_with(&load).unwrap();
}

/// Cue 1 has the script [`Tells`] in place of the movement of [`put`], for the strip too.
fn put_tells(engine: &mut Engine, sender: &mut Sender, gate: Option<Arc<Barrier>>) {
    draw_tells(engine, gate);
    send_all(sender, put_script((1, 1), "test.js"));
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

/// The first frame of the cue stack in the song has the first picture of its script, also when a press
/// can start more scripts than the engine loads, and after a jump to a place before it. After a jump
/// into it the script starts again: it draws its first picture. Its step and its beat are those of the
/// song, so they are the same as in the run to this place. The step counts from the start of the cue
/// stack, and the beat from the bar of the song before it. Until this picture comes the last one stays,
/// so a loop of the deck gives no dark frame. The cue has a movement too. The Outro has the same cue,
/// which starts again there with no dark frame, and after its end neither the script nor the movement
/// runs.
#[test]
fn a_script_starts_with_its_cue_stack_in_the_song_and_again_after_a_jump_at_the_step_of_the_song() {
    // the first cue of each cue stack before `LAST` has a script
    const LAST: u8 = FX_SCRIPTS as u8 + 1;
    let on_bar = [[1; 2], [2; 2], [4; 2], [8; 2]];
    for (by, first, shows) in [
        (By::Phase, 1_100, on_bar),
        (By::TakeFrom(2), 1_100, on_bar),
        (By::TakeFrom(3), 1_600, [[1, 2], [1, 2], [3, 4], [7, 8]]),
    ] {
        let (mut engine, mut sender, wakes) = movers();
        put_tells(&mut engine, &mut sender, None);
        for stack in 2..=LAST {
            let desk = (&mut engine, &mut sender, &wakes);
            put_chase(desk, stack.into(), stack..=stack);
            send_all(&mut sender, put_script((stack.into(), 1), "test.js"));
        }
        let of = LAST.into();
        send_all(&mut sender, put_at((of, 1, 2), FxShape::Eight));
        play_drop(&mut sender, by, of);
        let outro = SongScope::One {
            label: PhaseLabel::Outro,
            number: 1,
        };
        let cell = PhaseCell::Song {
            of: outro,
            hit: false,
        };
        let same = Command::PutPhaseStack {
            cell,
            stack: of,
            alone: false,
        };
        sender.send(same).unwrap();
        // the zoom of the cue, and the step and the beat of its script
        let shown = |engine: &mut Engine| {
            engine.latest();
            wakes.wake().unwrap();
            wakes.written().unwrap();
            let frame = engine.latest();
            [FINE + ZOOM - 1, 1, 2].map(|address| frame.sent(1, address))
        };
        let begun = wakes.wake().unwrap();
        let rest = heads(&mut engine);
        // beats 0.2 or 1.2, 1.4, 3.8 and 7.2 of the Drop
        let places = [first, 1_700, 2_900, 4_600].map(Duration::from_millis);
        let starts = places[0] - BEAT / 10;
        let start = changes_in(&wakes, starts, || shown(&mut engine));
        let from_dark = [[0; 3], [LAST, shows[0][0], shows[0][1]]];
        assert_eq!(start, from_dark, "{by:?}: at the start");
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
        wakes.set_time(now + BEAT);
        sender.jump_song(BEAT).unwrap();
        let again = changes_in(&wakes, starts - BEAT, || shown(&mut engine));
        assert_eq!(again, from_dark, "{by:?}: at the start after a jump");
        now += 5 * BEAT;
        wakes.set_time(now);
        sender.jump_song(places[3]).unwrap();
        told_at(&mut engine, &wakes, now);
        let end = changes_in(&wakes, BEAT, || shown(&mut engine));
        let [step, beat] = runs[3];
        assert_eq!(
            end,
            [[LAST, step, beat], [LAST, 1, 1]],
            "{by:?}: at the start of the Outro"
        );
        let item = FxItem {
            stack: Some(of),
            cue: 0,
            at: 0,
        };
        assert!(engine.latest().fx_picture(item).is_some(), "{by:?}");
        now += 14 * BEAT - places[3];
        assert_eq!(told_at(&mut engine, &wakes, now), [0; 3], "{by:?}: the end");
        assert_eq!(heads(&mut engine), rest, "{by:?}: the movement at the end");
        assert!(engine.latest().fx_picture(item).is_none(), "{by:?}");
        wakes.run();
    }
}

/// 2 songs have a cue, and then 2 cues that start together, with the same script and another White.
/// Each cue starts with the picture of its own script: the second song starts in the frame in which
/// the first one ends, and never shows the last picture of the first one. A script goes on through an
/// edit of the cues, through PERFORM, and through a change of the side of the song on the decks.
#[test]
fn a_cue_of_a_song_shows_no_picture_of_the_script_of_another_cue() {
    let (engine, mut sender, wakes) = movers();
    send_all(&mut sender, put_script((1, 1), "test.js"));
    let cue_with = |white| {
        let white = set((1, 1, 1), FxChange::White(white));
        sender.send(white).unwrap();
        let show = sender.show();
        let Some(cue) = show.rows().next().map(|row| row.cue) else {
            panic!("Cue stack 1 has a cue");
        };
        cue
    };
    let mut cues: Vec<Cue> = [FxWhite::Rgb, FxWhite::Rgbw]
        .into_iter()
        .map(cue_with)
        .collect();
    cues.push(Cue::refers(1));
    let songs = [([1; 32], [0, 0, 1]), ([2; 32], [1, 1, 0])];
    let refers = ([3; 32], [2, 2, 2]);
    let shows = [songs[0], songs[1], refers].map(|(song, of)| {
        let starts = [0, 1_500, 1_500].into_iter().zip(of);
        let cues = starts.map(|(time, at): (u32, usize)| SongCue {
            time,
            length: Some(1_500),
            phase: None,
            pinned: false,
            fade_in: None,
            cue: cues[at],
        });
        let show = SongShow {
            cues: cues.collect(),
            ..Default::default()
        };
        (song, show)
    });
    let patch = sender.patch();
    let show = sender.show().with_song_shows(shows, &patch).unwrap();
    wakes.run();
    drop((sender, engine));

    let (mut engine, mut sender, wakes) =
        Engine::start_stepped(Universes::ONE, Box::new(outputs::open)).unwrap();
    wakes.hold().unwrap();
    draw_tells(&mut engine, None);
    let mut decks = engine.follows().unwrap();
    sender.open(Vec::new(), (*patch).clone(), show).unwrap();
    let mut run = |song| {
        sender.open_song(song, SongMaps::default()).unwrap();
        sender.play_song().unwrap();
        changes_in(&wakes, 5 * BEAT + BEAT / 2, || {
            engine.latest();
            wakes.wake().unwrap();
            wakes.written().unwrap();
            let frame = engine.latest();
            [1, 2, 4].map(|address| frame.sent(1, address))
        })
    };
    // the step, the beat and the White: with no song data a beat of the song has 1 s
    let song = |first, second| {
        let cues = [[1, 1, first], [2, 2, first], [1, 1, second], [2, 2, second]];
        [&[[0; 3]], &cues[..]].concat()
    };
    assert_eq!(songs.map(|(of, _)| run(of)), [song(1, 2), song(2, 1)]);

    // Cue 1 goes after the cue that plays, or it goes away, and Undo brings it back. Then the cue
    // that plays gets an earlier start. The script goes on
    for (song, _) in [songs[1], refers] {
        sender.open_song(song, SongMaps::default()).unwrap();
        sender.play_song().unwrap();
        let at = wakes.now() + 4 * BEAT;
        let mut before = told_at(&mut engine, &wakes, at);
        let place = |cue, start, end| Command::EditSongCues {
            edit: SongCueEdit::Place { cue, start, end },
        };
        let delete = Command::EditSongCues {
            edit: SongCueEdit::Delete { cue: 0 },
        };
        for change in [
            place(0, 2_800, 2_900),
            Command::Undo,
            delete,
            Command::Undo,
            place(2, 1_450, 3_000),
        ] {
            sender.send(change).unwrap();
            for _ in 0..3 {
                engine.latest();
                wakes.wake().unwrap();
                wakes.written().unwrap();
                let now = told(&mut engine);
                assert!(now[2] >= before[2], "{now:?} comes after {before:?}");
                before = now;
            }
        }

        // the song holds at a place in its last cue, and its deck stands there too
        let place = 4 * BEAT;
        sender.pause_song().unwrap();
        sender.jump_song(place).unwrap();
        let at = wakes.now() + BEAT;
        let mut before = told_at(&mut engine, &wakes, at);
        assert_ne!(before[2], 0, "the script runs");
        let another = songs[0].0;
        for (perform, sides) in [
            (true, [None, None]),
            (true, [None, Some(song)]),
            (true, [Some(song), None]),
            (true, [None, Some(song)]),
            (false, [None, Some(song)]),
            (false, [Some(song), Some(another)]),
        ] {
            sender.perform_song(perform).unwrap();
            let on = |number| Followed {
                number,
                plays: false,
                pitch: 0,
                course: Course::held(place.as_nanos() as i64),
            };
            let side = |at: usize| SongOnDeck {
                song: sides[at],
                deck: sides[at].map(|_| on(at as u8 + 1)),
                ..SongOnDeck::NONE
            };
            let sides = [side(0), side(1)];
            let open =
                (sides.into_iter().find(|side| side.song == Some(song))).unwrap_or(SongOnDeck {
                    song: Some(song),
                    ..SongOnDeck::NONE
                });
            let follow = Follow {
                open,
                linked: true,
                sides,
            };
            decks
                .push(Heard {
                    follow,
                    report: None,
                })
                .unwrap();
            for _ in 0..3 {
                engine.latest();
                wakes.wake().unwrap();
                wakes.written().unwrap();
                let now = told(&mut engine);
                assert!(
                    now[2] >= before[2],
                    "PERFORM {perform}, {sides:?}: {now:?} comes after {before:?}"
                );
                before = now;
            }
        }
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
    // the script has the time to draw, and begins with the first frame before the next one comes
    wakes.set_time(wakes.next_at().unwrap());
    gate.wait();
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
        stack: Some(1),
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
    /// The 5 channels from an address on, at each time in ms of the busk, by hand.
    gives: &'a [(u64, u16, [u8; 5])],
}

const SONG: [u8; 32] = [7; 32];

/// A song with no phases, and with the tempo of the desk.
fn no_phases() -> SongMaps {
    let map = PhaseMap {
        phases: Vec::new(),
        bars: (0..10).map(|bar| bar * 4 * BEAT).collect(),
        beat: BEAT,
        saved: Vec::new(),
    };
    SongMaps(vec![(SelectedGrid::Analysis, map)])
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
        stack: STACK,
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
    let before = [
        Command::ReleaseAll,
        Command::SetInternalTempo {
            bpm: Bpm::new(120).unwrap(),
        },
        intensity(100),
        position(both, 0x4000, 0x4000),
        Command::Record,
        position(both, 0x8000, 0x8000),
        Command::RecordCue { stack: STACK },
        intensity(80),
        position(both, 0xa000, 0x6000),
        zoom,
        Command::RecordCue { stack: STACK },
    ];
    let mut fx = put_at((STACK, 2, 1), FxShape::Circle);
    fx.extend(put_script_at((STACK, 2, 2), "test.js"));
    let after = [
        fade_in(1),
        fade_in(2),
        fade_in(3),
        Command::SetFadeOut {
            stack: STACK,
            seconds: seconds(1),
        },
        Command::SetTiming {
            stack: STACK,
            timing: StackTiming::Cue,
        },
        palette("Red", u16::MAX, 0),
        palette("Blue", 0, u16::MAX),
        position(first, 0x2000, 0xc000),
        position(second, 0xe000, 0x5000),
        Command::SetPositionPalette {
            name: text("Side"),
            group: None,
            members: MemberList::Fits(Members::new(&heads).unwrap()),
        },
        Command::Release {
            target: None,
            fade: Real::default(),
        },
        Command::ReleaseAll,
    ];
    send_all(sender, [before.to_vec(), fx, after.to_vec()].concat());
}

/// The time that [`busk`] takes, in ms.
const LENGTH: u64 = 11_500;

/// The frames of each 100 ms after `from`, while the operator does `does`. The desk starts a Fade in
/// from the frame before the press, so there is a frame at the time of each press before it.
fn busk(
    (engine, sender, wakes): (&mut Engine, &mut Sender, &Wakes),
    from: Duration,
    does: &[(u64, Does)],
) -> Vec<Vec<u8>> {
    let mut play = None;
    (0..LENGTH / 100)
        .map(|at| {
            let time = from + Duration::from_millis(at * 100);
            for (_, press) in does.iter().filter(|(when, _)| *when == at * 100) {
                channels_at(engine, wakes, time);
                let command = match press {
                    Does::Go => Command::Go { stack: STACK },
                    Does::Back => Command::Back {
                        play: play.unwrap(),
                    },
                    Does::Fader(level) => Command::SetFader {
                        stack: STACK,
                        level: *level,
                    },
                    Does::Sends(command) => **command,
                };
                let begun = sender.begin(command, &[]).unwrap();
                if let Begun::Started { play: started } = begun {
                    play = Some(started);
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

/// A jump of the song to some places gives the frame of `live` there. `begun` is the engine time.
fn jumps_give(
    (engine, sender, wakes): (&mut Engine, &mut Sender, &Wakes),
    begun: Duration,
    live: &[Vec<u8>],
    name: &str,
) {
    let ms = Duration::from_millis;
    for (now, at) in (0..).zip([52, 7, 78, 36, 15, 104, 25, 59, 97]) {
        let now = begun + ms(now * 100);
        wakes.set_time(now);
        sender.jump_song(ms(at as u64 * 100)).unwrap();
        // the first picture of a script comes in the frame after the jump
        channels_at(engine, wakes, now);
        let jumped = channels_at(engine, wakes, now);
        let found = unlike(&live[at], &jumped);
        assert_eq!(found, [], "{name}: after a jump to {at}00 ms");
    }
}

/// RECORD-LIVE: the take of what the front said gives each frame of the busk again, in a run and after
/// a jump, and the light is the same when the hand does some presses over a take that has only the
/// others. The strip has no dimmer.
#[test]
fn a_take_gives_the_frames_of_the_busk() {
    let ms = Duration::from_millis;
    let both = Target::Group { group: text("all") };
    let [strip, first, second, flat] = [1, 2, 3, 4].map(|fixture| Target::Fixture { fixture });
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
    let white = Rgb {
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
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
            gives: &[],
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
                (3_600, set(both, Value::Intensity(share(60)))),
                (3_700, set(both, Value::Intensity(share(40)))),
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
                (5_500, set(both, control(ZOOM_LINE, share(70)))),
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
            gives: &[],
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
            gives: &[],
        },
        Busk {
            name: "The hand holds a colour and lets each value go: those of the take go too, on each light up to the next palette on it",
            held: &[],
            does: &[
                (500, apply(both, red, 0)),
                (700, to_side(0)),
                (1_000, Does::Go),
                (2_000, set(both, Value::Colour(green(100)))),
                (2_100, set(both, Value::Colour(green(40)))),
                (3_000, release(None)),
                (4_500, apply(strip, blue, 0)),
                (6_000, to_side(0)),
                (8_000, sends(Command::ReleaseAll)),
            ],
            hand: 3..6,
            gone: &[],
            changes: &[],
            gives: &[],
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
            gives: &[],
        },
        // ALL-FADERS. White on red, green and blue goes to the white LED. A colour with no value of a
        // part of it gives the rest of the part, and the first half of the iris is 95 of 0 to 191.
        Busk {
            name: "The white and the amber LED have their own values, a Release of the colour keeps them, each new colour lets them go, and the iris goes to 50% at bar 5",
            held: &[],
            does: &[
                (500, set(flat, Value::Intensity(u16::MAX))),
                (700, set(flat, Value::Colour(white))),
                (1_000, set(flat, control(AMBER, 0x8000))),
                (2_000, sends(Command::ReleaseColour { target: flat })),
                (3_000, set(flat, Value::Colour(green(100)))),
                (4_000, set(flat, control(AMBER, 0x8000))),
                (4_500, set(flat, control(WHITE_LED, 0x8000))),
                (6_000, apply(flat, blue, 2)),
                (8_000, set(first, control(IRIS, 0x8000))),
                (9_000, set(flat, control(AMBER, 0x8000))),
                (10_300, sends(Command::ReleaseAll)),
            ],
            hand: 0..0,
            gone: &[],
            changes: &[],
            gives: &[
                (900, FLAT, [0, 0, 0, 255, 0]),
                (1_500, FLAT, [0, 0, 0, 255, 128]),
                (2_500, FLAT, [0, 0, 0, 0, 128]),
                (3_500, FLAT, [0, 255, 0, 0, 0]),
                (4_300, FLAT, [0, 255, 0, 0, 128]),
                (5_500, FLAT, [0, 255, 0, 128, 128]),
                (8_300, FLAT, [0, 0, 255, 0, 0]),
                (8_500, FINE + 22, [0, 95, 0, 0, 0]),
                (9_500, FLAT, [0, 0, 255, 0, 128]),
            ],
        },
    ];
    for Busk {
        name,
        held,
        does,
        hand,
        gone,
        changes,
        gives,
    } in busks
    {
        let (mut engine, mut sender, wakes) = movers();
        patch_flat(&mut sender);
        record_3_cues(&mut engine, &mut sender);
        sender.open_song(SONG, no_phases()).unwrap();
        for command in held {
            sender.send(*command).unwrap();
        }

        let start = wakes.wake().unwrap() + ms(1_000);
        let programmer = sender.programmer();
        sender.take_done();
        let live = busk((&mut engine, &mut sender, &wakes), start, does);
        let done = deeds(&mut sender, start);
        let gave = gives.iter().map(|&(at, address, _)| {
            let (at_frame, from) = (usize::try_from(at / 100).unwrap(), usize::from(address) - 1);
            let bytes = live[at_frame][from..from + 5].try_into().unwrap();
            (at, address, bytes)
        });
        assert_eq!(gave.collect::<Vec<_>>(), gives, "{name}: the busk");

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
        let begun = start + ms(100_000);
        jumps_give((&mut engine, &mut sender, &wakes), begun, &live, name);
        wakes.run();
    }
}

/// In a box, because the test has many rows on its stack.
type LargeEdit = Box<TakeEdit>;

/// A second pass over a take.
struct Second<'a> {
    name: &'a str,
    /// What the operator does in the first pass, each at its time in ms. This is the take.
    take: &'a [(u64, Does)],
    /// What the hand does while the song plays the take.
    hand: &'a [(u64, Does)],
    /// The busk that has the light of the last pass. None: the test reads this light in the pass.
    like: Option<&'a [(u64, Does)]>,
    /// What the hand does in a third pass, while the song plays the take of the second one.
    third: &'a [(u64, Does)],
    /// An edit of the new take, and what the hand does in the second pass that has the light of it.
    edit: Option<(LargeEdit, &'a [(u64, Does)])>,
    /// The end of the last pass in ms, and the busk that has the light of the new take after it. Each
    /// pass before it goes over the full song.
    end: Option<(u64, &'a [(u64, Does)])>,
    /// How many actions the pass of the hand has.
    said: Option<usize>,
}

/// A second pass with nothing else.
const SECOND: Second<'static> = Second {
    name: "",
    take: &[],
    hand: &[],
    like: None,
    third: &[],
    edit: None,
    end: None,
    said: None,
};

/// Cue stacks of the 3 lights, each with a colour and an intensity. Red has the priority level High,
/// and an intensity of 25%.
const HIGH_RED: u16 = 3;
/// At 100%.
const GREEN: u16 = 4;
/// At 50%, with a Fade out of 1 s.
const BLUE: u16 = 5;
/// 2 cue stacks that are in one solo group with [`HIGH_RED`].
const SOLO: [u16; 2] = [6, 7];
/// Only a position of the 2 Mistrals with a circle.
const CIRCLE: u16 = 8;
/// The GigBAR 2 white at 100%, with [`STROBE`] and [`RED_LASER`].
const STROBES: u16 = 9;
/// The GigBAR 2 white at 50%.
const DIMS: u16 = 10;

/// The channel of the GigBAR 2 takes this value in the programmer.
fn of_bar((channel, value): (u16, u8)) -> Command {
    Command::SetChannels {
        target: Target::Fixture { fixture: 4 },
        channels: ChannelRuns::new(&[(channel, channel)]).unwrap(),
        value,
    }
}

/// The GigBAR 2 gets this part of its light.
fn bar_at(percent: u16) -> Command {
    Command::SetIntensity {
        target: Target::Fixture { fixture: 4 },
        intensity: u16::MAX / 100 * percent,
    }
}

/// Patches a FLAT PRO 7 at [`FLAT`], and stores the colour palette Warm: white with an amber of 50%.
fn patch_flat(sender: &mut Sender) {
    let library = [fixture_library::parse("Cameo-FLAT-PRO-7.qxf", FLAT_PRO).unwrap()];
    let patch = Command::Patch {
        name: text("flat"),
        maker: text("Cameo"),
        model: text("FLAT PRO 7"),
        mode: text("5 Channel RGBWA"),
        at: ChannelNumbers {
            universe: 1,
            address: FLAT,
        },
    };
    sender.begin(patch, &library).unwrap();
    let mut parts = Controls::NONE;
    let amber = Control::new(AMBER).unwrap();
    parts.set(amber, Some(Setting::Amount(0x8000)));
    let warm = Command::StoreColourPalette {
        name: text("Warm"),
        colour: Rgb {
            red: u16::MAX,
            green: u16::MAX,
            blue: u16::MAX,
        },
        parts,
    };
    sender.send(warm).unwrap();
}

/// Patches the GigBAR 2 and records [`STROBES`] and [`DIMS`]. The programmer holds nothing.
fn record_bar(sender: &mut Sender) {
    let library = [fixture_library::parse("Chauvet-GigBAR-2.qxf", GIG_BAR).unwrap()];
    let patch = Command::Patch {
        name: text("GigBAR"),
        maker: text("Chauvet"),
        model: text("GigBAR 2"),
        mode: text("11-channel"),
        at: ChannelNumbers {
            universe: 1,
            address: BAR,
        },
    };
    sender.begin(patch, &library).unwrap();
    let white = Command::SetColour {
        target: Target::Fixture { fixture: 4 },
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
    };
    let strobes = vec![white, bar_at(100), of_bar(STROBE), of_bar(RED_LASER)];
    for (stack, values) in [(STROBES, strobes), (DIMS, vec![white, bar_at(50)])] {
        send_all(sender, values);
        sender.send(Command::Record).unwrap();
        assert_eq!(sender.recorded(), Some(stack));
        let fade = Real::default();
        let target = None;
        sender.send(Command::Release { target, fade }).unwrap();
        sender.send(Command::ReleaseAll).unwrap();
    }
}

/// Records the cue stacks from [`HIGH_RED`] to [`CIRCLE`]. The programmer holds nothing.
fn record_levels(sender: &mut Sender) {
    let of = |stack, percent, [red, green, blue]: [u16; 3]| {
        let colour = Value::Colour(Rgb { red, green, blue });
        let intensity = Value::Intensity(u16::MAX / 100 * percent);
        (stack, vec![to_all(colour), to_all(intensity)])
    };
    let heads = [2, 3].map(|fixture| Command::SetProperty {
        target: Target::Fixture { fixture },
        value: Value::Position(Position {
            pan: 0x4000,
            tilt: 0x4000,
        }),
    });
    let stacks = [
        of(HIGH_RED, 25, [u16::MAX, 0, 0]),
        of(GREEN, 100, [0, u16::MAX, 0]),
        of(BLUE, 50, [0, 0, u16::MAX]),
        of(SOLO[0], 60, [u16::MAX, u16::MAX, 0]),
        of(SOLO[1], 80, [0, u16::MAX, u16::MAX]),
        (CIRCLE, heads.to_vec()),
    ];
    for (stack, values) in stacks {
        send_all(sender, values);
        sender.send(Command::Record).unwrap();
        assert_eq!(sender.recorded(), Some(stack));
        let fade = Real::default();
        let target = None;
        sender.send(Command::Release { target, fade }).unwrap();
        sender.send(Command::ReleaseAll).unwrap();
    }
    let solo = [HIGH_RED, SOLO[0], SOLO[1]].map(|stack| Command::SetSoloGroup {
        stack,
        group: text("solo"),
    });
    let rest = [
        Command::SetPriorityLevel {
            stack: HIGH_RED,
            priority: PriorityLevel::High,
        },
        Command::SetFadeOut {
            stack: BLUE,
            seconds: Real::of(u16::MAX, 1).unwrap(),
        },
    ];
    let circle = put_at((CIRCLE, 1, 1), FxShape::Circle);
    send_all(sender, [solo.to_vec(), rest.to_vec(), circle].concat());
}

/// RECORD-LIVE: the hand goes over a take in a second pass, and the new take gives each frame that the
/// operator saw in this pass. What the hand has on is above the take from its press to its release.
/// Cue stack 1 and [`STACK`] are Flash buttons, and each has a position of the 2 Mistrals. After the
/// end of the pass, what the hand left on is a normal part of the take. On the GigBAR 2 a strobe on the
/// channel that dims and a laser stay as set in each pass and in the replay, and no colour and no
/// intensity turns a laser on (RIG-VARIETY). On the FLAT PRO 7 the white and the amber LED are parts of
/// the colour (ALL-FADERS): a value of the hand is above the take up to its release or to the end of
/// the pass, and the take goes on below it.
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
    let down = |stack| sends(Command::PressButton { stack });
    let up = |stack| sends(Command::ReleaseButton { stack });
    let release_all = || sends(Command::ReleaseAll);
    let on = |stack| {
        sends(Command::StartStack {
            stack,
            when: When::Now,
            at_once: false,
            level: u8::MAX,
        })
    };
    let level = |stack, level| sends(Command::SetFader { stack, level });
    let off = |stack| level(stack, 0);
    let bar = Target::Fixture { fixture: 4 };
    let stop = |stack| sends(Command::StopStack { stack });
    let pixel = |light| Target::Light { light };
    let clear = |target| {
        sends(Command::Release {
            target: Some(target),
            fade: Real::default(),
        })
    };
    let side = || {
        sends(Command::SetProperty {
            target: Target::Fixture { fixture: 2 },
            value: Value::Position(Position {
                pan: 0x9000,
                tilt: 0x3000,
            }),
        })
    };
    let (flat, head) = (
        Target::Fixture { fixture: 5 },
        Target::Fixture { fixture: 2 },
    );
    let holds = |target, value| sends(Command::SetProperty { target, value });
    let [amber, iris] = [(flat, AMBER), (head, IRIS)];
    let goes =
        |(target, number), percent: u16| holds(target, control(number, 0xffff / 100 * percent));
    let free = |(target, number)| {
        let property = control(number, 0).property();
        let fade = Real::default();
        sends(Command::ReleaseProperty {
            target,
            property,
            fade,
        })
    };
    let white = || {
        let (red, green, blue) = (u16::MAX, u16::MAX, u16::MAX);
        holds(flat, Value::Colour(Rgb { red, green, blue }))
    };
    let full = || holds(flat, Value::Intensity(u16::MAX));
    let warm = text("Warm");
    let release_colour = || sends(Command::ReleaseColour { target: flat });
    let later = |action, by| {
        let actions = ActionRuns::new(&[(action, action)]).unwrap();
        Box::new(TakeEdit::Move { actions, by })
    };
    for Second {
        name,
        take,
        hand,
        like,
        third,
        edit,
        end,
        said: presses,
    } in [
        Second {
            name: "The hand has a cue stack on from before the On of the take to after its Off",
            take: &[(4_500, Does::Go), (6_000, Does::Fader(0))],
            hand: &[(2_000, Does::Go), (8_000, Does::Fader(0))],
            like: Some(&[(2_000, Does::Go), (8_000, Does::Fader(0))]),
            ..SECOND
        },
        Second {
            name: "The take starts another cue stack while the hand has one on",
            take: &[(3_000, down(1)), (7_000, up(1))],
            hand: &[(2_000, Does::Go), (5_000, Does::Fader(0))],
            like: None,
            ..SECOND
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
            ..SECOND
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
            ..SECOND
        },
        Second {
            name: "The hand presses Release all before a level of the take",
            take: &[(1_000, Does::Fader(255)), (6_000, Does::Fader(150))],
            hand: &[(4_000, release_all())],
            like: None,
            ..SECOND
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
            ..SECOND
        },
        Second {
            name: "A Normal cue stack of the hand is above a High one that the take starts before it, and up to the end of the pass",
            take: &[(1_000, on(HIGH_RED))],
            hand: &[(2_000, on(GREEN))],
            end: Some((5_000, &[(1_000, on(HIGH_RED)), (2_000, on(GREEN))])),
            ..SECOND
        },
        Second {
            name: "The same with a High one that the take starts after it, and the Fade out of the hand goes to the light of the take",
            take: &[(3_000, on(HIGH_RED))],
            hand: &[(2_000, on(BLUE)), (6_000, off(BLUE))],
            ..SECOND
        },
        Second {
            name: "The lower intensity of the hand is above the one of the take, both with Normal",
            take: &[(1_000, on(GREEN))],
            hand: &[(2_000, on(BLUE))],
            ..SECOND
        },
        Second {
            name: "In 1 pass the priority level decides before the start",
            take: &[(1_000, on(HIGH_RED)), (2_000, on(GREEN))],
            like: Some(&[(1_000, on(HIGH_RED)), (2_000, on(GREEN))]),
            ..SECOND
        },
        Second {
            name: "A cue stack of the hand is above the programmer of the take up to the end of the pass",
            take: &[(500, apply(both, red, 0))],
            hand: &[(2_000, on(GREEN))],
            end: Some((5_000, &[(500, apply(both, red, 0)), (2_000, on(GREEN))])),
            ..SECOND
        },
        Second {
            name: "2 cue stacks of 1 pass have their priority levels over the take",
            take: &[(4_000, on(BLUE))],
            hand: &[(1_000, on(HIGH_RED)), (2_000, on(GREEN))],
            ..SECOND
        },
        Second {
            name: "2 cue stacks of 1 pass with one priority level keep their order, also when the later one stops before the take starts one, and after the end of the pass",
            take: &[(4_000, on(CIRCLE))],
            hand: &[
                (1_000, on(GREEN)),
                (2_000, on(BLUE)),
                (2_500, off(BLUE)),
                (3_500, on(BLUE)),
            ],
            end: Some((
                5_000,
                &[
                    (1_000, on(GREEN)),
                    (2_000, on(BLUE)),
                    (2_500, off(BLUE)),
                    (3_500, on(BLUE)),
                    (4_000, on(CIRCLE)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "The hand starts 2 cue stacks of a solo group, and then the take starts a High one of it",
            take: &[(4_000, on(HIGH_RED))],
            hand: &[(2_000, on(SOLO[0])), (3_000, on(SOLO[1]))],
            ..SECOND
        },
        Second {
            name: "After Release all of the hand the take has nothing on up to the end of the pass",
            take: &[
                (1_000, on(HIGH_RED)),
                (4_000, on(HIGH_RED)),
                (8_000, on(GREEN)),
            ],
            hand: &[(2_000, on(BLUE)), (3_000, release_all())],
            end: Some((6_000, &[(8_000, on(GREEN))])),
            ..SECOND
        },
        Second {
            name: "A position in the programmer of the hand is above a movement FX of the take",
            take: &[(1_000, on(CIRCLE))],
            hand: &[(3_000, side()), (7_000, release())],
            ..SECOND
        },
        Second {
            name: "A position in a cue stack of the hand is above a movement FX of the take",
            take: &[(1_000, on(CIRCLE))],
            hand: &[(3_000, on(1)), (7_000, off(1))],
            ..SECOND
        },
        Second {
            name: "A third pass is above the second one",
            take: &[(4_000, on(HIGH_RED))],
            hand: &[(2_000, on(GREEN))],
            third: &[(3_000, on(BLUE)), (7_000, off(BLUE))],
            ..SECOND
        },
        Second {
            name: "A short third pass leaves 1 pixel on over a second pass of the full song: the next value of the second pass after it shows",
            take: &[(1_000, on(CIRCLE))],
            hand: &[(2_000, apply(both, red, 0)), (8_000, green())],
            third: &[(3_000, apply(pixel(1), blue, 0))],
            end: Some((
                5_000,
                &[
                    (1_000, on(CIRCLE)),
                    (2_000, apply(both, red, 0)),
                    (3_000, apply(pixel(1), blue, 0)),
                    (8_000, green()),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "A short third pass leaves a cue stack on over a second pass of the full song: it stays above the earlier one, and the next High one of the second pass shows",
            take: &[(1_000, on(CIRCLE))],
            hand: &[(2_000, on(BLUE)), (8_000, on(HIGH_RED))],
            third: &[(3_000, on(GREEN))],
            end: Some((
                5_000,
                &[
                    (1_000, on(CIRCLE)),
                    (2_000, on(BLUE)),
                    (3_000, on(GREEN)),
                    (8_000, on(HIGH_RED)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "After a short third pass the second pass is still above the first take",
            take: &[(4_000, on(HIGH_RED))],
            hand: &[(2_000, on(GREEN))],
            third: &[(3_000, side())],
            end: Some((5_000, &[(2_000, on(GREEN)), (3_000, side())])),
            ..SECOND
        },
        Second {
            name: "Release all of the hand at the end of its pass ends its cue stack",
            take: &[(1_000, on(GREEN)), (8_000, on(GREEN))],
            hand: &[(2_000, on(BLUE)), (5_000, release_all())],
            end: Some((
                5_000,
                &[
                    (1_000, on(GREEN)),
                    (2_000, on(BLUE)),
                    (5_000, release_all()),
                    (8_000, on(GREEN)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "A start of the take at the end of the pass ends the cue stack of the hand in its solo group",
            take: &[
                (1_000, on(CIRCLE)),
                (5_000, on(SOLO[1])),
                (7_000, off(SOLO[1])),
            ],
            hand: &[(2_000, on(SOLO[0]))],
            end: Some((
                5_000,
                &[
                    (1_000, on(CIRCLE)),
                    (2_000, on(SOLO[0])),
                    (5_000, on(SOLO[1])),
                    (7_000, off(SOLO[1])),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "A Move of the first of 2 starts of the hand keeps their order",
            take: &[(4_000, on(HIGH_RED))],
            hand: &[(1_000, on(GREEN)), (2_000, on(BLUE))],
            edit: Some((later(0, 500), &[(1_500, on(GREEN)), (2_000, on(BLUE))])),
            ..SECOND
        },
        Second {
            name: "The programmer of the hand has its colour up to the next palette of the take after the pass, over each cue stack",
            take: &[
                (500, apply(both, red, 0)),
                (3_000, on(HIGH_RED)),
                (8_000, apply(both, blue, 0)),
            ],
            hand: &[(2_000, green())],
            end: Some((
                5_000,
                &[
                    (500, apply(both, red, 0)),
                    (2_000, green()),
                    (3_000, on(HIGH_RED)),
                    (8_000, apply(both, blue, 0)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "The hand sets 1 pixel over a palette of the take and lets it go: the palette shows again",
            take: &[(500, apply(both, red, 0))],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (4_000, clear(pixel(1)))],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, apply(pixel(1), blue, 0)),
                (4_000, apply(pixel(1), red, 0)),
            ]),
            ..SECOND
        },
        Second {
            name: "The take has another colour while the hand has 1 pixel: the pixel shows it after the Release",
            take: &[(500, apply(both, red, 0)), (3_000, green())],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (4_000, clear(pixel(1)))],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, apply(pixel(1), blue, 0)),
                (3_000, green()),
                (3_000, apply(pixel(1), blue, 0)),
                (4_000, green()),
            ]),
            ..SECOND
        },
        Second {
            name: "The take starts its palette while the hand has 1 pixel",
            take: &[(3_000, apply(both, red, 0))],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (5_000, clear(pixel(1)))],
            like: Some(&[
                (2_000, apply(pixel(1), blue, 0)),
                (3_000, apply(both, red, 0)),
                (3_000, apply(pixel(1), blue, 0)),
                (5_000, apply(pixel(1), red, 0)),
            ]),
            ..SECOND
        },
        Second {
            name: "The hand lets 1 pixel go in the middle of a Fade of the take",
            take: &[(500, apply(both, red, 0)), (3_000, apply(both, blue, 4))],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (5_000, clear(pixel(1)))],
            ..SECOND
        },
        Second {
            name: "The hand has all lights, and then lets 1 pixel go",
            take: &[(500, apply(both, red, 0))],
            hand: &[(2_000, green()), (4_000, clear(pixel(1)))],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, green()),
                (4_000, apply(pixel(1), red, 0)),
            ]),
            ..SECOND
        },
        Second {
            name: "The hand has all lights and lets 1 pixel go, and the take has more palettes on all lights: this pixel shows each of them",
            take: &[
                (500, apply(both, red, 0)),
                (3_000, apply(both, blue, 0)),
                (6_000, apply(both, red, 0)),
                (9_000, apply(both, blue, 0)),
            ],
            hand: &[(2_000, green()), (4_000, clear(pixel(1)))],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, green()),
                (4_000, apply(pixel(1), blue, 0)),
                (6_000, apply(pixel(1), red, 0)),
                (9_000, apply(pixel(1), blue, 0)),
            ]),
            end: Some((
                8_000,
                &[
                    (500, apply(both, red, 0)),
                    (2_000, green()),
                    (4_000, apply(pixel(1), blue, 0)),
                    (6_000, apply(pixel(1), red, 0)),
                    (9_000, apply(both, blue, 0)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "The hand has 1 pixel and lets all lights go: the next palette of the take on this pixel shows",
            take: &[(500, apply(both, red, 0)), (6_000, apply(pixel(1), red, 0))],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (4_000, clear(both))],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, apply(pixel(1), blue, 0)),
                (4_000, clear(both)),
                (6_000, apply(pixel(1), red, 0)),
            ]),
            ..SECOND
        },
        Second {
            name: "The take lets its palette go while the hand has 1 pixel: the pixel keeps the colour of the hand, and is dark after the Release",
            take: &[(500, apply(both, red, 0)), (3_000, release())],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (5_000, clear(pixel(1)))],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, apply(pixel(1), blue, 0)),
                (3_000, release()),
                (3_000, apply(pixel(1), blue, 0)),
                (5_000, clear(pixel(1))),
            ]),
            ..SECOND
        },
        Second {
            name: "The hand has 1 pixel and lets all lights go: the palette of the take is off up to its next one",
            take: &[(500, apply(both, red, 0)), (7_000, apply(both, blue, 0))],
            hand: &[(2_000, apply(pixel(1), blue, 0)), (4_000, release())],
            like: Some(&[
                (500, apply(both, red, 0)),
                (2_000, apply(pixel(1), blue, 0)),
                (4_000, release()),
                (7_000, apply(both, blue, 0)),
            ]),
            ..SECOND
        },
        Second {
            name: "The hand has 1 pixel and presses Release all: the take has no value on up to the end of the pass",
            take: &[
                (500, apply(both, red, 0)),
                (4_000, apply(both, red, 0)),
                (8_000, apply(both, red, 0)),
            ],
            hand: &[
                (2_000, apply(pixel(1), blue, 0)),
                (3_000, release()),
                (3_000, release_all()),
            ],
            end: Some((6_000, &[(8_000, apply(both, red, 0))])),
            ..SECOND
        },
        Second {
            name: "The hand has 1 pixel up to the next palette of the take after the end of the pass",
            take: &[(500, apply(both, red, 0)), (8_000, green())],
            hand: &[(2_000, apply(pixel(1), blue, 0))],
            end: Some((
                5_000,
                &[
                    (500, apply(both, red, 0)),
                    (2_000, apply(pixel(1), blue, 0)),
                    (8_000, green()),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "The take lets 1 pixel that the hand has go after the end of the pass, and then all lights: the pixel is dark, and its palette does not show again",
            take: &[
                (500, apply(both, red, 0)),
                (7_000, clear(pixel(1))),
                (8_500, release()),
            ],
            hand: &[(2_000, apply(pixel(1), blue, 0))],
            end: Some((
                5_000,
                &[
                    (500, apply(both, red, 0)),
                    (2_000, apply(pixel(1), blue, 0)),
                    (7_000, clear(pixel(1))),
                    (8_500, release()),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "The take sets all lights in the same ms in which the hand sets 1 pixel, and a third pass takes only this pixel and lets it go",
            take: &[(2_000, apply(both, red, 0))],
            hand: &[(2_000, apply(pixel(1), blue, 0))],
            third: &[(3_000, apply(pixel(1), blue, 0)), (4_000, clear(pixel(1)))],
            like: Some(&[
                (2_000, apply(both, red, 0)),
                (2_000, apply(pixel(1), blue, 0)),
                (4_000, apply(pixel(1), red, 0)),
            ]),
            ..SECOND
        },
        Second {
            name: "Stop ends a cue stack that only the take has on, with its Fade out, up to its next On. A second Stop in the Fade out does nothing",
            take: &[(1_000, on(BLUE)), (7_000, on(BLUE))],
            hand: &[(2_000, stop(BLUE)), (2_500, stop(BLUE))],
            like: Some(&[(1_000, on(BLUE)), (2_000, off(BLUE)), (7_000, on(BLUE))]),
            said: Some(1),
            ..SECOND
        },
        Second {
            name: "Stop ends a cue stack that Execute and the take have on, in both, and a second Stop does nothing",
            take: &[(3_000, on(GREEN))],
            hand: &[
                (2_000, on(GREEN)),
                (5_000, stop(GREEN)),
                (5_500, stop(GREEN)),
            ],
            like: Some(&[(2_000, on(GREEN)), (5_000, off(GREEN))]),
            said: Some(2),
            ..SECOND
        },
        Second {
            name: "Stop of a cue stack that is off does nothing",
            take: &[(1_000, on(BLUE))],
            hand: &[(500, stop(BLUE)), (2_000, stop(GREEN))],
            like: Some(&[(1_000, on(BLUE))]),
            said: Some(0),
            ..SECOND
        },
        Second {
            name: "a strobe of the hand over the dimmer of the take",
            take: &[(1_000, on(DIMS))],
            hand: &[(2_000, on(STROBES)), (5_000, stop(STROBES))],
            like: Some(&[
                (1_000, on(DIMS)),
                (2_000, on(STROBES)),
                (5_000, stop(STROBES)),
            ]),
            ..SECOND
        },
        Second {
            name: "the dimmer of the hand over a strobe of the take",
            take: &[(1_000, on(STROBES))],
            hand: &[(2_000, on(DIMS)), (5_000, stop(DIMS))],
            ..SECOND
        },
        Second {
            name: "the fader of the hand on a strobe of the take",
            take: &[(1_000, on(STROBES))],
            hand: &[(3_000, level(STROBES, 128)), (6_000, off(STROBES))],
            like: Some(&[
                (1_000, on(STROBES)),
                (3_000, level(STROBES, 128)),
                (6_000, off(STROBES)),
            ]),
            ..SECOND
        },
        Second {
            name: "an intensity of the hand over a strobe of the take",
            take: &[(1_000, on(STROBES))],
            hand: &[(3_000, sends(bar_at(30))), (6_000, clear(bar))],
            ..SECOND
        },
        Second {
            name: "a strobe of the hand over an intensity that the take holds",
            take: &[(1_000, sends(bar_at(30)))],
            hand: &[(3_000, on(STROBES)), (6_000, stop(STROBES))],
            ..SECOND
        },
        Second {
            name: "the amber and the iris of the hand over the ones of the take, up to their release: the take has them again from its next values",
            take: &[
                (500, full()),
                (700, white()),
                (1_000, goes(amber, 50)),
                (1_000, goes(iris, 50)),
                (6_000, goes(amber, 20)),
                (6_000, goes(iris, 20)),
                (8_000, apply(flat, blue, 2)),
            ],
            hand: &[
                (2_000, goes(amber, 100)),
                (2_500, goes(iris, 100)),
                (4_000, free(amber)),
                (4_500, free(iris)),
            ],
            like: Some(&[
                (500, full()),
                (700, white()),
                (1_000, goes(amber, 50)),
                (1_000, goes(iris, 50)),
                (2_000, goes(amber, 100)),
                (2_500, goes(iris, 100)),
                (4_000, free(amber)),
                (4_500, free(iris)),
                (6_000, goes(amber, 20)),
                (6_000, goes(iris, 20)),
                (8_000, apply(flat, blue, 2)),
            ]),
            ..SECOND
        },
        Second {
            name: "the amber and the iris of the hand while the take changes its own, up to the end of the pass, and then a new colour of the take",
            take: &[
                (500, full()),
                (700, white()),
                (1_000, goes(amber, 50)),
                (1_000, goes(iris, 50)),
                (3_000, goes(amber, 20)),
                (3_000, goes(iris, 20)),
                (8_000, apply(flat, blue, 2)),
            ],
            hand: &[(2_000, goes(amber, 100)), (2_500, goes(iris, 100))],
            end: Some((
                5_000,
                &[
                    (500, full()),
                    (700, white()),
                    (2_000, goes(amber, 100)),
                    (2_500, goes(iris, 100)),
                    (8_000, apply(flat, blue, 2)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "a new colour of the hand over a colour and an amber of the take, up to the end of the pass: the amber does not come back with it",
            take: &[
                (500, full()),
                (700, white()),
                (1_000, goes(amber, 50)),
                (8_000, goes(amber, 20)),
            ],
            hand: &[(2_000, apply(flat, blue, 1))],
            end: Some((
                5_000,
                &[
                    (500, full()),
                    (2_000, apply(flat, blue, 1)),
                    (8_000, goes(amber, 20)),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "the hand lets only its colour go, over a palette with an amber that the take got in this time: the amber shows",
            take: &[(500, full()), (4_000, apply(flat, warm, 0))],
            hand: &[(2_000, apply(flat, blue, 1)), (6_000, release_colour())],
            ..SECOND
        },
        Second {
            name: "a palette with an amber of the hand over a colour of the take, up to the end of the pass",
            take: &[
                (500, full()),
                (1_000, apply(flat, blue, 0)),
                (8_000, white()),
            ],
            hand: &[(2_000, apply(flat, warm, 1))],
            end: Some((
                5_000,
                &[
                    (500, full()),
                    (1_000, apply(flat, blue, 0)),
                    (2_000, apply(flat, warm, 1)),
                    (8_000, white()),
                ],
            )),
            ..SECOND
        },
        Second {
            name: "a palette with an amber over an amber of the same pass, a value of the hand in its Fade, and its release after the Fade",
            take: &[
                (500, full()),
                (1_000, goes(amber, 20)),
                (2_000, apply(flat, warm, 2)),
                (8_000, goes(amber, 20)),
            ],
            hand: &[(2_500, goes(amber, 100)), (4_500, free(amber))],
            like: Some(&[
                (500, full()),
                (1_000, goes(amber, 20)),
                (2_000, apply(flat, warm, 2)),
                (2_500, goes(amber, 100)),
                (4_500, free(amber)),
                (8_000, goes(amber, 20)),
            ]),
            ..SECOND
        },
        Second {
            name: "the hand lets its colour go, and the colour of the take comes back with its amber at its next value",
            take: &[
                (500, full()),
                (700, white()),
                (1_000, goes(amber, 50)),
                (6_000, white()),
                (7_000, goes(amber, 20)),
            ],
            hand: &[(2_000, apply(flat, blue, 1)), (4_000, clear(flat))],
            ..SECOND
        },
    ] {
        let (mut engine, mut sender, wakes) = movers();
        record_3_cues(&mut engine, &mut sender);
        record_levels(&mut sender);
        record_bar(&mut sender);
        patch_flat(&mut sender);
        for stack in [1, STACK] {
            let press = Press::Flash;
            sender
                .send(Command::SetButtonPress { stack, press })
                .unwrap();
        }
        sender.open_song(SONG, no_phases()).unwrap();
        let begun = wakes.wake().unwrap();
        let (end, after) = end.map_or((LENGTH, None), |(end, busk)| (end, Some(busk)));
        let edited = edit.as_ref().map(|(_, does)| *does);
        // the light of each pass, and the take that comes from it
        let passes = [
            (like, None),
            (after, None),
            (Some(take), Some(1)),
            (edited, None),
            (Some(hand), Some(2)),
            ((!third.is_empty()).then_some(third), Some(3)),
            (Some(&[][..]), None),
        ];
        let mut seen: Vec<Option<Vec<Vec<u8>>>> = Vec::new();
        for (number, (does, stores)) in (1..).zip(passes) {
            let Some(does) = does else {
                seen.push(None);
                continue;
            };
            // the engine time goes on by the 40 beats of the song
            let from = begun + number * 40 * BEAT;
            play_from(&mut sender, &wakes, from);
            seen.push(Some(busk((&mut engine, &mut sender, &wakes), from, does)));
            let said = deeds(&mut sender, from);
            if let (Some(2), Some(presses)) = (stores, presses) {
                assert_eq!(said.len(), presses, "{name}: {said:?}");
            }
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
                let mut pass = pass_of(said);
                let last = if third.is_empty() { 2 } else { 3 };
                pass.end(Duration::from_millis(if number == last {
                    end
                } else {
                    LENGTH
                }));
                let take = (sender.base()).prepare_take(SONG, number, &pass, true);
                sender.admit(take).unwrap();
            }
            if let (Some(2), Some((edit, _))) = (stores, &edit) {
                sender
                    .send(Command::EditTake {
                        take: 2,
                        edit: **edit,
                    })
                    .unwrap();
            }
        }
        let [like, after, _, edited, second, third, Some(again)] = &seen[..] else {
            panic!("the last pass is the replay");
        };
        let second = second.as_ref().unwrap();
        if let Some(like) = like {
            let last = third.as_ref().unwrap_or(second);
            assert_eq!(wrong(like, last), [], "{name}: the hand over the take");
        }
        let mut live = (edited.as_ref().or(third.as_ref()).unwrap_or(second)).clone();
        if let Some(after) = after {
            let place = usize::try_from(end / 100).unwrap();
            live[place..].clone_from_slice(&after[place..]);
        }
        assert_eq!(wrong(&live, again), [], "{name}: the new take");
        let bar = |frame: &Vec<u8>, channel| frame[usize::from(BAR + channel) - 2];
        for (pass, frames) in [("the hand over the take", second), ("the new take", again)] {
            let set: Vec<u8> = frames.iter().map(|frame| bar(frame, STROBE.0)).collect();
            assert_eq!(
                set.contains(&STROBE.1),
                name.contains("strobe"),
                "{name}: {pass}"
            );
            // dark, 30% and 50% of the band of the dimmer, or the strobe
            assert!(
                set.iter()
                    .all(|value| [0, 38, 63, STROBE.1].contains(value)),
                "{name}: {pass}"
            );
            for frame in frames {
                let lasers = [RED_LASER.0, GREEN_LASER].map(|channel| bar(frame, channel));
                assert!(
                    [[0, 0], [RED_LASER.1, 0]].contains(&lasers),
                    "{name}: {pass}"
                );
            }
        }
        let jumps = begun + 9 * 40 * BEAT;
        play_from(&mut sender, &wakes, jumps);
        jumps_give((&mut engine, &mut sender, &wakes), jumps, &live, name);
        wakes.run();
    }
}

/// TAKE-SAYS-OFF: Stop of a cue stack is Stop of its play in Execute, also while it waits for its start
/// and while it is kept. It changes nothing in the cue stack of a phase, of a cue of the song, or of a
/// take of the song on the other deck.
#[test]
fn stop_of_a_cue_stack_is_stop_of_its_play_and_leaves_the_rest_of_the_songs() {
    for (other_end, when) in [
        (OtherEnd::Reveal, When::Now),
        (OtherEnd::Reveal, When::Bar),
        (OtherEnd::Stay, When::Now),
        (OtherEnd::Stay, When::Bar),
    ] {
        let of_play: [fn(PlayId) -> Command; 2] = [
            |play| Command::StopPlay { play },
            |_| Command::StopStack { stack: BLUE },
        ];
        let [by_play, by_stack] = of_play.map(|command| {
            let (mut engine, mut sender, wakes) = movers();
            record_3_cues(&mut engine, &mut sender);
            record_levels(&mut sender);
            sender.send(Command::SetOtherEnd { other_end }).unwrap();
            let begun = wakes.wake().unwrap();
            let start = Command::StartStack {
                stack: BLUE,
                when,
                at_once: false,
                level: u8::MAX,
            };
            let Begun::Started { play } = sender.begin(start, &[]).unwrap() else {
                panic!("the cue stack starts");
            };
            sender.take_done();
            let does = [100, 3_000].map(|at| (at, sends(command(play))));
            let light = busk((&mut engine, &mut sender, &wakes), begun, &does);
            let said = deeds(&mut sender, begun);
            wakes.run();
            (light, said)
        });
        let case = format!("{other_end:?}, {when:?}");
        assert_eq!(wrong(&by_play.0, &by_stack.0), [], "{case}");
        assert_eq!(by_stack.1, by_play.1, "{case}");
    }

    for (by, on_deck) in [
        (By::Phase, false),
        (By::Cue, false),
        (By::TakeFrom(2), true),
    ] {
        let case = format!("{by:?}, on the other deck: {on_deck}");
        let stop = sends(Command::StopStack { stack: BLUE });
        let [alone, stopped] = [vec![], vec![(2_000, stop)]].map(|does| {
            let (mut engine, mut sender, wakes) = movers();
            record_3_cues(&mut engine, &mut sender);
            record_levels(&mut sender);
            play_drop(&mut sender, by, BLUE);
            let begun = wakes.wake().unwrap();
            if on_deck {
                let another = [8; 32];
                sender.open_song(another, no_phases()).unwrap();
                sender.perform_song(true).unwrap();
                let side = Some((SONG, SongMaps::default()));
                sender.deck_songs([None, side]).unwrap();
                let from = i64::try_from(begun.as_nanos()).unwrap();
                let deck = Followed {
                    number: 2,
                    plays: true,
                    pitch: 0,
                    course: Course::run(0, from, 1_000_000),
                };
                let song = SongOnDeck {
                    song: Some(SONG),
                    deck: Some(deck),
                    level: u8::MAX,
                };
                let open = SongOnDeck {
                    song: Some(another),
                    ..SongOnDeck::NONE
                };
                let follow = Follow {
                    open,
                    linked: true,
                    sides: [SongOnDeck::NONE, song],
                };
                let report = None;
                let heard = Heard { follow, report };
                engine.follows().unwrap().push(heard).unwrap();
            } else {
                play_from(&mut sender, &wakes, begun);
            }
            sender.take_done();
            let light = busk((&mut engine, &mut sender, &wakes), begun, &does);
            assert!(sender.take_done().is_empty(), "{case}: Stop is no action");
            wakes.run();
            light
        });
        assert_ne!(alone[5], alone[25], "{case}: the song has the cue stack on");
        assert_eq!(wrong(&alone, &stopped), [], "{case}: the song keeps it");
    }
}

/// RECORD-LIVE: the take holds the zoom of the first Mistral, a colour on the strip and the zoom of the
/// second Mistral. The hand lets the colour go in the replay. It stays away after an edit that takes
/// the first zoom out of the take, and after Undo, and each other light stays as it is.
#[test]
fn values_that_the_hand_let_go_stay_away_after_an_edit_of_the_take() {
    let (mut engine, mut sender, wakes) = movers();
    record_3_cues(&mut engine, &mut sender);
    sender.open_song(SONG, no_phases()).unwrap();
    let [strip, first, second] = [1, 2, 3].map(|fixture| Target::Fixture { fixture });
    let set = |target, value| Command::SetProperty { target, value };
    let colour = |red, green| {
        let blue = 0;
        set(strip, Value::Colour(Rgb { red, green, blue }))
    };
    let zoom = |target| set(target, control(ZOOM_LINE, u16::MAX));
    let mut now = wakes.wake().unwrap() + Duration::from_secs(1);
    play_from(&mut sender, &wakes, now);
    let start = now;
    let go = Command::Go { stack: STACK };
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

/// RECORD-LIVE: 8 places are free, and each of the 2 cue stacks of the take has 5 FX. After an edit they
/// run together: the heads stand at the position of the later one, and its Circles start when the
/// first one ends. Undo gives the light of before.
#[test]
fn an_edit_of_a_take_with_no_place_for_its_fx_shows_the_values_of_the_later_cue_stack() {
    let (mut engine, mut sender, wakes) = movers();
    let middle = hold_middle();
    for command in [middle, Command::Record, Command::ReleaseAll] {
        sender.send(command).unwrap();
    }
    for stack in [1, 2] {
        for at in 1..=5 {
            send_all(&mut sender, put_at((stack, 1, at), FxShape::Circle));
        }
    }
    let desk = (&mut engine, &mut sender, &wakes);
    fill(desk, 3, MOST - Cue::FX, &[]);
    // a movement moves no value of a higher priority level
    let priority = PriorityLevel::High;
    let high = Command::SetPriorityLevel { stack: 2, priority };
    sender.send(high).unwrap();
    sender.open_song(SONG, no_phases()).unwrap();
    let ms = Duration::from_millis;
    let on = |stack| Deed::On {
        stack,
        full: None,
        holds: None,
    };
    let off = |stack| Deed::Off {
        stack,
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
        [500, 2_200, 3_500, 4_200].map(|at| {
            now += ms(100);
            wakes.set_time(now);
            sender.jump_song(ms(at)).unwrap();
            let channels = channels_at(&mut engine, &wakes, now);
            (channels, waiting(&mut engine))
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
    let [dark, first, nothing, second] = &before;
    assert_eq!(dark, nothing);
    assert!(first != nothing && second != nothing);
    assert!(before.iter().all(|(_, waits)| waits.is_empty()));
    sender.send(start_2(-2_000)).unwrap();
    let [_, both, alone, _] = light(&mut sender);
    let position = |channels: &[u8]| channels[usize::from(FINE) - 1..][..4].to_vec();
    let middle = [0x80, 0, 0x80, 0];
    assert_eq!((position(&both.0), both.1), (middle.to_vec(), vec![0]));
    assert_ne!(position(&alone.0), middle, "after Off of Cue stack 1");
    assert_eq!(alone.1, [0; 0], "after Off of Cue stack 1");
    sender.send(Command::Undo).unwrap();
    assert_eq!(light(&mut sender), before);
    sender.send(start_2(500)).unwrap();
    let later = [nothing, first, nothing, nothing].map(Clone::clone);
    assert_eq!(light(&mut sender), later);
    wakes.run();
}

/// How long each cue of [`put_chase`] shows.
const HOLD: Duration = Duration::from_millis(200);

/// The scripts of a chase. The script `n.js` of its Cue n shows n in the first pixel.
struct Scripts {
    /// The cues whose scripts are loaded now, and the most that were loaded at one time.
    loaded: Mutex<Vec<u8>>,
    most: AtomicUsize,
    /// The loads that began of the script of each cue, from Cue 1 on.
    loads: Vec<AtomicUsize>,
    /// The script of a cue loads and draws when nobody holds the gate of the cue.
    gates: Vec<Mutex<()>>,
    /// Tells the test each picture that the script of a cue draws, from Cue 1 on.
    drew: Vec<mpsc::Sender<()>>,
}

impl Scripts {
    fn load(self: &Arc<Self>, drawing: &FxDrawing) -> Script {
        let file = drawing.script.file.as_str();
        let cue = file.trim_end_matches(".js").parse().unwrap();
        self.loads[usize::from(cue) - 1].fetch_add(1, SeqCst);
        self.pass(cue);
        let mut loaded = self.loaded.lock().unwrap();
        loaded.push(cue);
        self.most.fetch_max(loaded.len(), SeqCst);
        Script {
            cue,
            tells: Tells {
                drawn: 0,
                gate: None,
            },
            of: Arc::clone(self),
        }
    }

    fn pass(&self, cue: u8) {
        drop(self.gates[usize::from(cue) - 1].lock());
    }

    /// The cues whose script is loaded more than one time now.
    fn twice(&self) -> Vec<u8> {
        let mut loaded = self.loaded.lock().unwrap().clone();
        loaded.sort_unstable();
        let twice = loaded.windows(2).filter(|two| two[0] == two[1]);
        twice.map(|two| two[0]).collect()
    }
}

/// A script that is loaded, until it goes. It shows the picture of [`Tells`], with its step in the
/// second pixel.
struct Script {
    cue: u8,
    tells: Tells,
    of: Arc<Scripts>,
}

impl Draw for Script {
    fn draw(
        &mut self,
        drawing: &FxDrawing,
        frame: FxFrame,
        cells: &mut [[u8; 3]],
    ) -> Result<(), FxFault> {
        self.of.pass(self.cue);
        self.tells.draw(drawing, frame, cells)?;
        cells[1][1] = cells[0][0];
        cells[0][0] = self.cue;
        let _ = self.of.drew[usize::from(self.cue) - 1].send(());
        Ok(())
    }
}

impl Drop for Script {
    fn drop(&mut self) {
        let mut loaded = self.of.loaded.lock().unwrap();
        let place = loaded.iter().position(|cue| *cue == self.cue);
        loaded.remove(place.unwrap());
    }
}

/// The scripts `1.js` to `count.js`, what loads them, and the pictures that each of them draws.
fn scripts(count: u8) -> (Arc<Scripts>, LoadDraw, Vec<Receiver<()>>) {
    let (drew, draws) = (0..count).map(|_| mpsc::channel()).unzip();
    let scripts = Arc::new(Scripts {
        loaded: Mutex::default(),
        most: AtomicUsize::new(0),
        loads: (0..count).map(|_| AtomicUsize::new(0)).collect(),
        gates: (0..count).map(|_| Mutex::new(())).collect(),
        drew,
    });
    let load: LoadDraw = {
        let scripts = Arc::clone(&scripts);
        Arc::new(move |drawing| Ok(Box::new(scripts.load(drawing))))
    };
    (scripts, load, draws)
}

/// Draws the FX with these [`scripts`].
fn put_scripts(engine: &mut Engine, count: u8) -> (Arc<Scripts>, Vec<Receiver<()>>) {
    let (scripts, load, draws) = scripts(count);
    engine.draw_with(&load).unwrap();
    (scripts, draws)
}

/// The new cue stack `stack` is a chase of cues of [`HOLD`], and does not run: 1 cue for each of
/// `marks`, which it has as the zoom of the first Mistral. The cues have no script.
fn put_chase(
    (engine, sender, wakes): (&mut Engine, &mut Sender, &Wakes),
    stack: u16,
    marks: RangeInclusive<u8>,
) {
    for (cue, mark) in (1..).zip(marks) {
        let mark = Command::SetChannels {
            target: Target::Fixture { fixture: 2 },
            channels: ChannelRuns::new(&[(ZOOM, ZOOM)]).unwrap(),
            value: mark,
        };
        let record = match cue {
            1 => Command::Record,
            _ => Command::RecordCue { stack },
        };
        let hold = Command::SetHold {
            stack,
            cue,
            seconds: Real::of(u16::MAX / 5, 1).unwrap(),
        };
        for command in [mark, record, hold] {
            sender.send(command).unwrap();
        }
        cues_shown(engine, wakes);
    }
    sender.send(Command::ReleaseAll).unwrap();
}

/// Runs the frames in which the engine takes a change, loads the scripts and gets their pictures.
fn load(engine: &mut Engine, wakes: &Wakes) {
    for _ in 0..3 {
        cues_shown(engine, wakes);
        wakes.written().unwrap();
    }
}

/// Starts the cue stack `stack`.
fn start(sender: &mut Sender, stack: u16) -> PlayId {
    let start = Command::StartStack {
        stack,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    };
    let Begun::Started { play } = sender.begin(start, &[]).unwrap() else {
        panic!("Cue stack {stack} starts");
    };
    play
}

/// The script of the cue `cue` of a chase whose cue has the mark `mark`.
fn put_script_of(cue: (u16, u16), mark: u8) -> Vec<Command> {
    put_script(cue, &format!("{mark}.js"))
}

/// The cue of [`put_chase`] that the zoom shows in the next frame, and the one whose script shows: 0
/// when no script does.
fn cues_shown(engine: &mut Engine, wakes: &Wakes) -> [u8; 2] {
    engine.latest();
    wakes.wake().unwrap();
    let frame = engine.latest();
    [FINE + ZOOM - 1, 1].map(|address| frame.sent(1, address))
}

/// The time of `cues` cues, from the start of the chase up to the middle of the last cue.
fn cues_of(cues: u32) -> Duration {
    cues * HOLD - HOLD / 2
}

/// Each change of what `shown` gives in the frames of the next `time`.
fn changes_in<T: PartialEq>(wakes: &Wakes, time: Duration, mut shown: impl FnMut() -> T) -> Vec<T> {
    let end = wakes.now() + time;
    let mut changes = Vec::new();
    while wakes.now() < end {
        let now = shown();
        if changes.last() != Some(&now) {
            changes.push(now);
        }
    }
    changes
}

/// A cue stack has more scripts than the engine loads at one time. In 2 rounds of its chase the first
/// frame of each cue has the picture of its script, because the scripts that come next are loaded
/// before. The same is true in a take with a Go for each cue: from Play on, and from the next Go on
/// after a jump. The script of the cue that shows is loaded one time. The picture of a script that waits
/// stays when the Size of its layer changes, because this changes only the join.
#[test]
fn each_cue_of_many_scripts_starts_with_its_picture_and_the_engine_loads_a_part_of_them() {
    const CUES: u8 = FX_SCRIPTS as u8 + 8;
    let (mut engine, mut sender, wakes) = movers();
    let (scripts, draws) = put_scripts(&mut engine, CUES);
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=CUES);
    for cue in 1..=CUES {
        send_all(&mut sender, put_script_of((2, cue.into()), cue));
    }
    load(&mut engine, &wakes);
    assert_ne!(draws[0].try_iter().count(), 0, "the script of Cue 1 waits");
    for size in [50, 100] {
        let size = FxChange::Size(Percent::new(size).unwrap());
        sender.send(set((2, 1, 1), size)).unwrap();
        load(&mut engine, &wakes);
        assert_eq!(draws[0].try_iter().count(), 0, "pictures after {size:?}");
    }
    start(&mut sender, 2);
    let mut run = |time| {
        changes_in(&wakes, time, || {
            let cues = cues_shown(&mut engine, &wakes);
            wakes.written().unwrap();
            assert_eq!(scripts.twice(), [0; 0], "in the frame of {cues:?}");
            cues
        })
    };
    let shown = run(cues_of(2 * u32::from(CUES)));
    let round: Vec<_> = (1..=CUES).map(|cue| [cue; 2]).collect();
    assert_eq!(shown, round.repeat(2), "the chase");

    let (stack, timing) = (2, StackTiming::Cue);
    sender.send(Command::ReleaseAll).unwrap();
    sender.send(Command::SetTiming { stack, timing }).unwrap();
    let (full, holds) = (None, None);
    let on = (BEAT, Deed::On { stack, full, holds });
    let goes = (1..CUES).map(|cue| (BEAT + HOLD * u32::from(cue), Deed::Go { stack, row: 0 }));
    sender.open_song(SONG, no_phases()).unwrap();
    let pass = pass_of([on].into_iter().chain(goes));
    let take = sender.base().prepare_take(SONG, 1, &pass, true);
    sender.admit(take).unwrap();
    sender.play_song().unwrap();
    let shown = run(BEAT + cues_of(CUES.into()));
    assert_eq!(shown, [&[[0; 2]], &round[..]].concat(), "the take");
    let half = CUES / 2;
    sender.jump_song(BEAT + cues_of(half.into())).unwrap();
    let shown = run(u32::from(CUES - half) * HOLD);
    assert!(
        shown.ends_with(&round[half.into()..]),
        "after a jump: {shown:?}"
    );
    let most = scripts.most.load(SeqCst);
    assert!(most <= FX_SCRIPTS, "{most} scripts were loaded at one time");
    wakes.run();
}

/// Cue stack 2 has more scripts than the engine loads at one time. Beside it, the first frame of each
/// cue of another cue stack has the picture of its script: while Cue stack 2 runs, after its stop, and
/// after a cue that refers to it. The same is true for a cue stack that starts while a cue of another
/// one shows it, and after the hand took Cue stack 2 from a take that has a Go for each cue.
#[test]
fn a_cue_stack_of_40_scripts_takes_no_thread_from_the_next_cue_of_another_one() {
    const CUES: u8 = FX_SCRIPTS as u8 + 8;
    let (mut engine, mut sender, wakes) = movers();
    let (_scripts, _draws) = put_scripts(&mut engine, CUES + 4);
    // Cue stack 3 is a chase of 2 cues. Cue 1 of Cue stack 4 and of Cue stack 5 has a script, and
    // Cue 2 refers to Cue stack 2 and to Cue stack 3.
    for (stack, marks) in [(2, 1..=CUES), (3, 41..=42), (4, 43..=43), (5, 44..=44)] {
        let desk = (&mut engine, &mut sender, &wakes);
        put_chase(desk, stack, marks.clone());
        for (cue, mark) in (1..).zip(marks) {
            send_all(&mut sender, put_script_of((stack, cue), mark));
        }
    }
    for (stack, to) in [(4, 2), (5, 3)] {
        sender.send(Command::ReferCue { stack, to }).unwrap();
        let timing = StackTiming::Cue;
        sender.send(Command::SetTiming { stack, timing }).unwrap();
    }
    let seconds = real(10);
    let fade_out = Command::SetFadeOut { stack: 2, seconds };
    sender.send(fade_out).unwrap();
    let mut run = |time| {
        changes_in(&wakes, time, || {
            let cues = cues_shown(&mut engine, &wakes);
            wakes.written().unwrap();
            cues
        })
    };
    let mut shown = Vec::new();

    for (other_end, case) in [
        (OtherEnd::Reveal, "in the Fade out of Cue stack 2"),
        (OtherEnd::Stay, "while Cue stack 2 is kept"),
    ] {
        sender.send(Command::SetOtherEnd { other_end }).unwrap();
        run(HOLD);
        let play = start(&mut sender, 2);
        run(cues_of(1));
        sender.send(Command::StopPlay { play }).unwrap();
        run(cues_of(1));
        start(&mut sender, 3);
        shown.push((case, run(cues_of(2))));
        sender.send(Command::ReleaseAll).unwrap();
    }

    run(HOLD);
    start(&mut sender, 2);
    start(&mut sender, 3);
    shown.push(("while Cue stack 2 runs", run(cues_of(4))));
    sender.send(Command::ReleaseAll).unwrap();

    run(HOLD);
    let of_4 = [1, 2, 1].map(|cues| {
        sender.send(Command::Go { stack: 4 }).unwrap();
        run(cues_of(cues))
    });
    shown.push(("after a cue that refers to Cue stack 2", of_4.concat()));
    sender.send(Command::ReleaseAll).unwrap();

    run(HOLD);
    let of_5 = [1, 1].map(|cues| {
        sender.send(Command::Go { stack: 5 }).unwrap();
        run(cues_of(cues))
    });
    start(&mut sender, 3);
    let own = run(cues_of(1));
    let case = "while a cue that refers to it shows";
    shown.push((case, [of_5.concat(), own].concat()));

    sender.send(Command::ReleaseAll).unwrap();

    let (stack, timing) = (2, StackTiming::Cue);
    sender.send(Command::SetTiming { stack, timing }).unwrap();
    let (full, holds) = (None, None);
    let on = (HOLD, Deed::On { stack, full, holds });
    let goes = (1..CUES).map(|cue| (BEAT * u32::from(cue), Deed::Go { stack, row: 0 }));
    sender.open_song(SONG, no_phases()).unwrap();
    let pass = pass_of([on].into_iter().chain(goes));
    let take = sender.base().prepare_take(SONG, 1, &pass, true);
    sender.admit(take).unwrap();
    sender.play_song().unwrap();
    run(2 * HOLD);
    sender.send(Command::SetFader { stack, level: 0 }).unwrap();
    run(HOLD);
    start(&mut sender, 3);
    let case = "after the hand took Cue stack 2 from a take";
    shown.push((case, run(cues_of(2))));

    let chase = [[41, 41], [42, 42]];
    let expected = [
        ("in the Fade out of Cue stack 2", chase.to_vec()),
        ("while Cue stack 2 is kept", chase.to_vec()),
        ("while Cue stack 2 runs", chase.repeat(2)),
        (
            "after a cue that refers to Cue stack 2",
            vec![[43, 43], [1, 1], [2, 2], [43, 43]],
        ),
        (
            "while a cue that refers to it shows",
            vec![[44, 44], [41, 41], [41, 41]],
        ),
        (
            "after the hand took Cue stack 2 from a take",
            chase.to_vec(),
        ),
    ];
    assert_eq!(shown, expected);
    wakes.run();
}

/// Cue 2 and Cue 3 get their scripts while Cue 1 shows, and the script of Cue 2 does not end its
/// load. The script of Cue 1 draws in each frame, and that of Cue 3 loads in this time: the first
/// frame of Cue 3 has its picture. Only Cue 2 is dark.
#[test]
fn a_script_that_loads_slowly_holds_up_no_script_of_another_cue() {
    let (mut engine, mut sender, wakes) = movers();
    let (scripts, draws) = put_scripts(&mut engine, 3);
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=3);
    send_all(&mut sender, put_script_of((2, 1), 1));
    load(&mut engine, &wakes);
    let closed = scripts.gates[1].lock().unwrap();
    start(&mut sender, 2);
    let mut frames = 0;
    let shown = changes_in(&wakes, cues_of(3), || {
        draws[0].try_iter().for_each(drop);
        let cues = cues_shown(&mut engine, &wakes);
        frames += 1;
        if cues[0] == 1 {
            // the script of Cue 2 has its first ask from the second frame on, and never ends it
            wakes.written_but(u64::from(frames > 1)).unwrap();
            (draws[0].try_recv()).expect("the script of Cue 1 draws in each frame");
        }
        if frames == 1 {
            for cue in [2, 3] {
                send_all(&mut sender, put_script_of((2, cue.into()), cue));
            }
        }
        if frames == 4 {
            (draws[2].try_recv()).expect("the script of Cue 3 loads");
        }
        cues
    });
    assert_eq!(shown, [[1, 1], [2, 0], [3, 3]]);
    drop(closed);
    wakes.run();
}

/// What the pixels of the strip show of the picture `drawn` of the script of the cue `cue`, with this
/// [`FxWhite`] as [`Tells`] gives it: `run` after the press, which is at `press` in engine time. A beat
/// has 500 ms.
fn pixels((cue, drawn): (u8, u8), white: u8, press: Duration, run: Duration) -> Vec<u8> {
    let count = |time: Duration| 1 + u8::try_from(time.as_millis() / BEAT.as_millis()).unwrap();
    vec![cue, count(press + run), drawn, white, count(run), 0]
}

/// What the pixels of the strip show in `light`, at each of its times.
fn strip(light: &TopicLight) -> Vec<&[u8]> {
    (light.at.iter())
        .map(|at| at.fixtures[0].rgb.as_slice())
        .collect()
}

/// What `light` says of the scripts that give no good picture, at each of its times.
fn shows(light: &TopicLight) -> Vec<Vec<ScriptShows>> {
    let shows = |scripts: &[ScriptShown]| scripts.iter().map(|one| one.shows).collect();
    light.at.iter().map(|at| shows(&at.scripts)).collect()
}

/// A preview of an FX with a script shows its picture, and each setting changes the picture at once. A
/// topic that moves draws 60 pictures in a second, and its script goes on with the new setting. The script of
/// a still one starts again and draws each picture up to the time of the topic, and again for a new
/// tempo.
#[test]
fn a_setting_changes_the_picture_of_a_watched_script_at_once() {
    let step = BEAT / 5;
    let (mut engine, mut sender, wakes) = movers();
    let (scripts, load, _draws) = scripts(2);
    let previews = Previews::start(Universes::ONE, &load, engine.output_waits()).unwrap();
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=1);
    send_all(&mut sender, put_script_of((2, 1), 1));
    let [still, moving, other] = [(); 3].map(|()| Client::new(&previews, &mut sender));
    let late = BEAT * 2 + step;
    let after = |id, times: &[Duration]| {
        let ms = |time: &Duration| time.as_millis().try_into().unwrap();
        cue_at(id, (2, 1), At::After(times.iter().map(ms).collect()))
    };

    // no picture before the script draws
    let held = scripts.gates[0].lock().unwrap();
    still.watch(vec![after(1, &[Duration::ZERO, late])]);
    moving.watch(vec![cue_at(1, (2, 1), At::Now)]);
    let press = BEAT * 3 + step;
    stage_at((&mut engine, &sender, &wakes), &previews, press);
    let waits = vec![ScriptShows::Waits];
    let first = still.light();
    assert_eq!(shows(&first), [waits.clone(), waits.clone()]);
    assert_eq!(strip(&first), [[0; 6]; 2]);
    let first = moving.light();
    assert_eq!(
        (shows(&first), strip(&first)),
        (vec![waits], vec![&[0; 6][..]])
    );
    drop(held);
    // 66 pictures after the first one in 1100 ms
    let first = pixels((1, 1), 1, press, Duration::ZERO);
    let last = pixels((1, 67), 1, press, late);
    assert_eq!(strip(&still.drawn()), [&first[..], &last]);
    assert_eq!(strip(&moving.drawn()), [first]);

    // the pictures of the script that moves: 6 in each step of 100 ms
    stage_at((&mut engine, &sender, &wakes), &previews, press + step);
    let picture = pixels((1, 7), 1, press, step);
    assert_eq!(strip(&moving.drawn()), [picture]);
    still.watch(vec![after(2, &[late])]);
    let picture = pixels((1, 67), 1, press + step, late);
    assert_eq!(strip(&still.drawn()), [picture]);

    // a setting, then another file
    let white = set((2, 1, 1), FxChange::White(FxWhite::Rgbw));
    let file = set((2, 1, 1), FxChange::Script(text("2.js")));
    for (steps, change, still_shows, moving_shows) in
        [(2, white, (1, 67), (1, 13)), (3, file, (2, 67), (2, 1))]
    {
        sender.send(change).unwrap();
        stage_at(
            (&mut engine, &sender, &wakes),
            &previews,
            press + step * steps,
        );
        let picture = pixels(moving_shows, 2, press, step * steps);
        assert_eq!(strip(&moving.drawn()), [picture], "{change:?}");
        let picture = pixels(still_shows, 2, press + step * steps, late);
        assert_eq!(strip(&still.drawn()), [picture], "{change:?}");
    }

    // The script draws for 60 BPM while the tempo changes 2 times more. It starts again only after this
    // picture, for the last tempo: after 1100 ms it is in its step 2, and with 240 BPM in its step 5.
    moving.watch(Vec::new());
    let loads = scripts.loads[1].load(SeqCst);
    let held = scripts.gates[1].lock().unwrap();
    for (steps, bpm) in [(4, 60), (5, 180), (6, 240)] {
        let bpm = Bpm::new(bpm).unwrap();
        sender.send(Command::SetInternalTempo { bpm }).unwrap();
        let at = press + step * steps;
        stage_at((&mut engine, &sender, &wakes), &previews, at);
        other.wait();
    }
    assert_eq!(still.lights(), [], "while the script draws");
    drop(held);
    let steps_of = [(); 2].map(|()| strip(&still.drawn())[0][4]);
    assert_eq!(steps_of, [2, 5]);
    assert_eq!(scripts.loads[1].load(SeqCst), loads + 2);
    wakes.run();
}

/// A still preview of a chase shows Cue 2 at 2 times. Its script started with its cue, and drew each picture
/// since then.
#[test]
fn a_still_preview_starts_each_script_with_its_cue() {
    let (mut engine, mut sender, wakes) = movers();
    let (_scripts, load, _draws) = scripts(2);
    let previews = Previews::start(Universes::ONE, &load, engine.output_waits()).unwrap();
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=2);
    for cue in [1, 2] {
        send_all(&mut sender, put_script_of((2, cue.into()), cue));
    }
    let still = Client::new(&previews, &mut sender);
    let light = Of::Stack { stack: 2 };
    let at = At::After(vec![350, 100, 250]);
    still.watch(vec![Topic { id: 1, light, at }]);
    stage_at((&mut engine, &sender, &wakes), &previews, BEAT * 8);
    let light = still.drawn();
    let drawn: Vec<_> = (strip(&light).iter()).map(|rgb| (rgb[0], rgb[2])).collect();
    // Cue 1 starts with the press, and Cue 2 in the first frame after 200 ms
    assert_eq!(drawn, [(2, 10), (1, 7), (2, 4)]);
    wakes.run();
}

/// A script does not answer, first a still one and then one that moves. After 1 second of engine time
/// its topic says so and keeps the last picture, and a new topic with this file says so at once and
/// loads no script. The scripts of the other topics go on. When the script answers, its picture shows.
#[test]
fn a_script_that_does_not_answer_stops_only_its_own_picture() {
    let step = BEAT / 5;
    let little = step / 10;
    let (mut engine, mut sender, wakes) = movers();
    let (scripts, load, _draws) = scripts(2);
    let previews = Previews::start(Universes::ONE, &load, engine.output_waits()).unwrap();
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=2);
    for cue in [1, 2] {
        send_all(&mut sender, put_script_of((2, cue.into()), cue));
    }
    let [still, same, moving, other] = [(); 4].map(|()| Client::new(&previews, &mut sender));
    let mut stage = |at| stage_at((&mut engine, &sender, &wakes), &previews, at);
    let [waits, no_answer] =
        [ScriptShows::Waits, ScriptShows::NoAnswer].map(|shows| vec![vec![shows]]);
    let loads = |cue: usize| scripts.loads[cue - 1].load(SeqCst);

    // only the still topic is there
    let press = BEAT * 4;
    let held = scripts.gates[0].lock().unwrap();
    still.watch(vec![cue_at(1, (2, 1), At::After(vec![0]))]);
    stage(press);
    assert_eq!(shows(&still.light()), waits);
    for steps in 1..10 {
        stage(press + step * steps);
    }
    stage(press + step * 10 - little);
    other.wait();
    assert_eq!(still.lights(), [], "before 1 second");
    assert_eq!(previews.load().no_answer, 0, "before 1 second");
    stage(press + step * 10 + little);
    other.wait();
    let after: Vec<_> = still.lights().iter().map(shows).collect();
    assert_eq!(after, std::slice::from_ref(&no_answer), "after 1 second");
    assert_eq!(previews.load().no_answer, 1, "after 1 second");

    // another topic with the same file, and one with another file
    same.watch(vec![cue_at(1, (2, 1), At::After(vec![500]))]);
    assert_eq!(shows(&same.light()), no_answer);
    let press_2 = press + step * 10 + little;
    moving.watch(vec![cue_at(1, (2, 2), At::Now)]);
    for steps in 0..3 {
        // 6 pictures in each step of 100 ms
        let picture = pixels((2, 1 + 6 * steps), 1, press_2, step * steps.into());
        assert_eq!(strip(&moving.drawn()), [picture]);
        stage(press_2 + step * u32::from(steps + 1));
    }
    let last = moving.drawn();
    assert_eq!(strip(&last), [pixels((2, 19), 1, press_2, step * 3)]);
    other.wait();
    assert_eq!((still.lights(), same.lights()), (vec![], vec![]));
    assert_eq!(loads(1), 1, "while the script does not answer");
    drop(held);
    assert_eq!(
        strip(&still.drawn()),
        [pixels((1, 1), 1, press, Duration::ZERO)]
    );
    stage(press_2 + step * 4);
    assert_eq!(strip(&same.drawn())[0][0], 1);
    assert_eq!(loads(1), 2, "after its answer");

    // the script that moves stops after its last picture
    let last = moving.drawn();
    let begun = press_2 + step * 5;
    let held = scripts.gates[1].lock().unwrap();
    for steps in 0..10 {
        stage(begun + step * steps);
    }
    stage(begun + step * 10 - little);
    other.wait();
    assert_eq!(moving.lights(), [], "before 1 second");
    stage(begun + step * 10 + little);
    other.wait();
    let after = moving.lights();
    assert_eq!(after.iter().map(shows).collect::<Vec<_>>(), [no_answer]);
    assert_eq!(strip(&after[0]), strip(&last), "it keeps its last picture");
    drop(held);
    let next = moving.drawn();
    assert_eq!(strip(&next)[0][0], 2);
    assert_ne!(strip(&next), strip(&last));
    assert_eq!((still.lights(), same.lights()), (vec![], vec![]));
    wakes.run();
}

/// At most 8 scripts of the previews are loaded at one time. The ninth one waits until one of them has
/// its picture. When they do not answer, they do not count any more.
#[test]
fn a_ninth_script_waits_until_a_thread_is_free() {
    for answers in [true, false] {
        let step = BEAT / 5;
        let (mut engine, mut sender, wakes) = movers();
        let (scripts, load, _draws) = scripts(9);
        let previews = Previews::start(Universes::ONE, &load, engine.output_waits()).unwrap();
        put_chase((&mut engine, &mut sender, &wakes), 2, 1..=9);
        for cue in 1..=9 {
            send_all(&mut sender, put_script_of((2, cue.into()), cue));
        }
        let [client, other] = [(); 2].map(|()| Client::new(&previews, &mut sender));
        let mut stage = |at| stage_at((&mut engine, &sender, &wakes), &previews, at);
        let press = BEAT * 8;
        let picture = |cue| pixels((cue, 1), 1, press, Duration::ZERO);
        let mut held: Vec<_> = (scripts.gates[..8].iter())
            .map(|gate| gate.lock().unwrap())
            .collect();
        let topic = |id: u32| cue_at(id, (2, id.try_into().unwrap()), At::After(vec![0]));
        client.watch((1..=9).map(topic).collect());
        stage(press);
        other.wait();
        let waits: Vec<_> = (client.lights().iter())
            .map(|light| (light.id, shows(light)))
            .collect();
        let all_wait: Vec<_> = (1..=9)
            .map(|id| (id, vec![vec![ScriptShows::Waits]]))
            .collect();
        assert_eq!(waits, all_wait);
        assert_eq!(scripts.loads[8].load(SeqCst), 0, "no thread is free");
        let mut left: Vec<u8> = (1..=8).collect();
        if answers {
            drop(held.remove(2));
            left.remove(2);
            let third = client.drawn();
            assert_eq!((third.id, strip(&third)), (3, vec![&picture(3)[..]]));
            stage(press + step);
            let ninth = client.drawn();
            assert_eq!((ninth.id, strip(&ninth)[0][0]), (9, 9));
        } else {
            for steps in 1..=11 {
                stage(press + step * steps);
            }
            let mut lights = vec![client.light()];
            while !lights.iter().any(|light| light.id == 9) {
                lights.push(client.light());
            }
            other.wait();
            lights.extend(client.lights());
            lights.sort_by_key(|light| light.id);
            let found: Vec<_> = lights
                .iter()
                .map(|light| (light.id, shows(light)))
                .collect();
            let mut expected: Vec<_> = (1..=8)
                .map(|id| (id, vec![vec![ScriptShows::NoAnswer]]))
                .collect();
            expected.push((9, vec![vec![]]));
            assert_eq!(found, expected);
            assert_eq!(strip(&lights[8])[0][0], 9);
        }
        drop(held);
        let mut came: Vec<_> = (left.iter())
            .map(|_| client.drawn())
            .map(|light| (light.id, strip(&light).concat()))
            .collect();
        came.sort_unstable();
        let expected: Vec<_> = (left.iter())
            .map(|&cue| (u32::from(cue), picture(cue)))
            .collect();
        assert_eq!(came, expected);
        let loads: Vec<_> = scripts.loads.iter().map(|one| one.load(SeqCst)).collect();
        assert_eq!(loads, [1; 9]);
        wakes.run();
    }
}

/// 9 topics move, each with a script, and 8 threads draw for them. A still topic gets its picture at the same
/// time. The ninth script gets a thread when the turn of another one is over, and then that one waits.
#[test]
fn scripts_that_move_take_turns_and_leave_a_thread_to_a_still_preview() {
    let step = BEAT / 5;
    let (mut engine, mut sender, wakes) = movers();
    let (_scripts, load, _draws) = scripts(10);
    let previews = Previews::start(Universes::ONE, &load, engine.output_waits()).unwrap();
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=10);
    for cue in 1..=10 {
        send_all(&mut sender, put_script_of((2, cue.into()), cue));
    }
    let [moving, still] = [(); 2].map(|()| Client::new(&previews, &mut sender));
    let mut stage = |at| stage_at((&mut engine, &sender, &wakes), &previews, at);
    let press = BEAT * 8;
    let cue = |id: u32| (2, id.try_into().unwrap());
    moving.watch((1..=9).map(|id| cue_at(id, cue(id), At::Now)).collect());
    stage(press);
    // each script with a thread gives 1 light in a frame
    let drawn = || {
        let mut ids: Vec<_> = (0..8).map(|_| moving.drawn().id).collect();
        ids.sort_unstable();
        ids
    };
    assert_eq!(drawn(), (1..=8).collect::<Vec<_>>());
    still.watch(vec![cue_at(1, cue(10), At::After(vec![0]))]);
    assert_eq!(strip(&still.drawn())[0][0], 10);
    let frames: Vec<_> = (1..=45)
        .map(|steps| {
            stage(press + step * steps);
            drawn()
        })
        .collect();
    let has = |id| frames.iter().position(|ids| ids.contains(&id));
    assert!(has(9).is_some(), "the ninth script draws: {frames:?}");
    let waits = (1..=8).find(|id| frames.iter().any(|ids| !ids.contains(id)));
    let waits = waits.expect("a script waits while the ninth one draws");
    assert!(frames.last().unwrap().contains(&waits), "its next turn");
    wakes.run();
}

/// The stage has as many scripts as it can load. A preview of the next one has its picture, and each cue
/// of the stage starts with that of its own script.
#[test]
fn a_watched_script_takes_no_thread_from_the_stage() {
    const CUES: u8 = FX_SCRIPTS as u8 + 1;
    let (mut engine, mut sender, wakes) = movers();
    let (scripts, load_script, _draws) = scripts(CUES);
    engine.draw_with(&load_script).unwrap();
    let previews = Previews::start(Universes::ONE, &load_script, engine.output_waits()).unwrap();
    put_chase((&mut engine, &mut sender, &wakes), 2, 1..=CUES);
    for cue in 1..=CUES {
        send_all(&mut sender, put_script_of((2, cue.into()), cue));
    }
    load(&mut engine, &wakes);
    let loaded = || {
        let mut loaded = scripts.loaded.lock().unwrap().clone();
        loaded.sort_unstable();
        loaded
    };
    assert_eq!(loaded(), (1..CUES).collect::<Vec<_>>());
    let client = Client::new(&previews, &mut sender);
    client.watch(vec![cue_at(1, (2, CUES.into()), At::Now)]);
    stage(&mut engine, &sender, &previews);
    assert_eq!(strip(&client.drawn())[0][0], CUES);
    assert_eq!(loaded(), (1..=CUES).collect::<Vec<_>>());
    start(&mut sender, 2);
    let shown = changes_in(&wakes, cues_of(4), || {
        let cues = cues_shown(&mut engine, &wakes);
        wakes.written().unwrap();
        stage(&mut engine, &sender, &previews);
        cues
    });
    assert_eq!(shown, [[1; 2], [2; 2], [3; 2], [4; 2]]);
    assert_eq!(strip(&client.drawn())[0][0], CUES);
    wakes.run();
}

/// A script with a still picture. The name of its file has the colours of its cells, which it repeats.
struct Still(Vec<[u8; 3]>);

impl Still {
    fn of(drawing: &FxDrawing) -> Self {
        let cells = drawing.script.file.as_str().split(' ').map(|cell| {
            let colours = cell.split(',').map(|colour| colour.parse().unwrap());
            colours.collect::<Vec<_>>().try_into().unwrap()
        });
        Self(cells.collect())
    }
}

impl Draw for Still {
    fn draw(&mut self, _: &FxDrawing, _: FxFrame, cells: &mut [[u8; 3]]) -> Result<(), FxFault> {
        for (cell, colour) in cells.iter_mut().zip(self.0.iter().cycle()) {
            *cell = *colour;
        }
        Ok(())
    }
}

/// Loads each script as [`Still`].
fn load_still() -> LoadDraw {
    Arc::new(|drawing| Ok(Box::new(Still::of(drawing))))
}

/// Draws each FX with a script as [`Still`].
fn draw_still(engine: &mut Engine) {
    engine.draw_with(&load_still()).unwrap();
}

/// The settings of an FX.
type Layer = Vec<FxChange>;

/// The script [`Still`] with `cells`, which gives `gives` and joins with `join` at the size `size`.
fn layer(cells: &str, gives: FxGives, join: FxJoin, size: u8) -> Layer {
    vec![
        FxChange::Script(text(cells)),
        FxChange::White(FxWhite::Rgb),
        FxChange::Gives(gives),
        FxChange::Join(join),
        FxChange::Size(Percent::new(size).unwrap()),
    ]
}

/// The same with this White.
fn white(white: FxWhite, layer: Layer) -> Layer {
    [layer, vec![FxChange::White(white)]].concat()
}

/// One colour at the size `size`.
fn one_colour(rgb: [u8; 3], size: u8) -> Layer {
    let [red, green, blue] = rgb.map(|byte| Real::of(u16::from(byte) * 257, 100).unwrap());
    vec![
        FxChange::Colour(CueColour { red, green, blue }),
        FxChange::Size(Percent::new(size).unwrap()),
    ]
}

/// Adds `layers` to the cue `cue` of the cue stack `stack`, which has no FX: the first one is the lowest.
fn put_layers(sender: &mut Sender, (stack, cue): (u16, u16), layers: &[Layer]) {
    for (at, layer) in (1..).zip(layers) {
        send_all(sender, add((stack, cue, at), layer.iter().copied()));
    }
}

fn colour([red, green, blue]: [u8; 3]) -> Value {
    let [red, green, blue] = [red, green, blue].map(|byte| u16::from(byte) * 257);
    Value::Colour(Rgb { red, green, blue })
}

/// The intensity `byte` of 255.
fn intensity(byte: u8) -> Value {
    Value::Intensity(u16::from(byte) * 257)
}

/// The intensity, the red, the green and the blue of a light.
type Lit = [u8; 4];

/// What the lights of the group `all` show in the last frame: the dimmer and the colour of each
/// Mistral, which mixes it from cyan, magenta and yellow, then the bytes of each pixel, which has no
/// dimmer.
fn lit(engine: &mut Engine) -> ([Lit; 2], [[u8; 3]; 2]) {
    let frame = engine.latest();
    let mistral = |dimmer, cyan| {
        let [red, green, blue] = [0, 1, 2].map(|at| u8::MAX - frame.sent(1, cyan + at));
        [frame.sent(1, dimmer), red, green, blue]
    };
    let pixel = |first: u16| [0, 1, 2].map(|at| frame.sent(1, first + at));
    (
        [
            mistral(FINE + 6, FINE + 15),
            mistral(COARSE + 4, COARSE + 13),
        ],
        [pixel(1), pixel(4)],
    )
}

/// The intensity in parts of 1000, then the red, the green and the blue that a light must show.
type Light = [u16; 4];

/// Checks that the first Mistral and the first pixel show the first one of `lights`, and the others
/// the second one, up to `near` in each byte. The intensity scales the colour of a pixel in 16 bits, and
/// a byte at the output is the high one of its word.
fn assert_lit(engine: &mut Engine, lights: [Light; 2], near: u8, case: &str) {
    let high = |word: u32| u8::try_from(word >> 8).unwrap();
    let expected = lights.map(|[intensity, colour @ ..]| {
        let part = |word: u32| (word * u32::from(intensity) + 500) / 1000;
        let colour = colour.map(|byte| u32::from(byte) * 257);
        let [red, green, blue] = colour.map(high);
        let mistral = [high(part(u32::from(u16::MAX))), red, green, blue];
        (mistral, colour.map(|word| high(part(word))))
    });
    let expected = (
        expected.map(|(mistral, _)| mistral),
        expected.map(|(_, pixel)| pixel),
    );
    let found = lit(engine);
    let bytes = |(mistrals, pixels): ([Lit; 2], [[u8; 3]; 2])| {
        (mistrals.concat().into_iter())
            .chain(pixels.concat())
            .collect::<Vec<_>>()
    };
    let wrong = (bytes(found).into_iter().zip(bytes(expected)))
        .any(|(found, expected)| found.abs_diff(expected) > near);
    assert!(!wrong, "{case}: {found:?} is not {expected:?}");
}

/// The cells of the pictures: the first one is on the first pixel and the first Mistral.
const A: &str = "200,100,40 100,200,0";
const B: &str = "0,30,60 90,0,30";
const MASK: &str = "255,51,0 102,255,255";
const STEP: &str = "100,100,100 0,30,60";
/// The brightness 40% and 100%, and 80% and 20%.
const GREY: &str = "102,102,102 255,255,255";
const CROSS: &str = "204,204,204 51,51,51";

/// FX-LAYERS: the FX of a cue join from the lowest to the highest, over the values of the cue. The
/// intensity and the colour of each light are values calculated by hand. `v` is the value of the layer
/// from 0 to 1, and `s` its size: Mask gives `below * (1 - s + s * v)`, Add gives `below + s * v` and
/// Subtract gives `below - s * v`. Between cue stacks the highest intensity wins, and the latest colour.
#[test]
fn the_layers_of_a_cue_join_from_the_lowest_to_the_highest() {
    use FxGives::{Brightness, Colour};
    use FxJoin::{Add, Mask, Normal, Subtract};

    /// The case, the values of Cue stack 1, those of Cue stack 2, which starts later, the cue stack
    /// with the layers, the layers, and the light.
    type Case = (
        &'static str,
        Vec<Value>,
        Vec<Value>,
        u16,
        Vec<Layer>,
        [Light; 2],
    );
    let a = |size| layer(A, Colour, Normal, size);
    let alone = |case, layers, lights| -> Case { (case, vec![], vec![], 1, layers, lights) };
    let over = |case, values, layers, lights| -> Case { (case, values, vec![], 1, layers, lights) };
    // the 2 lights with this intensity in a cue with the colour of A in its first cell
    let same = |first, second| [first, second].map(|level| [level, 200, 100, 40]);
    // the colours of A at these intensities
    let of_a = |first, second| [[first, 200, 100, 40], [second, 100, 200, 0]];
    let cases = [
        alone("one layer", vec![a(60)], of_a(600, 600)),
        alone(
            "Normal covers the layer below",
            vec![a(100), layer(B, Colour, Normal, 60)],
            [[600, 0, 30, 60], [600, 90, 0, 30]],
        ),
        alone(
            "Mask",
            vec![a(100), layer(MASK, Colour, Mask, 100)],
            [[1000, 200, 20, 0], [1000, 40, 200, 0]],
        ),
        alone(
            "Mask at the size 50%",
            vec![a(100), layer(MASK, Colour, Mask, 50)],
            [[1000, 200, 60, 20], [1000, 70, 200, 0]],
        ),
        alone(
            "Add",
            vec![a(100), layer(STEP, Colour, Add, 100)],
            [[1000, 255, 200, 140], [1000, 100, 230, 60]],
        ),
        alone(
            "Add at the size 50%",
            vec![a(100), layer(STEP, Colour, Add, 50)],
            [[1000, 250, 150, 90], [1000, 100, 215, 30]],
        ),
        alone(
            "Subtract",
            vec![a(100), layer(STEP, Colour, Subtract, 100)],
            [[1000, 100, 0, 0], [1000, 100, 170, 0]],
        ),
        alone(
            "Subtract at the size 50%",
            vec![a(100), layer(STEP, Colour, Subtract, 50)],
            [[1000, 150, 50, 0], [1000, 100, 185, 0]],
        ),
        alone(
            "a colour that joins leaves the intensity",
            vec![a(60), layer(MASK, Colour, Mask, 100)],
            [[600, 200, 20, 0], [600, 40, 200, 0]],
        ),
        alone(
            "Add, then Mask",
            vec![
                a(100),
                layer(STEP, Colour, Add, 100),
                layer(MASK, Colour, Mask, 100),
            ],
            [[1000, 255, 40, 0], [1000, 40, 230, 60]],
        ),
        alone(
            "Mask, then Add",
            vec![
                a(100),
                layer(MASK, Colour, Mask, 100),
                layer(STEP, Colour, Add, 100),
            ],
            [[1000, 255, 120, 100], [1000, 40, 230, 60]],
        ),
        alone(
            "Normal covers the layers below it, also a mask",
            vec![
                layer(B, Colour, Normal, 100),
                layer(GREY, Brightness, Mask, 100),
                layer(MASK, Colour, Mask, 100),
                a(60),
            ],
            of_a(600, 600),
        ),
        alone(
            "Mask over One colour",
            vec![
                one_colour([200, 100, 40], 60),
                layer(MASK, Colour, Mask, 100),
            ],
            [[600, 200, 20, 0], [600, 80, 100, 40]],
        ),
        alone(
            "One colour covers the layers below it",
            vec![
                a(100),
                layer(GREY, Brightness, Mask, 100),
                one_colour([200, 100, 40], 60),
            ],
            same(600, 600),
        ),
        alone(
            "a movement joins nothing",
            vec![
                a(100),
                vec![FxChange::Size(Percent::new(60).unwrap())],
                layer(MASK, Colour, Mask, 100),
            ],
            [[1000, 200, 20, 0], [1000, 40, 200, 0]],
        ),
        // a cue that gives a light no intensity and no colour: 100%, from black
        alone(
            "only Add",
            vec![layer(STEP, Colour, Add, 100)],
            [[1000, 100, 100, 100], [1000, 0, 30, 60]],
        ),
        alone(
            "only Mask",
            vec![layer(MASK, Colour, Mask, 100)],
            [[1000, 0, 0, 0]; 2],
        ),
        alone(
            "only Subtract",
            vec![layer(STEP, Colour, Subtract, 100)],
            [[1000, 0, 0, 0]; 2],
        ),
        alone(
            "Brightness",
            vec![a(100), layer(GREY, Brightness, Normal, 100)],
            of_a(400, 1000),
        ),
        // 0.4 x 0.6 = 0.24
        alone(
            "Brightness at the size 60%",
            vec![a(100), layer(GREY, Brightness, Normal, 60)],
            of_a(240, 600),
        ),
        // the brightness of full red is 0.299, and that of full blue is 0.114
        alone(
            "the brightness of a colour",
            vec![a(100), layer("255,0,0 0,0,255", Brightness, Normal, 100)],
            of_a(299, 114),
        ),
        alone(
            "Brightness as Mask",
            vec![a(60), layer(GREY, Brightness, Mask, 100)],
            of_a(240, 600),
        ),
        // 0.6 x (0.5 + 0.5 x 0.4) = 0.42
        alone(
            "Brightness as Mask at the size 50%",
            vec![a(60), layer(GREY, Brightness, Mask, 50)],
            of_a(420, 600),
        ),
        alone(
            "Brightness as Add",
            vec![a(20), layer(GREY, Brightness, Add, 100)],
            of_a(600, 1000),
        ),
        alone(
            "Brightness as Subtract",
            vec![a(60), layer(GREY, Brightness, Subtract, 100)],
            of_a(200, 0),
        ),
        alone(
            "Normal Brightness covers only the brightness below it",
            vec![
                a(60),
                layer(MASK, Colour, Mask, 100),
                layer(GREY, Brightness, Subtract, 100),
                layer(CROSS, Brightness, Normal, 100),
            ],
            [[800, 200, 20, 0], [200, 40, 200, 0]],
        ),
        alone(
            "Colour covers the brightness below it",
            vec![layer(GREY, Brightness, Normal, 100), a(60)],
            of_a(600, 600),
        ),
        over(
            "Mask over the values of the cue",
            vec![colour([200, 100, 40]), intensity(153)],
            vec![layer(MASK, Colour, Mask, 100)],
            [[600, 200, 20, 0], [600, 80, 100, 40]],
        ),
        over(
            "Brightness as Mask over the values of the cue",
            vec![colour([200, 100, 40]), intensity(153)],
            vec![layer(GREY, Brightness, Mask, 100)],
            same(240, 600),
        ),
        over(
            "Brightness in a cue with only a colour",
            vec![colour([200, 100, 40])],
            vec![layer(GREY, Brightness, Normal, 100)],
            same(400, 1000),
        ),
        over(
            "Brightness as Mask in a cue with only a colour",
            vec![colour([200, 100, 40])],
            vec![layer(GREY, Brightness, Mask, 100)],
            same(0, 0),
        ),
        // 80% and 20%, and 60% of another cue stack
        (
            "the higher one of a Brightness and another cue stack",
            vec![],
            vec![intensity(153)],
            1,
            vec![a(100), layer(CROSS, Brightness, Normal, 100)],
            of_a(800, 600),
        ),
        (
            "the higher one of a Subtract and another cue stack",
            vec![],
            vec![intensity(153)],
            1,
            vec![a(100), layer(CROSS, Brightness, Subtract, 100)],
            of_a(600, 800),
        ),
        (
            "a mask is on the values of its own cue stack only",
            vec![colour([200, 100, 40]), intensity(153)],
            vec![intensity(255)],
            2,
            vec![layer(CROSS, Brightness, Mask, 100)],
            same(800, 600),
        ),
        (
            "a Brightness over the colour of an earlier cue stack",
            vec![colour([200, 100, 40]), intensity(51)],
            vec![intensity(0)],
            2,
            vec![layer(GREY, Brightness, Normal, 100)],
            same(400, 1000),
        ),
    ];
    for (case, first, second, stack, layers, lights) in cases {
        let (mut engine, mut sender, wakes) = movers_with(&first);
        draw_still(&mut engine);
        if !second.is_empty() {
            send_all(&mut sender, second.into_iter().map(to_all).collect());
            sender.send(Command::Record).unwrap();
        }
        put_layers(&mut sender, (stack, 1), &layers);
        load(&mut engine, &wakes);
        assert_lit(&mut engine, lights, 0, case);
        wakes.run();
    }
}

/// The light of a strip with a white of its own: the layers join red, green and blue, and then the
/// highest script with a Colour as Normal says how the white shows. RGBW does, when the cue has none.
#[test]
fn the_highest_colour_script_says_how_the_joined_colour_uses_the_white() {
    use FxGives::{Brightness, Colour};
    use FxJoin::{Add, Mask, Normal, Subtract};
    use FxWhite::{Rgb, Rgbw, RgbwBrighter};
    /// The address of the strip.
    const STRIP: u16 = 301;

    let a = || layer("200,100,40", Colour, Normal, 100);
    let less = || layer("0,0,20", Colour, Subtract, 100);
    let cases = [
        (
            "the white comes after the join",
            vec![],
            vec![
                white(Rgbw, a()),
                white(Rgb, layer("55,0,20", Colour, Add, 100)),
            ],
            [195, 40, 0, 60],
        ),
        (
            "with the white on top",
            vec![],
            vec![white(RgbwBrighter, a()), white(Rgb, less())],
            [200, 100, 20, 20],
        ),
        (
            "with no white",
            vec![],
            vec![white(Rgb, a()), white(Rgbw, less())],
            [200, 100, 20, 0],
        ),
        (
            "the higher one of 2 colours",
            vec![],
            vec![
                white(Rgb, layer("10,20,30", Colour, Normal, 100)),
                white(Rgbw, a()),
                white(Rgb, layer("255,255,255", Colour, Mask, 100)),
            ],
            [160, 60, 0, 40],
        ),
        (
            "a brightness says nothing about the white",
            vec![],
            vec![
                white(Rgbw, a()),
                white(Rgb, layer("255,255,255", Brightness, Normal, 100)),
            ],
            [160, 60, 0, 40],
        ),
        (
            "the colour of the cue",
            vec![colour([200, 100, 40]), intensity(255)],
            vec![white(Rgb, less())],
            [180, 80, 0, 20],
        ),
    ];
    for (case, values, layers, strip) in cases {
        let (mut engine, mut sender, wakes) = movers();
        draw_still(&mut engine);
        let at = ChannelNumbers {
            universe: 1,
            address: STRIP,
        };
        let light = [Member::Fixture { fixture: 4 }];
        let commands = [
            Command::PatchStrip {
                name: text("white"),
                pixels: Pixels::try_from(1).unwrap(),
                color: Color::Rgbw,
                at,
            },
            Command::SetGroup {
                name: text("all"),
                members: MemberList::Fits(Members::new(&light).unwrap()),
            },
        ];
        send_all(&mut sender, commands.to_vec());
        // a cue with no value for the strip gets its values from the layers
        let pan = Command::SetProperty {
            target: Target::Fixture { fixture: 2 },
            value: Value::Position(Position { pan: 0, tilt: 0 }),
        };
        let values = values.into_iter().map(to_all);
        send_all(&mut sender, values.chain([pan, Command::Record]).collect());
        put_layers(&mut sender, (2, 1), &layers);
        load(&mut engine, &wakes);
        let frame = engine.latest();
        let shown = [0, 1, 2, 3].map(|at| frame.sent(1, STRIP + at));
        assert_eq!(shown, strip, "{case}");
        wakes.run();
    }
}

/// A Brightness acts on each light with a dimmer: on a light with a colour wheel, which no colour of a
/// script changes, and one time on the dimmer that 4 heads share. The colour of the heads stays.
#[test]
fn a_brightness_acts_on_a_light_with_a_colour_wheel_and_on_a_shared_dimmer() {
    const SPOT: &[u8] = include_bytes!("../../rig/tests/definitions/American-DJ-Focus-Spot-4Z.qxf");
    const BAR: &[u8] = include_bytes!("../../rig/tests/definitions/Cameo-CLMPAR3.qxf");
    let (mut engine, mut sender, wakes) = movers();
    draw_still(&mut engine);
    let library = [("spot.qxf", SPOT), ("bar.qxf", BAR)]
        .map(|(file, text)| fixture_library::parse(file, text).unwrap());
    let patch = |maker, model, mode, address| Command::Patch {
        name: text(model),
        maker: text(maker),
        model: text(model),
        mode: text(mode),
        at: ChannelNumbers {
            universe: 1,
            address,
        },
    };
    let members = [4, 5].map(|fixture| Member::Fixture { fixture });
    let group = Command::SetGroup {
        name: text("all"),
        members: MemberList::Fits(Members::new(&members).unwrap()),
    };
    for command in [
        patch("American DJ", "Focus Spot 4Z", "16 Channel", 301),
        patch("Cameo", "CLMPAR3", "21 Channel", 401),
        group,
    ] {
        sender.begin(command, &library).unwrap();
    }
    let a = layer("200,100,40", FxGives::Colour, FxJoin::Normal, 100);
    let grey = layer("102,102,102", FxGives::Brightness, FxJoin::Normal, 100);
    // the dimmer of the spot and of the bar, then the red, green and blue of the 1st and the 4th head
    let mut shown = |layers: &[Layer]| {
        put_layers(&mut sender, (1, 1), layers);
        load(&mut engine, &wakes);
        let frame = engine.latest();
        let dimmers = [307, 402].map(|at| frame.sent(1, at));
        let heads = [404, 416].map(|red| [0, 1, 2].map(|at| frame.sent(1, red + at)));
        for _ in layers {
            let remove = Command::RemoveFx {
                stack: 1,
                cue: 1,
                at: 1,
            };
            sender.send(remove).unwrap();
        }
        (dimmers, heads)
    };
    let heads = [[200, 100, 40]; 2];
    assert_eq!(
        shown(std::slice::from_ref(&a)),
        ([0, 255], heads),
        "with no brightness"
    );
    assert_eq!(
        shown(&[a, grey]),
        ([102, 102], heads),
        "with the brightness"
    );
    wakes.run();
}

/// A Go from a cue with layers to a cue with no FX fades from the light of the layers: before the Go it
/// shows, in the middle of the Fade in the light is between the 2 cues, and at the end it is the light
/// of the second cue. Back fades to the light of the layers in the same way. When the second cue has a
/// channel value on each channel of the pixels, their light goes in a straight line at the output.
#[test]
fn a_go_from_layers_fades_from_the_light_that_they_join() {
    use FxGives::{Brightness, Colour};
    use FxJoin::{Mask, Normal, Subtract};
    let a = || layer(A, Colour, Normal, 100);
    // (case, the layers of Cue 1, its light, the light in the middle)
    let cases = [
        (
            "a colour",
            vec![a()],
            [[1000, 200, 100, 40], [1000, 100, 200, 0]],
            [[1000, 100, 100, 140], [1000, 50, 150, 120]],
        ),
        (
            "Mask",
            vec![a(), layer(MASK, Colour, Mask, 100)],
            [[1000, 200, 20, 0], [1000, 40, 200, 0]],
            [[1000, 100, 60, 120], [1000, 20, 150, 120]],
        ),
        (
            "Subtract, below black",
            vec![a(), layer("255,40,0 0,255,255", Colour, Subtract, 100)],
            [[1000, 0, 60, 40], [1000, 100, 0, 0]],
            [[1000, 0, 80, 140], [1000, 50, 50, 120]],
        ),
        // 0.4 and 1 give 0.7
        (
            "Brightness",
            vec![a(), layer(GREY, Brightness, Normal, 100)],
            [[400, 200, 100, 40], [1000, 100, 200, 0]],
            [[700, 100, 100, 140], [1000, 50, 150, 120]],
        ),
        (
            "Brightness as Mask",
            vec![a(), layer(GREY, Brightness, Mask, 100)],
            [[400, 200, 100, 40], [1000, 100, 200, 0]],
            [[700, 100, 100, 140], [1000, 50, 150, 120]],
        ),
    ];
    let direct = [(1, 0), (2, 100), (3, 240)].map(|(at, value)| Command::SetChannels {
        target: Target::Fixture { fixture: 1 },
        channels: ChannelRuns::new(&[(at, at), (at + 3, at + 3)]).unwrap(),
        value,
    });
    let runs = (cases.iter()).flat_map(|case| [(case, &[][..]), (case, &direct[..])]);
    for ((case, layers, before, middle), direct) in runs {
        let case = match direct {
            [] => String::from(*case),
            _ => format!("{case}, to channel values"),
        };
        let (mut engine, mut sender, wakes) = movers();
        draw_still(&mut engine);
        let second = [colour([0, 100, 240]), intensity(255)].map(to_all);
        send_all(&mut sender, [&second, direct].concat());
        let timing = StackTiming::Cue;
        let fade_in = |cue| Command::SetFadeIn {
            stack: 1,
            cue,
            seconds: Real::of(u16::MAX, 1).unwrap(),
        };
        for command in [
            Command::RecordCue { stack: 1 },
            Command::ReleaseAll,
            Command::SetTiming { stack: 1, timing },
            fade_in(2),
        ] {
            sender.send(command).unwrap();
        }
        put_layers(&mut sender, (1, 1), layers);
        load(&mut engine, &wakes);
        let play = start(&mut sender, 1);
        load(&mut engine, &wakes);
        assert_lit(&mut engine, *before, 0, &case);
        let (_, first) = lit(&mut engine);
        let end = [[1000, 0, 100, 240]; 2];
        for (command, from, to) in [
            (Command::Go { stack: 1 }, *before, end),
            (Command::Back { play }, end, *before),
        ] {
            let case = format!("{case}: {command:?}");
            sender.send(command).unwrap();
            engine.latest();
            let begun = wakes.wake().unwrap();
            wakes.written().unwrap();
            assert_lit(&mut engine, from, 1, &format!("{case}, at the start"));
            told_at(&mut engine, &wakes, begun + Duration::from_millis(500));
            if direct.is_empty() {
                assert_lit(&mut engine, *middle, 2, &format!("{case}, in the middle"));
            } else {
                let (_, found) = lit(&mut engine);
                let half = first
                    .map(|[red, green, blue]| [red / 2, green.midpoint(100), blue.midpoint(240)]);
                let wrong = (found.as_flattened().iter().zip(half.as_flattened()))
                    .any(|(found, half)| found.abs_diff(*half) > 2);
                assert!(!wrong, "{case}, in the middle: {found:?} is not {half:?}");
            }
            told_at(&mut engine, &wakes, begun + Duration::from_millis(1_500));
            assert_lit(&mut engine, to, 0, &format!("{case}, at the end"));
            // for Back: Cue 1 starts with no Fade in, so that it shows at once
            sender.send(fade_in(1)).unwrap();
        }
        wakes.run();
    }
}

/// MoveFx changes the order of the layers, and the light with it. Undo gives both back.
#[test]
fn a_move_of_a_layer_changes_the_light_and_undo_gives_it_back() {
    let (mut engine, mut sender, wakes) = movers();
    draw_still(&mut engine);
    let layers = [
        layer(A, FxGives::Colour, FxJoin::Normal, 100),
        layer(GREY, FxGives::Brightness, FxJoin::Normal, 100),
        layer(MASK, FxGives::Colour, FxJoin::Mask, 100),
    ];
    put_layers(&mut sender, (1, 1), &layers);
    let of = |at, to| Command::MoveFx {
        stack: 1,
        cue: 1,
        at,
        to,
    };
    let remove = Command::RemoveFx {
        stack: 1,
        cue: 1,
        at: 1,
    };
    let all = [[400, 200, 20, 0], [1000, 40, 200, 0]];
    let below_the_colour = [[1000, 200, 100, 40], [1000, 100, 200, 0]];
    let with_no_mask = [[400, 200, 100, 40], [1000, 100, 200, 0]];
    load(&mut engine, &wakes);
    assert_lit(&mut engine, all, 0, "the 3 layers");
    for (case, command, lights) in [
        ("the mask 1 layer down", of(3, 2), all),
        ("the mask below the colour", of(2, 1), with_no_mask),
        (
            "the brightness below the colour",
            of(3, 1),
            below_the_colour,
        ),
        ("Undo", Command::Undo, with_no_mask),
        ("Undo again", Command::Undo, all),
        ("the mask down again", of(2, 1), with_no_mask),
        ("no mask", remove, with_no_mask),
    ] {
        sender.send(command).unwrap();
        load(&mut engine, &wakes);
        assert_lit(&mut engine, lights, 0, case);
    }
    // 2 FX are left
    for (at, to) in [(0, 1), (1, 0), (3, 1), (1, 3)] {
        let stale = Err(Unsent::Refused(Refusal::Stale));
        assert_eq!(sender.send(of(at, to)), stale, "from {at} to {to}");
    }
    wakes.run();
}

/// A script goes on when its FX or another one moves: it draws its next picture, and not its first one.
#[test]
fn a_move_keeps_the_step_of_each_script() {
    let files = ["1.js", "2.js", "3.js"];
    for (at, to, order) in [
        (1, 2, [1, 0, 2]),
        (2, 1, [1, 0, 2]),
        (1, 3, [1, 2, 0]),
        (3, 1, [2, 0, 1]),
        (2, 3, [0, 2, 1]),
    ] {
        let (mut engine, mut sender, wakes) = movers();
        draw_tells(&mut engine, None);
        for (fx, file) in (1..).zip(files) {
            send_all(&mut sender, put_script_at((1, 1, fx), file));
        }
        // the file of each FX, and how many pictures its script drew
        let mut drawn = || {
            for _ in 0..5 {
                load(&mut engine, &wakes);
            }
            let frame = engine.latest();
            [0, 1, 2].map(|at| {
                let item = FxItem {
                    stack: Some(1),
                    cue: 0,
                    at,
                };
                let (picture, _) = frame.fx_picture(item).unwrap();
                (picture.drawing.script.file, picture.cells[0][2])
            })
        };
        let before = drawn();
        assert_eq!(before.map(|(file, _)| file), files.map(text));
        let (stack, cue) = (1, 1);
        for (command, order) in [
            (Command::MoveFx { stack, cue, at, to }, order),
            (Command::Undo, [0, 1, 2]),
        ] {
            sender.send(command).unwrap();
            let after = drawn();
            for (now, was) in after.into_iter().zip(order.map(|at| before[at])) {
                assert_eq!(now.0, was.0, "the FX {at} at the place {to}");
                assert!(now.1 > was.1, "{now:?} goes on after {was:?}");
            }
        }
        wakes.run();
    }
}

/// TAKE-EDIT-FX: a script of a take draws its next picture after each edit of the take that keeps its
/// cue stack on, after Undo, and in another take that has the same start.
#[test]
fn an_edit_of_a_take_keeps_the_step_of_its_script() {
    let (mut engine, mut sender, wakes) = movers();
    draw_tells(&mut engine, None);
    let white = to_all(Value::Colour(Rgb {
        red: u16::MAX,
        green: u16::MAX,
        blue: u16::MAX,
    }));
    send_all(&mut sender, vec![white, Command::Record]);
    for stack in [1, 2] {
        send_all(&mut sender, put_script((stack, 1), "test.js"));
    }
    let target = None;
    let fade = Real::default();
    send_all(
        &mut sender,
        vec![Command::Release { target, fade }, Command::ReleaseAll],
    );
    sender.open_song(SONG, no_phases()).unwrap();
    // Take 1 has only the start at 1.5 s, and Take 2 has one of the other cue stack before it
    for (take, at, stack) in [(1, 1_500, 1), (2, 500, 2)] {
        let (full, holds) = (None, None);
        let at = Duration::from_millis(at);
        let mut pass = pass_of([(at, Deed::On { stack, full, holds })]);
        pass.end(at + Duration::from_millis(100));
        let take = (sender.base()).prepare_take(SONG, take, &pass, true);
        sender.admit(take).unwrap();
    }
    let begun = wakes.wake().unwrap() + Duration::from_secs(1);
    play_from(&mut sender, &wakes, begun);
    let run = (0..=20).map(|at| begun + at * Duration::from_millis(100));
    for at in run {
        channels_at(&mut engine, &wakes, at);
    }
    // how many pictures the script drew that shows at the output
    let mut drawn = || {
        for _ in 0..5 {
            load(&mut engine, &wakes);
        }
        told(&mut engine)[2]
    };
    let edit = |edit| Command::EditTake { take: 2, edit };
    let of = |action| ActionRuns::new(&[(action, action)]).unwrap();
    let later = |action, by| {
        let actions = of(action);
        edit(TakeEdit::Move { actions, by })
    };
    let mut before = drawn();
    assert!(before > 5, "the script goes on: {before}");
    for (case, command) in [
        (
            "Delete of the start before it",
            edit(TakeEdit::Delete { actions: of(0) }),
        ),
        ("the start before it goes to a later time", later(0, 9_000)),
        ("its own start comes 100 ms later", later(1, 100)),
        (
            "another take with the same start",
            Command::ChooseTake { take: Some(1) },
        ),
    ] {
        for (command, when) in [(command, ""), (Command::Undo, ", after Undo")] {
            sender.send(command).unwrap();
            let after = drawn();
            assert!(
                after > before,
                "{case}{when}: {after} goes on after {before}"
            );
            before = after;
        }
    }

    // over Take 1, the hand has the other cue stack on from 1 s, in a pass that ends at 2.5 s
    let take = Some(1);
    sender.send(Command::ChooseTake { take }).unwrap();
    let (stack, full, holds) = (2, None, None);
    let mut pass = pass_of([(Duration::from_secs(1), Deed::On { stack, full, holds })]);
    pass.end(Duration::from_millis(2_500));
    let take = (sender.base()).prepare_take(SONG, 3, &pass, true);
    sender.admit(take).unwrap();
    let begun = wakes.wake().unwrap() + Duration::from_secs(1);
    play_from(&mut sender, &wakes, begun);
    let pictures: Vec<u8> = (0..=40)
        .map(|at| begun + at * Duration::from_millis(100))
        .map(|at| channels_at(&mut engine, &wakes, at)[2])
        .collect();
    let of_hand = &pictures[12..];
    assert!(
        of_hand.is_sorted_by(|one, next| one < next),
        "a new picture in each frame, also after the end of the pass: {of_hand:?}"
    );
    wakes.run();
}

/// Holds the first Mistral in the middle of its travel.
fn hold_middle() -> Command {
    Command::SetProperty {
        target: Target::Fixture { fixture: 2 },
        value: Value::Position(Position {
            pan: 0x8000,
            tilt: 0x8000,
        }),
    }
}

/// The engine, its commands and its frames.
type Desk<'a> = (&'a mut Engine, &'a mut Sender, &'a Wakes);

/// Records the cue `cue` of the cue stack `stack`, each the next one, with these values. A new cue stack
/// has cue timing and does not run.
fn record_values(sender: &mut Sender, (stack, cue): (u16, u16), values: Vec<Command>) {
    send_all(sender, values);
    if cue > 1 {
        sender.send(Command::RecordCue { stack }).unwrap();
        return;
    }
    let Begun::Started { play } = sender.begin(Command::Record, &[]).unwrap() else {
        panic!("Record starts Cue stack {stack}");
    };
    let timing = StackTiming::Cue;
    for command in [
        Command::StopPlay { play },
        Command::SetTiming { stack, timing },
    ] {
        sender.send(command).unwrap();
    }
}

/// Records a cue as [`record_values`] with `layers` over `values` on the group `all`. The cue also has the
/// position of [`hold_middle`].
fn record_layers(
    (engine, sender, wakes): Desk<'_>,
    cue: (u16, u16),
    values: &[Value],
    layers: &[Layer],
) {
    let values = values.iter().map(|value| to_all(*value));
    let values = [hold_middle()].into_iter().chain(values).collect();
    record_values(sender, cue, values);
    put_layers(sender, cue, layers);
    load(engine, wakes);
}

/// Starts new cue stacks from `first` on that take `places` places of the FX: their plays. Each FX has the
/// settings `layer` and only the strip. One with no settings is a Circle, which moves nothing there. The
/// cues hold the zoom of the first Mistral.
fn fill(
    (engine, sender, wakes): Desk<'_>,
    first: u16,
    places: usize,
    layer: &[FxChange],
) -> Vec<PlayId> {
    let pixels = [Member::Fixture { fixture: 1 }];
    let group = Command::SetGroup {
        name: text("pixels"),
        members: MemberList::Fits(Members::new(&pixels).unwrap()),
    };
    sender.send(group).unwrap();
    let mut plays = Vec::new();
    for (stack, from) in (first..).zip((0..places).step_by(Cue::FX)) {
        let zoom = Command::SetProperty {
            target: Target::Fixture { fixture: 2 },
            value: control(ZOOM_LINE, 0),
        };
        record_values(sender, (stack, 1), vec![zoom]);
        for (at, _) in (1..).zip(from..places.min(from + Cue::FX)) {
            let add = Command::AddFx {
                stack,
                cue: 1,
                group: text("pixels"),
            };
            sender.send(add).unwrap();
            let settings = layer.iter().map(|change| set((stack, 1, at), *change));
            send_all(sender, settings.collect());
        }
        plays.push(start(sender, stack));
        load(engine, wakes);
    }
    plays
}

/// The cue stacks whose cue has no place for its FX in the last frame, 0 for the show of a song.
fn waiting(engine: &mut Engine) -> Vec<u16> {
    let plays = engine.latest().active_plays();
    let mut stacks: Vec<_> = plays
        .filter(|play| play.no_place)
        .map(|play| play.stack().unwrap_or(0))
        .collect();
    stacks.sort_unstable();
    stacks
}

/// Checks the light of the next frame as [`assert_lit`], and which cue stacks are [`waiting`] in it.
fn assert_next(
    (engine, wakes): (&mut Engine, &Wakes),
    lights: [Light; 2],
    waits: &[u16],
    case: &str,
) {
    engine.latest();
    wakes.wake().unwrap();
    wakes.written().unwrap();
    assert_lit(engine, lights, 0, case);
    assert_eq!(waiting(engine), waits, "{case}");
}

/// Each colour of the first pixel in the frames of the next `time`.
fn colours_in(engine: &mut Engine, wakes: &Wakes, time: Duration) -> Vec<[u8; 3]> {
    changes_in(wakes, time, || {
        engine.latest();
        wakes.wake().unwrap();
        wakes.written().unwrap();
        lit(engine).1[0]
    })
}

/// A script that covers the layers below it with `cells`.
fn cover(cells: &str) -> Layer {
    layer(cells, FxGives::Colour, FxJoin::Normal, 100)
}

/// The picture of 1 colour, and its light at 100%.
const ONE: &str = "51,102,204";
const ONE_LIT: [Light; 2] = [[1000, 51, 102, 204]; 2];
/// The light of the picture [`A`] at 100%.
const A_LIT: [Light; 2] = [[1000, 200, 100, 40], [1000, 100, 200, 0]];
const RED_LIT: [Light; 2] = [[1000, 255, 0, 0]; 2];
const GREEN_LIT: [Light; 2] = [[1000, 0, 255, 0]; 2];

/// Red and green at 100%.
fn red_and_green() -> [[Value; 2]; 2] {
    [[255, 0, 0], [0, 255, 0]].map(|rgb| [colour(rgb), intensity(255)])
}

/// All places but 1 have a script. A cue with 2 scripts starts: it shows its values, and neither the
/// first script nor the last place. A cue with 1 script gets this place at once, and a cue with no FX
/// waits for nothing. The FX that run go on. When a cue stack stops, both scripts are in the next
/// frame, with no dark frame before. The preview shows the cue with its FX all the time.
#[test]
fn a_cue_shows_its_values_until_all_its_fx_have_a_place() {
    let (mut engine, mut sender, wakes) = movers();
    draw_still(&mut engine);
    sender.send(Command::ReleaseAll).unwrap();
    let [red, green] = red_and_green();
    let mask = layer(MASK, FxGives::Colour, FxJoin::Mask, 100);
    for (stack, values, layers) in [
        (2, red, vec![cover(A), mask]),
        (3, red, vec![cover(ONE)]),
        (4, green, vec![]),
    ] {
        let desk = (&mut engine, &mut sender, &wakes);
        record_layers(desk, (stack, 1), &values, &layers);
    }
    let desk = (&mut engine, &mut sender, &wakes);
    let fills = fill(desk, 5, MOST - 1, &cover("90,60,30"));
    assert_eq!(lit(&mut engine).1, [[90, 60, 30]; 2], "1 place is free");

    start(&mut sender, 2);
    let case = "2 scripts and 1 free place";
    assert_next((&mut engine, &wakes), RED_LIT, &[2], case);
    let previews = Previews::start(Universes::ONE, &load_still(), engine.output_waits()).unwrap();
    let client = Client::new(&previews, &mut sender);
    client.watch(vec![cue_at(1, (2, 1), At::After(vec![0]))]);
    stage(&mut engine, &sender, &previews);
    assert_eq!(strip(&client.drawn()), [[200, 20, 0, 40, 200, 0]]);

    let one = start(&mut sender, 3);
    let case = "1 script and 1 free place";
    assert_next((&mut engine, &wakes), ONE_LIT, &[2], case);
    let none = start(&mut sender, 4);
    assert_next((&mut engine, &wakes), GREEN_LIT, &[2], "no FX");
    for play in [none, one] {
        sender.send(Command::StopPlay { play }).unwrap();
    }
    assert_next((&mut engine, &wakes), RED_LIT, &[2], "1 free place again");
    load(&mut engine, &wakes);

    let play = fills[0];
    sender.send(Command::StopPlay { play }).unwrap();
    let both = [[1000, 200, 20, 0], [1000, 40, 200, 0]];
    assert_next((&mut engine, &wakes), both, &[], "after a Stop");
    wakes.run();
}

/// 2 cue stacks wait. The one that started first gets the place that comes free, also when the other
/// one has a lower priority level. The other one gets it next.
#[test]
fn the_cue_stack_that_started_first_gets_the_free_place() {
    let (mut engine, mut sender, wakes) = movers();
    draw_still(&mut engine);
    sender.send(Command::ReleaseAll).unwrap();
    let [red, green] = red_and_green();
    for (stack, values, cells) in [(2, red, ONE), (3, green, A)] {
        let desk = (&mut engine, &mut sender, &wakes);
        record_layers(desk, (stack, 1), &values, &[cover(cells)]);
    }
    let high = Command::SetPriorityLevel {
        stack: 2,
        priority: PriorityLevel::High,
    };
    sender.send(high).unwrap();
    let desk = (&mut engine, &mut sender, &wakes);
    let last = fill(desk, 4, 1, &[])[0];
    let desk = (&mut engine, &mut sender, &wakes);
    fill(desk, 5, MOST - 1, &[]);

    let first = start(&mut sender, 2);
    load(&mut engine, &wakes);
    start(&mut sender, 3);
    load(&mut engine, &wakes);
    assert_next((&mut engine, &wakes), RED_LIT, &[2, 3], "no free place");
    sender.send(Command::StopPlay { play: last }).unwrap();
    assert_next((&mut engine, &wakes), ONE_LIT, &[3], "1 free place");
    sender.send(Command::StopPlay { play: first }).unwrap();
    assert_next((&mut engine, &wakes), A_LIT, &[], "the next free place");
    wakes.run();
}

/// Go, Back and each step of a chase come while no place is free, and the values of the cue come with
/// its Fade in. With 1 place, a cue with no Fade in takes the place of the cue before it in the same
/// frame. In a Fade in the FX of the cue before it fades out first, and then the next FX starts.
#[test]
fn a_go_a_back_and_a_chase_go_on_with_no_place() {
    let (mut engine, mut sender, wakes) = movers();
    draw_still(&mut engine);
    sender.send(Command::ReleaseAll).unwrap();
    let [red, green] = red_and_green();
    // Cue 2 and Cue 3 of Cue stack 2 have a Fade in of 1 s
    for (place, values, layers) in [
        ((2, 1), red, vec![]),
        ((2, 2), green, vec![cover(ONE)]),
        ((2, 3), red, vec![cover(A)]),
        ((3, 1), red, vec![cover(ONE)]),
        ((3, 2), green, vec![cover(A)]),
    ] {
        let desk = (&mut engine, &mut sender, &wakes);
        record_layers(desk, place, &values, &layers);
    }
    let fade_in = |cue| Command::SetFadeIn {
        stack: 2,
        cue,
        seconds: Real::of(u16::MAX, 1).unwrap(),
    };
    let hold = |cue| Command::SetHold {
        stack: 3,
        cue,
        seconds: Real::of(u16::MAX / 5, 1).unwrap(),
    };
    let chase = Command::SetTiming {
        stack: 3,
        timing: StackTiming::Chase,
    };
    for command in [fade_in(2), fade_in(3), hold(1), hold(2), chase] {
        sender.send(command).unwrap();
    }
    let desk = (&mut engine, &mut sender, &wakes);
    let mut last = fill(desk, 4, 1, &[])[0];
    let desk = (&mut engine, &mut sender, &wakes);
    fill(desk, 5, MOST - 1, &[]);

    let go = Command::Go { stack: 2 };
    let play = start(&mut sender, 2);
    assert_next((&mut engine, &wakes), RED_LIT, &[], "Cue 1 has no FX");
    // from red to the green of Cue 2, 2 times
    for case in ["Go", "Go after Back"] {
        sender.send(go).unwrap();
        engine.latest();
        let begun = wakes.wake().unwrap();
        wakes.written().unwrap();
        assert_lit(&mut engine, RED_LIT, 1, &format!("{case}, at the start"));
        told_at(&mut engine, &wakes, begun + Duration::from_millis(500));
        let middle = [[1000, 128, 127, 0]; 2];
        assert_lit(&mut engine, middle, 3, &format!("{case}, in the middle"));
        assert_eq!(waiting(&mut engine), [2], "{case}, in the middle");
        told_at(&mut engine, &wakes, begun + Duration::from_millis(1_500));
        assert_next((&mut engine, &wakes), GREEN_LIT, &[2], case);
        if case == "Go" {
            sender.send(Command::Back { play }).unwrap();
            assert_next((&mut engine, &wakes), RED_LIT, &[], "Back");
        }
    }
    sender.send(Command::StopPlay { play: last }).unwrap();
    assert_next((&mut engine, &wakes), ONE_LIT, &[], "1 free place");

    // Cue 3 needs the place of Cue 2, which fades out
    sender.send(go).unwrap();
    engine.latest();
    let begun = wakes.wake().unwrap();
    wakes.written().unwrap();
    told_at(&mut engine, &wakes, begun + Duration::from_millis(500));
    let middle = [[1000, 153, 51, 102]; 2];
    assert_lit(&mut engine, middle, 3, "Cue 3, in the middle");
    assert_eq!(waiting(&mut engine), [2], "Cue 3, in the middle");
    told_at(&mut engine, &wakes, begun + Duration::from_millis(1_500));
    assert_next((&mut engine, &wakes), A_LIT, &[], "Cue 3");
    sender.send(Command::StopPlay { play }).unwrap();

    // the chase, first with no place and then with 1
    last = start(&mut sender, 4);
    load(&mut engine, &wakes);
    start(&mut sender, 3);
    let shown = colours_in(&mut engine, &wakes, cues_of(3));
    assert_eq!(shown, [[255, 0, 0], [0, 255, 0], [255, 0, 0]]);
    assert_eq!(waiting(&mut engine), [3], "the chase");
    sender.send(Command::StopPlay { play: last }).unwrap();
    let shown = colours_in(&mut engine, &wakes, 4 * HOLD);
    let pictures = [[51, 102, 204], [200, 100, 40]];
    let only_pictures = shown.iter().all(|colour| pictures.contains(colour));
    assert!(only_pictures && shown.len() >= 4, "{shown:?}");
    assert_eq!(waiting(&mut engine), [0; 0], "the chase with 1 place");
    wakes.run();
}

/// While its FX has no place, a cue gives the light that it gives with no FX: a layer that joins the
/// values leaves them as they are, and where the cue has no value the cue stack below it shows. Then
/// the FX has the light that it always has.
#[test]
fn a_cue_whose_fx_has_no_place_gives_the_light_of_a_cue_with_no_fx() {
    use FxGives::{Brightness, Colour};
    use FxJoin::{Add, Mask};
    let [_, green] = red_and_green();
    let of = |rgb| vec![colour(rgb), intensity(255)];
    let both = |light: Light| [light; 2];
    // Cue stack 1 is red at 20%. (case, the values of the cue, its FX, its light with no place, and with one)
    let cases = [
        ("Normal", green.to_vec(), cover(ONE), GREEN_LIT, ONE_LIT),
        (
            "Mask",
            of([200, 100, 40]),
            layer(MASK, Colour, Mask, 100),
            both([1000, 200, 100, 40]),
            [[1000, 200, 20, 0], [1000, 80, 100, 40]],
        ),
        (
            "Add",
            of([100, 100, 100]),
            layer("55,0,20", Colour, Add, 100),
            both([1000, 100, 100, 100]),
            both([1000, 155, 100, 120]),
        ),
        (
            "a Brightness as Mask",
            of([200, 100, 40]),
            layer(GREY, Brightness, Mask, 100),
            both([1000, 200, 100, 40]),
            [[400, 200, 100, 40], [1000, 200, 100, 40]],
        ),
        (
            "one colour",
            green.to_vec(),
            one_colour([0, 0, 255], 100),
            GREEN_LIT,
            both([1000, 0, 0, 255]),
        ),
        (
            "a cue with no colour and no intensity",
            vec![],
            cover(ONE),
            both([200, 255, 0, 0]),
            ONE_LIT,
        ),
    ];
    for (case, values, fx, alone, with_fx) in cases {
        let (mut engine, mut sender, wakes) = movers_with(&[colour([255, 0, 0]), intensity(51)]);
        draw_still(&mut engine);
        let desk = (&mut engine, &mut sender, &wakes);
        record_layers(desk, (2, 1), &values, &[fx]);
        let desk = (&mut engine, &mut sender, &wakes);
        let fills = fill(desk, 3, MOST, &[]);
        start(&mut sender, 2);
        assert_next((&mut engine, &wakes), alone, &[2], case);
        load(&mut engine, &wakes);
        let play = fills[0];
        sender.send(Command::StopPlay { play }).unwrap();
        assert_next((&mut engine, &wakes), with_fx, &[], case);
        wakes.run();
    }
}

/// An edit gives a cue that runs 1 FX more than there are places: the cue shows its values, and Undo
/// gives its FX back. The same edit of a cue with no FX leaves its light. Only a ninth FX in 1 cue is
/// refused.
#[test]
fn an_edit_of_a_cue_that_runs_is_not_refused_for_an_fx_with_no_place() {
    let (mut engine, mut sender, wakes) = movers();
    draw_still(&mut engine);
    sender.send(Command::ReleaseAll).unwrap();
    let [red, _] = red_and_green();
    for (stack, layers) in [(2, vec![cover(ONE)]), (3, vec![])] {
        let desk = (&mut engine, &mut sender, &wakes);
        record_layers(desk, (stack, 1), &red, &layers);
    }
    let desk = (&mut engine, &mut sender, &wakes);
    fill(desk, 4, MOST - 1, &[]);

    let play = start(&mut sender, 2);
    assert_next((&mut engine, &wakes), ONE_LIT, &[], "the last place");
    let add_to = |stack| Command::AddFx {
        stack,
        cue: 1,
        group: text("all"),
    };
    for (case, command, lights, waits) in [
        ("a second FX", add_to(2), RED_LIT, &[2][..]),
        ("Undo", Command::Undo, ONE_LIT, &[][..]),
    ] {
        sender.send(command).unwrap();
        load(&mut engine, &wakes);
        assert_next((&mut engine, &wakes), lights, waits, case);
    }

    // Cue stack 2 keeps the last place
    start(&mut sender, 3);
    assert_next((&mut engine, &wakes), RED_LIT, &[], "no FX");
    send_all(&mut sender, add((3, 1, 1), cover(A)));
    load(&mut engine, &wakes);
    assert_next((&mut engine, &wakes), RED_LIT, &[3], "a first FX");
    let remove = Command::RemoveFx {
        stack: 3,
        cue: 1,
        at: 1,
    };
    for (case, command, waits) in [
        ("RemoveFx", remove, &[][..]),
        ("Undo of RemoveFx", Command::Undo, &[3][..]),
    ] {
        sender.send(command).unwrap();
        load(&mut engine, &wakes);
        assert_next((&mut engine, &wakes), RED_LIT, waits, case);
    }
    sender.send(Command::StopPlay { play }).unwrap();
    assert_next((&mut engine, &wakes), A_LIT, &[], "after a Stop");

    send_all(&mut sender, vec![add_to(3); Cue::FX - 1]);
    let refused = Err(Unsent::Refused(Refusal::TooManyLayers));
    assert_eq!(sender.send(add_to(3)), refused, "a ninth FX");
    wakes.run();
}
