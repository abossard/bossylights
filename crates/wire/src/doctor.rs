//! Doctor (DOCTOR): what the operator does there, and what the desk window shows. The engine makes
//! each result and each sentence.

use alloc::boxed::Box;
use alloc::string::String;
use alloc::vec::Vec;
use engine_core::Real;
use projection::check::{Standing, Verdict};
use serde::{Deserialize, Serialize};

/// What the hand did in Doctor. An act that does not fit the step changes nothing.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorAct {
    /// Start of the check with this `id`.
    Start { check: String },
    /// The answer to "Is this a rehearsal?".
    Rehearsal { yes: bool },
    /// The operator permits the light of Doctor in the check that runs.
    Light,
    /// The answer to the question of the step `place` ([`DoctorStep::place`]). An answer that comes
    /// after its step changes nothing.
    Answer {
        place: String,
        #[cfg_attr(feature = "ts", ts(inline))]
        value: DoctorAnswer,
    },
    /// The operator did not see what the question of the step `place` asks.
    Unseen { place: String },
    /// Nothing changed after what the operator did.
    Nothing,
    /// The operator tries the step again.
    Again,
    /// The run ends, because nothing changed.
    Never,
    /// End step.
    End,
    /// Whether the show of tonight needs the part `part`: `value` is one of the answers.
    Need { part: String, value: String },
    /// The operator allows another number, for each check with this limit.
    Allow { limit: String, value: Real },
    /// The operator accepts what a rule finds.
    Accept {
        check: String,
        rule: String,
        part: String,
    },
    /// The operator opens Doctor: the desk decides what it can decide alone from the normal work.
    Look,
    /// The operator answers the questions of the check with this `id` from his memory.
    Remember { check: String },
    /// Keep this: the operator marks this moment for later.
    Keep,
    /// What was wrong at the moment `at` that the operator marked: one of the answers.
    Say {
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        at: u64,
        value: String,
    },
    /// Doctor keeps facts of the normal work, or not.
    Facts { on: bool },
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorAnswer {
    /// One of the answers of the question.
    Choice(String),
    /// The name of each light that he pressed in the picture.
    Lights(Vec<String>),
    /// How bright the lights are, in percent.
    Percent(u8),
    /// The time of each tap, in ms since 1970.
    Taps(#[cfg_attr(feature = "ts", ts(type = "Array<number>"))] Vec<u64>),
}

/// Doctor, as each desk window shows it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Doctor {
    /// The 1 thing that is open, for the button Doctor.
    pub open: String,
    /// PERFORM is on, so Doctor only reads.
    pub reads: bool,
    /// The engine cannot write the results: they end with the engine.
    pub unwritten: bool,
    /// Each line that stays until the desk is as before a check.
    pub stays: Vec<String>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub now: DoctorNow,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub tonight: DoctorTonight,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub checks: Vec<DoctorCheck>,
    /// The `id` of the check of a rehearsal that comes next.
    pub next: Option<String>,
    /// The faults that the desk found alone in the normal work.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub found: Vec<DoctorFound>,
    /// What the normal work left for later, the newest one last.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub later: Vec<DoctorLater>,
    /// Doctor keeps facts of the normal work.
    pub facts: bool,
    /// The commit of the engine. `None` for a development build.
    pub build: Option<String>,
}

/// A fault that the desk found alone.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorFound {
    /// The `id` and the name of its check.
    pub id: String,
    pub name: String,
    pub says: String,
}

/// Something of the normal work that waits for the operator.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorLater {
    /// The time in ms since 1970.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub at: u64,
    pub says: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub what: DoctorLeft,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorLeft {
    /// The check with this `id` has questions about it.
    Check(String),
    /// A press on Keep this: what played then, and the question.
    Mark {
        plays: String,
        #[cfg_attr(feature = "ts", ts(inline))]
        question: DoctorQuestion,
    },
}

/// What the operator does in Doctor now.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorNow {
    /// No check runs.
    Nothing,
    /// "Is this a rehearsal?", before the check `name`.
    Rehearsal {
        name: String,
        /// What the check can take away.
        can: String,
        /// What plays now.
        plays: String,
    },
    Step(#[cfg_attr(feature = "ts", ts(inline))] Box<DoctorStep>),
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorStep {
    /// The name of the check.
    pub name: String,
    /// Which step or which light it is, and how many there are.
    pub place: String,
    /// What the operator does. `None` once the desk saw it.
    pub does: Option<String>,
    pub look: String,
    /// What the desk waits for, or what it saw. `None` when only the answer ends the step.
    pub until: Option<String>,
    /// The button that permits the light of Doctor, before the step.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub permit: Option<DoctorPermit>,
    /// What the desk saw in this step that does not end it.
    pub others: Vec<String>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub stuck: Option<DoctorStuck>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub question: Option<DoctorQuestion>,
    /// The time of what the desk saw, in ms since 1970, when the operator answers from his memory.
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub memory: Option<u64>,
}

/// The press that permits the light of Doctor 1 time.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorPermit {
    pub button: String,
    /// What Doctor does with the lights.
    pub says: String,
    /// Why Doctor can have no light now.
    pub off: Option<String>,
}

/// After "Nothing changed".
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorStuck {
    /// What the desk did not see.
    pub missing: String,
    /// What to try.
    pub tries: Option<String>,
    /// The result of an end now.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub ends: Verdict,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorQuestion {
    pub text: String,
    /// The answer of an operator who saw or heard nothing.
    pub unseen: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub form: DoctorForm,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorForm {
    /// The names of the lights to press, in the order of the rig, and the answer with none.
    Picture { lights: Vec<String>, none: String },
    /// Each answer: its word and its text.
    Choice(Vec<(String, String)>),
    /// 2 pictures of the lights from the top to the bottom, each with its name and its colours, and
    /// the answer that no picture is right.
    Compare {
        pictures: Vec<(String, Vec<String>)>,
        none: String,
    },
    /// The light of a square, in percent.
    Slider,
    /// So many taps. `again`: why the operator taps again.
    Tap { times: usize, again: Option<String> },
}

/// The show of tonight.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorTonight {
    /// The desk asks if the show needs a part that is not there.
    Question {
        part: String,
        #[cfg_attr(feature = "ts", ts(inline))]
        question: DoctorQuestion,
    },
    /// A part is not there.
    NotRight(#[cfg_attr(feature = "ts", ts(inline))] DoctorResult),
    /// The normal work gave the facts of the check with this `id`. Only its questions are open.
    Remembered {
        check: String,
        #[cfg_attr(feature = "ts", ts(type = "number"))]
        at: u64,
        says: String,
        questions: usize,
    },
    /// This check has a fault or is open.
    Check(String),
    /// Nothing is open. `says` has what the desk knows of the parts and of the lights.
    Ready { says: String },
}

/// A check in the list of all checks.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorCheck {
    pub id: String,
    pub name: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub group: DoctorGroup,
    /// What is new for the operator, while he has to do it. For a check that the desk decides
    /// alone, what it needs.
    pub news: Option<String>,
    /// How long it takes the operator.
    pub time: String,
    /// What the operator does, step by step. Empty for a check with no step.
    pub does: Vec<String>,
    /// What the check can take away, and what plays now.
    pub can: String,
    /// The output that is necessary for the check and is not there.
    pub away: Option<String>,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub result: Option<DoctorResult>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum DoctorGroup {
    #[serde(rename = "Before the show")]
    Show,
    Rehearsal,
    /// It has no step and no question.
    #[serde(rename = "The desk alone")]
    Alone,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorResult {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub verdict: Verdict,
    /// The end of the run, in ms since 1970. `None` for the show of tonight, which counts now.
    #[cfg_attr(feature = "ts", ts(type = "number | null"))]
    pub at: Option<u64>,
    /// How far the proof goes.
    pub reach: String,
    /// The build that gave the facts.
    pub build: String,
    /// The rules that find a fault, and those with a limit.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub rules: Vec<DoctorRule>,
    /// Each part with no fact.
    pub missing: Vec<String>,
    /// Each rule that the rig cannot use.
    pub unused: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorRule {
    pub name: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub parts: Vec<DoctorPart>,
    /// Each limit of the rule. The operator can change it.
    #[cfg_attr(feature = "ts", ts(inline))]
    pub limits: Vec<DoctorLimit>,
    /// The layout that has the setting to change.
    pub open: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorPart {
    pub part: String,
    /// What the rule says of the part, as a sentence.
    pub says: String,
    #[cfg_attr(feature = "ts", ts(inline))]
    pub standing: Standing,
    /// The operator can accept it.
    pub accept: bool,
}

/// The allowed number of a rule.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct DoctorLimit {
    pub name: String,
    pub value: f64,
    /// The words after the number, such as `ms` or `of 10`.
    pub unit: String,
    pub from: f64,
    pub to: f64,
    pub step: f64,
    /// It is the first number of the desk, and not a number of the operator.
    pub first: bool,
    /// The worst number of this check.
    pub measured: Option<f64>,
    /// The number that makes the fault right.
    pub allow: Option<f64>,
}
