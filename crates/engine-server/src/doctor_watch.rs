//! What Doctor sees at the outputs while a check runs (DOCTOR): the light of each fixture in the
//! bytes that its device took, Blackout, and the device of each output of the check.
//!
//! ```text
//! picture, last bytes of each device --> Watch --> events with their facts --> Run (check.rs)
//! ```
//!
//! A change shows in the bytes of an output after 2 more frames: the first one can be on its way
//! before the change. So an event waits for them, and it has no timer.

use crate::Picture;
use engine::Sends;
use engine_core::{Adapter, OutputKind, OutputNumber, ProjectOutput, Status};
use projection::check::{Check, Event, Expects, Fact, Seen, Turn};
use rig::LitFixture;
use std::collections::BTreeMap;
use std::num::NonZeroU8;
use std::time::Duration;

/// The frames of an output from a change until its device has the change for sure.
const FRAMES: u64 = 2;

/// An output of the show, as Doctor names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Named {
    pub number: OutputNumber,
    kind: OutputKind,
    /// The kind as the old window names it, with the number of its adapter.
    shown: OutputKind,
}

impl Named {
    pub(crate) fn name(self) -> String {
        match self.shown {
            OutputKind::Ddp { address, .. } => format!("{} to {address}", kind_name(DDP)),
            OutputKind::ArtNet { address, .. } => {
                format!("{} to {address}", kind_name(ART_NET))
            }
            OutputKind::DmxUsbPro { adapter } => match adapter {
                Adapter::Place(NonZeroU8::MIN) => kind_name(DMX_USB_PRO).to_owned(),
                Adapter::Place(place) => format!("{} {place}", kind_name(DMX_USB_PRO)),
                Adapter::Serial(serial) => {
                    format!("{} {}", kind_name(DMX_USB_PRO), serial.as_str())
                }
            },
        }
    }

    /// Whether a check names it with the word `on`.
    fn is_a(self, on: &str) -> bool {
        on == match self.kind {
            OutputKind::Ddp { .. } => DDP,
            OutputKind::ArtNet { .. } => ART_NET,
            OutputKind::DmxUsbPro { .. } => DMX_USB_PRO,
        }
    }

    /// Whether its device takes frames.
    pub(crate) fn runs(self, picture: &Picture) -> bool {
        let output = picture.snapshot.output(self.number);
        output.is_some_and(|output| output.is_running())
    }

    /// Whether it lost its device.
    pub(crate) fn lost(self, picture: &Picture) -> bool {
        let output = picture.snapshot.output(self.number);
        output.is_some_and(|output| matches!(output.connection(), Status::Reconnecting { .. }))
    }

    /// The last bytes that its device took.
    pub(crate) fn last(self, sends: &Sends) -> Vec<u8> {
        sends.last(self.kind).unwrap_or_default()
    }

    /// The frames that its device took.
    fn accepted(self, picture: &Picture) -> u64 {
        let output = picture.snapshot.output(self.number);
        output.map_or(0, |output| output.counters.accepted)
    }
}

/// The kinds of outputs that a check can name after `on output`.
const DDP: &str = "ddp";
const ART_NET: &str = "art-net";
const DMX_USB_PRO: &str = "dmx-usb-pro";

/// The name in the UI of the kind that a check names with the word `on`.
pub(crate) fn kind_name(on: &str) -> &str {
    match on {
        DDP => "DDP",
        ART_NET => "Art-Net",
        DMX_USB_PRO => "DMX USB Pro",
        other => other,
    }
}

/// Each output of the show that has a device of its own, by number.
pub(crate) fn outputs(picture: &Picture) -> impl Iterator<Item = Named> + '_ {
    (0..picture.project.outputs().len()).filter_map(|slot| {
        let number = OutputNumber::from_slot(slot)?;
        match picture.project.output(number)? {
            ProjectOutput::Kind { kind, .. } => Some(Named {
                number,
                kind,
                shown: picture.adapters.by_number(kind),
            }),
            ProjectOutput::Attached { .. } => None,
        }
    })
}

/// Each output that `check` names with the word `on`, by number: a run takes one after the other.
/// None for a check with no output.
pub(crate) fn outputs_of(picture: &Picture, check: &Check) -> Vec<Named> {
    let on = check.on.as_deref();
    let named = |output: &Named| on.is_some_and(|on| output.is_a(on));
    outputs(picture).filter(named).collect()
}

/// The output whose device gets the channel `at`, counted from 0 over the full space, and the
/// place of the channel in its bytes.
fn place_of(picture: &Picture, at: u32) -> Option<(Named, usize)> {
    let at = usize::try_from(at).ok()?;
    outputs(picture).find_map(|output| {
        let ProjectOutput::Kind { universes, .. } = picture.project.output(output.number)? else {
            return None;
        };
        Some((output, universes.place_of(picture.patch.ends(), at)?))
    })
}

/// The way of each light and each output of the show: its device, and the place of its channels
/// there, each with its dark. An answer of the operator counts for this way.
pub(crate) fn rig(picture: &Picture) -> BTreeMap<String, String> {
    let lights = picture.patch.lit_fixtures().map(|fixture| {
        // A row of channels with the same dark: its output, its first and its last channel.
        let mut rows: Vec<(Named, usize, usize, u8)> = Vec::new();
        for &(at, dark) in &fixture.channels {
            let Some((output, at)) = place_of(picture, at) else {
                continue;
            };
            match rows.last_mut() {
                Some(row) if row.0 == output && row.2 + 1 == at && row.3 == dark => row.2 = at,
                Some(_) | None => rows.push((output, at, at, dark)),
            }
        }
        let rows = rows.iter().map(|(output, first, last, dark)| {
            format!("{} {}-{} dark {dark}", output.name(), first + 1, last + 1)
        });
        let way: Vec<_> = rows.collect();
        (fixture.name.to_owned(), way.join(", "))
    });
    let devices = outputs(picture).filter_map(|output| {
        let ProjectOutput::Kind { universes, .. } = picture.project.output(output.number)? else {
            return None;
        };
        let way = format!("universes {:?}", universes.iter().collect::<Vec<_>>());
        Some((output.name(), way))
    });
    devices.chain(lights).collect()
}

/// A fixture that gives light, and what its device took last for it.
struct Light {
    name: String,
    output: Option<Named>,
    /// The place of each of its channels in the bytes of the output, with its dark.
    channels: Vec<(usize, u8)>,
    now: Vec<u8>,
    before: Vec<u8>,
    /// Its bytes changed while it gave light: an FX or a chase moves it.
    moves: bool,
    /// Its bytes from before Blackout, when it gave light then.
    kept: Option<Vec<u8>>,
}

impl Light {
    fn glows(&self, bytes: &[u8]) -> bool {
        self.far(bytes, self.channels.iter().map(|&(_, dark)| dark)) > 0.0
    }

    /// The largest difference of one of its channels between `bytes` and `from`, in percent.
    fn far(&self, bytes: &[u8], from: impl Iterator<Item = u8>) -> f64 {
        let apart = bytes
            .iter()
            .zip(from)
            .map(|(&byte, from)| byte.abs_diff(from));
        f64::from(apart.max().unwrap_or(0)) * 100.0 / f64::from(u8::MAX)
    }

    /// Takes the bytes of its device.
    fn read(&mut self, stream: &[u8]) {
        let bytes = self.channels.iter();
        let bytes = bytes.map(|&(at, dark)| stream.get(at).copied().unwrap_or(dark));
        self.before = std::mem::replace(&mut self.now, bytes.collect());
    }

    /// The bytes from before Blackout. The newest ones can have Blackout already, so dark ones do
    /// not count when the light gave light one reading earlier.
    fn keep(&mut self) {
        let read = [&self.now, &self.before];
        let lit = read.into_iter().find(|bytes| self.glows(bytes));
        self.kept = lit.cloned();
    }
}

/// The device of the output of the check. The engine reads the list of adapters apart from the
/// outputs, so the number of adapters can change before or after the output does.
struct Device {
    output: Named,
    connected: bool,
    /// In the normal work each end of the output counts. In a run only a cable that is out ends a
    /// step.
    any_end: bool,
    /// The most adapters that the computer had while the device was there. The fewest since it went.
    adapters: usize,
    /// When it went, and when the computer had the adapter again.
    lost: Option<Duration>,
    back: Option<Duration>,
}

/// What Doctor saw last.
pub(crate) struct Watch {
    lights: Vec<Light>,
    /// The device of each output of the check, by number.
    devices: Vec<Device>,
    lit: bool,
    blackout: bool,
    /// Blackout changed: the frames that each output must have before its bytes count.
    waits: Option<Vec<(Named, u64)>>,
}

impl Watch {
    /// The lights and the devices of `check` on its outputs `its`, or of the full rig when it has
    /// none.
    pub(crate) fn new(picture: &Picture, sends: &Sends, check: &Check, its: &[Named]) -> Self {
        let takes = |fixture: &LitFixture| check.takes_light(fixture.pixels, fixture.excluded);
        let fixtures = picture.patch.lit_fixtures().filter(takes);
        let lights = fixtures.filter_map(|fixture| {
            let places = fixture.channels.iter();
            let places: Vec<_> = places
                .map(|&(at, dark)| (place_of(picture, at), dark))
                .collect();
            let output = places.iter().find_map(|(place, _)| Some(place.as_ref()?.0));
            let channels = places.into_iter().filter_map(|(place, dark)| {
                let (on, at) = place?;
                (Some(on) == output).then_some((at, dark))
            });
            let is_of = its.is_empty() || output.is_some_and(|output| its.contains(&output));
            is_of.then(|| Light {
                name: fixture.name.to_owned(),
                output,
                channels: channels.collect(),
                now: Vec::new(),
                before: Vec::new(),
                moves: false,
                kept: None,
            })
        });
        let device = |&output: &Named| Device {
            output,
            connected: output.runs(picture),
            any_end: false,
            adapters: picture.finds.adapters.len(),
            lost: None,
            back: None,
        };
        let mut watch = Self {
            lights: lights.collect(),
            devices: its.iter().map(device).collect(),
            lit: false,
            blackout: picture.snapshot.blackout(),
            waits: None,
        };
        watch.read(sends);
        watch.lit = watch.gives_light();
        watch
    }

    /// [`Watch::new`] for the normal work. The operator can change the lights while Blackout is on,
    /// so a light is back when it gives light again, as a light that moves. Each end of the output
    /// leaves the question what the lights did.
    pub(crate) fn of_normal_work(
        picture: &Picture,
        sends: &Sends,
        check: &Check,
        its: &[Named],
    ) -> Self {
        let mut watch = Self::new(picture, sends, check, its);
        for light in &mut watch.lights {
            light.moves = true;
        }
        for device in &mut watch.devices {
            device.any_end = true;
        }
        watch
    }

    /// What the cue stacks that play give.
    pub(crate) fn has(&self) -> Option<Seen> {
        (self.lit && !self.blackout).then_some(Seen::Light)
    }

    /// The parts that the check must have facts of.
    pub(crate) fn expects(&self, picture: &Picture) -> Expects {
        let turn = |device: &Device| {
            let own = |light: &&Light| light.output == Some(device.output);
            let lights = self.lights.iter().filter(own);
            Turn {
                it: Some(device.output.name()),
                lights: lights.map(|light| light.name.clone()).collect(),
            }
        };
        let turns: Vec<Turn> = self.devices.iter().map(turn).collect();
        // With 1 output, that one is never another one.
        let only = |output: &Named| matches!(&self.devices[..], [only] if only.output == *output);
        Expects {
            it: turns.first().and_then(|turn| turn.it.clone()),
            lights: self.lights.iter().map(|light| light.name.clone()).collect(),
            others: (outputs(picture).filter(|output| !only(output)))
                .filter(|output| output.runs(picture))
                .map(Named::name)
                .collect(),
            rig: rig(picture),
            outputs: turns,
        }
    }

    /// When the device of the output `it`, by default the first one, went. The engine time.
    pub(crate) fn lost_at(&self, it: Option<&str>) -> Option<Duration> {
        let mut devices = self.devices.iter();
        devices
            .find(|device| it.is_none_or(|it| device.output.name() == it))?
            .lost
    }

    fn read(&mut self, sends: &Sends) {
        let mut streams = BTreeMap::new();
        for light in &mut self.lights {
            let Some(output) = light.output else { continue };
            let stream = streams
                .entry(output.number.slot())
                .or_insert_with(|| output.last(sends));
            light.read(stream);
        }
    }

    fn gives_light(&self) -> bool {
        self.lights.iter().any(|light| light.glows(&light.now))
    }

    /// What is new in `picture`. The device of another output than `it` has no event.
    pub(crate) fn see(&mut self, picture: &Picture, sends: &Sends, it: Option<&str>) -> Vec<Event> {
        let mut events = Vec::new();
        for device in &mut self.devices {
            let event = device.see(picture);
            if it.is_none_or(|it| device.output.name() == it) {
                events.extend(event);
            }
        }
        let blackout = picture.snapshot.blackout();
        if blackout == self.blackout {
            self.waits = None;
        } else if self.waits.is_none() {
            if blackout {
                self.lights.iter_mut().for_each(Light::keep);
            }
            let running = outputs(picture).filter(|output| output.runs(picture));
            let waits = running.map(|output| (output, output.accepted(picture) + FRAMES));
            self.waits = Some(waits.collect());
        }
        let there = |&(output, frames): &(Named, u64)| {
            output.accepted(picture) >= frames || !output.runs(picture)
        };
        if self
            .waits
            .as_ref()
            .is_some_and(|waits| !waits.iter().all(there))
        {
            return events;
        }
        self.read(sends);
        if self.waits.is_some() {
            events.extend(self.changed(blackout, picture));
        } else if !blackout {
            for light in &mut self.lights {
                light.moves |= light.before != light.now && light.glows(&light.before);
            }
            let lit = self.gives_light();
            if lit && !self.lit {
                events.push(event(Seen::Light, Vec::new(), BTreeMap::new()));
            }
            self.lit = lit;
        }
        events
    }

    /// Blackout went on or off, and each output that runs has it.
    fn changed(&mut self, blackout: bool, picture: &Picture) -> Option<Event> {
        let lit = self.lights.iter().filter(|light| light.kept.is_some());
        // A light that moves is dark at some times. It is back when it gives light again.
        let mut moving = lit.clone().filter(|light| light.moves);
        if !blackout && moving.any(|light| !light.glows(&light.now)) {
            return None;
        }
        let there = |light: &Light| light.output.is_some_and(|output| output.runs(picture));
        let facts = lit.filter(|light| there(light)).map(|light| {
            if blackout {
                let dark = light.channels.iter().map(|&(_, dark)| dark);
                Fact::measured("level", &light.name, light.far(&light.now, dark))
            } else {
                let kept = light.kept.iter().flatten().copied();
                let moved = if light.moves {
                    0.0
                } else {
                    light.far(&light.now, kept)
                };
                Fact::measured("moved", &light.name, moved)
            }
        });
        let facts = facts.collect();
        let silent = self.lights.iter().filter_map(|light| {
            let why = if !there(light) {
                "its output is not connected"
            } else if light.kept.is_none() {
                "it was dark before Blackout"
            } else {
                return None;
            };
            Some((light.name.clone(), why.to_owned()))
        });
        let silent = silent.collect();
        (self.blackout, self.waits) = (blackout, None);
        Some(event(Seen::Blackout(blackout), facts, silent))
    }
}

impl Device {
    /// The device went or came back.
    fn see(&mut self, picture: &Picture) -> Option<Event> {
        let (now, adapters) = (picture.snapshot.now(), picture.finds.adapters.len());
        let usb = matches!(self.output.kind, OutputKind::DmxUsbPro { .. });
        let runs = self.output.runs(picture);
        if self.connected {
            if runs {
                self.adapters = self.adapters.max(adapters);
                return None;
            }
            // The cable is out when the computer does not have the adapter: another error of the
            // adapter is not this event.
            if usb && !self.any_end && adapters >= self.adapters {
                return None;
            }
            (self.connected, self.adapters) = (false, adapters);
            (self.lost, self.back) = (Some(now), None);
            return Some(event(Seen::Connected(false), Vec::new(), BTreeMap::new()));
        }
        if adapters > self.adapters {
            self.back.get_or_insert(now);
        } else {
            (self.adapters, self.back) = (adapters, None);
        }
        if !runs {
            return None;
        }
        self.connected = true;
        let name = self.output.name();
        let since = |from: Option<Duration>| Some(now.saturating_sub(from?).as_secs_f64());
        // An output that runs before the engine reads the adapter in the list lost no time.
        let back = usb.then(|| self.back.unwrap_or(now));
        let back = since(back).map(|time| Fact::measured("back", &name, time));
        let gone = since(self.lost).map(|time| Fact::measured("gone", &name, time));
        let facts = back.into_iter().chain(gone).collect();
        Some(event(Seen::Connected(true), facts, BTreeMap::new()))
    }
}

fn event(seen: Seen, facts: Vec<Fact>, silent: BTreeMap<String, String>) -> Event {
    Event {
        seen,
        facts,
        silent,
    }
}
