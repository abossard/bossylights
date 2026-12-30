//! The screens that a client stores in the show: each one an id, a name and a text. The engine never
//! reads the text: only the client knows what it means.

use alloc::collections::BTreeMap;
use alloc::string::String;
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::Refusal;
use serde::{Deserialize, Serialize};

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

/// The screen with this id as it was before a change: `None` when it was not there.
pub type ScreenBefore = (u32, Option<Arc<Screen>>);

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

    /// The most steps that Undo takes back (A 92).
    pub const UNDOS: usize = 50;

    /// The most bytes of all screens together after Undo, which no limit refuses: each step gives
    /// back screens of at most [`Self::MOST`] bytes ([`Self::one_undo`]).
    pub const MOST_AFTER_UNDO: usize = (1 + Self::UNDOS) * Self::MOST;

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

    fn bytes(&self) -> usize {
        self.iter().map(Screen::bytes).sum()
    }

    /// The screen `id` as it is now, for Undo of its next change.
    pub fn before(&self, id: u32) -> ScreenBefore {
        (id, self.list.get(&id).cloned())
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
        let next = self.back_to(&[(id, Some(Arc::new(screen)))]);
        let bytes = next.bytes();
        if bytes > Self::MOST && bytes > self.bytes() {
            return Err(full);
        }
        Ok((id, Some(next)))
    }

    pub fn without(&self, id: u32) -> Result<Self, Refusal> {
        if self.list.contains_key(&id) {
            Ok(self.back_to(&[(id, None)]))
        } else {
            Err(Refusal::NoSuchScreen)
        }
    }

    /// These screens with each one of `before` as it was. All others stay.
    #[must_use]
    pub fn back_to(&self, before: &[ScreenBefore]) -> Self {
        let mut next = self.clone();
        for (id, screen) in before {
            next.last = next.last.max(*id);
            if let Some(screen) = screen {
                next.list.insert(*id, Arc::clone(screen));
            } else {
                next.list.remove(id);
            }
        }
        next
    }

    /// Whether 1 step of Undo can give back all of `before`. With more bytes, the show file has no
    /// most bytes after Undo.
    pub fn one_undo<'a>(before: impl IntoIterator<Item = &'a ScreenBefore>) -> bool {
        let screens = before.into_iter().filter_map(|(_, screen)| screen.as_ref());
        screens.map(|screen| screen.bytes()).sum::<usize>() <= Self::MOST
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
