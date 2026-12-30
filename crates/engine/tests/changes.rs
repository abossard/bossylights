//! The changes that wait until the operator accepts or rejects them, through the public API to the DMX
//! values of an output.

#![deny(warnings)]

mod mock;
#[path = "../../outputs/tests/test_waits/mod.rs"]
mod test_waits;

use engine::*;
use engine_core::{
    Changed, ChannelNumbers, Color, Command, Fixtures, Member, Members, Pixels, Real, Refusal,
    Target, Text, Universes, When,
};
use show::Act;

const RED: [u8; 3] = [255, 0, 0];
const GREEN: [u8; 3] = [0, 255, 0];
const DARK: [u8; 3] = [0; 3];

fn text(name: &str) -> Text {
    Text::new(name).unwrap()
}

fn numbers(address: u16) -> ChannelNumbers {
    ChannelNumbers {
        universe: 1,
        address,
    }
}

fn colour(target: Target, [red, green, blue]: [u8; 3]) -> Command {
    let wide = |level| u16::from(level) * 257;
    Command::SetColour {
        target,
        red: wide(red),
        green: wide(green),
        blue: wide(blue),
    }
}

fn fixture(fixture: u16) -> Target {
    Target::Fixture { fixture }
}

fn moved(fixture: u16, address: u16) -> Command {
    Command::Move {
        fixtures: Fixtures::new(&[fixture]),
        at: numbers(address),
        in_line: false,
    }
}

/// 2 lamps of 3 channels, "Left" at the channel 1 and "Right" at 4. Cue stack 1 is red on Left and green
/// on Right, and it plays.
struct Desk(mock::SingleOutput, Sender);

impl Desk {
    fn new() -> Self {
        let (desk, sender) = mock::single_output(Universes::ONE);
        let mut desk = Self(desk, sender);
        let lamp = |name, address| Command::PatchStrip {
            name: text(name),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgb,
            at: numbers(address),
        };
        desk.send(&[
            lamp("Left", 1),
            lamp("Right", 4),
            colour(fixture(1), RED),
            colour(fixture(2), GREEN),
            Command::Record,
            Command::StartStack {
                stack: 1,
                when: When::Now,
                at_once: true,
                level: u8::MAX,
            },
        ]);
        desk
    }

    fn send(&mut self, commands: &[Command]) {
        for command in commands {
            (self.1.send(command.clone())).unwrap_or_else(|why| panic!("{command:?}: {why:?}"));
        }
    }

    /// The colours at the channels 1, 4 and 7 after `commands`.
    fn light(&mut self, commands: &[Command]) -> [[u8; 3]; 3] {
        self.send(commands);
        let bytes: [u8; 9] = self.0.step(&self.1).dmx.first();
        [0, 3, 6].map(|at| [bytes[at], bytes[at + 1], bytes[at + 2]])
    }

    fn waits(&self) -> Vec<(Changed, bool, usize)> {
        let waiting = self.1.waiting().iter();
        (waiting.map(|(of, waits)| (of.clone(), waits.removed, waits.used.stacks))).collect()
    }
}

/// A new address waits, because the real lamp must have it too. Reject takes only the address back: a new
/// name and a new colour that came later stay.
#[test]
fn a_new_address_waits_and_reject_takes_only_the_address_back() {
    let mut desk = Desk::new();
    assert_eq!(desk.light(&[]), [RED, GREEN, DARK]);
    assert_eq!(desk.waits(), [], "new fixtures and a new cue do not wait");
    let rename = Command::Rename {
        fixtures: Fixtures::new(&[2]),
        name: text("Wash"),
    };
    assert_eq!(desk.light(&[moved(2, 7), rename]), [RED, DARK, GREEN]);
    let left = Changed::Fixture(1);
    let right = Changed::Fixture(2);
    assert_eq!(desk.waits(), [(right.clone(), false, 1)]);
    let reject = |changes: &[&Changed]| Command::Reject {
        changes: changes.iter().map(|of| (*of).clone()).collect(),
    };
    // the place is taken, so nothing changes
    desk.send(&[moved(1, 4)]);
    let refused = desk.1.begin(reject(&[&right]), &[]);
    assert_eq!(refused.err(), Some(Refusal::Overlaps { fixture: 1 }));
    assert_eq!(desk.light(&[]), [DARK, RED, GREEN]);
    // both together have room
    assert_eq!(desk.light(&[reject(&[&left, &right])]), [RED, GREEN, DARK]);
    assert_eq!(desk.waits(), []);
    let patch = desk.1.patch();
    assert_eq!(patch.fixtures()[1].name, "Wash");
    assert_eq!(desk.1.undoes().map(|did| did.act), Some(Act::Reject));
    // Undo of Reject: both wait again
    assert_eq!(desk.light(&[Command::Undo]), [DARK, RED, GREEN]);
    assert_eq!(desk.waits().len(), 2);
}

/// Accept changes no light and empties the list. Undo of Accept makes the change wait again, and Undo of
/// the change itself ends the wait.
#[test]
fn accept_is_a_step_and_undo_of_the_change_ends_the_wait() {
    let mut desk = Desk::new();
    let moved_light = [RED, DARK, GREEN];
    let changes = vec![Changed::Fixture(2)];
    assert_eq!(desk.light(&[moved(2, 7)]), moved_light);
    assert_eq!(desk.light(&[Command::Accept { changes }]), moved_light);
    assert_eq!(desk.waits(), []);
    assert_eq!(desk.light(&[Command::Undo]), moved_light);
    assert_eq!(desk.waits().len(), 1);
    assert_eq!(desk.light(&[Command::Undo]), [RED, GREEN, DARK]);
    assert_eq!(desk.waits(), []);
    assert_eq!(desk.light(&[Command::Redo]), moved_light);
    assert_eq!(desk.waits().len(), 1);
    // he gives the old address by hand: nothing waits any more
    assert_eq!(desk.light(&[moved(2, 4)]), [RED, GREEN, DARK]);
    assert_eq!(desk.waits(), []);
}

/// A removed fixture waits only when a cue uses it. Reject brings it back with its values in the cue, and
/// a value that he set later on the other lamp stays.
#[test]
fn a_removed_fixture_that_a_cue_uses_comes_back_with_its_values() {
    let mut desk = Desk::new();
    let remove = |fixture: u16| Command::Unpatch {
        fixtures: Fixtures::new(&[fixture]),
    };
    let spare = Command::PatchStrip {
        name: text("Spare"),
        pixels: Pixels::try_from(1).unwrap(),
        color: Color::Rgb,
        at: numbers(7),
    };
    desk.send(&[spare, remove(3)]);
    assert_eq!(desk.waits(), [], "no cue uses the spare lamp");
    assert_eq!(desk.light(&[remove(2)]), [RED, DARK, DARK]);
    assert_eq!(desk.waits(), [(Changed::Fixture(2), true, 1)]);
    let release = Command::Release {
        target: None,
        fade: Real::default(),
    };
    let update = Command::UpdateCue {
        stack: 1,
        cue: 1,
        target: fixture(1),
        property: engine_core::Property::Colour,
    };
    let later = [colour(fixture(1), GREEN), update, release];
    assert_eq!(desk.light(&later), [GREEN, DARK, DARK]);
    let changes = vec![Changed::Fixture(2)];
    assert_eq!(
        desk.light(&[Command::Reject { changes }]),
        [GREEN, GREEN, DARK]
    );
}

/// A removed group waits when a cue uses it, and a palette with a new colour waits when 2 cue stacks use
/// it. Reject gives the light of before.
#[test]
fn a_group_and_a_palette_that_cues_use_wait() {
    let mut desk = Desk::new();
    let group = || Target::Group {
        group: text("Pair"),
    };
    let members = [1, 2].map(|fixture| Member::Fixture { fixture });
    let palette = |colour: [u16; 3]| Command::SetColourPalette {
        name: text("Main"),
        red: colour[0],
        green: colour[1],
        blue: colour[2],
    };
    let apply = || Command::ApplyPalette {
        target: group(),
        palette: text("Main"),
        fade: Real::default(),
    };
    let red = [u16::MAX, 0, 0];
    desk.send(&[
        Command::SetGroup {
            name: text("Pair"),
            members: Members::new(&members),
        },
        palette(red),
        apply(),
        Command::Record,
    ]);
    assert_eq!(desk.light(&[]), [RED, RED, DARK]);
    desk.send(&[palette([0, u16::MAX, 0])]);
    assert_eq!(desk.waits(), [], "only 1 cue stack uses the palette");
    desk.send(&[palette(red), apply(), Command::Record]);
    assert_eq!(
        desk.light(&[palette([0, u16::MAX, 0])]),
        [GREEN, GREEN, DARK]
    );
    let main = Changed::ColourPalette("Main".into());
    assert_eq!(desk.waits(), [(main.clone(), false, 2)]);
    let reject = |of: &Changed| Command::Reject {
        changes: vec![of.clone()],
    };
    assert_eq!(desk.light(&[reject(&main)]), [RED, RED, DARK]);
    let remove = Command::RemoveGroup { name: text("Pair") };
    let pair = Changed::Group("Pair".into());
    assert_eq!(desk.light(&[remove]), [RED, RED, DARK]);
    assert_eq!(desk.waits(), [(pair.clone(), true, 2)]);
    assert_eq!(desk.light(&[reject(&pair)]), [RED, RED, DARK]);
    assert_eq!(desk.1.patch().groups().len(), 1);
    assert_eq!(
        desk.light(&[palette([0, u16::MAX, 0])]),
        [GREEN, GREEN, DARK]
    );
}
