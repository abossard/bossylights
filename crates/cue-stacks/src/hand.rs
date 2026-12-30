//! The deeds that change the values of the Programmer and of a cue: each one becomes an edit with all of the new
//! values.

use crate::{ProgrammerFx, RowFx, Show};
use alloc::collections::BTreeMap;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{LightNumber, Refusal};
use rig::{Patch, Places};
use show::{Deed, Edit, Fields, FxRow, Id, Kind, Named, Ref, Values, Which};

impl Show {
    pub fn has_programmer_fx(&self) -> bool {
        self.things().hand().is_some_and(|own| !own.fx.is_empty())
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

    /// This show with the FX `fx` in the programmer, and no other.
    #[must_use]
    pub fn with_fx_in_programmer(&self, fx: Vec<FxRow>) -> Self {
        let mut own = self.things().hand().cloned().unwrap_or_default();
        own.fx = fx;
        Self {
            things: Arc::new(self.things().with_hand(own)),
            ..self.clone()
        }
    }

    /// This show with no FX in the programmer.
    #[must_use]
    pub fn without_programmer_fx(&self) -> Self {
        self.with_fx_in_programmer(Vec::new())
    }

    /// The edit that `edit` stands for, when it gives values or takes FX out. `held` has the values after the
    /// deeds before it.
    pub(crate) fn with_values_of(
        &self,
        edit: &Edit,
        patch: &Patch,
        held: &mut BTreeMap<Ref, Values>,
    ) -> Result<Option<Edit>, Refusal> {
        let (Edit::Do(Deed::Give { to: of, .. }) | Edit::Do(Deed::TakeFxOut { from: of, .. })) =
            edit
        else {
            return Ok(None);
        };
        let place = self.with_own_values(*of)?;
        let own = match held.remove(&place) {
            Some(own) => own,
            None if place == Ref::HAND => self.things().hand().cloned().unwrap_or_default(),
            None => {
                let cue = self.things().cue(place.id).ok_or(Refusal::NotInShow)?;
                cue.values.clone()
            }
        };
        let own = self.values_after(own, edit, patch)?;
        let to = if place == Ref::HAND {
            // the other values of the Programmer are not rows yet
            if !own.rows.is_empty() {
                return Err(Refusal::InvalidField);
            }
            Fields::one("fx", &own.fx)?
        } else {
            Fields::one("values", &own)?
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
