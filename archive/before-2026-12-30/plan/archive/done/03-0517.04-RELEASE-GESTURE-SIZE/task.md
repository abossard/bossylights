The `Gesture` enum in `crates/engine/tests/plays.rs:106` holds its `Target` in a box, with no `allow` (FR6, DP6), and the release gestures check the same output. The workspace clippy gives no finding, and the workspace Rust tests give 0 failed. (owner, 2026-12-18)
Proof: `cargo clippy -p engine --test plays -- -D warnings`
