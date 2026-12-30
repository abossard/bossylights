//! Memory between the output thread and the others that grows with the show. The front makes a place before
//! the output thread uses it. A place never moves and stays until the end of the engine, so each thread
//! reads and writes it with no lock.

#![expect(
    clippy::disallowed_types,
    reason = "the output thread only reads a place that is there, which waits for nobody"
)]

use std::sync::OnceLock;

/// The places of a block. There are as many blocks, so there are 65,536 places.
const SIDE: usize = 256;

type Block<T> = Box<[OnceLock<Box<T>>]>;

/// A `T` for each number that something of the show uses.
pub(crate) struct Grown<T>(Box<[OnceLock<Block<T>>]>);

impl<T> Default for Grown<T> {
    fn default() -> Self {
        Self((0..SIDE).map(|_| OnceLock::new()).collect())
    }
}

impl<T> Grown<T> {
    pub(crate) fn get(&self, at: usize) -> Option<&T> {
        let block = self.0.get(at / SIDE)?.get()?;
        block.get(at % SIDE)?.get().map(Box::as_ref)
    }

    /// Each place that was made, with its number.
    pub(crate) fn iter(&self) -> impl Iterator<Item = (usize, &T)> {
        let blocks = self.0.iter().enumerate();
        let blocks = blocks.filter_map(|(block, places)| Some((block * SIDE, places.get()?)));
        blocks.flat_map(|(first, places)| {
            let places = (first..).zip(places);
            places.filter_map(|(at, place)| Some((at, place.get()?.as_ref())))
        })
    }
}

impl<T: Default> Grown<T> {
    /// Makes the place `at`, when it is not there. Not on the output thread: it allocates.
    pub(crate) fn make(&self, at: usize) {
        if let Some(block) = self.0.get(at / SIDE) {
            let block = block.get_or_init(|| (0..SIDE).map(|_| OnceLock::new()).collect());
            if let Some(place) = block.get(at % SIDE) {
                place.get_or_init(Box::default);
            }
        }
    }
}
