//! The checks of Doctor (DOCTOR): their text, a run of one, and the result from its facts.
//!
//! ```text
//! text --> Checks --> Run: events and answers --> Outcome, only facts --> judge --> Judged
//!                                                 a line of the file        with the limits
//! ```
//!
//! A check is data. Its rules have the form and the comparisons of the view Engine (`rules.rs`).
//! The result is calculated from the facts each time, so another limit gives another result with
//! the same facts.
//!
//! The normal work gives facts too. A check with the word `memory` keeps what fits its steps
//! ([`Memory`]), and a check with no step and no question is decided by the desk alone.

use crate::rules::{Is, words};
use alloc::borrow::ToOwned;
use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::{format, vec, vec::Vec};
use engine_core::{Light, Rgb};
use serde::{Deserialize, Serialize};

/// Each check, and each limit that their rules name.
#[derive(Default)]
pub struct Checks {
    checks: Vec<Check>,
    pub limits: Limits,
    /// Each wrong line. A check with a wrong line is not there.
    pub errors: Vec<String>,
}

/// One thing that the operator sees, with its steps, its questions and its rules.
#[derive(Clone, Debug, Default)]
pub struct Check {
    pub id: String,
    pub name: String,
    pub when: Vec<Moment>,
    pub takes: Option<Takes>,
    /// The kind of the output that the check is about: `it`.
    pub on: Option<String>,
    /// How long it takes the operator.
    pub time: String,
    /// The checks of a rehearsal come in the order of the harm that a fault does.
    pub harm: u8,
    /// Each light keeps its newest fact.
    pub by_light: bool,
    /// What the desk needs of the normal work: how many, and the word for it, such as 10 presses.
    pub last: Option<(usize, String)>,
    /// The light of Doctor that the operator permits before the first step.
    pub permit: Option<Permit>,
    /// The steps come one time for each light.
    pub each_light: bool,
    pub steps: Vec<Step>,
    /// What must be true after each end, and the line that shows until then.
    pub after: Vec<(Seen, String)>,
    /// A question with no step.
    pub ask: Option<Ask>,
    /// The questions of each line `for`, and what they see that is new.
    asks: Vec<(Vec<String>, String)>,
    /// Changes with each step and each question.
    steps_hash: Hash,
    rules: Vec<CheckRule>,
}

/// The press that permits the light of Doctor in a run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Permit {
    /// The text of the button, which names the lights.
    pub button: String,
    /// What Doctor does with them.
    pub says: String,
}

/// The FNV-1a hash of some lines. It is the same in each build.
#[derive(Clone, Copy, Debug)]
struct Hash(u64);

impl Default for Hash {
    fn default() -> Self {
        Self(0xcbf2_9ce4_8422_2325)
    }
}

impl Hash {
    fn add(&mut self, line: &str) {
        for byte in line.bytes().chain(*b"\n") {
            self.0 = (self.0 ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
        }
    }
}

/// When Doctor offers a check.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Moment {
    Show,
    Rehearsal,
    Memory,
}

/// What a check can take away from an audience.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Takes {
    Light,
    Sound,
    Connection,
}

/// What the desk sees. A step waits for it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Seen {
    /// A light gives light.
    Light,
    Blackout(bool),
    /// The output of the check has its device.
    Connected(bool),
}

impl Seen {
    /// Whether both are states of the same thing.
    fn same_part(self, other: Self) -> bool {
        core::mem::discriminant(&self) == core::mem::discriminant(&other)
    }

    /// Whether a cue stack that plays gives it. The operator does not start one when it is there.
    pub fn is_of_cue_stack(self) -> bool {
        matches!(self, Self::Light)
    }

    /// In words, for a check on the output `it`.
    pub fn in_words(self, it: &str) -> String {
        match self {
            Self::Light => "Light: on".to_owned(),
            Self::Blackout(true) => "Blackout: on".to_owned(),
            Self::Blackout(false) => "Blackout: off".to_owned(),
            Self::Connected(true) => format!("{it}: connected"),
            Self::Connected(false) => format!("{it}: not connected"),
        }
    }
}

/// What the operator does, what ends it, and what the desk asks then.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Step {
    pub does: String,
    pub look: String,
    /// `None`: the answer to its question ends it.
    pub until: Option<Seen>,
    pub light: Option<Shine>,
    /// The light that it is about, in a check with `each light`.
    pub part: Option<String>,
    /// What it says of `it` when the event does not come: then that is a fault.
    pub never: Option<String>,
    /// What to try when nothing changed.
    pub tries: Option<String>,
    pub ask: Option<Ask>,
    /// What it is about in a run.
    pub turn: Turn,
}

/// What the steps of a run are about: an output of the check, and lights there.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
pub struct Turn {
    pub it: Option<String>,
    pub lights: Vec<String>,
}

impl Step {
    /// Whether a run has it in the turn `at`, from 0. What a cue stack gave in the first turn is
    /// still there.
    pub fn is_in_turn(&self, at: usize) -> bool {
        at == 0 || !self.until.is_some_and(Seen::is_of_cue_stack)
    }

    /// The parts that an answer to its question is about: each strip that it lights, else its
    /// output.
    fn about(&self) -> Vec<&str> {
        if self.light.is_some_and(Shine::of_strips) {
            self.turn.lights.iter().map(String::as_str).collect()
        } else {
            vec![self.turn.it.as_deref().unwrap_or_default()]
        }
    }
}

/// What Doctor lights in a step.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shine {
    /// The light of the step, in full white.
    It,
    /// Each light in its colour of [`COLOURS`].
    Order,
    /// Each light in white, at this percent.
    Dim(u8),
}

impl Shine {
    /// Whether it gives each light its own colour or brightness, as a check of LED strips does.
    fn of_strips(self) -> bool {
        matches!(self, Self::Order | Self::Dim(_))
    }
}

/// The colours of the lights of [`Shine::Order`], from the first light on, and then again.
const COLOURS: [(&str, Rgb); 4] = [
    ("Red", colour(u16::MAX, 0, 0)),
    ("Green", colour(0, u16::MAX, 0)),
    ("Blue", colour(0, 0, u16::MAX)),
    ("White", Rgb::WHITE),
];

const fn colour(red: u16, green: u16, blue: u16) -> Rgb {
    Rgb { red, green, blue }
}

/// The turns of a check of LED strips: the strips of each output, as many at a time as there are
/// colours.
fn in_colours(turns: Vec<Turn>) -> Vec<Turn> {
    let strips = |turn: &Turn| {
        let it = turn.it.clone();
        let some = turn.lights.chunks(COLOURS.len()).map(<[String]>::to_vec);
        some.map(move |lights| Turn {
            it: it.clone(),
            lights,
        })
        .collect::<Vec<_>>()
    };
    let all: Vec<_> = turns.iter().flat_map(strips).collect();
    if all.is_empty() { turns } else { all }
}

/// A question that only a person can answer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ask {
    pub name: String,
    pub text: String,
    pub form: Form,
}

impl Ask {
    /// Each answer with its words, of a question that has them.
    pub fn choices(&self) -> &[(String, String)] {
        match &self.form {
            Form::Choice(answers) => answers,
            Form::Picture { .. } | Form::Compare { .. } | Form::Slider => &[],
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Form {
    /// The operator presses lights. `none` is the answer with no light.
    Picture { shows: Shows, none: String },
    /// Each answer with its words.
    Choice(Vec<(String, String)>),
    /// The names of 2 pictures of the lights with their colours, one of them right, and the answer
    /// that no picture is right.
    Compare { pictures: [String; 2], none: String },
    /// The operator says how bright the lights are, in percent.
    Slider,
}

/// Which lights a picture has, and how many of them are the answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shows {
    /// Those that gave light before.
    Lit,
    /// Each light of the check.
    It,
    /// Each light of the check. The answer is the 1 light that the step is about.
    One,
}

/// The answer that is what the desk sent. A rule compares with this word.
const SENT: &str = "sent";

/// The fact of what the desk sends to a light, in percent.
const LEVEL: &str = "level";

/// A rule of a check.
#[derive(Clone, Debug, PartialEq)]
struct CheckRule {
    name: String,
    at: Place,
    measure: String,
    is: Is,
    against: Against,
    /// The name of the limit for the values of a part that can be a fault. With none, the newest
    /// value counts.
    except: Option<String>,
    says: String,
    /// The layout that shows the setting to change.
    open: Option<String>,
}

/// The parts that a rule compares.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Place {
    Light,
    /// The output of the check.
    It,
    /// Each other output.
    Other,
    /// Each output.
    Output,
    Engine,
    /// A part that the show plays with.
    Need,
}

#[derive(Clone, Debug, PartialEq)]
enum Against {
    /// The name of a limit. `relative`: it counts times the usual value of the part.
    Limit {
        name: String,
        relative: bool,
    },
    Value(Value),
}

/// The value of a fact.
#[derive(Clone, Debug, PartialEq, PartialOrd, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Value {
    Number(f64),
    Word(String),
}

/// Who gave a fact.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum By {
    Desk,
    Operator,
}

/// What the desk measured or the operator answered of one part.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Fact {
    pub name: String,
    pub part: String,
    pub value: Value,
    pub by: By,
}

impl Fact {
    /// A number that the desk measured.
    pub fn measured(name: &str, part: &str, value: f64) -> Self {
        Self {
            name: name.to_owned(),
            part: part.to_owned(),
            value: Value::Number(value),
            by: By::Desk,
        }
    }

    fn said(name: &str, part: &str, value: Value) -> Self {
        Self {
            name: name.to_owned(),
            part: part.to_owned(),
            value,
            by: By::Operator,
        }
    }

    fn answered(name: &str, part: &str, word: &str) -> Self {
        Self::said(name, part, Value::Word(word.to_owned()))
    }
}

const A_CHECK: &str = "A line of a check starts with check, for, on, when, tests, same, takes, by, last, time, harm, permit, each, do, look, light, until, else, never, ask, rule, after, breaks or #.";
/// The first words that a check has at most 1 time. A merge of 2 branches can join 2 such lines.
const ONCE: [&str; 11] = [
    "check", "on", "when", "tests", "takes", "by", "last", "time", "harm", "permit", "each",
];
/// The part of a fact of the engine itself.
pub const ENGINE: &str = "Engine";
/// The measure that compares the outputs of a press with each other.
const APART: &str = "apart";
const A_LIMIT: &str = "A limit is: allow NAME NUMBER UNIT from NUMBER to NUMBER";

/// The text between the quotes of `text`.
fn quoted(text: &str) -> Option<String> {
    let text = text.trim().strip_prefix('"')?.strip_suffix('"')?;
    (!text.is_empty() && !text.contains('"')).then(|| text.to_owned())
}

/// Texts in quotes, one after the other.
fn texts<const N: usize>(text: &str) -> Option<[String; N]> {
    let texts = text.strip_prefix('"')?.strip_suffix('"')?.split("\" \"");
    let texts: Vec<_> = texts.map(ToOwned::to_owned).collect();
    texts.try_into().ok()
}

/// A word before a text in quotes.
fn word_and_text(text: &str) -> Option<(&str, String)> {
    let (word, text) = text.trim().split_once(" \"")?;
    Some((word.trim(), quoted(&format!("\"{text}"))?))
}

fn seen(text: &str) -> Option<Seen> {
    match text.trim() {
        "Light is on" => Some(Seen::Light),
        "Blackout is on" => Some(Seen::Blackout(true)),
        "Blackout is off" => Some(Seen::Blackout(false)),
        "it is ok" => Some(Seen::Connected(true)),
        "it is lost" => Some(Seen::Connected(false)),
        _ => None,
    }
}

/// `light it`, `light order` or `light dim 30 %`.
fn shine(text: &str) -> Option<Shine> {
    match text {
        "it" => Some(Shine::It),
        "order" => Some(Shine::Order),
        _ => {
            let percent = text.strip_prefix("dim ")?.strip_suffix(" %")?;
            let percent = percent.parse().ok()?;
            (percent <= 100).then_some(Shine::Dim(percent))
        }
    }
}

/// `NAME KIND ... because REASON "TEXT"`. The kinds, each with what comes after it:
///
/// ```text
/// picture lit none "TEXT"        lit, it or one
/// choice WORD "TEXT" WORD "TEXT"
/// compare "TEXT" "TEXT" "TEXT"   2 pictures, and none of them
/// slider
/// ```
///
/// The reason is for the reader.
fn ask(text: &str) -> Option<Ask> {
    let (how, because) = text.split_once(" because ")?;
    let (_, text) = word_and_text(because)?;
    let (name, how) = how.split_once(' ')?;
    let (kind, mut how) = how.split_once(' ').unwrap_or((how, ""));
    let form = match kind {
        "picture" => {
            let (shows, none) = how.split_once(" none ")?;
            let shows = match shows {
                "lit" => Shows::Lit,
                "it" => Shows::It,
                "one" => Shows::One,
                _ => return None,
            };
            let none = quoted(none)?;
            Form::Picture { shows, none }
        }
        "compare" => {
            let [one, two, none] = texts(how)?;
            let pictures = [one, two];
            Form::Compare { pictures, none }
        }
        "slider" if how.is_empty() => Form::Slider,
        "choice" => {
            let mut answers = Vec::new();
            while let Some((word, rest)) = how.split_once(" \"") {
                let (label, rest) = rest.split_once('"')?;
                answers.push((word.trim().to_owned(), label.to_owned()));
                how = rest;
            }
            (answers.len() > 1).then_some(Form::Choice(answers))?
        }
        _ => return None,
    };
    Some(Ask {
        name: name.to_owned(),
        text,
        form,
    })
}

/// A rule in the form of the view Engine, with `open LAYOUT` at its end or not.
fn check_rule(line: &str) -> Option<CheckRule> {
    const OPEN: &str = "\" open ";
    let (rule, open) = match line.rfind(OPEN) {
        Some(at) => (line.get(..=at)?, line.get(at + OPEN.len()..)),
        None => (line, None),
    };
    // A check has no readings to count, and its limits have names.
    let words = words(rule).filter(|words| words.count == 1 && words.floor.is_none())?;
    let at = match words.at {
        "light" => Place::Light,
        "it" => Place::It,
        "other" => Place::Other,
        "output" => Place::Output,
        "engine" => Place::Engine,
        "input output" => Place::Need,
        _ => return None,
    };
    let (word, relative) = (words.value.to_owned(), words.relative);
    let against = match (words.value.parse(), words.is) {
        // A number of its own cannot be relative: the operator could not change it.
        (Ok(_), _) if relative => return None,
        (Ok(number), _) => Against::Value(Value::Number(number)),
        (Err(_), Is::Equal | Is::Not) => Against::Value(Value::Word(word)),
        (Err(_), _) => Against::Limit {
            name: word,
            relative,
        },
    };
    Some(CheckRule {
        name: words.name.to_owned(),
        at,
        measure: words.measure.to_owned(),
        is: words.is,
        against,
        except: words.except.map(|(limit, _)| limit.to_owned()),
        says: words.says.to_owned(),
        open: open.map(ToOwned::to_owned),
    })
}

impl Checks {
    /// The checks of `files`, each with the name of the file and its text. A file with the ending
    /// `.rules` has limits.
    pub fn parse(files: &[(String, String)]) -> Self {
        let mut all = Self::default();
        let (rules, checks): (Vec<_>, Vec<_>) =
            files.iter().partition(|(file, _)| file.ends_with(".rules"));
        for (file, text) in rules {
            for (line, text) in lines(text) {
                match limit(text) {
                    Some(limit) => all.limits.shipped.push(limit),
                    None => all.errors.push(format!("{file}, line {line}: {A_LIMIT}")),
                }
            }
        }
        for (file, text) in checks {
            match Check::parse(text, &all.limits) {
                Ok(check) => all.checks.push(check),
                Err((line, why)) => all.errors.push(format!("{file}, line {line}: {why}")),
            }
        }
        all.checks
            .sort_by_key(|check| core::cmp::Reverse(check.harm));
        all
    }

    /// Each check, the one that does the most harm first.
    pub fn iter(&self) -> impl Iterator<Item = &Check> {
        self.checks.iter()
    }

    pub fn get(&self, id: &str) -> Option<&Check> {
        self.iter().find(|check| check.id == id)
    }
}

/// Each line that says something, counted from 1.
fn lines(text: &str) -> impl Iterator<Item = (usize, &str)> {
    let lines = (1..).zip(text.lines().map(str::trim));
    lines.filter(|(_, line)| !line.is_empty() && !line.starts_with('#'))
}

impl Check {
    fn parse(text: &str, limits: &Limits) -> Result<Self, (usize, String)> {
        let mut check = Self::default();
        let mut words = Vec::new();
        for (number, line) in lines(text) {
            let word = line.split(' ').next().unwrap_or_default();
            if ONCE.contains(&word) && words.contains(&word) {
                return Err((number, format!("A check has 1 line {word}.")));
            }
            words.push(word);
            let read = check.read(line);
            read.ok_or_else(|| (number, format!("{A_CHECK} It is: {line}")))?;
            let mut named = check.rules.last().into_iter().flat_map(CheckRule::limits);
            if let Some(name) = named.find(|name| limits.now(name).is_none()) {
                return Err((number, format!("There is no limit \"{name}\".")));
            }
        }
        if check.id.is_empty() {
            return Err((1, "A check starts with: check ID \"NAME\"".to_owned()));
        }
        let ends = |step: &Step| step.until.is_some() || step.ask.is_some();
        if !check.steps.iter().all(ends) {
            return Err((1, "A step ends with an event or with an answer.".to_owned()));
        }
        Ok(check)
    }

    /// Takes one line. `None` when it does not have the form of its first word.
    fn read(&mut self, line: &str) -> Option<()> {
        let (word, rest) = line.split_once(' ')?;
        if ["do", "look", "light", "until", "never", "ask"].contains(&word) {
            self.steps_hash.add(line);
        }
        match word {
            "check" => {
                let (id, name) = word_and_text(rest)?;
                (self.id, self.name) = (id.to_owned(), name);
            }
            "for" => {
                let (what, new) = word_and_text(rest)?;
                let mut words = what.split_whitespace().skip(1);
                match words.next()? {
                    "asks" => {
                        let asks = words.map(ToOwned::to_owned).collect();
                        self.asks.push((asks, new));
                    }
                    "robot" => {}
                    _ => return None,
                }
            }
            "on" => self.on = Some(rest.strip_prefix("output ")?.to_owned()),
            "when" => {
                let moments = rest.split_whitespace().map(|moment| match moment {
                    "show" => Some(Moment::Show),
                    "rehearsal" => Some(Moment::Rehearsal),
                    "memory" => Some(Moment::Memory),
                    _ => None,
                });
                self.when = moments.collect::<Option<_>>()?;
            }
            "takes" => {
                self.takes = Some(match rest {
                    "light" => Takes::Light,
                    "sound" => Takes::Sound,
                    "connection" => Takes::Connection,
                    _ => return None,
                });
            }
            "by" => self.by_light = (rest == "light").then_some(true)?,
            "last" => {
                let (count, word) = rest.split_once(' ')?;
                self.last = Some((count.parse().ok()?, word.to_owned()));
            }
            "time" => self.time = quoted(rest)?,
            "harm" => self.harm = rest.parse().ok()?,
            "permit" => {
                let [button, says] = texts(rest)?;
                self.permit = Some(Permit { button, says });
            }
            "each" => self.each_light = (rest == "light").then_some(true)?,
            "do" => self.steps.push(Step {
                does: quoted(rest)?,
                look: String::new(),
                until: None,
                light: None,
                part: None,
                never: None,
                tries: None,
                ask: None,
                turn: Turn::default(),
            }),
            "look" => self.steps.last_mut()?.look = quoted(rest)?,
            "light" => self.steps.last_mut()?.light = Some(shine(rest)?),
            "until" if rest == "the answer" => self.steps.last_mut()?.until = None,
            "until" => self.steps.last_mut()?.until = Some(seen(rest)?),
            "else" => self.steps.last_mut()?.tries = Some(quoted(rest)?),
            "never" => self.steps.last_mut()?.never = Some(quoted(rest)?),
            "ask" => {
                let ask = ask(rest)?;
                let place = self
                    .steps
                    .last_mut()
                    .map_or(&mut self.ask, |it| &mut it.ask);
                // A step has 1 question.
                place.is_none().then(|| *place = Some(ask))?;
            }
            "rule" => self.rules.push(check_rule(line)?),
            "after" => {
                let (state, says) = word_and_text(rest)?;
                self.after.push((seen(state)?, says));
            }
            // The tests of the package, for `scripts/check-doctor.mjs`.
            "tests" | "same" => {}
            // The faults that the robot of the end-to-end test plants.
            "breaks" => drop(rest.split_once(" finds ")?),
            _ => return None,
        }
        Some(())
    }

    /// What is new for the operator in it.
    pub fn news(&self) -> &str {
        self.asks.last().map_or("", |(_, new)| new)
    }

    /// Whether it lights the lights as LED strips.
    fn lights_strips(&self) -> bool {
        let mut shines = self.steps.iter().filter_map(|step| step.light);
        shines.any(Shine::of_strips)
    }

    /// Whether a light with these properties is one of the check. The check of the strips takes only
    /// a light with pixels, and a check of Blackout none that the show excludes from Blackout.
    pub fn takes_light(&self, pixels: bool, excluded: bool) -> bool {
        let blackout = |step: &Step| matches!(step.until, Some(Seen::Blackout(_)));
        (pixels || !self.lights_strips()) && !(excluded && self.steps.iter().any(blackout))
    }

    /// Whether the desk decides it alone, with no step and no question.
    pub fn alone(&self) -> bool {
        self.steps.is_empty() && self.ask.is_none()
    }

    /// Why the operator has to do it, or do it again. `None` when his answer counts. `rig` has the
    /// way of each part now ([`Expects::rig`]).
    pub fn due(&self, kept: Option<&Kept>, rig: &BTreeMap<String, String>) -> Option<&str> {
        if self.alone() {
            return None;
        }
        let Some(kept) = kept else {
            return Some(self.news());
        };
        let outcome = &kept.outcome;
        let old = &outcome.asked;
        let mut lines = self.asks.iter().rev().map(|(_, new)| new);
        if let Some(new) = lines.find(|new| !old.news.contains(new)) {
            return Some(new);
        }
        if old.steps != self.asked().steps {
            return Some("The step or its question changed");
        }
        let moved = |part: &String| {
            let now = rig.get(part);
            now.is_some() && now != outcome.expects.rig.get(part)
        };
        let has = |name: &str, part: Option<&String>| {
            let mut facts = outcome.facts.iter();
            facts.any(|fact| fact.name == name && part.is_none_or(|part| fact.part == *part))
        };
        let mut asks = self.asks.iter().flat_map(|(asks, _)| asks);
        let answered = |part: &String| self.questions().any(|ask| has(&ask.name, Some(part)));
        let changed = if self.by_light {
            let mut lights = outcome.expects.rig.keys();
            lights.any(|light| answered(light) && moved(light))
        } else {
            outcome.expects.at(Place::It).into_iter().any(moved)
        };
        if changed {
            return Some("Patch changed");
        }
        if outcome.never {
            return None;
        }
        if !asks.all(|name| has(name, None)) {
            return Some(self.news());
        }
        let whole = outcome.missing.is_empty();
        let new = |rule: &CheckRule| {
            let mut parts = outcome.expects.at(rule.at).into_iter();
            !has(&rule.measure, None) && parts.any(|part| !outcome.silent.contains_key(part))
        };
        (whole && self.rules.iter().any(new)).then_some("A new rule has no fact")
    }

    /// Whether the operator answered each question of the light `light`, as it is in `rig` now.
    pub fn saw(&self, kept: &Kept, light: &str, rig: &BTreeMap<String, String>) -> bool {
        let Outcome { facts, expects, .. } = &kept.outcome;
        let answered = |name: &str| {
            let mut facts = facts.iter();
            facts.any(|fact| fact.name == name && fact.part == light)
        };
        expects.rig.get(light) == rig.get(light) && self.questions().all(|ask| answered(&ask.name))
    }

    /// The question of each step that has one.
    pub fn questions(&self) -> impl Iterator<Item = &Ask> {
        self.steps.iter().filter_map(|step| step.ask.as_ref())
    }

    fn asked(&self) -> Asked {
        Asked {
            news: self.asks.iter().map(|(_, new)| new.clone()).collect(),
            steps: format!("{:x}", self.steps_hash.0),
        }
    }

    /// The steps that the normal work can give an event for. It does not ask for light.
    fn remembered(&self) -> impl Iterator<Item = &Step> {
        let own = |step: &&Step| step.until.is_some_and(|until| !until.is_of_cue_stack());
        self.steps.iter().filter(own)
    }

    /// Whether a rule reads the fact `name`.
    pub fn measures(&self, name: &str) -> bool {
        self.rules.iter().any(|rule| rule.measure == name)
    }
}

/// The allowed number of a rule. It has 1 place for the full desk.
#[derive(Clone, Debug, PartialEq)]
pub struct Limit {
    pub name: String,
    pub value: f64,
    pub unit: String,
    pub from: f64,
    pub to: f64,
}

impl Limit {
    /// How many steps of its control 1 unit has.
    fn steps(&self) -> f64 {
        if self.to <= 10.0 && self.from % 1.0 != 0.0 {
            10.0
        } else {
            1.0
        }
    }

    pub fn step(&self) -> f64 {
        1.0 / self.steps()
    }

    /// The lowest number of its control that allows `value`. `None` past its last number.
    pub fn allowing(&self, value: f64) -> Option<f64> {
        let steps = value * self.steps();
        // A number of steps of a control is small.
        let whole = f64::from(steps as u32);
        let up = if whole < steps { whole + 1.0 } else { whole };
        let allowed = up / self.steps();
        (allowed <= self.to).then_some(allowed.max(self.from))
    }

    fn line(&self) -> String {
        let Self {
            name,
            value,
            unit,
            from,
            to,
        } = self;
        format!("allow {name} {value} {unit} from {from} to {to}")
    }
}

fn limit(line: &str) -> Option<Limit> {
    let mut words = line.strip_prefix("allow ")?.split_whitespace();
    let mut next = || words.next();
    let (name, value, unit) = (
        next()?.to_owned(),
        next()?.parse().ok()?,
        next()?.to_owned(),
    );
    let from = next().filter(|word| *word == "from").and(next())?;
    let to = next().filter(|word| *word == "to").and(next())?;
    let (from, to) = (from.parse().ok()?, to.parse().ok()?);
    (next().is_none() && from <= value && value <= to).then_some(Limit {
        name,
        value,
        unit,
        from,
        to,
    })
}

/// The first number of each limit, and the numbers of the operator over them.
#[derive(Clone, Debug, Default)]
pub struct Limits {
    shipped: Vec<Limit>,
    own: Vec<Limit>,
}

impl Limits {
    /// The limit that counts, and whether it is the first number.
    pub fn now(&self, name: &str) -> Option<(&Limit, bool)> {
        let named = |limit: &&Limit| limit.name == name;
        let first = self.shipped.iter().find(named)?;
        let own = self.own.iter().find(named);
        Some((own.unwrap_or(first), own.is_none()))
    }

    /// The numbers of the operator from his file. A line that is no limit of the desk does not
    /// count.
    pub fn read_own(&mut self, text: &str) {
        for limit in lines(text).filter_map(|(_, line)| limit(line)) {
            self.allow(&limit.name, limit.value);
        }
    }

    /// The operator allows `value`, inside the range of the limit. `false` when there is no such
    /// limit.
    pub fn allow(&mut self, name: &str, value: f64) -> bool {
        let Some(first) = self.shipped.iter().find(|limit| limit.name == name) else {
            return false;
        };
        // The nearest number of its control.
        let steps = value.clamp(first.from, first.to) * first.steps();
        let value = f64::from((steps + 0.5) as u32) / first.steps();
        self.own.retain(|limit| limit.name != name);
        self.own.push(Limit {
            value,
            ..first.clone()
        });
        true
    }

    /// The text of the file of the operator.
    pub fn own_text(&self) -> String {
        self.own.iter().map(|limit| limit.line() + "\n").collect()
    }
}

/// The parts that a run must have facts of.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
pub struct Expects {
    /// The first output of the check. A run that ends with `never` names the one that did not come
    /// back.
    pub it: Option<String>,
    pub lights: Vec<String>,
    /// Each output that is not the one of a turn.
    pub others: Vec<String>,
    /// The way of each light and each output: its channels and its device. Another way makes an
    /// answer old.
    #[serde(default)]
    pub rig: BTreeMap<String, String>,
    /// Each output of the check with its lights: the run takes one after the other. Empty for a
    /// check with no output.
    #[serde(default)]
    pub outputs: Vec<Turn>,
}

impl Expects {
    /// The parts that a rule at `place` must have a fact of.
    fn at(&self, place: Place) -> Vec<&String> {
        match place {
            Place::Light => self.lights.iter().collect(),
            Place::It if self.outputs.is_empty() => self.it.iter().collect(),
            Place::It => self.outputs.iter().filter_map(|t| t.it.as_ref()).collect(),
            Place::Other | Place::Output => self.others.iter().collect(),
            Place::Engine | Place::Need => Vec::new(),
        }
    }
}

/// What the check asked: a change of it can make the answer old.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
pub struct Asked {
    /// What each line `for` said that is new.
    news: Vec<String>,
    steps: String,
}

/// What came of a run: only facts. A line of the file of the operator has it.
#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
pub struct Outcome {
    pub facts: Vec<Fact>,
    pub expects: Expects,
    /// Why a part has no fact.
    pub silent: BTreeMap<String, String>,
    /// Why the run has not all facts.
    pub missing: Vec<String>,
    /// The operator said that a state did not come back.
    pub never: bool,
    #[serde(default)]
    pub asked: Asked,
    /// The time of the events, when the operator answered from his memory.
    #[serde(default)]
    pub memory: Option<u64>,
}

/// What the desk saw, with the facts of it.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Event {
    pub seen: Seen,
    pub facts: Vec<Fact>,
    /// Each part that has no fact, and why.
    pub silent: BTreeMap<String, String>,
}

/// What the normal work gave for a check: the events of its steps. The operator answers its
/// questions later.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Memory {
    /// The time of the first event, in ms since 1970.
    pub at: u64,
    expects: Expects,
    events: Vec<Event>,
}

impl Memory {
    /// The memory of `check` with `event`, which came at `at`: `before` with one more event, or a
    /// new one. `None` when the event fits no step.
    pub fn with(
        check: &Check,
        before: Option<&Self>,
        event: Event,
        at: u64,
        expects: Expects,
    ) -> Option<Self> {
        let mut steps = check.remembered().map(|step| step.until);
        if steps.next()? == Some(event.seen) {
            let events = vec![event];
            return Some(Self {
                at,
                expects,
                events,
            });
        }
        let mut memory = before?.clone();
        let next = check.remembered().nth(memory.events.len())?;
        // The next event of a memory is of the same output.
        let same = next.until == Some(event.seen) && expects.it == memory.expects.it;
        same.then(|| memory.events.push(event))?;
        Some(memory)
    }

    /// Whether each step of `check` has its event.
    pub fn is_whole(&self, check: &Check) -> bool {
        self.events.len() == check.remembered().count()
    }

    /// The output that it is of.
    pub fn it(&self) -> Option<&str> {
        self.expects.it.as_deref()
    }

    /// What came first, in words.
    pub fn in_words(&self) -> String {
        let it = self.it().unwrap_or_default();
        let first = self.events.first();
        first.map_or_else(String::new, |event| event.seen.in_words(it))
    }

    /// Whether an event has a fact of a light for which `wants` is true.
    pub fn has_light(&self, wants: impl Fn(&str) -> bool) -> bool {
        let mut facts = self.events.iter().flat_map(|event| &event.facts);
        facts.any(|fact| wants(&fact.part))
    }
}

/// One run of a check.
pub struct Run {
    steps: Vec<Step>,
    at: usize,
    phase: Phase,
    /// What the desk saw in the time of a question. The newest state of each thing counts.
    kept: Vec<Event>,
    /// What the desk saw in this step.
    heard: Vec<Seen>,
    outcome: Outcome,
    /// The steps are lights.
    each_light: bool,
    /// Which of 2 pictures is the right one.
    right: usize,
}

/// `lights` in an order that comes from `chance`: each light changes its place with one of those
/// before it (Fisher and Yates).
fn mixed(lights: &[String], mut chance: u64) -> Vec<&String> {
    let mut lights: Vec<_> = lights.iter().collect();
    for last in (1..lights.len()).rev() {
        chance = (chance.wrapping_mul(0x5851_f42d_4c95_7f2d)).wrapping_add(0x1405_7b7e_f767_814f);
        let other = (chance >> 33) as usize % (last + 1);
        lights.swap(last, other);
    }
    lights
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    /// Doctor waits for the press that permits its light, before the step.
    Permit,
    /// The operator works. `stuck`: he said that nothing changed.
    Do {
        stuck: bool,
    },
    Ask,
    Ended,
}

/// What the operator does now.
pub enum Now<'a> {
    Permit,
    Do { step: &'a Step, stuck: bool },
    Ask { step: &'a Step, ask: &'a Ask },
}

impl Run {
    /// `has` is what a cue stack that plays gives: then the run does not ask for it. `chance` is a
    /// number that the operator does not know. It gives the order of the lights and which of 2
    /// pictures is the right one, so he has to look at the lights.
    pub fn start(check: &Check, has: &[Seen], expects: Expects, chance: u64) -> Self {
        let steps = check.steps.iter();
        let steps = steps.filter(|step| !step.until.is_some_and(|until| has.contains(&until)));
        let whole = Turn {
            it: expects.it.clone(),
            lights: expects.lights.clone(),
        };
        let steps: Vec<_> = if check.each_light {
            let of = |light: &String| {
                let (part, turn) = (Some(light.clone()), whole.clone());
                steps.clone().cloned().map(move |step| Step {
                    part: part.clone(),
                    turn: turn.clone(),
                    ..step
                })
            };
            mixed(&expects.lights, chance)
                .into_iter()
                .flat_map(of)
                .collect()
        } else {
            let mut turns = expects.outputs.clone();
            if turns.is_empty() {
                turns.push(whole);
            }
            if check.lights_strips() {
                turns = in_colours(turns);
            }
            let of = |(at, turn): (usize, Turn)| {
                let own = steps.clone().filter(move |step| step.is_in_turn(at));
                own.cloned().map(move |step| Step {
                    turn: turn.clone(),
                    ..step
                })
            };
            turns.into_iter().enumerate().flat_map(of).collect()
        };
        let mut run = Self {
            steps,
            at: 0,
            phase: Phase::Permit,
            kept: Vec::new(),
            heard: Vec::new(),
            outcome: Outcome {
                expects,
                asked: check.asked(),
                ..Outcome::default()
            },
            each_light: check.each_light,
            right: usize::from(chance % 2 == 1),
        };
        if check.permit.is_none() {
            run.phase = run.first();
        }
        run
    }

    /// The first phase of the step.
    fn first(&self) -> Phase {
        match self.steps.get(self.at) {
            Some(step) if step.until.is_some() => Phase::Do { stuck: false },
            Some(_) => Phase::Ask,
            None => Phase::Ended,
        }
    }

    /// The operator permits the light of Doctor: the step goes on.
    pub fn permit(&mut self) {
        if self.phase == Phase::Permit {
            self.phase = self.first();
        }
    }

    /// The light of Doctor ended before the run: its step waits until the operator permits the
    /// light again.
    pub fn dark(&mut self) {
        if self.phase != Phase::Ended {
            self.phase = Phase::Permit;
        }
    }

    /// Each light that Doctor lights now, with its values.
    pub fn lights(&self) -> Vec<(String, Light)> {
        let step = self.steps.get(self.at);
        let step = step.filter(|_| matches!(self.phase, Phase::Do { .. } | Phase::Ask));
        let Some((step, shine)) = step.and_then(|step| Some((step, step.light?))) else {
            return Vec::new();
        };
        let light = |colour, percent: u8| Light {
            intensity: Some((u32::from(u16::MAX) * u32::from(percent) / 100) as u16),
            colour: Some(colour),
            ..Light::DARK
        };
        let all = step.turn.lights.iter().cloned();
        match shine {
            Shine::It => {
                let it = step.part.iter().cloned();
                it.map(|name| (name, light(Rgb::WHITE, 100))).collect()
            }
            Shine::Order => {
                let colours = COLOURS.iter().cycle();
                let lights = all.zip(colours);
                lights
                    .map(|(name, (_, colour))| (name, light(*colour, 100)))
                    .collect()
            }
            Shine::Dim(percent) => all.map(|name| (name, light(Rgb::WHITE, percent))).collect(),
        }
    }

    /// The colours of 2 pictures of the lights, from the first light on. The other one starts with
    /// the second colour.
    pub fn pictures(&self) -> [Vec<&'static str>; 2] {
        [0, 1].map(|picture| {
            let from = usize::from(picture != self.right);
            let colours = COLOURS.iter().cycle().skip(from);
            let step = self.steps.get(self.at);
            let lights = step.into_iter().flat_map(|step| &step.turn.lights);
            lights.zip(colours).map(|(_, (word, _))| *word).collect()
        })
    }

    /// How many lights the run takes, over all its turns.
    pub fn count(&self) -> usize {
        self.outcome.expects.lights.len()
    }

    /// The output of the step that the run is at.
    pub fn it(&self) -> Option<&str> {
        self.steps.get(self.at)?.turn.it.as_deref()
    }

    /// The run of `check` with the events of `memory`: only its questions wait for the operator.
    pub fn remember(check: &Check, memory: Memory) -> Self {
        let Memory {
            at,
            expects,
            events,
        } = memory;
        let mut run = Self::start(check, &[Seen::Light], expects, 0);
        run.steps.truncate(events.len());
        run.outcome.memory = Some(at);
        for (place, event) in events.into_iter().enumerate() {
            if place == 0 {
                run.hear(event);
            } else {
                run.kept.push(event);
            }
        }
        if run.phase != Phase::Ask {
            run.replay();
        }
        run
    }

    /// The number of the step, counted from 1, and how many there are.
    pub fn place(&self) -> String {
        let word = if self.each_light { "Light" } else { "Step" };
        format!("{word} {} of {}", self.at + 1, self.steps.len())
    }

    /// `None` at the end.
    pub fn now(&self) -> Option<Now<'_>> {
        let step = self.steps.get(self.at)?;
        match self.phase {
            Phase::Permit => Some(Now::Permit),
            Phase::Do { stuck } => Some(Now::Do { step, stuck }),
            Phase::Ask => step.ask.as_ref().map(|ask| Now::Ask { step, ask }),
            Phase::Ended => None,
        }
    }

    /// The time of the events, when the operator answers from his memory.
    pub fn memory(&self) -> Option<u64> {
        self.outcome.memory
    }

    /// What the desk saw in this step.
    pub fn heard(&self) -> &[Seen] {
        &self.heard
    }

    /// The outcome of a run that ended.
    pub fn ended(&self) -> Option<&Outcome> {
        self.now().is_none().then_some(&self.outcome)
    }

    /// The lights that the picture of a question shows.
    pub fn pictured(&self, shows: Shows) -> Vec<&str> {
        let facts = &self.outcome.facts;
        let gave = |light: &&str| {
            facts
                .iter()
                .any(|fact| fact.name == LEVEL && fact.part == *light)
        };
        let step = self.steps.get(self.at);
        let lights = step.into_iter().flat_map(|step| &step.turn.lights);
        lights
            .map(String::as_str)
            .filter(|light| shows != Shows::Lit || gave(light))
            .collect()
    }

    /// The desk saw something. A step ends only with its own event.
    pub fn hear(&mut self, event: Event) {
        let Some(step) = self.steps.get(self.at) else {
            return;
        };
        match self.phase {
            Phase::Ended | Phase::Permit => {}
            Phase::Ask => {
                self.kept.retain(|kept| !kept.seen.same_part(event.seen));
                self.kept.push(event);
            }
            Phase::Do { .. } => {
                self.heard.push(event.seen);
                if Some(event.seen) != step.until {
                    return;
                }
                let asks = step.ask.is_some();
                self.outcome.facts.extend(event.facts);
                self.outcome.silent.extend(event.silent);
                if asks {
                    self.phase = Phase::Ask;
                } else {
                    self.forward();
                }
            }
        }
    }

    /// The next step. An event from the time of the question can end it at once.
    fn forward(&mut self) {
        let before = self.steps.get(self.at).map(|step| &step.turn.it);
        self.at += 1;
        // What the desk saw was of the output of the turn before.
        if before != self.steps.get(self.at).map(|step| &step.turn.it) {
            self.kept.clear();
        }
        self.heard.clear();
        self.phase = self.first();
        self.replay();
    }

    /// Hears again what the desk saw in the time of a question.
    fn replay(&mut self) {
        for event in core::mem::take(&mut self.kept) {
            self.hear(event);
        }
    }

    /// The operator selects the answer `word`. An answer that the question does not have changes
    /// nothing.
    pub fn choose(&mut self, word: &str) {
        let Some(Now::Ask { step, ask }) = self.now() else {
            return;
        };
        let answer = match &ask.form {
            Form::Choice(answers) => answers
                .iter()
                .any(|(answer, _)| answer == word)
                .then_some(word),
            Form::Compare { pictures, none } => {
                if pictures.get(self.right).is_some_and(|right| right == word) {
                    Some(SENT)
                } else {
                    (none == word || pictures.iter().any(|name| name == word)).then_some(word)
                }
            }
            Form::Picture { .. } | Form::Slider => None,
        };
        if let Some(word) = answer {
            let parts = step.about().into_iter();
            let facts = parts.map(|part| Fact::answered(&ask.name, part, word));
            let facts: Vec<_> = facts.collect();
            self.outcome.facts.extend(facts);
            self.forward();
        }
    }

    /// The operator pressed `lights` in the picture.
    pub fn press(&mut self, lights: &[String]) {
        let Some(Now::Ask { step, ask }) = self.now() else {
            return;
        };
        let Form::Picture { shows, .. } = ask.form else {
            return;
        };
        // A light that the desk still lights has to glow: its answer is no fault of the light.
        let sends = |light: &str| {
            let mut facts = self.outcome.facts.iter();
            facts.any(|fact| {
                fact.name == LEVEL && fact.part == light && fact.value > Value::Number(0.0)
            })
        };
        let word = |light: &str| {
            if !lights.iter().any(|pressed| pressed == light) {
                "no"
            } else if shows == Shows::Lit && sends(light) {
                SENT
            } else {
                "yes"
            }
        };
        let facts: Vec<_> = match (shows, &step.part) {
            (Shows::One, Some(it)) => {
                let says = match lights {
                    [one] if one == it => SENT.to_owned(),
                    [] => "none".to_owned(),
                    _ => lights.join(" and "),
                };
                vec![Fact::answered(&ask.name, it, &says)]
            }
            _ => (self.pictured(shows).into_iter())
                .map(|light| Fact::answered(&ask.name, light, word(light)))
                .collect(),
        };
        self.outcome.facts.extend(facts);
        self.forward();
    }

    /// The operator says that the lights are as bright as `percent`. The fact is how far this is
    /// from what the desk sent.
    pub fn slide(&mut self, percent: u8) {
        let Some(Now::Ask { step, ask }) = self.now() else {
            return;
        };
        let (Form::Slider, Some(Shine::Dim(sent))) = (&ask.form, step.light) else {
            return;
        };
        let far = Value::Number(f64::from(percent.abs_diff(sent)));
        let parts = step.about().into_iter();
        let facts = parts.map(|part| Fact::said(&ask.name, part, far.clone()));
        let facts: Vec<_> = facts.collect();
        self.outcome.facts.extend(facts);
        self.forward();
    }

    /// The operator did not see what the question asks.
    pub fn unseen(&mut self) {
        if let Some(Now::Ask { .. }) = self.now() {
            self.outcome.missing.push("You did not see it.".to_owned());
            self.forward();
        }
    }

    /// The operator says that nothing changed, or tries again.
    pub fn nothing(&mut self, changed: bool) {
        if matches!(self.phase, Phase::Do { .. }) {
            self.phase = Phase::Do { stuck: !changed };
        }
    }

    /// What the desk waits for and did not see.
    pub fn not_seen(&self) -> Option<String> {
        let it = self.it().unwrap_or_default();
        let until = self.steps.get(self.at)?.until?.in_words(it);
        Some(format!("The desk did not see: {until}."))
    }

    /// The end of a step whose event did not come. A step that waits for a return says that this
    /// is a fault.
    pub fn never(&mut self) {
        let Some(Now::Do { step, stuck: true }) = self.now() else {
            return;
        };
        if step.never.is_some() {
            self.outcome.expects.it = step.turn.it.clone();
            self.outcome.never = true;
        } else {
            self.outcome.missing.extend(self.not_seen());
        }
        self.phase = Phase::Ended;
    }

    /// The operator ends the check.
    pub fn end(&mut self) {
        if self.now().is_some() {
            let why = "You ended the check before its last step.".to_owned();
            self.outcome.missing.push(why);
            self.phase = Phase::Ended;
        }
    }
}

/// A line of the file of the results: only facts, and no result.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Entry {
    /// The end of a run, at a time in ms since 1970.
    Ended {
        check: String,
        at: u64,
        outcome: Outcome,
        /// The commit of the engine. `None` for a development build.
        #[serde(default)]
        build: Option<String>,
    },
    /// The operator accepts the answers of a part that the rule `rule` finds.
    Accepted {
        check: String,
        rule: String,
        part: String,
    },
    /// The operator said if the show of tonight needs a part.
    Tonight {
        part: String,
        needed: String,
        at: u64,
    },
    /// The normal work gave an event for a check.
    Left { check: String, memory: Memory },
    /// The operator pressed Keep this, or said what was wrong then.
    Marked(Mark),
    /// The switch for the facts of the normal work.
    Facts { on: bool },
}

/// A press on Keep this.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub struct Mark {
    pub at: u64,
    /// The names of the cue stacks that played.
    pub plays: Vec<String>,
    /// The last bytes that each output sent, in hexadecimal.
    pub outputs: BTreeMap<String, String>,
    /// What the operator said was wrong. `None` until he does.
    pub said: Option<String>,
}

/// The facts of a check now.
#[derive(Clone, Debug, PartialEq)]
pub struct Kept {
    pub at: u64,
    pub outcome: Outcome,
    pub build: Option<String>,
    accepted: Vec<(String, String)>,
}

/// The facts of each check and what waits for the operator, from the entries of the file in their
/// order.
pub struct Results {
    checks: BTreeMap<String, Kept>,
    /// For each check at most 1 memory: the newest one.
    left: BTreeMap<String, Memory>,
    /// Each press on Keep this with no answer, the oldest first.
    marks: Vec<Mark>,
    /// Doctor keeps facts of the normal work.
    facts: bool,
}

impl Default for Results {
    fn default() -> Self {
        Self {
            checks: BTreeMap::new(),
            left: BTreeMap::new(),
            marks: Vec::new(),
            facts: true,
        }
    }
}

impl Results {
    pub fn get(&self, check: &str) -> Option<&Kept> {
        self.checks.get(check)
    }

    /// What the normal work gave for `check` and the operator did not answer.
    pub fn left(&self, check: &str) -> Option<&Memory> {
        self.left.get(check)
    }

    pub fn marks(&self) -> &[Mark] {
        &self.marks
    }

    pub fn facts(&self) -> bool {
        self.facts
    }

    pub fn add(&mut self, checks: &Checks, entry: Entry) {
        match entry {
            Entry::Ended {
                check,
                at,
                outcome,
                build,
            } => {
                let left = self.left.get(&check).map(|memory| memory.at);
                if left.is_some() && left == outcome.memory {
                    self.left.remove(&check);
                }
                let new = Kept {
                    at,
                    outcome,
                    build,
                    accepted: Vec::new(),
                };
                let found = checks.get(&check);
                let kept = match self.checks.remove(&check) {
                    Some(before) => merged(found, before, new),
                    None => new,
                };
                self.checks.insert(check, kept);
            }
            Entry::Accepted { check, rule, part } => {
                if let Some(kept) = self.checks.get_mut(&check) {
                    kept.accepted.push((rule, part));
                }
            }
            // It counts only for its evening, in the memory of the engine.
            Entry::Tonight { .. } => {}
            Entry::Left { check, memory } => {
                self.left.insert(check, memory);
            }
            Entry::Marked(mark) => {
                self.marks.retain(|before| before.at != mark.at);
                if mark.said.is_none() {
                    self.marks.push(mark);
                }
            }
            Entry::Facts { on } => self.facts = on,
        }
    }
}

/// The facts of a new run of `check` after those `before`. A run with no fact says nothing new.
/// With `by_light` each light keeps its newest facts. A run from the memory of the operator is of 1
/// output, so the other outputs of the check keep theirs.
fn merged(check: Option<&Check>, mut before: Kept, mut new: Kept) -> Kept {
    if new.outcome.facts.is_empty() && !new.outcome.never {
        return before;
    }
    let (memory, own) = (new.outcome.memory, &new.outcome.expects.outputs);
    let not_asked = |turn: &&Turn| memory.is_some() && own.iter().all(|own| own.it != turn.it);
    let others = before.outcome.expects.outputs.iter().filter(not_asked);
    let others: Vec<Turn> = others.cloned().collect();
    if let Some(check) = check.filter(|check| check.by_light || !others.is_empty()) {
        let has = |part: &str, name: Option<&str>| {
            let mut facts = new.outcome.facts.iter();
            facts.any(|fact| fact.part == part && name.is_none_or(|name| fact.name == name))
        };
        let answered = |part: &str| check.questions().any(|ask| has(part, Some(&ask.name)));
        let old = &mut before.outcome;
        old.facts.retain(|fact| !has(&fact.part, Some(&fact.name)));
        before.accepted.retain(|(_, part)| !has(part, None));
        // An answer keeps the way that its light had then.
        old.expects.rig.retain(|part, _| !answered(part));
        new.accepted = before.accepted;
        old.facts.append(&mut new.outcome.facts);
        new.outcome.facts = core::mem::take(&mut old.facts);
        new.outcome.expects.rig.append(&mut old.expects.rig);
        new.outcome.expects.outputs.extend(others);
    }
    new
}

/// The word of a result.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Verdict {
    /// Each expected fact is there, and no rule finds a fault.
    Right,
    #[serde(rename = "Not right")]
    NotRight,
    /// The operator accepted an answer that has no number.
    #[serde(rename = "Good enough")]
    GoodEnough,
    /// A fact is missing.
    #[serde(rename = "Not known")]
    NotKnown,
}

/// What a rule says of one part.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Standing {
    Right,
    Fault,
    /// The operator accepted it.
    Accepted,
}

/// The result of the facts of a check.
pub struct Judged {
    pub verdict: Verdict,
    pub rules: Vec<JudgedRule>,
    /// Each fact that is missing, as a sentence.
    pub missing: Vec<String>,
    /// Each rule that the rig cannot use, and why.
    pub unused: Vec<String>,
    /// How far the proof goes.
    pub reach: &'static str,
}

/// A rule with the parts that it compared.
pub struct JudgedRule {
    pub name: String,
    pub says: String,
    pub open: Option<String>,
    /// Each limit that the operator can change.
    pub limits: Vec<JudgedLimit>,
    pub parts: Vec<JudgedPart>,
}

/// A limit that counts for a rule.
pub struct JudgedLimit {
    /// Its unit is as the operator reads it beside the number, such as `of 10`.
    pub limit: Limit,
    /// It is the first number of the desk.
    pub first: bool,
    /// The worst number of the check.
    pub measured: Option<f64>,
    /// The number that makes a fault right.
    pub allow: Option<f64>,
}

pub struct JudgedPart {
    pub part: String,
    pub standing: Standing,
    /// For a rule that compares more values of a part.
    pub many: Option<Many>,
    /// The value that counts: the worst of `many`, or the newest.
    value: Option<f64>,
}

/// The values of a part over a limit.
pub struct Many {
    pub over: usize,
    pub of: usize,
    pub worst: f64,
    pub middle: f64,
}

/// The middle one of `values`. Of 2 in the middle, the lower one, so that a few late values of a
/// small number change nothing.
fn middle(values: &[f64]) -> f64 {
    let mut values = values.to_vec();
    values.sort_by(f64::total_cmp);
    let at = values.len().saturating_sub(1) / 2;
    values.get(at).copied().unwrap_or(0.0)
}

/// The result of `kept`, the facts of `check`, with `limits`.
pub fn judge(check: &Check, kept: &Kept, limits: &Limits) -> Judged {
    let outcome = &kept.outcome;
    let (mut missing, mut unused) = (outcome.missing.clone(), Vec::new());
    let whole = missing.is_empty() && !outcome.never;
    let mut rules = Vec::new();
    if outcome.never {
        let says = check.steps.iter().find_map(|step| step.never.clone());
        rules.push(JudgedRule {
            name: "Nothing changed".to_owned(),
            says: says.unwrap_or_default(),
            open: None,
            limits: Vec::new(),
            parts: vec![JudgedPart {
                part: outcome.expects.it.clone().unwrap_or_default(),
                standing: Standing::Fault,
                many: None,
                value: None,
            }],
        });
    }
    for rule in &check.rules {
        let expected = outcome.expects.at(rule.at);
        let compares = match rule.at {
            Place::Other => !expected.is_empty(),
            Place::Output => rule.measure != APART || expected.len() > 1,
            Place::Light | Place::It | Place::Engine | Place::Need => true,
        };
        if !compares {
            unused.push(format!("{}: the rig has 1 output.", rule.name));
            continue;
        }
        let facts = outcome.facts.iter();
        let facts: Vec<&Fact> = facts.filter(|fact| fact.name == rule.measure).collect();
        let silent = (expected.into_iter()).filter(|part| facts.iter().all(|f| f.part != **part));
        for part in silent.filter(|_| whole) {
            let why = outcome.silent.get(part).map_or("no fact", String::as_str);
            let line = format!("{part}: {why}.");
            if !missing.contains(&line) {
                missing.push(line);
            }
        }
        rules.extend(rule.judge(&facts, &kept.accepted, limits));
    }
    let has = |standing| {
        let mut parts = rules.iter().flat_map(|rule| &rule.parts);
        parts.any(|part| part.standing == standing)
    };
    let looked = outcome.facts.iter().any(|fact| fact.by == By::Operator);
    Judged {
        verdict: if has(Standing::Fault) {
            Verdict::NotRight
        } else if !missing.is_empty() {
            Verdict::NotKnown
        } else if has(Standing::Accepted) {
            Verdict::GoodEnough
        } else {
            Verdict::Right
        },
        rules,
        missing,
        unused,
        reach: match (looked, outcome.memory) {
            (true, None) => "Up to the light. You looked at it.",
            (true, Some(_)) => "Up to the light, from your memory.",
            (false, _) => "Up to the output. Nobody looked at the lights.",
        },
    }
}

/// The values of a part, and for a `relative` rule each one as a number of times the usual value.
fn scaled(values: &[&Value], relative: bool) -> Vec<Value> {
    let numbers = values.iter().map(|value| match value {
        Value::Number(number) => *number,
        Value::Word(_) => 0.0,
    });
    let usual = middle(&numbers.collect::<Vec<_>>());
    let scaled = |value: &&Value| match value {
        Value::Number(number) if relative && usual > 0.0 => Value::Number(number / usual),
        Value::Number(_) | Value::Word(_) => (*value).clone(),
    };
    values.iter().map(scaled).collect()
}

impl CheckRule {
    /// Whether the operator can accept what it finds: it has no limit that he can change.
    fn accepts(&self) -> bool {
        self.limits().next().is_none()
    }

    /// The name of each limit that it reads.
    fn limits(&self) -> impl Iterator<Item = &str> {
        let limit = match &self.against {
            Against::Limit { name, .. } => Some(name.as_str()),
            Against::Value(_) => None,
        };
        limit.into_iter().chain(self.except.as_deref())
    }

    /// Compares each part of `facts`. `None` when a limit is not there: the parser refuses such a
    /// rule.
    fn judge(
        &self,
        facts: &[&Fact],
        accepted: &[(String, String)],
        limits: &Limits,
    ) -> Option<JudgedRule> {
        let (limit, against, relative) = match &self.against {
            Against::Value(value) => (None, value.clone(), false),
            Against::Limit { name, relative } => {
                let now = limits.now(name)?;
                (Some(now), Value::Number(now.0.value), *relative)
            }
        };
        let except = match &self.except {
            Some(name) => Some(limits.now(name)?),
            None => None,
        };
        let mut by_part: Vec<(&str, Vec<&Value>)> = Vec::new();
        for fact in facts {
            match by_part.iter_mut().find(|(part, _)| *part == fact.part) {
                Some((_, values)) => values.push(&fact.value),
                None => by_part.push((&fact.part, vec![&fact.value])),
            }
        }
        let parts: Vec<JudgedPart> = (by_part.into_iter())
            .filter_map(|(part, values)| {
                let values = scaled(&values, relative);
                let over = |value: &Value| self.is.finds(value, &against);
                let count = values.iter().filter(|value| over(value)).count();
                let numbers = values.iter().filter_map(|value| match value {
                    Value::Number(number) => Some(*number),
                    Value::Word(_) => None,
                });
                let numbers: Vec<f64> = numbers.collect();
                let worst = numbers.iter().copied().reduce(f64::max);
                let wrong = match except {
                    Some((allowed, _)) => count as f64 > allowed.value,
                    None => over(values.last()?),
                };
                let good = accepted
                    .iter()
                    .any(|(rule, at)| *rule == self.name && at == part);
                Some(JudgedPart {
                    part: part.to_owned(),
                    standing: if !wrong {
                        Standing::Right
                    } else if good && self.accepts() {
                        Standing::Accepted
                    } else {
                        Standing::Fault
                    },
                    many: except.and(worst).map(|worst| Many {
                        over: count,
                        of: values.len(),
                        worst,
                        middle: middle(&numbers),
                    }),
                    value: except.map_or(numbers.last().copied(), |_| worst),
                })
            })
            .collect();
        let fault = parts.iter().any(|part| part.standing == Standing::Fault);
        let judged = |(limit, first): (&Limit, bool), unit: String, measured: Option<f64>| {
            let allow = measured.filter(|_| fault);
            JudgedLimit {
                allow: allow.and_then(|value| limit.allowing(value)),
                limit: Limit {
                    unit,
                    ..limit.clone()
                },
                first,
                measured,
            }
        };
        let own = limit.map(|now| {
            let unit = if relative {
                "x usual".to_owned()
            } else {
                now.0.unit.clone()
            };
            let values = parts.iter().filter_map(|part| part.value);
            judged(now, unit, values.reduce(f64::max))
        });
        let except = except.and_then(|now| {
            let many = parts.iter().filter_map(|part| part.many.as_ref());
            let most = many.max_by_key(|many| many.over)?;
            Some(judged(
                now,
                format!("of {}", most.of),
                Some(most.over as f64),
            ))
        });
        Some(JudgedRule {
            name: self.name.clone(),
            says: self.says.clone(),
            open: self.open.clone(),
            limits: own.into_iter().chain(except).collect(),
            parts,
        })
    }
}

impl Check {
    /// Whether the operator can accept what the rule `rule` finds.
    pub fn accepts(&self, rule: &str) -> bool {
        let mut rules = self.rules.iter();
        self.steps.iter().any(|step| step.ask.is_some())
            && rules.any(|each| each.name == rule && each.accepts())
    }

    /// The facts of the show of tonight: what the operator said of each part that is not there.
    pub fn tonight<'a>(&self, answers: impl Iterator<Item = (&'a str, &'a str)>) -> Kept {
        let name = self.ask.as_ref().map_or("", |ask| &ask.name);
        let facts = answers.map(|(part, word)| Fact::answered(name, part, word));
        Kept {
            at: 0,
            outcome: Outcome {
                facts: facts.collect(),
                ..Outcome::default()
            },
            build: None,
            accepted: Vec::new(),
        }
    }
}
