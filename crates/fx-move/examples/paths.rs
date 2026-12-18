//! Writes `out/paths.png`: one tile for each shape, and one tile with a turn of 30 degrees.
//!
//! A tile shows the plane of pan (to the right) and tilt (up). Grey dots are the path. The
//! places of 4 heads at the phase 0.1 with a spread of 1 are squares: head 0 red, head 1 green,
//! head 2 blue, head 3 yellow.
//! Run: cargo run --release --example paths

use fx_move::{Move, Shape};
use matrix_preview::{Cell, Channels, MatrixPreview};

/// The side of a tile and the gap between tiles, in cells.
const TILE: u16 = 64;
const GAP: u16 = 4;
/// Cells for one degree.
const CELLS_PER_DEGREE: f32 = 0.8;

fn main() {
    let tiles = [
        Move {
            shape: Shape::Circle,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Eight,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Line,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Line2,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Diamond,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Square,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::SquareChoppy,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::SquareTrue,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Leaf,
            width: 60.0,
            height: 60.0,
            turn: 0.0,
            spread: 1.0,
        },
        Move {
            shape: Shape::Square,
            width: 60.0,
            height: 30.0,
            turn: 30.0,
            spread: 1.0,
        },
    ];
    let heads = [
        Cell::rgb(255, 40, 40),
        Cell::rgb(40, 255, 40),
        Cell::rgb(60, 120, 255),
        Cell::rgb(255, 230, 0),
    ];
    let per_row = 5;
    let columns = per_row * (TILE + GAP) + GAP;
    let rows = 2 * (TILE + GAP) + GAP;
    let mut frame = MatrixPreview::new(columns, rows, Channels::Rgb);
    for (index, effect) in (0u16..).zip(tiles) {
        let left = GAP + index % per_row * (TILE + GAP);
        let top = GAP + index / per_row * (TILE + GAP);
        let tile = i32::from(TILE);
        let mut set = |c: i32, r: i32, cell: Cell| {
            if (0..tile).contains(&c) && (0..tile).contains(&r) {
                let at = usize::from(top + r as u16) * usize::from(columns)
                    + usize::from(left + c as u16);
                frame.cells_mut()[at] = cell;
            }
        };
        for c in 0..tile {
            for r in 0..tile {
                let shade = if c == tile / 2 || r == tile / 2 {
                    50
                } else {
                    22
                };
                set(c, r, Cell::rgb(shade, shade, shade));
            }
        }
        // pan to the right and tilt up, from the centre of the tile
        let mut paint = |pan: f32, tilt: f32, size: i32, cell: Cell| {
            let column = tile / 2 + (pan * CELLS_PER_DEGREE).round() as i32;
            let row = tile / 2 - (tilt * CELLS_PER_DEGREE).round() as i32;
            for dy in -size..=size {
                for dx in -size..=size {
                    set(column + dx, row + dy, cell);
                }
            }
        };
        for step in 0..720 {
            let offset = effect.offset(f64::from(step) / 720.0, 0, 1);
            paint(offset.pan, offset.tilt, 0, Cell::rgb(170, 170, 170));
        }
        for (head, colour) in (0u16..4).zip(heads).rev() {
            let offset = effect.offset(0.1, head, 4);
            paint(offset.pan, offset.tilt, 1, colour);
        }
    }
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/out/paths.png");
    std::fs::write(path, frame.png(3)).expect("the folder out/ exists");
    println!("{path}: {} by {} cells", columns, rows);
}
