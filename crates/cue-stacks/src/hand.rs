//! The deeds that change the values of the Programmer and of a cue: each one becomes an edit with all of the new
//! values.

use crate::{ProgrammerFx, RowFx, Show};
use alloc::collections::BTreeMap;
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{
    ControlSet, Cue, CueEntry, CueValues, LightNumber, LightRun, Property, Refusal, Target,
};
use rig::choices::first_of;
use rig::contents;
use rig::{GroupValue, Lowered, Patch, Places};
use show::{Deed, Edit, Fields, FxRow, Id, Kind, Named, Ref, Row, Values, What, Which};

impl Show {
    pub fn has_programmer_fx(&self) -> bool {
        self.things().has_programmer_fx()
    }

    /// The most FX that the programmer runs: each layer is one.
    pub fn programmer_layers(&self) -> usize {
        let rows = self.things().hand().into_iter().flat_map(|own| &own.fx);
        let layers = rows.map(|row| match &row.fx {
            Which::Own(fx) => fx.layers.len(),
            Which::Stored(id) => self.things().fx(*id).map_or(0, |of| of.fx.layers.len()),
            Which::Off => 0,
        });
        layers.sum()
    }

    /// The FX of the programmer on `patch`. `lit` says which lights have an intensity there.
    pub fn programmer_fx(
        &self,
        patch: &Patch,
        lit: impl Fn(LightNumber) -> bool,
    ) -> Option<ProgrammerFx> {
        let own = self.things().hand().filter(|own| !own.fx.is_empty())?;
        let stored = |id| Some(self.things().fx(id)?.fx.clone());
        Some(ProgrammerFx::of(&RowFx::all(&own.fx, &stored), patch, lit))
    }

    /// The lights that the FX of the programmer give light.
    pub fn lit_by_programmer_fx(&self, patch: &Patch) -> Vec<LightNumber> {
        let own = self.things().hand().map_or_else(Vec::new, |own| {
            let stored = |id| Some(self.things().fx(id)?.fx.clone());
            RowFx::all(&own.fx, &stored).into_vec()
        });
        ProgrammerFx::lit(&own, patch)
    }

    /// The FX `below` of a cue with the FX of the programmer on top, as a cue has them.
    pub fn with_programmer_fx(&self, below: Vec<FxRow>, patch: &Patch) -> Values {
        let mut own = Values {
            rows: Vec::new(),
            fx: below,
        };
        let places = Places::of(patch);
        let stored = |id| Some(self.things().fx(id)?.fx.clone());
        let new = Values {
            rows: Vec::new(),
            fx: (self.things().hand()).map_or_else(Vec::new, |own| own.fx.clone()),
        };
        own.put(
            new,
            &|of| places.inside(of),
            patch.controls().parts(),
            &stored,
        );
        own
    }

    /// This show with `values` as the rows and the FX of the programmer.
    #[must_use]
    pub fn with_programmer(&self, values: Values) -> Self {
        Self {
            things: Arc::new(self.things().with_hand(values)),
            ..self.clone()
        }
    }

    /// This show with no row and no FX in the programmer.
    #[must_use]
    pub fn without_programmer(&self) -> Self {
        self.with_programmer(Values::default())
    }

    /// This show with no row and no FX of the programmer on `target`. `None` when it had none there.
    pub fn without_programmer_on(&self, target: &Target, patch: &Patch) -> Option<Self> {
        let was = self.things().hand()?;
        let on = patch.refs_of(target).ok()?;
        let places = Places::of(patch);
        let mut own = was.clone();
        own.take_out(&on, None, &|of| places.inside(of));
        (own != *was).then(|| self.with_programmer(own))
    }

    /// This show where a new colour takes the place of the FX of the programmer that drive the colour, on
    /// the lights `runs` and on the groups with no light `groups`. `None` when no FX goes.
    pub fn with_colour_on(&self, runs: &[LightRun], groups: &[Ref], patch: &Patch) -> Option<Self> {
        let was = self.things().hand().filter(|own| !own.fx.is_empty())?;
        let places = Places::of(patch);
        let on = [&*places.of_lights(runs), groups].concat();
        let stored = |id| Some(self.things().fx(id)?.fx.clone());
        let mut own = was.clone();
        own.take_colour_fx_out(&on, &|of| places.inside(of), &stored);
        (own != *was).then(|| self.with_programmer(own))
    }

    /// The rows and the FX of the programmer after `row`.
    #[must_use]
    pub fn with_row(&self, row: Row, patch: &Patch) -> Values {
        let mut own = self.things().hand().cloned().unwrap_or_default();
        let places = Places::of(patch);
        let stored = |id| Some(self.things().fx(id)?.fx.clone());
        let new = Values {
            rows: [row].into(),
            fx: Vec::new(),
        };
        own.put(
            new,
            &|of| places.inside(of),
            patch.controls().parts(),
            &stored,
        );
        own
    }

    /// The values of `rows` for each light, those of a palette too.
    pub fn lowered(&self, rows: Vec<Row>, patch: &Patch) -> Lowered {
        let rows = Values {
            rows,
            fx: Vec::new(),
        };
        rig::lower(&self.things().with_palettes(&rows), patch)
    }

    /// What the group of `row` holds while no light of it has the values: the first value of a spread, or each
    /// amount of a palette.
    pub fn group_values(&self, row: &Row, patch: &Patch) -> Vec<GroupValue> {
        if row.to.is_none() && !matches!(row.what, What::Palette(_) | What::PatchPalette { .. }) {
            return Vec::new();
        }
        let rows = Values {
            rows: vec![row.clone()],
            fx: Vec::new(),
        };
        let rows = self.things().with_palettes(&rows).rows;
        let values = rows.iter().filter_map(|row| first_of(row, patch));
        values.collect()
    }

    /// The light and the rows of the cue `below` with `light` and `rows` on top. A row of the cue with a new
    /// value on 1 of its places gives its values to each fixture, because it is no spread any more.
    pub fn over(
        &self,
        below: Option<&show::Cue>,
        (light, rows): (&Cue, Vec<Row>),
        patch: &Patch,
    ) -> Result<(Cue, Vec<Row>), Refusal> {
        let Some(below) = below else {
            return Ok((light.clone(), rows));
        };
        let alone = |rows| self.lowered(rows, patch);
        let new = patch.updated(light, &alone(rows.clone()).cue(patch)?)?;
        let given = patch.cue_values(&new)?;
        let is_new = |row: &Row| -> Result<bool, Refusal> {
            let is = alone([row.clone()].into()).cue(patch)?;
            let own = patch.cue_values(&is)?;
            Ok(own.iter().any(|(light, own)| {
                let new = given.get(light);
                (Property::ALL.into_iter())
                    .any(|of| own.has(of) && new.is_some_and(|new| new.has(of)))
            }))
        };
        let (mut stay, mut single) = (Vec::new(), Vec::new());
        for row in &below.values.rows {
            let of = if is_new(row)? { &mut single } else { &mut stay };
            of.push(row.clone());
        }
        let own = patch.updated(&below.light, &alone(single).cue(patch)?)?;
        stay.extend(rows);
        let own = without_groups(own, light, patch)?;
        Ok((patch.updated(&own, light)?, stay))
    }

    /// The edit that `edit` stands for, when it gives values or takes values or FX out. `held` has the values,
    /// and the old form of a cue, after the deeds before it.
    pub(crate) fn with_values_of(
        &self,
        edit: &Edit,
        patch: &Patch,
        held: &mut BTreeMap<Ref, (Values, Arc<Cue>)>,
    ) -> Result<Option<Edit>, Refusal> {
        let (Edit::Do(Deed::Give { to: of, .. })
        | Edit::Do(Deed::TakeFxOut { from: of, .. })
        | Edit::Do(Deed::TakeOut { from: of, .. })) = edit
        else {
            return Ok(None);
        };
        let place = self.with_own_values(*of)?;
        let cue = if place == Ref::HAND {
            None
        } else {
            Some(self.things().cue(place.id).ok_or(Refusal::NotInShow)?)
        };
        let (own, light) = held.remove(&place).unwrap_or_else(|| match cue {
            Some(cue) => (cue.values.clone(), Arc::clone(&cue.light)),
            None => (
                self.things().hand().cloned().unwrap_or_default(),
                Arc::default(),
            ),
        });
        let (own, light) = if let Edit::Do(Deed::TakeOut {
            on,
            kinds,
            values_only,
            of,
            ..
        }) = edit
        {
            let cue = show::Cue {
                values: own,
                light,
                ..cue.ok_or(Refusal::InvalidField)?.clone()
            };
            let which = contents::Taken {
                kinds,
                values_only: *values_only,
                of,
            };
            let left = contents::take_out(self.things(), &cue, on, &which, patch);
            (left.values, left.light)
        } else {
            let light = if let Edit::Do(Deed::Give { values, .. }) = edit {
                let rows = self.things().with_palettes(values).rows;
                let left = contents::without_replaced_channels(&light, &rows, patch);
                left.map_or(light, Arc::new)
            } else {
                light
            };
            (self.values_after(own, edit, patch)?, light)
        };
        let to = match cue {
            // the other values of the Programmer are not rows yet
            None if !own.rows.is_empty() => return Err(Refusal::InvalidField),
            None => Fields::one("fx", &own.fx)?,
            Some(cue) if cue.light == light => Fields::one("values", &own)?,
            Some(_) => Fields::one("values", &own)?.and("light", &*light)?,
        };
        held.insert(place, (own, light));
        Ok(Some(Edit::Set { of: *of, to }))
    }

    /// The Programmer or the cue that `of` names.
    fn with_own_values(&self, of: Named) -> Result<Ref, Refusal> {
        let Id::Of(id) = of.id else {
            return Err(Refusal::InvalidField);
        };
        let place = Ref::new(of.kind, id);
        if place == Ref::HAND || of.kind == Kind::Cue {
            Ok(place)
        } else {
            Err(Refusal::InvalidField)
        }
    }

    fn values_after(&self, mut own: Values, edit: &Edit, patch: &Patch) -> Result<Values, Refusal> {
        let places = Places::of(patch);
        let inside = |of| places.inside(of);
        if let Edit::Do(Deed::Give { values, .. }) = edit {
            let on = values.rows.iter().map(|row| &row.on);
            let mut on = on.chain(values.fx.iter().map(|row| &row.on));
            on.try_for_each(|on| rig::choices::check(on, patch))?;
            let stored = |id| Some(self.things().fx(id)?.fx.clone());
            own.put(values.clone(), &inside, patch.controls().parts(), &stored);
        } else if let Edit::Do(Deed::TakeFxOut { on, .. }) = edit {
            own.take_fx_out(on, &inside);
        }
        Ok(own)
    }
}

/// `cue` with no value of a head where a group of `new` gives one: a head has priority over its group, so the older
/// value would hide the new one.
fn without_groups(cue: Cue, new: &Cue, patch: &Patch) -> Result<Cue, Refusal> {
    let groups = Cue::default().with_groups(new.groups().to_vec());
    let given = patch.cue_values(&groups)?;
    let mut entries = Vec::new();
    for entry in cue.as_slice() {
        for light in entry.light..entry.light.saturating_add(entry.count) {
            let new = given.get(&light).copied().unwrap_or_default();
            let left = Property::ALL
                .into_iter()
                .filter(|of| !patch.gives(&new, *of));
            let values = left.fold(CueValues::default(), |values, of| {
                values.with_held(&entry.values.only(of), ControlSet::NONE)
            });
            if values != CueValues::default() {
                entries.push(CueEntry {
                    light,
                    count: 1,
                    values,
                });
            }
        }
    }
    Ok(cue.with_entries(entries))
}
