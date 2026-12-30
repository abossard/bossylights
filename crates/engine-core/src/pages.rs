//! Memory that grows with the show: 1 page for each universe that the show uses, and 1 page for each 256
//! lights, for the intensity of a light that no dimmer carries. A universe that nothing uses has no page,
//! so it costs no memory and no time.
//!
//! ```text
//! outside: Pages::new(rows, those there already) --the room--> output thread: take_room --the old table--> freed outside
//! ```

use crate::{ADDRESSES, Levels};
use alloc::boxed::Box;
use alloc::vec::Vec;

/// The index of the intensity of the first light: after the channels of each universe that a number can
/// name. One 16-bit pair for each light ([`crate::Pair::intensity`]).
pub const INTENSITIES: usize = (u16::MAX as usize + 1) * ADDRESSES;

/// The lights whose intensities are on one page.
pub const LIGHTS_OF_PAGE: usize = ADDRESSES / 2;

/// What has a page.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Rows {
    /// The universes, counted from 0, in order.
    universes: Vec<u16>,
    /// The pages of lights.
    lights: usize,
}

impl Rows {
    /// The rows of the universes `universes`, counted from 0, and of the first `lights` lights.
    pub fn new(universes: impl IntoIterator<Item = u16>, lights: usize) -> Self {
        let mut universes: Vec<u16> = universes.into_iter().collect();
        universes.sort_unstable();
        universes.dedup();
        Self {
            universes,
            lights: lights.div_ceil(LIGHTS_OF_PAGE),
        }
    }

    /// The universes, counted from 0, in order.
    pub fn universes(&self) -> &[u16] {
        &self.universes
    }

    /// How many pages of lights there are.
    pub const fn lights(&self) -> usize {
        self.lights
    }

    /// How many universes there are up to the last one.
    pub fn count(&self) -> usize {
        self.universes
            .last()
            .map_or(0, |last| usize::from(*last) + 1)
    }

    /// These rows and those of `other`.
    #[must_use]
    pub fn with(&self, other: &Self) -> Self {
        let both = self.universes.iter().chain(&other.universes).copied();
        Self {
            lights: self.lights.max(other.lights),
            ..Self::new(both, 0)
        }
    }

    /// Whether `other` has nothing more than these rows.
    pub fn covers(&self, other: &Self) -> bool {
        self.lights >= other.lights && other.universes.iter().all(|universe| self.has(*universe))
    }

    pub(crate) fn only_universes(&self) -> Self {
        Self {
            lights: 0,
            ..self.clone()
        }
    }

    pub(crate) fn only_lights(&self) -> Self {
        Self {
            universes: Vec::new(),
            ..*self
        }
    }

    fn has(&self, universe: u16) -> bool {
        self.universes.binary_search(&universe).is_ok()
    }
}

/// A `T` for each page of [`Rows`]. A channel, or an intensity, has its index over all pages.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pages<T> {
    universes: Vec<Option<Box<T>>>,
    lights: Vec<Option<Box<T>>>,
}

impl<T> Default for Pages<T> {
    fn default() -> Self {
        Self {
            universes: Vec::new(),
            lights: Vec::new(),
        }
    }
}

impl<T> Pages<T> {
    /// Room for `rows`, with a page for each of them that is not in `had`.
    pub fn new(rows: &Rows, had: &Rows, make: impl Fn() -> T) -> Self {
        let mut universes: Vec<_> = (0..rows.count()).map(|_| None).collect();
        for universe in rows
            .universes
            .iter()
            .filter(|universe| !had.has(**universe))
        {
            if let Some(page) = universes.get_mut(usize::from(*universe)) {
                *page = Some(Box::new(make()));
            }
        }
        Self {
            universes,
            lights: (0..rows.lights)
                .map(|row| (row >= had.lights).then(|| Box::new(make())))
                .collect(),
        }
    }

    /// Goes on in the tables of `room`, which has the new pages, and leaves its own tables there.
    /// Allocates nothing and frees nothing.
    pub fn take_room(&mut self, room: &mut Self) {
        for (own, room) in [
            (&mut self.universes, &mut room.universes),
            (&mut self.lights, &mut room.lights),
        ] {
            for (page, new) in own.iter_mut().zip(room.iter_mut()) {
                if page.is_some() {
                    core::mem::swap(page, new);
                }
            }
            core::mem::swap(own, room);
        }
    }

    /// Whether there is a page for each page of `other`.
    pub fn covers<U>(&self, other: &Pages<U>) -> bool {
        let has = |own: &Option<Box<T>>, other: &Option<Box<U>>| own.is_some() || other.is_none();
        self.universes.len() >= other.universes.len()
            && self.lights.len() >= other.lights.len()
            && (self.universes.iter().zip(&other.universes)).all(|(own, other)| has(own, other))
    }

    /// The page of the channel or the intensity `at`, and its place on it.
    pub fn get(&self, at: usize) -> Option<(&T, usize)> {
        let (table, at) = match at.checked_sub(INTENSITIES) {
            Some(at) => (&self.lights, at),
            None => (&self.universes, at),
        };
        let page = table.get(at / ADDRESSES)?.as_deref()?;
        Some((page, at % ADDRESSES))
    }

    pub fn get_mut(&mut self, at: usize) -> Option<(&mut T, usize)> {
        let (table, at) = match at.checked_sub(INTENSITIES) {
            Some(at) => (&mut self.lights, at),
            None => (&mut self.universes, at),
        };
        let page = table.get_mut(at / ADDRESSES)?.as_deref_mut()?;
        Some((page, at % ADDRESSES))
    }

    /// How many universes there are up to the last one with a page.
    pub const fn count(&self) -> usize {
        self.universes.len()
    }

    /// The page of the universe `universe`, counted from 0.
    pub fn universe(&self, universe: usize) -> Option<&T> {
        self.universes.get(universe)?.as_deref()
    }

    /// Each universe that has a page, counted from 0, with its page.
    pub fn universes(&self) -> impl Iterator<Item = (usize, &T)> {
        let pages = self.universes.iter().enumerate();
        pages.filter_map(|(universe, page)| Some((universe, page.as_deref()?)))
    }

    /// Each page with the index of its first channel or intensity.
    pub fn iter(&self) -> impl Iterator<Item = (usize, &T)> {
        let lights = self.lights.iter().enumerate();
        let lights = lights
            .filter_map(|(row, page)| Some((INTENSITIES + row * ADDRESSES, page.as_deref()?)));
        let universes = self.universes();
        universes
            .map(|(universe, page)| (universe * ADDRESSES, page))
            .chain(lights)
    }

    pub fn iter_mut(&mut self) -> impl Iterator<Item = (usize, &mut T)> {
        let first = |start| move |row: usize| start + row * ADDRESSES;
        let tables = [
            (&mut self.universes, first(0)),
            (&mut self.lights, first(INTENSITIES)),
        ];
        tables.into_iter().flat_map(|(table, first)| {
            let pages = table.iter_mut().enumerate();
            pages.filter_map(move |(row, page)| Some((first(row), page.as_deref_mut()?)))
        })
    }

    /// Changes each page with the one of `other` at the same place.
    pub fn each_with<U>(&mut self, other: &Pages<U>, mut change: impl FnMut(&mut T, &U)) {
        for (own, other) in [
            (&mut self.universes, &other.universes),
            (&mut self.lights, &other.lights),
        ] {
            for (own, other) in own.iter_mut().zip(other) {
                if let (Some(own), Some(other)) = (own, other) {
                    change(own, other);
                }
            }
        }
    }
}

impl Pages<Levels> {
    /// The byte at `at`: 0 where there is no page.
    pub fn byte(&self, at: usize) -> u8 {
        self.get(at)
            .and_then(|(row, at)| row.0.get(at).copied())
            .unwrap_or(0)
    }

    /// The byte at `coarse`, or with `fine` the word of the pair.
    pub fn word(&self, coarse: usize, fine: Option<usize>) -> u16 {
        fine.map_or_else(
            || u16::from(self.byte(coarse)),
            |fine| u16::from_be_bytes([self.byte(coarse), self.byte(fine)]),
        )
    }
}
