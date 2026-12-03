//! Load the engine program of today for a small patch, and print its bounds and memory.
use vm_reference::today::{Sizes, Tree, text};
use vm_reference::{program, sexp};

fn main() {
    let sizes = Sizes {
        plays: 4,
        grabs: 2,
        grab: 2,
        connections: 2,
        ids: 2,
        outputs: 2,
        tree: Tree::one(2),
    };
    let patch = "(channel 0 0 0) (channel 1 0 0) (field 0 byte 0 fades highest (follows 0 1) identify) (field 1 byte 1 jumps latest (follows))";
    let text = text("today", sizes, 2, patch, "../engine");
    let parsed = sexp::parse(&text).unwrap();
    match program::load(&parsed[0]) {
        Ok(p) => println!(
            "loaded: frame bound {}, memory {:?}, ports {}",
            p.frame_bound,
            p.memory,
            p.ports.len()
        ),
        Err(e) => println!("REFUSED: {e:?}"),
    }
}
