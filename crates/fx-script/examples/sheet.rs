//! The pictures of the scripts of the fork, for a person: `out/sheet.png` has one tile for
//! each script, and `out/gallery.html` shows 5 frames of each script.
//!
//! Each script draws 16 by 16 cells from the frames of `support::input`: 60 frames for each
//! second, 120 beats for each minute from beat 2.5, and audio values that change.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts of the fork, starts the oracle and measures time; the crate does not"
)]
#[path = "../tests/support/mod.rs"]
mod support;

use std::fmt::Write as _;
use std::path::PathBuf;

use fx_script::{Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use support::{SEED, draw};

/// The cells of one tile, across and down.
const TILE: u16 = 16;
/// The frame of the sheet. It is in the second beat after the first bar line.
const SHEET_FRAME: usize = 60;
/// The frames of one script in the gallery.
const GALLERY_FRAMES: [usize; 5] = [24, 48, 60, 72, 96];
/// The tiles in one row of the sheet.
const ACROSS: usize = 10;
/// The colour between 2 tiles, so a black tile shows.
const BETWEEN: Cell = Cell::rgb(40, 40, 48);

fn main() {
    let out = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("out");
    std::fs::create_dir_all(out.join("gallery")).expect("the folder out/gallery");
    let library = support::library();
    let scripts = support::scripts();

    let pitch = TILE + 1;
    let mut sheet = MatrixPreview::new(
        ACROSS as u16 * pitch + 1,
        scripts.len().div_ceil(ACROSS) as u16 * pitch + 1,
        Channels::Rgb,
    );
    sheet.cells_mut().fill(BETWEEN);
    let mut figures = String::new();
    for (at, (file, source)) in scripts.iter().enumerate() {
        let mut script = Script::load(&library, source, SEED, Limits::default())
            .unwrap_or_else(|fault| panic!("{file}: {fault:?}"));
        let frames = draw(&mut script, (TILE, TILE), Channels::Rgb, 97)
            .unwrap_or_else(|fault| panic!("{file}: {fault:?}"));
        let frame =
            |index: usize| &frames[index * usize::from(TILE * TILE)..][..usize::from(TILE * TILE)];

        place(
            &mut sheet,
            (at % ACROSS) as u16 * pitch + 1,
            (at / ACROSS) as u16 * pitch + 1,
            frame(SHEET_FRAME),
        );
        let mut strip =
            MatrixPreview::new(GALLERY_FRAMES.len() as u16 * pitch - 1, TILE, Channels::Rgb);
        strip.cells_mut().fill(BETWEEN);
        for (slot, index) in GALLERY_FRAMES.into_iter().enumerate() {
            place(&mut strip, slot as u16 * pitch, 0, frame(index));
        }
        let picture = format!("gallery/{}.png", file.trim_end_matches(".js"));
        std::fs::write(out.join(&picture), strip.png(5)).expect("a picture of the gallery");
        let name = script.name().replace('&', "&amp;").replace('<', "&lt;");
        writeln!(figures, r#"<figure><img src="{picture}" alt="{name}"><figcaption>{}. {name} <small>{file}</small></figcaption></figure>"#, at + 1).unwrap();
    }
    std::fs::write(out.join("sheet.png"), sheet.png(6)).expect("out/sheet.png");

    let page = format!(
        r#"<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>The HUE Matrix scripts of the fork in fx-script</title>
<style>
  body {{ background: #101014; color: #ddd; font: 14px/1.4 system-ui, sans-serif; margin: 24px; }}
  h1 {{ font-size: 20px; }}
  h2 {{ font-size: 16px; margin-top: 28px; }}
  img {{ image-rendering: pixelated; display: block; }}
  figure {{ display: inline-block; margin: 0 20px 18px 0; vertical-align: top; }}
  figcaption {{ margin-top: 4px; }}
  small {{ color: #999; }}
</style>
<h1>The {count} HUE Matrix scripts of the fork, drawn by the crate fx-script</h1>
<p>Each script draws a matrix of 16 by 16 cells. The script files are the files of the fork, with no change.
The inputs are the frames of the tests: 60 frames for each second, 120 beats for each minute, 5, 2 or 0 colours, and audio values that change.</p>
<h2>Frame {SHEET_FRAME} of each script</h2>
<img src="sheet.png" alt="One tile for each script">
<p>The tiles are in the order of the numbers below, row by row, {ACROSS} in each row.</p>
<h2>Frames {frames} and {last} of each script</h2>
{figures}</html>
"#,
        count = scripts.len(),
        frames = GALLERY_FRAMES[..4]
            .iter()
            .map(usize::to_string)
            .collect::<Vec<_>>()
            .join(", "),
        last = GALLERY_FRAMES[4]
    );
    std::fs::write(out.join("gallery.html"), page).expect("out/gallery.html");
    println!(
        "{} scripts: {} and {}",
        scripts.len(),
        out.join("sheet.png").display(),
        out.join("gallery.html").display()
    );
}

/// Copies a tile into a matrix. `left` and `top` are the place of its first cell.
fn place(matrix: &mut MatrixPreview, left: u16, top: u16, tile: &[Cell]) {
    let columns = usize::from(matrix.columns());
    for (row, cells) in tile.chunks(usize::from(TILE)).enumerate() {
        let start = (usize::from(top) + row) * columns + usize::from(left);
        matrix.cells_mut()[start..start + cells.len()].copy_from_slice(cells);
    }
}
