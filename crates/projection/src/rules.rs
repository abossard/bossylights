//! The rules of the view Engine as text (ENGINE-PROJECTION). A wrong line has its number and its
//! reason, and the other lines count.

use alloc::borrow::ToOwned;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::{format, vec::Vec};
use core::str::SplitWhitespace;
use engine_core::record::{Condition, Measure, PartKind};
use serde::Serialize;

/// The rules that count, in the order of their lines, and each wrong line.
pub struct Rules {
    pub(crate) rules: Vec<Rule>,
    pub(crate) views: Vec<View>,
    pub(crate) errors: Vec<RuleError>,
}

/// A line of the rules that does not count.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RuleError {
    /// Counted from 1.
    pub line: usize,
    pub why: String,
}

/// One picture of the same data.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct View {
    pub name: String,
    /// The kinds of parts that show.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub parts: Vec<PartKind>,
    /// `data`, `control` or `press`.
    pub lines: String,
    /// `measure`, `control` or `press`.
    pub shows: String,
}

/// The view that shows when the rules have none.
fn every_part() -> View {
    View {
        name: "Signal".to_owned(),
        parts: PartKind::ALL.to_vec(),
        lines: "data".to_owned(),
        shows: "measure".to_owned(),
    }
}

/// A rule gives a finding when a part has a value for some readings.
pub(crate) struct Rule {
    pub name: Arc<str>,
    pub kinds: Vec<PartKind>,
    pub measure: Measure,
    is: Is,
    limit: f64,
    /// The limit is a number of times the usual value.
    pub relative: bool,
    /// The value has to be over this one too: a short time is no fault, however short the usual one is.
    floor: f64,
    /// The readings that have to have the value.
    pub count: u32,
    pub says: Arc<str>,
}

/// How a rule compares a value with its limit. The checks of Doctor use it too (`check.rs`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Is {
    Over,
    AtLeast,
    Under,
    AtMost,
    Equal,
    Not,
}

impl Is {
    /// Whether `value` is a fault against `limit`.
    pub(crate) fn finds<T: PartialOrd + ?Sized>(self, value: &T, limit: &T) -> bool {
        match self {
            Self::Over => value > limit,
            Self::AtLeast => value >= limit,
            Self::Under => value < limit,
            Self::AtMost => value <= limit,
            Self::Equal => value == limit,
            Self::Not => value != limit,
        }
    }
}

impl Rule {
    /// Whether `value` gives a finding. `usual` is there for a relative limit.
    pub(crate) fn finds(&self, value: f64, usual: Option<f64>) -> bool {
        value > self.floor && self.is.finds(&value, &(self.limit * usual.unwrap_or(1.0)))
    }

    /// The value that is more wrong for this rule.
    pub(crate) fn worse(&self, a: f64, b: f64) -> f64 {
        match self.is {
            Is::Over | Is::AtLeast | Is::Equal | Is::Not => a.max(b),
            Is::Under | Is::AtMost => a.min(b),
        }
    }
}

/// The text of the rules that the desk has at first.
pub const DEFAULT_RULES: &str = include_str!("default.rules");

impl Default for Rules {
    /// The rules that the desk has at first.
    fn default() -> Self {
        Self::parse(DEFAULT_RULES)
    }
}

const A_RULE: &str = r#"A rule is: rule NAME at PARTS when MEASURE > NUMBER says "TEXT""#;
const A_VIEW: &str = "A view is: view NAME parts PARTS lines data shows measure";
const A_LINE: &str = "A line starts with rule, view or #.";

impl Rules {
    pub fn parse(text: &str) -> Self {
        let (mut rules, mut views, mut errors) = (Vec::new(), Vec::new(), Vec::new());
        for (line, text) in (1..).zip(text.lines().map(str::trim)) {
            let read = match text.split_whitespace().next() {
                None => continue,
                Some(word) if word.starts_with('#') => continue,
                Some("rule") => rule(text).map(|rule| rules.push(rule)),
                Some("view") => view(text).map(|view| views.push(view)),
                Some(_) => Err(A_LINE.to_owned()),
            };
            if let Err(why) = read {
                errors.push(RuleError { line, why });
            }
        }
        if views.is_empty() {
            views.push(every_part());
        }
        Self {
            rules,
            views,
            errors,
        }
    }
}

fn rule(text: &str) -> Result<Rule, String> {
    let Some(Words {
        name,
        at,
        measure,
        is,
        value,
        relative,
        floor,
        count,
        except: None,
        says,
    }) = words(text)
    else {
        return Err(A_RULE.to_owned());
    };
    let kinds = kinds(at)?;
    let measure = Measure::ALL
        .into_iter()
        .find(|each| each.word() == measure)
        .ok_or_else(|| format!("The engine does not measure \"{measure}\"."))?;
    let limit = if measure == Measure::State {
        let state = Condition::ALL.into_iter().find(|each| each.word() == value);
        state.map(code)
    } else {
        value.parse().ok()
    };
    let limit = limit.ok_or_else(|| format!("\"{value}\" is no value of {}.", measure.word()))?;
    let kinds: Vec<_> = kinds
        .into_iter()
        .filter(|kind| kind.row().measures.contains(&measure))
        .collect();
    if kinds.is_empty() {
        return Err(format!("No part at \"{at}\" has {}.", measure.word()));
    }
    Ok(Rule {
        name: name.into(),
        kinds,
        measure,
        is,
        limit,
        relative,
        floor: floor.unwrap_or(f64::NEG_INFINITY),
        count,
        says: says.into(),
    })
}

/// The number that a rule compares for a state.
pub(crate) fn code(state: Condition) -> f64 {
    f64::from(state as u8)
}

/// The name of the limit for the values that can be a fault, and of how many values.
type Except<'a> = (&'a str, usize);

/// The words of a rule, not checked against the parts and the measures.
pub(crate) struct Words<'a> {
    pub name: &'a str,
    pub at: &'a str,
    pub measure: &'a str,
    pub is: Is,
    pub value: &'a str,
    pub relative: bool,
    pub floor: Option<f64>,
    pub count: u32,
    /// Only a check of Doctor has it.
    pub except: Option<Except<'a>>,
    pub says: &'a str,
}

/// `None` when `text` does not have the form of a rule.
pub(crate) fn words(text: &str) -> Option<Words<'_>> {
    let (name, rest) = text.strip_prefix("rule")?.split_once(" at ")?;
    let (at, rest) = rest.split_once(" when ")?;
    let (test, says) = rest.split_once(" says ")?;
    let says = says.trim().strip_prefix('"')?.strip_suffix('"')?;
    let mut test = test.split_whitespace();
    let measure = test.next()?;
    let mut is = match test.next()? {
        ">" => Is::Over,
        ">=" => Is::AtLeast,
        "<" => Is::Under,
        "<=" => Is::AtMost,
        "is" => Is::Equal,
        _ => return None,
    };
    let mut value = test.next()?;
    if is == Is::Equal && value == "not" {
        (is, value) = (Is::Not, test.next()?);
    }
    let (relative, floor, count, except) = ending(test)?;
    let (name, at) = (name.trim(), at.trim());
    let whole = !name.is_empty() && !at.is_empty() && !says.is_empty() && !says.contains('"');
    whole.then_some(Words {
        name,
        at,
        measure,
        is,
        value,
        relative,
        floor,
        count,
        except,
        says,
    })
}

/// The end of the test of a rule: `x usual`, which can have `and >` with a number, then `for` with
/// the number of readings, or `except` with the name of a limit, `of` and a number of values. Each
/// part can be left out.
fn ending(mut words: SplitWhitespace<'_>) -> Option<(bool, Option<f64>, u32, Option<Except<'_>>)> {
    let mut next = words.next();
    let relative = next == Some("x");
    if relative {
        words.next().filter(|word| *word == "usual")?;
        next = words.next();
    }
    let mut floor = None;
    if relative && next == Some("and") {
        words.next().filter(|word| *word == ">")?;
        floor = Some(words.next()?.parse().ok()?);
        next = words.next();
    }
    let (count, except) = match next {
        None => (1, None),
        Some("for") => {
            let count = words.next()?.parse().ok().filter(|count| *count > 0)?;
            (count, None)
        }
        Some("except") => {
            let limit = words.next()?;
            words.next().filter(|word| *word == "of")?;
            (1, Some((limit, words.next()?.parse().ok()?)))
        }
        Some(_) => return None,
    };
    (words.next().is_none()).then_some((relative, floor, count, except))
}

fn view(text: &str) -> Result<View, String> {
    let parts = || {
        let (name, rest) = text.strip_prefix("view")?.split_once(" parts ")?;
        let (parts, rest) = rest.split_once(" lines ")?;
        let (lines, shows) = rest.split_once(" shows ")?;
        let (name, lines, shows) = (name.trim(), lines.trim(), shows.trim());
        let known = !name.is_empty()
            && ["data", "control", "press"].contains(&lines)
            && ["measure", "control", "press"].contains(&shows);
        known.then_some((name, parts.trim(), lines, shows))
    };
    let Some((name, parts, lines, shows)) = parts() else {
        return Err(A_VIEW.to_owned());
    };
    let parts = if parts == "all" {
        PartKind::ALL.to_vec()
    } else {
        kinds(parts)?
    };
    Ok(View {
        name: name.to_owned(),
        parts,
        lines: lines.to_owned(),
        shows: shows.to_owned(),
    })
}

/// The kinds of parts that `at` names, each by its word or by the word of its group.
fn kinds(at: &str) -> Result<Vec<PartKind>, String> {
    let mut kinds = Vec::new();
    for word in at.split_whitespace() {
        let before = kinds.len();
        kinds.extend(PartKind::ALL.iter().copied().filter(|kind| {
            let row = kind.row();
            word == "any" || word == row.word || word == row.group.word()
        }));
        if kinds.len() == before {
            return Err(format!("There is no part or kind \"{word}\"."));
        }
    }
    Ok(kinds)
}
