//! The shapes of the desk against the light that the mockup calculates (`oracle/shapes.mjs`).
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts and the reference; the crate does not"
)]
mod support;

use core::time::Duration;

use fx_script::{AudioInput, Frame, Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use serde_json::Value;

#[test]
fn each_shape_gives_the_light_of_the_mockup() {
    let reference = include_str!("../reference/shapes.json");
    let reference: Value = serde_json::from_str(reference).expect("the reference is JSON");
    let bytes = |of: &Value| -> [u8; 3] {
        [0, 1, 2].map(|at| of[at].as_u64().expect("a byte").try_into().expect("a byte"))
    };
    let [r, g, b] = bytes(&reference["colour"]);
    let cases = reference["cases"].as_array().expect("a list");
    for case in cases {
        let shape = case["shape"].as_str().expect("a name");
        let source = support::text(&format!("shape{}.js", shape.to_lowercase()));
        let mut script = Script::load(&support::library(), &source, 0, Limits::default())
            .unwrap_or_else(|fault| panic!("{shape}: {fault}"));
        assert_eq!(script.name(), shape);
        assert!(!script.uses_audio());
        for (name, value) in case["settings"].as_object().expect("the settings") {
            (script.set(name, value.as_str().expect("a text"))).expect("the shape has the setting");
        }
        let size = |name: &str| case[name].as_u64().expect("a size") as u16;
        let mut drawn = MatrixPreview::new(size("columns"), size("rows"), Channels::Rgb);
        let frame = Frame {
            time: Duration::ZERO,
            beat: case["beat"].as_f64().expect("a beat"),
            elapsed: 0.0,
            bpm: Some(120.0),
            colours: &[Cell::rgb(r, g, b)],
            audio: AudioInput::Lost,
        };
        (script.render(&frame, &mut drawn)).unwrap_or_else(|fault| panic!("{shape}: {fault}"));
        let wanted = case["cells"]
            .as_array()
            .expect("the cells")
            .iter()
            .map(bytes);
        for (at, (cell, wanted)) in drawn.cells().iter().zip(wanted).enumerate() {
            let near = [cell.r, cell.g, cell.b]
                .iter()
                .zip(wanted)
                .all(|(is, was)| is.abs_diff(was) <= 1);
            assert!(near, "light {at} is {cell:?} and not {wanted:?}: {case}");
        }
    }
    assert!(cases.len() > 300, "the reference has all cases");
}
