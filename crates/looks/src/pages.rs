//! The pages of Execute (A 149, PAGE-NAMES): one list with the size and the name of each page,
//! and the rules of this list. The number of a page is its place in the list, Page 1 first.

use alloc::vec::Vec;
use engine_core::{Button, ExecutePage, PageSize, Refusal, Text};

/// A show has at least one page, so the list is never empty.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Pages(Vec<ExecutePage>);

impl Default for Pages {
    fn default() -> Self {
        Self(Vec::from([ExecutePage::default()]))
    }
}

impl Pages {
    /// The pages of a show file: refused as [`Self::add`], [`Self::set_size`] and
    /// [`Self::set_name`] refuse them one after the other, and with `GridSize` when there is none.
    pub(crate) fn restored(saved: impl IntoIterator<Item = ExecutePage>) -> Result<Self, Refusal> {
        let mut pages = Self(Vec::new());
        for ExecutePage { size, name } in saved {
            let page = pages.add()?;
            pages.set_size(page, size)?;
            if let Some(name) = name {
                pages.set_name(page, name)?;
            }
        }
        if pages.0.is_empty() {
            return Err(Self::NUMBER);
        }
        Ok(pages)
    }

    /// The refusal of a number of pages that a show cannot have.
    const NUMBER: Refusal = Refusal::GridSize {
        most: Button::PAGES,
    };

    /// Each page with its number.
    pub(crate) fn numbered(&self) -> impl Iterator<Item = (u16, &ExecutePage)> {
        (1..=Button::PAGES).zip(&self.0)
    }

    /// The size of the page `page`, or `OutsideGrid` when Execute has no such page.
    pub(crate) fn size(&self, page: u16) -> Result<PageSize, Refusal> {
        (usize::from(page).checked_sub(1))
            .and_then(|at| self.0.get(at))
            .map(|page| page.size)
            .ok_or(Refusal::OutsideGrid)
    }

    fn at(&mut self, page: u16) -> Result<&mut ExecutePage, Refusal> {
        (usize::from(page).checked_sub(1))
            .and_then(|at| self.0.get_mut(at))
            .ok_or(Refusal::OutsideGrid)
    }

    /// Adds an empty page of 8 by 8 cells after the last page, and gives its number.
    pub(crate) fn add(&mut self) -> Result<u16, Refusal> {
        let last = (u16::try_from(self.0.len()).ok())
            .filter(|last| *last < Button::PAGES)
            .ok_or(Self::NUMBER)?;
        self.0.push(ExecutePage::default());
        Ok(last + 1)
    }

    /// Gives the page `page` the size `size`, when [`PageSize::check`] takes it.
    pub(crate) fn set_size(&mut self, page: u16, size: PageSize) -> Result<(), Refusal> {
        size.check()?;
        self.at(page)?.size = size;
        Ok(())
    }

    /// Gives the page `page` the name `name`, or takes its name away, by the rules of
    /// [`crate::Looks::name_page`].
    pub(crate) fn set_name(&mut self, page: u16, name: Text) -> Result<(), Refusal> {
        let name = name.as_str().trim();
        let number = name
            .strip_prefix("Page ")
            .and_then(|number| number.parse::<u16>().ok());
        let taken = self
            .numbered()
            .any(|(other, has)| other != page && has.name.is_some_and(|has| has.as_str() == name));
        self.at(page)?.name = if name.is_empty() || number == Some(page) {
            None
        } else {
            let given = Text::new(name).filter(|_| number.is_none() && !taken);
            Some(given.ok_or(Refusal::InvalidPageName)?)
        };
        Ok(())
    }

    /// The pages without the page `page`: each page after it moves up by one. `LastPage` when
    /// it is the only one.
    pub(crate) fn without(&self, page: u16) -> Result<Self, Refusal> {
        self.size(page)?;
        if self.0.len() == 1 {
            return Err(Refusal::LastPage);
        }
        let stay = self.numbered().filter(|(each, _)| *each != page);
        Ok(Self(stay.map(|(_, page)| *page).collect()))
    }
}
