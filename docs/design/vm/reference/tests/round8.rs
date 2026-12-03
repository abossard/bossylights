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
    let overflow = sexp::parse(&variant(u32::MAX)).unwrap();
    let ty = kernel::type_of(&kernel::Defs::default(), &overflow[0]).unwrap();
    assert_eq!(
        kernel::size(&ty),
        Err("a range or a bound does not fit 128 bits".into())
    );
    scenario::run(&format!(
        "(refused-part 128 (port huge {}))",
        variant(u32::MAX)
    ))
    .unwrap();
}

const RAW: &str = "(engine today
  (sizes (plays 1) (grabs 1) (grab 1) (connections 1) (ids 1) (outputs 1))
  (tree (nodes 2) (items 1) (words 1) (targets 1) (size 1))
  (space 2) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (start today 8) (wake 100ms (queue reports (attached 100ms 0 0 1)))";

#[test]
fn r8_01_late_silence_and_recovery_do_not_excuse_a_newer_tap() {
    for (press, run, expected, lost) in [
        (400, 1, "200 raw", 0),
        (350, 1, "0 rest", 1),
        (367, 1, "0 rest", 1),
        (350, 2, "200 raw", 0),
    ] {
        scenario::run(&format!("{RAW}
          (wake {press}ms (queue 3 (item {press}ms set-channel (rec (channel 1) (byte 200)))
            (item {press}ms release-channel 1))) (frame (1 200 raw))
          (wake 425ms (queue reports (silent 367ms 0 {run}) (outcome 376ms 0 1 1 100ms 376ms accepted 376ms (offered))))
          (frame (1 {expected})) (count excused 0 {lost})
          (wake 450ms (queue reports (outcome 426ms 0 1 3 425ms 426ms accepted 426ms (offered))))
          (frame (1 0 rest)) (count excused 0 {lost})")).unwrap();
    }
}

#[test]
fn r8_01_commands_precede_silence_at_the_same_stamp_before_the_frame() {
    scenario::run(&format!(
        "{RAW}
      (wake 425ms (queue reports (silent 400ms 0 1)) (queue 3
        (item 400ms set-channel (rec (channel 1) (byte 200))) (item 400ms release-channel 1)))
      (frame (1 0 rest)) (count excused 0 1)"
    ))
    .unwrap();
}

#[test]
fn r8_01_silence_from_a_previous_run_cannot_excuse_a_new_run() {
    scenario::run(&format!(
        "{RAW}
      (wake 150ms (queue reports (attached 150ms 0 50ms 2)))
      (wake 400ms (queue 3 (item 400ms set-channel (rec (channel 1) (byte 200)))
        (item 400ms release-channel 1)))
      (wake 405ms (queue reports (outcome 401ms 0 2 3 400ms 401ms accepted 401ms (offered))))
      (wake 420ms (queue reports (silent 415ms 0 1))) (frame (1 200 raw)) (count excused 0 0)
      (wake 451ms) (frame (1 0 rest))"
    ))
    .unwrap();
}
