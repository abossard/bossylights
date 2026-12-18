//! The frame of a matrix: a grid of cells, row by row. A cell is the light of one head.
//!
//! One type carries each image of the FX crates: the frame of a script, the frame that
//! goes to a group, the plot of the audio values and the view of the rig. `png` is the
//! one way to make a file of it, for a test and for a person.
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

use alloc::vec;
use alloc::vec::Vec;

/// The colour of one cell, as a person sees it: red, green and blue from 0 to 255. A cell
/// has no stored white. The white of an RGBW head is a calculation, see [`Cell::white`].
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Cell {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

impl Cell {
    pub const fn rgb(r: u8, g: u8, b: u8) -> Cell {
        Cell { r, g, b }
    }

    /// The part for a white channel: the smallest of red, green and blue, from 0 to 255.
    /// This is the rule of the fork and of the rig, which splits white on the way to DMX.
    pub const fn white(self) -> u8 {
        let Cell { r, g, b } = self;
        if r < g {
            if r < b { r } else { b }
        } else if g < b {
            g
        } else {
            b
        }
    }
}

/// The channels of each cell of a matrix.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Channels {
    Rgb,
    Rgbw,
}

/// A grid of cells. Its size is fixed when it is made, so a frame allocates nothing.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct MatrixPreview {
    columns: u16,
    rows: u16,
    channels: Channels,
    cells: Vec<Cell>,
}

impl MatrixPreview {
    /// A black matrix. A size of 0 gives 1, so a matrix always has a cell.
    pub fn new(columns: u16, rows: u16, channels: Channels) -> MatrixPreview {
        let (columns, rows) = (columns.max(1), rows.max(1));
        MatrixPreview {
            columns,
            rows,
            channels,
            cells: vec![Cell::default(); usize::from(columns) * usize::from(rows)],
        }
    }

    pub fn columns(&self) -> u16 {
        self.columns
    }

    pub fn rows(&self) -> u16 {
        self.rows
    }

    pub fn channels(&self) -> Channels {
        self.channels
    }

    /// The cells, row by row from the top: the cell at column c and row r is at `r * columns + c`.
    pub fn cells(&self) -> &[Cell] {
        &self.cells
    }

    pub fn cells_mut(&mut self) -> &mut [Cell] {
        &mut self.cells
    }

    /// The cell at a column and a row, counted from 0. Outside the matrix it is black.
    pub fn at(&self, column: u16, row: u16) -> Cell {
        if column >= self.columns || row >= self.rows {
            return Cell::default();
        }
        self.cells
            .get(usize::from(row) * usize::from(self.columns) + usize::from(column))
            .copied()
            .unwrap_or_default()
    }

    /// The matrix as a PNG file. Each cell is a square of `scale` pixels, so a small grid is
    /// easy to see. The grid shows each cell as it is. An RGBW matrix has a second grid at its
    /// right, after a gap of 1 black cell: `white()` of each cell, as grey.
    pub fn png(&self, scale: u16) -> Vec<u8> {
        let scale = usize::from(scale.max(1));
        let columns = usize::from(self.columns);
        let shown = match self.channels {
            Channels::Rgb => columns,
            Channels::Rgbw => columns * 2 + 1,
        };
        let (width, height) = (shown * scale, usize::from(self.rows) * scale);
        let mut raw = Vec::with_capacity(height * (1 + width * 3));
        let mut line = Vec::with_capacity(1 + width * 3);
        for row in self.cells.chunks(columns) {
            line.clear();
            line.push(0); // filter type 0: the bytes of the line as they are
            let white = row.iter().map(|cell| [cell.white(); 3]);
            let gap = core::iter::once([0; 3]);
            let colour = row.iter().map(|cell| [cell.r, cell.g, cell.b]);
            let grids: &mut dyn Iterator<Item = [u8; 3]> = match self.channels {
                Channels::Rgb => &mut colour.chain(gap.take(0)).chain(white.take(0)),
                Channels::Rgbw => &mut colour.chain(gap.take(1)).chain(white.take(columns)),
            };
            for pixel in grids {
                for _ in 0..scale {
                    line.extend_from_slice(&pixel);
                }
            }
            for _ in 0..scale {
                raw.extend_from_slice(&line);
            }
        }
        let mut file = Vec::with_capacity(raw.len() + raw.len() / 65_535 * 5 + 64);
        file.extend_from_slice(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
        let mut header = Vec::with_capacity(13);
        header.extend_from_slice(&(width as u32).to_be_bytes());
        header.extend_from_slice(&(height as u32).to_be_bytes());
        header.extend_from_slice(&[8, 2, 0, 0, 0]); // 8 bits, colour type 2 (RGB), no interlace
        chunk(&mut file, b"IHDR", &header);
        chunk(&mut file, b"IDAT", &stored(&raw));
        chunk(&mut file, b"IEND", &[]);
        file
    }
}

/// The zlib stream of `raw` in stored blocks: no compression, so the encoder is a few lines.
fn stored(raw: &[u8]) -> Vec<u8> {
    let mut stream = Vec::with_capacity(raw.len() + raw.len() / 65_535 * 5 + 16);
    stream.extend_from_slice(&[0x78, 0x01]);
    let mut blocks = raw.chunks(65_535).peekable();
    while let Some(block) = blocks.next() {
        let length = block.len() as u16;
        stream.push(u8::from(blocks.peek().is_none()));
        stream.extend_from_slice(&length.to_le_bytes());
        stream.extend_from_slice(&(!length).to_le_bytes());
        stream.extend_from_slice(block);
    }
    let (mut a, mut b) = (1u32, 0u32);
    for byte in raw {
        a = (a + u32::from(*byte)) % 65_521;
        b = (b + a) % 65_521;
    }
    stream.extend_from_slice(&((b << 16) | a).to_be_bytes());
    stream
}

fn chunk(file: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    file.extend_from_slice(&(data.len() as u32).to_be_bytes());
    file.extend_from_slice(kind);
    file.extend_from_slice(data);
    let mut crc = !0u32;
    for byte in kind.iter().chain(data) {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            crc = if crc & 1 == 1 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    file.extend_from_slice(&(!crc).to_be_bytes());
}
