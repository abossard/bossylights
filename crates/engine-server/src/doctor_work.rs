//! What Doctor takes from the normal work (DOCTOR): the events that fit a step of a check, for the
//! memory of the operator, and the numbers of a check that the desk decides alone.
//!
//! ```text
//! pictures --> Listeners, a Watch for each check with `memory` --> events --> Memory (check.rs)
//! the thread "records" --> presses and findings --> outcome --> Outcome (check.rs)
//! ```

use crate::Picture;
use crate::doctor_watch::{Named, Watch, outputs, outputs_of};
use engine::Sends;
use engine_core::record::{Part, number};
use projection::Worked;
use projection::check::{Check, Checks, ENGINE, Event, Expects, Fact, Moment, Outcome};

/// The rule of the view Engine for an output that does not get each frame.
pub(crate) const MISSES: &str = "Misses frames";
/// The rule of the view Engine for engine frames that come late.
const BUSY: &str = "Computer is busy";

/// A check that hears the normal work.
pub(crate) struct Listener {
    pub check: String,
    pub it: Option<Named>,
    pub watch: Watch,
}

/// A listener for each check that keeps something for the memory of the operator. A check on an
/// output has one for each output of its kind, and none when the show has no such output.
pub(crate) fn listeners(checks: &Checks, picture: &Picture, sends: &Sends) -> Vec<Listener> {
    let hears = |check: &&Check| check.when.contains(&Moment::Memory);
    let listeners = |check: &Check| {
        let listener = |it: Option<Named>| Listener {
            check: check.id.clone(),
            it,
            watch: Watch::of_normal_work(picture, sends, check, it.as_slice()),
        };
        let its = outputs_of(picture, check).into_iter().map(Some);
        let its: Vec<_> = its.chain(check.on.is_none().then_some(None)).collect();
        its.into_iter().map(listener).collect::<Vec<_>>()
    };
    checks.iter().filter(hears).flat_map(listeners).collect()
}

/// Something that a listener heard.
pub(crate) struct Heard {
    pub check: String,
    pub it: Option<Named>,
    pub event: Event,
    pub expects: Expects,
    /// When the device of the output went, in engine time.
    pub lost_at: Option<std::time::Duration>,
}

impl Listener {
    /// What is new in `picture`.
    pub(crate) fn hear(&mut self, picture: &Picture, sends: &Sends) -> Vec<Heard> {
        let events = self.watch.see(picture, sends, None).into_iter();
        let heard = events.map(|event| Heard {
            check: self.check.clone(),
            it: self.it,
            event,
            expects: self.watch.expects(picture),
            lost_at: self.watch.lost_at(None),
        });
        heard.collect()
    }
}

/// The facts of `check`, which the desk decides alone. `lost` counts the records that nobody read
/// in time. `None` while the desk has fewer presses than the check needs.
pub(crate) fn outcome(
    check: &Check,
    picture: &Picture,
    worked: &Worked,
    lost: u64,
) -> Option<Outcome> {
    let shown: Vec<Named> = outputs(picture).collect();
    let (mut facts, mut missing) = (Vec::new(), Vec::new());
    let mut put = |name: &str, part: &str, value: f64| {
        if check.measures(name) {
            facts.push(Fact::measured(name, part, value));
        }
    };
    if check.measures("after") {
        let needs = check.last.as_ref().map_or(0, |(count, _)| *count);
        let from = worked.presses.len().checked_sub(needs)?;
        for way in worked.presses.iter().skip(from) {
            let first = way.iter().map(|&(_, after)| after).fold(f64::MAX, f64::min);
            for &(part, after) in way {
                let mut outputs = shown.iter();
                let Some(output) = outputs.find(|output| Part::output(output.number) == part)
                else {
                    continue;
                };
                put("after", &output.name(), after);
                put("apart", &output.name(), after - first);
            }
        }
    }
    for output in &shown {
        // With no such rule the output has no fact, and `judge` says it.
        if let Some(misses) = worked.found(MISSES, Part::output(output.number)) {
            put("missed", &output.name(), f64::from(misses));
        }
    }
    match worked.found(BUSY, Part::ENGINE) {
        Some(busy) => put("busy", ENGINE, f64::from(busy)),
        None if check.measures("busy") => {
            missing.push(format!("The view Engine has no rule {BUSY}."));
        }
        None => {}
    }
    put("lost", ENGINE, f64::from(number(lost)));
    let has = |output: &&Named| {
        output.runs(picture) || facts.iter().any(|fact| fact.part == output.name())
    };
    let others = shown.iter().filter(has).map(|output| output.name());
    Some(Outcome {
        expects: Expects {
            others: others.collect(),
            ..Expects::default()
        },
        facts,
        missing,
        ..Outcome::default()
    })
}
