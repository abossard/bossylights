//! The screens that a client stores in the show: each one an id, a name and a text. The engine never
//! reads the text: only the client knows what it means.

use alloc::collections::{BTreeMap, BTreeSet};
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::Refusal;
use serde::{Deserialize, Serialize};
use show::{How, trim_map};

/// It has one form in the show file and in the API.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Screen {
    pub id: u32,
    pub name: String,
    pub data: String,
}

impl Screen {
    /// What it counts of [`Screens::MOST`]: also a screen with no text takes some room.
    fn bytes(&self) -> usize {
        self.name.len() + self.data.len() + 64
    }
}

/// The screens of a show, in the order of their ids.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Screens {
    list: BTreeMap<u32, Arc<Screen>>,
    /// The highest id of a screen until now. Undo keeps it, so no 2 screens get the same id.
    last: u32,
}

impl Screens {
    /// The most bytes of all screens together after a Put that makes them larger.
    pub const MOST: usize = 128 * 1024;

    /// The screens of a show file, also above the limit. `None` when 2 of them have one id.
    pub fn restored(rows: Vec<Screen>) -> Option<Self> {
        let count = rows.len();
        let list: BTreeMap<_, _> = (rows.into_iter())
            .map(|screen| (screen.id, Arc::new(screen)))
            .collect();
        let last = list.last_key_value().map_or(0, |(id, _)| *id);
        (list.len() == count).then_some(Self { list, last })
    }

    pub fn iter(&self) -> impl Iterator<Item = &Screen> {
        self.list.values().map(|screen| &**screen)
    }

    pub fn is_empty(&self) -> bool {
        self.list.is_empty()
    }

    pub(crate) fn bytes(&self) -> usize {
        self.iter().map(Screen::bytes).sum()
    }

    /// These screens with the name and the text of the screen `id`, or of a new one, and its id. No
    /// screens when it is equal already.
    pub fn put(
        &self,
        id: Option<u32>,
        name: &str,
        data: &str,
    ) -> Result<(u32, Option<Self>), Refusal> {
        let full = Refusal::ScreensFull {
            most: Self::MOST as u32,
        };
        let id = if let Some(id) = id {
            let now = self.list.get(&id).ok_or(Refusal::NoSuchScreen)?;
            if now.name == name && now.data == data {
                return Ok((id, None));
            }
            id
        } else {
            self.last.checked_add(1).ok_or(full)?
        };
        let screen = Screen {
            id,
            name: name.into(),
            data: data.into(),
        };
        let mut next = self.clone();
        next.last = next.last.max(id);
        next.list.insert(id, Arc::new(screen));
        let bytes = next.bytes();
        if bytes > Self::MOST && bytes > self.bytes() {
            return Err(full);
        }
        Ok((id, Some(next)))
    }

    pub fn without(&self, id: u32) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.list.remove(&id).ok_or(Refusal::NoSuchScreen)?;
        Ok(next)
    }

    /// The screens of 4 versions, as `how` says. No screen gets an id a second time.
    #[must_use]
    pub fn merge(how: How, of: [&Self; 4]) -> Self {
        Self {
            list: how.map(of.map(|screens| &screens.list), How::one),
            last: of[3].last,
        }
    }

    /// The ids of the screens that are other than in `was`.
    pub fn changed_from<'a>(&'a self, was: &'a Self) -> impl Iterator<Item = u32> + 'a {
        let ids = self.list.keys().chain(was.list.keys());
        let other = ids.filter(|id| self.list.get(id) != was.list.get(id));
        other.copied().collect::<BTreeSet<_>>().into_iter()
    }

    /// Takes each screen out that both versions of a step have.
    pub(crate) fn trim(was: &mut Self, after: &mut Self) {
        trim_map(&mut was.list, &mut after.list);
        (was.last, after.last) = (0, 0);
    }

    /// Each screen that is equal to the one of `was` has the text of `now`: a quiet change is in no step
    /// of Undo. `false` when no screen is.
    pub fn follow(&mut self, was: &Self, now: &Self) -> bool {
        let mut follows = false;
        for id in now.changed_from(was) {
            if self.list.contains_key(&id) && self.list.get(&id) == was.list.get(&id) {
                follows = true;
                match now.list.get(&id) {
                    Some(screen) => _ = self.list.insert(id, Arc::clone(screen)),
                    None => _ = self.list.remove(&id),
                }
            }
        }
        follows
    }

    /// What is other in these screens than in `last`: `None` when nothing is.
    pub fn since<'a>(&'a self, last: &'a Self) -> Option<ScreensChanged<'a>> {
        let put: Vec<_> = (self.list.iter())
            .filter(|(id, screen)| last.list.get(id) != Some(screen))
            .map(|(_, screen)| &**screen)
            .collect();
        let gone: Vec<_> = (last.list.keys().copied())
            .filter(|id| !self.list.contains_key(id))
            .collect();
        (!put.is_empty() || !gone.is_empty()).then_some(ScreensChanged { put, gone })
    }
}

/// The screens that are new or other, and the ids of those that went.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ScreensChanged<'a> {
    #[cfg_attr(feature = "ts", ts(inline))]
    pub put: Vec<&'a Screen>,
    pub gone: Vec<u32>,
}
