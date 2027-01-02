use crate::{
    Add, Fill, Fx, Input, Kind, Next, Of, Page, Record, Ref, Row, Rule, Show, ValueKind, Values,
    What, Which,
};
use alloc::borrow::ToOwned;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{Panel, Real, Refusal, Text, same_name};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The fields that an edit changes, each with its new value. `{"New": 1}` in the place of an id is the
/// thing that the `Put` with this number made in the same change.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(
    feature = "ts",
    derive(ts_rs::TS),
    ts(type = "Record<string, unknown>")
)]
pub struct Fields(Map<String, Value>);

impl Fields {
    pub fn one(name: &str, value: impl Serialize) -> Result<Self, Refusal> {
        Self::default().and(name, value)
    }

    pub fn and(mut self, name: &str, value: impl Serialize) -> Result<Self, Refusal> {
        let value = serde_json::to_value(value).map_err(|_| Refusal::InvalidField)?;
        self.0.insert(name.into(), value);
        Ok(self)
    }

    /// The field `name`. `None` when these do not have it as a `T`.
    pub fn get<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        T::deserialize(self.0.get(name)?).ok()
    }

    /// Whether these are at most the field `name`.
    pub fn are_only(&self, name: &str) -> bool {
        self.0.keys().all(|field| field == name)
    }
}

/// A thing of the show, or the one that the `Put` with this number made in the same change.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Id {
    Of(u32),
    New {
        #[serde(rename = "New")]
        new: u32,
    },
}

/// A [`Ref`] in an edit.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Named {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub kind: Kind,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub id: Id,
}

impl From<Ref> for Named {
    fn from(Ref { kind, id, .. }: Ref) -> Self {
        Self {
            kind,
            id: Id::Of(id),
        }
    }
}

/// A new thing, with the fields that are other than those of a new one.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum New {
    Stack(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    Cue(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    Input(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    Output(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    Page(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    /// With no `cell` it goes on the first free place of its page, and with no `page` of all pages.
    Cell(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    /// It must have the field `fx`.
    Fx(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    Palette(#[cfg_attr(feature = "ts", ts(inline))] Fields),
    /// It must have the field `place`. It goes above each rule that has more bars, or that has the same
    /// bars and says no more.
    Rule(#[cfg_attr(feature = "ts", ts(inline))] Fields),
}

/// What an edit does beside its fields.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::large_enum_variant,
    reason = "it is made 1 time for each edit of a client"
)]
pub enum Deed {
    /// A copy of a cue or of a rule, directly after it.
    Copy(#[cfg_attr(feature = "ts", ts(inline))] Named),
    /// The crate that knows the fixtures makes edits of the next 2 before [`Show::after`].
    Add(#[cfg_attr(feature = "ts", ts(inline))] Add),
    Fill(#[cfg_attr(feature = "ts", ts(inline))] Fill),
    /// Patches a pixel panel for the output `on`: it goes to the first universes that no fixture and no
    /// other output uses, and the output sends these universes and no others. An output that has 1 pixel
    /// panel already: this panel gets the size and the colours, and the output sends its universes of
    /// then. The crate that knows the fixtures makes an edit of it before [`Show::after`].
    Panel {
        #[cfg_attr(feature = "ts", ts(inline))]
        on: Named,
        #[cfg_attr(feature = "ts", ts(type = "string"))]
        name: Text,
        panel: Panel,
    },
    /// Puts `values` over those of a cue or of the Programmer.
    Give {
        #[cfg_attr(feature = "ts", ts(inline))]
        to: Named,
        values: Values,
    },
    /// Takes the FX at the places `on` out of a cue or of the Programmer. No place is all of them.
    TakeFxOut {
        #[cfg_attr(feature = "ts", ts(inline))]
        from: Named,
        #[cfg_attr(feature = "ts", ts(inline))]
        on: Vec<Ref>,
    },
    /// Takes the values and the FX of `kinds` at the places `on` out of a cue. No place is all of them, and
    /// no kind is all of them. With `values_only` each FX stays. With `of` only the values that set one of
    /// these go, and each FX stays.
    TakeOut {
        #[cfg_attr(feature = "ts", ts(inline))]
        from: Named,
        #[cfg_attr(feature = "ts", ts(inline))]
        on: Vec<Ref>,
        #[cfg_attr(feature = "ts", ts(inline))]
        kinds: Vec<ValueKind>,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(as = "Option<bool>", optional))]
        values_only: bool,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(as = "Option<Vec<Of>>", optional, inline))]
        of: Vec<Of>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[expect(
    clippy::large_enum_variant,
    reason = "it is made 1 time for each edit of a client"
)]
pub enum Edit {
    /// A cue goes to the end of its cue stack.
    Put {
        new: u32,
        #[cfg_attr(feature = "ts", ts(inline))]
        is: New,
    },
    Set {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Named,
        #[cfg_attr(feature = "ts", ts(inline))]
        to: Fields,
    },
    /// The client made the change from these values. It is refused with `Stale` when one is other now, so
    /// that it takes no value away that somebody stored in the meantime.
    Saw {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Named,
        #[cfg_attr(feature = "ts", ts(inline))]
        is: Fields,
    },
    /// A cue stack takes its cues and its cells with it, and a page its cells. A cue that uses the stored FX
    /// keeps its values.
    Remove(#[cfg_attr(feature = "ts", ts(inline))] Named),
    /// The cue `of` goes before the cue `before` of the same cue stack, or to its end. The same for a rule
    /// in the list of the rules.
    Order {
        #[cfg_attr(feature = "ts", ts(inline))]
        of: Named,
        #[cfg_attr(feature = "ts", ts(inline))]
        before: Option<Named>,
    },
    Do(#[cfg_attr(feature = "ts", ts(inline))] Deed),
}

/// The things that a change made so far, by the number of their `Put`.
struct News(BTreeMap<u32, Ref>);

impl News {
    fn find(&self, Named { kind, id }: Named) -> Result<Ref, Refusal> {
        match id {
            Id::Of(id) => Ok(Ref::new(kind, id)),
            Id::New { new } => (self.0.get(&new).copied())
                .filter(|of| of.kind == kind)
                .ok_or(Refusal::NotInShow),
        }
    }

    /// `fields` with the id in the place of each `{"New": 1}`, also in a list: of a page in the field
    /// `page`, else of a cue stack.
    fn fill(&self, Fields(fields): &Fields) -> Result<Map<String, Value>, Refusal> {
        let new_in = |value: &Value| u32::try_from(value.get("New")?.as_u64()?).ok();
        let fill = |name: &str, value: &Value| -> Result<Value, Refusal> {
            let Some(new) = new_in(value) else {
                return Ok(value.clone());
            };
            let kind = if name == "page" {
                Kind::Page
            } else {
                Kind::Stack
            };
            let id = Id::New { new };
            Ok(self.find(Named { kind, id })?.id.into())
        };
        let filled = fields.iter().map(|(name, value)| {
            let value = if let Value::Array(list) = value {
                let list: Result<Vec<Value>, Refusal> =
                    list.iter().map(|value| fill(name, value)).collect();
                Value::Array(list?)
            } else {
                fill(name, value)?
            };
            Ok((name.clone(), value))
        });
        filled.collect()
    }
}

impl Show {
    /// The show after all of `edits`, and the things that they made. When one is refused, all are. A new
    /// cue stack with no Fade out gets `fade_out`.
    pub fn after(&self, edits: &[Edit], fade_out: Real) -> Result<(Self, Vec<Ref>), Refusal> {
        let mut next = self.clone();
        let mut news = News(BTreeMap::new());
        let mut made = Vec::new();
        for edit in edits {
            match edit {
                Edit::Put { new, is } => {
                    let (kind, fields) = match is {
                        New::Stack(fields) => (Kind::Stack, fields),
                        New::Cue(fields) => (Kind::Cue, fields),
                        New::Input(fields) => (Kind::Input, fields),
                        New::Output(fields) => (Kind::Output, fields),
                        New::Page(fields) => (Kind::Page, fields),
                        New::Cell(fields) => (Kind::Cell, fields),
                        New::Fx(fields) => (Kind::Fx, fields),
                        New::Palette(fields) => (Kind::Palette, fields),
                        New::Rule(fields) => (Kind::Rule, fields),
                    };
                    let of = next.put(kind, news.fill(fields)?, fade_out)?;
                    news.0.insert(*new, of);
                    made.push(of);
                }
                Edit::Set { of, to } => next.set(news.find(*of)?, news.fill(to)?)?,
                Edit::Saw { of, is } => next.saw(news.find(*of)?, news.fill(is)?)?,
                Edit::Remove(of) => next.remove(news.find(*of)?)?,
                Edit::Order { of, before } => {
                    let before = before.map(|before| news.find(before)).transpose()?;
                    next.put_before(news.find(*of)?, before)?;
                }
                Edit::Do(Deed::Copy(of)) => made.push(next.copy(news.find(*of)?)?),
                Edit::Do(
                    Deed::Add(_)
                    | Deed::Fill(_)
                    | Deed::Panel { .. }
                    | Deed::Give { .. }
                    | Deed::TakeFxOut { .. }
                    | Deed::TakeOut { .. },
                ) => return Err(Refusal::InvalidField),
            }
        }
        next.check(self)?;
        Ok((next, made))
    }

    fn put(
        &mut self,
        kind: Kind,
        mut fields: Map<String, Value>,
        fade_out: Real,
    ) -> Result<Ref, Refusal> {
        if kind == Kind::Cell && !fields.contains_key("cell") {
            let page = fields.get("page").and_then(Value::as_u64);
            let page: Option<u32> = page.and_then(|page| page.try_into().ok());
            if page.is_some_and(|page| self.page(page).is_none()) {
                return Err(Refusal::OutsideGrid);
            }
            let (page, cell) = self.free_place(page).ok_or(Refusal::CellTaken)?;
            let Fields(place) = Fields::one("page", page)?.and("cell", cell)?;
            fields.extend(place);
        }
        if kind == Kind::Output && !fields.contains_key("number") {
            let number = self.free_output().ok_or(Refusal::NoSuchOutput)?;
            let Fields(number) = Fields::one("number", number)?;
            fields.extend(number);
        }
        let (fades, goes_on) = (fields.contains_key("fade_out"), fields.contains_key("next"));
        let mut is = Record::read(kind, fields)?;
        let of = self.new_ref(kind)?;
        if let Record::Stack(stack) = &mut is {
            if !fades {
                stack.fade_out = fade_out;
            }
            stack.name = stack.name.trimmed();
            if stack.name.as_str().is_empty() {
                stack.name = self.free_name()?;
            }
        }
        if let Record::Input(input) = &mut is {
            input.name = self.name_of(input);
        }
        if let Record::Output(output) = &mut is {
            output.name = self.output_name(output);
        }
        if let Record::Fx(fx) = &mut is {
            fx.name = self.fx_name(fx.name)?;
        }
        if let Record::Palette(palette) = &mut is {
            palette.name = palette.name.given(Refusal::InvalidField)?;
            if let Some(palette) = self.palette_with(&palette.values) {
                return Err(Refusal::AlreadyStored { palette });
            }
        }
        if let Record::Cue(cue) = &mut is
            && !goes_on
        {
            let last = self.cues(cue.stack).last();
            cue.next = last.map_or(Next::Go, |(_, last)| last.next);
        }
        let place = if let Record::Rule(rule) = &is {
            let places = self.rules().map(|(_, rule)| &rule.place);
            Some(rules::place_for(places, &rule.place))
        } else {
            None
        };
        self.add(of.id, Arc::new(is));
        if let Some(place) = place {
            let last = self.rules.pop();
            self.rules.splice(place..place, last);
        }
        self.name_page(of)?;
        Ok(of)
    }

    /// The name of a new cue stack with no name: "Cue stack n", with n after the highest one with which a
    /// name starts (A 152), so "Cue stack 3" comes after "Cue stack 2 half". An id never comes back, but
    /// after Undo of a new cue stack the next one has its name again. A number over 32 bits does not
    /// count, so the name can be taken, and then the next n is free.
    fn free_name(&self) -> Result<Text, Refusal> {
        let number = |name: &Text| {
            let rest = name.as_str().strip_prefix("Cue stack ")?;
            let digits = rest.split(|next: char| !next.is_ascii_digit()).next()?;
            digits.parse::<u32>().ok()
        };
        let last = (self.stacks()).filter_map(|(_, stack)| number(&stack.name));
        (u64::from(last.max().unwrap_or(0)) + 1..)
            .map_while(|n| Text::new(&alloc::format!("Cue stack {n}")))
            .find(|name| {
                (self.stacks()).all(|(_, stack)| !same_name(stack.name.as_str(), name.as_str()))
            })
            .ok_or(Refusal::InvalidStackName)
    }

    /// The name of the new controller `new`. With none it is the name of its profile, with the first
    /// number from 2 on that makes it other than the names of the show.
    fn name_of(&self, new: &Input) -> Text {
        let name = new.name.trimmed();
        if !name.as_str().is_empty() {
            return name;
        }
        self.controller_name(new.profile, &[])
    }

    /// `base`, or `base` with the first number from 2 on that makes it other than the names of the
    /// controllers of the show and of `taken`.
    #[must_use]
    pub fn controller_name(&self, base: Text, taken: &[Text]) -> Text {
        let is_free = |name: &Text| {
            !taken.contains(name) && self.inputs().all(|(_, input)| input.name != *name)
        };
        let numbers = 2..=self.inputs().count() + taken.len() + 1;
        let numbered = numbers.map(|n| Text::cut(&alloc::format!("{} {n}", base.as_str())));
        (core::iter::once(base).chain(numbered))
            .find(is_free)
            .unwrap_or(base)
    }

    /// The name of a new stored FX. With none it is "FX n", with the first n that is free.
    fn fx_name(&self, name: Text) -> Result<Text, Refusal> {
        let name = name.trimmed();
        if !name.as_str().is_empty() {
            return Ok(name);
        }
        (1_u32..)
            .map_while(|n| Text::new(&alloc::format!("FX {n}")))
            .find(|name| self.stored_fx().all(|(_, fx)| fx.name != *name))
            .ok_or(Refusal::InvalidField)
    }

    fn saw(&self, of: Ref, is: Map<String, Value>) -> Result<(), Refusal> {
        let now = self.things.get(&of).ok_or(of.missing())?;
        if now.with(is)? == **now {
            Ok(())
        } else {
            Err(Refusal::Stale)
        }
    }

    fn set(&mut self, of: Ref, to: Map<String, Value>) -> Result<(), Refusal> {
        if of == Ref::HAND {
            let was = Record::Hand(self.hand().cloned().unwrap_or_default());
            if let Record::Hand(values) = was.with(to)? {
                *self = self.with_hand(values);
            }
            return Ok(());
        }
        let was = Arc::clone(self.things.get(&of).ok_or(of.missing())?);
        let is_typed = to.contains_key("name") && !to.contains_key("auto_name");
        let mut is = was.with(to)?;
        if is_typed {
            is.set_auto_name(false);
        }
        match (&*was, &mut is) {
            (Record::Stack(was), Record::Stack(is)) if was.name != is.name => {
                is.name = is.name.given(Refusal::InvalidStackName)?;
            }
            (Record::Input(_), Record::Input(is)) => {
                is.name = is.name.given(Refusal::InvalidField)?
            }
            (Record::Output(_), Record::Output(is)) => {
                is.name = is.name.given(Refusal::InvalidField)?;
            }
            (Record::Fx(_), Record::Fx(is)) => is.name = is.name.given(Refusal::InvalidField)?,
            (Record::Palette(_), Record::Palette(is)) => {
                is.name = is.name.given(Refusal::InvalidField)?;
            }
            (Record::Cue(was), Record::Cue(is)) if was.stack != is.stack => {
                self.list(was.stack).retain(|cue| *cue != of.id);
                self.list(is.stack).push(of.id);
            }
            _ => {}
        }
        if is != *was {
            self.things.insert(of, Arc::new(is));
            self.name_page(of)?;
        }
        Ok(())
    }

    /// The page `of` has the name of [`Self::page_name`].
    fn name_page(&mut self, of: Ref) -> Result<(), Refusal> {
        if let Some(page) = self.page(of.id).filter(|_| of.kind == Kind::Page).copied() {
            let name = self.page_name(of.id, page.name)?;
            let page = Record::Page(Page { name, ..page });
            self.things.insert(of, Arc::new(page));
        }
        Ok(())
    }

    fn remove(&mut self, of: Ref) -> Result<(), Refusal> {
        let gone = self.things.remove(&of).ok_or(of.missing())?;
        match &*gone {
            Record::Input(_) | Record::Output(_) | Record::Cell(_) | Record::Hand(_) => {}
            // each cue that uses it keeps its values
            Record::Palette(_) => {
                let mut before = self.clone();
                before.things.insert(of, Arc::clone(&gone));
                *self = self.with_values(|values| {
                    let of_this = |row: &Row| row.what == What::Palette(of.id);
                    let each = values.rows.iter().flat_map(|row| {
                        let alone = Values {
                            rows: [row.clone()].into(),
                            fx: Vec::new(),
                        };
                        if of_this(row) {
                            before.with_palettes(&alone)
                        } else {
                            alone
                        }
                        .rows
                    });
                    Values {
                        rows: each.collect(),
                        fx: values.fx.clone(),
                    }
                });
            }
            Record::Page(_) => self.drop_cells(),
            Record::Fx(stored) => self.keep_fx(of.id, &stored.fx),
            Record::Cue(cue) => self.list(cue.stack).retain(|cue| *cue != of.id),
            Record::Rule(_) => self.rules.retain(|rule| *rule != of.id),
            Record::Stack(_) => {
                let number = u16::try_from(of.id).unwrap_or(u16::MAX);
                for cue in self.cues.remove(&number).unwrap_or_default() {
                    self.things.remove(&Ref::cue(cue));
                }
                self.drop_cells();
                self.drop_from_rules();
            }
        }
        Ok(())
    }

    /// Each cue that uses the stored FX `id`, which is gone, gets its values `fx`.
    fn keep_fx(&mut self, id: u32, fx: &Fx) {
        *self = self.with_values(|values| {
            let mut values = values.clone();
            for row in &mut values.fx {
                if row.fx == Which::Stored(id) {
                    row.fx = Which::Own(fx.clone());
                }
            }
            values
        });
    }

    /// The rules select only from the cue stacks that are there.
    pub(crate) fn drop_from_rules(&mut self) {
        let is_there = |stack: &u16| self.stack(*stack).is_some();
        let changed: Vec<(u32, Rule)> = (self.rules())
            .filter(|(_, rule)| !rule.stacks.iter().all(is_there))
            .map(|(id, rule)| {
                let stacks = rule.stacks.iter().copied().filter(is_there).collect();
                (
                    id,
                    Rule {
                        stacks,
                        ..rule.clone()
                    },
                )
            })
            .collect();
        for (id, rule) in changed {
            let rule = Arc::new(Record::Rule(rule));
            self.things.insert(Ref::new(Kind::Rule, id), rule);
        }
    }

    /// The cue `of` with its record.
    fn cue_of(&self, of: Ref) -> Result<(u16, &Arc<Record>), Refusal> {
        let is = self.things.get(&of).ok_or(of.missing())?;
        let cue = is.as_cue().ok_or(Refusal::InvalidField)?;
        Ok((cue.stack, is))
    }

    /// The list with an order of its own that `of` is in.
    fn list_of(&mut self, of: Ref) -> Result<&mut Vec<u32>, Refusal> {
        if of.kind == Kind::Rule {
            return Ok(&mut self.rules);
        }
        let (stack, _) = self.cue_of(of)?;
        Ok(self.list(stack))
    }

    fn put_before(&mut self, of: Ref, before: Option<Ref>) -> Result<(), Refusal> {
        for of in [Some(of), before].into_iter().flatten() {
            self.things.get(&of).ok_or(of.missing())?;
        }
        if before.is_some_and(|before| before.kind != of.kind) {
            return Err(Refusal::InvalidField);
        }
        let list = self.list_of(of)?;
        list.retain(|cue| *cue != of.id);
        let at = match before {
            Some(before) => list.iter().position(|cue| *cue == before.id),
            None => Some(list.len()),
        };
        list.insert(at.ok_or(Refusal::InvalidField)?, of.id);
        Ok(())
    }

    fn copy(&mut self, of: Ref) -> Result<Ref, Refusal> {
        let mut is = Arc::clone(self.things.get(&of).ok_or(of.missing())?);
        // A new cue does not get the name that the operator typed: its name follows its contents.
        if of.kind == Kind::Cue {
            Arc::make_mut(&mut is).set_auto_name(true);
        }
        self.list_of(of)?;
        let copy = self.new_ref(of.kind)?;
        let list = self.list_of(of)?;
        let at = list.iter().position(|cue| *cue == of.id);
        list.insert(at.map_or(list.len(), |at| at + 1), copy.id);
        self.things.insert(copy, is);
        Ok(copy)
    }

    /// The next id of `kind`. The number of a cue stack is 16 bits long.
    fn new_ref(&mut self, kind: Kind) -> Result<Ref, Refusal> {
        let next = self.next.entry(kind).or_insert(1);
        let of = Ref::new(kind, *next);
        if kind == Kind::Stack && u16::try_from(of.id).is_err() {
            return Err(Refusal::InvalidField);
        }
        *next = next.checked_add(1).ok_or(Refusal::InvalidField)?;
        Ok(of)
    }

    /// Checks the rules of a whole show, which came from the show `was`: each cue stack has a cue and a
    /// name of its own, each cue has a cue stack, and a cue and a rule have only cue stacks of the show. 2 cue
    /// stacks of a file can have 1 name, so only a new name is checked.
    pub fn check(&self, was: &Self) -> Result<(), Refusal> {
        for (&stack, cues) in &self.cues {
            let Some(is) = self.stack(stack) else {
                return Err(Refusal::NoSuchStack);
            };
            if cues.is_empty() {
                return Err(Refusal::LastCue);
            }
            let named = (was.stack(stack)).is_none_or(|was| was.name != is.name);
            let mut others = self.stacks().filter(|(other, _)| *other != stack);
            if named && others.any(|(_, other)| same_name(other.name.as_str(), is.name.as_str())) {
                return Err(Refusal::InvalidStackName);
            }
            for (_, cue) in self.cues(stack) {
                if !cue.fits() {
                    return Err(Refusal::InvalidField);
                }
                let mut contained = cue.contains.iter().map(|each| each.stack);
                if let Some(to) = contained.find(|to| self.stack(*to).is_none()) {
                    return Err(match was.stack(to) {
                        Some(_) => Refusal::StackInUse { stack },
                        None => Refusal::NoSuchStack,
                    });
                }
            }
        }
        for (_, rule) in self.rules() {
            if !rule.is_valid() {
                return Err(Refusal::InvalidField);
            }
            if rule.stacks.iter().any(|stack| self.stack(*stack).is_none()) {
                return Err(Refusal::NoSuchStack);
            }
        }
        let mut ports = BTreeMap::new();
        for (id, input) in self.inputs() {
            let port = input
                .port
                .map(|port| (port.name.as_str().to_owned(), port.id));
            if let Some(input) = port.and_then(|port| ports.insert(port, id)) {
                return Err(Refusal::PortInUse { input });
            }
        }
        let mut numbers = BTreeSet::new();
        if (self.outputs()).any(|(_, output)| !numbers.insert(output.number.slot())) {
            return Err(Refusal::InvalidField);
        }
        self.check_pages(was)
    }
}
