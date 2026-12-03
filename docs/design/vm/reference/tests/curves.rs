//! Part 2B, step 1: the arithmetic of a fade in `engine/2-curves.vm` against the formula
//! of the engine of today (`crates/engine-core/src/evaluate.rs`, `interpolate`).

use vm_reference::kernel::{Defs, Env, Value, eval};
use vm_reference::today::{Sizes, text};
use vm_reference::{program, sexp};

fn defs() -> Defs {
    let sizes = Sizes {
        plays: 1,
        grabs: 1,
        connections: 1,
        ids: 1,
        outputs: 1,
    };
    let text = text("a", sizes, 1, "(channel 0 0 0)", 1, "../engine");
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap().defs
}

fn call(d: &Defs, text: &str) -> Value {
    eval(d, &mut Env::default(), &sexp::parse(text).unwrap()[0]).unwrap()
}

/// A generator with no state outside: xorshift, 64 bits.
struct Dice(u64);
impl Dice {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    /// A number below `most`, with a number of bits that is drawn first: small and large.
    fn below(&mut self, most: u128) -> u128 {
        let wide = (u128::from(self.next()) << 64) | u128::from(self.next());
        let bits = self.next() % 128;
        (wide >> bits) % most
    }
}

/// `interpolate` of today, word for word, in 128 bits with no sign.
fn today(
    from: u16,
    to: u16,
    count: u128,
    part: u128,
    divisor: u128,
    left: bool,
    span: u128,
) -> u16 {
    let rounded = u128::from(from) * (span - count) + u128::from(to) * count + span / 2;
    let fraction = part * u128::from(to.abs_diff(from));
    let numerator = if from < to {
        let left_of_integer = left && fraction.is_multiple_of(divisor);
        rounded + fraction / divisor - u128::from(left_of_integer)
    } else {
        rounded - fraction.div_ceil(divisor)
    };
    (numerator / span) as u16
}

/// The product of a word and a number of 128 bits, as two parts of 64 and 80 bits.
fn wide(d: u128, a: u128) -> (u128, u128) {
    let (low, high) = (d * (a & u128::from(u64::MAX)), d * (a >> 64));
    (high + (low >> 64), low & u128::from(u64::MAX))
}

/// 20,000 generated fades where the formula of today has no overflow: spans and divisors
/// up to 2^110. Each value is equal.
#[test]
fn a_fade_is_the_fade_of_today() {
    let (d, mut dice) = (defs(), Dice(519));
    let mut left_ties = 0;
    for case in 0..20_000 {
        let span = dice.below(1 << 110) + 1;
        let divisor = dice.below(1 << 110) + 1;
        let (count, part) = (dice.below(span), dice.below(divisor));
        // Each fourth case has a part of 0: a tie with a left limit comes only there.
        let part = if case % 4 == 0 { 0 } else { part };
        let (from, to) = (dice.next() as u16, dice.next() as u16);
        let left = dice.next() % 2 == 0;
        // Today 0 - 1 is an overflow: a rising fade from 0 at a left limit of its start
        // with a span of 1. The program gives 0 there.
        if from == 0 && left && part == 0 && count == 0 && span == 1 {
            continue;
        }
        left_ties += u32::from(left && part == 0 && from < to);
        let text = format!("(call interpolate {from} {to} {count} {part} {divisor} {left} {span})");
        let want = today(from, to, count, part, divisor, left, span);
        assert_eq!(call(&d, &text), Value::Int(want.into()), "{text}");
    }
    assert!(left_ties > 1_000);
}

/// `muldiv` is exact up to the longest fade span, where the formula of today is above 128
/// bits: q x b + r is d x a, and r is less than b. 20,000 generated cases.
#[test]
fn muldiv_is_exact_up_to_the_longest_span() {
    let (d, mut dice) = (defs(), Dice(2026));
    let Value::Int(most) = call(&d, "weight-most") else {
        panic!("weight-most is no number");
    };
    assert_eq!(
        most,
        (1i128 << 44) * 4_000_000_000_000 * 25_600 * 32_767 * 100
    );
    for _ in 0..20_000 {
        let b = dice.below(most as u128) + 1;
        let (a, word) = (dice.below(b), u128::from(dice.next() as u16));
        let text = format!("(call muldiv {word} {a} {b})");
        let Value::Rec(parts) = call(&d, &text) else {
            panic!("{text} gives no record");
        };
        let (Value::Int(q), Value::Int(r)) = (&parts[0].1, &parts[1].1) else {
            panic!("{text} gives no numbers");
        };
        let (q, r) = (*q as u128, *r as u128);
        assert!(r < b, "{text}");
        let (high, low) = wide(q, b);
        let sum = low + (r & u128::from(u64::MAX));
        let back = (high + (r >> 64) + (sum >> 64), sum & u128::from(u64::MAX));
        assert_eq!(back, wide(word, a), "{text}");
    }
}
