//! The names of the FX scripts on the screen.
#![allow(
    clippy::disallowed_methods,
    reason = "the test reads the folder of the scripts; the crate does not"
)]

use show::Draws;
use std::collections::BTreeSet;

/// An automatic name of a cue takes the name of its FX from [`Draws::name`].
#[test]
fn each_script_that_comes_with_the_desk_has_its_name_and_no_file_name() {
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fx-scripts");
    let files: BTreeSet<String> = (std::fs::read_dir(folder).unwrap())
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|file| file.ends_with(".js") && file != "hsvutil.js")
        .collect();
    let named = Draws::SCRIPTS.map(|(file, _)| format!("{file}.js"));
    assert_eq!(files, BTreeSet::from(named), "Draws::SCRIPTS has each file");
    let names: BTreeSet<String> = (files.iter())
        .map(|file| Draws::Script(file.clone()).name().to_owned())
        .collect();
    assert_eq!(
        names.len(),
        files.len(),
        "each name is there 1 time: {names:?}"
    );
    let as_file = |name: &String| files.contains(&format!("{name}.js"));
    assert!(!names.iter().any(as_file), "a file name: {names:?}");
}
