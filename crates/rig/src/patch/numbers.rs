//! The number of a fixture that the operator sees, sets and selects by. No 2 fixtures have the same
//! one. It is not the id of the fixture (`Entry::number`), which stays and which each other part of
//! the show uses.

use super::{Entry, Patch};
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::vec::Vec;
use core::num::NonZeroU32;
use engine_core::{Fixtures, Refusal};

impl Patch {
    fn user_numbers(&self) -> BTreeSet<u32> {
        self.fixtures.iter().map(|each| each.user_number).collect()
    }

    /// The numbers of `count` new fixtures, one after the other: from `first` on, else after the
    /// highest one. Refused when a fixture has one of them.
    pub(super) fn new_numbers(
        &self,
        first: Option<NonZeroU32>,
        count: usize,
    ) -> Result<Vec<u32>, Refusal> {
        let highest = self.user_numbers().last().copied().unwrap_or_default();
        let first = first.map_or(highest.checked_add(1), |first| Some(first.get()));
        self.free_numbers(first.ok_or(Refusal::NotACommand)?, count, &[])
    }

    /// `count` numbers from `first` on. Refused when a fixture has one of them that is not one of
    /// `but`.
    fn free_numbers(&self, first: u32, count: usize, but: &[&Entry]) -> Result<Vec<u32>, Refusal> {
        let count = u32::try_from(count).map_err(|_| Refusal::NotACommand)?;
        let end = first.checked_add(count).ok_or(Refusal::NotACommand)?;
        let others = (self.fixtures.iter())
            .filter(|each| but.iter().all(|entry| entry.number != each.number));
        let used = others
            .filter(|each| (first..end).contains(&each.user_number))
            .min_by_key(|each| each.user_number);
        match used {
            Some(entry) => Err(Refusal::NumberInUse {
                fixture: entry.number,
            }),
            None => Ok((first..end).collect()),
        }
    }

    /// The number of a copy of each of these fixtures: the next free one after its own.
    pub(super) fn copy_numbers<'a>(&self, of: impl Iterator<Item = &'a Entry>) -> Vec<u32> {
        let mut used = self.user_numbers();
        of.map(|entry| {
            let mut after = entry.user_number.saturating_add(1)..=u32::MAX;
            let free = after.find(|number| !used.contains(number));
            let number = free.unwrap_or(entry.user_number);
            used.insert(number);
            number
        })
        .collect()
    }

    /// This patch with the numbers from `first` on for these fixtures, in the order of their
    /// addresses.
    pub(super) fn with_numbers(
        &self,
        fixtures: &Fixtures,
        first: NonZeroU32,
    ) -> Result<Self, Refusal> {
        let entries = self.by_address(fixtures)?;
        let numbers = self.free_numbers(first.get(), entries.len(), &entries)?;
        let news: BTreeMap<u16, u32> = (entries.iter())
            .zip(numbers)
            .map(|(entry, number)| (entry.number, number))
            .collect();
        Ok(self.changed(news, |entry, number| entry.user_number = number))
    }
}
