use crate::{Kind, Record, Ref, Show};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;
use engine_core::{
    Button, CellControl, ExecuteControl, GridCell, HeldPress, NameChange, PageSize, Playback,
    Press, Refusal, Text, When, same_name,
};
use serde::{Deserialize, Serialize};

/// A page of buttons, faders and controls. The pages have the order of their ids, and the number of a
/// page is its place in this order, from 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Page {
    /// `None`: the page shows its number.
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub name: Option<Text>,
    pub columns: u16,
    pub rows: u16,
}

impl Default for Page {
    fn default() -> Self {
        let PageSize(columns, rows) = PageSize::default();
        Self {
            name: None,
            columns,
            rows,
        }
    }
}

impl Page {
    pub const fn size(&self) -> PageSize {
        PageSize(self.columns, self.rows)
    }
}

/// A place on a page: the button or the fader of a cue stack, or a control. A cue stack can be on
/// several of them, and each one works in its own way.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Cell {
    pub page: u32,
    /// The column and the row of its top left corner, from 1.
    #[cfg_attr(feature = "ts", ts(type = "[column: number, row: number]"))]
    pub cell: GridCell,
    #[serde(default = "one")]
    pub columns: u16,
    #[serde(default = "one")]
    pub rows: u16,
    /// The cue stack that it plays.
    #[serde(default)]
    pub stack: Option<u16>,
    /// What it is in the place of a cue stack: it has one of the 2.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(inline))]
    pub control: Option<CellControl>,
    #[serde(default)]
    pub press: Press,
    #[serde(default)]
    pub held: HeldPress,
    #[serde(default)]
    pub playback: Playback,
    #[serde(default)]
    pub start: When,
}

const fn one() -> u16 {
    1
}

impl Cell {
    /// The button of the cue stack `stack`, as a new one is.
    pub fn of_stack(page: u32, cell: GridCell, stack: u16) -> Self {
        Self {
            page,
            cell,
            columns: 1,
            rows: 1,
            stack: Some(stack),
            control: None,
            press: Press::default(),
            held: HeldPress::default(),
            playback: Playback::default(),
            start: When::default(),
        }
    }

    pub fn of_control(page: u32, cell: GridCell, control: CellControl) -> Self {
        Self {
            stack: None,
            control: Some(control),
            ..Self::of_stack(page, cell, 0)
        }
    }

    /// The cue stack that it plays, or whose speed it sets.
    const fn uses(&self) -> Option<u16> {
        if let Some(CellControl::Speed { stack }) = self.control {
            Some(stack)
        } else {
            self.stack
        }
    }

    /// The last column and the last row that it fills.
    const fn end(&self) -> (u16, u16) {
        let GridCell(column, row) = self.cell;
        (
            column.saturating_add(self.columns).saturating_sub(1),
            row.saturating_add(self.rows).saturating_sub(1),
        )
    }

    fn fills(&self, page: u32, GridCell(column, row): GridCell) -> bool {
        let (last, below) = self.end();
        self.page == page
            && (self.cell.0..=last).contains(&column)
            && (self.cell.1..=below).contains(&row)
    }

    fn overlaps(&self, other: &Self) -> bool {
        let ((last, below), (other_last, other_below)) = (self.end(), other.end());
        self.page == other.page
            && self.cell.0 <= other_last
            && other.cell.0 <= last
            && self.cell.1 <= other_below
            && other.cell.1 <= below
    }
}

impl Show {
    /// Each page with its id, page 1 first: at least one.
    pub fn pages(&self) -> impl Iterator<Item = (u32, &Page)> {
        self.of_kind(Kind::Page)
            .filter_map(|(id, is)| Some((id, is.as_page()?)))
    }

    pub fn page(&self, id: u32) -> Option<&Page> {
        self.things.get(&Ref::new(Kind::Page, id))?.as_page()
    }

    /// The id of the page with the number `number`, from 1. `OutsideGrid` when there is none.
    pub fn page_id(&self, number: u16) -> Result<u32, Refusal> {
        let at = usize::from(number).checked_sub(1);
        at.and_then(|at| self.pages().nth(at))
            .map(|(id, _)| id)
            .ok_or(Refusal::OutsideGrid)
    }

    pub fn page_number(&self, id: u32) -> Option<u16> {
        let at = self.pages().position(|(page, _)| page == id)?;
        u16::try_from(at + 1).ok()
    }

    /// The number of each page, by its id.
    fn numbers(&self) -> BTreeMap<u32, u16> {
        self.pages().map(|(id, _)| id).zip(1..).collect()
    }

    /// Each cell of the pages with its id.
    pub fn cells(&self) -> impl Iterator<Item = (u32, &Cell)> {
        self.of_kind(Kind::Cell)
            .filter_map(|(id, is)| Some((id, is.as_cell()?)))
    }

    pub fn cell(&self, id: u32) -> Option<&Cell> {
        self.things.get(&Ref::new(Kind::Cell, id))?.as_cell()
    }

    /// The button or the fader of the cue stack `stack` for a client that names only the cue stack: the
    /// first one, by page, row and column.
    pub fn first_cell(&self, stack: u16) -> Option<(u32, &Cell)> {
        self.cells()
            .filter(|(_, cell)| cell.stack == Some(stack))
            .min_by_key(|(_, cell)| (cell.page, cell.cell.1, cell.cell.0))
    }

    /// The first free place of the page `id` from `from` on, row by row.
    fn next_free(&self, id: u32, page: &Page, from: GridCell) -> Option<GridCell> {
        let GridCell(mut column, mut row) = from;
        while row <= page.rows {
            while column <= page.columns {
                let at = GridCell(column, row);
                let Some((_, over)) = self.cells().find(|(_, cell)| cell.fills(id, at)) else {
                    return Some(at);
                };
                column = over.end().0.checked_add(1)?;
            }
            (column, row) = (1, row.checked_add(1)?);
        }
        None
    }

    /// The places of the page `id` with nothing on them, row by row.
    pub fn free_places(&self, id: u32) -> impl Iterator<Item = GridCell> {
        let page = self.page(id);
        let next = move |from| self.next_free(id, page?, from);
        core::iter::successors(next(GridCell(1, 1)), move |at| {
            next(GridCell(at.0.checked_add(1)?, at.1))
        })
    }

    /// The first free place: on the page `page`, or with `None` on each page.
    pub fn free_place(&self, page: Option<u32>) -> Option<(u32, GridCell)> {
        let mut pages = self
            .pages()
            .filter(|(id, _)| page.is_none_or(|page| page == *id));
        pages.find_map(|(id, _)| Some((id, self.free_places(id).next()?)))
    }

    /// This show with the control of each cell after `change`. A control whose group goes, goes too.
    #[must_use]
    pub fn with_names(&self, change: NameChange) -> Self {
        let mut next = self.clone();
        next.things.retain(|_, is| {
            let Record::Cell(cell) = &**is else {
                return true;
            };
            let Some(was) = cell.control else {
                return true;
            };
            let control = was.after(change);
            if control.is_some_and(|control| control != was) {
                *is = Record::Cell(Cell { control, ..*cell }).into();
            }
            control.is_some()
        });
        next
    }

    /// Takes away each cell whose page or whose cue stack went.
    pub(crate) fn drop_cells(&mut self) {
        let gone: Vec<u32> = (self.cells())
            .filter(|(_, cell)| {
                self.page(cell.page).is_none()
                    || cell.uses().is_some_and(|stack| self.stack(stack).is_none())
            })
            .map(|(id, _)| id)
            .collect();
        for id in gone {
            self.things.remove(&Ref::new(Kind::Cell, id));
        }
    }

    /// The name of the page `id`: none for an empty one and for its own number.
    pub(crate) fn page_name(&self, id: u32, name: Option<Text>) -> Result<Option<Text>, Refusal> {
        let Some(name) = name
            .map(Text::trimmed)
            .filter(|name| *name != Text::default())
        else {
            return Ok(None);
        };
        let number = (name.as_str().split_at_checked("Page ".len()))
            .filter(|(start, _)| same_name(start, "Page "));
        match number.and_then(|(_, number)| number.parse::<u16>().ok()) {
            Some(number) if self.page_number(id) == Some(number) => Ok(None),
            // another page can show it as its number
            Some(_) => Err(Refusal::InvalidPageName),
            None => Ok(Some(name)),
        }
    }

    /// The rules of the pages: at least one, each with a size that it can have and a name of its own, and
    /// each cell on free places of its page. `was` is the show before.
    pub(crate) fn check_pages(&self, was: &Self) -> Result<(), Refusal> {
        if self.pages().next().is_none() {
            return Err(Refusal::LastPage);
        }
        for (id, page) in self.pages() {
            if page.columns == 0 || page.rows == 0 {
                return Err(Refusal::InvalidField);
            }
            let renamed = was.page(id).is_none_or(|was| was.name != page.name);
            let mut others = self.pages().filter(|(other, _)| *other != id);
            let used = |name: Text| {
                others.any(|(_, other)| {
                    (other.name).is_some_and(|other| same_name(other.as_str(), name.as_str()))
                })
            };
            if renamed && page.name.is_some_and(used) {
                return Err(Refusal::InvalidPageName);
            }
        }
        let mut placed: Vec<&Cell> = self.cells().map(|(_, cell)| cell).collect();
        placed.sort_by_key(|cell| (cell.page, cell.cell.0));
        for (at, cell) in placed.iter().enumerate() {
            let page = self.page(cell.page).ok_or(Refusal::OutsideGrid)?;
            if cell.stack.is_some() == cell.control.is_some() {
                return Err(Refusal::InvalidField);
            }
            if cell.uses().is_some_and(|stack| self.stack(stack).is_none()) {
                return Err(Refusal::NoSuchStack);
            }
            let (column, row) = cell.end();
            let size = page.size();
            let GridCell(first, top) = cell.cell;
            if first == 0 || top == 0 || cell.columns == 0 || cell.rows == 0 {
                return Err(Refusal::OutsideGrid);
            }
            if !size.holds(GridCell(column, row)) {
                let shrinks = was.page(cell.page).is_some_and(|was| was.size() != size);
                return Err(match shrinks {
                    true if column > size.0 => Refusal::ControlInLastColumn,
                    true => Refusal::ControlInLastRow,
                    false => Refusal::OutsideGrid,
                });
            }
            // those that start in the columns of this one
            let mut near = (placed.iter().skip(at + 1))
                .take_while(|other| other.page == cell.page && other.cell.0 <= column);
            if near.any(|other| other.overlaps(cell)) {
                return Err(Refusal::CellTaken);
            }
        }
        Ok(())
    }

    /// Each button and each fader of a cue stack, as the picture of today has it.
    pub fn buttons(&self) -> impl Iterator<Item = Button> {
        let numbers = self.numbers();
        self.cells().filter_map(move |(id, cell)| {
            Some(Button {
                id,
                stack: cell.stack?,
                page: *numbers.get(&cell.page)?,
                cell: cell.cell,
                columns: cell.columns,
                rows: cell.rows,
                press: cell.press,
                held: cell.held,
                playback: cell.playback,
                start: cell.start,
            })
        })
    }

    /// Each control that is no cue stack, as the picture of today has it.
    pub fn controls(&self) -> impl Iterator<Item = ExecuteControl> {
        let numbers = self.numbers();
        self.cells().filter_map(move |(id, cell)| {
            Some(ExecuteControl {
                id,
                page: *numbers.get(&cell.page)?,
                cell: cell.cell,
                columns: cell.columns,
                rows: cell.rows,
                control: cell.control?,
            })
        })
    }

    /// Adds the pages, the buttons and the controls of a show file that has none of them as things.
    pub fn add_pages(
        &mut self,
        pages: impl IntoIterator<Item = engine_core::ExecutePage>,
        buttons: impl IntoIterator<Item = Button>,
        controls: impl IntoIterator<Item = ExecuteControl>,
    ) {
        for (id, page) in (1..).zip(pages) {
            let PageSize(columns, rows) = page.size;
            let page = Page {
                name: page.name,
                columns,
                rows,
            };
            self.add(id, Record::Page(page).into());
        }
        let buttons = buttons.into_iter().map(|button| Cell {
            columns: button.columns,
            rows: button.rows,
            press: button.press,
            held: button.held,
            playback: button.playback,
            start: button.start,
            ..Cell::of_stack(button.page.into(), button.cell, button.stack)
        });
        let controls =
            (controls.into_iter()).map(|at| Cell::of_control(at.page.into(), at.cell, at.control));
        for (id, cell) in (1..).zip(buttons.chain(controls)) {
            self.add(id, Record::Cell(cell).into());
        }
    }
}
