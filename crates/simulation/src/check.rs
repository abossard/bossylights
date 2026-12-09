//! The invariants of `model/Slice.tla` as runtime checks on a trace
//! (`research/simulation-testing.md`). The checker counts the sends and the takes of each hand,
//! and takes each command into the reference model.

use crate::model::{Command, Model, PLAYS};
use crate::trace::{Event, Observation, Reply};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec::Vec;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// An invariant or property of `model/Slice.tla`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Invariant {
    /// Each command is a slice command. Each slot is below `PLAYS`, each look of a play is saved.
    TypeOK,
    /// Each hand gets one reply for each command, in send order, of the kind that the reference
    /// model gives. The generations of the `Started` replies of one hand rise.
    RepliesInSendOrder,
    /// Dark is the latch or a hold. When lit, the light is the look of a play under Master, on
    /// both pixels.
    FrameIsAFunctionOfState,
    /// When dark, each light byte is 0.
    BlackoutDark,
    /// Master is the level of the last `SetMaster`. Blackout and the latch keep it.
    MasterKeptUnderBlackout,
    /// A refused command counts no generation up. A picture after refusals only is equal to the
    /// picture before.
    RefusalChangesNothing,
    /// No `Started` reply and no play has generation 0.
    GenerationNeverZero,
    /// No two `Started` replies have the same slot and generation.
    PlayIdsUnique,
    /// The play with the highest generation has the look of the latest press. When lit, the
    /// light shows this look under Master.
    LatestPressWins,
}

/// The first broken invariant of a trace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Failure {
    pub invariant: Invariant,
    /// The index of the event in the trace, from 0.
    pub event: usize,
    pub expected: Value,
    pub actual: Value,
}

/// Reads a trace event by event. It checks the invariants after each event.
#[derive(Debug)]
pub struct Checker {
    model: Model,
    hands: BTreeMap<u8, Hand>,
    started: BTreeSet<(u8, u32)>,
    picture: Option<Observation>,
    /// The takes since the last tick: `None` for no take, `Some(true)` for refusals only.
    refusals_only: Option<bool>,
    events: usize,
}

/// What the checker counts for one hand.
#[derive(Debug, Default)]
struct Hand {
    sent: Vec<Command>,
    taken: usize,
    /// The generation of the last `Started` reply.
    generation: u32,
}

/// A broken invariant, the expected and the actual value.
type Broken = (Invariant, Value, Value);

impl Checker {
    /// A checker for a setup with these saved looks: each look and the bytes of its pixel.
    pub fn new(looks: &[(u16, [u8; 3])]) -> Self {
        Self {
            model: Model::new(looks),
            hands: BTreeMap::new(),
            started: BTreeSet::new(),
            picture: None,
            refusals_only: None,
            events: 0,
        }
    }

    /// Reads one more event. Gives the first broken invariant.
    pub fn see(&mut self, event: &Event) -> Result<(), Failure> {
        let index = self.events;
        self.events += 1;
        match event {
            Event::Send { hand, n, command } => self.send(*hand, *n, command),
            Event::TakeHead { hand, n, reply } => self.take(*hand, *n, *reply),
            Event::Tick(picture) => self.tick(picture),
            Event::Drop { hand } => {
                self.model.drop_hand(*hand);
                self.refusals_only = Some(false);
                Ok(())
            }
        }
        .map_err(|(invariant, expected, actual)| Failure {
            invariant,
            event: index,
            expected,
            actual,
        })
    }

    fn send(&mut self, hand: u8, n: usize, command: &Value) -> Result<(), Broken> {
        let read = Command::read(command)
            .ok_or_else(|| broken(Invariant::TypeOK, "a slice command", command))?;
        let hand = self.hands.entry(hand).or_default();
        let next = hand.sent.len() + 1;
        holds(Invariant::RepliesInSendOrder, n == next, next, n)?;
        hand.sent.push(read);
        Ok(())
    }

    fn take(&mut self, hand: u8, n: usize, reply: Reply) -> Result<(), Broken> {
        if let Reply::Started { slot, generation } = reply {
            holds(
                Invariant::TypeOK,
                usize::from(slot) < PLAYS,
                ("below", PLAYS),
                slot,
            )?;
            holds(
                Invariant::GenerationNeverZero,
                generation != 0,
                "not 0",
                generation,
            )?;
            holds(
                Invariant::PlayIdsUnique,
                self.started.insert((slot, generation)),
                "a new play",
                (slot, generation),
            )?;
        }
        let id = hand;
        let hand = self.hands.entry(id).or_default();
        let next = hand.sent.get(hand.taken).map(|_| hand.taken + 1);
        let Some(command) = hand
            .sent
            .get(hand.taken)
            .copied()
            .filter(|_| next == Some(n))
        else {
            return Err(broken(Invariant::RepliesInSendOrder, next, n));
        };
        let expected = self.model.take(id, command);
        let kind = matches!(
            (expected, reply),
            (Reply::Started { .. }, Reply::Started { .. })
        ) || expected == reply;
        holds(Invariant::RepliesInSendOrder, kind, expected, reply)?;
        if let (
            Reply::Started {
                generation: model, ..
            },
            Reply::Started { generation, .. },
        ) = (expected, reply)
        {
            holds(
                Invariant::RepliesInSendOrder,
                generation > hand.generation,
                ("above", hand.generation),
                generation,
            )?;
            holds(
                Invariant::RefusalChangesNothing,
                generation == model,
                model,
                generation,
            )?;
            hand.generation = generation;
        }
        hand.taken += 1;
        self.refusals_only =
            Some(self.refusals_only.unwrap_or(true) && matches!(reply, Reply::Refused { .. }));
        Ok(())
    }

    fn tick(&mut self, picture: &Observation) -> Result<(), Broken> {
        for play in &picture.plays {
            let typed = usize::from(play.slot) < PLAYS && self.model.saved(play.look);
            holds(Invariant::TypeOK, typed, "a saved look below PLAYS", play)?;
        }
        for play in &picture.plays {
            holds(
                Invariant::GenerationNeverZero,
                play.generation != 0,
                "not 0",
                play,
            )?;
        }
        if picture.dark {
            holds(
                Invariant::BlackoutDark,
                picture.light.iter().all(|&byte| byte == 0),
                "each byte 0",
                picture.light,
            )?;
        }
        if let Some(taken) = picture.taken {
            holds(
                Invariant::FrameIsAFunctionOfState,
                taken == picture.light,
                picture.light,
                taken,
            )?;
        }
        let held = picture.latched || picture.holders > 0;
        holds(
            Invariant::FrameIsAFunctionOfState,
            picture.dark == held,
            held,
            picture.dark,
        )?;
        if !picture.dark {
            let looks: Vec<Option<u16>> = if picture.plays.is_empty() {
                Vec::from([None])
            } else {
                picture.plays.iter().map(|play| Some(play.look)).collect()
            };
            let frames: Vec<[u8; 6]> = looks
                .iter()
                .map(|&look| self.model.frame(look, picture.master))
                .collect();
            holds(
                Invariant::FrameIsAFunctionOfState,
                frames.contains(&picture.light),
                frames,
                picture.light,
            )?;
        }
        if let (Some(true), Some(before)) = (self.refusals_only, &self.picture) {
            holds(
                Invariant::RefusalChangesNothing,
                before == picture,
                before,
                picture,
            )?;
        }
        let pressed = self.model.pressed();
        let winner = picture
            .plays
            .iter()
            .max_by_key(|play| play.generation)
            .map(|play| play.look);
        holds(
            Invariant::LatestPressWins,
            winner == pressed,
            pressed,
            winner,
        )?;
        if !picture.dark {
            let shown = self.model.frame(pressed, picture.master);
            holds(
                Invariant::LatestPressWins,
                shown == picture.light,
                shown,
                picture.light,
            )?;
        }
        let expected = self.model.expected();
        holds(
            Invariant::MasterKeptUnderBlackout,
            expected.master == picture.master,
            expected.master,
            picture.master,
        )?;
        self.picture = Some(picture.clone());
        self.refusals_only = None;
        self.model.wake();
        Ok(())
    }
}

/// `Ok` when `ok`. Otherwise the broken invariant with the expected and the actual value.
fn holds(
    invariant: Invariant,
    ok: bool,
    expected: impl Serialize,
    actual: impl Serialize,
) -> Result<(), Broken> {
    if ok {
        Ok(())
    } else {
        Err(broken(invariant, expected, actual))
    }
}

/// The broken invariant with the expected and the actual value.
fn broken(invariant: Invariant, expected: impl Serialize, actual: impl Serialize) -> Broken {
    (invariant, json!(expected), json!(actual))
}
