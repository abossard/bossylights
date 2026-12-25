use std::env::{var, var_os};

fn main() {
    test_hooks();
    tauri_build::build()
}

/// Sets the cfg `test_hooks` for a build that has the hooks of the tests: a debug build, and the
/// app that the feature `test-app` makes. The app of the operator has none.
fn test_hooks() {
    println!("cargo::rustc-check-cfg=cfg(test_hooks)");
    if var("PROFILE").is_ok_and(|profile| profile == "debug")
        || var_os("CARGO_FEATURE_TEST_APP").is_some()
    {
        println!("cargo::rustc-cfg=test_hooks");
    }
}
