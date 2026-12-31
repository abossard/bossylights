use crate::{Kind, Record};
use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::{NamedStack, Text, Unopened};
use serde_json::{Map, Value};

type Fields = Map<String, Value>;

/// The first of `things`, as a show file has them, that has a wrong field, or that is a cue of a cue
/// stack that is not there. `None` when the fault of the file is not in 1 field of a thing.
pub fn wrong(things: &[Value]) -> Option<Unopened> {
    let rows = || things.iter().filter_map(row);
    let stacks: BTreeMap<u32, &Fields> = rows()
        .filter(|(_, kind, _)| *kind == Kind::Stack)
        .map(|(id, _, fields)| (id, fields))
        .collect();
    rows().find_map(|(id, kind, fields)| {
        let stack = match kind {
            Kind::Stack
            | Kind::Fixture
            | Kind::Group
            | Kind::Input
            | Kind::Output
            | Kind::Page
            | Kind::Cell
            | Kind::Fx
            | Kind::Palette
            | Kind::Rule
            | Kind::Hand => None,
            Kind::Cue => fields.get("stack").and_then(number).and_then(|id| {
                let name = name(stacks.get(&id)?);
                Some(NamedStack { id, name })
            }),
        };
        let alone = kind == Kind::Cue && stack.is_none();
        let field = wrong_field(kind, fields).or_else(|| alone.then_some("stack"))?;
        Some(Unopened::Thing {
            kind,
            id,
            name: name(fields),
            stack,
            field: Text::cut(field),
        })
    })
}

/// The id, the kind and the fields of a thing.
fn row(thing: &Value) -> Option<(u32, Kind, &Fields)> {
    let id = number(thing.get("id")?)?;
    let (kind, fields) = thing.get("is")?.as_object()?.iter().next()?;
    let kind = serde_json::from_value(kind.as_str().into()).ok()?;
    Some((id, kind, fields.as_object()?))
}

fn number(value: &Value) -> Option<u32> {
    value.as_u64()?.try_into().ok()
}

fn name(fields: &Fields) -> Text {
    let name = fields.get("name").and_then(Value::as_str);
    name.map(Text::cut).unwrap_or_default()
}

/// The first field that a record does not take when all its other fields are correct.
fn wrong_field(kind: Kind, fields: &Fields) -> Option<&str> {
    let correct = match kind {
        Kind::Stack | Kind::Input | Kind::Output | Kind::Page | Kind::Hand => Fields::new(),
        // the only fields that a record must have
        Kind::Cue => Fields::from_iter([("stack".into(), 1.into())]),
        Kind::Cell => {
            let cell = Value::from_iter([1, 1]);
            Fields::from_iter([("page".into(), 1.into()), ("cell".into(), cell)])
        }
        Kind::Fx => {
            let fx = [
                ("layers", Value::Array(Vec::new())),
                ("drives", Value::Array(Vec::new())),
                ("white", "Rgb".into()),
            ];
            Fields::from_iter([("fx".into(), Value::from_iter(fx))])
        }
        Kind::Palette => Fields::from_iter([("values".into(), Value::Array(Vec::new()))]),
        Kind::Rule => {
            let place = [("path", Value::Array(Vec::new())), ("at", 0.into())];
            Fields::from_iter([("place".into(), Value::from_iter(place))])
        }
        // the show has no record of it yet
        Kind::Fixture | Kind::Group => return None,
    };
    let is_wrong = |(field, value): &(&String, &Value)| {
        let mut record = correct.clone();
        record.insert((*field).clone(), (*value).clone());
        Record::read(kind, record).is_err()
    };
    let (field, _) = fields.iter().find(is_wrong)?;
    Some(field)
}
