//! Directed regressions for the counterexamples in `../../rounds/phase-1-round-8.md`.

use vm_reference::{kernel, scenario, sexp};

#[test]
fn r8_14_a_variant_must_have_room_for_its_tag() {
    // In base 2^32, four digits of 2^32 - 1 give u128::MAX. Use two array
    // dimensions of 65536 for each shift so every dimension fits the language.
    let variant = |units: u32| {
        let mut digit = "(arr 4294967295 bool)".to_string();
        let mut fields = format!("(units (arr {units} bool))");
        for i in 1..4 {
            digit = format!("(arr 65536 (arr 65536 {digit}))");
            fields.push_str(&format!("(d{i} {digit})"));
        }
        format!("(variant (full (rec {fields})))")
    };
    let last = sexp::parse(&variant(u32::MAX - 1)).unwrap();
    let ty = kernel::type_of(&kernel::Defs::default(), &last[0]).unwrap();
    assert_eq!(kernel::size(&ty), Ok(u128::MAX));
    scenario::run(&format!(
        "(refused-part 128 (port huge {}))",
        variant(u32::MAX)
    ))
    .unwrap();
}
