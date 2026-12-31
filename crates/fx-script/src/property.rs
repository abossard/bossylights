// Code in this file comes from Q Light Controller Plus, engine/src/rgbscriptv4.cpp.
// Copyright (c) Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Copyright (c) 2026 Andre Bossard.

//! One property text of a script, for example
//! `name:presetSize|type:float|display:Size %|values:1,100|write:setSize|read:getSize`.
//! This follows `RGBScript::loadProperties` of the fork, `engine/src/rgbscriptv4.cpp:617-739`.
//! A calculation: no engine, no state.

use crate::{Kind, Need, Property};

/// A property and the names of the 2 methods of the script that write and read its value.
pub(crate) struct Declared {
    pub property: Property,
    pub write: String,
    pub read: String,
}

/// The property that a text declares. A text with no name or with no known type declares
/// no property. The key `needs` is from the desk: `needs:spin`, `needs:mode=Ring,Bars` and 2 of them
/// with `&` between them.
pub(crate) fn declared(text: &str) -> Option<Declared> {
    let (mut name, mut display, mut write, mut read) =
        (String::new(), String::new(), String::new(), String::new());
    let mut kind = "";
    let mut list = Vec::new();
    let mut range = (0, 0);
    let mut float = None;
    let mut needs = Vec::new();
    for part in text.split('|') {
        let mut halves = part.split(':');
        // The fork takes the text between the first and the second colon as the value.
        let (Some(key), Some(value)) = (halves.next(), halves.next()) else {
            continue;
        };
        match simplified(key).as_str() {
            "name" => name = value.to_owned(),
            "type" if matches!(value, "list" | "float" | "range" | "string") => kind = value,
            "display" => display = simplified(value),
            "values" => {
                let values: Vec<&str> = value.split(',').collect();
                match (kind, values.as_slice()) {
                    ("list", _) => list = values.iter().map(|&value| value.to_owned()).collect(),
                    ("range", [min, max, ..]) => range = (whole(min), whole(max)),
                    ("float", [min, max]) => float = bounds(min, max).or(float),
                    _ => {}
                }
            }
            "write" => write = simplified(value),
            "read" => read = simplified(value),
            "needs" => needs = value.split('&').map(need).collect(),
            _ => {}
        }
    }
    let kind = match kind {
        "list" => Kind::List(list),
        "range" => Kind::Range {
            min: range.0,
            max: range.1,
        },
        "float" => Kind::Float { limits: float },
        "string" => Kind::Text,
        _ => return None,
    };
    if name.is_empty() {
        return None;
    }
    Some(Declared {
        property: Property {
            name,
            display,
            kind,
            value: String::new(),
            needs,
        },
        write,
        read,
    })
}

/// 1 part of `needs`: the name of the other setting, and after `=` the values that it can have.
fn need(text: &str) -> Need {
    let (name, values) = text
        .split_once('=')
        .map_or((text, None), |(name, values)| (name, Some(values)));
    Need {
        name: simplified(name),
        values: values
            .map(|values| values.split(',').map(simplified).collect())
            .unwrap_or_default(),
    }
}

/// `QString::simplified`: no space at the ends, and 1 space between 2 words.
fn simplified(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `QString::toInt`: 0 for a text that is not a whole number.
fn whole(text: &str) -> i32 {
    text.trim().parse().unwrap_or(0)
}

/// The limits of a float property: 2 finite numbers, the first below the second.
fn bounds(min: &str, max: &str) -> Option<(f64, f64)> {
    let (min, max): (f64, f64) = (min.trim().parse().ok()?, max.trim().parse().ok()?);
    (min.is_finite() && max.is_finite() && min < max).then_some((min, max))
}
