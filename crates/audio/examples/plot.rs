//! The audio values of a sound as a picture.
//!
//! `cargo run --release --example plot -- <pcm> <png>`. The PCM file has `f32` samples at
//! 30,000 Hz, the low byte first. Each column of the picture is one block, the time goes to
//! the right. From the top: the low, mid and full bank (the low band at the bottom of each),
//! the powers beat, bass, low, mid and high, then the beat, onset and kick events.

#[allow(dead_code, reason = "the plot uses only a part of the sounds")]
#[path = "../tests/sounds/mod.rs"]
mod sounds;

use audio::{Analyser, BANDS, Events, Parameters};
use matrix_preview::{Cell, Channels, MatrixPreview};

/// The rows of one power and of one event.
const STRIP: u16 = 8;
/// The dark row between 2 parts.
const GAP: Cell = Cell::rgb(40, 40, 40);

/// A level from 0 to 1 as a colour from black through blue and red to yellow.
fn heat(level: f32) -> Cell {
    let level = level.clamp(0.0, 1.0);
    let part = |from: f32, to: f32| ((level - from) / (to - from)).clamp(0.0, 1.0);
    let byte = |part: f32| (part * 255.0) as u8;
    Cell::rgb(
        byte(part(0.25, 0.6)),
        byte(part(0.6, 1.0)),
        byte(part(0.0, 0.25) - part(0.4, 0.6)),
    )
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut arguments = std::env::args().skip(1);
    let (Some(pcm), Some(png)) = (arguments.next(), arguments.next()) else {
        return Err("use: plot <pcm> <png>".into());
    };
    let blocks = sounds::blocks(&sounds::read(&std::fs::read(&pcm)?));
    let bands = BANDS as u16;
    let rows = 3 * (bands + 1) + 5 * STRIP + 1 + 3 * STRIP;
    let columns = u16::try_from(blocks.len())?;
    let mut picture = MatrixPreview::new(columns, rows, Channels::Rgb);
    let width = usize::from(columns);
    let cells = picture.cells_mut();
    let mut put = |column: usize, row: u16, cell: Cell| {
        if let Some(to) = cells.get_mut(usize::from(row) * width + column) {
            *to = cell;
        }
    };

    let mut analyser = Analyser::new(Parameters::default());
    let mut last = Events::default();
    let (mut onsets, mut beats, mut kicks) = (0, 0, 0);
    for (column, hop) in blocks.iter().enumerate() {
        let values = analyser.push(hop);
        let mut row = 0;
        for bank in &values.banks {
            for band in 0..bands {
                let level = bank
                    .processed
                    .get(usize::from(band))
                    .copied()
                    .unwrap_or_default();
                put(column, row + bands - 1 - band, heat(level));
            }
            row += bands;
            put(column, row, GAP);
            row += 1;
        }
        let powers = &values.powers;
        for power in [
            powers.beat,
            powers.bass,
            powers.low,
            powers.mid,
            powers.high,
        ] {
            for line in 0..STRIP {
                put(column, row + line, heat(power));
            }
            row += STRIP;
        }
        put(column, row, GAP);
        row += 1;
        let events = values.events;
        let fired = [
            (events.beat > last.beat, Cell::rgb(255, 255, 255)),
            (events.onset > last.onset, Cell::rgb(255, 220, 0)),
            (events.kick > last.kick, Cell::rgb(255, 40, 40)),
        ];
        for (fired, colour) in fired {
            if fired {
                for line in 0..STRIP {
                    put(column, row + line, colour);
                }
            }
            row += STRIP;
        }
        beats += u64::from(events.beat > last.beat);
        onsets += u64::from(events.onset > last.onset);
        kicks += u64::from(events.kick > last.kick);
        last = events;
    }
    std::fs::write(&png, picture.png(1))?;
    println!("{columns} blocks, {rows} rows: {beats} beats, {onsets} onsets, {kicks} kicks");
    Ok(())
}
