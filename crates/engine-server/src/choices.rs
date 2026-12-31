//! What the operator can set on the fixtures that a connection watches (`Watch` with `choices`), and the
//! contents of the cues that it watches (`Watch` with `cue`).
//!
//! ```text
//! Watch --> Watches::watch --> Watching::next, on each new picture --> a message when a topic has another one
//! ```
//!
//! [`rig::choices`] calculates the controls once for each patch, and their values for each picture.
//! [`rig::contents`] calculates the lines of a cue when the cue or the patch is another one. The connection does
//! this work itself, so no thread that sends frames waits for it.

use crate::{HeldLight, Picture, held_byte, json};
use engine::Hand;
use engine_core::{Field, LightNumber};
use measure::{Summary, Times};
use rig::Patch;
use rig::choices::{ChoiceNow, Choices, Values};
use rig::contents::{Line, contents};
use show::{Show, What, Which};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::Instant;
use tokio::sync::watch;
use wire::{ChoiceShown, CueTopic, Reply, Watched as Topic};

type Topics = Arc<[Topic]>;

/// The topics of all connections, and the time that the engine needs for them.
#[derive(Default)]
pub(crate) struct Watches {
    clients: Mutex<BTreeMap<Hand, watch::Sender<Topics>>>,
    /// The work for each topic and picture.
    work: Mutex<Times>,
}

impl Watches {
    /// `hand` can watch until [`Self::close`].
    pub fn open(&self, hand: Hand, pictures: watch::Receiver<Arc<Picture>>) -> Watching {
        let (sender, topics) = watch::channel(Topics::default());
        lock(&self.clients).insert(hand, sender);
        Watching {
            topics,
            pictures,
            now: Topics::default(),
            each: Vec::new(),
        }
    }

    /// `hand` watches `topics` and nothing else.
    pub fn watch(&self, hand: Hand, topics: Vec<Topic>) {
        if let Some(client) = lock(&self.clients).get(&hand) {
            client.send_replace(topics.into());
        }
    }

    /// `hand` is gone.
    pub fn close(&self, hand: Hand) {
        lock(&self.clients).remove(&hand);
    }

    pub fn load(&self) -> Option<Summary> {
        lock(&self.work).summary()
    }
}

fn lock<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The topics of 1 connection, each with its last message.
pub(crate) struct Watching {
    topics: watch::Receiver<Topics>,
    pictures: watch::Receiver<Arc<Picture>>,
    /// The list of `each`.
    now: Topics,
    each: Vec<Watched>,
}

struct Watched {
    topic: Topic,
    /// The last picture that it was calculated for.
    seen: Weak<Picture>,
    last: Option<Last>,
    contents: Option<Contents>,
}

/// The last lines of a cue, and what they are from.
struct Contents {
    patch: Arc<Patch>,
    show: Arc<Show>,
    lines: Vec<Line>,
}

/// What the last message had.
struct Last {
    /// The patch of `choices`.
    patch: Arc<Patch>,
    choices: Arc<Choices>,
    now: Vec<ChoiceNow>,
}

impl Watching {
    /// The next message. A call that is dropped loses none.
    pub async fn next(&mut self, watches: &Watches) -> Option<String> {
        loop {
            let topics = Arc::clone(&self.topics.borrow_and_update());
            if !Arc::ptr_eq(&topics, &self.now) {
                self.follow(topics);
            }
            let picture = Arc::clone(&self.pictures.borrow_and_update());
            let mut each = self.each.iter_mut();
            if let Some(message) = each.find_map(|watched| watched.message(&picture, watches)) {
                return Some(message);
            }
            tokio::select! {
                Ok(()) = self.topics.changed() => {}
                Ok(()) = self.pictures.changed(), if !self.each.is_empty() => {}
                else => std::future::pending().await,
            }
        }
    }

    /// Watches `topics`. A topic with the same id and the same selection is no new one.
    fn follow(&mut self, topics: Topics) {
        let mut before = std::mem::take(&mut self.each);
        let watched = topics.iter().map(|topic| {
            let same = before.iter().position(|last| last.topic == *topic);
            same.map_or_else(
                || Watched {
                    topic: topic.clone(),
                    seen: Weak::new(),
                    last: None,
                    contents: None,
                },
                |at| before.swap_remove(at),
            )
        });
        self.each = watched.collect();
        self.now = topics;
    }
}

impl Watched {
    /// The message for `picture`. `None` when it is the same as the last one.
    fn message(&mut self, picture: &Arc<Picture>, watches: &Watches) -> Option<String> {
        let seen = Arc::downgrade(picture);
        if Weak::ptr_eq(&self.seen, &seen) {
            return None;
        }
        self.seen = seen;
        let topic = match &self.topic {
            Topic::Choices(topic) => topic,
            Topic::Cue(topic) => {
                let topic = topic.clone();
                return self.lines(&topic, picture);
            }
            // the previews have these
            Topic::Light(_) => return None,
        };
        let start = Instant::now();
        let patch = &picture.patch;
        let last = self.last.take();
        let choices = match &last {
            Some(last) if Arc::ptr_eq(&last.patch, patch) => Arc::clone(&last.choices),
            _ => Arc::new(Choices::of(&topic.choices, patch)),
        };
        let now = choices.now(patch, &**picture);
        let is_new = last.is_none_or(|last| {
            last.now != now
                || last.choices.controls != choices.controls
                || last.choices.lost != choices.lost
        });
        let message = is_new.then(|| {
            let controls = choices.controls.iter().zip(&now);
            let controls: Vec<_> = controls
                .map(|(control, shows)| ChoiceShown { control, shows })
                .collect();
            json(&Reply::Choices {
                id: topic.id,
                controls: &controls,
                lost: &choices.lost,
            })
        });
        self.last = Some(Last {
            patch: Arc::clone(patch),
            choices,
            now,
        });
        lock(&watches.work).count(start.elapsed());
        message.flatten()
    }

    /// The lines of the cue of `topic`. `None` when they are the same as the last ones.
    fn lines(&mut self, topic: &CueTopic, picture: &Picture) -> Option<String> {
        let (patch, show) = (&picture.patch, &picture.things);
        let last = self.contents.take();
        let lines = match &last {
            Some(last)
                if Arc::ptr_eq(&last.patch, patch) && same_cue(&last.show, show, topic.cue) =>
            {
                None
            }
            _ => {
                Some((show.cue(topic.cue)).map_or_else(Vec::new, |cue| contents(show, cue, patch)))
            }
        };
        let is_new = (lines.as_ref())
            .is_some_and(|lines| last.as_ref().is_none_or(|last| last.lines != *lines));
        let lines = lines.or(last.map(|last| last.lines))?;
        let message = is_new.then(|| {
            json(&Reply::CueContents {
                id: topic.id,
                lines: &lines,
            })
        });
        self.contents = Some(Contents {
            patch: Arc::clone(patch),
            show: Arc::clone(show),
            lines,
        });
        message.flatten()
    }
}

/// Whether the cue `id` and what its lines name are the same things in both shows. A change of a thing gives it
/// a new record, so this looks at no value.
fn same_cue(was: &Show, is: &Show, id: u32) -> bool {
    let address = |show: &Show| show.cue(id).map(std::ptr::from_ref);
    if address(was) != address(is) {
        return false;
    }
    let Some(cue) = is.cue(id) else {
        return true;
    };
    let mut palettes = cue.values.rows.iter().filter_map(|row| {
        if let What::Palette(id) = row.what {
            Some(id)
        } else {
            None
        }
    });
    let mut fx = cue.values.fx.iter().filter_map(|row| {
        if let Which::Stored(id) = row.fx {
            Some(id)
        } else {
            None
        }
    });
    palettes
        .all(|id| was.palette(id).map(std::ptr::from_ref) == is.palette(id).map(std::ptr::from_ref))
        && fx.all(|id| was.fx(id).map(std::ptr::from_ref) == is.fx(id).map(std::ptr::from_ref))
}

impl Values for Picture {
    fn held(&self, light: u32) -> Option<HeldLight> {
        self.held.get(light)
    }

    fn raw(&self, at: u32) -> Option<u8> {
        held_byte(&self.snapshot, usize::try_from(at).ok()?)
    }

    fn word(&self, field: Field) -> u16 {
        (self.lights).word(field, |at| held_byte(&self.snapshot, at))
    }

    fn intensity(&self, light: LightNumber) -> Option<u16> {
        self.lights.intensity(light)
    }

    fn group(&self, group: &str) -> Option<HeldLight> {
        let own = self
            .held_groups
            .iter()
            .find(|of| of.group.as_str() == group);
        own.map(|of| of.held)
    }
}
