//! The show as things: each has an id and 1 record, which has the same form in the show, in the show
//! file and in a message. [`Show::after`] makes each edit.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod cue;
mod did;
mod edit;
mod fx;
mod input;
mod merge;
mod output;
mod page;
mod palette;
mod rows;
mod rule;
mod source;
mod stack;
mod values;
mod wrong;

use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
pub use cue::{Advance, Contained, Cue, Next};
pub use did::{Act, Did, Part};
pub use edit::{Deed, Edit, Fields, Id, Named, New};
pub use engine_core::ThingKind as Kind;
use engine_core::{Refusal, StackTiming, Text};
pub use fx::{Draws, Follows, Fx, FxRow, Grid, Layer, Order, Stored, StoredFx, Which};
pub use input::{Input, Port};
pub use merge::{How, trim_list, trim_map};
pub use output::Output;
pub use page::{Cell, Page};
pub use palette::Palette;
pub use rows::{Row, Values, leaves};
pub use rule::Rule;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
pub use source::{Add, Fill, Source};
pub use stack::Stack;
pub use values::{Flash, Is, Of, Place, Turn, ValueKind, What};
pub use wrong::wrong;

/// A thing of the show. The id of a cue stack is its number.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Ref {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: Kind,
    pub id: u32,
    /// A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
    /// part of a group is its place in the order of the grid, from 1. `None`: all of it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub part: Option<u32>,
}

impl Ref {
    /// The values of the Programmer.
    pub const HAND: Self = Self::new(Kind::Hand, 1);

    /// The whole thing.
    pub const fn new(kind: Kind, id: u32) -> Self {
        Self {
            kind,
            id,
            part: None,
        }
    }

    pub fn stack(number: u16) -> Self {
        Self::new(Kind::Stack, number.into())
    }

    pub const fn cue(id: u32) -> Self {
        Self::new(Kind::Cue, id)
    }

    /// Why an edit of it is refused when the show does not have it.
    const fn missing(self) -> Refusal {
        match self.kind {
            Kind::Stack => Refusal::NoSuchStack,
            Kind::Cue
            | Kind::Fixture
            | Kind::Group
            | Kind::Input
            | Kind::Output
            | Kind::Page
            | Kind::Cell
            | Kind::Fx
            | Kind::Palette
            | Kind::Rule
            | Kind::Hand => Refusal::NotInShow,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Record {
    Stack(#[cfg_attr(feature = "ts", ts(inline))] Stack),
    Cue(#[cfg_attr(feature = "ts", ts(inline))] Cue),
    Input(#[cfg_attr(feature = "ts", ts(inline))] Input),
    Output(#[cfg_attr(feature = "ts", ts(inline))] Output),
    Page(#[cfg_attr(feature = "ts", ts(inline))] Page),
    Cell(#[cfg_attr(feature = "ts", ts(inline))] Cell),
    Fx(#[cfg_attr(feature = "ts", ts(inline))] StoredFx),
    Palette(#[cfg_attr(feature = "ts", ts(inline))] Palette),
    Rule(#[cfg_attr(feature = "ts", ts(inline))] Rule),
    /// It is not there when the Programmer is empty.
    Hand(#[cfg_attr(feature = "ts", ts(inline))] Values),
}

impl Record {
    const fn kind(&self) -> Kind {
        match self {
            Self::Stack(_) => Kind::Stack,
            Self::Cue(_) => Kind::Cue,
            Self::Input(_) => Kind::Input,
            Self::Output(_) => Kind::Output,
            Self::Page(_) => Kind::Page,
            Self::Cell(_) => Kind::Cell,
            Self::Fx(_) => Kind::Fx,
            Self::Palette(_) => Kind::Palette,
            Self::Rule(_) => Kind::Rule,
            Self::Hand(_) => Kind::Hand,
        }
    }

    const fn set_auto_name(&mut self, auto: bool) {
        if let Self::Stack(Stack { auto_name, .. }) | Self::Cue(Cue { auto_name, .. }) = self {
            *auto_name = auto;
        }
    }

    fn as_stack(&self) -> Option<&Stack> {
        if let Self::Stack(stack) = self {
            Some(stack)
        } else {
            None
        }
    }

    fn as_cue(&self) -> Option<&Cue> {
        if let Self::Cue(cue) = self {
            Some(cue)
        } else {
            None
        }
    }

    fn as_input(&self) -> Option<&Input> {
        if let Self::Input(input) = self {
            Some(input)
        } else {
            None
        }
    }

    fn as_page(&self) -> Option<&Page> {
        if let Self::Page(page) = self {
            Some(page)
        } else {
            None
        }
    }

    fn as_cell(&self) -> Option<&Cell> {
        if let Self::Cell(cell) = self {
            Some(cell)
        } else {
            None
        }
    }

    fn as_fx(&self) -> Option<&StoredFx> {
        if let Self::Fx(fx) = self {
            Some(fx)
        } else {
            None
        }
    }

    /// The record with `fields`, and with the values of a new one for the others. `InvalidField` for a
    /// field that it does not have, and for a value that does not fit.
    fn read(kind: Kind, fields: Map<String, Value>) -> Result<Self, Refusal> {
        let kind = serde_json::to_value(kind).ok();
        let kind = (kind.as_ref().and_then(Value::as_str)).ok_or(Refusal::InvalidField)?;
        let json = Map::from_iter([(kind.into(), Value::Object(fields))]);
        serde_json::from_value(Value::Object(json)).map_err(|_| Refusal::InvalidField)
    }

    fn fields(&self) -> Result<Map<String, Value>, Refusal> {
        // the name of the kind is around the fields
        let object = |json| {
            if let Value::Object(object) = json {
                Some(object)
            } else {
                None
            }
        };
        let record = serde_json::to_value(self).ok().and_then(object);
        let (_, fields) =
            (record.and_then(|record| record.into_iter().next())).ok_or(Refusal::InvalidField)?;
        object(fields).ok_or(Refusal::InvalidField)
    }

    /// This record with the fields `to`, refused as [`Self::read`].
    fn with(&self, to: Map<String, Value>) -> Result<Self, Refusal> {
        let mut fields = self.fields()?;
        fields.extend(to);
        Self::read(self.kind(), fields)
    }
}

/// A thing with its record, as a message and a line of the show file have it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Thing {
    pub id: u32,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub is: Arc<Record>,
}

/// The things of a show. The show after an edit shares each record that stays the same.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Show {
    things: BTreeMap<Ref, Arc<Record>>,
    /// The ids of the cues of each cue stack, Cue 1 first.
    cues: BTreeMap<u16, Vec<u32>>,
    /// The ids of the rules, the top one first.
    rules: Vec<u32>,
    /// The id of the next new thing of each kind.
    next: BTreeMap<Kind, u32>,
}

impl Default for Show {
    /// A new show has page 1.
    fn default() -> Self {
        let mut show = Self::empty();
        show.add(1, Arc::new(Record::Page(Page::default())));
        show
    }
}

impl Show {
    /// The show before the things of a file go into it. [`Self::check`] refuses it.
    pub const fn empty() -> Self {
        Self {
            things: BTreeMap::new(),
            cues: BTreeMap::new(),
            rules: Vec::new(),
            next: BTreeMap::new(),
        }
    }

    /// Each thing, by kind and id.
    pub fn things(&self) -> impl Iterator<Item = Thing> {
        self.things.iter().map(thing)
    }

    /// The ids of each kind that has an order of its own: the cues of all cue stacks, those of 1 cue
    /// stack side by side, and the rules.
    pub fn order(&self) -> BTreeMap<Kind, Vec<u32>> {
        let cues: Vec<u32> = self.cues.values().flatten().copied().collect();
        let kinds = [(Kind::Cue, cues), (Kind::Rule, self.rules.clone())];
        kinds
            .into_iter()
            .filter(|(_, ids)| !ids.is_empty())
            .collect()
    }

    /// The ids of the cues of each cue stack, Cue 1 first.
    pub const fn cue_lists(&self) -> &BTreeMap<u16, Vec<u32>> {
        &self.cues
    }

    /// A version of a step from the show file: `things`, `cues` as [`Self::cue_lists`] gave them, and the
    /// rules in the order `order`.
    pub fn version(
        things: impl IntoIterator<Item = Thing>,
        cues: BTreeMap<u16, Vec<u32>>,
        order: &BTreeMap<Kind, Vec<u32>>,
    ) -> Self {
        let things = things.into_iter();
        Self {
            things: (things.map(|of| (Ref::new(of.is.kind(), of.id), of.is))).collect(),
            cues,
            rules: order.get(&Kind::Rule).cloned().unwrap_or_default(),
            next: BTreeMap::new(),
        }
    }

    /// The id of the next new thing of each kind whose last thing was removed. For each other kind it comes
    /// after the highest id. So no new thing gets the id of an old one.
    pub fn next_ids(&self) -> BTreeMap<Kind, u32> {
        let mut implied = BTreeMap::new();
        for of in self.things.keys() {
            implied.insert(of.kind, of.id.saturating_add(1));
        }
        let next = self.next.iter().map(|(kind, id)| (*kind, *id));
        next.filter(|(kind, id)| *id > implied.get(kind).copied().unwrap_or(1))
            .collect()
    }

    /// The next new thing of a kind gets no id below the one in `next`.
    pub fn number_from(&mut self, next: &BTreeMap<Kind, u32>) {
        for (kind, id) in next {
            let next = self.next.entry(*kind).or_insert(1);
            *next = (*next).max(*id);
        }
    }

    /// Each cue stack with its number.
    pub fn stacks(&self) -> impl Iterator<Item = (u16, &Stack)> {
        (self.cues.keys()).filter_map(|number| Some((*number, self.stack(*number)?)))
    }

    pub fn stack(&self, number: u16) -> Option<&Stack> {
        self.things.get(&Ref::stack(number))?.as_stack()
    }

    /// The cues of the cue stack `stack` with their ids, Cue 1 first.
    pub fn cues(&self, stack: u16) -> impl Iterator<Item = (u32, &Cue)> {
        let ids = self.cues.get(&stack).into_iter().flatten();
        ids.filter_map(|id| Some((*id, self.cue(*id)?)))
    }

    /// Cue when Go and Back act on the cue stack `stack`: a cue of it waits for Go.
    pub fn timing(&self, stack: u16) -> StackTiming {
        if self.cues(stack).any(|(_, cue)| cue.next == Next::Go) {
            StackTiming::Cue
        } else {
            StackTiming::Chase
        }
    }

    pub fn cue(&self, id: u32) -> Option<&Cue> {
        self.things.get(&Ref::cue(id))?.as_cue()
    }

    /// Each MIDI controller with its id.
    pub fn inputs(&self) -> impl Iterator<Item = (u32, &Input)> {
        self.of_kind(Kind::Input)
            .filter_map(|(id, is)| Some((id, is.as_input()?)))
    }

    /// Each stored FX with its id.
    pub fn stored_fx(&self) -> impl Iterator<Item = (u32, &StoredFx)> {
        self.of_kind(Kind::Fx)
            .filter_map(|(id, is)| Some((id, is.as_fx()?)))
    }

    pub fn fx(&self, id: u32) -> Option<&StoredFx> {
        self.things.get(&Ref::new(Kind::Fx, id))?.as_fx()
    }

    pub fn palette(&self, id: u32) -> Option<&Palette> {
        if let Record::Palette(palette) = &**self.things.get(&Ref::new(Kind::Palette, id))? {
            Some(palette)
        } else {
            None
        }
    }

    /// The first palette that has these values, in any order.
    fn palette_with(&self, values: &[What]) -> Option<&Palette> {
        let palettes = self.things.values().filter_map(|is| match &**is {
            Record::Palette(palette) => Some(palette),
            _ => None,
        });
        let mut palettes = palettes.filter(|palette| palette.values.len() == values.len());
        palettes.find(|palette| values.iter().all(|value| palette.values.contains(value)))
    }

    /// Each rule with its id, the top one first.
    pub fn rules(&self) -> impl Iterator<Item = (u32, &Rule)> + Clone {
        let rule = |id: &u32| {
            if let Record::Rule(rule) = &**self.things.get(&Ref::new(Kind::Rule, *id))? {
                Some((*id, rule))
            } else {
                None
            }
        };
        self.rules.iter().filter_map(rule)
    }

    /// `values` with the values of each palette in the place of its row.
    pub fn with_palettes(&self, values: &Values) -> Values {
        let of_row = |row: &Row| {
            let What::Palette(id) = row.what else {
                return [row.clone()].into();
            };
            let palette = self.palette(id).map(|palette| &*palette.values);
            let values = palette.unwrap_or_default().iter();
            let rows = values.map(|what| Row {
                on: row.on.clone(),
                what: what.clone(),
                to: None,
            });
            rows.collect::<Vec<_>>()
        };
        Values {
            rows: values.rows.iter().flat_map(of_row).collect(),
            fx: values.fx.clone(),
        }
    }

    /// The values of the Programmer. `None` when it is empty.
    pub fn hand(&self) -> Option<&Values> {
        if let Record::Hand(values) = &**self.things.get(&Ref::HAND)? {
            Some(values)
        } else {
            None
        }
    }

    pub fn has_programmer_fx(&self) -> bool {
        self.hand().is_some_and(|own| !own.fx.is_empty())
    }

    /// This show with `values` in the Programmer.
    #[must_use]
    pub fn with_hand(&self, values: Values) -> Self {
        let mut next = self.clone();
        if values.is_empty() {
            next.things.remove(&Ref::HAND);
        } else {
            next.things
                .insert(Ref::HAND, Arc::new(Record::Hand(values)));
        }
        next
    }

    fn of_kind(&self, kind: Kind) -> impl Iterator<Item = (u32, &Record)> {
        let ids = Ref::new(kind, 0)..=Ref {
            part: Some(u32::MAX),
            ..Ref::new(kind, u32::MAX)
        };
        self.things.range(ids).map(|(of, is)| (of.id, &**is))
    }

    fn list(&mut self, stack: u16) -> &mut Vec<u32> {
        self.cues.entry(stack).or_default()
    }

    /// Adds the thing `is` with the id `id`, a cue at the end of its cue stack. `false` when the show has
    /// one of its kind with this id: then that one stays. [`Self::check`] comes after the last one.
    pub fn add(&mut self, id: u32, is: Arc<Record>) -> bool {
        let of = Ref::new(is.kind(), id);
        if self.things.contains_key(&of) {
            return false;
        }
        match &*is {
            Record::Stack(_) => match u16::try_from(id) {
                Ok(number) => _ = self.list(number),
                Err(_) => return false,
            },
            Record::Cue(cue) => self.list(cue.stack).push(id),
            Record::Rule(_) => self.rules.push(id),
            Record::Input(_)
            | Record::Output(_)
            | Record::Page(_)
            | Record::Cell(_)
            | Record::Fx(_)
            | Record::Palette(_)
            | Record::Hand(_) => {}
        }
        let next = self.next.entry(of.kind).or_insert(1);
        *next = (*next).max(id.saturating_add(1));
        self.things.insert(of, is);
        true
    }

    /// Puts the things of each kind into the order `order`. A thing that is not in it stays behind the
    /// others.
    pub fn sort(&mut self, order: &BTreeMap<Kind, Vec<u32>>) {
        let places = |kind| -> BTreeMap<u32, usize> {
            let ids = order.get(&kind).into_iter().flatten();
            ids.copied().zip(0..).collect()
        };
        let sort = |list: &mut Vec<u32>, places: &BTreeMap<u32, usize>| {
            list.sort_by_key(|id| places.get(id).copied().unwrap_or(usize::MAX));
        };
        let cues = places(Kind::Cue);
        for list in self.cues.values_mut() {
            sort(list, &cues);
        }
        sort(&mut self.rules, &places(Kind::Rule));
    }

    /// This show with the values of each cue and of the Programmer as `change` gives them.
    #[must_use]
    pub fn with_values(&self, change: impl Fn(&Values) -> Values) -> Self {
        let hand = self.hand().map(&change).unwrap_or_default();
        let mut next = self.with_hand(hand);
        for is in next.things.values_mut() {
            if let Record::Cue(cue) = &**is
                && !cue.values.is_empty()
            {
                let values = change(&cue.values);
                if values != cue.values {
                    let cue = cue.clone();
                    *is = Arc::new(Record::Cue(Cue { values, ..cue }));
                }
            }
        }
        next
    }

    /// This show, where the cue or the cue stack `of` has the automatic name `name`.
    #[must_use]
    pub fn with_auto_name(mut self, of: Ref, name: Text) -> Self {
        if let Some(is) = self.things.get_mut(&of) {
            let mut named = Record::clone(is);
            if let Record::Stack(Stack { name: was, .. }) | Record::Cue(Cue { name: was, .. }) =
                &mut named
                && *was != name
            {
                *was = name;
                *is = Arc::new(named);
            }
        }
        self
    }

    /// This show, whose new things get the ids that come next in `live`.
    #[must_use]
    pub fn numbered_on(&self, live: &Self) -> Self {
        Self {
            next: live.next.clone(),
            ..self.clone()
        }
    }

    /// The things that are new or other than in `was`, and those that only `was` has.
    pub fn changed_from(&self, was: &Self) -> (Vec<Thing>, Vec<Ref>) {
        // `==` of an `Arc` compares the pointers first
        let changed = (self.things.iter()).filter(|(of, is)| was.things.get(of) != Some(is));
        let gone = was.things.keys().filter(|of| !self.things.contains_key(of));
        (changed.map(thing).collect(), gone.copied().collect())
    }
}

fn thing((of, is): (&Ref, &Arc<Record>)) -> Thing {
    Thing {
        id: of.id,
        is: Arc::clone(is),
    }
}
