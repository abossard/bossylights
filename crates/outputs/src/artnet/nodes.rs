//! The nodes on the network, as their ArtPollReplies say. A calculation: the time comes
//! in as an argument.
//!
//! | node \ event | reply | expire, last reply 3 s or less ago | expire, more than 3 s |
//! |---|---|---|---|
//! | Unknown | Seen | Unknown | Unknown |
//! | Seen | Seen, its new ports | Seen | Gone |
//! | Gone | Seen, its new ports | Gone | Gone |

use super::PortAddress;
use super::poll::Reply;
use std::collections::BTreeMap;
use std::net::{Ipv4Addr, SocketAddrV4};
use std::time::{Duration, Instant};

/// A node that has not replied for longer than this is gone.
pub(crate) const GONE_AFTER: Duration = Duration::from_secs(3);

/// Whether a node still answers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Presence {
    /// It replied in the last 3 s: it gets the universes it lists.
    Seen,
    /// It stopped replying: it gets nothing.
    Gone,
}

/// A node, or another controller, as the network last said.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Node {
    pub ip: Ipv4Addr,
    /// Which part of a node with more than 4 ports, 1 for the root.
    pub bind_index: u8,
    pub short_name: String,
    pub long_name: String,
    /// The Port-Addresses its ports output.
    pub outputs: Vec<PortAddress>,
    pub presence: Presence,
}

/// Where one universe goes: a Seen node that lists its Port-Address.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Subscriber {
    pub port_address: u16,
    pub to: SocketAddrV4,
}

/// A node's state. Not in the table is Unknown.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum State {
    Seen { at: Instant },
    Gone,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Event {
    /// It replied at this time.
    Reply(Instant),
    /// The clock says this time.
    Expire(Instant),
}

/// The one transition function of a node. `None` is Unknown.
fn next(state: Option<State>, event: Event) -> Option<State> {
    match (state, event) {
        (_, Event::Reply(at)) => Some(State::Seen { at }),
        (Some(State::Seen { at }), Event::Expire(now))
            if now.saturating_duration_since(at) > GONE_AFTER =>
        {
            Some(State::Gone)
        }
        (same, Event::Expire(_)) => same,
    }
}

/// Every node the network told of, keyed by IP and BindIndex.
#[derive(Default)]
pub(crate) struct Nodes {
    table: BTreeMap<(Ipv4Addr, u8), (Reply, State)>,
}

impl Nodes {
    /// A node replied at `now`.
    pub(crate) fn heard(&mut self, reply: Reply, now: Instant) {
        let key = (reply.ip, reply.bind_index);
        let before = self.table.get(&key).map(|(_, state)| *state);
        if let Some(state) = next(before, Event::Reply(now)) {
            self.table.insert(key, (reply, state));
        }
    }

    /// The clock says `now`: a node silent for longer than 3 s is gone. Whether one went.
    pub(crate) fn expire(&mut self, now: Instant) -> bool {
        let mut changed = false;
        for (_, state) in self.table.values_mut() {
            if let Some(after) = next(Some(*state), Event::Expire(now)) {
                changed |= after != *state;
                *state = after;
            }
        }
        changed
    }

    /// Every node, ordered by IP and BindIndex.
    pub(crate) fn list(&self) -> Vec<Node> {
        self.table
            .values()
            .map(|(reply, state)| Node {
                ip: reply.ip,
                bind_index: reply.bind_index,
                short_name: reply.short_name.clone(),
                long_name: reply.long_name.clone(),
                outputs: reply.outputs.clone(),
                presence: match state {
                    State::Seen { .. } => Presence::Seen,
                    State::Gone => Presence::Gone,
                },
            })
            .collect()
    }

    /// Where each Port-Address goes: every Seen node that lists it, at `port`. Sorted, once
    /// each.
    pub(crate) fn subscribers(&self, port: u16) -> Vec<Subscriber> {
        let mut subscribers: Vec<_> = self
            .table
            .values()
            .filter(|(_, state)| matches!(state, State::Seen { .. }))
            .flat_map(|(reply, _)| {
                reply.outputs.iter().map(|output| Subscriber {
                    port_address: output.get(),
                    to: SocketAddrV4::new(reply.ip, port),
                })
            })
            .collect();
        subscribers.sort_unstable();
        subscribers.dedup();
        subscribers
    }
}
