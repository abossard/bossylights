//! Follows a run of the real code through [`crate::path`]: which worlds can it be in after
//! each thing that it showed? When there is none, the real code did what the path does not
//! have, so the path is no true copy.

use crate::path::{Limits, May, World};
use crate::search::{AsItIs, print};
use crate::words::Seen;
use std::collections::{HashMap, HashSet};
use std::hash::BuildHasherDefault;
use std::rc::Rc;

/// One thing that a run showed.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Event {
    /// The operator begins this. It takes effect at some moment before its [`Event::Done`].
    Begins(Seen),
    Done,
    /// The front refused it: it never takes effect.
    Refused,
    /// This took effect now.
    Now(Seen),
    /// The device accepted a frame. The port thread can be faster than this event.
    Accepted(u8),
    /// The opener or the free thread tells the device that its route ends.
    RouteEnds,
}

/// The worlds that a run can be in, and what the operator began and is not in effect yet.
struct Places {
    worlds: Vec<(World, bool)>,
    begun: Option<Seen>,
    /// The operator began to stop the engine.
    stops: bool,
    /// Equal places have the same number.
    print: u64,
}

impl Places {
    fn new(worlds: Vec<(World, bool)>, begun: Option<Seen>, stops: bool) -> Self {
        // The order of the worlds says nothing.
        let each = worlds.iter().map(print);
        let print = each.fold(print(&(begun, stops)), u64::wrapping_add);
        Self {
            worlds,
            begun,
            stops,
            print,
        }
    }
}

pub struct Follower {
    limits: Limits,
    first: Rc<Places>,
    /// Equal places and an equal event have an equal answer: most runs begin alike.
    known: HashMap<(u64, Event), Rc<Places>>,
}

impl Follower {
    /// Within `limits` there is no [`May::Stop`]: the engine can stop when the run does so.
    pub fn new(limits: Limits) -> Self {
        let limits = limits.with(May::KeepOrder);
        let worlds = vec![(World::first(&limits), false)];
        Self {
            limits,
            first: Rc::new(Places::new(worlds, None, false)),
            known: HashMap::new(),
        }
    }

    /// How many different places with a next event the runs reached so far.
    pub fn reached(&self) -> usize {
        self.known.len()
    }

    /// The number of the first event that no order of the steps can show.
    pub fn stray(&mut self, events: &[Event]) -> Option<usize> {
        let mut places = Rc::clone(&self.first);
        for (at, event) in events.iter().enumerate() {
            let key = (places.print, *event);
            let after = match self.known.get(&key) {
                Some(after) => Rc::clone(after),
                None => {
                    let after = Rc::new(self.after(&places, *event));
                    self.known.insert(key, Rc::clone(&after));
                    after
                }
            };
            if after.worlds.is_empty() {
                return Some(at);
            }
            places = after;
        }
        None
    }

    fn after(&self, places: &Places, event: Event) -> Places {
        let (worlds, begun) = (&places.worlds, places.begun);
        match event {
            Event::Accepted(_) | Event::RouteEnds => {
                return Places::new(worlds.clone(), begun, places.stops);
            }
            Event::Begins(seen) => {
                let stops = places.stops || seen == Seen::Stopped;
                return Places::new(worlds.clone(), Some(seen), stops);
            }
            Event::Refused => {
                let worlds = worlds.iter().copied().filter(|(_, done)| !done);
                return Places::new(worlds.collect(), None, places.stops);
            }
            Event::Done | Event::Now(_) => {}
        }
        let limits = if places.stops {
            self.limits.with(May::Stop)
        } else {
            self.limits
        };
        // Every world that steps lead to which show nothing, and that take what is begun.
        let mut found = Prints::default();
        let mut open = worlds.clone();
        let mut shown = Vec::new();
        let mut known = Prints::default();
        let mut out = Vec::new();
        while let Some((mut world, done)) = open.pop() {
            // A step that nobody can disturb and that shows nothing is taken at once: many
            // worlds come to the same one in this way.
            while world.next(&limits, &mut out)
                && let [only] = &out[..]
                && only.act.seen().is_none()
            {
                world = only.world;
                out.clear();
            }
            let new = found.insert(print(&(world, done)));
            if new && done && event == Event::Done {
                shown.push((world, false));
            }
            for next in out.drain(..).filter(|_| new) {
                let seen = next.act.seen();
                let begins = !done && seen.is_some() && seen == begun;
                let to = (next.world, done || begins);
                if seen.is_none() || begins {
                    open.push(to);
                } else if seen.map(Event::Now) == Some(event) && known.insert(print(&to)) {
                    shown.push(to);
                }
            }
        }
        let begun = begun.filter(|_| event != Event::Done);
        Places::new(shown, begun, places.stops)
    }
}

/// Worlds by their print.
type Prints = HashSet<u64, BuildHasherDefault<AsItIs>>;
