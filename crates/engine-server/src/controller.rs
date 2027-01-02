//! The MIDI controllers of the desk (APC-MINI, Q37). The show has those that the operator added, and
//! nothing uses another one. Each mirrors the page of Execute that the desk shows, or keeps a page of
//! its own. Its presses and its moves are commands of a hand of its own, as those of a page of the
//! desk, and its LEDs follow each picture. A trace that runs gets each message. A control with a
//! mapping does what the mapping names, on each page and in each layout. While a layout for the
//! programmer shows, the other controls are the control surface of the programmer (APC-PROGRAMMER).
//!
//! ```text
//! midi::Ports --> events, each with its arrival --> run() --> the front, as a press of a client
//!                                                    ^  |
//!                pictures and the place of the desk -+  +--> midi::Leds: each LED that changed
//! ```

use crate::functions::{self, Act};
use crate::programmer::{self, Change, Fader, Programmer};
use crate::{Api, Picture, ServerLife, Taken, hold, press, send};
use axum::extract::ws::{Message, Utf8Bytes, WebSocket};
use engine::{Arrived, Base, Hand, Prepared, Sender};
use engine_core::record::PartKind;
use engine_core::{
    Button, ButtonFunction, CellControl, Command, ExecuteControl, GridCell, Level, Mapping,
    MappingAction, PageSize, Play, Playback, Press, ReadyLed, Refusal, Rgb, RunningLed, Speed,
    StackColour, StoredLayout, Text,
};
use measure::Times;
use midi::{
    Control, Event, Function, Input, Kind, LedPicture, Leds, Light, Phase, Port, Ports, Profile,
    Profiles, ShiftUse, Shows, Want, assigned,
};
use rig::{Part, Patch};
use serde::Serialize;
use serde_json::{Value, json};
use show::Edit;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::sync::{Arc, PoisonError};
use std::time::Duration;
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use wire::{
    Attribute, ControlFunction, ControlNow, ControllerLoad, ControllerTest, Device, DeviceState,
    FaderWaits, LedShown, Linear, PadNow, ProfileControl, ProfileKind, ProfileName, Reply, Ring,
    Select, ShownPage,
};

/// How far from the value the first position of a fader after the plug can be, in levels: a fader
/// at its end stop sends no message for the end stop.
const NEAR: u8 = 4;

/// How long the LED of Record shows that it was refused.
const REFUSED_FOR: Duration = Duration::from_secs(1);

/// A cell with no colour of its own.
const WHITE: [u8; 3] = [u8::MAX; 3];

/// What the desk and the controller share: the programmer, and the place that the controller
/// mirrors. The place is the last page of the desk that told it, or the last press on the
/// controller.
#[derive(Clone, PartialEq)]
pub(crate) struct Place {
    /// The controllers that are there or in the show ([`devices`]).
    devices: Arc<[Device]>,
    /// Goes up at each press and move on a controller of the show.
    inputs: u32,
    /// Goes up at each press on the controller that shows a layout or a page.
    turn: u32,
    layout: Text,
    /// The id of the page.
    page: u32,
    /// The layout has the controller as the control surface of the programmer (APC-PROGRAMMER).
    programs: bool,
    programmer: Arc<Programmer>,
    /// Goes up when a control or a button of a page selects something.
    selected: u32,
    /// The cue stack that the operator started or selected last, with the id of its show. Go, Back and Stop
    /// work on it.
    go: Option<(u32, u16)>,
    recording: Recording,
    /// How many times a control refused Record.
    refused: u32,
    /// Until this time the LED of Record shows that it was refused.
    refused_until: Duration,
    /// How many times a pad sent in the other mode of its controller, and what its profile says then.
    other_mode: (u32, Arc<str>),
    /// The tests that run, by the id of the controller.
    tests: BTreeMap<u32, ControllerTest>,
}

impl Default for Place {
    /// The desk starts in its first layout and on Page 1, with nothing selected.
    fn default() -> Self {
        let [first, ..] = StoredLayout::BUILT_IN;
        Self {
            devices: Arc::default(),
            inputs: 0,
            turn: 0,
            layout: Text::new(first).unwrap_or_default(),
            page: 1,
            programs: false,
            programmer: Arc::default(),
            selected: 0,
            go: None,
            recording: Recording::default(),
            refused: 0,
            refused_until: Duration::ZERO,
            other_mode: (0, Arc::default()),
            tests: BTreeMap::new(),
        }
    }
}

impl Place {
    pub fn inputs(&self) -> u32 {
        self.inputs
    }

    /// The desk shows `layout` and `page`, and saw the press `turn` of the controller. A later
    /// press wins: the desk shows its page next. Gives whether this is a change.
    pub fn show(&mut self, layout: Text, page: u32, programs: bool, turn: u32) -> bool {
        let same = (self.layout, self.page, self.programs) == (layout, page, programs);
        if same || turn < self.turn {
            return false;
        }
        (self.layout, self.page, self.programs) = (layout, page, programs);
        true
    }

    /// Ends the test of each controller. Gives whether this is a change.
    pub fn end_tests(&mut self) -> bool {
        let ends = !self.tests.is_empty();
        self.tests.clear();
        ends
    }

    /// The controller `input` has the test `test`.
    pub fn test(&mut self, input: u32, test: ControllerTest) {
        if test.runs() {
            self.tests.insert(input, test);
        } else {
            self.tests.remove(&input);
        }
    }

    fn test_of(&self, input: u32) -> ControllerTest {
        self.tests.get(&input).copied().unwrap_or_default()
    }

    /// The desk shows the page with the id `id`.
    pub fn show_page(&mut self, id: u32) {
        self.turn(|place| place.page = id);
    }

    /// A press on a control or on a button of a page selects `press` in the patch `patch`. The desk
    /// shows the new selection.
    pub fn select(&mut self, press: Select, patch: &Patch) {
        let next = self.programmer.press(press, patch);
        if !next.same_selection(&self.programmer) {
            self.selected = self.selected.wrapping_add(1);
        }
        self.program(next);
    }

    /// The desk selected `group`, else `fixtures`, and saw the selection `seen` of the controller. A
    /// later press on the controller wins. Gives whether this is a change.
    pub fn follow_selection(
        &mut self,
        (fixtures, group): (Vec<u16>, Option<Text>),
        seen: u32,
        patch: &Patch,
    ) -> bool {
        seen >= self.selected && {
            let next = self.programmer.selected(fixtures, group, patch);
            self.program(next)
        }
    }

    /// A control or a button of a page turns Record on or off. The desk shows it.
    pub fn record(&mut self, waits: bool) {
        self.recording.waits = waits;
        self.recording.turn = self.recording.turn.wrapping_add(1);
    }

    /// The desk turned Record on or off, with the name `name` for a new cue stack, and saw `seen` changes of the
    /// controller. A later press on the controller wins. Gives whether this is a change.
    pub fn follow_recording(&mut self, waits: bool, name: Text, seen: u32) -> bool {
        let next = Recording {
            waits,
            name,
            turn: self.recording.turn,
        };
        seen >= self.recording.turn && core::mem::replace(&mut self.recording, next) != next
    }

    /// Whether Record waits for a cell of a page. It ends with the last value of the programmer.
    pub fn records(&self, picture: &Picture) -> bool {
        self.recording.waits && picture.holds_value()
    }

    /// Go works on the cue stack `stack` of the show `show_id`. Gives whether this is a change.
    pub fn go_on(&mut self, show_id: u32, stack: u16) -> bool {
        let next = Some((show_id, stack));
        core::mem::replace(&mut self.go, next) != next
    }

    /// The cue stack that Go works on, while the show of `picture` has it.
    pub fn goes_on(&self, picture: &Picture) -> Option<u16> {
        self.go
            .filter(|(show_id, _)| *show_id == picture.show_id)
            .map(|(_, stack)| stack)
            .filter(|stack| picture.things.stack(*stack).is_some())
    }

    /// The controllers of the show.
    pub fn controllers(&self) -> impl Iterator<Item = &Device> {
        self.devices.iter().filter(|each| each.input.is_some())
    }

    /// The place for a controller that keeps the page with the id `page`, else shows the one of the desk.
    fn on(&self, page: Option<u32>) -> Self {
        Self {
            page: page.unwrap_or(self.page),
            ..self.clone()
        }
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

    /// The number of the page that the desk shows. When its page is gone, it is the last page before
    /// it, else the first page: a later page has a higher id.
    pub fn page_of(&self, picture: &Picture) -> u16 {
        let number = picture.pages.partition_point(|page| page.id <= self.page);
        u16::try_from(number).unwrap_or(u16::MAX).max(1)
    }

    /// A press on the controller shows what `to` sets.
    fn turn(&mut self, to: impl FnOnce(&mut Self)) {
        to(self);
        self.turn = self.turn.wrapping_add(1);
    }

    pub fn shown(&self, picture: &Picture) -> wire::Controller<'_> {
        wire::Controller {
            name: (self.devices.iter())
                .find(|each| each.state == DeviceState::Answers)
                .map(|each| each.profile.as_str()),
            devices: &self.devices,
            turn: self.turn,
            layout: self.layout,
            page: self.page,
            selected: self.selected,
            go: self.goes_on(picture),
            records: self.records(picture),
            recorded: self.recording.turn,
            holds: picture.holds_value(),
            refused: self.refused,
            other_mode: self.other_mode.0,
            other_mode_says: &self.other_mode.1,
            functions: functions::states(picture, self),
        }
    }
}

/// Record, while it waits for a cell of a page.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct Recording {
    waits: bool,
    /// The name for a new cue stack, from the desk. An empty one gives it a name of its own.
    name: Text,
    /// Goes up when a control or a button of a page turns it on or off.
    turn: u32,
}

/// The controllers of the show, each with its profile.
#[derive(Default)]
struct Used {
    things: Arc<show::Show>,
    inputs: BTreeMap<u32, (show::Input, Arc<Profile>)>,
}

impl Used {
    /// Follows the show `things`. Gives whether a controller of it is new or other.
    fn follow(&mut self, things: &Arc<show::Show>, profiles: &Profiles) -> bool {
        if Arc::ptr_eq(&self.things, things) {
            return false;
        }
        self.things = Arc::clone(things);
        let same = |id: &u32, input: &show::Input| {
            let (was, profile) = self.inputs.get(id)?;
            let same = (was.profile, &was.own) == (input.profile, &input.own);
            same.then(|| Arc::clone(profile))
        };
        let inputs = things.inputs().map(|(id, input)| {
            // the port stays open while the profile is the same
            let profile = same(&id, input).unwrap_or_else(|| profile_of(input, profiles));
            (id, (input.clone(), profile))
        });
        let inputs: BTreeMap<_, _> = inputs.collect();
        let is_same = self.inputs.len() == inputs.len()
            && (inputs.iter())
                .all(|(id, (input, _))| (self.inputs.get(id)).is_some_and(|(was, _)| was == input));
        self.inputs = inputs;
        !is_same
    }

    fn wants(&self) -> Vec<Want> {
        let wants = self.inputs.iter().map(|(id, (input, profile))| Want {
            controller: *id,
            port: input.port.map(|port| Port {
                name: port.name.as_str().to_owned(),
                id: port.id,
            }),
            profile: Arc::clone(profile),
        });
        wants.collect()
    }
}

/// The profile of `input`. A name that the desk does not know is "Generic MIDI".
fn profile_of(input: &show::Input, profiles: &Profiles) -> Arc<Profile> {
    let own = input
        .own
        .as_deref()
        .and_then(|text| Profile::read(text).ok());
    own.map_or_else(
        || Arc::clone(profiles.named(input.profile.as_str())),
        Arc::new,
    )
}

/// The change that `edits` make. When a controller gets another profile, each of its mappings goes to
/// the same control of the new one ([`Profile::partner`]). `InvalidProfile` for a file that is none.
pub(crate) fn change(
    base: &Base,
    profiles: &Profiles,
    edits: &[Edit],
) -> Result<Prepared, Refusal> {
    base.prepare_change(edits, |mut next| {
        let things = Arc::clone(next.things());
        for (id, input) in things.inputs() {
            let was =
                (base.show().things().inputs()).find_map(|(of, was)| (of == id).then_some(was));
            if was.is_some_and(|was| (was.profile, &was.own) == (input.profile, &input.own)) {
                continue;
            }
            if let Some(Err(error)) = input.own.as_deref().map(Profile::read) {
                let line = u32::try_from(error.line()).unwrap_or(0);
                return Err(Refusal::InvalidProfile { line });
            }
            if let Some(was) = was {
                let (from, to) = (profile_of(was, profiles), profile_of(input, profiles));
                next = next.with_partners(id, |mapping| {
                    let control = from.partner(mapping.control.as_str(), &to)?;
                    let level = matches!(mapping.action, MappingAction::Level(_));
                    Text::new(&control.name).filter(|_| control.kind.takes(level))
                });
            }
        }
        Ok(next)
    })
}

pub(crate) fn profiles(api: &Api) -> Reply<'static> {
    let name = |profile: &Arc<Profile>| ProfileName {
        name: profile.name.clone(),
        maker: profile.maker.clone(),
    };
    Reply::Profiles {
        profiles: api.profiles.iter().map(name).collect(),
    }
}

pub(crate) fn controls(api: &Api, input: u32) -> Reply<'static> {
    let things = Arc::clone(&api.pictures.borrow().things);
    let Some((_, input)) = things.inputs().find(|(id, _)| *id == input) else {
        return Reply::Refused {
            reason: Refusal::NotInShow,
        };
    };
    let profile = profile_of(input, &api.profiles);
    let control = |control: &Control| {
        Some(ProfileControl {
            name: control.name.clone(),
            kind: match control.kind {
                Kind::Pad => ProfileKind::Pad,
                Kind::Key => ProfileKind::Key,
                Kind::Shift => ProfileKind::Shift,
                Kind::Fader => ProfileKind::Fader,
                Kind::Knob => ProfileKind::Knob,
                Kind::Any => return None,
            },
            place: control.place,
            sends: control.sends(),
            first: control.function.map(action_of),
        })
    };
    let controls = || profile.controls.iter().filter_map(control).collect();
    Reply::ProfileControls {
        controls: (!profile.is_generic()).then(controls),
    }
}

/// The latency of each controller of the show.
pub(crate) fn loads(api: &Api) -> Vec<ControllerLoad> {
    let times = api.controller_times.lock();
    let times = times.unwrap_or_else(PoisonError::into_inner);
    let place = api.place.borrow();
    let load = |device: &Device| {
        let input = device.input?;
        let latency = times.get(&input).and_then(Times::summary);
        Some(ControllerLoad { input, latency })
    };
    place.controllers().filter_map(load).collect()
}

/// What the drawing of a controller shows.
#[derive(Clone, Default, PartialEq)]
pub(crate) struct Drawn {
    leds: Arc<[LedShown]>,
    /// The controls that do something.
    does: Arc<[ControlNow]>,
    /// The cells whose pad plays something else.
    pads: Arc<[PadNow]>,
    /// The operator holds Shift.
    shift: bool,
}

/// [`Drawn`] of each controller of the show, by its id.
pub(crate) type Lights = BTreeMap<u32, Drawn>;

/// The colours that all LEDs show in the test, 1 second each.
const TEST: [[u8; 3]; 4] = [[255, 0, 0], [0, 255, 0], [0, 0, 255], WHITE];
/// How often a test of the LEDs looks at the time.
const TEST_EVERY: Duration = Duration::from_millis(100);

/// The controllers of the show with what each one has now, then the ports `found` that none of them has.
fn devices(
    used: &Used,
    found: &[Port],
    plugged: &BTreeMap<u32, Plugged>,
    profiles: &Profiles,
    tests: &BTreeMap<u32, ControllerTest>,
    pressed: Option<&Port>,
) -> Vec<Device> {
    let shown = |port: &Port| show::Port {
        name: Text::cut(&port.name),
        id: port.id,
    };
    let wants = used.wants();
    let closed = wants
        .iter()
        .filter(|want| !plugged.contains_key(&want.controller));
    let is_free = |port: &&Port| plugged.values().all(|open| open.port != **port);
    let opening = found.iter().filter(is_free).cloned();
    let opening: BTreeMap<u32, Port> = assigned(closed.collect(), opening.collect())
        .into_iter()
        .map(|(want, port)| (want.controller, port))
        .collect();
    let of_show = used.inputs.iter().map(|(id, (input, profile))| {
        let open = plugged.get(id);
        let port = open.map(|open| &open.port).or_else(|| opening.get(id));
        Device {
            port: port.map(shown).or(input.port),
            state: match (open, port) {
                (Some(_), _) => DeviceState::Answers,
                (None, Some(_)) => DeviceState::Opening,
                (None, None) => DeviceState::Lost,
            },
            input: Some(*id),
            name: input.name.as_str().to_owned(),
            profile: profile.name.clone(),
            page: open.map_or(input.page, |open| open.page),
            pressed: false,
            alike: false,
            test: tests.get(id).copied().unwrap_or_default(),
            waits: open.map_or_else(Vec::new, |open| open.waits.clone()),
        }
    });
    let has =
        |device: &Device, port| device.state != DeviceState::Lost && device.port == Some(port);
    let mut devices: Vec<Device> = of_show.collect();
    let free: Vec<&Port> = (found.iter())
        .filter(|port| !devices.iter().any(|device| has(device, shown(port))))
        .collect();
    // 2 controllers of the same kind get names that the operator can tell apart.
    let mut taken = Vec::new();
    devices.extend(free.into_iter().map(|port| {
        let profile = profiles.proposed(&port.name);
        let kind = if profile.is_generic() {
            &port.name
        } else {
            &profile.name
        };
        let named = used.things.controller_name(Text::cut(kind), &taken);
        taken.push(named);
        Device {
            port: Some(shown(port)),
            state: DeviceState::Found,
            input: None,
            name: named.as_str().to_owned(),
            profile: profile.name.clone(),
            page: None,
            pressed: pressed == Some(port),
            alike: false,
            test: ControllerTest::default(),
            waits: Vec::new(),
        }
    }));
    mark_alike(&mut devices);
    devices
}

/// Marks each controller that nothing uses and whose profile another one with a cable has.
fn mark_alike(devices: &mut [Device]) {
    let here: Vec<String> = (devices.iter())
        .filter(|device| device.state != DeviceState::Lost)
        .map(|device| device.profile.clone())
        .collect();
    for device in devices {
        let same = here.iter().filter(|profile| **profile == device.profile);
        device.alike = device.state == DeviceState::Found && same.count() > 1;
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
    let opener = match opened {
        Ok(opener) => opener,
        Err(error) => return eprintln!("bossylights-engine: no MIDI controller: {error}"),
    };
    let mut pictures = api.pictures.clone();
    let mut place = api.place.subscribe();
    let mut life = api.life.subscribe();
    let mut used = Used::default();
    let mut found: Vec<Port> = Vec::new();
    // Of the ports that the show does not use, the one that sent the last message.
    let mut pressed: Option<Port> = None;
    let mut plugged: BTreeMap<u32, Plugged> = BTreeMap::new();
    let mut trace = Trace::new(api.trace.clone());
    let mut tested: BTreeMap<u32, ControllerTest> = BTreeMap::new();
    let mut functions: BTreeMap<u32, Functions> = BTreeMap::new();
    loop {
        // Whether a controller, its state or its page can be other now.
        let mut is_other = false;
        tokio::select! {
            biased;
            () = async { let _ = life.wait_for(|life| life.ending()).await; } => break,
            Some((arrived, event)) = events.recv() => {
                let move_of_fader = matches!(event, Event::Input { input: Input::Position(_), .. });
                is_other = !move_of_fader;
                match event {
                    Event::Ports(ports) => found = ports,
                    Event::Heard(port) if pressed.as_ref() == Some(&port) => continue,
                    Event::Heard(port) => pressed = Some(port),
                    Event::OtherMode(says) => api.place.send_modify(|place| place.other_mode = (place.other_mode.0.wrapping_add(1), says)),
                    Event::Plugged { controller, port, profile, leds } => {
                        let page = used.inputs.get(&controller).and_then(|(input, _)| input.page);
                        let hand = api.hand().await;
                        let new = Plugged::new(controller, port, profile, leds, hand, page);
                        plugged.insert(controller, new);
                    }
                    Event::Input { controller, control, input, message } => {
                        if let Some(plugged) = plugged.get_mut(&controller) {
                            if !move_of_fader {
                                plugged.set_levels(&api, &mut trace).await;
                            }
                            let from = Some((control, &*plugged.profile));
                            trace.heard(arrived, controller, from, message);
                            // Before its command: each picture with the change has the new count too. It
                            // wakes nobody, as only a picture reads it.
                            api.place.send_if_modified(|place| {
                                place.inputs = place.inputs.wrapping_add(1);
                                false
                            });
                            plugged.input(&api, &mut trace, arrived, control, input).await;
                        }
                    }
                    Event::Unknown { controller, message } => {
                        trace.heard(arrived, controller, None, message);
                    }
                    Event::Unplugged { controller } => {
                        if let Some(mut gone) = plugged.remove(&controller) {
                            gone.set_levels(&api, &mut trace).await;
                            // it can be there still, when the operator removed it from the show
                            gone.dark(&mut trace);
                            gone.leds.close(|| {});
                            api.let_go(gone.hand).await;
                        }
                    }
                }
                // Of the moves that wait, only the last level of each fader goes to the engine.
                if move_of_fader && !events.is_empty() {
                    continue;
                }
            }
            Ok(()) = pictures.changed() => {}
            Ok(()) = place.changed() => {
                let tests = place.borrow_and_update().tests.clone();
                is_other = tests != tested;
                tested = tests;
            }
            () = tokio::time::sleep(TEST_EVERY), if tested.values().any(|test| test.leds)
                || api.waits.now() < place.borrow().refused_until => {}
        }
        for plugged in plugged.values_mut() {
            plugged.set_levels(&api, &mut trace).await;
        }
        let picture = Arc::clone(&pictures.borrow_and_update());
        trace.look(&picture);
        let pages: Vec<_> = (used.inputs.iter())
            .map(|(id, (input, _))| (*id, input.page))
            .collect();
        if used.follow(&picture.things, &api.profiles) {
            is_other = true;
            opener.want(used.wants());
            for (id, plugged) in &mut plugged {
                let now = used.inputs.get(id).map(|(input, _)| input.page);
                if let Some(page) = now.filter(|page| !pages.contains(&(*id, *page))) {
                    plugged.page = page;
                }
            }
        }
        let place = place.borrow_and_update().clone();
        let now = api.waits.now();
        functions.retain(|id, _| used.inputs.contains_key(id));
        for (id, (input, profile)) in &used.inputs {
            let page = plugged.get(id).map_or(input.page, |open| open.page);
            let of = functions.entry(*id).or_default();
            of.follow((*id, profile), &picture, &place.on(page));
        }
        for (id, plugged) in &mut plugged {
            // after a change of the profile, the port stays open with the old one until it opens again
            let of_port = |functions: &&Functions| functions.are_of(&plugged.profile);
            let Some(functions) = functions.get(id).filter(of_port) else {
                continue;
            };
            let faces = functions.now(plugged.shift);
            is_other |= plugged.finds_waits(&picture, &place, faces);
            plugged.paint(&picture, &place, faces, now, &mut trace);
        }
        if is_other {
            let pressed = pressed.as_ref();
            let now = devices(&used, &found, &plugged, &api.profiles, &tested, pressed);
            api.place.send_if_modified(|place| {
                let is_new = *place.devices != *now;
                if is_new {
                    place.devices = now.into();
                }
                is_new
            });
        }
        let drawn = functions.iter().map(|(id, functions)| {
            let open = plugged.get(id);
            let drawn = Drawn {
                leds: open.map_or_else(Arc::default, |open| Arc::clone(&open.lights)),
                does: Arc::clone(&functions.does),
                pads: Arc::clone(&functions.pads),
                shift: open.is_some_and(|open| open.shift),
            };
            (*id, drawn)
        });
        let drawn: Lights = drawn.collect();
        api.lights.send_if_modified(|last| {
            let is_new = *last != drawn;
            *last = drawn;
            is_new
        });
        trace.tell();
    }
    let mut written = Vec::new();
    for plugged in plugged.values_mut() {
        plugged.dark(&mut trace);
        let (done, wrote) = oneshot::channel();
        plugged.leds.close(move || {
            let _ = done.send(());
        });
        written.push(wrote);
    }
    let all = async {
        for wrote in written {
            let _ = wrote.await;
        }
    };
    let _ = tokio::time::timeout(api.reply_wait, all).await;
}

/// A message between the engine and the controller, as the trace gets it.
#[derive(Serialize)]
enum Line {
    MidiIn {
        /// The engine time when it arrived, in ns. A press that it gives has the same time.
        at: u64,
        /// The id of the controller in the show.
        input: u32,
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
        input: u32,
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

    /// The control `from` of the controller `input`, its place in its profile, sent `message`, and it
    /// came at `arrived`.
    fn heard(
        &mut self,
        arrived: Duration,
        input: u32,
        from: Option<(usize, &Profile)>,
        message: [u8; 3],
    ) {
        if self.runs() {
            self.lines.push_back(Line::MidiIn {
                at: u64::try_from(arrived.as_nanos()).unwrap_or(u64::MAX),
                input,
                message,
                control: from.map(|(place, profile)| profile.controls[place].name.clone()),
                place: from.map(|(place, _)| place),
                commands: Vec::new(),
                sent: None,
                frame: None,
            });
        }
    }

    /// The last message of the control `from`, of the controller `of`, gave `command`, with the number
    /// `number` in the engine.
    fn gave(&mut self, of: u32, from: usize, command: Command, number: Option<u64>) {
        for line in self.lines.iter_mut().rev() {
            if let Line::MidiIn {
                input,
                place,
                commands,
                sent,
                ..
            } = line
                && (*input, *place) == (of, Some(from))
            {
                commands.push(command);
                *sent = sent.or(number);
                return;
            }
        }
    }

    /// The engine sets the LED of `control` with `message`.
    fn led(&mut self, input: u32, control: &Control, message: Vec<u8>) {
        if self.runs() {
            self.lines.push_back(Line::MidiOut {
                input,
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

/// The colours of the LEDs of the controller `input`, for a client that got `last`: only the controls
/// that show something else. A control that is not in it any more is dark.
fn lights_line(input: u32, last: &[LedShown], now: &[LedShown]) -> Option<String> {
    #[derive(Serialize)]
    struct Leds<'a> {
        input: u32,
        lit: Vec<&'a LedShown>,
        dark: Vec<&'a str>,
    }
    let was: HashMap<&str, &LedShown> = last.iter().map(|led| (&*led.control, led)).collect();
    let is: HashSet<&str> = now.iter().map(|led| &*led.control).collect();
    let leds = Leds {
        input,
        lit: (now.iter())
            .filter(|led| was.get(&*led.control) != Some(led))
            .collect(),
        dark: (last.iter().map(|led| &*led.control))
            .filter(|control| !is.contains(control))
            .collect(),
    };
    if leds.lit.is_empty() && leds.dark.is_empty() {
        return None;
    }
    let text = serde_json::to_string(&leds).ok()?;
    Some(format!(r#"{{"Leds":{text}}}"#))
}

/// What the controls of the controller `input` do, for a client that got `last`.
fn does_line(input: u32, last: &Drawn, now: &Drawn) -> Option<String> {
    #[derive(Serialize)]
    struct Does<'a> {
        input: u32,
        shift: bool,
        controls: &'a [ControlNow],
        pads: &'a [PadNow],
    }
    if (last.shift, &last.does, &last.pads) == (now.shift, &now.does, &now.pads) {
        return None;
    }
    let does = Does {
        input,
        shift: now.shift,
        controls: &now.does,
        pads: &now.pads,
    };
    let text = serde_json::to_string(&does).ok()?;
    Some(format!(r#"{{"Does":{text}}}"#))
}

/// The lines for a client that got `last`, when the controllers show `now`.
fn lights_lines(last: &Lights, now: &Lights) -> Vec<String> {
    let ids: BTreeSet<u32> = last.keys().chain(now.keys()).copied().collect();
    let of = |lights: &Lights, id| lights.get(&id).cloned().unwrap_or_default();
    ids.into_iter()
        .flat_map(|id| {
            let (last, now) = (of(last, id), of(now, id));
            let leds = lights_line(id, &last.leds, &now.leds);
            [does_line(id, &last, &now), leds]
        })
        .flatten()
        .collect()
}

/// Gives each of `lines` to the trace at `socket`, and the colours of `lights`, until one of the two
/// ends.
pub(crate) async fn tell(
    mut socket: WebSocket,
    mut lines: broadcast::Receiver<Utf8Bytes>,
    mut lights: Option<watch::Receiver<Lights>>,
    mut life: watch::Receiver<ServerLife>,
) {
    let mut shown = Lights::new();
    if let Some(lights) = &mut lights {
        lights.mark_changed(); // the first colours go out at once
    }
    loop {
        let changed = async {
            match &mut lights {
                Some(lights) => lights.changed().await.map(|()| lights.borrow().clone()),
                None => std::future::pending().await,
            }
        };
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
            Ok(now) = changed => {
                for text in lights_lines(&shown, &now) {
                    if socket.send(Message::Text(text.into())).await.is_err() {
                        return;
                    }
                }
                shown = now;
                continue;
            }
        };
        if socket.send(Message::Text(text)).await.is_err() {
            return;
        }
    }
}

/// What a control does.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Does {
    /// What a mapping can give a control.
    Act(MappingAction),
    /// A press on the button of this cell of a page, which plays this cue stack.
    Button { cell: u32, stack: u16 },
    /// The button of an attribute, a fixture or a group in the programmer.
    Select(Select),
    /// Record waits: a press adds a cue to this cue stack.
    RecordInto { stack: u16 },
    /// Record waits: a press makes a cue stack on this free cell of the page with this number.
    RecordAt { page: u16, cell: GridCell },
    /// A fader of the attribute that shows in the programmer.
    Move(programmer::Fader),
    /// A pad on the field of colours of the programmer.
    Paint(Rgb),
    /// A pad on a fader of the page is bright from this level on, else dim. A press does nothing.
    Show { level: Level, from: u8 },
    /// A press on the Speed cell of this cue stack: the next speed.
    Speed { stack: u16 },
}

impl Does {
    /// The value that a fader sets.
    const fn fades(self) -> Option<Fades> {
        match self {
            Self::Act(MappingAction::Level(level)) => Some(Fades::Level(level)),
            Self::Move(fader) => Some(Fades::Programmer(fader)),
            Self::Act(_)
            | Self::Button { .. }
            | Self::Select(_)
            | Self::RecordInto { .. }
            | Self::RecordAt { .. }
            | Self::Paint(_)
            | Self::Show { .. }
            | Self::Speed { .. } => None,
        }
    }
}

impl From<Does> for ControlFunction {
    fn from(does: Does) -> Self {
        match does {
            Does::Act(action) => Self::Act(action),
            Does::Button { stack, .. } => Self::Button { stack },
            Does::Select(select) => Self::Select(select),
            Does::RecordInto { stack } => Self::Record { stack: Some(stack) },
            Does::RecordAt { .. } => Self::Record { stack: None },
            Does::Move(fader) => Self::Value(fader.sets()),
            Does::Paint(colour) => Self::Colour(bytes(colour)),
            Does::Show { level, .. } => Self::Shows(level),
            Does::Speed { stack } => Self::Speed { stack },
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
    /// Its LED has the colour of the cue that plays, because the mapping has no colour.
    follows_cue: bool,
    /// In place of what the profile says for the LED.
    ready: Option<Light>,
    running: Option<Light>,
    /// The value of the programmer that the control sets with no mapping, while its mapping does
    /// something else.
    instead: Option<Linear>,
}

/// What decides what the controls of a controller do.
#[derive(Clone)]
struct Reason {
    mappings: Arc<[Mapping]>,
    pages: Arc<[ShownPage]>,
    buttons: Arc<[Button]>,
    controls: Arc<[ExecuteControl]>,
    patch: Arc<Patch>,
    colours: Arc<[StackColour]>,
    layout: Text,
    page: u32,
    programs: bool,
    programmer: Arc<Programmer>,
    records: bool,
}

impl Reason {
    fn is(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.mappings, &other.mappings)
            && Arc::ptr_eq(&self.pages, &other.pages)
            && Arc::ptr_eq(&self.buttons, &other.buttons)
            && Arc::ptr_eq(&self.controls, &other.controls)
            && Arc::ptr_eq(&self.patch, &other.patch)
            && Arc::ptr_eq(&self.colours, &other.colours)
            && Arc::ptr_eq(&self.programmer, &other.programmer)
            && (self.layout, self.page, self.programs, self.records)
                == (other.layout, other.page, other.programs, other.records)
    }
}

/// What each control of a controller does, without Shift and with Shift. The press, the LEDs and the
/// drawing use it, and it is made again only when its [`Reason`] is another one.
#[derive(Default)]
struct Functions {
    of: Option<(Reason, Arc<Profile>)>,
    faces: Vec<Option<Face>>,
    with_shift: Vec<Option<Face>>,
    does: Arc<[ControlNow]>,
    pads: Arc<[PadNow]>,
}

impl Functions {
    fn now(&self, shift: bool) -> &[Option<Face>] {
        if shift { &self.with_shift } else { &self.faces }
    }

    fn are_of(&self, profile: &Arc<Profile>) -> bool {
        (self.of.as_ref()).is_some_and(|(_, of)| Arc::ptr_eq(of, profile))
    }

    /// The functions of the controller `id` at `place`.
    fn follow(&mut self, (id, profile): (u32, &Arc<Profile>), picture: &Picture, place: &Place) {
        let reason = Reason {
            mappings: Arc::clone(&picture.mappings),
            pages: Arc::clone(&picture.pages),
            buttons: Arc::clone(&picture.buttons),
            controls: Arc::clone(&picture.controls),
            patch: Arc::clone(&picture.patch),
            colours: Arc::clone(&picture.colours),
            layout: place.layout,
            page: place.page,
            programs: place.programs,
            programmer: Arc::clone(&place.programmer),
            records: place.records(picture),
        };
        let same = |(was, of): &(Reason, Arc<Profile>)| was.is(&reason) && Arc::ptr_eq(of, profile);
        if self.of.as_ref().is_some_and(same) {
            return;
        }
        let of = |shift| all_faces(id, profile, picture, place, shift);
        (self.faces, self.with_shift) = (of(false), of(true));
        let does = |face: &Option<Face>| face.map(|face| face.does.into());
        let faces = self.faces.iter().zip(&self.with_shift);
        self.does = (profile.controls.iter().zip(faces))
            .filter(|(_, (face, with_shift))| face.is_some() || with_shift.is_some())
            .map(|(control, (face, with_shift))| ControlNow {
                control: control.name.clone(),
                does: does(face),
                with_shift: does(with_shift),
                instead: face.and_then(|face| face.instead),
            })
            .collect();
        self.pads = mapped_pads(id, profile, picture, place).into();
        self.of = Some((reason, Arc::clone(profile)));
    }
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

/// The list of events gets what a control gives, as the request of the window that does the same: so a test
/// can play it again.
fn list(api: &Api, arrived: Duration, request: &Value) {
    api.virtualdj.pressed(arrived, &request.to_string());
}

/// The request of the window for `command`.
fn as_request(command: &Command) -> Value {
    json!({ "Send": { "command": command } })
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

/// A controller of the show with its open port.
struct Plugged {
    /// Its id in the show.
    id: u32,
    port: Port,
    profile: Arc<Profile>,
    leds: Leds,
    hand: Hand,
    /// The id of the page that it shows. `None` for the page that the desk shows.
    page: Option<u32>,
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
    /// The faders that do not control their level yet.
    waits: Vec<FaderWaits>,
    /// The control that the operator pressed last: the message to its LED goes first.
    pressed: Option<usize>,
    /// For each control of the profile: the last message to its LED.
    lit: Vec<Option<Vec<u8>>>,
    /// What the LEDs show, and in which part of the beats.
    painted: Option<(Vec<Option<LedPicture>>, Phase)>,
    /// The colours of `painted`.
    lights: Arc<[LedShown]>,
}

impl Plugged {
    fn new(
        id: u32,
        port: Port,
        profile: Arc<Profile>,
        leds: Leds,
        hand: Hand,
        page: Option<u32>,
    ) -> Self {
        let controls = profile.controls.len();
        Self {
            id,
            port,
            profile,
            leds,
            hand,
            page,
            shift: false,
            held: (0..controls).map(|_| None).collect(),
            faders: vec![None; controls],
            ahead: Vec::new(),
            guide: None,
            waits: Vec::new(),
            pressed: None,
            lit: vec![None; controls],
            painted: None,
            lights: Arc::default(),
        }
    }

    /// The place of the desk as this controller shows it.
    fn sees(&self, place: &Place) -> Place {
        place.on(self.page)
    }

    /// What the control `at` does now.
    fn face(&self, api: &Api, at: usize) -> Option<Face> {
        let picture = Arc::clone(&api.pictures.borrow());
        let place = self.sees(&api.place.borrow());
        faces(self.id, &self.profile, &picture, &place, self.shift)(&self.profile.controls[at])
    }

    /// The use `input` of the control `at`. A controller change of Generic MIDI is a move when its
    /// function sets a level. Else it is a press.
    fn used(&self, api: &Api, at: usize, input: Input) -> Input {
        let Input::Position(position) = input else {
            return input;
        };
        let sets_level = || (self.face(api, at)).is_some_and(|face| face.does.fades().is_some());
        if self.profile.controls[at].kind != Kind::Any || sets_level() {
            input
        } else if position > 0 {
            Input::Down
        } else {
            Input::Up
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
        let input = self.used(api, at, input);
        if input != Input::Up || shift {
            self.guide = None;
        }
        match input {
            Input::Down | Input::Up if shift => self.shift = input == Input::Down,
            Input::Down | Input::Tap | Input::Position(_)
                if api.place.borrow().test_of(self.id).functions_off => {}
            Input::Position(position) => self.moves(api, arrived, at, position),
            Input::Down => self.press(api, trace, arrived, at).await,
            Input::Tap => {
                self.press(api, trace, arrived, at).await;
                self.release(api, trace, arrived, at).await;
            }
            Input::Up => self.release(api, trace, arrived, at).await,
        }
    }

    /// Sends the edit that the control `at` gives beside the presses, which never wait for it.
    fn record(
        &self,
        api: &Arc<Api>,
        trace: &mut Trace,
        at: usize,
        command: Command,
        show_id: u32,
        arrived: Duration,
    ) {
        list(api, arrived, &as_request(&command));
        trace.gave(self.id, at, command.clone(), None);
        let (api, hand) = (Arc::clone(api), self.hand);
        api.place.send_modify(|place| place.record(false));
        tokio::spawn(async move {
            let into = if let Command::RecordAndGo { stack, .. } = command {
                Some(stack)
            } else {
                None
            };
            send(&api, command, hand, show_id, by_controller(arrived)).await?;
            let made = api
                .turn(crate::Turn::Press)
                .await
                .publisher
                .sender
                .recorded();
            if let Some(stack) = into.or(made) {
                (api.place).send_if_modified(|place| place.go_on(show_id, stack));
            }
            Ok::<_, Refusal>(())
        });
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
        let place = self.sees(&api.place.borrow());
        let Some(fades) = self.face(api, at).and_then(|face| face.does.fades()) else {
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
        self.pressed = Some(at);
        let picture = Arc::clone(&api.pictures.borrow());
        let Some(Face { does, press, .. }) = self.face(api, at) else {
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
            Does::Button { cell, .. } => {
                let command = Command::PressCell { cell, press };
                self.command(api, trace, at, command, picture.show_id, arrived)
                    .await;
                return api.program(|programmer, _| programmer.changed(Vec::new()));
            }
            Does::Select(select) => return api.select(select),
            Does::RecordInto { stack } => {
                let command = Command::RecordAndGo {
                    stack,
                    cue: None,
                    name: Text::default(),
                };
                return self.record(api, trace, at, command, picture.show_id, arrived);
            }
            Does::RecordAt { page, cell } => {
                let name = api.place.borrow().recording.name;
                let command = Command::RecordAt {
                    at: Some((page, cell)),
                    name,
                };
                return self.record(api, trace, at, command, picture.show_id, arrived);
            }
            Does::Paint(colour) => {
                return self.paint_colour(api, trace, arrived, at, colour).await;
            }
            Does::Speed { stack } => {
                let speed = match speed_of(&picture, stack) {
                    Speed::Half => Speed::Normal,
                    Speed::Normal => Speed::Double,
                    Speed::Double => Speed::Half,
                };
                let command = Command::SetSpeed { stack, speed };
                self.command(api, trace, at, command, picture.show_id, arrived)
                    .await;
                return api.program(|programmer, _| programmer.changed(Vec::new()));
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
                match (page_at(&picture, page), &mut self.page) {
                    (Some(shown), Some(own)) => *own = shown.id,
                    (Some(shown), None) => {
                        api.place
                            .send_modify(|place| place.turn(|place| place.page = shown.id));
                    }
                    (None, _) => {}
                }
                None
            }
            MappingAction::Do(function) => {
                self.function(api, trace, at, function, &picture, arrived)
                    .await;
                None
            }
            // a face has what is in the cell
            MappingAction::Cell { .. } | MappingAction::Level(_) | MappingAction::Nothing => None,
        };
        if let Some(command) = command {
            self.command(api, trace, at, command, picture.show_id, arrived)
                .await;
        }
        api.program(|programmer, _| programmer.changed(Vec::new()));
    }

    /// Does `function`, which can turn the page that this controller keeps. A refusal does nothing.
    async fn function(
        &mut self,
        api: &Arc<Api>,
        trace: &mut Trace,
        at: usize,
        function: ButtonFunction,
        picture: &Picture,
        arrived: Duration,
    ) {
        let place = self.sees(&api.place.borrow());
        match (functions::act_of(function, picture, &place), &mut self.page) {
            (Ok(Act::Command(command)), _) => {
                self.command(api, trace, at, command, picture.show_id, arrived)
                    .await;
            }
            (Ok(Act::Page(id)), Some(own)) => *own = id,
            (Ok(act), _) => {
                let request = json!({ "Do": { "function": function } });
                list(api, arrived, &request);
                let from = by_controller(arrived);
                let _ = functions::run(api, act, self.hand, picture.show_id, from).await;
                self.took(api, arrived);
            }
            (Err(Refusal::EmptyProgrammer), _) if function == ButtonFunction::Record => {
                let until = api.waits.now() + REFUSED_FOR;
                api.place.send_modify(|place| {
                    place.refused = place.refused.wrapping_add(1);
                    place.refused_until = until;
                });
            }
            (Err(_), _) => {}
        }
    }

    /// Of the controls that do the same, the last release counts.
    async fn release(&mut self, api: &Api, trace: &mut Trace, arrived: Duration, at: usize) {
        let Some(held) = self.held[at].take() else {
            return;
        };
        if self.held_as(held.does).is_some() {
            return;
        }
        let command = match held.does {
            Does::Button { cell, .. } => Some(Command::ReleaseCell { cell }),
            Does::Act(MappingAction::Stack { stack }) => Some(Command::ReleaseButton { stack }),
            Does::Act(MappingAction::Blackout) => {
                (held.press).map(|press| Command::Blackout { on: false, press })
            }
            Does::Act(_)
            | Does::Select(_)
            | Does::RecordInto { .. }
            | Does::RecordAt { .. }
            | Does::Move(_)
            | Does::Paint(_)
            | Does::Show { .. }
            | Does::Speed { .. } => return,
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
        list(api, arrived, &as_request(&command));
        let pressed = press(
            api,
            (command.clone(), None),
            self.hand,
            show_id,
            by_controller(arrived),
        )
        .await;
        let sent = pressed.and_then(|pressed| pressed.ok()?.1);
        self.took(api, arrived);
        trace.gave(self.id, at, command, sent);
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
        let from = by_controller(arrived);
        let Taken { change, sent } = hold(api, change, (self.hand, None), show_id, from)
            .await?
            .ok()?;
        self.took(api, arrived);
        for command in change.commands() {
            list(api, arrived, &as_request(&command));
            trace.gave(self.id, at, command, sent);
        }
        trace.look(&api.pictures.borrow());
        sent
    }

    /// Counts the time from the message that came at `arrived` to its command.
    fn took(&self, api: &Api, arrived: Duration) {
        let times = api.controller_times.lock();
        let mut times = times.unwrap_or_else(PoisonError::into_inner);
        let time = api.waits.now().saturating_sub(arrived);
        times.entry(self.id).or_insert(Times::ZERO).count(time);
    }

    /// The press of a control that is down and does `does`.
    fn held_as(&self, does: Does) -> Option<&Held> {
        let mut held = self.held.iter().flatten();
        held.find(|held| held.does == does)
    }

    /// Finds the faders that moved and that do not have their level. Gives whether this is a change.
    fn finds_waits(&mut self, picture: &Picture, place: &Place, faces: &[Option<Face>]) -> bool {
        let waits = |((control, face), at): ((&Control, &Option<Face>), &Option<u8>)| {
            let Some(Fades::Level(sets)) = face.as_ref()?.does.fades() else {
                return None;
            };
            let (at, level) = ((*at)?, self.level(picture, Fades::Level(sets)));
            (at != level).then(|| FaderWaits {
                control: control.name.clone(),
                sets,
                level,
                up: at < level,
            })
        };
        let controls = self.profile.controls.iter().zip(faces).zip(&self.faders);
        let now = if place.test_of(self.id).functions_off {
            Vec::new()
        } else {
            controls.filter_map(waits).collect()
        };
        let is_new = self.waits != now;
        self.waits = now;
        is_new
    }

    /// Sets each LED that shows something else at `now`.
    fn paint(
        &mut self,
        picture: &Picture,
        place: &Place,
        faces: &[Option<Face>],
        now: Duration,
        trace: &mut Trace,
    ) {
        let test = place.test_of(self.id);
        let place = &self.sees(place);
        let state = picture.snapshot.performance();
        let phase = Phase::at(state.tempo().beat);
        let mut leds: Vec<_> = faces
            .iter()
            .map(|face| {
                face.and_then(|face| {
                    // the LED of Record blinks for a moment after a refusal
                    let refused = now < place.refused_until
                        && face.does == Does::Act(MappingAction::Do(ButtonFunction::Record));
                    Some(LedPicture {
                        shows: if refused {
                            Shows::Running
                        } else {
                            shows(face.does, picture, place)?
                        },
                        colour: (face.follows_cue)
                            .then(|| cue_colour(face.does, picture))
                            .flatten()
                            .unwrap_or(face.colour),
                        ready: face.ready,
                        running: if refused {
                            Some(Light::Blink)
                        } else {
                            face.running
                        },
                    })
                })
            })
            .collect();
        self.guide(picture, place.page_of(picture), faces, &mut leds);
        if test.leds {
            let colour = TEST[usize::try_from(now.as_secs() % 4).unwrap_or(0)];
            let led = LedPicture {
                shows: Shows::Running,
                colour,
                ready: None,
                running: Some(Light::Bright),
            };
            for (control, shown) in self.profile.controls.iter().zip(&mut leds) {
                *shown = self.profile.led(control, None, phase).map(|_| led);
            }
        }
        let painted = Some((leds, phase));
        if self.painted == painted {
            return;
        }
        self.painted = painted;
        let leds = self.painted.iter().flat_map(|(leds, _)| leds).copied();
        let leds: Vec<_> = leds.collect();
        let shown = |(control, led): (&Control, &Option<LedPicture>)| {
            let (colour, blinks) = self.profile.shown(control, (*led)?, phase);
            let control = control.name.clone();
            (colour != [0; 3]).then_some(LedShown {
                control,
                colour,
                blinks,
            })
        };
        self.lights = (self.profile.controls.iter().zip(&leds))
            .filter_map(shown)
            .collect();
        self.set(trace, |profile, at, control| {
            profile.led(control, leds[at], phase)
        });
    }

    /// Puts the guide on 1 pad of the column of the fader: a white pad flashes on the beat at the value that the
    /// fader has to reach. It ends on another page, and when the value comes to the fader.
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
        if faces[fader].filter(fades).is_none() {
            return;
        }
        let value = self.level(picture, guide.value);
        let at = self.faders[fader].map(|at| guide.value.nearest(at));
        if at.is_none_or(|at| at == value) {
            return;
        }
        self.guide = Some(guide);
        let [columns, rows] = self.profile.pads();
        let Some([column, _]) = self.profile.controls[fader].place else {
            return;
        };
        let column = column.min(columns);
        let row = rows - steps(value, rows);
        for (control, shown) in self.profile.controls.iter().zip(leds) {
            if control.kind == Kind::Pad && control.place == Some([column, row]) {
                *shown = Some(LedPicture {
                    shows: Shows::Waiting,
                    colour: WHITE,
                    ready: None,
                    running: None,
                });
            }
        }
    }

    /// Sets each LED off.
    fn dark(&mut self, trace: &mut Trace) {
        self.set(trace, |profile, _, control| {
            profile.led(control, None, Phase::default())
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
                messages.extend(now.map(|message| (at, control, message)));
            }
        }
        messages.sort_by_key(|(at, ..)| self.pressed != Some(*at));
        for (_, control, message) in &messages {
            trace.led(self.id, control, message.clone());
        }
        if !messages.is_empty() {
            let messages = messages.into_iter().map(|(.., message)| message);
            self.leds.send(messages.collect());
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
        Level::Stack { stack } => (runs(picture, stack).map(|play| play.level))
            .or_else(|| take_level(picture, stack))
            .unwrap_or(0),
        Level::GroupMaster { group } => {
            let masters = picture.patch.group_masters(state.group_masters());
            let master = masters.iter().find(|master| master.group == group.as_str());
            master.map_or(u8::MAX, |master| master.level)
        }
        Level::GrandMaster => state.master,
    }
}

/// The page with the number `page`, counted from 1.
fn page_at(picture: &Picture, page: u16) -> Option<&ShownPage> {
    (usize::from(page).checked_sub(1)).and_then(|at| picture.pages.get(at))
}

/// What a control of the controller `id` does at `place`, with Shift or without: the function of its
/// mapping in each layout, else its default function. With Shift, a control that has no mapping with
/// Shift does the same as without. A pad does what the page has at its place: a page with fewer columns
/// or rows leaves pads with no function, and one with more has cells with no pad. While a layout for the
/// programmer shows, the controls with no mapping are the surface of the programmer.
fn faces<'a>(
    id: u32,
    profile: &'a Profile,
    picture: &'a Picture,
    place: &'a Place,
    shift: bool,
) -> impl Fn(&Control) -> Option<Face> + 'a {
    let page = place.page_of(picture);
    let records = place.records(picture);
    let programs = place
        .programs
        .then(|| surface(profile, picture, &place.programmer, shift));
    let default = move |control: &Control| match control.function.map(action_of) {
        Some(MappingAction::Page { page }) => {
            page_at(picture, page).map(|_| Does::Act(MappingAction::Page { page }))
        }
        Some(action) => Some(Does::Act(action)),
        None => {
            let [column, row] = control.place?;
            match control.kind {
                Kind::Pad => cell(picture, page, GridCell(column, row)),
                Kind::Fader => {
                    fader(picture, page, column).map(|level| Does::Act(MappingAction::Level(level)))
                }
                Kind::Key | Kind::Shift | Kind::Knob | Kind::Any => None,
            }
        }
    };
    let own: Vec<&Mapping> = (picture.mappings.iter())
        .filter(|each| each.input == id)
        .collect();
    let mapping = move |control: &Control, shift: bool| {
        let is_it = |each: &&&Mapping| each.shift == shift && each.control.as_str() == control.name;
        own.iter().find(is_it).copied()
    };
    move |control| {
        let with_shift = shift.then(|| mapping(control, true)).flatten();
        let mapping = with_shift.or_else(|| mapping(control, false));
        // while Record waits, the pads are the cells of the page in each layout
        let programs = (programs.as_ref()).filter(|_| !(records && control.kind == Kind::Pad));
        let own = programs.map_or_else(|| default(control), |programs| programs(control));
        let does = match mapping.map(|each| each.action) {
            Some(MappingAction::Cell { page, cell: at }) => cell(picture, page, at),
            Some(MappingAction::Nothing) => None,
            Some(action) => Some(act(action)),
            None => own,
        };
        let instead = match (mapping, own) {
            (Some(_), Some(Does::Move(fader))) => Some(fader.sets()),
            _ => None,
        };
        let does = if records {
            records_on(does, || free_cell(picture, page, control))
        } else {
            does
        }?;
        let blackout = does == Does::Act(MappingAction::Blackout);
        // while Record waits, a cue stack has a steady light, so that it is not like a free cell
        let lights = mapping.filter(|_| !matches!(does, Does::RecordInto { .. }));
        let press = mapping.and_then(|each| each.press);
        let colour = mapping.and_then(|each| each.colour).map(bytes);
        Some(Face {
            does,
            // with none of its own, a button of the page works as its setting "Press" says
            press: press.or_else(|| blackout.then_some(profile.press)),
            follows_cue: colour.is_none(),
            colour: colour.unwrap_or_else(|| colour_of(picture, does)),
            ready: lights.and_then(|each| each.ready).map(ready_light),
            running: lights
                .and_then(|each| each.running)
                .map(running_light)
                .or_else(|| blackout.then_some(profile.blackout_on)),
            instead,
        })
    }
}

/// What each control of the controller `id` does ([`faces`]).
fn all_faces(
    id: u32,
    profile: &Profile,
    picture: &Picture,
    place: &Place,
    shift: bool,
) -> Vec<Option<Face>> {
    let face = faces(id, profile, picture, place, shift);
    let generic = profile.is_generic();
    let is_mapped = |control: &Control| {
        let mut mappings = picture.mappings.iter();
        mappings.any(|each| each.input == id && each.control.as_str() == control.name)
    };
    // Generic MIDI has thousands of controls, and only a mapping gives one a function
    let face = |control| {
        (!generic || is_mapped(control))
            .then(|| face(control))
            .flatten()
    };
    profile.controls.iter().map(face).collect()
}

/// The cells of the page whose pad plays something else, because the pad has a mapping without
/// Shift. While the pads are the surface of the programmer, they are not the cells of the page.
fn mapped_pads(id: u32, profile: &Profile, picture: &Picture, place: &Place) -> Vec<PadNow> {
    let page = place.page_of(picture);
    let size = page_at(picture, page).map(|shown| shown.page.size);
    let Some(PageSize(columns, rows)) = size else {
        return Vec::new();
    };
    if place.programs && !place.records(picture) {
        return Vec::new();
    }
    let stack = |does| match does {
        Some(Does::Button { stack, .. } | Does::Act(MappingAction::Stack { stack })) => Some(stack),
        _ => None,
    };
    let mappings = picture.mappings.iter();
    let own = mappings.filter(|each| each.input == id && !each.shift);
    own.filter_map(|mapping| {
        let is_it = |control: &&Control| control.name == mapping.control.as_str();
        let control = profile.controls.iter().find(is_it)?;
        let [column, row] = control.place.filter(|_| control.kind == Kind::Pad)?;
        if !(1..=columns).contains(&column) || !(1..=rows).contains(&row) {
            return None;
        }
        let at = GridCell(column, row);
        let does = if let MappingAction::Cell { page, cell: to } = mapping.action {
            cell(picture, page, to)
        } else {
            (mapping.action != MappingAction::Nothing).then(|| act(mapping.action))
        };
        let was = cell(picture, page, at);
        let is_same = does == was || stack(does).is_some() && stack(does) == stack(was);
        (!is_same).then(|| PadNow {
            page,
            cell: at,
            does: does.map(Into::into),
        })
    })
    .collect()
}

/// What a control that does `does` does while Record waits. `free`: the free cell of the page at its place. A
/// control with another function keeps it.
fn records_on(does: Option<Does>, free: impl FnOnce() -> Option<Does>) -> Option<Does> {
    match does {
        Some(
            Does::Act(MappingAction::Stack { stack })
            | Does::Button { stack, .. }
            | Does::Show {
                level: Level::Stack { stack },
                ..
            },
        ) => Some(Does::RecordInto { stack }),
        None => free(),
        Some(_) => does,
    }
}

/// The free cell of the page `page` at the place of the pad `control`.
fn free_cell(picture: &Picture, page: u16, control: &Control) -> Option<Does> {
    let [column, row] = control.place.filter(|_| control.kind == Kind::Pad)?;
    let (cell, PageSize(columns, rows)) =
        (GridCell(column, row), page_at(picture, page)?.page.size);
    let is_free = (1..=columns).contains(&column)
        && (1..=rows).contains(&row)
        && !picture.buttons.iter().any(|each| each.fills(page, cell))
        && !picture.controls.iter().any(|each| each.fills(page, cell));
    is_free.then_some(Does::RecordAt { page, cell })
}

/// The function of a control in its profile, as a mapping has it.
const fn action_of(function: Function) -> MappingAction {
    match function {
        Function::Page(page) => MappingAction::Page { page },
        Function::Blackout => MappingAction::Blackout,
        Function::GrandMaster => MappingAction::Level(Level::GrandMaster),
    }
}

/// What a control with no mapping does while the controller is the surface of the programmer. The keys
/// beside the rows of the pads are the attributes, then Record, which waits for a cell of the page. The keys at the columns of the pads are
/// the first buttons of the Fixture selection, and with Shift the next ones. The faders are the ones of
/// the attribute that shows. In Colour, the pads are its field. Blackout and the Grand Master stay.
fn surface(
    profile: &Profile,
    picture: &Picture,
    programmer: &Programmer,
    shift: bool,
) -> impl Fn(&Control) -> Option<Does> {
    let [columns, rows] = profile.pads();
    let attributes = Attribute::ALL.map(|attribute| Does::Select(Select::Attribute { attribute }));
    let beside: Vec<Does> = attributes
        .into_iter()
        .chain([Does::Act(MappingAction::Do(ButtonFunction::Record))])
        .collect();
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
            Some(Function::Blackout) => return Some(Does::Act(MappingAction::Blackout)),
            Some(Function::Page(_)) | None => {}
        }
        let [column, row] = control.place?;
        let nth = |place: u16| usize::from(place).checked_sub(1);
        match control.kind {
            Kind::Key if (1..=rows).contains(&row) => beside.get(nth(row)?).copied(),
            Kind::Key => below.get(nth(column)?).copied(),
            Kind::Fader => (programmer.faders().get(nth(column)?)).map(|each| Does::Move(*each)),
            Kind::Pad => (programmer.field([column, row], [columns, rows])).map(Does::Paint),
            Kind::Shift | Kind::Knob | Kind::Any => None,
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

/// What a control with `action` does. Blackout as a function of a page is the Blackout of a controller, which a
/// control can also hold.
fn act(action: MappingAction) -> Does {
    let is_blackout = action == MappingAction::Do(ButtonFunction::Blackout);
    Does::Act(if is_blackout {
        MappingAction::Blackout
    } else {
        action
    })
}

/// What a pad on a cell of Execute does. An XY pad and colour palettes have no function on a pad.
fn cell(picture: &Picture, page: u16, cell: GridCell) -> Option<Does> {
    let button = picture.buttons.iter().find(|each| each.fills(page, cell));
    if let Some(button) = button {
        let stack = button.stack;
        return Some(match button.playback {
            Playback::Button => Does::Button {
                cell: button.id,
                stack,
            },
            Playback::Fader => Does::Show {
                level: Level::Stack { stack },
                from: first_level(button.cell.1 + button.rows - cell.1, button.rows),
            },
        });
    }
    let on = |each: &&ExecuteControl| each.fills(page, cell);
    let control = picture.controls.iter().find(on)?;
    match control.control {
        CellControl::TapTempo => Some(Does::Act(MappingAction::TapTempo)),
        CellControl::Do(function) => Some(act(MappingAction::Do(function))),
        CellControl::GroupMaster { group } => Some(Does::Show {
            level: Level::GroupMaster { group },
            from: first_level(control.cell.1 + control.rows - cell.1, control.rows),
        }),
        CellControl::Speed { stack } => Some(Does::Speed { stack }),
        CellControl::XyPad { .. } | CellControl::ColourPalettes { .. } => None,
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

/// The colour of a pad on the field of colours, of the cue stack or of the function of a control, or white.
fn colour_of(picture: &Picture, does: Does) -> [u8; 3] {
    let stack = match does {
        Does::Paint(colour) => return bytes(colour),
        Does::Act(MappingAction::Do(function)) => return functions::led_colour(function),
        Does::Act(MappingAction::Blackout) => {
            return functions::led_colour(ButtonFunction::Blackout);
        }
        Does::Act(
            MappingAction::Stack { stack } | MappingAction::Level(Level::Stack { stack }),
        )
        | Does::Button { stack, .. }
        | Does::RecordInto { stack }
        | Does::Show {
            level: Level::Stack { stack },
            ..
        }
        | Does::Speed { stack } => Some(stack),
        Does::Act(_)
        | Does::Select(_)
        | Does::RecordAt { .. }
        | Does::Move(_)
        | Does::Show { .. } => None,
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
    let running = match does {
        Does::Act(MappingAction::Stack { stack }) | Does::Button { stack, .. } => {
            return Some(stack_shows(picture, stack));
        }
        Does::RecordInto { stack } => stack_shows(picture, stack) != Shows::Ready,
        Does::Act(MappingAction::TapTempo) => return Some(Shows::Waiting),
        Does::Act(MappingAction::Do(ButtonFunction::Group { group })) => {
            place.programmer.has(Select::Group { group })
        }
        Does::Act(MappingAction::Do(function)) => {
            return Some(functions::shows(function, picture, place));
        }
        Does::Act(MappingAction::Blackout) => {
            return Some(functions::shows(ButtonFunction::Blackout, picture, place));
        }
        Does::Act(MappingAction::Layout { name }) => name == place.layout,
        Does::Act(MappingAction::Page { page }) => {
            let is_open = page == place.page_of(picture);
            if !is_open && page_runs(picture, page) {
                return Some(Shows::Elsewhere);
            }
            is_open
        }
        Does::Act(
            MappingAction::Level(_) | MappingAction::Cell { .. } | MappingAction::Nothing,
        )
        | Does::Move(_) => {
            return None;
        }
        Does::Select(select) => place.programmer.has(select),
        Does::RecordAt { .. } => return Some(Shows::Records),
        Does::Paint(_) => place.programmer.selects(),
        // the pads above the level are dim, so that none looks like a free cell
        Does::Show { level, from } => level_of(picture, level) >= from,
        Does::Speed { stack } => {
            return Some(match speed_of(picture, stack) {
                Speed::Half => Shows::Half,
                Speed::Normal => Shows::Ready,
                Speed::Double => Shows::Double,
            });
        }
    };
    Some(if running {
        Shows::Running
    } else {
        Shows::Ready
    })
}

/// The play of the cue stack `stack` that runs.
fn runs(picture: &Picture, stack: u16) -> Option<&Play> {
    let play = (picture.running).play(stack, picture.snapshot.performance());
    play.filter(|play| play.state.runs())
}

/// The Speed of the cue stack `number`.
fn speed_of(picture: &Picture, number: u16) -> Speed {
    let mut speeds = picture.speeds.iter();
    let of = speeds.find(|each| each.stack == number);
    of.map_or_else(Speed::default, |of| of.speed)
}

/// The level of the fader of the cue stack `stack` while the take of the open song has it on.
fn take_level(picture: &Picture, number: u16) -> Option<u8> {
    let stacks = picture.song_stacks.iter();
    stacks
        .filter(|stack| stack.stack == number)
        .find_map(|stack| stack.take)
}

/// Whether a cue stack with a button on the page `page` runs.
fn page_runs(picture: &Picture, page: u16) -> bool {
    (picture.buttons.iter())
        .filter(|button| button.page == page)
        .any(|button| stack_shows(picture, button.stack) != Shows::Ready)
}

/// The colour of the cue that the cue stack of a control plays now.
fn cue_colour(does: Does, picture: &Picture) -> Option<[u8; 3]> {
    let (Does::Act(MappingAction::Stack { stack })
    | Does::Button { stack, .. }
    | Does::RecordInto { stack }) = does
    else {
        return None;
    };
    picture.running.cue_colour(stack).map(bytes)
}

/// As the button on the screen: a cue stack in its Fade out is off. One that the take of the open
/// song has on runs.
fn stack_shows(picture: &Picture, stack: u16) -> Shows {
    match runs(picture, stack) {
        Some(play) if play.state.waits() => Shows::Waiting,
        Some(play) if picture.covered.ids.contains(&play.play) => Shows::Hidden,
        Some(_) => Shows::Running,
        None => take_level(picture, stack).map_or(Shows::Ready, |_| Shows::Running),
    }
}
