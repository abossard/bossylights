//! The MIDI controller of the desk (APC-MINI, Q37): it mirrors the page of Execute that the desk
//! shows. Its presses and its moves are commands of a hand of its own, as those of a page of the
//! desk, and its LEDs follow each picture. A trace that runs gets each message. A control with a
//! mapping does what Learn gave it, on each page. While the layout Programmer shows, the whole
//! controller is the control surface of the programmer (APC-PROGRAMMER).
//!
//! ```text
//! midi::Ports --> events, each with its arrival --> run() --> the front, as a press of a client
//!                                                    ^  |
//!                pictures and the place of the desk -+  +--> midi::Leds: each LED that changed
//! ```

use crate::programmer::{self, Change, Fader, Programmer};
use crate::{Api, Picture, ServerLife, Taken, hold, press, send};
use axum::extract::ws::{Message, Utf8Bytes, WebSocket};
use engine::{Arrived, Hand, Sender};
use engine_core::record::PartKind;
use engine_core::{
    CellControl, Command, ExecuteControl, GridCell, Level, Mapping, MappingAction, PageSize, Play,
    Playback, Press, ReadyLed, Refusal, Rgb, RunningLed, State, StoredLayout, Text,
};
use midi::{
    Control, Event, Function, Input, Kind, LedPicture, Leds, Light, Ports, Profile, ShiftUse, Shows,
};
use rig::Part;
use serde::Serialize;
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use wire::{Attribute, Linear, Ring, Select, ShownPage};

/// How far from the value the first position of a fader after the plug can be, in levels: a fader
/// at its end stop sends no message for the end stop.
const NEAR: u8 = 4;

/// A cell with no colour of its own.
const WHITE: [u8; 3] = [u8::MAX; 3];

/// What the desk and the controller share: the programmer, and the place that the controller
/// mirrors. The place is the last page of the desk that told it, or the last press on the
/// controller.
#[derive(Clone, PartialEq)]
pub(crate) struct Place {
    /// The name of the controller that has its cable.
    name: Option<Arc<str>>,
    /// Goes up at each press on the controller that shows a layout or a page.
    turn: u32,
    layout: Text,
    /// The id of the page.
    page: u32,
    /// What the next control that fits gets with Learn, and the desk that asked for it.
    learn: Option<(Hand, MappingAction)>,
    programmer: Arc<Programmer>,
}

impl Default for Place {
    /// The desk starts in its first layout and on Page 1, with nothing selected.
    fn default() -> Self {
        let [first, ..] = StoredLayout::BUILT_IN;
        Self {
            name: None,
            turn: 0,
            layout: Text::new(first).unwrap_or_default(),
            page: 1,
            learn: None,
            programmer: Arc::default(),
        }
    }
}

impl Place {
    /// The desk shows `layout` and `page`, and saw the press `turn` of the controller. A later
    /// press wins: the desk shows its page next. Gives whether this is a change.
    pub fn show(&mut self, layout: Text, page: u32, turn: u32) -> bool {
        let same = self.layout == layout && self.page == page;
        if same || turn < self.turn {
            return false;
        }
        (self.layout, self.page) = (layout, page);
        true
    }

    /// The next control that fits gets `action`. With `None`, nothing waits any more for the desk
    /// `hand`. Gives whether this is a change.
    pub fn learn(&mut self, hand: Hand, action: Option<MappingAction>) -> bool {
        match action {
            Some(action) => {
                self.learn = Some((hand, action));
                true
            }
            None => self.learn.is_some_and(|(of, _)| of == hand) && self.end_learn(),
        }
    }

    /// Nothing waits for a control any more. Gives whether this is a change.
    pub fn end_learn(&mut self) -> bool {
        self.learn.take().is_some()
    }

    /// Learn waits for nothing when `command` took away what it waits with. Gives whether this is a
    /// change.
    pub fn forget(&mut self, command: &Command) -> bool {
        let lost = |(_, action): (Hand, MappingAction)| action.is_lost_by(command);
        self.learn.is_some_and(lost) && self.end_learn()
    }

    pub const fn programmer(&self) -> &Arc<Programmer> {
        &self.programmer
    }

    /// The programmer is `next`. Gives whether this is a change.
    pub fn program(&mut self, next: Programmer) -> bool {
        let same = *self.programmer == next;
        if !same {
            self.programmer = Arc::new(next);
        }
        !same
    }

    /// Whether the controller is the control surface of the programmer.
    fn programs(&self) -> bool {
        self.layout.as_str() == "Programmer"
    }

    /// The number of the page that the desk shows. When its page is gone, it is the last page before
    /// it, else the first page: a later page has a higher id.
    fn page_of(&self, picture: &Picture) -> u16 {
        let number = picture.pages.partition_point(|page| page.id <= self.page);
        u16::try_from(number).unwrap_or(u16::MAX).max(1)
    }

    /// A press on the controller shows what `to` sets.
    fn turn(&mut self, to: impl FnOnce(&mut Self)) {
        to(self);
        self.turn = self.turn.wrapping_add(1);
    }

    pub fn shown(&self) -> wire::Controller<'_> {
        wire::Controller {
            name: self.name.as_deref(),
            turn: self.turn,
            layout: self.layout,
            page: self.page,
            learn: self.learn.map(|(_, action)| action),
        }
    }
}

/// Runs until the engine stops. Then each LED is off.
pub(crate) async fn run(api: Arc<Api>, ports: Option<Ports>) {
    let Some(ports) = ports else { return };
    let (tell, mut events) = mpsc::unbounded_channel();
    let waits = Arc::clone(&api.waits);
    let opened = ports.open(move |event| {
        let _ = tell.send((waits.now(), event));
    });
    if let Err(error) = opened {
        return eprintln!("bossylights-engine: no MIDI controller: {error}");
    }
    let mut pictures = api.pictures.clone();
    let mut place = api.place.subscribe();
    let mut life = api.life.subscribe();
    let mut plugged: Option<Plugged> = None;
    let mut trace = Trace::new(api.trace.clone());
    loop {
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            Some((arrived, event)) = events.recv() => {
                let move_of_fader = matches!(event, Event::Input { input: Input::Position(_), .. });
                if !move_of_fader && let Some(plugged) = &mut plugged {
                    plugged.set_levels(&api, &mut trace).await;
                }
                match event {
                    Event::Plugged { profile, leds } => {
                        let name = Some(Arc::from(profile.name.as_str()));
                        plugged = Some(Plugged::new(profile, leds, api.hand().await));
                        api.place.send_modify(|place| place.name = name);
                    }
                    Event::Input { control, input, message } => if let Some(plugged) = &mut plugged {
                        trace.heard(arrived, Some((control, &plugged.profile)), message);
                        plugged.input(&api, &mut trace, arrived, control, input).await;
                    },
                    Event::Unknown { message } => trace.heard(arrived, None, message),
                    Event::Unplugged => if let Some(gone) = plugged.take() {
                        api.let_go(gone.hand).await;
                        api.place.send_modify(|place| place.name = None);
                    },
                }
                // Of the moves that wait, only the last level of each fader goes to the engine.
                if move_of_fader && !events.is_empty() {
                    continue;
                }
            }
            Ok(()) = pictures.changed(), if plugged.is_some() || trace.waits() => {}
            Ok(()) = place.changed(), if plugged.is_some() => {}
        }
        if let Some(plugged) = &mut plugged {
            plugged.set_levels(&api, &mut trace).await;
        }
        let picture = Arc::clone(&pictures.borrow_and_update());
        trace.look(&picture);
        if let Some(plugged) = &mut plugged {
            let place = place.borrow_and_update().clone();
            plugged.paint(&picture, &place, &mut trace);
        }
        trace.tell();
    }
    if let Some(mut plugged) = plugged {
        plugged.dark(&mut trace);
        let (done, written) = oneshot::channel();
        plugged.leds.close(move || {
            let _ = done.send(());
        });
        let _ = tokio::time::timeout(api.reply_wait, written).await;
    }
}

/// A message between the engine and the controller, as the trace gets it.
#[derive(Serialize)]
enum Line {
    MidiIn {
        /// The engine time when it arrived, in ns. A press that it gives has the same time.
        at: u64,
        message: [u8; 3],
        /// `None` for a message that no control of the profile sends.
        control: Option<String>,
        /// The place of the control in the profile.
        #[serde(skip)]
        place: Option<usize>,
        commands: Vec<Command>,
        /// The number of the first command that the engine got ([`press`]).
        #[serde(skip)]
        sent: Option<u64>,
        /// The first engine frame that has this command.
        frame: Option<u64>,
    },
    MidiOut {
        message: Vec<u8>,
        control: String,
    },
}

/// The text of a [`Line`] with no text in the fields of its commands: such a text can be a name of
/// the show, for example of a group.
pub(crate) fn without_names(line: &str) -> serde_json::Result<Value> {
    fn clear(value: &mut Value) {
        match value {
            Value::String(_) => *value = Value::Null,
            Value::Array(values) => values.iter_mut().for_each(clear),
            Value::Object(fields) => fields.values_mut().for_each(clear),
            Value::Null | Value::Bool(_) | Value::Number(_) => {}
        }
    }
    let mut line: Value = serde_json::from_str(line)?;
    let commands = line.pointer_mut("/MidiIn/commands");
    let commands = commands.and_then(Value::as_array_mut).into_iter().flatten();
    for command in commands.filter_map(Value::as_object_mut) {
        command.values_mut().for_each(clear);
    }
    Ok(line)
}

/// The messages between the engine and the controller, in their order, for each trace that runs.
/// While no trace runs, it keeps none.
pub(crate) struct Trace {
    to: broadcast::Sender<Utf8Bytes>,
    lines: VecDeque<Line>,
}

impl Trace {
    /// How many messages a slow trace can be late before it misses one.
    const ROOM: usize = 512;

    pub fn channel() -> broadcast::Sender<Utf8Bytes> {
        broadcast::channel(Self::ROOM).0
    }

    const fn new(to: broadcast::Sender<Utf8Bytes>) -> Self {
        Self {
            to,
            lines: VecDeque::new(),
        }
    }

    fn runs(&self) -> bool {
        self.to.receiver_count() > 0
    }

    /// Whether a line waits for the frame of its command.
    fn waits(&self) -> bool {
        !self.lines.is_empty()
    }

    /// The control `from`, its place in its profile, sent `message`, and it came at `arrived`.
    fn heard(&mut self, arrived: Duration, from: Option<(usize, &Profile)>, message: [u8; 3]) {
        if self.runs() {
            self.lines.push_back(Line::MidiIn {
                at: u64::try_from(arrived.as_nanos()).unwrap_or(u64::MAX),
                message,
                control: from.map(|(place, profile)| profile.controls[place].name.clone()),
                place: from.map(|(place, _)| place),
                commands: Vec::new(),
                sent: None,
                frame: None,
            });
        }
    }

    /// The last message of the control `from` gave `command`, with the number `number` in the
    /// engine.
    fn gave(&mut self, from: usize, command: Command, number: Option<u64>) {
        for line in self.lines.iter_mut().rev() {
            if let Line::MidiIn {
                place,
                commands,
                sent,
                ..
            } = line
                && *place == Some(from)
            {
                commands.push(command);
                *sent = sent.or(number);
                return;
            }
        }
    }

    /// The engine sets the LED of `control` with `message`.
    fn led(&mut self, control: &Control, message: Vec<u8>) {
        if self.runs() {
            self.lines.push_back(Line::MidiOut {
                message,
                control: control.name.clone(),
            });
        }
    }

    /// Finds the commands that `picture` is the first one to have.
    fn look(&mut self, picture: &Picture) {
        for line in &mut self.lines {
            if let Line::MidiIn { sent, frame, .. } = line
                && frame.is_none()
                && sent.is_some_and(|sent| picture.snapshot.applied() >= sent)
            {
                *frame = Some(picture.snapshot.frame());
            }
        }
    }

    /// Tells each line before the first one that waits for its frame.
    fn tell(&mut self) {
        let ready = |line: &mut Line| match line {
            Line::MidiIn { sent, frame, .. } => sent.is_none() || frame.is_some(),
            Line::MidiOut { .. } => true,
        };
        while let Some(line) = self.lines.pop_front_if(ready) {
            if let Ok(text) = serde_json::to_string(&line) {
                let _ = self.to.send(text.into()); // the trace ended
            }
        }
    }
}

/// Gives each of `lines` to the trace at `socket`, until one of the two ends.
pub(crate) async fn tell(
    mut socket: WebSocket,
    mut lines: broadcast::Receiver<Utf8Bytes>,
    mut life: watch::Receiver<ServerLife>,
) {
    loop {
        let text = tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => return,
            heard = socket.recv() => match heard {
                Some(Ok(_)) => continue,
                Some(Err(_)) | None => return,
            },
            line = lines.recv() => match line {
                Ok(text) => text,
                Err(RecvError::Lagged(missed)) => format!(r#"{{"MidiMissed":{missed}}}"#).into(),
                Err(RecvError::Closed) => return,
            },
        };
        if socket.send(Message::Text(text)).await.is_err() {
            return;
        }
    }
}

/// What a control does.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Does {
    /// What Learn can give a control.
    Act(MappingAction),
    /// The button of an attribute, a fixture or a group in the programmer.
    Select(Select),
    /// Record of the programmer.
    Record,
    /// A fader of the attribute that shows in the programmer.
    Move(programmer::Fader),
    /// A pad on the field of colours of the programmer.
    Paint(Rgb),
    /// A pad on a fader of the page is on from this level on. A press does nothing.
    Show { level: Level, from: u8 },
}

impl Does {
    /// The value that a fader sets.
    const fn fades(self) -> Option<Fades> {
        match self {
            Self::Act(MappingAction::Level(level)) => Some(Fades::Level(level)),
            Self::Move(fader) => Some(Fades::Programmer(fader)),
            Self::Act(_) | Self::Select(_) | Self::Record | Self::Paint(_) | Self::Show { .. } => {
                None
            }
        }
    }
}

/// A value that a fader sets.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Fades {
    Level(Level),
    Programmer(programmer::Fader),
}

impl Fades {
    /// The nearest level to `level` that the value can have.
    fn nearest(self, level: u8) -> u8 {
        match self {
            Self::Level(_) => level,
            Self::Programmer(fader) => fader.nearest(level),
        }
    }
}

/// What a control does, and how.
#[derive(Clone, Copy)]
struct Face {
    does: Does,
    /// `None` for the setting Press of the button of a cue stack.
    press: Option<Press>,
    /// Red, green and blue.
    colour: [u8; 3],
    /// In place of what the profile says for the LED.
    ready: Option<Light>,
    running: Option<Light>,
}

/// A press that is down: its release ends what the press began, also when the control does
/// something else at that time.
struct Held {
    does: Does,
    /// Of the controls that do the same, each one has the press of the first.
    press: Option<Press>,
    /// The show at the press: a release after Open does not reach a cue stack of the new show.
    show_id: u32,
    arrived: Duration,
}

/// A press on the controller, which arrived at the engine at `at`.
fn by_controller(at: Duration) -> Arrived {
    Arrived {
        at,
        from: Some(PartKind::Controller),
        ago: None,
    }
}

/// A level that the controller sets.
#[derive(Clone, Copy)]
struct Set {
    /// The control that sets it.
    at: usize,
    value: Fades,
    to: u8,
    show_id: u32,
    arrived: Duration,
    /// The number of its command ([`press`]), `None` until it goes to the engine.
    sent: Option<u64>,
}

/// The pads of one column that show, in place of the page, where the fader `fader` is and where
/// its value is.
#[derive(Clone, Copy)]
struct Guide {
    fader: usize,
    value: Fades,
    page: u16,
}

/// The controller that has its cable.
struct Plugged {
    profile: Arc<Profile>,
    leds: Leds,
    hand: Hand,
    shift: bool,
    /// For each control of the profile: its press that is down.
    held: Vec<Option<Held>>,
    /// For each control of the profile: where the fader is, as a level. It has no motor, so it acts
    /// only from the value on (Q38). The engine does not know it before the first move.
    faders: Vec<Option<u8>>,
    /// The last level that the controller set for each value, until a picture has it.
    ahead: Vec<Set>,
    /// While the last fader that moved does not have its value.
    guide: Option<Guide>,
    /// For each control of the profile: the last message to its LED.
    lit: Vec<Option<Vec<u8>>>,
}

impl Plugged {
    fn new(profile: Arc<Profile>, leds: Leds, hand: Hand) -> Self {
        let controls = profile.controls.len();
        Self {
            profile,
            leds,
            hand,
            shift: false,
            held: (0..controls).map(|_| None).collect(),
            faders: vec![None; controls],
            ahead: Vec::new(),
            guide: None,
            lit: vec![None; controls],
        }
    }

    /// The operator uses the control `at`. A press, a move and each use of Shift end the guide.
    async fn input(
        &mut self,
        api: &Arc<Api>,
        trace: &mut Trace,
        arrived: Duration,
        at: usize,
        input: Input,
    ) {
        let shift = self.profile.controls[at].kind == Kind::Shift;
        if input != Input::Up || shift {
            self.guide = None;
        }
        match input {
            Input::Down | Input::Up if shift => self.shift = input == Input::Down,
            Input::Down | Input::Position(_) if self.learns(api, trace, arrived, at) => {
                if let Input::Position(position) = input {
                    self.faders[at] = Some(level_at(position));
                }
            }
            Input::Position(position) => self.moves(api, arrived, at, position),
            Input::Down => self.press(api, trace, arrived, at).await,
            Input::Up => self.release(api, trace, arrived, at).await,
        }
    }

    /// Gives the control `at` the function that waits for a control (Learn), when it fits: a
    /// fader sets a level, and a key or a pad does the rest. Gives whether it fits. While Lock is
    /// on, the control works as before.
    fn learns(&self, api: &Arc<Api>, trace: &mut Trace, arrived: Duration, at: usize) -> bool {
        let control = &self.profile.controls[at];
        let Some((_, action)) = api.place.borrow().learn else {
            return false;
        };
        let (Some(profile), Some(name)) = (Text::new(&self.profile.name), Text::new(&control.name))
        else {
            return false;
        };
        let picture = Arc::clone(&api.pictures.borrow());
        if matches!(action, MappingAction::Level(_)) != (control.kind == Kind::Fader)
            || self.is_device(at)
            || picture.snapshot.performance().locked
        {
            return false;
        }
        let command = Command::MapControl(Mapping {
            profile,
            control: name,
            shift: self.shift,
            action,
            press: None,
            colour: None,
            ready: None,
            running: None,
        });
        api.place.send_if_modified(Place::end_learn);
        self.edit(api, trace, at, command, picture.show_id, arrived);
        true
    }

    /// Sends the edit that the control `at` gives beside the presses, which never wait for it.
    fn edit(
        &self,
        api: &Arc<Api>,
        trace: &mut Trace,
        at: usize,
        command: Command,
        show_id: u32,
        arrived: Duration,
    ) {
        trace.gave(at, command, None);
        let (api, hand) = (Arc::clone(api), self.hand);
        tokio::spawn(
            async move { send(&api, command, hand, show_id, by_controller(arrived)).await },
        );
    }

    /// Whether the controller uses the control `at` for itself now.
    fn is_device(&self, at: usize) -> bool {
        self.shift && self.profile.controls[at].shift == Some(ShiftUse::Device)
    }

    /// The fader `at` moves to `position`. It sets its level only when it gets to the value or
    /// moves past it (pickup), else the guide shows. The first position after the plug has only to
    /// be near the value. [`Self::set_levels`] sends the level.
    fn moves(&mut self, api: &Api, arrived: Duration, at: usize, position: u8) {
        let to = level_at(position);
        let before = self.faders[at].replace(to);
        let picture = Arc::clone(&api.pictures.borrow());
        let place = api.place.borrow().clone();
        let face = faces(&self.profile, &picture, &place, self.shift)[at];
        let Some(fades) = face.and_then(|face| face.does.fades()) else {
            return;
        };
        let to = fades.nearest(to);
        let before = before.map(|before| fades.nearest(before));
        let value = self.level(&picture, fades);
        let picks_up = before.map_or(to.abs_diff(value) <= NEAR, |before| {
            (before.min(to)..=before.max(to)).contains(&value)
        });
        if !picks_up {
            self.guide = Some(Guide {
                fader: at,
                value: fades,
                page: place.page_of(&picture),
            });
        } else if to != value {
            self.set_ahead(Set {
                at,
                value: fades,
                to,
                show_id: picture.show_id,
                arrived,
                sent: None,
            });
        }
    }

    /// The last level of the value of `set` is now the one of `set`.
    fn set_ahead(&mut self, set: Set) {
        self.ahead.retain(|each| each.value != set.value);
        self.ahead.push(set);
    }

    /// The level of `value`: what the controller set, until `picture` has its command.
    fn level(&self, picture: &Picture, value: Fades) -> u8 {
        let ahead = self.level_ahead(picture, value);
        ahead.unwrap_or_else(|| match value {
            Fades::Level(level) => level_of(picture, level),
            Fades::Programmer(fader) => programmer::level_of(fader.word(picture)),
        })
    }

    /// The level that the controller set for `value`, when `picture` does not have its command yet.
    fn level_ahead(&self, picture: &Picture, value: Fades) -> Option<u8> {
        let applied = picture.snapshot.applied();
        let mut ahead = self.ahead.iter();
        ahead
            .find(|set| set.value == value && set.sent.is_none_or(|sent| applied < sent))
            .map(|set| set.to)
    }

    /// Sends the last level of each value that a fader moved.
    async fn set_levels(&mut self, api: &Api, trace: &mut Trace) {
        let applied = api.pictures.borrow().snapshot.applied();
        self.ahead
            .retain(|set| set.sent.is_none_or(|sent| applied < sent));
        let mut ring = Vec::new();
        for at in 0..self.ahead.len() {
            let set = self.ahead[at];
            if set.sent.is_some() {
                continue;
            }
            let sent = match set.value {
                Fades::Level(level) => {
                    let command = level_command(level, set.to);
                    let sent = self
                        .command(api, trace, set.at, command, set.show_id, set.arrived)
                        .await;
                    ring.extend(sent.map(|_| Ring::Level(level)));
                    sent
                }
                Fades::Programmer(fader) => {
                    let change = |programmer: &Programmer, sender: &Sender| {
                        programmer.slid(fader, set.to, sender)
                    };
                    let sent = self
                        .hold(api, trace, set.at, change, set.show_id, set.arrived)
                        .await;
                    ring.extend(sent.map(|_| Ring::Value(fader.sets())));
                    sent
                }
            };
            self.ahead[at].sent = sent;
        }
        self.ahead.retain(|set| set.sent.is_some());
        if !ring.is_empty() {
            api.program(|programmer, _| programmer.changed(ring));
        }
    }

    /// The pad `at` gives the selected fixtures `colour`. While another pad of the field is down,
    /// the colours go from the one of the first pad to `colour` over the selection.
    async fn paint_colour(
        &mut self,
        api: &Api,
        trace: &mut Trace,
        arrived: Duration,
        at: usize,
        colour: Rgb,
    ) {
        let show_id = api.pictures.borrow().show_id;
        let programmer = Arc::clone(&api.place.borrow().programmer);
        let painted = |(other, held): (usize, &Option<Held>)| {
            let held = held.as_ref().filter(|_| other != at)?;
            if let Does::Paint(colour) = held.does {
                Some((held.arrived, colour))
            } else {
                None
            }
        };
        let others = self.held.iter().enumerate().filter_map(painted);
        let first = others.min_by_key(|(arrived, _)| *arrived);
        let first = first.map_or(colour, |(_, first)| first);
        let change = |programmer: &Programmer, _: &Sender| programmer.coloured(first, colour);
        let sent = self.hold(api, trace, at, change, show_id, arrived).await;
        if sent.is_none() {
            return;
        }
        // The faders of red, green and blue go where the pad put the first fixture.
        let patch = Arc::clone(&api.pictures.borrow().patch);
        let [red, green, blue] = bytes(first);
        let of_pad = |fader: &Fader| {
            let Linear::Control(control) = fader.sets() else {
                return None;
            };
            let to = match patch.controls().part_of_value(control)? {
                Part::Red => red,
                Part::Green => green,
                Part::Blue => blue,
                Part::Intensity | Part::Shared | Part::Pan | Part::Tilt => return None,
            };
            Some((*fader, to))
        };
        let painted: Vec<_> = programmer.faders().iter().filter_map(of_pad).collect();
        for &(fader, to) in &painted {
            self.set_ahead(Set {
                at,
                value: Fades::Programmer(fader),
                to,
                show_id,
                arrived,
                sent,
            });
        }
        let faders = painted.iter();
        let ring = faders.map(|(fader, _)| Ring::Value(fader.sets())).collect();
        api.program(|programmer, _| programmer.changed(ring));
    }

    /// Of the controls that do the same, the first press counts. It ends the ring.
    async fn press(&mut self, api: &Arc<Api>, trace: &mut Trace, arrived: Duration, at: usize) {
        if self.is_device(at) || self.held[at].is_some() {
            return;
        }
        let picture = Arc::clone(&api.pictures.borrow());
        let place = api.place.borrow().clone();
        let Some(Face { does, press, .. }) = faces(&self.profile, &picture, &place, self.shift)[at]
        else {
            return;
        };
        let first = self.held_as(does).map(|held| held.press);
        self.held[at] = Some(Held {
            does,
            press: first.unwrap_or(press),
            show_id: picture.show_id,
            arrived,
        });
        if first.is_some() {
            return;
        }
        let action = match does {
            Does::Act(action) => action,
            Does::Select(select) => {
                return api.program(|programmer, patch| programmer.press(select, patch));
            }
            Does::Record => {
                return self.edit(api, trace, at, Command::Record, picture.show_id, arrived);
            }
            Does::Paint(colour) => {
                return self.paint_colour(api, trace, arrived, at, colour).await;
            }
            Does::Move(_) | Does::Show { .. } => return,
        };
        let command = match action {
            MappingAction::Stack { stack } => {
                Some(press.map_or(Command::PressButton { stack }, |press| {
                    Command::PressMapping { stack, press }
                }))
            }
            MappingAction::TapTempo => Some(Command::TapTempo),
            MappingAction::Blackout => press.map(|press| Command::Blackout { on: true, press }),
            MappingAction::Layout { name } => {
                api.place
                    .send_modify(|place| place.turn(|place| place.layout = name));
                None
            }
            MappingAction::Page { page } => {
                if let Some(ShownPage { id, .. }) = page_at(&picture, page) {
                    api.place
                        .send_modify(|place| place.turn(|place| place.page = *id));
                }
                None
            }
            // a face has what is in the cell
            MappingAction::Cell { .. } | MappingAction::Level(_) => None,
        };
        if let Some(command) = command {
            self.command(api, trace, at, command, picture.show_id, arrived)
                .await;
        }
        api.program(|programmer, _| programmer.changed(Vec::new()));
    }

    /// Of the controls that do the same, the last release counts.
    async fn release(&mut self, api: &Api, trace: &mut Trace, arrived: Duration, at: usize) {
        let Some(held) = self.held[at].take() else {
            return;
        };
        if self.held_as(held.does).is_some() {
            return;
        }
        let Does::Act(action) = held.does else {
            return;
        };
        let command = match action {
            MappingAction::Stack { stack } => Some(Command::ReleaseButton { stack }),
            MappingAction::Blackout => {
                (held.press).map(|press| Command::Blackout { on: false, press })
            }
            MappingAction::TapTempo
            | MappingAction::Layout { .. }
            | MappingAction::Page { .. }
            | MappingAction::Cell { .. }
            | MappingAction::Level(_) => return,
        };
        if let Some(command) = command {
            self.command(api, trace, at, command, held.show_id, arrived)
                .await;
        }
    }

    /// Sends the command that the control `at` gives, and gives its number ([`press`]). After a
    /// refusal the LEDs show that nothing changed.
    async fn command(
        &self,
        api: &Api,
        trace: &mut Trace,
        at: usize,
        command: Command,
        show_id: u32,
        arrived: Duration,
    ) -> Option<u64> {
        let pressed = press(api, command, self.hand, show_id, by_controller(arrived)).await;
        let sent = pressed.and_then(|pressed| pressed.ok()?.1);
        trace.gave(at, command, sent);
        trace.look(&api.pictures.borrow());
        sent
    }

    /// [`Self::command`] for what the programmer takes ([`hold`]).
    async fn hold(
        &self,
        api: &Api,
        trace: &mut Trace,
        at: usize,
        change: impl FnOnce(&Programmer, &Sender) -> Result<Change, Refusal>,
        show_id: u32,
        arrived: Duration,
    ) -> Option<u64> {
        let arrived = by_controller(arrived);
        let Taken { change, sent } = hold(
            api,
            engine_core::Kind::Hold,
            change,
            self.hand,
            show_id,
            arrived,
        )
        .await?
        .ok()?;
        for command in change.commands() {
            trace.gave(at, command, sent);
        }
        trace.look(&api.pictures.borrow());
        sent
    }

    /// The press of a control that is down and does `does`.
    fn held_as(&self, does: Does) -> Option<&Held> {
        let mut held = self.held.iter().flatten();
        held.find(|held| held.does == does)
    }

    /// Sets each LED that shows something else now.
    fn paint(&mut self, picture: &Picture, place: &Place, trace: &mut Trace) {
        let state = picture.snapshot.performance();
        let first_half = state.tempo().beat.rem_euclid(1.0) < 0.5;
        let faces = faces(&self.profile, picture, place, self.shift);
        let mut leds: Vec<_> = faces
            .iter()
            .map(|face| {
                face.and_then(|face| {
                    Some(LedPicture {
                        shows: shows(face.does, picture, place)?,
                        colour: face.colour,
                        ready: face.ready,
                        running: face.running,
                    })
                })
            })
            .collect();
        self.guide(picture, place.page_of(picture), &faces, &mut leds);
        self.set(trace, |profile, at, control| {
            profile.led(control, leds[at], first_half)
        });
    }

    /// Puts the guide on its column of pads in `show`: white for the position of the fader, and
    /// its colour for the value. It ends on another page, and when the value comes to the fader.
    fn guide(
        &mut self,
        picture: &Picture,
        page: u16,
        faces: &[Option<Face>],
        leds: &mut [Option<LedPicture>],
    ) {
        let Some(guide) = self.guide.take().filter(|guide| guide.page == page) else {
            return;
        };
        let fader = guide.fader;
        let fades = |face: &Face| face.does.fades() == Some(guide.value);
        let Some(Face { colour, .. }) = faces[fader].filter(fades) else {
            return;
        };
        let value = self.level(picture, guide.value);
        let at = self.faders[fader].map(|at| guide.value.nearest(at));
        let Some(at) = at.filter(|at| *at != value) else {
            return;
        };
        self.guide = Some(guide);
        let [columns, rows] = self.profile.pads();
        let column = self.profile.controls[fader].place[0].min(columns);
        let row = |level: u8| rows - steps(level, rows);
        let led = |shows, colour| LedPicture {
            shows,
            colour,
            ready: None,
            running: None,
        };
        for (control, shown) in self.profile.controls.iter().zip(leds) {
            if control.kind == Kind::Pad && control.place[0] == column {
                *shown = if control.place[1] == row(value) {
                    Some(led(Shows::Running, colour))
                } else {
                    (control.place[1] == row(at)).then_some(led(Shows::Ready, WHITE))
                };
            }
        }
    }

    /// Sets each LED off.
    fn dark(&mut self, trace: &mut Trace) {
        self.set(trace, |profile, _, control| {
            profile.led(control, None, false)
        });
    }

    fn set(
        &mut self,
        trace: &mut Trace,
        led: impl Fn(&Profile, usize, &Control) -> Option<Vec<u8>>,
    ) {
        let mut messages = Vec::new();
        let controls = self.profile.controls.iter().zip(&mut self.lit);
        for (at, (control, lit)) in controls.enumerate() {
            let now = led(&self.profile, at, control);
            if now != *lit {
                lit.clone_from(&now);
                if let Some(message) = now {
                    trace.led(control, message.clone());
                    messages.push(message);
                }
            }
        }
        if !messages.is_empty() {
            self.leds.send(messages);
        }
    }
}

/// The level of a fader at `position`, rounded.
fn level_at(position: u8) -> u8 {
    let most = u16::from(Input::MOST);
    let level = (u16::from(position) * u16::from(u8::MAX) + most / 2) / most;
    u8::try_from(level).unwrap_or(u8::MAX)
}

/// How many of `rows` rows with equal parts of the levels are below `level`.
fn steps(level: u8, rows: u16) -> u16 {
    let below = u32::from(level) * u32::from(rows) / 256;
    u16::try_from(below).unwrap_or(rows)
}

/// The command that sets `level` to `to`.
const fn level_command(level: Level, to: u8) -> Command {
    match level {
        Level::Stack { stack } => Command::SetFader { stack, level: to },
        Level::GroupMaster { group } => Command::SetGroupMaster { group, level: to },
        Level::GrandMaster => Command::SetMaster { level: to },
    }
}

/// `level` in `picture`, as its fader on the screen: a cue stack that is off, or in its Fade out,
/// is at 0.
fn level_of(picture: &Picture, level: Level) -> u8 {
    let state = picture.snapshot.performance();
    match level {
        Level::Stack { stack } => (runs(&state, stack).map(|play| play.level))
            .or_else(|| take_level(picture, stack))
            .unwrap_or(0),
        Level::GroupMaster { group } => {
            let slot = picture.patch.group_master_slot(group.as_str());
            slot.map_or(u8::MAX, |slot| state.group_masters[slot])
        }
        Level::GrandMaster => state.master,
    }
}

/// The page with the number `page`, counted from 1.
fn page_at(picture: &Picture, page: u16) -> Option<&ShownPage> {
    (usize::from(page).checked_sub(1)).and_then(|at| picture.pages.get(at))
}

/// What each control of the profile does at `place`, with Shift or without: the function of its
/// mapping, else its default function. With Shift, a control that has no mapping with Shift does
/// the same as without. The pads mirror a page that has their columns and their rows, and do
/// nothing on another page. While the controller is the surface of the programmer, a mapping without
/// Shift counts only on a profile that has no Shift: the operator has no other way to its function.
fn faces(profile: &Profile, picture: &Picture, place: &Place, shift: bool) -> Vec<Option<Face>> {
    let [columns, rows] = profile.pads();
    let page = place.page_of(picture);
    let programs = (place.programs()).then(|| surface(profile, picture, &place.programmer, shift));
    let needs_shift = programs.is_some() && profile.has_shift();
    let mirrors =
        page_at(picture, page).is_some_and(|shown| shown.page.size == PageSize(columns, rows));
    let default = |control: &Control| match control.function {
        Some(Function::Page(page)) => {
            page_at(picture, page).map(|_| Does::Act(MappingAction::Page { page }))
        }
        Some(Function::Blackout) => Some(Does::Act(MappingAction::Blackout)),
        Some(Function::GrandMaster) => Some(Does::Act(MappingAction::Level(Level::GrandMaster))),
        None => {
            let [column, row] = control.place;
            match control.kind {
                Kind::Pad if mirrors => cell(picture, page, GridCell(column, row)),
                Kind::Fader => {
                    fader(picture, page, column).map(|level| Does::Act(MappingAction::Level(level)))
                }
                Kind::Pad | Kind::Key | Kind::Shift => None,
            }
        }
    };
    let own: Vec<&Mapping> = (picture.mappings.iter())
        .filter(|each| each.profile.as_str() == profile.name)
        .collect();
    let mapping = |control: &Control, shift: bool| {
        let is_it = |each: &&&Mapping| each.shift == shift && each.control.as_str() == control.name;
        own.iter().find(is_it).copied()
    };
    let face = |control: &Control| {
        let with_shift = shift.then(|| mapping(control, true)).flatten();
        let without = || (!needs_shift).then(|| mapping(control, false)).flatten();
        let mapping = with_shift.or_else(without);
        let own =
            (programs.as_ref()).map_or_else(|| default(control), |programs| programs(control));
        let does = match mapping.map(|each| each.action) {
            Some(MappingAction::Cell { page, cell: at }) => cell(picture, page, at),
            Some(action) => Some(Does::Act(action)),
            None => own,
        }?;
        let blackout = does == Does::Act(MappingAction::Blackout);
        let press = mapping.and_then(|each| each.press);
        let colour = mapping.and_then(|each| each.colour).map(bytes);
        Some(Face {
            does,
            press: (blackout || mapping.is_some()).then(|| press.unwrap_or(profile.press)),
            colour: colour.unwrap_or_else(|| colour_of(picture, does)),
            ready: mapping.and_then(|each| each.ready).map(ready_light),
            running: mapping
                .and_then(|each| each.running)
                .map(running_light)
                .or_else(|| blackout.then_some(profile.blackout_on)),
        })
    };
    profile.controls.iter().map(face).collect()
}

/// What a control does while the controller is the surface of the programmer. The keys beside the
/// rows of the pads are the attributes, then Record. The keys at the columns of the pads are the
/// first buttons of the Fixture selection, and with Shift the next ones. The faders are the ones of
/// the attribute that shows, and the Grand Master stays. In Colour, the pads are its field. Blackout
/// is the first key beside the pads with Shift, and stays on its key on a profile that has no Shift.
fn surface(
    profile: &Profile,
    picture: &Picture,
    programmer: &Programmer,
    shift: bool,
) -> impl Fn(&Control) -> Option<Does> {
    let [columns, rows] = profile.pads();
    let attributes = Attribute::ALL.map(|attribute| Does::Select(Select::Attribute { attribute }));
    let blackout = Does::Act(MappingAction::Blackout);
    let mut beside: Vec<Does> = attributes.into_iter().chain([Does::Record]).collect();
    if shift {
        beside[0] = blackout;
    }
    let keeps_blackout = !profile.has_shift();
    let hidden = if shift { columns } else { 0 };
    let below: Vec<Does> = programmer::buttons(&picture.patch)
        .skip(hidden.into())
        .take(columns.into())
        .map(Does::Select)
        .collect();
    move |control| {
        match control.function {
            Some(Function::GrandMaster) => {
                return Some(Does::Act(MappingAction::Level(Level::GrandMaster)));
            }
            Some(Function::Blackout) if keeps_blackout => return Some(blackout),
            _ => {}
        }
        let [column, row] = control.place;
        let nth = |place: u16| usize::from(place).checked_sub(1);
        match control.kind {
            Kind::Key if (1..=rows).contains(&row) => beside.get(nth(row)?).copied(),
            Kind::Key => below.get(nth(column)?).copied(),
            Kind::Fader => (programmer.faders().get(nth(column)?)).map(|each| Does::Move(*each)),
            Kind::Pad => (programmer.field([column, row], [columns, rows])).map(Does::Paint),
            Kind::Shift => None,
        }
    }
}

const fn ready_light(led: ReadyLed) -> Light {
    match led {
        ReadyLed::Off => Light::Off,
        ReadyLed::Dim => Light::Dim,
        ReadyLed::Bright => Light::Bright,
    }
}

const fn running_light(led: RunningLed) -> Light {
    match led {
        RunningLed::Bright => Light::Bright,
        RunningLed::Blink => Light::Blink,
    }
}

/// What a pad on a cell of Execute does. An XY pad, colour palettes and the speed of a cue stack
/// have no function on a pad.
fn cell(picture: &Picture, page: u16, cell: GridCell) -> Option<Does> {
    let button = picture.buttons.iter().find(|each| each.fills(page, cell));
    if let Some(button) = button {
        let stack = button.stack;
        return Some(match button.playback {
            Playback::Button => Does::Act(MappingAction::Stack { stack }),
            Playback::Fader => Does::Show {
                level: Level::Stack { stack },
                from: first_level(button.cell.1 + button.rows - cell.1, button.rows),
            },
        });
    }
    let on = |each: &&ExecuteControl| each.page == page && each.cell == cell;
    match picture.controls.iter().find(on)?.control {
        CellControl::TapTempo => Some(Does::Act(MappingAction::TapTempo)),
        CellControl::GroupMaster { group } => Some(Does::Show {
            level: Level::GroupMaster { group },
            from: first_level(1, 1),
        }),
        CellControl::XyPad { .. }
        | CellControl::ColourPalettes { .. }
        | CellControl::Speed { .. } => None,
    }
}

/// The first level that is on in the row `row` from the bottom of a fader with `rows` rows: the
/// level in rows, rounded, and the first row at each level above 0.
fn first_level(row: u16, rows: u16) -> u8 {
    if row <= 1 {
        return 1;
    }
    let half_rows = u32::from(2 * row - 1) * u32::from(u8::MAX);
    u8::try_from(half_rows.div_ceil(2 * u32::from(rows))).unwrap_or(u8::MAX)
}

/// The topmost fader or group master of `page` with its left column on `column`.
fn fader(picture: &Picture, page: u16, column: u16) -> Option<Level> {
    let stacks = picture.buttons.iter().filter_map(|each| {
        let stack = each.stack;
        let fader = each.page == page && each.playback == Playback::Fader;
        fader.then_some((each.cell, Level::Stack { stack }))
    });
    let masters = picture.controls.iter().filter_map(|each| {
        let CellControl::GroupMaster { group } = each.control else {
            return None;
        };
        (each.page == page).then_some((each.cell, Level::GroupMaster { group }))
    });
    let on = stacks.chain(masters).filter(|(cell, _)| cell.0 == column);
    on.min_by_key(|(cell, _)| cell.1).map(|(_, level)| level)
}

/// The colour of a pad on the field of colours, of the cue stack of a control, or white.
fn colour_of(picture: &Picture, does: Does) -> [u8; 3] {
    let stack = match does {
        Does::Paint(colour) => return bytes(colour),
        Does::Act(
            MappingAction::Stack { stack } | MappingAction::Level(Level::Stack { stack }),
        )
        | Does::Show {
            level: Level::Stack { stack },
            ..
        } => Some(stack),
        Does::Act(_) | Does::Select(_) | Does::Record | Does::Move(_) | Does::Show { .. } => None,
    };
    let own = picture
        .colours
        .iter()
        .find(|each| Some(each.stack) == stack);
    own.map_or(WHITE, |own| bytes(own.colour))
}

fn bytes(Rgb { red, green, blue }: Rgb) -> [u8; 3] {
    [red, green, blue].map(|part| part.to_be_bytes()[0])
}

/// The state of what a control does at `place`. `None` when its LED is off.
fn shows(does: Does, picture: &Picture, place: &Place) -> Option<Shows> {
    let state = picture.snapshot.performance();
    let running = match does {
        Does::Act(MappingAction::Stack { stack }) => return Some(stack_shows(picture, stack)),
        Does::Act(MappingAction::TapTempo) => false,
        Does::Act(MappingAction::Layout { name }) => name == place.layout,
        Does::Act(MappingAction::Page { page }) => page == place.page_of(picture),
        Does::Act(MappingAction::Blackout) => state.blackout,
        Does::Act(MappingAction::Level(_) | MappingAction::Cell { .. }) | Does::Move(_) => {
            return None;
        }
        Does::Select(select) => place.programmer.has(select),
        Does::Record => picture.holds_value(),
        Does::Paint(_) => place.programmer.selects(),
        Does::Show { level, from } => {
            return (level_of(picture, level) >= from).then_some(Shows::Running);
        }
    };
    Some(if running {
        Shows::Running
    } else {
        Shows::Ready
    })
}

/// The play of the cue stack `stack` that runs. A cue stack has one play at most ([`engine_core::PlayId::next`]).
fn runs(state: &State, stack: u16) -> Option<&Play> {
    (state.active_plays()).find(|play| play.stack() == Some(stack) && play.state.runs())
}

/// The level of the fader of the cue stack `stack` while the take of the open song has it on.
fn take_level(picture: &Picture, number: u16) -> Option<u8> {
    let stacks = picture.song_stacks.iter();
    stacks
        .filter(|stack| stack.stack == number)
        .find_map(|stack| stack.take)
}

/// As the button on the screen (`blinkOf` in `ui/src/Execute.tsx`): a cue stack in its Fade out is
/// off. One that the take of the open song has on runs.
fn stack_shows(picture: &Picture, stack: u16) -> Shows {
    match runs(&picture.snapshot.performance(), stack) {
        Some(play) if play.state.waits() => Shows::Waiting,
        Some(_) => Shows::Running,
        None => take_level(picture, stack).map_or(Shows::Ready, |_| Shows::Running),
    }
}
