// Code and formulas in this file come from Q Light Controller Plus, engine/src/huecolor.h.
// Copyright (c) QLC+ contributors.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
//
// Copyright (c) 2026 Andre Bossard.

//! The 2 colour rules of the fork, `engine/src/huecolor.h:44-92`, in the same 32-bit
//! arithmetic. Calculations: no engine, no state.

use matrix_preview::Cell;

/// The cell of one pixel that a script drew: hue, saturation and value from 0 to 1.
/// This is `HUEColor::hsvToRgb`. A value that is not a number counts as 0, and the hue wraps.
pub(crate) fn cell(hue: f32, saturation: f32, value: f32) -> Cell {
    let [hue, saturation, value] =
        [hue, saturation, value].map(|part| if part.is_finite() { part } else { 0.0 });
    let mut hue = hue - hue.floor();
    if hue < 0.0 {
        hue += 1.0;
    }
    let saturation = saturation.clamp(0.0, 1.0);
    let value = value.clamp(0.0, 1.0);

    let chroma = value * saturation;
    let second = chroma * (1.0 - ((hue * 6.0) % 2.0 - 1.0).abs());
    let floor = value - chroma;
    let (red, green, blue) = match (hue * 6.0) as i32 % 6 {
        0 => (chroma, second, 0.0),
        1 => (second, chroma, 0.0),
        2 => (0.0, chroma, second),
        3 => (0.0, second, chroma),
        4 => (second, 0.0, chroma),
        _ => (chroma, 0.0, second),
    };
    Cell::rgb(
        channel(red + floor),
        channel(green + floor),
        channel(blue + floor),
    )
}

/// `qRound` of Qt for a number that is not negative: add a half in 32 bits, then cut.
fn channel(level: f32) -> u8 {
    (level * 255.0 + 0.5) as u8
}

/// The hue, saturation and value of the light that a person sees in a cell, each from 0 to
/// 1. This is `HUEColor::rgbToHsv`.
pub(crate) fn hsv(cell: Cell) -> [f32; 3] {
    let [red, green, blue] = [cell.r, cell.g, cell.b].map(|level| f32::from(level) / 255.0);
    let most = red.max(green).max(blue);
    let spread = most - red.min(green).min(blue);
    let saturation = if most == 0.0 { 0.0 } else { spread / most };
    let hue = if spread == 0.0 {
        0.0
    } else if most == red {
        ((green - blue) / spread + 6.0) % 6.0 / 6.0
    } else if most == green {
        ((blue - red) / spread + 2.0) / 6.0
    } else {
        ((red - green) / spread + 4.0) / 6.0
    };
    [hue, saturation, most]
}
