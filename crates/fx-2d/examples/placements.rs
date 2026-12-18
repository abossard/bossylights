//! Writes `out/placements.png`: 1 tile for each placement, on a group of 9 columns and 5
//! rows. The tiles are in a grid of 4 tiles for each line, with 1 black cell between them.
//! The program writes the name of each line of tiles.

use fx_2d::{Along, Blend, Effect, Mirror, OnBeat, Placement, Selection, Turn};
use matrix_preview::{Cell, Channels, MatrixPreview};

const GROUP: (u16, u16) = (9, 5);

/// The frame of a script: red goes up to the right, green goes up to the bottom, and the
/// cell at the top left is white.
fn drawn(columns: u16, rows: u16) -> MatrixPreview {
    let mut frame = MatrixPreview::new(columns, rows, Channels::Rgb);
    for row in 0..rows {
        for column in 0..columns {
            let red = u32::from(column) * 255 / u32::from(columns.max(2) - 1);
            let green = u32::from(row) * 255 / u32::from(rows.max(2) - 1);
            frame.cells_mut()[usize::from(row) * usize::from(columns) + usize::from(column)] =
                Cell::rgb(red as u8, green as u8, 40);
        }
    }
    frame.cells_mut()[0] = Cell::rgb(255, 255, 255);
    frame
}

fn main() {
    let mirror = |horizontal, vertical, blend| Placement {
        mirror: Mirror {
            horizontal,
            vertical,
            blend,
        },
        ..Placement::default()
    };
    let blends = [Blend::Flip, Blend::Max, Blend::Average, Blend::Add];
    let turns = [Turn::None, Turn::Quarter, Turn::Half, Turn::ThreeQuarters];
    let on_beat = |effect, selection, along| Placement {
        on_beat: Some(OnBeat {
            effect,
            selection,
            along,
        }),
        ..Placement::default()
    };
    let beats = |placement: Placement| [0.0, 1.0, 2.0, 3.0].map(|beat| (placement, beat));

    let lines: Vec<(String, [(Placement, f64); 4])> = vec![
        (
            "turn: none, quarter, half, three quarters".into(),
            turns.map(|turn| {
                (
                    Placement {
                        turn,
                        ..Placement::default()
                    },
                    0.0,
                )
            }),
        ),
        (
            "horizontal mirror: flip, max, average, add".into(),
            blends.map(|blend| (mirror(true, false, blend), 0.0)),
        ),
        (
            "vertical mirror: flip, max, average, add".into(),
            blends.map(|blend| (mirror(false, true, blend), 0.0)),
        ),
        (
            "both mirrors: flip, max, average, add".into(),
            blends.map(|blend| (mirror(true, true, blend), 0.0)),
        ),
        (
            "mirror, walk along columns: beat 0, 1, 2, 3".into(),
            beats(on_beat(Effect::Mirror, Selection::Walk, Along::Columns)),
        ),
        (
            "invert, walk along columns: beat 0, 1, 2, 3".into(),
            beats(on_beat(Effect::Invert, Selection::Walk, Along::Columns)),
        ),
        (
            "blackout, walk along columns: beat 0, 1, 2, 3".into(),
            beats(on_beat(Effect::Blackout, Selection::Walk, Along::Columns)),
        ),
        (
            "whiteout, walk along columns: beat 0, 1, 2, 3".into(),
            beats(on_beat(Effect::Whiteout, Selection::Walk, Along::Columns)),
        ),
        (
            "invert, walk along rows: beat 0, 1, 2, 3".into(),
            beats(on_beat(Effect::Invert, Selection::Walk, Along::Rows)),
        ),
        (
            "mirror, downbeat along columns: beat 0, 1, 2, 3".into(),
            beats(on_beat(Effect::Mirror, Selection::Downbeat, Along::Columns)),
        ),
        (
            "blackout, random along rows, seed 7: beat 0, 1, 2, 3".into(),
            beats(on_beat(
                Effect::Blackout,
                Selection::Random { seed: 7 },
                Along::Rows,
            )),
        ),
    ];

    let (tile_columns, tile_rows) = (GROUP.0 + 1, GROUP.1 + 1);
    let lines_count = lines.len() as u16;
    let mut sheet = MatrixPreview::new(
        tile_columns * 4 - 1,
        tile_rows * lines_count - 1,
        Channels::Rgb,
    );
    let sheet_columns = usize::from(sheet.columns());
    for (line, (label, tiles)) in (0u16..).zip(&lines) {
        println!("line {}: {label}", line + 1);
        for (tile, (placement, beat)) in (0u16..).zip(tiles) {
            let (columns, rows) = placement.canvas(GROUP.0, GROUP.1);
            let frame = drawn(columns, rows);
            for row in 0..GROUP.1 {
                for column in 0..GROUP.0 {
                    let x = usize::from(tile * tile_columns + column);
                    let y = usize::from(line * tile_rows + row);
                    sheet.cells_mut()[y * sheet_columns + x] =
                        placement.cell(&frame, *beat, column, row);
                }
            }
        }
    }
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/out/placements.png");
    std::fs::write(path, sheet.png(8)).expect("write the PNG file");
    println!(
        "{path}: {} by {} cells, 8 pixels for each cell",
        sheet.columns(),
        sheet.rows()
    );
}
