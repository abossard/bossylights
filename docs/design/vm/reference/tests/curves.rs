//! Part 2B, step 1: the arithmetic of a fade in `engine/2-curves.vm` against the formula
//! of the engine of today (`crates/engine-core/src/evaluate.rs`, `interpolate`).

use vm_reference::kernel::{Defs, Env, Value, eval};
use vm_reference::today::{Sizes, Tree, text};
use vm_reference::{program, sexp};

fn defs() -> Defs {
    let sizes = Sizes {
        plays: 1,
        grabs: 1,
        grab: 1,
        connections: 1,
        ids: 1,
        outputs: 1,
        tree: Tree::one(1),
    };
    let text = text("a", sizes, 1, "(channel 0 0 0)", "../engine");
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

/// `Moment` of today (`evaluate.rs`), word for word, but with `checked` steps where a
/// generated value can go past 128 bits: such a case is not in the compare.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Moment {
    count: u128,
    scale: u128,
    part: u128,
    divisor: u128,
    left: bool,
}

impl Moment {
    fn at0(scale: u128) -> Self {
        Self {
            count: 0,
            scale,
            part: 0,
            divisor: 1,
            left: false,
        }
    }
    fn before(self, edge: Self) -> bool {
        let phase = (self.count, self.part * edge.divisor);
        let edge = (edge.count, edge.part * self.divisor);
        phase < edge || (self.left && phase == edge)
    }
    fn carry(mut self) -> Self {
        if self.part >= self.divisor {
            self.count += 1;
            self.part -= self.divisor;
        }
        self
    }
    fn times(mut self, factor: u128) -> Self {
        let fraction = self.part * factor;
        self.count = self.count * factor + fraction / self.divisor;
        self.part = fraction % self.divisor;
        self
    }
    fn fade_weight(mut self, delay: Self, width: u128, percent: u8) -> Option<(Self, u128)> {
        if percent == 0 {
            return None;
        }
        self.count -= delay.count;
        let mut remaining = width - delay.count;
        if delay.part != 0 {
            self = self.times(delay.divisor);
            self.count -= delay.part;
            remaining = remaining * delay.divisor - delay.part;
        }
        let span = if remaining.is_multiple_of(100) {
            remaining / 100 * u128::from(percent)
        } else {
            self = self.times(100);
            remaining * u128::from(percent)
        };
        (self.count < span).then_some((self, span))
    }
    fn at_speed(mut self, speed: u8) -> Self {
        match speed {
            0 => {
                self.part = ((self.count % 2) * self.divisor + self.part) / 2;
                self.count /= 2;
                self
            }
            1 => self,
            _ => {
                self.count *= 2;
                self.part *= 2;
                self.carry()
            }
        }
    }
    /// `None`: nothing, as today. `Err`: the product of today is above 128 bits.
    fn shifted(
        mut self,
        span: u128,
        spread: u8,
        index: u16,
        count: u16,
    ) -> Result<Option<Self>, ()> {
        if spread == 0 || index == 0 || count == 0 {
            return Ok(Some(self));
        }
        let offset = ((span / 100) * u128::from(spread))
            .checked_mul(u128::from(index))
            .ok_or(())?;
        let lights = u128::from(count);
        self.count += offset / lights;
        let remainder = offset % lights;
        if remainder != 0 {
            let divisor = self.divisor.checked_mul(lights).ok_or(())?;
            if divisor > 1u128 << 112 {
                return Ok(None);
            }
            self.part = self.part * lights + remainder * self.divisor;
            self.divisor = divisor;
            self = self.carry();
        }
        Ok(Some(self))
    }
    fn text(self) -> String {
        format!(
            "(rec (count {}) (scale {}) (part {}) (divisor {}) (left {}))",
            self.count, self.scale, self.part, self.divisor, self.left
        )
    }
}

fn part<'v>(v: &'v Value, name: &str) -> &'v Value {
    let Value::Rec(parts) = v else {
        panic!("{v:?} is no record");
    };
    &parts.iter().find(|(n, _)| n == name).unwrap().1
}
fn number(v: &Value, name: &str) -> u128 {
    let Value::Int(n) = part(v, name) else {
        panic!("{name} is no number");
    };
    *n as u128
}
fn moment(v: &Value) -> Moment {
    Moment {
        count: number(v, "count"),
        scale: number(v, "scale"),
        part: number(v, "part"),
        divisor: number(v, "divisor"),
        left: *part(v, "left") == Value::Bool(true),
    }
}
fn some(v: &Value) -> Option<&Value> {
    match v {
        Value::Variant(tag, v) if tag == "some" => Some(v),
        Value::Variant(tag, _) if tag == "none" => None,
        _ => panic!("{v:?} is no option"),
    }
}

const FACTOR: u128 = 25_600;
const SCALE_MAX: u128 = 4_000_000_000_000 * FACTOR;

impl Dice {
    fn scale(&mut self) -> u128 {
        FACTOR * (self.below(4_000_000_000_000) + 1)
    }
    /// A place of an ordered target: (index, count), the index below the count. Each
    /// eighth one has no count or the index 0: no offset.
    fn place(&mut self) -> (u16, u16) {
        let count = match self.next() % 8 {
            0 => 0,
            1 => 32_767,
            2 => 1 + (self.next() % 12) as u16,
            _ => 1 + (self.next() % 32_767) as u16,
        };
        let index = match (count, self.next() % 8) {
            (0, _) | (_, 0) => 0,
            _ => (self.next() % u64::from(count)) as u16,
        };
        (index, count)
    }
    /// A time of the tree: a count below `most`, and a divisor up to 2^`bits`.
    fn local(&mut self, most: u128, scale: u128, bits: u32) -> Moment {
        let divisor = self.below(1 << bits) + 1;
        Moment {
            count: self.below(most),
            scale,
            part: if self.next().is_multiple_of(4) {
                0
            } else {
                self.below(divisor)
            },
            divisor,
            left: self.next().is_multiple_of(2),
        }
    }
}

/// `at-speed` on a time of the tree, with a divisor up to 2^112.
#[test]
fn a_speed_is_the_speed_of_today() {
    let (d, mut dice) = (defs(), Dice(8));
    for _ in 0..6_000 {
        let scale = dice.scale();
        let m = dice.local((1 << 60) * scale, scale, 112);
        let speed = (dice.next() % 3) as u8;
        let text = format!("(call at-speed {} {speed})", m.text());
        assert_eq!(moment(&call(&d, &text)), m.at_speed(speed), "{text}");
    }
}

/// The offset in two limbs is exact up to the longest measure, where the product of today
/// is above 128 bits: q x lights + r is (span / 100) x spread x index, and r is below
/// lights. 20,000 generated cases.
#[test]
fn the_offset_is_exact_up_to_the_longest_measure() {
    let (d, mut dice) = (defs(), Dice(60));
    let mut above = 0;
    for _ in 0..20_000 {
        let span = dice.below((1 << 60) * SCALE_MAX + 1);
        let spread = 1 + dice.next() % 100;
        let lights = 1 + dice.below(32_767);
        let index = dice.below(lights);
        let text = format!("(call offset {span} {spread} {index} {lights})");
        let out = call(&d, &text);
        let (q, r) = (number(&out, "q"), number(&out, "r"));
        assert!(r < lights, "{text}");
        let a = span / 100 * u128::from(spread);
        above += u32::from(a.checked_mul(index).is_none());
        let (high, low) = wide(lights, q);
        let sum = low + r;
        let back = (high + (sum >> 64), sum & u128::from(u64::MAX));
        assert_eq!(back, wide(index, a), "{text}");
    }
    assert!(above > 100, "{above} cases above 128 bits");
}

/// `shifted` against today: 20,000 generated times and places, with divisors that reach
/// the cap of 2^112. A case where the product of today is above 128 bits is not compared.
#[test]
fn a_shift_is_the_shift_of_today() {
    let (d, mut dice) = (defs(), Dice(112));
    let (mut capped, mut carried, mut compared, mut at_cap, mut whole_carry) = (0, 0, 0, 0, 0);
    for case in 0..20_000 {
        let scale = dice.scale();
        let measure = dice.below(1 << 60) + 1;
        let span = measure * scale;
        let bits = if case % 3 == 0 { 112 } else { 100 };
        let mut m = dice.local(3 * span, scale, bits);
        let (mut index, mut count) = dice.place();
        // Two edges: a divisor that the count takes to 2^112 or to 2^113, and a small
        // divisor, where the new part can be equal to the new divisor.
        if case % 16 == 5 {
            let j = 1 + (dice.next() % 14) as u32;
            (m.divisor, count) = (1 << (112 + (dice.next() % 2) as u32 - j), 1 << j);
            (m.part, index) = (
                dice.below(m.divisor),
                1 + (dice.next() % u64::from(count - 1).max(1)) as u16 % count,
            );
        } else if case % 16 == 6 {
            count = 2 + (dice.next() % 6) as u16;
            index = 1 + (dice.next() % u64::from(count - 1)) as u16;
            m.divisor = u128::from(count);
            m.part = dice.below(m.divisor);
        }
        let spread = [0, 1, 33, 50, 99, 100][(dice.next() % 6) as usize];
        let Ok(want) = m.shifted(span, spread, index, count) else {
            continue;
        };
        compared += 1;
        let text = format!(
            "(call shifted {} {span} {spread} {index} {count})",
            m.text()
        );
        let got = call(&d, &text);
        capped += u32::from(want.is_none());
        at_cap += u32::from(want.is_some_and(|w| w.divisor == 1 << 112));
        whole_carry += u32::from(want.is_some_and(|w| w.divisor != m.divisor && w.part == 0));
        let whole = span / 100 * u128::from(spread) * u128::from(index) / u128::from(count.max(1));
        carried += u32::from(want.is_some_and(|w| w.count == m.count + whole + 1));
        assert_eq!(some(&got).map(moment), want, "{text}");
    }
    assert!(
        compared > 15_000 && capped > 300 && carried > 300 && at_cap > 100 && whole_carry > 50,
        "{compared} {capped} {carried} {at_cap} {whole_carry}"
    );
}

/// A place with an index that is not below its count gives nothing. Today it gives a time
/// that is later than one pass. The compiler of today makes no such place.
#[test]
fn a_place_outside_its_count_gives_nothing() {
    let d = defs();
    let m = "(rec (count 5) (scale 25600) (part 0) (divisor 1) (left false))";
    for (index, count) in [(3, 3), (4, 3), (32_767, 1)] {
        let text = format!("(call shifted {m} 2560000 50 {index} {count})");
        assert!(some(&call(&d, &text)).is_none(), "{text}");
        let text = format!("(call delay-of 2560000 50 {index} {count})");
        assert_eq!(number(&call(&d, &text), "count"), 0, "{text}");
    }
}

/// The delay of a step, `before` against it, and `fade_weight`, against today: 20,000
/// generated items up to the longest one, with an age from the delay to the width.
#[test]
fn a_fade_weight_is_the_fade_weight_of_today() {
    let (d, mut dice) = (defs(), Dice(44));
    let (mut early, mut faded, mut hundreds, mut ends) = (0, 0, 0, 0);
    for case in 0..20_000 {
        let scale = dice.scale();
        let item = match case % 4 {
            0 => 1 << 44,
            1 => (1 + dice.below(64)) << 30, // a width in sixteenths of a beat
            _ => dice.below(1 << 44) + 1,
        };
        let width = item * scale;
        let (index, count) = dice.place();
        let spread = [0, 1, 33, 50, 99, 100][(dice.next() % 6) as usize];
        let delay = Moment::at0(scale)
            .shifted(width, spread, index, count)
            .unwrap()
            .unwrap();
        let text = format!("(call delay-of {width} {spread} {index} {count})");
        let got = call(&d, &text);
        let delay_text = format!(
            "(rec (count {}) (part {}) (divisor {}))",
            delay.count, delay.part, delay.divisor
        );
        assert_eq!(
            (
                number(&got, "count"),
                number(&got, "part"),
                number(&got, "divisor")
            ),
            (delay.count, delay.part, delay.divisor),
            "{text}"
        );
        // An age of this item: from 0 to its width. Each fifth one is the left limit of
        // the end, each third one is near the delay.
        let mut age = dice.local(width, scale, if case % 3 == 0 { 112 } else { 64 });
        if case % 5 == 0 {
            age = Moment {
                count: width,
                part: 0,
                left: true,
                ..age
            };
        } else if case % 3 == 1 {
            age.count = (delay.count + dice.below(3)).min(width - 1);
        }
        let text = format!("(call before-delay {} {delay_text})", age.text());
        let before = age.before(delay);
        assert_eq!(call(&d, &text), Value::Bool(before), "{text}");
        early += u32::from(before);
        if before {
            continue;
        }
        let percent = [0, 1, 7, 50, 99, 100][(dice.next() % 6) as usize];
        let text = format!(
            "(call fade-weight {} {delay_text} {width} {percent})",
            age.text()
        );
        let got = call(&d, &text);
        let want = age.fade_weight(delay, width, percent);
        faded += u32::from(want.is_some());
        hundreds += u32::from(want.is_some_and(|(_, span)| !span.is_multiple_of(100)));
        ends += u32::from(want.is_none() && percent == 100 && age.count == width);
        let got = some(&got).map(|v| (moment_of_fade(v, scale), number(v, "span")));
        assert_eq!(got, want, "{text}");
    }
    assert!(
        early > 300 && faded > 3_000 && hundreds > 300 && ends > 300,
        "{early} {faded} {hundreds} {ends}"
    );
}

/// A fade has no scale: the compare takes the scale of the age.
fn moment_of_fade(v: &Value, scale: u128) -> Moment {
    Moment {
        count: number(v, "count"),
        scale,
        part: number(v, "part"),
        divisor: number(v, "divisor"),
        left: *part(v, "left") == Value::Bool(true),
    }
}
