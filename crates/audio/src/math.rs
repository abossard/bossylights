//! The float functions of the analysis. `core` has none of them on the stable toolchain,
//! and the crate has no dependency. They compute with `+`, `-`, `*`, `/` and casts only, so
//! they give the same bits on each machine.
//!
//! aubio calls the `float` functions of the C library (`sqrtf`, `logf`, `expf`, `cosf`,
//! `log10f`, `powf`, `floorf`). The functions with the same names here compute in `f64` and
//! round the result one time to `f32`. So a result is the `f32` nearest to the exact value,
//! but for an input where the exact value is within 7 parts in 10^16 of the middle between
//! 2 `f32` values. `sqrtf` is exact for each input.

use core::f64::consts::{LN_10, LOG10_E};

/// ln 2 in 2 parts. The high part has 32 bits, so a small whole number times it is exact.
const LN_2_HIGH: f64 = f64::from_bits(0x3FE6_2E42_FEE0_0000);
const LN_2_LOW: f64 = f64::from_bits(0x3DEA_39EF_3579_3C76);
/// 1 / ln 2.
const PER_LN_2: f64 = core::f64::consts::LOG2_E;

/// A quarter turn (pi / 2) in 2 parts. The high part has 33 bits.
const QUARTER_HIGH: f64 = f64::from_bits(0x3FF9_21FB_5440_0000);
const QUARTER_LOW: f64 = f64::from_bits(0x3DD0_B461_1A62_6331);
/// 1 / (pi / 2).
const PER_QUARTER: f64 = core::f64::consts::FRAC_2_PI;

/// The bits of 1.0: the exponent of a value between 1 and 2.
const ONE: u64 = 0x3FF0_0000_0000_0000;
const FRACTION: u64 = 0x000F_FFFF_FFFF_FFFF;

/// 1 / n! for n from 14 down to 0: the series of e to the power r.
const EXP_SERIES: [f64; 15] = [
    1.0 / 87_178_291_200.0,
    1.0 / 6_227_020_800.0,
    1.0 / 479_001_600.0,
    1.0 / 39_916_800.0,
    1.0 / 3_628_800.0,
    1.0 / 362_880.0,
    1.0 / 40_320.0,
    1.0 / 5_040.0,
    1.0 / 720.0,
    1.0 / 120.0,
    1.0 / 24.0,
    1.0 / 6.0,
    1.0 / 2.0,
    1.0,
    1.0,
];

/// 1 / n for n = 23, 21, and so on down to 1: the series of the inverse hyperbolic tangent.
const ATANH_SERIES: [f64; 12] = [
    1.0 / 23.0,
    1.0 / 21.0,
    1.0 / 19.0,
    1.0 / 17.0,
    1.0 / 15.0,
    1.0 / 13.0,
    1.0 / 11.0,
    1.0 / 9.0,
    1.0 / 7.0,
    1.0 / 5.0,
    1.0 / 3.0,
    1.0,
];

/// The series of sin(r) / r in r^2: 1 / 21!, -1 / 19!, and so on down to 1 / 1!.
const SIN_SERIES: [f64; 11] = [
    1.0 / 51_090_942_171_709_440_000.0,
    -1.0 / 121_645_100_408_832_000.0,
    1.0 / 355_687_428_096_000.0,
    -1.0 / 1_307_674_368_000.0,
    1.0 / 6_227_020_800.0,
    -1.0 / 39_916_800.0,
    1.0 / 362_880.0,
    -1.0 / 5_040.0,
    1.0 / 120.0,
    -1.0 / 6.0,
    1.0,
];

/// The series of cos(r) in r^2: 1 / 20!, -1 / 18!, and so on down to 1 / 0!.
const COS_SERIES: [f64; 11] = [
    1.0 / 2_432_902_008_176_640_000.0,
    -1.0 / 6_402_373_705_728_000.0,
    1.0 / 20_922_789_888_000.0,
    -1.0 / 87_178_291_200.0,
    1.0 / 479_001_600.0,
    -1.0 / 3_628_800.0,
    1.0 / 40_320.0,
    -1.0 / 720.0,
    1.0 / 24.0,
    -1.0 / 2.0,
    1.0,
];

/// The polynomial with these terms, highest power first, at `x`.
#[inline]
fn series(terms: &[f64], x: f64) -> f64 {
    terms.iter().fold(0.0, |sum, term| sum * x + term)
}

/// 2 to the power `k`, for `k` from -1022 to 1023.
const fn power_of_2(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// e to the power `x`.
pub(crate) fn exp(x: f64) -> f64 {
    if x.is_nan() {
        return x;
    }
    if x > 710.0 {
        return f64::INFINITY;
    }
    if x < -746.0 {
        return 0.0;
    }
    // x = k ln 2 + r, with r from -0.35 to 0.35. Then the result is e^r times 2^k.
    let k = (x * PER_LN_2 + if x < 0.0 { -0.5 } else { 0.5 }) as i32;
    let r = (x - f64::from(k) * LN_2_HIGH) - f64::from(k) * LN_2_LOW;
    // 2 steps, so that a result below the normal range keeps its bits.
    series(&EXP_SERIES, r) * power_of_2(k / 2) * power_of_2(k - k / 2)
}

/// The natural logarithm of `x`.
pub(crate) fn ln(x: f64) -> f64 {
    if (f64::MIN_POSITIVE..f64::INFINITY).contains(&x) {
        ln_of_normal(x)
    } else if x.is_nan() || x < 0.0 {
        f64::NAN
    } else if x == 0.0 {
        f64::NEG_INFINITY
    } else if x == f64::INFINITY {
        x
    } else {
        // A value below the normal range.
        ln_of_normal(x * power_of_2(54)) - 54.0 * core::f64::consts::LN_2
    }
}

/// The natural logarithm of an `x` above 0 in the normal range. The code has no branch on
/// the value of `x`: for the 2,049 bins of the onset, a version with a branch took 2 times
/// as long.
#[inline]
fn ln_of_normal(x: f64) -> f64 {
    // x = m 2^e, with m from 181/256 to 181/128: near the square root of 1/2 and of 2. An
    // m from 181/128 on becomes its half.
    let bits = x.to_bits();
    let halve = u64::from(bits & FRACTION >= 53 << 45);
    let m = f64::from_bits((bits & FRACTION | ONE) - (halve << 52));
    let e = ((bits >> 52) as i64 - 1023 + halve as i64) as f64;
    // ln m = 2 atanh(s) = 2 s (1 + s^2 / 3 + s^4 / 5 + ..), with s from -0.172 to 0.172.
    let s = (m - 1.0) / (m + 1.0);
    e * LN_2_HIGH + (2.0 * s * series(&ATANH_SERIES, s * s) + e * LN_2_LOW)
}

/// The sine and the cosine of `x`, for an `x` from -1000 to 1000.
pub(crate) fn sin_cos(x: f64) -> (f64, f64) {
    // x = n quarter turns + r, with r from -pi / 4 to pi / 4.
    let n = (x * PER_QUARTER + if x < 0.0 { -0.5 } else { 0.5 }) as i32;
    let r = (x - f64::from(n) * QUARTER_HIGH) - f64::from(n) * QUARTER_LOW;
    let square = r * r;
    let (sin, cos) = (r * series(&SIN_SERIES, square), series(&COS_SERIES, square));
    match n.rem_euclid(4) {
        0 => (sin, cos),
        1 => (cos, -sin),
        2 => (-sin, -cos),
        _ => (-cos, sin),
    }
}

/// `sqrtf`: the square root of `x`, rounded to the nearest `f32` for each `x`.
///
/// The root of an `f32` is never nearer than 1 part in 2^51 to the middle between 2 `f32`
/// values. 4 steps of Newton in `f64` are nearer than that to the root, so the one rounding
/// to `f32` gives the same value as the instruction of a processor.
pub(crate) fn sqrtf(x: f32) -> f32 {
    if x.is_nan() || x < 0.0 {
        return f32::NAN;
    }
    if x == 0.0 || x == f32::INFINITY {
        return x;
    }
    let x = f64::from(x);
    // The first value has half the exponent of x: it is within 7 % of the root. Each step
    // then doubles the number of correct digits.
    let mut root = f64::from_bits((x.to_bits() >> 1) + (ONE >> 1));
    for _ in 0..4 {
        root = 0.5 * (root + x / root);
    }
    root as f32
}

/// The square root of `x`.
pub(crate) fn sqrt(x: f64) -> f64 {
    if x.is_nan() || x < 0.0 {
        return f64::NAN;
    }
    if x == 0.0 || x == f64::INFINITY {
        return x;
    }
    if x < f64::MIN_POSITIVE {
        return sqrt(x * power_of_2(108)) * power_of_2(-54);
    }
    // The first value has half the exponent of x: it is within 7 % of the root. Each step
    // of Newton then doubles the number of correct digits.
    let mut root = f64::from_bits((x.to_bits() >> 1) + (ONE >> 1));
    for _ in 0..5 {
        root = 0.5 * (root + x / root);
    }
    root
}

/// `floorf`: the largest whole number that is not above `x`.
pub(crate) fn floorf(x: f32) -> f32 {
    // An `f32` from 2^23 on is a whole number. This test also keeps NaN and the infinities.
    if x.is_nan() || x.abs() >= 8_388_608.0 {
        return x;
    }
    let whole = x as i32 as f32;
    if whole > x { whole - 1.0 } else { whole }
}

/// `logf`: the natural logarithm. An `f32` above 0 is in the normal range of `f64`.
#[inline]
pub(crate) fn logf(x: f32) -> f32 {
    let result = ln_of_normal(f64::from(x)) as f32;
    if x > 0.0 && x < f32::INFINITY {
        result
    } else if x == 0.0 {
        f32::NEG_INFINITY
    } else if x == f32::INFINITY {
        x
    } else {
        f32::NAN
    }
}

/// The logarithm of `x` to the base 10.
pub(crate) fn log10(x: f64) -> f64 {
    ln(x) * LOG10_E
}

/// `log10f`: the logarithm to the base 10.
pub(crate) fn log10f(x: f32) -> f32 {
    log10(f64::from(x)) as f32
}

/// `expf`: e to the power `x`.
pub(crate) fn expf(x: f32) -> f32 {
    exp(f64::from(x)) as f32
}

/// `powf(10, x)`: 10 to the power `x`.
pub(crate) fn power_of_10f(x: f32) -> f32 {
    exp(f64::from(x) * LN_10) as f32
}

/// `cosf`: the cosine, for an `x` from -1000 to 1000.
pub(crate) fn cosf(x: f32) -> f32 {
    sin_cos(f64::from(x)).1 as f32
}

/// `pow(x, y)` in `f64`, for an `x` that is not negative and a `y` above 0.
pub(crate) fn power(x: f64, y: f64) -> f64 {
    if x == 0.0 { 0.0 } else { exp(y * ln(x)) }
}
