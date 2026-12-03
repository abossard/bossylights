//! The type rules against generated expressions: when `check` accepts an expression, `eval`
//! gives a value for each input, the value is in the checked range, and the count is at
//! most the bound. No division by 0 and no overflow can pass the check.

use vm_reference::kernel::{Defs, Env, Scope, Type, Value, check, eval, fits};
use vm_reference::sexp::parse;

struct Gen(u64);

impl Gen {
    fn next(&mut self) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        self.0 >> 33
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn number(&mut self) -> i128 {
        let wide = [
            0,
            1,
            2,
            255,
            256,
            65535,
            1 << 40,
            i64::MAX as i128,
            i128::MAX / 3,
        ];
        let n = wide[self.below(wide.len() as u64) as usize] + self.below(3) as i128;
        if self.below(3) == 0 { -n } else { n }
    }
    fn expr(&mut self, depth: u32) -> String {
        if depth == 0 || self.below(5) == 0 {
            return match self.below(4) {
                0 => self.number().to_string(),
                1 => "a".into(),
                2 => "b".into(),
                _ => "c".into(),
            };
        }
        let (x, y) = (self.expr(depth - 1), self.expr(depth - 1));
        match self.below(14) {
            0 => format!("(+ {x} {y})"),
            1 => format!("(- {x} {y})"),
            2 => format!("(* {x} {y})"),
            3 => format!("(div {x} {y})"),
            4 => format!("(mod {x} {y})"),
            5 => format!("(min {x} {y})"),
            6 => format!("(max {x} {y})"),
            7 => format!("(neg {x})"),
            8 => format!("(abs {x})"),
            9 => {
                let (p, q) = (self.number(), self.number());
                format!("(clamp {} {} {x})", p.min(q), p.max(q))
            }
            10 => {
                let (p, q) = (self.number(), self.number());
                format!("(in v {x} {} {} (+ v {y}) {y})", p.min(q), p.max(q))
            }
            11 => format!("(if (< {x} {y}) {x} {y})"),
            12 => format!("(let v {x} (at (put (arr {y} v 7) 1 v) (clamp 0 2 v)))"),
            _ => format!("(for i 3 (s (int -9 9) 0) (clamp -9 9 (+ s (mod {x} (+ i 2)))))"),
        }
    }
}

#[test]
fn an_accepted_expression_has_a_value_in_its_range_within_its_bound() {
    let defs = Defs::default();
    let mut g = Gen(519);
    let (mut accepted, mut refused) = (0, 0);
    for _ in 0..30_000 {
        let text = g.expr(4);
        let e = &parse(&text).unwrap()[0];
        let mut ranges = Vec::new();
        for name in ["a", "b", "c"] {
            let (p, q) = (g.number(), g.number());
            ranges.push((name.to_string(), p.min(q), p.max(q)));
        }
        let mut scope = Scope {
            vars: ranges
                .iter()
                .map(|(n, lo, hi)| (n.clone(), Type::Int(*lo, *hi)))
                .collect(),
            ..Scope::default()
        };
        let Ok((t, bound)) = check(&defs, &mut scope, e) else {
            refused += 1;
            continue;
        };
        accepted += 1;
        for round in 0..4 {
            let vars = ranges.iter().map(|(n, lo, hi)| {
                let v = match round {
                    0 => *lo,
                    1 => *hi,
                    _ => {
                        lo + (g.next() as i128) % (hi.saturating_sub(*lo).saturating_add(1).max(1))
                    }
                };
                (n.clone(), Value::Int(v.clamp(*lo, *hi)))
            });
            let mut env = Env::default();
            for (name, v) in vars.collect::<Vec<_>>() {
                env.name(&name, v);
            }
            let v = eval(&defs, &mut env, e).unwrap_or_else(|reason| panic!("{text}: {reason}"));
            assert!(fits(&v, &t), "{text}: {v:?} is outside {t:?}");
            assert!(
                env.count <= bound,
                "{text}: count {} is more than {bound}",
                env.count
            );
        }
    }
    // Both answers must be common, or the test shows nothing.
    assert!(
        accepted > 3_000 && refused > 3_000,
        "accepted {accepted}, refused {refused}"
    );
    println!("accepted {accepted}, refused {refused}");
}
