//! The cue stacks that the desk makes of the things of the Library: of a palette, a gobo or an FX, and of
//! all of them for the fixtures of the show with Fill the page.

use alloc::borrow::ToOwned;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{
    ChaseOrder, Cue, CueColour, CueEntry, CueGroupEntry, CueValues, FxMove, FxShape, FxWhite,
    GridCell, LightNumber, LightRun, Lights, Member, PaletteKind, Patched, Press, Property, Real,
    Refusal, Rgb, Target, Text, TimeUnit, Value, Wheel,
};
use rig::choices::Choices;
use rig::{BASIC_COLOURS, Patch, Places};
use show::{
    Add, Deed, Draws, Edit, Fields, Fill, Fx, FxRow, Id, Is, Kind, Layer, New, Next, Of, Ref, Row,
    Source, Values, What, Which,
};

use crate::Show;

/// What a cue that the desk makes gives: values by light, or values with a meaning for fixtures and groups.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Look {
    pub(crate) light: Cue,
    pub(crate) values: Values,
}

impl From<Cue> for Look {
    fn from(light: Cue) -> Self {
        Self {
            light,
            ..Self::default()
        }
    }
}

impl Look {
    fn of_rows(on: &[Ref], what: impl IntoIterator<Item = What>) -> Self {
        let row = |what| Row {
            on: on.to_vec(),
            what,
            to: None,
        };
        let rows = what.into_iter().map(row).collect();
        let values = Values {
            rows,
            ..Values::default()
        };
        Self {
            values,
            ..Self::default()
        }
    }
}

/// The fixtures that show a thing: those of `only`, else those of a group, or all of them.
#[derive(Clone, Copy)]
struct On<'a> {
    patch: &'a Patch,
    group: Option<Text>,
    only: &'a [u16],
}

impl On<'_> {
    /// Each light with its number, from 1.
    fn lights(&self) -> Result<Vec<(u32, LightNumber)>, Refusal> {
        let runs = match self.group {
            Some(group) => self.patch.runs(Target::Group { group })?,
            None => (self.patch.fixtures().iter())
                .map(|each| each.fixture)
                .filter(|fixture| self.only.is_empty() || self.only.contains(fixture))
                .map(|fixture| self.patch.member(Member::Fixture { fixture }))
                .collect::<Result<_, _>>()?,
        };
        let numbers = runs.iter().flat_map(|run| {
            let first = run.first().index();
            first..first.saturating_add(run.count())
        });
        let mut lights: Vec<_> = numbers
            .filter_map(|at| {
                let light = at + 1;
                let run = self.patch.member(Member::Light { light }).ok()?;
                Some((light, run.first()))
            })
            .collect();
        lights.sort_unstable_by_key(|(light, _)| *light);
        lights.dedup_by_key(|(light, _)| *light);
        Ok(lights)
    }

    fn shows(&self, light: LightNumber, property: Property) -> bool {
        let fields = self.patch.fields(light);
        fields.is_some_and(|fields| fields.shows(property))
    }

    /// Whether the light can show a colour that is near to `colour`: a wheel has only some.
    fn paints(&self, (light, at): (u32, LightNumber), colour: Rgb) -> bool {
        let run: Result<LightRun, _> = self.patch.member(Member::Light { light });
        self.shows(at, Property::Colour)
            && run.is_ok_and(|run| self.patch.supports(&[run], Value::Colour(colour)).is_ok())
    }

    /// The cue that gives each light the values that `of` has for it, with the light on: also the dimmer
    /// that a fixture has on another one of its lights. When all lights that have values have the same ones,
    /// the group has them, and so has each fixture that comes into it later. `Unsupported` when no light
    /// can show them.
    fn cue(
        &self,
        property: Property,
        of: impl Fn((u32, LightNumber)) -> Option<CueValues>,
    ) -> Result<Cue, Refusal> {
        let lights = self.lights()?;
        let shown: BTreeMap<u32, CueValues> = (lights.iter())
            .filter_map(|&light| Some((light.0, of(light)?)))
            .collect();
        // these need the dimmer of another light of their fixture
        let dark: Vec<u32> = (lights.iter())
            .filter(|(light, at)| {
                !self.shows(*at, Property::Intensity) && shown.contains_key(light)
            })
            .map(|(light, _)| *light)
            .collect();
        let fixtures: Vec<_> = (self.patch.fixtures().iter())
            .map(|each| each.first..each.first.saturating_add(each.lights))
            .filter(|own| dark.iter().any(|light| own.contains(light)))
            .collect();
        let full = Real::of(u16::MAX, 100);
        let values: Vec<(u32, CueValues)> = (lights.iter())
            .filter_map(|&(light, at)| {
                let intensity = full.filter(|_| self.shows(at, Property::Intensity));
                let opens =
                    || intensity.is_some() && fixtures.iter().any(|own| own.contains(&light));
                let own = shown.get(&light).copied();
                let values = own.or_else(|| opens().then(CueValues::default))?;
                Some((
                    light,
                    CueValues {
                        intensity,
                        ..values
                    },
                ))
            })
            .collect();
        let first = *shown.values().next().ok_or(Refusal::Unsupported {
            light: lights.first().map_or(1, |(light, _)| *light),
            property,
        })?;
        // a light takes from the group only what it can show
        let same = values.len() == lights.len() && shown.values().all(|each| *each == first);
        let first = CueValues {
            intensity: full,
            ..first
        };
        Ok(match self.group.filter(|_| same) {
            Some(group) => {
                let entry = CueGroupEntry {
                    group,
                    values: first,
                };
                Cue::default().with_groups([entry])
            }
            None => Cue::new(entries(&values)),
        })
    }

    /// The colour `colour`, or the palette `palette` that has it.
    fn colour(&self, colour: Rgb, palette: Option<u16>) -> Result<Cue, Refusal> {
        let part = |word| Real::of(word, 100).unwrap_or_default();
        let own = CueColour {
            red: part(colour.red),
            green: part(colour.green),
            blue: part(colour.blue),
        };
        self.cue(Property::Colour, |light| {
            self.paints(light, colour).then_some(CueValues {
                colour: palette.is_none().then_some(own),
                colour_palette: palette,
                ..CueValues::default()
            })
        })
    }

    fn gobo(&self, wheel: Wheel, picture: Option<&str>, slot: u8) -> Result<Cue, Refusal> {
        let slots: Vec<(u32, u32, u8)> = (self.patch.fixtures().iter())
            .filter_map(|each| {
                let gobos = gobos(&[Ref::new(Kind::Fixture, each.fixture.into())], self.patch);
                let is_it = |(on, its, at, _): &(Wheel, Option<String>, u8, String)| {
                    *on == wheel && picture.map_or(*at == slot, |one| its.as_deref() == Some(one))
                };
                let (.., slot, _) = gobos.into_iter().find(is_it)?;
                Some((each.first, each.lights, slot))
            })
            .collect();
        self.cue(Property::Gobo(wheel), |(light, at)| {
            let of = |&&(first, lights, _): &&(u32, u32, u8)| {
                (first..first.saturating_add(lights)).contains(&light)
            };
            let &(.., slot) = slots.iter().find(of)?;
            let mut values = CueValues::default();
            *values.gobos.get_mut(wheel.index())? = Some(slot);
            self.shows(at, Property::Gobo(wheel)).then_some(values)
        })
    }

    /// The places of a value: the fixtures of `only`, else the group. All fixtures are the group 0.
    fn places(&self) -> Result<Vec<Ref>, Refusal> {
        if !self.only.is_empty() {
            let fixture = |&fixture: &u16| Ref::new(Kind::Fixture, fixture.into());
            return Ok(self.only.iter().map(fixture).collect());
        }
        let Some(group) = self.group else {
            return Ok(vec![Ref::new(Kind::Group, 0)]);
        };
        let groups = self.patch.groups();
        let named = groups.iter().find(|each| each.name == group.as_str());
        let id = named.ok_or(Refusal::NoSuchGroup)?.id;
        Ok(vec![Ref::new(Kind::Group, id)])
    }

    /// The stored FX `id`. A fixture that comes later also shows it.
    fn stored(&self, id: u32) -> Result<Look, Refusal> {
        let on = self.places()?;
        let mut look = Look::default();
        look.values.fx.push(FxRow {
            key: 1,
            on,
            without: Vec::new(),
            fx: Which::Stored(id),
        });
        Ok(look)
    }

    /// An FX that draws `draws` and sets `drives`, over the values `below`. A movement needs no `drives`. A
    /// fixture that comes later also shows it.
    fn fx(
        &self,
        draws: Draws,
        drives: Option<Of>,
        below: impl IntoIterator<Item = What>,
    ) -> Result<Look, Refusal> {
        let on = self.places()?;
        let mut look = Look::of_rows(&on, below);
        let layer = Layer {
            key: 1,
            draws,
            ..Layer::default()
        };
        look.values.fx.push(FxRow {
            key: 1,
            on,
            without: Vec::new(),
            fx: Which::Own(Fx {
                layers: vec![layer],
                drives: drives.into_iter().collect(),
                white: FxWhite::Rgbw,
                grid: None,
            }),
        });
        Ok(look)
    }

    /// The script with the file `file`: a shape of the desk that is only bright and dark sets the
    /// intensity, and each other one sets the colour.
    fn script(&self, file: &str) -> Result<Look, Refusal> {
        let is_bright = BRIGHT.iter().any(|(_, own)| *own == file);
        let drives = if is_bright { Of::Intensity } else { Of::Colour };
        self.fx(Draws::Script(file.to_owned()), Some(drives), [])
    }

    /// All lights flash in white.
    fn strobe(&self) -> Result<Look, Refusal> {
        let full = Real::of(MOST, 100).unwrap_or_default();
        let white = CueColour {
            red: full,
            green: full,
            blue: full,
        };
        let below = [
            What::Amount {
                of: Of::Intensity,
                at: full,
            },
            What::Colour(white),
        ];
        self.fx(Draws::Script(STROBE.to_owned()), Some(Of::Intensity), below)
    }

    /// The palette `id` with the light on for each fixture that can take one of its values `values`. The
    /// values are those of the group when all of its fixtures can, so that one that comes later shows them.
    fn held(&self, id: u32, values: &[What]) -> Result<Look, Refusal> {
        let lights = self.lights()?;
        let own: Vec<Ref> = (self.patch.fixtures().iter())
            .filter(|each| {
                let its = each.first..each.first.saturating_add(each.lights);
                lights.iter().any(|(light, _)| its.contains(light))
            })
            .map(|each| Ref::new(Kind::Fixture, each.fixture.into()))
            .collect();
        let takes = |on: &&Ref| {
            let rows = (values.iter().cloned()).map(|what| Row {
                on: vec![**on],
                what,
                to: None,
            });
            let alone = Values {
                rows: rows.collect(),
                ..Values::default()
            };
            let lowered = rig::lower(&alone, self.patch);
            !lowered.all.is_empty() || !lowered.raw.is_empty()
        };
        let takers: Vec<Ref> = own.iter().filter(takes).copied().collect();
        let on = match takers.len() {
            0 if !own.is_empty() => {
                return Err(Refusal::Unsupported {
                    light: lights.first().map_or(1, |(light, _)| *light),
                    property: Property::Intensity,
                });
            }
            all if all == own.len() => self.places()?,
            _ => takers,
        };
        let full = What::Amount {
            of: Of::Intensity,
            at: Real::of(MOST, 100).unwrap_or_default(),
        };
        Ok(Look::of_rows(&on, [full, What::Palette(id)]))
    }

    fn light(&self, what: &Source) -> Result<Look, Refusal> {
        match what {
            Source::Colour(number) => {
                let palettes = self.patch.palettes();
                let palette = usize::from(*number)
                    .checked_sub(1)
                    .and_then(|at| palettes.get(at));
                let colour = palette.ok_or(Refusal::NoSuchPalette)?.colour;
                self.colour(colour, Some(*number)).map(Look::from)
            }
            Source::Position(number) => {
                let cue = self.cue(Property::Position, |(_, at)| {
                    self.patch.position_in(*number, at)?;
                    self.shows(at, Property::Position).then_some(CueValues {
                        position_palette: Some(*number),
                        ..CueValues::default()
                    })
                });
                cue.map(Look::from)
            }
            Source::Gobo {
                wheel,
                picture,
                slot,
            } => (self.gobo(*wheel, picture.as_deref(), *slot)).map(Look::from),
            // the show has its values, so `held` makes its light
            Source::Palette(_) => Err(Refusal::NoSuchPalette),
            // the show has it, so `look_of` makes its light
            Source::Fx(_) => Err(Refusal::NotInShow),
            Source::Script(file) => self.script(file.as_str()),
            Source::Shape(shape) => {
                let of = FxMove {
                    shape: *shape,
                    ..FxMove::default()
                };
                self.fx(Draws::Move(of), None, [])
            }
        }
    }

    /// The colour with the light on. With no fixture yet it is a value of the group, so that a fixture that
    /// comes later shows it.
    fn lit(&self, colour: Rgb, palette: Option<u16>) -> Result<Look, Refusal> {
        if !self.lights()?.is_empty() {
            return self.colour(colour, palette).map(Look::from);
        }
        let part = |word| Real::of(word, 100).unwrap_or_default();
        let full = What::Amount {
            of: Of::Intensity,
            at: part(MOST),
        };
        let colour = What::Colour(CueColour {
            red: part(colour.red),
            green: part(colour.green),
            blue: part(colour.blue),
        });
        Ok(Look::of_rows(&self.places()?, [full, colour]))
    }

    /// Whether it has only pixel panels.
    fn is_wall(&self) -> bool {
        let lights = self.lights().unwrap_or_default();
        let fixtures = self.patch.fixtures();
        let is_panel = |light: u32| {
            fixtures.iter().any(|each| {
                each.panel.is_some()
                    && (each.first..each.first.saturating_add(each.lights)).contains(&light)
            })
        };
        !lights.is_empty() && lights.iter().all(|&(light, _)| is_panel(light))
    }

    /// Whether a light of it can show `property`. With no fixture yet, each of them.
    fn has(&self, property: Property) -> bool {
        let lights = self.lights().unwrap_or_default();
        lights.is_empty() || lights.iter().any(|&(_, at)| self.shows(at, property))
    }
}

/// The values that `held`, a part of the light of `what`, says.
fn whats(held: CueValues, what: &Source) -> impl Iterator<Item = What> {
    let link = |kind, number: Option<u16>| number.map(|number| What::PatchPalette { kind, number });
    let intensity = held.intensity.map(|at| What::Amount {
        of: Of::Intensity,
        at,
    });
    let gobos = (1..).zip(held.gobos).filter_map(|(number, slot)| {
        let Source::Gobo { picture, .. } = what else {
            return None;
        };
        Some(What::Choice {
            of: Of::Gobo(Wheel::new(number)?),
            is: Is::Gobo {
                picture: picture.clone(),
                slot: slot?,
            },
            amount: None,
        })
    });
    (intensity.into_iter())
        .chain(link(PaletteKind::Colour, held.colour_palette))
        .chain(link(PaletteKind::Position, held.position_palette))
        .chain(gobos)
}

/// The entries of `values`, in the order of the lights: those with the same values side by side share 1.
fn entries(values: &[(u32, CueValues)]) -> Vec<CueEntry> {
    let mut entries: Vec<CueEntry> = Vec::new();
    for &(light, values) in values {
        match entries.last_mut() {
            Some(last) if last.light + last.count == light && last.values == values => {
                last.count += 1;
            }
            _ => entries.push(CueEntry {
                light,
                count: 1,
                values,
            }),
        }
    }
    entries
}

/// Each gobo of the fixtures `on`: its wheel, its picture, its slot and its name.
fn gobos(on: &[Ref], patch: &Patch) -> Vec<(Wheel, Option<String>, u8, String)> {
    let controls = Choices::of(on, patch).controls;
    let ranges = controls.into_iter().flat_map(|control| control.ranges);
    ranges
        .filter_map(|range| {
            if let What::Choice {
                of: Of::Gobo(wheel),
                is: Is::Gobo { picture, slot },
                ..
            } = range.what
            {
                Some((wheel, picture, slot, range.name))
            } else {
                None
            }
        })
        .collect()
}

/// A cue stack that Fill the page makes.
struct Made {
    name: String,
    cues: Vec<(String, Look)>,
    press: Press,
    /// The Fade in of each cue, in the Time unit of the cue stack.
    fade_in: f64,
}

impl Made {
    fn one(name: impl Into<String>, look: impl Into<Look>) -> Self {
        let name = name.into();
        Self {
            cues: vec![(name.clone(), look.into())],
            name,
            press: Press::default(),
            fade_in: 0.0,
        }
    }
}

const MOST: u16 = u16::MAX;
/// The shapes that are only bright and dark, by their files.
const BRIGHT: [(&str, &str); 6] = [
    ("Wave", "shapewave.js"),
    ("Chase", "shapechase.js"),
    ("Sparkle", "shapesparkle.js"),
    ("Pulse", "shapepulse.js"),
    ("Noise", "shapenoise.js"),
    ("Strobe", STROBE),
];
pub(crate) const STROBE: &str = "shapestrobe.js";
/// The colours of the row of a group, by their places in the colours that it can show.
const OF_GROUP: [usize; 4] = [0, 4, 6, 8];
/// The Fade in of a colour for all fixtures, in seconds, and in beats in the colour chase.
const FADE_IN: f64 = 0.5;
/// How many cues the colour chase has.
const FEW: usize = 4;

/// The rows of buttons for the fixtures of `patch`, each one with at most `columns`: colours for all
/// fixtures, then a colour chase, movements and shapes, then a row for each group with other fixtures, then
/// 1 button for the fixtures of 1 name that have no colour, and a row of gobos. With no fixture yet, the
/// first rows have each button, and the fixtures that come later show it.
fn rows(patch: &Patch, columns: usize) -> Vec<Vec<Made>> {
    let palettes: Vec<(String, Rgb, Option<u16>)> = (patch.palettes().iter().zip(1..))
        .map(|(palette, number)| (palette.name.to_owned(), palette.colour, Some(number)))
        .collect();
    let own = BASIC_COLOURS
        .map(|(name, [red, green, blue])| (name.to_owned(), Rgb { red, green, blue }, None));
    let palettes = if palettes.is_empty() {
        own.to_vec()
    } else {
        palettes
    };
    let colours = |on: On<'_>| -> Vec<(String, Look)> {
        let looks = palettes.iter().filter_map(|(name, colour, number)| {
            Some((name.clone(), on.lit(*colour, *number).ok()?))
        });
        looks.collect()
    };
    let moves = |on: On<'_>, name: &dyn Fn(&str) -> String| -> Vec<Made> {
        let shapes = [("Circle", FxShape::Circle), ("Line", FxShape::Line)]
            .map(|(shape, of)| (Property::Position, shape, Source::Shape(of)));
        let script = |(name, file)| (Property::Colour, name, Source::Script(Text::cut(file)));
        let colour = [("Rainbow", "shaperainbow.js"), ("Plasma", "shapeplasma.js")]
            .into_iter()
            .take(if on.is_wall() { 2 } else { 1 });
        (colour.map(script))
            .chain(shapes)
            .chain(BRIGHT.into_iter().take(3).map(script))
            .filter(|(needs, ..)| on.has(*needs))
            .filter_map(|(_, is, what)| Some(Made::one(name(is), on.light(&what).ok()?)))
            .collect()
    };
    let all = On {
        patch,
        group: None,
        only: &[],
    };
    let of_all = colours(all);
    let chase = (of_all.len() > 1).then(|| Made {
        name: "Colour chase".to_owned(),
        cues: of_all.iter().take(FEW).cloned().collect(),
        press: Press::default(),
        fade_in: FADE_IN,
    });
    let strobe = (all.has(Property::Colour) || all.has(Property::Intensity))
        .then(|| all.strobe().ok())
        .flatten()
        .map(|look| Made {
            press: Press::Flash,
            ..Made::one("Strobe", look)
        });
    let mut rows = vec![
        (of_all.into_iter())
            .map(|(name, look)| Made {
                fade_in: FADE_IN,
                ..Made::one(name, look)
            })
            .collect(),
        (chase.into_iter())
            .chain(moves(all, &str::to_owned))
            .chain(strobe)
            .collect(),
    ];
    let lights = |on: On<'_>| on.lights().unwrap_or_default();
    for group in patch.groups() {
        let on = On {
            patch,
            group: Some(Text::cut(group.name)),
            only: &[],
        };
        let own = lights(on);
        if !own.is_empty() && own == lights(all) || !on.has(Property::Colour) {
            continue;
        }
        let name = |is: &str| alloc::format!("{is} {}", group.name);
        let colours = (colours(on).into_iter().enumerate())
            .filter(|(at, _)| OF_GROUP.contains(at))
            .map(|(_, (colour, look))| Made::one(name(&colour), look));
        rows.push(colours.chain(moves(on, &name)).collect());
    }
    rows.push(lamps(patch));
    rows.push(
        gobos(&[Ref::new(Kind::Group, 0)], patch)
            .into_iter()
            .filter_map(|(wheel, picture, slot, name)| {
                let cue = all.gobo(wheel, picture.as_deref(), slot).ok()?;
                Some(Made::one(name, cue))
            })
            .collect(),
    );
    for row in &mut rows {
        row.truncate(columns);
    }
    rows
}

/// 1 button for the fixtures of each name that have an intensity or haze, and no light with a colour: "UV 1"
/// and "UV 2" are UV.
fn lamps(patch: &Patch) -> Vec<Made> {
    let all = On {
        patch,
        group: None,
        only: &[],
    };
    let base = |name: &str| {
        let short = name.trim_end_matches(|last: char| last.is_ascii_digit() || last == ' ');
        if short.is_empty() { name } else { short }.to_owned()
    };
    let mut fixtures = patch.fixtures();
    fixtures.retain(|each| {
        let on = On {
            patch,
            group: None,
            only: &[],
        };
        let lights = on.lights().unwrap_or_default();
        let mut own = lights.iter().filter(|(light, _)| {
            (each.first..each.first.saturating_add(each.lights)).contains(light)
        });
        !own.any(|&(_, at)| on.shows(at, Property::Colour))
    });
    let mut names: Vec<String> = Vec::new();
    for name in fixtures.iter().map(|each| base(each.name)) {
        if !names.contains(&name) {
            names.push(name);
        }
    }
    let lamp = |name: String| {
        let of = |light: u32| {
            fixtures.iter().any(|each| {
                (each.first..each.first.saturating_add(each.lights)).contains(&light)
                    && base(each.name) == name
            })
        };
        let cue = all.cue(Property::Intensity, |(light, at)| {
            (all.shows(at, Property::Intensity) && of(light)).then(CueValues::default)
        });
        let look = cue.map_or_else(
            |_| {
                haze(
                    patch,
                    fixtures.iter().filter(|each| base(each.name) == name),
                )
            },
            |cue| Some(cue.into()),
        );
        Some(Made::one(name.clone(), look?))
    };
    names.into_iter().filter_map(lamp).collect()
}

/// The haze of `fixtures` in full. `None` when they give none.
fn haze<'a>(patch: &Patch, fixtures: impl Iterator<Item = &'a Patched<'a>>) -> Option<Look> {
    let mut look = Look::default();
    for each in fixtures {
        let mode = patch.mode(each.fixture)?;
        let on = [Ref::new(Kind::Fixture, each.fixture.into())];
        let channels = (1..).zip(mode.channels.iter());
        // its fan is in another group of the fixture file
        let hazy = channels.filter(|(_, channel)| {
            channel.runs_fog() && channel.declared.group.as_deref() == Some("Intensity")
        });
        let full = hazy.map(|(channel, _)| What::Raw {
            channel,
            value: u8::MAX,
        });
        look.values
            .rows
            .extend(Look::of_rows(&on, full).values.rows);
    }
    (!look.values.is_empty()).then_some(look)
}

/// The edits of a change so far, and the names of all cue stacks after them.
type To<'a> = (&'a mut Vec<Edit>, &'a mut Vec<String>);

impl Show {
    /// `edits` with those that put a cue stack, its cues and its button in the place of each thing of the
    /// Library, and of Fill the page. Also the cue stacks that were there already for such a thing.
    pub(crate) fn expanded(
        &self,
        edits: &[Edit],
        patch: &Patch,
    ) -> Result<(Vec<Edit>, Vec<Ref>), Refusal> {
        let (mut all, mut had) = (Vec::new(), Vec::new());
        let mut held: BTreeMap<Ref, (Values, Arc<Cue>)> = BTreeMap::new();
        let stacks = self.things.stacks();
        let mut names: Vec<String> = stacks
            .map(|(_, stack)| stack.name.as_str().into())
            .collect();
        for edit in edits {
            if let Edit::Do(Deed::Add(add)) = edit
                && let Some(cue) = add.into
            {
                let (own, light) = match held.get(&Ref::new(Kind::Cue, cue)) {
                    Some((own, light)) => (own, &**light),
                    None => {
                        let cue = self.things.cue(cue).ok_or(Refusal::NotInShow)?;
                        (&cue.values, &*cue.light)
                    }
                };
                let values = self.rows_of(add, patch)?;
                let values = self.without_new_intensity(values, (own, light), patch)?;
                let give = Edit::Do(Deed::Give {
                    to: Ref::cue(cue).into(),
                    values,
                });
                all.extend(self.with_values_of(&give, patch, &mut held)?);
            } else if let Edit::Do(Deed::Add(add)) = edit {
                had.extend(self.add(add, patch, (&mut all, &mut names))?);
            } else if let Edit::Do(Deed::Fill(fill)) = edit {
                self.fill(fill, patch, (&mut all, &mut names))?;
            } else if let Some(edit) = self.with_values_of(edit, patch, &mut held)? {
                all.push(edit);
            } else {
                all.push(edit.clone());
            }
        }
        Ok((all, had))
    }

    /// The cue that `add` makes of its thing.
    pub(crate) fn look_of(&self, add: &Add, patch: &Patch) -> Result<Look, Refusal> {
        let on = On {
            patch,
            group: add.on.filter(|_| add.fixtures.is_empty()),
            only: &add.fixtures,
        };
        match add.what {
            Source::Palette(id) => {
                let palette = self.things.palette(id).ok_or(Refusal::NoSuchPalette)?;
                on.held(id, &palette.values)
            }
            Source::Fx(id) => {
                self.things.fx(id).ok_or(Refusal::NotInShow)?;
                on.stored(id)
            }
            Source::Colour(_)
            | Source::Position(_)
            | Source::Gobo { .. }
            | Source::Script(_)
            | Source::Shape(_) => on.light(&add.what),
        }
    }

    /// The values and the FX of the thing of `add` as rows. A palette of the patch stays a link.
    fn rows_of(&self, add: &Add, patch: &Patch) -> Result<Values, Refusal> {
        let Look { light, mut values } = self.look_of(add, patch)?;
        let places = Places::of(patch);
        let groups = patch.groups();
        let of_groups = light.groups().iter().filter_map(|entry| {
            let group = groups
                .iter()
                .find(|group| group.name == entry.group.as_str())?;
            Some((vec![Ref::new(Kind::Group, group.id)], entry.values))
        });
        let of_lights = light.as_slice().iter().filter_map(|entry| {
            let first = LightNumber::new(entry.light.checked_sub(1)?, Lights::MOST)?;
            let run = LightRun::new(first, entry.count, Lights::MOST)?;
            Some((places.of_lights(&[run]), entry.values))
        });
        for (on, held) in of_groups.chain(of_lights) {
            for what in whats(held, &add.what) {
                match values.rows.iter_mut().find(|row| row.what == what) {
                    Some(row) => row.on.extend(&on),
                    None => values.rows.push(Row {
                        on: on.clone(),
                        what,
                        to: None,
                    }),
                }
            }
        }
        Ok(values)
    }

    /// `values` with an intensity only for the lights to which a cue with the rows of `own` and the light `light`
    /// gives none, so that the cue keeps each intensity that it has.
    fn without_new_intensity(
        &self,
        mut values: Values,
        (own, light): (&Values, &Cue),
        patch: &Patch,
    ) -> Result<Values, Refusal> {
        let of_light = patch.cue_values(light)?.into_iter();
        let of_light = of_light.filter(|(_, values)| values.intensity.is_some());
        let of_rows = self.lowered(own.rows.clone(), patch).all.into_iter();
        let of_rows = of_rows.filter(|(_, is)| is.intensity.is_some());
        let lit: BTreeSet<u32> = (of_light.map(|(light, _)| light))
            .chain(of_rows.map(|(light, _)| light.index() + 1))
            .collect();
        let places = Places::of(patch);
        for row in &mut values.rows {
            if !matches!(
                row.what,
                What::Amount {
                    of: Of::Intensity,
                    ..
                }
            ) {
                continue;
            }
            let given = self.lowered(vec![row.clone()], patch).all;
            let dark: Vec<LightRun> = (given.iter())
                .filter(|(light, _)| !lit.contains(&(light.index() + 1)))
                .filter_map(|(light, _)| LightRun::new(*light, 1, Lights::MOST))
                .collect();
            if dark.len() < given.len() {
                row.on = places.of_lights(&dark);
            }
        }
        values.rows.retain(|row| !row.on.is_empty());
        Ok(values)
    }

    fn add(&self, add: &Add, patch: &Patch, to: To<'_>) -> Result<Option<Ref>, Refusal> {
        let made = Made::one(add.name.as_str(), self.look_of(add, patch)?);
        let had = self.with_light(&made.cues).map(Ref::stack);
        self.put(made, add.page.map(|page| (page, add.cell)), to)?;
        Ok(had)
    }

    /// The cue stack whose cues have this light.
    fn with_light(&self, cues: &[(String, Look)]) -> Option<u16> {
        self.numbers().find(|&stack| {
            let own = self.things.cues(stack);
            own.map(|(_, cue)| (&*cue.light, &cue.values))
                .eq(cues.iter().map(|(_, look)| (&look.light, &look.values)))
        })
    }

    /// Makes the cue stack `made`, when the show has none with its light, and puts a button for it on the
    /// page of `place`.
    fn put(
        &self,
        Made {
            name,
            cues,
            press,
            fade_in,
        }: Made,
        place: Option<(u32, Option<GridCell>)>,
        (edits, names): To<'_>,
    ) -> Result<(), Refusal> {
        // each Put of a change has a number of its own
        let new = u32::MAX - u32::try_from(edits.len()).unwrap_or(0);
        let mut of = self.with_light(&cues).map(|stack| Id::Of(stack.into()));
        if of.is_none() {
            let numbered = (2..).map(|number: u32| alloc::format!("{name} {number}"));
            let mut free = [name.clone()].into_iter().chain(numbered);
            let name = free.find(|name| !names.contains(name)).unwrap_or_default();
            let mut stack = Fields::one("name", Text::cut(&name))?;
            names.push(name);
            let is_chase = cues.len() > 1;
            if is_chase {
                stack = (stack.and("unit", TimeUnit::Beats)?).and("order", ChaseOrder::Loop)?;
            }
            edits.push(Edit::Put {
                new,
                is: New::Stack(stack),
            });
            let id = Id::New { new };
            for (at, (name, look)) in cues.into_iter().enumerate() {
                let mut cue = Fields::one("stack", id)?
                    .and("light", Arc::new(look.light))?
                    .and("values", look.values)?
                    .and("fade_in", fade_in)?;
                if is_chase {
                    // 2 beats for each cue
                    cue = cue.and("hold", 1.5)?.and("next", Next::Hold)?;
                }
                edits.push(Edit::Put {
                    new: new - 1 - u32::try_from(at).unwrap_or(0),
                    is: New::Cue(cue.and("name", Text::cut(&name))?),
                });
            }
            of = Some(id);
        }
        let Some((page, cell)) = place else {
            return Ok(());
        };
        let mut place = (Fields::one("page", page)?.and("stack", of)?).and("press", press)?;
        if let Some(cell) = cell {
            place = place.and("cell", cell)?;
        }
        edits.push(Edit::Put {
            new: u32::MAX - u32::try_from(edits.len()).unwrap_or(0),
            is: New::Cell(place),
        });
        Ok(())
    }

    /// Each row goes to a free row of the page while there is one, else to the next free places. A button
    /// that the page has already is left out, also when it is in 2 rows.
    fn fill(&self, fill: &Fill, patch: &Patch, (edits, names): To<'_>) -> Result<(), Refusal> {
        let page = self.things.page(fill.page).ok_or(Refusal::NotInShow)?;
        let mut free: Vec<GridCell> = self.things.free_places(fill.page).collect();
        let here: Vec<u16> = (self.things.cells())
            .filter(|(_, cell)| cell.page == fill.page)
            .filter_map(|(_, cell)| cell.stack)
            .collect();
        let mut seen: Vec<Vec<Look>> = Vec::new();
        for mut row in rows(patch, page.columns.into()) {
            row.retain(|made| {
                let stack = self.with_light(&made.cues);
                let cues: Vec<Look> = made.cues.iter().map(|(_, look)| look.clone()).collect();
                let is_new =
                    stack.is_none_or(|stack| !here.contains(&stack)) && !seen.contains(&cues);
                seen.push(cues);
                is_new
            });
            let is_free = |row: &u16| {
                let filled = free.iter().filter(|cell| cell.1 == *row).count();
                filled == usize::from(page.columns)
            };
            let own = (1..=page.rows).find(is_free).filter(|_| row.len() > 1);
            for made in row {
                let next = own.and_then(|own| free.iter().position(|cell| cell.1 == own));
                if free.is_empty() {
                    return Ok(());
                }
                let cell = free.remove(next.unwrap_or(0));
                self.put(made, Some((fill.page, Some(cell))), (edits, names))?;
            }
        }
        Ok(())
    }
}
