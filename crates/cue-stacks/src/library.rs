//! The cue stacks that the desk makes of the things of the Library: of a palette, a gobo or an FX, and of
//! all of them for the fixtures of the show with Fill the page.

use alloc::borrow::ToOwned;
use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{
    ChaseOrder, Cue, CueColour, CueEntry, CueFx, CueGroupEntry, CueValues, FxChange, FxShape,
    GridCell, LightNumber, LightRun, Member, Property, Real, Refusal, Rgb, Target, Text, TimeUnit,
    Value, Wheel,
};
use rig::Patch;
use rig::choices::Choices;
use show::{Add, Deed, Edit, Fields, Fill, Id, Is, Kind, New, Next, Of, Ref, Source, What};

use crate::Show;

/// The fixtures that show a thing: those of a group, or all of them.
#[derive(Clone, Copy)]
struct On<'a> {
    patch: &'a Patch,
    group: Option<Text>,
}

impl On<'_> {
    /// Each light with its number, from 1.
    fn lights(&self) -> Result<Vec<(u32, LightNumber)>, Refusal> {
        let runs = match self.group {
            Some(group) => self.patch.runs(Target::Group { group })?,
            None => (self.patch.fixtures().iter())
                .map(|each| {
                    let fixture = each.fixture;
                    self.patch.member(Member::Fixture { fixture })
                })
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

    /// The groups that show an FX: the one of the thing, or each group with a light that no group before
    /// it has. An FX is always on a group. `NoSuchGroup` when the show has none.
    fn groups(&self) -> Result<Vec<Text>, Refusal> {
        if let Some(group) = self.group {
            return Ok(vec![group]);
        }
        let mut seen = Vec::new();
        let mut groups = Vec::new();
        for group in self.patch.groups().iter().map(|each| Text::cut(each.name)) {
            let on = On {
                group: Some(group),
                ..*self
            };
            let lights = on.lights()?;
            if lights.iter().any(|light| !seen.contains(light)) {
                seen.extend(lights);
                groups.push(group);
            }
        }
        if groups.is_empty() {
            return Err(Refusal::NoSuchGroup);
        }
        Ok(groups)
    }

    fn fx(&self, change: FxChange) -> Result<Cue, Refusal> {
        let fx = (self.groups()?.into_iter())
            .map(|group| CueFx::added(group).with(change))
            .collect::<Option<Vec<_>>>()
            .ok_or(Refusal::InvalidField)?;
        Ok(Cue::default().with_fx(fx))
    }

    fn light(&self, what: &Source) -> Result<Cue, Refusal> {
        match what {
            Source::Colour(number) => {
                let palettes = self.patch.palettes();
                let palette = usize::from(*number)
                    .checked_sub(1)
                    .and_then(|at| palettes.get(at));
                let colour = palette.ok_or(Refusal::NoSuchPalette)?.colour;
                self.colour(colour, Some(*number))
            }
            Source::Position(number) => self.cue(Property::Position, |(_, at)| {
                self.patch.position_in(*number, at)?;
                self.shows(at, Property::Position).then_some(CueValues {
                    position_palette: Some(*number),
                    ..CueValues::default()
                })
            }),
            Source::Gobo {
                wheel,
                picture,
                slot,
            } => self.gobo(*wheel, picture.as_deref(), *slot),
            Source::Script(file) => self.fx(FxChange::Script(*file)),
            Source::Shape(shape) => self.fx(FxChange::Shape(*shape)),
        }
    }

    fn has(&self, property: Property) -> bool {
        let lights = self.lights().unwrap_or_default();
        lights.iter().any(|&(_, at)| self.shows(at, property))
    }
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
    cues: Vec<(String, Cue)>,
}

impl Made {
    fn one(name: impl Into<String>, cue: Cue) -> Self {
        let name = name.into();
        Self {
            cues: vec![(name.clone(), cue)],
            name,
        }
    }
}

/// The colours of a show with no colour palette.
const COLOURS: [(&str, [u16; 3]); 8] = [
    ("Red", [MOST, 0, 0]),
    ("Orange", [MOST, MOST / 5 * 2, 0]),
    ("Yellow", [MOST, MOST / 5 * 4, 0]),
    ("Green", [0, MOST, 0]),
    ("Cyan", [0, MOST, MOST]),
    ("Blue", [0, 0, MOST]),
    ("Magenta", [MOST, 0, MOST]),
    ("White", [MOST, MOST, MOST]),
];
const MOST: u16 = u16::MAX;
/// How many cues the colour chase has, and how many colours each group gets.
const FEW: usize = 4;

/// The rows of buttons for the fixtures of `patch`, each one with at most `columns`: colours for all
/// fixtures, then a colour chase, movements and scripts, then a row for each group, then 1 button for the
/// fixtures of 1 name that have no colour, and a row of gobos.
fn rows(patch: &Patch, scripts: &[show::Script], columns: usize) -> Vec<Vec<Made>> {
    let palettes: Vec<(String, Rgb, Option<u16>)> = (patch.palettes().iter().zip(1..))
        .map(|(palette, number)| (palette.name.to_owned(), palette.colour, Some(number)))
        .collect();
    let own = COLOURS.map(|(name, [red, green, blue])| {
        let colour = Rgb { red, green, blue };
        (name.to_owned(), colour, None)
    });
    let palettes = if palettes.is_empty() {
        own.to_vec()
    } else {
        palettes
    };
    let colours = |on: On<'_>| -> Vec<(String, Cue)> {
        let cues = palettes.iter().filter_map(|(name, colour, number)| {
            Some((name.clone(), on.colour(*colour, *number).ok()?))
        });
        cues.collect()
    };
    let moves = |on: On<'_>, name: &dyn Fn(&str) -> String| -> Vec<Made> {
        let shapes = [("Circle", FxShape::Circle), ("Line", FxShape::Line)]
            .into_iter()
            .filter(|_| on.has(Property::Position))
            .map(|(shape, of)| (shape, Source::Shape(of)));
        let scripts = (scripts.iter())
            .filter(|_| on.has(Property::Colour))
            .map(|script| (script.name.as_str(), Source::Script(script.file)));
        shapes
            .chain(scripts)
            .filter_map(|(is, what)| Some(Made::one(name(is), on.light(&what).ok()?)))
            .collect()
    };
    let all = On { patch, group: None };
    let of_all = colours(all);
    let chase = (of_all.len() > 1).then(|| Made {
        name: "Colour chase".to_owned(),
        cues: of_all.iter().take(FEW).cloned().collect(),
    });
    let mut rows = vec![
        (of_all.into_iter())
            .map(|(name, cue)| Made::one(name, cue))
            .collect(),
        (chase.into_iter())
            .chain(moves(all, &str::to_owned))
            .collect(),
    ];
    for group in patch.groups() {
        let on = On {
            patch,
            group: Some(Text::cut(group.name)),
        };
        let name = |is: &str| alloc::format!("{is} {}", group.name);
        let colours = colours(on).into_iter().take(FEW);
        let colours = colours.map(|(colour, cue)| Made::one(name(&colour), cue));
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

/// 1 button for the fixtures of each name that have an intensity and no light with a colour: "UV 1" and
/// "UV 2" are UV.
fn lamps(patch: &Patch) -> Vec<Made> {
    let all = On { patch, group: None };
    let base = |name: &str| {
        let short = name.trim_end_matches(|last: char| last.is_ascii_digit() || last == ' ');
        if short.is_empty() { name } else { short }.to_owned()
    };
    let mut fixtures = patch.fixtures();
    fixtures.retain(|each| {
        let on = On { patch, group: None };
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
        Some(Made::one(name.clone(), cue.ok()?))
    };
    names.into_iter().filter_map(lamp).collect()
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
        let stacks = self.things.stacks();
        let mut names: Vec<String> = stacks
            .map(|(_, stack)| stack.name.as_str().into())
            .collect();
        for edit in edits {
            if let Edit::Do(Deed::Add(add)) = edit {
                had.extend(self.add(add, patch, (&mut all, &mut names))?);
            } else if let Edit::Do(Deed::Fill(fill)) = edit {
                self.fill(fill, patch, (&mut all, &mut names))?;
            } else {
                all.push(edit.clone());
            }
        }
        Ok((all, had))
    }

    fn add(&self, add: &Add, patch: &Patch, to: To<'_>) -> Result<Option<Ref>, Refusal> {
        let on = On {
            patch,
            group: add.on,
        };
        let made = Made::one(add.name.as_str(), on.light(&add.what)?);
        let had = self.with_light(&made.cues).map(Ref::stack);
        self.put(made, add.page.map(|page| (page, add.cell)), to)?;
        Ok(had)
    }

    /// The cue stack whose cues have this light.
    fn with_light(&self, cues: &[(String, Cue)]) -> Option<u16> {
        self.numbers().find(|&stack| {
            let own = self.things.cues(stack).map(|(_, cue)| &*cue.light);
            own.eq(cues.iter().map(|(_, cue)| cue))
        })
    }

    /// Makes the cue stack `made`, when the show has none with its light, and puts a button for it on the
    /// page of `place`.
    fn put(
        &self,
        Made { name, cues }: Made,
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
            for (at, (name, cue)) in cues.into_iter().enumerate() {
                let light = Arc::new(cue);
                let mut cue = Fields::one("stack", id)?.and("light", light)?;
                if is_chase {
                    // 2 beats for each cue
                    cue = (cue.and("fade_in", 0.5)?.and("hold", 1.5)?).and("next", Next::Hold)?;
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
        let mut place = Fields::one("page", page)?.and("stack", of)?;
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
        let mut seen: Vec<Vec<Cue>> = Vec::new();
        for mut row in rows(patch, &fill.scripts, page.columns.into()) {
            row.retain(|made| {
                let stack = self.with_light(&made.cues);
                let cues: Vec<Cue> = made.cues.iter().map(|(_, cue)| cue.clone()).collect();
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
