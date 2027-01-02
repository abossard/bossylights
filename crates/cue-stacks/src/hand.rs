//! The deeds that change the values of the Programmer and of a cue: each one becomes an edit with all of the new
//! values.

use crate::{ProgrammerFx, RowFx, Show};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use engine_core::{Cue, LightNumber, LightRun, Lights, Property, Real, Refusal, Target};
use rig::choices::first_of;
use rig::contents;
use rig::{GroupValue, Lowered, Patch, Places};
use show::{Deed, Edit, Fields, FxRow, Id, Kind, Named, Of, Ref, Row, Values, What, Which};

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
        rig::lower(&self.things().with_palettes(&rows), &Places::of(patch))
    }

    /// `values` of Record with the intensity 100 for each light that an FX of the programmer gives light, when
    /// neither they nor `before`, the cue before in the same cue stack, light it. Another cue stack that lights
    /// it now does not count: alone, the cue would be dark.
    pub fn with_fx_intensity(
        &self,
        mut values: Values,
        before: Option<&Values>,
        patch: &Patch,
    ) -> Values {
        let intensities = |values: &Values| {
            let lights = self.lowered(values.rows.clone(), patch).all;
            lights
                .into_iter()
                .filter_map(|(light, is)| Some((light.index(), is.intensity?)))
        };
        let mut set: BTreeSet<u32> = (before.into_iter().flat_map(intensities))
            .filter(|(_, at)| *at > 0)
            .map(|(light, _)| light)
            .collect();
        set.extend(intensities(&values).map(|(light, _)| light));
        let runs: Vec<LightRun> = (self.lit_by_programmer_fx(patch).into_iter())
            .filter_map(|light| LightRun::new(light, 1, Lights::MOST))
            .collect();
        // a light itself, or the dimmer that the heads share
        let dark: Vec<LightRun> = (patch.partners(&runs, Property::Colour, Property::Intensity))
            .concat()
            .into_iter()
            .filter(|run| !set.contains(&run.first().index()))
            .collect();
        if !dark.is_empty() {
            values.rows.push(Row {
                on: Places::of(patch).of_lights(&dark),
                what: What::Amount {
                    of: Of::Intensity,
                    at: Real::of(u16::MAX, 100).unwrap_or_default(),
                },
                to: None,
            });
        }
        values
    }

    /// What the group of `row` holds while no light of it has the values: the first value of a spread, or each
    /// amount of a palette.
    pub fn group_values(&self, row: &Row, patch: &Patch) -> Vec<GroupValue> {
        let rows = Values {
            rows: vec![row.clone()],
            fx: Vec::new(),
        };
        let rows = self.things().with_palettes(&rows).rows;
        let values = rows.iter().filter_map(|row| first_of(row, patch));
        values.collect()
    }

    /// The values of the cue `below` with the values `light`, as Record gives them, and `rows` on top.
    pub fn over(
        &self,
        below: Option<&show::Cue>,
        (light, rows): (&Cue, Vec<Row>),
        patch: &Patch,
    ) -> Vec<Row> {
        let new = Values {
            rows: contents::recorded(light, rows, patch),
            fx: Vec::new(),
        };
        let mut own = below.map_or_else(Values::default, |below| below.values.clone());
        let places = Places::of(patch);
        let stored = |id| Some(self.things().fx(id)?.fx.clone());
        let inside = |of| places.inside(of);
        own.put(new, &inside, patch.controls().parts(), &stored);
        own.rows
    }

    /// The edit that `edit` stands for, when it gives values or takes values or FX out. `held` has the values
    /// after the deeds before it.
    pub(crate) fn with_values_of(
        &self,
        edit: &Edit,
        patch: &Patch,
        held: &mut BTreeMap<Ref, Values>,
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
        let own = held.remove(&place).unwrap_or_else(|| match cue {
            Some(cue) => cue.values.clone(),
            None => self.things().hand().cloned().unwrap_or_default(),
        });
        let own = if let Edit::Do(Deed::TakeOut {
            on,
            kinds,
            values_only,
            of,
            ..
        }) = edit
        {
            let cue = show::Cue {
                values: own,
                ..cue.ok_or(Refusal::InvalidField)?.clone()
            };
            let which = contents::Taken {
                kinds,
                values_only: *values_only,
                of,
            };
            contents::take_out(self.things(), &cue, on, &which, patch)
        } else {
            let own = if let Edit::Do(Deed::Give { values, .. }) = edit {
                let rows = self.things().with_palettes(values).rows;
                contents::without_replaced_channels(own, &rows, patch)
            } else {
                own
            };
            self.values_after(own, edit, patch)?
        };
        let to = match cue {
            // The other values of the Programmer are not set with rows: only its FX change here. The rows that
            // it has, from Edit cue, a Beam palette or a fan, stay.
            None if matches!(edit, Edit::Do(Deed::Give { values, .. }) if !values.rows.is_empty()) =>
            {
                return Err(Refusal::InvalidField);
            }
            None => Fields::one("fx", &own.fx)?,
            Some(_) => Fields::one("values", &own)?,
        };
        held.insert(place, own);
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
