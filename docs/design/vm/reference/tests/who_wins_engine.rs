//! Each row of `docs/design/who-wins.md` as a scenario of the engine program of today
//! (`../engine/`, `src/today.rs`): commands go in, and the frame of the machine is read.
//! Each expected byte is worked by hand from that page, not from code. `tests/who_wins.rs`
//! has the same rows for the Mixer alone. Evidence for #519, Phase 1, part 2D.

use vm_reference::kernel::Value;
use vm_reference::machine::{Entry, Machine, prepare};
use vm_reference::mix::Tag;
use vm_reference::program::Program;
use vm_reference::today::{Sizes, Tree, plain_look, text_ruled};
use vm_reference::{program, sexp};

mod trees;
use trees::{int, rec, tagged};

const MS: i128 = 1_000_000;
const SPACE: u32 = 8;
const PLAYS: u16 = 4;
const TREE: Tree = Tree {
    nodes: 2,
    items: 1,
    words: 4,
    targets: 1,
    size: 4,
};
const SIZES: Sizes = Sizes {
    plays: PLAYS as usize,
    grabs: 2,
    grab: 2,
    connections: 2,
    ids: 1,
    outputs: 1,
    tree: TREE,
};

// The fields of the rig, by their numbers.
/// Channel 0: a dimmer. Rest 0, dark 0. It fades and follows Master and Blackout. Identify
/// can write it.
const DIMMER: u64 = 0;
/// Channels 2 and 3: pan, one word. Rest 128 and 0. It follows nothing.
const PAN: u64 = 2;
/// Channel 4: a reverse dimmer, dark 255. Highest wins. It follows Master and Blackout.
const REVERSE: u64 = 3;
/// Channel 5: a colour wheel. It jumps and follows Master.
const WHEEL: u64 = 4;
/// Channel 6: a dimmer where the highest wins.
const TOP: u64 = 5;
/// Channel 7: a dimmer that follows Master and the virtual dimmer of slot 2.
const GROUP: u64 = 6;
/// The control channel of slot 2: channel 8 + 2. It is in no frame.
const LEVEL: u64 = 7;

/// The rig. Channel 1 is a shutter with no word in these rows: rest 255 (open), dark 0
/// (closed), it jumps and follows Blackout only.
fn rig() -> String {
    "(channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1) identify)
     (channel 1 255 0) (field 1 byte 1 jumps latest (follows 1))
     (channel 2 128 0) (channel 3 0 0) (field 2 word 2 3 fades latest (follows))
     (channel 4 255 255) (field 3 byte 4 fades highest (follows 0 1))
     (channel 5 0 0) (field 4 byte 5 jumps latest (follows 0))
     (channel 6 0 0) (field 5 byte 6 fades highest (follows 0 1))
     (channel 7 0 0) (field 6 byte 7 fades latest (follows 0 2))
     (channel 10 255 0) (field 7 byte 10 fades latest (follows))"
        .into()
}

fn engine(name: &str, patch: &str, stay: bool, rules: u64) -> Program {
    let engine = std::env::var("ENGINE").unwrap_or("../engine".into());
    let text = text_ruled(name, SIZES, SPACE, patch, &engine, stay, rules);
    program::load(&sexp::parse(&text).unwrap()[0]).unwrap()
}

type Item = (&'static str, Value);
type Frame = Vec<(u8, Tag)>;

struct Desk(Machine);

impl Desk {
    fn new(stay: bool) -> Desk {
        Desk(Machine::start(engine("today", &rig(), stay, 0), 8))
    }
    /// One wake at `ms` with these commands, in this order. No command is refused.
    fn at(&mut self, ms: i128, items: Vec<Item>) -> Frame {
        let entries = items
            .into_iter()
            .map(|(port, value)| Entry::Item {
                stamp: ms * MS,
                port: port.into(),
                value,
                owes: None,
            })
            .collect();
        let frame = self.0.wake(ms * MS, vec![(3, entries)]).unwrap();
        for word in ["refused-item", "refused-bundle", "refused-swap"] {
            assert_eq!(self.0.counts.get(word).copied().unwrap_or(0), 0, "{word}");
        }
        // A control channel is in no frame.
        assert_eq!(frame.len(), SPACE as usize);
        frame
    }
    /// One wake at `ms` with a swap to this program. Each cell is kept.
    fn swap(&mut self, ms: i128, to: Program) -> Frame {
        let map: String = to
            .cell_types()
            .keys()
            .map(|(block, cell)| format!("({block} {cell} keep)"))
            .collect();
        let map = sexp::parse(&map).unwrap();
        let swap = prepare(&self.0.program, to, &map, 1, 8).unwrap();
        let entry = Entry::Swap {
            stamp: ms * MS,
            swap: Box::new(swap),
        };
        let frame = self.0.wake(ms * MS, vec![(2, vec![entry])]).unwrap();
        assert_eq!(self.0.counts.get("refused-swap").copied().unwrap_or(0), 0);
        frame
    }
}

fn unit() -> Value {
    rec(&[])
}
/// An offer of a byte for a byte field: the byte is the high half of the word.
fn byte(field: u64, value: u64) -> Value {
    word(field, value << 8)
}
fn word(field: u64, value: u64) -> Value {
    tagged("word", rec(&[("field", int(field)), ("value", int(value))]))
}
fn gap() -> Value {
    tagged("gap", unit())
}
/// A look of one step that plays until its release.
fn look(words: Vec<Value>) -> Value {
    plain_look(TREE, 0, 1, false, words)
}
/// A look of one step of 1/16 beat that plays once. At 124 beats a minute it ends
/// 60 s / 124 / 16 = 30.24 ms after its start.
fn once(words: Vec<Value>) -> Value {
    plain_look(TREE, 1 << 28, 1, true, words)
}
const AUTOPILOT: u64 = 0;
const SHOW: u64 = 1;
const MANUAL: u64 = 2;
fn start(slot: u64, rank: u64, look: Value) -> Item {
    let parts = [
        ("slot", int(slot)),
        ("generation", int(0)),
        ("number", int(slot)),
        ("rank", int(rank)),
        ("when", int(0)),
        ("look", look),
    ];
    ("start", rec(&parts))
}
fn id(slot: u64) -> Value {
    rec(&[("slot", int(slot)), ("generation", int(0))])
}
fn release(slot: u64) -> Item {
    ("release", id(slot))
}
fn plan(slot: u64, look: Value) -> Item {
    let parts = [("slot", int(slot)), ("generation", int(0)), ("look", look)];
    ("plan", rec(&parts))
}
fn grab(entry: u64, change: &str, words: Option<Value>) -> Item {
    let change = match words {
        Some(one) => tagged(change, Value::Arr(vec![one, gap()])),
        None => tagged(change, unit()),
    };
    ("grab", rec(&[("entry", int(entry)), ("change", change)]))
}
fn set_channel(channel: u64, value: u64) -> Item {
    let parts = [("channel", int(channel)), ("byte", int(value))];
    ("set-channel", rec(&parts))
}
fn master(level: u64) -> Item {
    ("master", int(level))
}
fn blackout(connection: u64, on: bool) -> Item {
    let parts = [("connection", int(connection)), ("on", Value::Bool(on))];
    ("blackout", rec(&parts))
}
fn set_dimmer(slot: u64, value: u64) -> Item {
    (
        "set-dimmer",
        rec(&[("slot", int(slot)), ("byte", int(value))]),
    )
}
fn play(slot: u16) -> Tag {
    Tag::Source(slot.into())
}
/// The place of a grab: the plays are first.
fn hand(entry: u16) -> Tag {
    Tag::Source((PLAYS + entry).into())
}

/// Rule 1: each channel on its own. A coarse and fine pair is one 16-bit word.
#[test]
fn rule_1_each_channel_is_decided_on_its_own_and_a_pair_is_one_word() {
    let mut desk = Desk::new(false);
    let first = look(vec![byte(DIMMER, 200), word(PAN, 0x1234)]);
    let second = look(vec![word(PAN, 0xABCD)]);
    let frame = desk.at(10, vec![start(0, SHOW, first), start(1, SHOW, second)]);
    // The dimmer has one offer. Pan goes to the play that started last, as one word: no
    // channel has the coarse byte of one play and the fine byte of the other.
    assert_eq!(frame[0], (200, play(0)));
    assert_eq!(frame[2..4], [(0xAB, play(1)), (0xCD, play(1))]);
    assert_eq!(frame[1], (255, Tag::Rest));
}

/// Rule 2: Manual beats Show, Show beats Autopilot. A direct grab is Manual.
#[test]
fn rule_2_the_rank_decides_first() {
    let mut desk = Desk::new(false);
    let dimmer = |value| look(vec![byte(DIMMER, value)]);
    // The lowest rank starts last: the start order does not decide between ranks.
    let starts = vec![
        start(0, MANUAL, dimmer(30)),
        start(1, SHOW, dimmer(20)),
        start(2, AUTOPILOT, dimmer(10)),
    ];
    assert_eq!(desk.at(10, starts)[0], (30, play(0)));
    assert_eq!(desk.at(20, vec![release(0)])[0], (20, play(1)));
    assert_eq!(desk.at(30, vec![release(1)])[0], (10, play(2)));
    let held = grab(0, "start", Some(byte(DIMMER, 40)));
    assert_eq!(desk.at(40, vec![held])[0], (40, hand(0)));
    // A Show play that starts after the grab does not take the channel.
    assert_eq!(
        desk.at(50, vec![start(1, SHOW, dimmer(20))])[0],
        (40, hand(0))
    );
    // A Manual play that starts after the grab does: both are Manual, the last one wins.
    let frame = desk.at(60, vec![start(0, MANUAL, dimmer(30))]);
    assert_eq!(frame[0], (30, play(0)));
}

/// Rule 3: among equals the one that started last wins. A channel can be set to: the
/// highest wins, the greater distance from dark.
#[test]
fn rule_3_among_equals_the_last_start_wins_or_the_highest() {
    let mut desk = Desk::new(false);
    let first = look(vec![byte(DIMMER, 100), byte(TOP, 100), byte(REVERSE, 0)]);
    let second = look(vec![byte(DIMMER, 60), byte(TOP, 60), byte(REVERSE, 255)]);
    let frame = desk.at(10, vec![start(0, SHOW, first), start(1, SHOW, second)]);
    assert_eq!(frame[0], (60, play(1)), "latest: the second start");
    assert_eq!(frame[6], (100, play(0)), "highest: 100 is more than 60");
    // A reverse dimmer is dark at 255. So 0 is the highest: 255 from dark.
    assert_eq!(frame[4], (0, play(0)), "highest on a reverse dimmer");
    // Two equal values on a `highest` channel: the last start wins.
    let third = look(vec![byte(TOP, 100)]);
    assert_eq!(desk.at(20, vec![start(2, SHOW, third)])[6], (100, play(2)));
    // The Who wins row sets the dimmer to `highest`: a change of the patch, one swap.
    let patch = rig().replace(
        "(field 0 byte 0 fades latest",
        "(field 0 byte 0 fades highest",
    );
    let frame = desk.swap(30, engine("highest", &patch, false, 0));
    assert_eq!(frame[0], (100, play(0)));
}

/// Rule 3, "first in breaks an equal instant". Two plays never have one start order in the
/// engine program: each start and each launch takes the next order. One play with two
/// offers for one field has: the first offer stays. `tests/who_wins.rs` has the row for
/// two sources with one order.
#[test]
fn rule_3_the_first_of_two_offers_of_one_play_stays() {
    let mut desk = Desk::new(false);
    let twice = look(vec![byte(DIMMER, 10), byte(DIMMER, 20)]);
    assert_eq!(desk.at(10, vec![start(0, SHOW, twice)])[0], (10, play(0)));
}

/// Rule 4, the busking rule: the picture of `who-wins.md`, step by step.
#[test]
fn rule_4_a_pad_holds_while_it_is_on_and_a_hand_until_release() {
    let mut desk = Desk::new(false);
    let chase = look(vec![byte(DIMMER, 80), byte(WHEEL, 10)]);
    desk.at(10, vec![start(0, AUTOPILOT, chase)]);
    // "Red alert": a pad that sets the colour only.
    let alert = look(vec![byte(WHEEL, 200)]);
    let frame = desk.at(20, vec![start(1, MANUAL, alert)]);
    assert_eq!(frame[5], (200, play(1)));
    assert_eq!(frame[0], (80, play(0)), "the Console holds only the colour");
    // The autopilot changes its look. The colour stays with the pad.
    let next = look(vec![byte(DIMMER, 90), byte(WHEEL, 20)]);
    let frame = desk.at(30, vec![plan(0, next)]);
    assert_eq!((frame[0], frame[5]), ((90, play(0)), (200, play(1))));
    // The pad is switched off: the next frame has the colour of the autopilot.
    assert_eq!(desk.at(40, vec![release(1)])[5], (20, play(0)));
    // A hand on the dimmer, then the hand lets go: the value stays.
    let pull = grab(0, "start", Some(byte(DIMMER, 200)));
    assert_eq!(desk.at(50, vec![pull])[0], (200, hand(0)));
    assert_eq!(desk.at(60, vec![grab(0, "keep", None)])[0], (200, hand(0)));
    assert_eq!(desk.at(65, vec![])[0], (200, hand(0)));
    // Release: each hand goes, and each pad that is on (`ReleaseAll` of today).
    let pad = start(2, MANUAL, look(vec![byte(WHEEL, 150)]));
    assert_eq!(desk.at(70, vec![pad])[5], (150, play(2)));
    let frame = desk.at(80, vec![("release-all", unit())]);
    assert_eq!((frame[0], frame[5]), ((90, play(0)), (20, play(0))));
}

/// Rule 5 and "When a source ends": a look that plays once and ends. Each start is at
/// 10 ms, so each end is at 40.24 ms.
#[test]
fn rule_5_a_look_that_ends_shows_what_is_under_it_or_stays() {
    let under = || start(0, AUTOPILOT, look(vec![byte(DIMMER, 50)]));
    let show = || start(1, SHOW, once(vec![byte(DIMMER, 200)]));
    let pad = || start(2, MANUAL, once(vec![byte(TOP, 99)]));
    // Reveal, the default.
    let mut desk = Desk::new(false);
    let frame = desk.at(10, vec![under(), show(), pad()]);
    assert_eq!((frame[0], frame[6]), ((200, play(1)), (99, play(2))));
    assert_eq!(
        desk.at(40, vec![])[0],
        (200, play(1)),
        "0.24 ms before the end"
    );
    let frame = desk.at(41, vec![]);
    assert_eq!(frame[0], (50, play(0)), "what was under it shows again");
    assert_eq!(frame[6], (0, Tag::Rest));
    // Stay: the Show look keeps its last offer at its rank, until its release. The look
    // of a pad is gone at its end, as if the pad were switched off.
    let mut desk = Desk::new(true);
    desk.at(10, vec![under(), show(), pad()]);
    let frame = desk.at(41, vec![]);
    assert_eq!(frame[0], (200, play(1)), "it stays as it was left");
    assert_eq!(frame[6], (0, Tag::Rest), "a Manual look does not stay");
    assert_eq!(desk.at(500, vec![])[0], (200, play(1)));
    // It stays at its rank: a Show play that starts later wins, an Autopilot play not.
    let later = start(3, AUTOPILOT, look(vec![byte(DIMMER, 7)]));
    assert_eq!(desk.at(510, vec![later])[0], (200, play(1)));
    assert_eq!(desk.at(520, vec![release(1)])[0], (7, play(3)));
}

/// "After the winner", the first three rows: rest, a source, a raw hold.
#[test]
fn after_the_winner_rest_then_a_source_then_a_raw_hold() {
    let mut desk = Desk::new(false);
    let rest = |value| (value, Tag::Rest);
    let frame = desk.at(10, vec![]);
    let expected = [0, 255, 128, 0, 255, 0, 0, 0].map(rest);
    assert_eq!(
        frame[..],
        expected,
        "nobody offers: the rest of each channel"
    );
    let both = look(vec![byte(DIMMER, 200), word(PAN, 0x1234)]);
    let items = vec![
        start(0, SHOW, both),
        set_channel(0, 0),
        set_channel(3, 0x99),
    ];
    let frame = desk.at(20, items);
    assert_eq!(
        frame[0],
        (0, Tag::Raw),
        "a raw hold replaces the byte, also with 0"
    );
    // A held fine under a winning word: the coarse of the winner, the held fine.
    assert_eq!(frame[2..4], [(0x12, play(0)), (0x99, Tag::Raw)]);
    let frame = desk.at(30, vec![("release-channel", int(0))]);
    assert_eq!(frame[0], (200, play(0)));
    assert_eq!(frame[3], (0x99, Tag::Raw));
    let frame = desk.at(40, vec![("release-channels", unit())]);
    assert_eq!(frame[3], (0x34, play(0)));
}

/// "After the winner", a follower: `dark + (byte - dark) x m / 255`, one rounding. A jump
/// channel goes to dark only when a level is 0. The tag does not change.
#[test]
fn master_moves_its_followers_toward_dark() {
    let mut desk = Desk::new(false);
    let words = vec![
        byte(DIMMER, 200),
        byte(REVERSE, 0),
        byte(WHEEL, 77),
        word(PAN, 0x1234),
    ];
    let frame = desk.at(10, vec![start(0, SHOW, look(words)), master(128)]);
    // 200 x 128 / 255 = 100.39.
    assert_eq!(frame[0], (100, play(0)));
    // 255 + (0 - 255) x 128 / 255 = 127.
    assert_eq!(frame[4], (127, play(0)));
    assert_eq!(frame[5], (77, play(0)), "a jump channel does not fade");
    assert_eq!(
        frame[1],
        (255, Tag::Rest),
        "the shutter follows Blackout only"
    );
    assert_eq!(frame[2..4], [(0x12, play(0)), (0x34, play(0))]);
    // Master moves a raw hold too.
    assert_eq!(desk.at(20, vec![set_channel(0, 51)])[0], (26, Tag::Raw));
    let frame = desk.at(30, vec![master(0)]);
    assert_eq!(frame[0], (0, Tag::Raw));
    assert_eq!(frame[4], (255, play(0)));
    assert_eq!(frame[5], (0, play(0)), "a jump channel is dark at level 0");
    assert_eq!(frame[1], (255, Tag::Rest));
}

/// The modifier slot 1: Blackout is on while the latch is on or a connection holds it.
#[test]
fn blackout_takes_its_followers_to_dark() {
    let mut desk = Desk::new(false);
    let words = vec![
        byte(DIMMER, 200),
        byte(REVERSE, 0),
        byte(WHEEL, 77),
        word(PAN, 0x1234),
    ];
    desk.at(10, vec![start(0, SHOW, look(words))]);
    let dark = |frame: &Frame| {
        // The dimmers are dark, and the shutter closes. The tags stay.
        assert_eq!(frame[0], (0, play(0)));
        assert_eq!(frame[1], (0, Tag::Rest));
        assert_eq!(frame[4], (255, play(0)));
        // Pan and the colour wheel do not follow Blackout.
        assert_eq!(frame[2..4], [(0x12, play(0)), (0x34, play(0))]);
        assert_eq!(frame[5], (77, play(0)));
    };
    dark(&desk.at(20, vec![("blackout-latch", Value::Bool(true))]));
    let frame = desk.at(30, vec![("blackout-latch", Value::Bool(false))]);
    assert_eq!((frame[0], frame[1]), ((200, play(0)), (255, Tag::Rest)));
    dark(&desk.at(40, vec![blackout(0, true), blackout(1, true)]));
    dark(&desk.at(50, vec![blackout(0, false)]));
    assert_eq!(desk.at(60, vec![blackout(1, false)])[0], (200, play(0)));
    // Blackout is a step of its own after Master: a raw hold is dark too.
    let frame = desk.at(70, vec![set_channel(0, 9), blackout(1, true)]);
    assert_eq!(frame[0], (0, Tag::Raw));
}

/// The modifier slots 2 to 7: the level of a virtual dimmer is the byte of its control
/// channel. A hand sets it with a `dimmed` hold, and a look sets it as each channel.
#[test]
fn a_virtual_dimmer_has_the_level_of_its_control_channel() {
    let mut desk = Desk::new(false);
    let words = vec![byte(GROUP, 200), byte(DIMMER, 200)];
    let frame = desk.at(10, vec![start(0, SHOW, look(words)), master(128)]);
    // The control channel rests at 255. 200 x 128 / 255 = 100.39.
    assert_eq!((frame[7], frame[0]), ((100, play(0)), (100, play(0))));
    // One rounding: 200 x 128 x 200 / 255^2 = 78.74. Two roundings give 78.
    let frame = desk.at(20, vec![set_dimmer(2, 200)]);
    assert_eq!(frame[7], (79, play(0)));
    assert_eq!(
        frame[0],
        (100, play(0)),
        "the dimmer does not follow slot 2"
    );
    assert_eq!(
        desk.at(30, vec![("release-dimmer", int(2))])[7],
        (100, play(0))
    );
    // A look sets the level.
    let level = look(vec![byte(LEVEL, 200)]);
    assert_eq!(desk.at(40, vec![start(1, SHOW, level)])[7], (79, play(0)));
    // The hold replaces the byte of the control channel. 200 x 128 x 100 / 255^2 = 39.37.
    assert_eq!(desk.at(50, vec![set_dimmer(2, 100)])[7], (39, play(0)));
    // A level of 0 with the hold. Then each raw hold goes.
    assert_eq!(desk.at(60, vec![set_dimmer(2, 0)])[7], (0, play(0)));
    let frame = desk.at(70, vec![("release-channels", unit())]);
    assert_eq!(frame[7], (79, play(0)));
    // A slot with no control channel in the patch: the hold does nothing.
    assert_eq!(desk.at(80, vec![set_dimmer(3, 0)])[7], (79, play(0)));
}

/// "A source may offer nothing at a moment (a gap). Then the next one down shows through."
#[test]
fn a_gap_lets_the_next_source_show() {
    let mut desk = Desk::new(false);
    let under = look(vec![byte(DIMMER, 20), word(PAN, 0x0102)]);
    let over = look(vec![gap(), word(PAN, 0x0304)]);
    let frame = desk.at(10, vec![start(0, SHOW, under), start(1, MANUAL, over)]);
    assert_eq!(frame[0], (20, play(0)));
    assert_eq!(frame[2..4], [(3, play(1)), (4, play(1))]);
}

/// "When a source ends", the rows of a grab and of a light that moves.
#[test]
fn a_new_grab_replaces_the_earlier_one_and_a_kept_offer_follows_its_light() {
    let mut desk = Desk::new(false);
    desk.at(10, vec![grab(0, "start", Some(byte(DIMMER, 100)))]);
    let frame = desk.at(20, vec![grab(0, "start", Some(byte(DIMMER, 50)))]);
    assert_eq!(frame[0], (50, hand(0)));
    // The end of the grab does not bring the earlier one back.
    assert_eq!(desk.at(30, vec![grab(0, "free", None)])[0], (0, Tag::Rest));
    // A hand lets go: kept. Then the light moves to channel 6, and the other dimmer to 0.
    let pull = grab(1, "start", Some(byte(DIMMER, 100)));
    desk.at(40, vec![pull, grab(1, "keep", None)]);
    // A channel is written before its field: channel 6 goes to the start of the patch.
    let moved = rig()
        .replace("(channel 6 0 0)", "")
        .replace("(field 0 byte 0 fades", "(field 0 byte 6 fades")
        .replace("(field 5 byte 6 fades", "(field 5 byte 0 fades");
    let moved = format!("(channel 6 0 0) {moved}");
    let frame = desk.swap(50, engine("moved", &moved, false, 0));
    assert_eq!((frame[0], frame[6]), ((0, Tag::Rest), (100, hand(1))));
    // The light is unpatched: the kept offer ends in the same edit.
    let gone = moved.replace("(field 0 byte 6 fades latest (follows 0 1) identify)", "");
    let frame = desk.swap(60, engine("gone", &gone, false, 0));
    assert_eq!((frame[0], frame[6]), ((0, Tag::Rest), (0, Tag::Rest)));
    // A light that is patched later on that channel has a new field. The offer stays gone.
    let again = format!("{gone} (field 8 byte 6 fades latest (follows 0 1))");
    assert_eq!(
        desk.swap(70, engine("again", &again, false, 0))[6],
        (0, Tag::Rest)
    );
}

/// "One writer per channel". The patch refuses a channel that is written twice. Two fields
/// with one channel are a shared address: the desk refuses it or shows it as a clash
/// (`Overlaps`; `docs/agents/owner-rules.md`), and the Mixer has a rule for it too
/// (`semantics.md`, part M, step 2): the rank is first.
#[test]
fn a_channel_is_patched_one_time() {
    let engine_text = std::env::var("ENGINE").unwrap_or("../engine".into());
    let twice = format!("{} (channel 0 9 9)", rig());
    let text = text_ruled("twice", SIZES, SPACE, &twice, &engine_text, false, 0);
    assert!(program::load(&sexp::parse(&text).unwrap()[0]).is_err());
    let shared = format!("{} (field 8 byte 0 fades latest (follows 0 1))", rig());
    let mut desk = Desk(Machine::start(engine("shared", &shared, false, 0), 8));
    let low = start(0, SHOW, look(vec![byte(DIMMER, 10)]));
    let high = start(1, MANUAL, look(vec![byte(8, 5)]));
    assert_eq!(desk.at(10, vec![high, low])[0], (5, play(1)));
}

/// The picture "After the winner": Identify blinks over Master, and Blackout hides it.
#[test]
fn identify_is_after_master_and_before_blackout() {
    let mut desk = Desk::new(false);
    let lit = Value::Arr(vec![word(DIMMER, 65535)]);
    let parts = [
        ("on", lit),
        ("off", Value::Arr(vec![gap()])),
        ("half", int(100_000_000)),
        ("lasts", tagged("stays", unit())),
    ];
    let items = vec![
        start(0, SHOW, look(vec![byte(DIMMER, 200)])),
        master(0),
        ("identify", rec(&parts)),
    ];
    // The first half period: Identify shows over a Master at 0.
    assert_eq!(desk.at(10, items)[0], (255, Tag::Identify));
    // The second half period: what is under it, which Master holds at 0.
    assert_eq!(desk.at(120, vec![])[0], (0, play(0)));
    assert_eq!(desk.at(220, vec![])[0], (255, Tag::Identify));
    assert_eq!(desk.at(230, vec![blackout(0, true)])[0], (0, play(0)));
}

/// A `dimmed` hold is a press (`contract.md`, K7): a tap on the level of a virtual dimmer
/// stays for the stay time of the attached output.
#[test]
fn a_tap_on_a_virtual_dimmer_stays_for_the_stay_time() {
    let mut desk = Desk::new(false);
    let output = |kind: &str, parts: &[(&str, Value)]| ("output", tagged(kind, rec(parts)));
    let ms = |n: u64| int(n * 1_000_000);
    let attached = output(
        "attached",
        &[("output", int(0)), ("stay", ms(50)), ("run", int(1))],
    );
    let group = start(0, SHOW, look(vec![byte(GROUP, 200)]));
    assert_eq!(desk.at(10, vec![attached, group])[7], (200, play(0)));
    // The tap: a hold and its release in one wake. The level 0 shows.
    let tap = vec![set_dimmer(2, 0), ("release-dimmer", int(2))];
    assert_eq!(desk.at(100, tap)[7], (0, play(0)));
    let lingers = &desk.0.cells[&("raw".to_string(), "lingers".to_string())];
    assert_eq!(*lingers, int(1));
    // The output took the frame of 100 ms at 101 ms: the hold stays until 151 ms.
    // The tap came in wake 2.
    let parts = [
        ("output", int(0)),
        ("run", int(1)),
        ("number", int(2)),
        ("frame", ms(100)),
        ("t4", ms(100)),
        ("result", tagged("accepted", ms(101))),
    ];
    assert_eq!(
        desk.at(110, vec![output("outcome", &parts)])[7],
        (0, play(0))
    );
    assert_eq!(desk.at(150, vec![])[7], (0, play(0)));
    assert_eq!(desk.at(151, vec![])[7], (200, play(0)));
}
