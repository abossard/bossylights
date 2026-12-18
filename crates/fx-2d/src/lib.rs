// Parts of this file come from engine/src/huematrix.cpp of the QLC+ fork of the owner, https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4
// Copyright (c) QLC+ contributors. Licensed under the Apache License, Version 2.0.
//! The frame of a script on the cells of a group of fixtures.
//!
//! A script draws a frame. [`Placement::cell`] gives the colour of one cell of the group
//! from this frame: the turn, then the mirror with its blend, then the beat transform. These
//! are the transforms of the QLC+ fork of the owner, ported 1 to 1 (decision M25). The
//! engine calls `cell` once for each member of a group. A call reads at most 4 cells of the
//! frame. It moves no cell, copies no frame and allocates nothing.
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use matrix_preview::{Cell, MatrixPreview};

/// The beats in a bar of the desk.
const BEATS_PER_BAR: u32 = 4;

/// The parts of the grid for the beat transform. The fork has 1 part for each beat of its
/// bar (huematrix.cpp:1862), and the desk has 4 beats, so the grid has 4 parts.
const PARTS: u32 = 4;

/// A turn of the frame, clockwise: rotation 0, 1, 2 and 3 of the fork.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Turn {
    #[default]
    None,
    Quarter,
    Half,
    ThreeQuarters,
}

/// How a mirror joins the 2 halves: MirrorFlip, MirrorMax, MirrorAverage, MirrorAdditive of the fork.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Blend {
    /// The left half shows on the right half, and the top half on the bottom half.
    #[default]
    Flip,
    /// The higher of the 2 values, for each colour.
    Max,
    /// The mean of the 2 values, rounded down, for each colour.
    Average,
    /// The sum of the 2 values, 255 at most, for each colour.
    Add,
}

/// The mirrors on the frame after the turn. The default has no mirror.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Mirror {
    /// A mirror on the vertical centre line: the left and the right half join. Bit 1 of the fork.
    pub horizontal: bool,
    /// A mirror on the horizontal centre line: the top and the bottom half join. Bit 2 of the fork.
    pub vertical: bool,
    pub blend: Blend,
}

/// What a beat does to a part of the grid: Mirror, ColorInvert, Blackout, Whiteout of the fork.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Effect {
    /// The part shows its cells in the reverse order along the other axis.
    Mirror,
    /// Each colour of the part becomes 255 less its value.
    Invert,
    Blackout,
    Whiteout,
}

/// Which parts a beat changes: AllOnDownbeat, Walk, Random of the fork.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Selection {
    /// All parts on the last beat of the bar (beat 3 of 0 to 3), as the fork does. No part on the other beats.
    Downbeat,
    /// The part with the number of the beat of the bar.
    Walk,
    /// 1 part for each beat, from the seed and the beat. The seed is data of the FX:
    /// equal seeds give equal parts.
    Random { seed: u32 },
}

/// The grid has 1 part for each beat of the bar, along its rows or along its columns.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Along {
    Rows,
    Columns,
}

/// The beat transform of the fork.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct OnBeat {
    pub effect: Effect,
    pub selection: Selection,
    pub along: Along,
}

/// How a frame lies on the grid of a group. The default changes nothing.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Placement {
    pub turn: Turn,
    pub mirror: Mirror,
    pub on_beat: Option<OnBeat>,
}

impl Placement {
    /// The size of the frame that the script draws for a group of this size, in cells:
    /// columns, then rows. A quarter turn swaps the 2 counts.
    pub fn canvas(&self, columns: u16, rows: u16) -> (u16, u16) {
        match self.turn {
            Turn::None | Turn::Half => (columns, rows),
            Turn::Quarter | Turn::ThreeQuarters => (rows, columns),
        }
    }

    /// The colour of the cell of the group at a column and a row. `column` and `row` count
    /// from 0. A cell of a group counts from 1 in the engine: the lane converts.
    /// `beat` is the grid of the desk (`Reading.beat`): a whole number is a beat, a multiple
    /// of 4 starts a bar. The cell is RGB for each kind of channels, as the fork works on RGB.
    pub fn cell(&self, frame: &MatrixPreview, beat: f64, column: u16, row: u16) -> Cell {
        // A turn swaps the counts or keeps them, so the reverse of `canvas` is `canvas`.
        let size = self.canvas(frame.columns(), frame.rows());
        if column >= size.0 || row >= size.1 {
            return Cell::default();
        }
        self.after_beat(frame, size, beat, column, row)
    }

    /// engine/src/huematrix.cpp:1829-1926, at 1 cell. The beat of the bar is the
    /// `m_currentBeat` of the fork. `as u64` gives 0 for a negative beat and for NaN.
    fn after_beat(
        &self,
        frame: &MatrixPreview,
        size: (u16, u16),
        beat: f64,
        column: u16,
        row: u16,
    ) -> Cell {
        let Some(on_beat) = self.on_beat else {
            return self.mirrored(frame, size, column, row);
        };
        let whole = beat as u64;
        let bar_beat = (whole % u64::from(BEATS_PER_BAR)) as u32;
        let (index, total) = match on_beat.along {
            Along::Rows => (row, size.1),
            Along::Columns => (column, size.0),
        };
        let affected = |part: u32| match on_beat.selection {
            Selection::Downbeat => bar_beat == BEATS_PER_BAR - 1,
            Selection::Walk => part == bar_beat,
            Selection::Random { seed } => part == random_part(seed, whole),
        };
        let index = u32::from(index);
        let hit = (0..PARTS)
            .filter(|&part| affected(part))
            .map(|part| segment_range(part, u32::from(total)))
            .find(|(start, end)| (*start..*end).contains(&index));
        let Some((start, end)) = hit else {
            return self.mirrored(frame, size, column, row);
        };
        match on_beat.effect {
            Effect::Mirror => {
                let column = match on_beat.along {
                    Along::Rows => size.0 - 1 - column,
                    // index is in start..end, so the sum is in start..end too.
                    Along::Columns => (start + end - 1 - index) as u16,
                };
                self.mirrored(frame, size, column, row)
            }
            Effect::Invert => {
                let Cell { r, g, b } = self.mirrored(frame, size, column, row);
                Cell::rgb(255 - r, 255 - g, 255 - b)
            }
            Effect::Blackout => Cell::rgb(0, 0, 0),
            Effect::Whiteout => Cell::rgb(255, 255, 255),
        }
    }

    /// engine/src/huematrix.cpp:1685-1732, at 1 cell of the turned frame.
    fn mirrored(&self, frame: &MatrixPreview, size: (u16, u16), column: u16, row: u16) -> Cell {
        let Mirror {
            horizontal,
            vertical,
            blend,
        } = self.mirror;
        let (other_column, other_row) = (size.0 - 1 - column, size.1 - 1 - row);
        let join = |a: u8, b: u8| -> u8 {
            let (a, b) = (u16::from(a), u16::from(b));
            let joined = match blend {
                Blend::Flip => a,
                Blend::Max => a.max(b),
                Blend::Average => (a + b) / 2,
                Blend::Add => (a + b).min(255),
            };
            joined as u8
        };
        let mix = |a: Cell, b: Cell| Cell::rgb(join(a.r, b.r), join(a.g, b.g), join(a.b, b.b));
        match blend {
            // The half with the higher numbers takes the cells of the other half.
            Blend::Flip => {
                let column = if horizontal && column >= size.0 - size.0 / 2 {
                    other_column
                } else {
                    column
                };
                let row = if vertical && row >= size.1 - size.1 / 2 {
                    other_row
                } else {
                    row
                };
                self.turned(frame, size, column, row)
            }
            // The centre line of an odd count has no pair and keeps its cell.
            Blend::Max | Blend::Average | Blend::Add => {
                let joined = |row: u16| {
                    let cell = self.turned(frame, size, column, row);
                    if horizontal && other_column != column {
                        mix(cell, self.turned(frame, size, other_column, row))
                    } else {
                        cell
                    }
                };
                if vertical && other_row != row {
                    mix(joined(row), joined(other_row))
                } else {
                    joined(row)
                }
            }
        }
    }

    /// engine/src/huematrix.cpp:1656-1683, at 1 cell. The frame has the size of `canvas`.
    fn turned(&self, frame: &MatrixPreview, size: (u16, u16), column: u16, row: u16) -> Cell {
        let (source_column, source_row) = match self.turn {
            Turn::None => (column, row),
            Turn::Quarter => (row, frame.rows() - 1 - column),
            Turn::Half => (size.0 - 1 - column, size.1 - 1 - row),
            Turn::ThreeQuarters => (frame.columns() - 1 - row, column),
        };
        frame.at(source_column, source_row)
    }
}

/// engine/src/huematrix.cpp:1820-1827: the first and the end index of a part.
fn segment_range(part: u32, total: u32) -> (u32, u32) {
    let base = total / PARTS;
    let remainder = total % PARTS;
    let start = part * base + part.min(remainder);
    (start, start + base + u32::from(part < remainder))
}

/// The part of `Selection::Random` at a whole beat: the finaliser of SplitMix64 on the seed
/// and the beat. The fork takes a global random source here (huematrix.cpp:878-882).
fn random_part(seed: u32, beat: u64) -> u32 {
    let mut z = u64::from(seed).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ beat;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    ((z ^ (z >> 31)) % u64::from(PARTS)) as u32
}
