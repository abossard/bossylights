//! Runs the scenarios of a file. A `.md` file: each block that starts with ```scenario.
//! Any other file: the whole text is one scenario.
//!   CARGO_TARGET_DIR=/tmp/519-reference-target cargo run --example run -- ../semantics.md
fn main() {
    let path = std::env::args()
        .nth(1)
        .expect("the path of a scenario file or of a page");
    let text = std::fs::read_to_string(&path).expect("the file can be read");
    let all = if path.ends_with(".md") {
        vm_reference::scenario::scenarios(&text)
    } else {
        vec![text]
    };
    let mut failed = false;
    for (i, scenario) in all.iter().enumerate() {
        println!("--- scenario {}", i + 1);
        match vm_reference::scenario::run(scenario) {
            Ok(lines) => lines.iter().for_each(|line| println!("{line}")),
            Err(reason) => {
                failed = true;
                println!("{reason}");
            }
        }
    }
    std::process::exit(i32::from(failed));
}
