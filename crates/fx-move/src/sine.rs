//! The sine and the cosine of a part of a turn, with no function of a library.
//!
//! The functions use only addition, subtraction, multiplication and casts of `f64`. These
//! operations give the same bits on each machine, so the result has the same bits too.
//!
//! The largest error, against the exact sine and cosine, is below 1e-15. The Taylor series
//! below stops after the term in x^21 (sine) and x^20 (cosine). On 0 to pi/2 the first term
//! that it leaves out is below (pi/2)^23 / 23! = 1.3e-18 (sine) and (pi/2)^22 / 22! = 1.9e-17
//! (cosine). The rounding of 11 steps of Horner adds at most a few units of 2^-53 = 1.1e-16.

/// Half of pi, the nearest `f64`.
const QUARTER_TURN: f64 = core::f64::consts::FRAC_PI_2;

/// The sine and the cosine of `part` of a full turn: `part` 0.25 is 90 degrees.
/// `part` must be in 0 to 1, 1 not included.
pub(crate) fn sin_cos(part: f64) -> (f64, f64) {
    let quarters = part * 4.0; // exact: a product by a power of 2
    let quarter = quarters as u8; // 0 to 3: `part` is below 1
    let x = (quarters - f64::from(quarter)) * QUARTER_TURN;
    let (s, c) = (sin_first_quarter(x), cos_first_quarter(x));
    match quarter {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

/// The sine of `x` in 0 to pi/2: the Taylor series to x^21, by Horner.
fn sin_first_quarter(x: f64) -> f64 {
    let x2 = x * x;
    let mut sum = 0.0;
    for n in (0..=10).rev() {
        // term n: (-1)^n x^(2n+1) / (2n+1)!, so its factor to term n - 1 is -x^2 / ((2n)(2n+1))
        sum = 1.0 - x2 * sum / f64::from((2 * n + 2) * (2 * n + 3));
    }
    x * sum
}

/// The cosine of `x` in 0 to pi/2: the Taylor series to x^20, by Horner.
fn cos_first_quarter(x: f64) -> f64 {
    let x2 = x * x;
    let mut sum = 0.0;
    for n in (0..=10).rev() {
        sum = 1.0 - x2 * sum / f64::from((2 * n + 1) * (2 * n + 2));
    }
    sum
}
