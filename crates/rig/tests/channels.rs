//! A mode at a channel becomes channel config, pairs and compounds (`rig::channels`):
//! real definitions and hand-made modes, each case a row.

mod common;

use common::mode;
use engine_core::{Color, Levels, Light, PatchCommand, Pixels, Rgb, Text, Universes};
use fixture_library::{Byte, Direction, Does, Function, Mode, Range};
use rig::channels::{
    Change, Compound, Config, Field, Follows, PastTheEnd, Sense, Shape, Ties, Travel, Width,
    degrees, lower, rgb_to_rgbw, rgbw_to_rgb, slot_byte, to_native, word_join, word_split,
};

const SHEHDS: &str = "Shehds-LED-Spot-100W.qxf";
const MH6: &str = "Martin-Rush-MH6-Wash.qxf";
const FOGGER: &str = "Stairville-AF-180-LED-Fogger-Co2-FX.qxf";
const SPECTRAL: &str = "Showtec-Spectral-850-RGBA-Tour.qxf";
const CLB4: &str = "Stairville-CLB4-RGB-Compact-LED-Bar-4.qxf";
const ELATION: &str = "Elation-Platinum-Spot-5R.qxf";
const SMOKE: &str = "Generic-Generic-Smoke.qxf";
const CAMEO: &str = "Cameo-CLBARL10RGBA.qxf";
const FROST: &str = "Eurolite-LED-IP-PIX-Strobe-Frost.qxf";
const SPACE: u32 = 524_288;

/// All synthetic channels have the same name. Only their declarations differ.
fn declared(preset: Option<&str>, group: Option<&str>, byte: Byte) -> fixture_library::Channel {
    let mut channel = fixture_library::Channel {
        name: "test".into(),
        declared: Default::default(),
        byte,
        default: None,
        direction: None,
        ranges: vec![],
    };
    channel.declared.preset = preset.map(str::to_owned);
    channel.declared.group = group.map(str::to_owned);
    channel
}

fn channel(preset: &str) -> fixture_library::Channel {
    declared(Some(preset), None, Byte::Coarse)
}

fn range(min: u8, max: u8, label: &str, does: Option<Does>) -> Range {
    Range {
        min,
        max,
        label: label.to_string(),
        does,
    }
}

/// A hand-made mode of these channels and heads.
fn hand(channels: Vec<fixture_library::Channel>, pixels: &[&[u16]]) -> Mode {
    Mode {
        name: "hand".to_string(),
        channels,
        pixels: pixels.iter().map(|head| head.to_vec()).collect(),
        beams: vec![],
        layout: None,
        degrees: None,
    }
}

fn fine(preset: &str) -> fixture_library::Channel {
    declared(Some(&format!("{preset}Fine")), None, Byte::Fine)
}

#[test]
fn a_broken_acts_on_does_not_guess_a_pair_from_adjacency() {
    let cases = [
        ("", true),
        (r#"ActsOn="0""#, true),
        (r#"ActsOn="9""#, false),
        (r#"ActsOn="not a channel number""#, false),
    ];
    let actual: Vec<_> = cases
        .iter()
        .map(|&(attribute, _)| {
            let xml = format!(
                r#"<FixtureDefinition><Manufacturer>A</Manufacturer><Model>M</Model><Type>Other</Type>
                   <Channel Name="C"><Group Byte="0">Pan</Group></Channel>
                   <Channel Name="F"><Group Byte="1">Pan</Group></Channel>
                   <Mode Name="M">
                     <Channel Number="0">C</Channel><Channel Number="1" {attribute}>F</Channel>
                   </Mode></FixtureDefinition>"#
            );
            let paired = fixture_library::parse("pair.qxf", xml.as_bytes()).is_ok_and(|fixture| {
                let mode = fixture.modes.first().expect("one usable mode");
                let rigged = lower(mode, 0, SPACE).unwrap();
                !rigged.pairs.is_empty()
            });
            (attribute, paired)
        })
        .collect();
    assert_eq!(actual, cases);
}

fn reverse_dimmer() -> fixture_library::Channel {
    fixture_library::Channel {
        direction: Some(Direction::Down),
        ..channel("IntensityDimmer")
    }
}

/// A parsed Intensity channel, optionally followed by a separate LED dimmer.
fn intensity_mode(kind: &str, name: &str, ranges: &str, led_dimmer: bool) -> Mode {
    let (definition, entry) = if led_dimmer {
        (
            r#"<Channel Name="LED Dimmer" Preset="IntensityDimmer"/>"#,
            r#"<Channel Number="1">LED Dimmer</Channel>"#,
        )
    } else {
        ("", "")
    };
    let xml = format!(
        r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Test</Model><Type>{kind}</Type>
        <Channel Name="{name}"><Group Byte="0">Intensity</Group>{ranges}</Channel>{definition}
        <Mode Name="{name}"><Channel Number="0">{name}</Channel>{entry}</Mode></FixtureDefinition>"#
    );
    fixture_library::parse("intensity.qxf", xml.as_bytes())
        .unwrap()
        .modes
        .remove(0)
}

/// A channel's config in words: "rest 252, dark 0, jump, blackout".
fn say(config: &Config) -> String {
    let change = match config.change {
        Change::Fade => "fade",
        Change::Jump => "jump",
    };
    let follows = match (
        config.follows.has(Follows::MASTER),
        config.follows.has(Follows::BLACKOUT),
    ) {
        (true, true) => "master and blackout",
        (false, true) => "blackout",
        (true, false) => "master",
        (false, false) => "none",
    };
    let mut said = format!(
        "rest {}, dark {}, {change}, {follows}",
        config.rest, config.dark
    );
    if config.ties == Ties::Highest {
        said.push_str(", highest");
    }
    let Travel { low, high, sense } = config.travel;
    if (low, high, sense) != (0, 255, Sense::Rising) {
        let (from, to) = match sense {
            Sense::Rising => (low, high),
            Sense::Falling => (high, low),
        };
        said.push_str(&format!(", runs {from} to {to}"));
    }
    said
}

fn say_field(field: &Field) -> String {
    match field {
        Field::Byte(at) => at.to_string(),
        Field::Word(pair) => format!("{}+{}", pair.coarse, pair.fine),
    }
}

/// A compound in words, skipping the individual bytes and words.
fn say_compound(compound: &Compound) -> Option<String> {
    let fields = |fields: &[Field]| fields.iter().map(say_field).collect::<Vec<_>>().join(" ");
    let shape = match &compound.shape {
        Shape::Byte(_) | Shape::Word(_) => return None,
        Shape::Xy { pan, tilt, degrees } => {
            let degrees = degrees.map_or(String::new(), |d| format!(", {} x {}", d.pan, d.tilt));
            format!("xy {} {}{degrees}", say_field(pan), say_field(tilt))
        }
        Shape::Rgb(f) => format!("rgb {}", fields(f)),
        Shape::Rgbw(f) => format!("rgbw {}", fields(f)),
        Shape::Rgba(f) => format!("rgba {}", fields(f)),
        Shape::Cmy(f) => format!("cmy {}", fields(f)),
        Shape::Slot { at, slots } => format!("slot {at}: {} slots", slots.len()),
        Shape::Components(parts) => format!(
            "components {}",
            parts
                .iter()
                .map(|(function, field)| format!("{function:?} {}", say_field(field)))
                .collect::<Vec<_>>()
                .join(", ")
        ),
    };
    Some(match compound.head {
        Some(head) => format!("head {head}: {shape}"),
        None => shape,
    })
}

#[test]
fn a_mode_takes_its_channels_from_the_first_on() {
    // (channels of the mode, first, channels of the engine, last channel or refused)
    let cases: [(usize, u32, u32, Result<u32, PastTheEnd>); 7] = [
        // a 100-channel mode addresses byte 100: its last channel is 99 from 0
        (100, 0, SPACE, Ok(99)),
        // over the end of a universe: one flat space, no stride
        (100, 470, SPACE, Ok(569)),
        (100, 412, 512, Ok(511)),
        (100, 413, 512, Err(PastTheEnd { channels: 100 })),
        (1, SPACE - 1, SPACE, Ok(SPACE - 1)),
        (1, SPACE, SPACE, Err(PastTheEnd { channels: 1 })),
        (2, u32::MAX, u32::MAX, Err(PastTheEnd { channels: 2 })),
    ];
    for (count, first, space, expected) in cases {
        let mode = hand((0..count).map(|_| channel("Thing")).collect(), &[]);
        let lowered = lower(&mode, first, space);
        let last = lowered.map(|lowered| {
            let ats: Vec<u32> = lowered.channels.iter().map(|c| c.at).collect();
            assert_eq!(ats, (first..first + count as u32).collect::<Vec<_>>());
            ats[count - 1]
        });
        assert_eq!(last, expected, "{count} channels at {first} of {space}");
    }
}

#[test]
fn each_channel_gets_rules_from_its_declared_role() {
    // (mode, channel of the mode, its config in words)
    let clay = mode("Clay-Paky-Alpha-Spot-575-HPE.qxf", "Option 16b");
    let shehds = mode(SHEHDS, "14 Channel");
    let mh6 = mode(MH6, "Standard");
    let fogger = mode(FOGGER, "7 Channel");
    let spectral = mode(SPECTRAL, "8 channel");
    let clb4 = mode(CLB4, "14 Channel");
    let hsv = mode("Chauvet-Ovation-CYC-1-FC.qxf", "HSV");
    let rgb = hand(
        vec![
            channel("IntensityRed"),
            channel("IntensityGreen"),
            channel("IntensityBlue"),
        ],
        &[],
    );
    let cmy = hand(
        vec![
            channel("IntensityCyan"),
            channel("IntensityMagenta"),
            channel("IntensityYellow"),
            channel("IntensityDimmer"),
            channel("IntensityCyan"),
        ],
        &[&[0, 1, 2], &[3, 4]],
    );
    let reverse = hand(vec![reverse_dimmer(), fine("IntensityDimmer")], &[]);
    let no_closed = hand(
        vec![fixture_library::Channel {
            ranges: vec![
                range(0, 9, "Strobe off", None),
                range(10, 255, "Strobe", None),
            ],
            ..declared(None, Some("Shutter"), Byte::Coarse)
        }],
        &[],
    );
    // two heads, a dimmer on the first only
    let two_heads = hand(
        vec![
            channel("IntensityDimmer"),
            channel("IntensityRed"),
            channel("IntensityGreen"),
            channel("IntensityBlue"),
            channel("IntensityRed"),
            channel("IntensityGreen"),
            channel("IntensityBlue"),
        ],
        &[&[0, 1, 2, 3], &[4, 5, 6]],
    );
    let lone_fine = hand(
        vec![fixture_library::Channel {
            default: Some(7),
            ..fine("IntensityDimmer")
        }],
        &[],
    );
    // a shared dimmer beside head dimmers (#251, owner 2026-11-21): Master follows the
    // head dimmers only, the shared dimmer rests open and follows Blackout (#395)
    let shared_and_heads = hand(
        vec![
            channel("IntensityMasterDimmer"),
            channel("IntensityDimmer"),
            channel("IntensityRed"),
            channel("IntensityDimmer"),
            channel("IntensityRed"),
        ],
        &[&[1, 2], &[3, 4]],
    );
    // the same with a 16-bit shared dimmer: both bytes rest open (#395 W12)
    let wide_shared_and_heads = hand(
        vec![
            channel("IntensityMasterDimmer"),
            fine("IntensityMasterDimmer"),
            channel("IntensityDimmer"),
            channel("IntensityRed"),
            channel("IntensityDimmer"),
            channel("IntensityRed"),
        ],
        &[&[2, 3], &[4, 5]],
    );
    // and one head without a dimmer: Master reaches its emitter on the emitter itself
    let shared_and_one_head = hand(
        vec![
            channel("IntensityMasterDimmer"),
            channel("IntensityDimmer"),
            channel("IntensityRed"),
            channel("IntensityRed"),
        ],
        &[&[1, 2], &[3]],
    );
    let lone_cyan = hand(vec![fine("IntensityCyan")], &[]);
    let pan = hand(
        vec![
            fixture_library::Channel {
                default: Some(128),
                ..channel("PositionPan")
            },
            fixture_library::Channel {
                default: Some(19),
                ..fine("PositionPan")
            },
        ],
        &[],
    );
    let cases = [
        // Iris is declared only as a Beam channel.
        (&clay, 7, "rest 0, dark 0, jump, none"),
        // HSV: Value is the brightness, so Master and Blackout scale it (#5.R4, FR2.2). Hue and Saturation are the colour
        (&hsv, 0, "rest 0, dark 0, fade, none"),
        (&hsv, 1, "rest 0, dark 0, fade, none"),
        (&hsv, 2, "rest 0, dark 0, fade, master and blackout"),
        (&shehds, 0, "rest 0, dark 0, fade, master and blackout"),
        // open shutter: rest where light comes out, dark at the first byte of Closed
        (&shehds, 1, "rest 252, dark 0, jump, blackout"),
        // the pinned moving head: pan at 2, its fine at 11, both one fader
        (&shehds, 2, "rest 0, dark 0, fade, none"),
        (&shehds, 11, "rest 0, dark 0, fade, none"),
        (&shehds, 5, "rest 0, dark 0, jump, none"),
        (&shehds, 10, "rest 0, dark 0, fade, none, runs 255 to 0"),
        (&shehds, 13, "rest 0, dark 0, jump, none"),
        (&mh6, 0, "rest 8, dark 0, jump, blackout, runs 181 to 140"),
        (&mh6, 1, "rest 0, dark 0, fade, master and blackout"),
        (&mh6, 2, "rest 0, dark 0, fade, master and blackout"),
        // a dimmer carries the emitters
        (&mh6, 3, "rest 0, dark 0, fade, none"),
        (&mh6, 6, "rest 0, dark 0, fade, none"),
        // inverse zoom: big to small
        (&mh6, 8, "rest 0, dark 0, fade, none, runs 255 to 0"),
        // Only the LED dimmer carries master and blackout in this fogger mode.
        (&fogger, 0, "rest 0, dark 0, jump, none"),
        (&fogger, 1, "rest 0, dark 0, fade, master and blackout"),
        (&fogger, 2, "rest 0, dark 0, jump, none"),
        (&fogger, 3, "rest 0, dark 0, jump, none"),
        (&fogger, 4, "rest 0, dark 0, fade, none"),
        (&fogger, 5, "rest 0, dark 0, fade, none"),
        (&fogger, 6, "rest 0, dark 0, fade, none"),
        // a shutter with no Closed range does not follow Blackout
        (&spectral, 6, "rest 0, dark 0, jump, none"),
        // the macro wheel lets the mix through at the midpoint of its 0..13 bypass
        (&spectral, 5, "rest 6, dark 0, jump, none"),
        (&pan, 0, "rest 128, dark 0, fade, none"),
        (&pan, 1, "rest 19, dark 0, fade, none"),
        (&no_closed, 0, "rest 0, dark 0, jump, none"),
        // emitters with no dimmer follow both
        (&rgb, 0, "rest 0, dark 0, fade, master and blackout"),
        // subtractive: dark is full, the dimmer of the second head carries its cyan
        (&cmy, 0, "rest 0, dark 255, fade, master and blackout"),
        (&cmy, 4, "rest 0, dark 255, fade, none"),
        // a reverse dimmer is dark at the top, its fine byte too
        (
            &reverse,
            0,
            "rest 0, dark 255, fade, master and blackout, runs 255 to 0",
        ),
        (
            &reverse,
            1,
            "rest 0, dark 255, fade, master and blackout, runs 255 to 0",
        ),
        (&two_heads, 1, "rest 0, dark 0, fade, none"),
        (&two_heads, 4, "rest 0, dark 0, fade, master and blackout"),
        // a fine byte with no coarse byte is a channel of its own
        (&lone_fine, 0, "rest 7, dark 0, fade, none"),
        (&lone_cyan, 0, "rest 0, dark 255, fade, master and blackout"),
        (&shared_and_heads, 0, "rest 255, dark 0, fade, blackout"),
        (
            &shared_and_heads,
            1,
            "rest 0, dark 0, fade, master and blackout",
        ),
        (&shared_and_heads, 2, "rest 0, dark 0, fade, none"),
        (
            &shared_and_heads,
            3,
            "rest 0, dark 0, fade, master and blackout",
        ),
        (&shared_and_heads, 4, "rest 0, dark 0, fade, none"),
        (
            &wide_shared_and_heads,
            0,
            "rest 255, dark 0, fade, blackout",
        ),
        (
            &wide_shared_and_heads,
            1,
            "rest 255, dark 0, fade, blackout",
        ),
        (&shared_and_one_head, 0, "rest 255, dark 0, fade, blackout"),
        (
            &shared_and_one_head,
            1,
            "rest 0, dark 0, fade, master and blackout",
        ),
        (&shared_and_one_head, 2, "rest 0, dark 0, fade, none"),
        (
            &shared_and_one_head,
            3,
            "rest 0, dark 0, fade, master and blackout",
        ),
    ];
    for (mode, index, expected) in cases {
        let lowered = lower(mode, 100, SPACE).unwrap();
        let config = &lowered.channels[index];
        assert_eq!(config.at, 100 + index as u32);
        assert_eq!(say(config), expected, "{} channel {index}", mode.name);
    }
    // the shared dimmer of a bar carries the emitters of its heads: master scales once
    let lowered = lower(&clb4, 0, SPACE).unwrap();
    let said: Vec<String> = lowered.channels.iter().map(say).collect();
    // Twelve emitters, then the unsegmented ShutterStrobeSlowFast rate.
    let mut expected = vec!["rest 0, dark 0, fade, none".to_string(); 13];
    expected.push("rest 0, dark 0, fade, master and blackout".into());
    assert_eq!(said, expected);
}

/// A shared dimmer beside head dimmers rests open only when nothing in no head can shine
/// on its own (#395 part 3, `rests_open`, `docs/design/channel-model.md`). Else it keeps its
/// take, as on main.
#[test]
fn a_shared_dimmer_beside_head_dimmers_rests_open_only_when_nothing_else_can_shine() {
    const OPEN: &str = "rest 255, dark 0, fade, blackout";
    const TAKES: &str = "rest 0, dark 0, fade, blackout";
    let group = |name| declared(None, Some(name), Byte::Coarse);
    let mut reversed = channel("IntensityMasterDimmer");
    reversed.direction = Some(Direction::Down);
    // a master, a channel in no head, then two heads, each a dimmer and red
    let beside = |master, other| {
        hand(
            vec![
                master,
                other,
                channel("IntensityDimmer"),
                channel("IntensityRed"),
                channel("IntensityDimmer"),
                channel("IntensityRed"),
            ],
            &[&[2, 3], &[4, 5]],
        )
    };
    let master = || channel("IntensityMasterDimmer");
    // red in no head and heads that emit nothing: the head dimmers dim it (HydraBeam)
    let lone_red = hand(
        vec![
            master(),
            channel("IntensityRed"),
            channel("IntensityDimmer"),
            channel("IntensityDimmer"),
        ],
        &[&[2], &[3]],
    );
    // (row, mode, the master's config)
    let cases = [
        ("shutter", beside(master(), group("Shutter")), OPEN),
        ("speed", beside(master(), channel("SpeedPanSlowFast")), OPEN),
        ("effect", beside(master(), group("Effect")), OPEN),
        ("control", beside(master(), group("Maintenance")), OPEN),
        ("nothing", beside(master(), channel("NoFunction")), OPEN),
        ("pan", beside(master(), channel("PositionPan")), OPEN),
        ("tilt", beside(master(), channel("PositionTilt")), OPEN),
        ("zoom", beside(master(), channel("BeamZoomSmallBig")), OPEN),
        (
            "a colour wheel",
            beside(master(), channel("ColorWheel")),
            TAKES,
        ),
        (
            "red beside heads that emit",
            beside(master(), channel("IntensityRed")),
            TAKES,
        ),
        ("red beside heads that emit nothing", lone_red, OPEN),
        ("a second master", beside(master(), master()), TAKES),
        (
            "a master that falls",
            beside(reversed, group("Shutter")),
            "rest 0, dark 255, fade, blackout, runs 255 to 0",
        ),
    ];
    for (row, mode, expected) in cases {
        let lowered = lower(&mode, 0, SPACE).unwrap();
        assert_eq!(say(&lowered.channels[0]), expected, "{row}");
    }
}

#[test]
fn a_fine_byte_pairs_only_when_certain() {
    // (mode, first, pairs as coarse and fine)
    let shehds = mode(SHEHDS, "14 Channel");
    let mh6 = mode(MH6, "Standard");
    let rgb = mode("Generic-Generic-RGB.qxf", "RGB");
    let clay = mode("Clay-Paky-Alpha-Spot-575-HPE.qxf", "Option Extn");
    let clay_16 = mode("Clay-Paky-Alpha-Spot-575-HPE.qxf", "Option 16b");
    let focus_spot = mode("American-DJ-Focus-Spot-4Z.qxf", "22 Channel");
    let elation = mode(ELATION, "Extended");
    let vari_lite = |name| mode("Vari-Lite-VL2202-Spot.qxf", name);
    let cameo = |name| mode("Cameo-CLMPAR3.qxf", name);
    let trailing = hand(
        vec![
            channel("PositionPan"),
            channel("PositionTilt"),
            channel("IntensityDimmer"),
            fine("PositionPan"),
            fine("PositionTilt"),
        ],
        &[],
    );
    let xml = br#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Gobo</Model><Type>Other</Type>
        <Channel Name="A" Preset="GoboWheel"/>
        <Channel Name="B"><Group Byte="1">Gobo</Group></Channel>
        <Mode Name="Mixed"><Channel Number="0">A</Channel><Channel Number="1">B</Channel></Mode>
        </FixtureDefinition>"#;
    let mixed = fixture_library::parse("gobo.qxf", xml)
        .unwrap()
        .modes
        .remove(0);
    let twice = hand(
        vec![
            channel("PositionPan"),
            channel("PositionPan"),
            fine("PositionPan"),
            fine("PositionPan"),
            fine("PositionPan"),
        ],
        &[],
    );
    let heads = hand(
        vec![
            channel("IntensityDimmer"),
            channel("IntensityDimmer"),
            fine("IntensityDimmer"),
            fine("IntensityDimmer"),
        ],
        &[&[0, 3], &[1, 2]],
    );
    let before = hand(
        vec![
            fine("PositionPan"),
            channel("PositionPan"),
            channel("PositionPan"),
        ],
        &[],
    );
    let between = hand(
        vec![
            channel("PositionPan"),
            channel("PositionTilt"),
            fine("PositionPan"),
            channel("PositionPan"),
        ],
        &[],
    );
    type Case<'a> = (&'a Mode, u32, &'a [(u32, u32)]);
    let cases: &[Case] = &[
        // not adjacent: pan at 2 and its fine at 11
        (&shehds, 0, &[(2, 11), (3, 12)]),
        (&mh6, 600, &[(601, 602), (609, 610), (611, 612)]),
        (&rgb, 0, &[]),
        // two coarses that look the same, then their fines: which is whose is not certain
        (&twice, 0, &[]),
        // Two free Pan coarses follow the fine.
        (&before, 0, &[]),
        // The earlier Pan is the only candidate before the fine.
        (&between, 0, &[(0, 2)]),
        // a fine byte joins within its head
        (&heads, 0, &[(0, 3), (1, 2)]),
        (&trailing, 0, &[(0, 3), (1, 4)]),
        (&mixed, 0, &[(0, 1)]),
        (&clay, 0, &[(10, 11), (13, 14), (22, 23), (24, 25)]),
        // gobo fines after other fines, far from any gobo coarse: single bytes
        (&clay_16, 0, &[(20, 24), (21, 25)]),
        (
            &focus_spot,
            0,
            &[(0, 1), (2, 3), (8, 9), (11, 12), (14, 15), (17, 18)],
        ),
        (
            &elation,
            0,
            &[
                (0, 1),
                (2, 3),
                (4, 5),
                (7, 8),
                (12, 13),
                (14, 15),
                (17, 18),
                (19, 20),
            ],
        ),
        (&vari_lite("Standard 16bit"), 0, &[(1, 2), (3, 4)]),
        (&vari_lite("Enhanced 16bit"), 0, &[(1, 2), (3, 4)]),
        (&vari_lite("Standard 8bit"), 0, &[]),
        (&vari_lite("Enhanced 8bit"), 0, &[]),
        (&cameo("9 Channel"), 0, &[]),
        (&cameo("21 Channel"), 0, &[]),
    ];
    let mut wrong = Vec::new();
    for &(mode, first, expected) in cases {
        let lowered = lower(mode, first, SPACE).unwrap();
        let pairs: Vec<_> = lowered.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        if pairs != expected {
            wrong.push((&mode.name, pairs, expected));
        }
    }
    assert!(wrong.is_empty(), "(mode, actual, expected): {wrong:?}");
}

#[test]
fn fine_pair_candidates_use_the_declared_group_and_all_the_heads() {
    let group = |name, byte| declared(None, Some(name), byte);
    let pan = || channel("PositionPan");
    let pan_fine = || fine("PositionPan");
    type Case<'a> = (&'a str, Mode, &'a [(u32, u32)]);
    let cases: &[Case<'_>] = &[
        (
            "no declarations",
            hand(
                vec![
                    declared(None, None, Byte::Coarse),
                    declared(None, None, Byte::Fine),
                ],
                &[],
            ),
            &[],
        ),
        (
            "both presets in Intensity",
            hand(vec![channel("IntensityRed"), fine("IntensityGreen")], &[]),
            &[],
        ),
        (
            "unknown presets",
            hand(vec![channel("Unknown"), fine("Another")], &[]),
            &[],
        ),
        (
            "unknown preset with its fine",
            hand(vec![channel("Unknown"), fine("Unknown")], &[]),
            &[(0, 1)],
        ),
        (
            "explicit group overrides the preset group",
            hand(
                vec![
                    declared(Some("PositionPan"), Some("Tilt"), Byte::Coarse),
                    group("Tilt", Byte::Fine),
                ],
                &[],
            ),
            &[(0, 1)],
        ),
        (
            "adjacent group-only coarse competes with the earlier preset",
            hand(vec![pan(), group("Pan", Byte::Coarse), pan_fine()], &[]),
            &[],
        ),
        (
            "earlier fine claims a later coarse before its adjacent fine",
            hand(vec![pan_fine(), pan(), pan_fine()], &[]),
            &[(1, 0)],
        ),
        (
            "the first pair leaves one free Pan right after the second fine",
            hand(vec![pan(), pan_fine(), pan_fine(), pan()], &[]),
            &[(0, 1), (3, 2)],
        ),
        (
            "a gap separates the fine from the only later Pan",
            hand(vec![pan_fine(), channel("PositionTilt"), pan()], &[]),
            &[],
        ),
        (
            "two heads share the coarse",
            hand(vec![pan(), pan_fine()], &[&[0], &[0, 1]]),
            &[],
        ),
        (
            "two heads list the fine",
            hand(vec![pan(), pan(), pan_fine()], &[&[0, 2], &[2], &[1]]),
            &[],
        ),
        (
            "both bytes in the same two heads",
            hand(vec![pan(), pan_fine()], &[&[0, 1], &[0, 1]]),
            &[(0, 1)],
        ),
        (
            "fine outside every head",
            hand(vec![pan(), pan_fine()], &[&[0]]),
            &[],
        ),
        (
            "coarse outside the fine's head",
            hand(vec![pan(), pan_fine()], &[&[1]]),
            &[],
        ),
    ];
    for &(case, ref mode, expected) in cases {
        let actual: Vec<_> = lower(mode, 0, SPACE)
            .unwrap()
            .pairs
            .iter()
            .map(|p| (p.coarse, p.fine))
            .collect();
        assert_eq!(actual, expected, "{case}");
    }
}

#[test]
fn acts_on_chooses_among_siblings_before_considering_the_named_channel() {
    let sibling = |byte| {
        let mut c = declared(None, Some("Beam"), byte);
        c.declared.acts_on = Some(0);
        c
    };
    let parent = || declared(None, Some("Beam"), Byte::Coarse);
    let gap = || channel("PositionPan");
    let coarse = || sibling(Byte::Coarse);
    let fine = || sibling(Byte::Fine);
    let mut pan_sibling = gap();
    pan_sibling.declared.acts_on = Some(0);
    let cases = [
        // A sibling after a gap and after the fine outranks its named parent.
        (vec![parent(), fine(), gap(), coarse()], vec![(3, 1)]),
        // Several siblings fit: take the preceding channel only when it is one of them.
        (vec![parent(), coarse(), coarse(), fine()], vec![(2, 3)]),
        (vec![parent(), coarse(), coarse(), gap(), fine()], vec![]),
        // The neighbor must act on the named channel.
        (vec![parent(), coarse(), coarse(), parent(), fine()], vec![]),
        // Acting on the same channel stands for the group: a Pan sibling takes a Beam fine.
        (
            vec![parent(), coarse(), coarse(), pan_sibling, fine()],
            vec![(3, 4)],
        ),
        // Even a sibling which is another fine rules out the parent.
        (vec![parent(), fine(), fine()], vec![]),
    ];
    for (channels, expected) in cases {
        let result = lower(&hand(channels, &[]), 0, SPACE).unwrap();
        let actual: Vec<_> = result.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        assert_eq!(actual, expected);
    }
}

#[test]
fn adjacent_bytes_stay_apart_only_in_matching_blocks() {
    let coarse = || declared(None, Some("Beam"), Byte::Coarse);
    let fine = || declared(None, Some("Beam"), Byte::Fine);
    let different_group = || declared(None, Some("Speed"), Byte::Fine);
    let cases = [
        (ranged(coarse(), &[None]), fine(), false),
        (coarse(), different_group(), true),
        (channel("BeamZoom"), fine(), true),
        (ranged(coarse(), &[Some(Does::Closed)]), fine(), true),
        (declared(None, Some("Effect"), Byte::Coarse), fine(), true),
    ];
    for (previous, following, joins) in cases {
        // Both a group-only fine and a preset fine with no matching preset use adjacency.
        for candidate in [fine(), declared(Some("BeamFocusFine"), None, Byte::Fine)] {
            let channels = vec![previous.clone(), coarse(), candidate, following.clone()];
            let result = lower(&hand(channels, &[]), 0, SPACE).unwrap();
            assert_eq!(
                result.pairs,
                joins
                    .then_some(rig::channels::Pair { coarse: 1, fine: 2 })
                    .as_slice(),
            );
        }
    }
}

#[test]
fn a_group_only_byte_uses_the_qlc_group_of_the_other_byte() {
    let cases = [
        ("IntensityDimmer", "Intensity"),
        ("PositionPan", "Pan"),
        ("PositionXAxis", "Pan"),
        ("PositionTilt", "Tilt"),
        ("PositionYAxis", "Tilt"),
        ("SpeedPanFastSlow", "Speed"),
        ("ColorWheel", "Colour"),
        ("GoboIndex", "Gobo"),
        ("ShutterIris", "Shutter"),
        ("BeamFocus", "Beam"),
        ("PrismRotationSlowFast", "Prism"),
        ("NoFunction", "Nothing"),
    ];
    for (preset, group) in cases {
        for channels in [
            vec![channel(preset), declared(None, Some(group), Byte::Fine)],
            vec![declared(None, Some(group), Byte::Coarse), fine(preset)],
        ] {
            let lowered = lower(&hand(channels, &[]), 0, SPACE).unwrap();
            assert_eq!(
                lowered.pairs,
                [rig::channels::Pair { coarse: 0, fine: 1 }],
                "{preset} / {group}"
            );
        }
    }
}

#[test]
fn presets_pair_by_what_they_control_adjacent_or_across_a_gap() {
    let cases = [
        ("SpeedPanSlowFast", "SpeedPanFastSlow", true),
        ("BeamZoomBigSmall", "BeamZoomSmallBig", true),
        ("BeamFocusNearFar", "BeamFocusFarNear", true),
        ("ShutterIrisMinToMax", "ShutterIrisMaxToMin", true),
        ("IntensityMasterDimmer", "IntensityDimmer", true),
        ("PositionXAxis", "PositionPan", true),
        ("PositionYAxis", "PositionTilt", true),
        ("ColorCTOMixer", "ColorCTCMixer", false),
        ("ColorCTCMixer", "ColorCTBMixer", false),
        ("GoboWheel", "GoboIndex", false),
        ("SpeedPanSlowFast", "SpeedTiltFastSlow", false),
        ("ColorMacro", "ColorWheel", false),
    ];
    for (coarse, low, same_preset) in cases {
        for channels in [
            vec![channel(coarse), fine(low)],
            vec![channel(coarse), channel("NoFunction"), fine(low)],
        ] {
            let result = lower(&hand(channels, &[]), 0, SPACE).unwrap();
            assert_eq!(
                result.pairs.len(),
                usize::from(same_preset),
                "{coarse} / {low}"
            );
        }
    }
}

/// Ranges with the given capability kinds in order. The pair depends only on the kinds.
fn ranged(
    mut channel: fixture_library::Channel,
    kinds: &[Option<Does>],
) -> fixture_library::Channel {
    channel.ranges = kinds
        .iter()
        .enumerate()
        .map(|(i, does)| {
            let at = u8::try_from(i).unwrap();
            range(at, at, "step", does.clone())
        })
        .collect();
    channel
}

#[test]
fn group_only_fines_require_the_same_steps_while_matching_presets_pair_directly() {
    use Direction::{Down, Up};
    use Does::{Closed, Open, Runs};
    type Case<'a> = (&'a str, &'a [Option<Does>], &'a [Option<Does>], bool);
    let cases: &[Case] = &[
        (
            "same kinds, different direction",
            &[Some(Open), Some(Runs(Up))],
            &[Some(Open), Some(Runs(Down))],
            true,
        ),
        (
            "order matters",
            &[Some(Open), Some(Closed)],
            &[Some(Closed), Some(Open)],
            false,
        ),
        (
            "missing last step",
            &[Some(Open), None, Some(Closed)],
            &[Some(Open), None],
            false,
        ),
        (
            "unnamed step stays in place",
            &[None, Some(Open)],
            &[Some(Open), None],
            false,
        ),
        ("no coarse steps", &[], &[None, None], false),
        (
            "no named coarse capability",
            &[None],
            &[Some(Runs(Up))],
            false,
        ),
        (
            "one kind found among several",
            &[Some(Open), Some(Runs(Up))],
            &[Some(Runs(Down))],
            false,
        ),
        ("unnamed fine", &[Some(Closed)], &[None], true),
        (
            "one kind absent",
            &[None, Some(Closed)],
            &[Some(Open)],
            false,
        ),
    ];
    for &(name, coarse, low, joins) in cases {
        for (fine_channel, expected) in [
            (fine("ShutterIris"), true),
            (declared(None, Some("Shutter"), Byte::Fine), joins),
        ] {
            let mode = hand(
                vec![
                    ranged(channel("ShutterIris"), coarse),
                    ranged(fine_channel, low),
                ],
                &[],
            );
            assert_eq!(
                lower(&mode, 0, SPACE).unwrap().pairs.len(),
                usize::from(expected),
                "{name}"
            );
        }
    }
}

#[test]
fn a_selector_and_its_rotation_use_separate_words() {
    let gobo = Some(Does::Gobo {
        picture: None,
        shakes: false,
    });
    let rotation = Some(Does::Rotation(fixture_library::Turn::Indexed));
    let group = |byte| declared(None, Some("Gobo"), byte);
    let index = || channel("GoboIndex");
    let wheel = || channel("GoboWheel");
    let group_coarse = || group(Byte::Coarse);
    let group_fine = || group(Byte::Fine);
    // The wheel right before the index fine blocks a more distant match.
    for (index, wheel) in [(index(), wheel()), (group_coarse(), group_coarse())] {
        let mode = hand(
            vec![
                ranged(index, std::slice::from_ref(&rotation)),
                ranged(wheel, std::slice::from_ref(&gobo)),
                fine("GoboIndex"),
            ],
            &[],
        );
        assert!(lower(&mode, 0, SPACE).unwrap().pairs.is_empty());
    }
    let selector = |c| ranged(c, std::slice::from_ref(&gobo));
    let turns = |c| ranged(c, std::slice::from_ref(&rotation));
    let cases = [
        (
            "selector fine beside an index",
            index(),
            selector(group_fine()),
            false,
        ),
        (
            "selector that also indexes",
            selector(index()),
            selector(group_fine()),
            true,
        ),
        (
            "index fine that also selects",
            selector(group_coarse()),
            selector(fine("GoboIndex")),
            true,
        ),
        (
            "rotation on the wheel preset",
            turns(group_coarse()),
            turns(fine("GoboWheel")),
            true,
        ),
        (
            "wheel that declares rotation accepts an index fine",
            ranged(group_coarse(), &[gobo, rotation]),
            fine("GoboIndex"),
            true,
        ),
    ];
    for (name, coarse, low, joins) in cases {
        assert_eq!(
            lower(&hand(vec![coarse, low], &[]), 0, SPACE)
                .unwrap()
                .pairs
                .len(),
            usize::from(joins),
            "{name}"
        );
    }
}

#[test]
fn each_fine_keeps_the_policy_of_its_own_colour_capability_and_heads() {
    let emitter = |colour, byte| {
        let mut c = declared(None, Some("Intensity"), byte);
        c.declared.colour = Some(colour);
        c
    };
    let fog = |byte| {
        ranged(
            declared(None, Some("Intensity"), byte),
            &[Some(Does::Runs(Direction::Up))],
        )
    };
    let mut tagged = channel("IntensityGreen");
    tagged.declared.colour = Some(Function::Red);
    let gate = ranged(
        declared(None, Some("Shutter"), Byte::Coarse),
        &[Some(Does::Closed), Some(Does::Open)],
    );
    let strobe = ranged(
        declared(None, Some("Shutter"), Byte::Fine),
        &[Some(Does::Strobe(fixture_library::Pace::Unsaid))],
    );
    type Case<'a> = (&'a str, Mode, &'a [(u32, u32)], &'a [u8]);
    let cases: &[Case] = &[
        (
            "red and fog",
            hand(
                vec![
                    emitter(Function::Red, Byte::Coarse),
                    fog(Byte::Coarse),
                    emitter(Function::Red, Byte::Fine),
                    fog(Byte::Fine),
                ],
                &[],
            ),
            &[],
            &[3, 0, 3, 0],
        ),
        (
            "green coarse and red fine",
            hand(
                vec![
                    emitter(Function::Green, Byte::Coarse),
                    emitter(Function::Red, Byte::Fine),
                ],
                &[],
            ),
            &[],
            &[3, 3],
        ),
        (
            "gate and strobe fine",
            hand(vec![gate, strobe], &[]),
            &[],
            &[2, 0],
        ),
        (
            "red fine outside the dimmer's head",
            hand(
                vec![
                    channel("IntensityDimmer"),
                    channel("IntensityRed"),
                    fine("IntensityRed"),
                ],
                &[&[0, 1], &[1, 2]],
            ),
            &[],
            &[3, 0, 3],
        ),
        (
            "red tag and red preset",
            hand(
                vec![emitter(Function::Red, Byte::Coarse), fine("IntensityRed")],
                &[],
            ),
            &[(0, 1)],
            &[3, 3],
        ),
        (
            "tag supplies the colour when a preset also names one",
            hand(vec![tagged, emitter(Function::Red, Byte::Fine)], &[]),
            &[(0, 1)],
            &[3, 3],
        ),
        (
            "uncoloured coarse and red preset",
            hand(
                vec![
                    declared(None, Some("Intensity"), Byte::Coarse),
                    fine("IntensityRed"),
                ],
                &[],
            ),
            &[],
            &[0, 3],
        ),
        (
            "red preset and uncoloured fine",
            hand(
                vec![
                    channel("IntensityRed"),
                    declared(None, Some("Intensity"), Byte::Fine),
                ],
                &[],
            ),
            &[],
            &[3, 0],
        ),
    ];
    for &(name, ref mode, pairs, masks) in cases {
        let lowered = lower(mode, 0, SPACE).unwrap();
        let actual: Vec<_> = lowered.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        assert_eq!(actual, pairs, "{name}");
        let follows: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
        assert_eq!(follows, masks, "{name}");
    }
}

#[test]
fn wheel_slots_and_indices_pair_only_when_certain() {
    let rgb = fixture_library::Rgb {
        red: 255,
        green: 0,
        blue: 0,
    };
    for does in [
        Does::Gobo {
            picture: None,
            shakes: false,
        },
        Does::Color(rgb),
        Does::Colors(rgb, rgb),
        Does::Prism { faces: None },
        Does::PrismOff,
    ] {
        let slot = |mut c: fixture_library::Channel| {
            c.ranges.push(range(3, 8, "A", Some(does.clone())));
            c
        };
        let preset = || channel("GoboWheel");
        let group = || declared(None, Some("Gobo"), Byte::Coarse);
        let gap = || channel("PositionPan");
        let end = || fine("GoboWheel");
        let cases = [
            (
                "matching wheel presets with selector-only and index-only ranges",
                vec![
                    slot(preset()),
                    ranged(
                        end(),
                        &[Some(Does::Rotation(fixture_library::Turn::Indexed))],
                    ),
                ],
                None,
            ),
            (
                "three matching presets",
                vec![slot(preset()), preset(), preset(), gap(), end()],
                None,
            ),
            (
                "one matching preset with slots",
                vec![group(), slot(preset()), gap(), end()],
                Some(1),
            ),
            (
                "two matching presets with slots",
                vec![slot(preset()), slot(preset()), gap(), end()],
                None,
            ),
            (
                "only group matches",
                vec![slot(group()), group(), group(), gap(), end()],
                None,
            ),
            (
                "only group matches with slots",
                vec![slot(group()), slot(group()), gap(), end()],
                None,
            ),
            (
                "adjacent group-only slot competes with the preset",
                vec![preset(), slot(group()), end()],
                None,
            ),
            (
                "group-only fine after a gap",
                vec![
                    preset(),
                    group(),
                    gap(),
                    declared(None, Some("Gobo"), Byte::Fine),
                ],
                None,
            ),
            (
                "group-only fine after a gap with a wheel that also indexes",
                vec![
                    slot(channel("GoboIndex")),
                    group(),
                    gap(),
                    declared(None, Some("Gobo"), Byte::Fine),
                ],
                None,
            ),
        ];
        for (case, channels, coarse) in cases {
            let fine = channels.len() as u32 - 1;
            let lowered = lower(&hand(channels, &[]), 0, SPACE).unwrap();
            assert_eq!(
                lowered.pairs,
                coarse
                    .map(|coarse| rig::channels::Pair { coarse, fine })
                    .as_slice(),
                "{case} / {does:?}"
            );
        }
    }
}

#[test]
fn compounds_come_from_metadata() {
    // (mode, compounds past the lone bytes and words, in order)
    let shehds = mode(SHEHDS, "14 Channel");
    let mh6 = mode(MH6, "Standard");
    let clb4 = mode(CLB4, "14 Channel");
    let spectral = mode(SPECTRAL, "8 channel");
    let rgbw = mode("Generic-Generic-RGBW.qxf", "Dimmer RGBW");
    let six = hand(
        vec![
            channel("IntensityRed"),
            channel("IntensityGreen"),
            channel("IntensityBlue"),
            channel("IntensityWhite"),
            channel("IntensityAmber"),
            channel("IntensityUV"),
        ],
        &[],
    );
    let cmy = hand(
        vec![
            channel("IntensityYellow"),
            channel("IntensityMagenta"),
            channel("IntensityCyan"),
        ],
        &[],
    );
    let one = hand(vec![channel("IntensityRed")], &[]);
    let two_reds = hand(
        vec![
            channel("IntensityRed"),
            channel("IntensityRed"),
            channel("IntensityGreen"),
            channel("IntensityBlue"),
        ],
        &[],
    );
    let nine = hand(
        [
            "Red", "Green", "Blue", "White", "Amber", "UV", "Lime", "Indigo", "White",
        ]
        .map(|colour| channel(&format!("Intensity{colour}")))
        .to_vec(),
        &[],
    );
    let cameo = mode(CAMEO, "19-Channel");
    let frost_7 = mode(FROST, "7 Channel");
    let frost_19 = mode(FROST, "19 Channel");
    let cases: &[(&Mode, &[&str])] = &[
        (
            &shehds,
            &[
                "xy 2+11 3+12, 540 x 200",
                "slot 1: 3 slots",
                "slot 5: 17 slots",
                "slot 6: 18 slots",
                "slot 7: 16 slots",
                "slot 8: 3 slots",
                "slot 9: 3 slots",
                "slot 13: 1 slots",
            ],
        ),
        (
            &mh6,
            &[
                "xy 9+10 11+12, 540 x 270",
                "rgbw 3 4 5 6",
                "slot 0: 10 slots",
                "slot 7: 9 slots",
                "slot 13: 19 slots",
            ],
        ),
        // one compound per head
        (
            &clb4,
            &[
                "head 0: rgb 0 1 2",
                "head 1: rgb 3 4 5",
                "head 2: rgb 6 7 8",
                "head 3: rgb 9 10 11",
            ],
        ),
        (
            &spectral,
            &[
                "rgba 1 2 3 4",
                "slot 5: 39 slots",
                "slot 6: 2 slots",
                "slot 7: 1 slots",
            ],
        ),
        (&rgbw, &["rgbw 1 2 3 4"]),
        // named in their order, past the listed shapes
        (
            &six,
            &["components Red 0, Green 1, Blue 2, White 3, Amber 4, Uv 5"],
        ),
        // in the order of the shape, not of the mode
        (&cmy, &["cmy 2 1 0"]),
        (&one, &[]),
        // two of one role: both stay, by channel
        (&two_reds, &["components Red 0, Red 1, Green 2, Blue 3"]),
        // past 8 colour channels: no colour compound
        (&nine, &[]),
        // warm and cold white, both declared White, in one head
        (
            &frost_7,
            &[
                "components Red 0, Green 1, Blue 2, White 3, White 4",
                "slot 5: 2 slots",
                "slot 6: 1 slots",
            ],
        ),
        // and in a head of their own
        (
            &frost_19,
            &[
                "slot 6: 35 slots",
                "slot 7: 13 slots",
                "slot 8: 1 slots",
                "slot 9: 2 slots",
                "slot 10: 4 slots",
                "slot 11: 31 slots",
                "slot 12: 1 slots",
                "slot 13: 2 slots",
                "slot 17: 2 slots",
                "slot 18: 1 slots",
                "head 0: rgb 1 2 3",
                "head 1: components White 4, White 5",
                "head 2: rgb 14 15 16",
            ],
        ),
        (
            &cameo,
            &[
                "slot 0: 31 slots",
                "slot 1: 1 slots",
                "slot 2: 1 slots",
                "head 0: rgba 3 4 5 6",
                "head 1: rgba 7 8 9 10",
                "head 2: rgba 11 12 13 14",
                "head 3: rgba 15 16 17 18",
            ],
        ),
    ];
    let mut wrong = Vec::new();
    for &(mode, expected) in cases {
        let lowered = lower(mode, 0, SPACE).unwrap();
        let said: Vec<String> = lowered.compounds.iter().filter_map(say_compound).collect();
        if said != expected {
            wrong.push((&mode.name, said, expected));
        }
    }
    assert!(wrong.is_empty(), "(mode, actual, expected): {wrong:?}");
}

#[test]
fn the_colour_bars_numbered_emitters_take_their_colour_from_tags_or_presets() {
    let mode = mode(CAMEO, "19-Channel");
    let mut untagged = mode.clone();
    for channel in &mut untagged.channels {
        channel.declared.colour = None;
    }
    let value = Light {
        intensity: Some(u16::MAX),
        colour: Some(Rgb {
            red: 0x1200,
            green: 0x3400,
            blue: 0x5600,
        }),
        ..Light::DARK
    };
    let bytes = |mode: &Mode| {
        let rig = rig::compile(
            mode,
            common::at(1),
            common::light(0),
            Universes::ONE,
            common::lights(),
        )
        .unwrap();
        let mut frame = [Levels::ZERO];
        common::shown(&[value; 5], &rig, &mut frame);
        frame[0].0[3..19].to_vec()
    };
    let rgba = [0x12, 0x34, 0x56, 0];
    assert_eq!(bytes(&mode), rgba.repeat(4));
    // Only B3 and the fourth head's RGB still have an emitter preset. Without
    // their tags, names like R2 in group Intensity do not identify a colour.
    assert_eq!(
        bytes(&untagged),
        [[0; 4], [0; 4], [0, 0, 0x56, 0], rgba].concat()
    );
}

#[test]
fn hue_saturation_lightness_and_value_make_a_compound_in_channel_order() {
    let hsv = mode("Chauvet-Ovation-CYC-1-FC.qxf", "HSV");
    let mixed = hand(
        vec![
            channel("IntensityLightness"),
            channel("IntensityBlue"),
            channel("IntensityHue"),
            fine("IntensityHue"),
            channel("IntensityRed"),
            channel("IntensityHue"),
            channel("IntensityGreen"),
            channel("IntensityValue"),
            channel("IntensitySaturation"),
        ],
        &[&[8, 7, 6, 5, 4, 3, 2, 1, 0]],
    );
    let separate = hand(
        vec![channel("IntensityHue"), channel("IntensityValue")],
        &[&[0], &[1]],
    );
    let two = hand(
        vec![channel("IntensityValue"), channel("IntensityHue")],
        &[&[1, 0]],
    );
    let nine = hand(
        [
            "Hue",
            "Saturation",
            "Lightness",
            "Value",
            "Hue",
            "Saturation",
            "Lightness",
            "Value",
            "Hue",
        ]
        .map(|part| channel(&format!("Intensity{part}")))
        .to_vec(),
        &[],
    );
    let cases: &[(&Mode, &[&str])] = &[
        (&hsv, &["components Hue 40, Saturation 41, Value 42"]),
        // past 8: none
        (&nine, &[]),
        (
            &mixed,
            &[
                "head 0: rgb 44 46 41",
                "head 0: components Lightness 40, Hue 42+43, Hue 45, Value 47, Saturation 48",
            ],
        ),
        (&separate, &[]),
        (&two, &["head 0: components Value 40, Hue 41"]),
    ];
    for &(mode, expected) in cases {
        let lowered = lower(mode, 40, SPACE).unwrap();
        let said: Vec<_> = lowered.compounds.iter().filter_map(say_compound).collect();
        assert_eq!(said, expected, "{}", mode.name);
    }
}

#[test]
fn every_channel_has_a_byte_and_each_paired_coarse_has_its_word_next() {
    let modes = [
        mode(SHEHDS, "14 Channel"),
        mode(MH6, "Standard"),
        mode(CLB4, "14 Channel"),
        mode(FOGGER, "7 Channel"),
    ];
    for mode in &modes {
        let lowered = lower(mode, 0, SPACE).unwrap();
        let mut shapes = lowered.compounds.iter().map(|c| &c.shape);
        for config in &lowered.channels {
            assert_eq!(
                shapes.next(),
                Some(&Shape::Byte(config.at)),
                "{} byte {}",
                mode.name,
                config.at
            );
            if let Some(pair) = lowered.pairs.iter().find(|p| p.coarse == config.at) {
                assert_eq!(
                    shapes.next(),
                    Some(&Shape::Word(*pair)),
                    "{} word at {}",
                    mode.name,
                    config.at
                );
            }
        }
        assert!(shapes.all(|s| !matches!(s, Shape::Byte(_) | Shape::Word(_))));
    }
}

#[test]
fn a_wheel_slot_sits_at_the_lower_midpoint_of_its_range() {
    // (range, its byte)
    let cases = [
        ((20, 29), 24),
        ((0, 4), 2),
        ((5, 9), 7),
        ((0, 255), 127),
        ((255, 255), 255),
    ];
    for ((min, max), expected) in cases {
        assert_eq!(
            slot_byte(&range(min, max, "", None)),
            expected,
            "{min} to {max}"
        );
    }
    let cases = [
        (SHEHDS, "14 Channel", 5, 0, ("Open", 2)),
        (SHEHDS, "14 Channel", 5, 1, ("Red", 7)),
        (SHEHDS, "14 Channel", 5, 2, ("Green", 12)),
        (ELATION, "Standard", 4, 1, ("Red", 20)),
        (ELATION, "Extended", 4, 1, ("Red", 20)),
    ];
    for (file, name, channel, index, expected) in cases {
        let lowered = lower(&mode(file, name), 0, SPACE).unwrap();
        let slot = lowered.compounds.iter().find_map(|compound| {
            if let Shape::Slot { at, slots } = &compound.shape
                && *at == channel
            {
                slots.get(index)
            } else {
                None
            }
        });
        assert_eq!(
            slot.map(|s| (s.label.as_str(), s.byte)),
            Some(expected),
            "{file} {name} channel {channel} slot {index}"
        );
    }
}

#[test]
fn a_word_splits_into_coarse_and_fine_and_joins_back() {
    // (word, coarse, fine)
    let cases = [
        (0, 0, 0),
        (0x1234, 0x12, 0x34),
        (0x00FF, 0, 255),
        (u16::MAX, 255, 255),
    ];
    for (word, coarse, fine) in cases {
        assert_eq!(word_split(word), (coarse, fine), "{word}");
        assert_eq!(word_join(coarse, fine), word, "{word}");
    }
}

#[test]
fn a_normalised_value_becomes_a_native_byte_or_word() {
    let full = Travel {
        low: 0,
        high: 255,
        sense: Sense::Rising,
    };
    let inverse = Travel {
        sense: Sense::Falling,
        ..full
    };
    let part = Travel {
        low: 10,
        high: 20,
        sense: Sense::Rising,
    };
    let wash = mode("Martin-MAC-2000-Wash.qxf", "8-bit with Color Wheel 2");
    let speed = lower(&wash, 0, SPACE).unwrap().channels[17];
    assert_eq!(speed.change, Change::Jump);
    // (value 0 to 65535, travel, width, native)
    let cases = [
        (0, speed.travel, Width::Byte, 236),
        (u16::MAX, speed.travel, Width::Byte, 3),
        (0, full, Width::Byte, 0),
        (u16::MAX, full, Width::Byte, 255),
        (32_768, full, Width::Byte, 128),
        (u16::MAX, full, Width::Word, u16::MAX),
        (0x8000, full, Width::Word, 0x8000),
        // inverse zoom: the smallest is the top byte
        (0, inverse, Width::Byte, 255),
        (u16::MAX, inverse, Width::Byte, 0),
        (0, inverse, Width::Word, u16::MAX),
        (0, part, Width::Byte, 10),
        (32_768, part, Width::Byte, 15),
        (u16::MAX, part, Width::Byte, 20),
        (0, part, Width::Word, 0x0A00),
        (u16::MAX, part, Width::Word, 0x14FF),
    ];
    for (value, travel, width, expected) in cases {
        assert_eq!(
            to_native(value, travel, width),
            expected,
            "{value} over {travel:?} as {width:?}"
        );
    }
}

#[test]
fn white_is_the_part_red_green_and_blue_share() {
    // (red, green, blue), (red, green, blue, white)
    let cases = [
        ([0, 0, 0], [0, 0, 0, 0]),
        ([65_535, 65_535, 65_535], [0, 0, 0, 65_535]),
        ([65_535, 32_768, 0], [65_535, 32_768, 0, 0]),
        ([40_000, 30_000, 20_000], [20_000, 10_000, 0, 20_000]),
    ];
    for (rgb, rgbw) in cases {
        assert_eq!(rgb_to_rgbw(rgb), rgbw, "{rgb:?}");
        assert_eq!(rgbw_to_rgb(rgbw), rgb, "{rgbw:?}");
    }
    // more than full saturates
    assert_eq!(rgbw_to_rgb([65_535, 1, 0, 10]), [65_535, 11, 10]);
}

#[test]
fn degrees_become_a_word() {
    // (degrees, of the full range, word)
    let cases = [
        (0, 540, Some(0)),
        (540, 540, Some(u16::MAX)),
        (270, 540, Some(32_768)),
        (90, 270, Some(21_845)),
        (541, 540, None),
        (0, 0, None),
    ];
    for (at, of, expected) in cases {
        assert_eq!(degrees(at, of), expected, "{at} of {of}");
    }
}

#[test]
fn dark_is_a_word_split_across_the_pair() {
    let dimmer = |low, high, sense, closed: Option<u8>| {
        let mut ranges = vec![range(low, high, "Dimmer", Some(Does::Runs(sense)))];
        if let Some(byte) = closed {
            ranges.push(range(byte, byte, "Closed", Some(Does::Closed)));
        }
        fixture_library::Channel {
            ranges,
            ..channel("IntensityDimmer")
        }
    };
    let cases = [
        (dimmer(20, 200, Direction::Down, Some(240)), [240, 0]),
        (dimmer(0, 254, Direction::Down, Some(255)), [255, 0]),
        (dimmer(0, 200, Direction::Down, None), [200, 255]),
        (dimmer(20, 200, Direction::Up, Some(240)), [0, 0]),
        (channel("IntensityCyan"), [255, 255]),
    ];
    for (coarse, [high, low]) in cases {
        let fine = fine(coarse.declared.preset.as_deref().unwrap());
        let mut mode = hand(vec![coarse], &[]);
        let single = lower(&mode, 0, SPACE).unwrap().channels[0];
        assert_eq!((single.dark, single.follows.bits()), (high, 3));

        mode.channels.push(fine);
        let lowered = lower(&mode, 0, SPACE).unwrap();
        let bytes = [0, 1].map(|i| (lowered.channels[i].dark, lowered.channels[i].follows.bits()));
        assert_eq!(bytes, [(high, 3), (low, 3)]);
    }
}

#[test]
fn an_emitter_follows_modifiers_only_when_no_dimmer_carries_it() {
    let (dimmer, red) = ("IntensityDimmer", "IntensityRed");
    let cases = [
        // One dimmer in two heads, another head without it.
        (
            Vec::from([dimmer, red, red, red].map(channel)),
            vec![&[0, 1][..], &[0, 2], &[3]],
            vec![3, 0, 0, 3],
        ),
        // A shared dimmer, plus a head with a dimmer of its own (owner, 2026-11-21, #251):
        // the shared dimmer keeps its value under Master and follows Blackout. Master
        // reaches each emitter once: the emitter in no head through the head dimmers, the
        // one in a head without a dimmer on itself.
        (
            Vec::from([dimmer, red, red, dimmer, red].map(channel)),
            vec![&[2], &[3, 4]],
            vec![2, 0, 3, 3, 0],
        ),
        // The second head also lists the first head's emitter. The last emitter has no head.
        (
            Vec::from([dimmer, red, red, red].map(channel)),
            vec![&[0, 1], &[1, 2]],
            vec![3, 0, 3, 3],
        ),
        // An unpaired fine dimmer cannot carry an emitter, shared or in a head.
        (vec![fine(dimmer), channel(red)], vec![], vec![0, 3]),
        (vec![fine(dimmer), channel(red)], vec![&[0, 1]], vec![0, 3]),
        // An unpaired emitter is a single byte. A dimmer in another head cannot carry it.
        (
            vec![channel(dimmer), fine(red)],
            vec![&[0], &[1]],
            vec![3, 3],
        ),
        (vec![channel(dimmer), fine(red)], vec![&[0, 1]], vec![3, 0]),
    ];
    for (channels, heads, expected) in cases {
        let mode = hand(channels, &heads);
        let lowered = lower(&mode, 0, SPACE).unwrap();
        let follows: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
        assert_eq!(follows, expected, "{heads:?}");
    }
}

#[test]
fn fog_fan_aux_and_dimming_curves_jump_independently() {
    let cases = [
        (intensity_mode("Smoke", "Fog Output", "", false), 0),
        (intensity_mode("Fan", "Fan Speed", "", false), 0),
        (intensity_mode("Fan", "Fan speed", "", false), 0),
        (intensity_mode("Other", "Auxiliary", "", false), 0),
        (mode(SPECTRAL, "8 channel"), 7),
    ];
    let actual = cases.each_ref().map(|(mode, index)| {
        let lowered = lower(mode, 0, SPACE).unwrap();
        say(&lowered.channels[*index])
    });
    assert_eq!(actual, ["rest 0, dark 0, jump, none"; 5]);
}

#[test]
fn dimmer_curves_and_fog_outputs_are_independent_of_brightness() {
    let cases = [
        (
            "American DJ Mega Hex Par",
            intensity_mode(
                "Color Changer",
                "Dimmer curves",
                r#"<Capability Min="0" Max="20">Standard</Capability>
                   <Capability Min="21" Max="40">Stage</Capability>"#,
                false,
            ),
            "Intensity",
            Change::Jump,
        ),
        (
            "Martin JEM ZR44",
            intensity_mode(
                "Smoke",
                "Intensity",
                r#"<Capability Min="0" Max="12">No fog</Capability>
                   <Capability Min="13" Max="255">Fog at variable density, (13=minimum, 255=maximum)</Capability>"#,
                false,
            ),
            "Intensity",
            Change::Jump,
        ),
        (
            "Stairville M-Fog",
            intensity_mode(
                "Smoke",
                "Volume",
                r#"<Capability Min="0" Max="10">No Fog</Capability>
                   <Capability Min="11" Max="11">Min. Fog</Capability>
                   <Capability Min="12" Max="255">Min-Max</Capability>"#,
                false,
            ),
            "Intensity",
            Change::Jump,
        ),
        (
            "Generic Smoke",
            mode(SMOKE, "Amount"),
            "IntensityMasterDimmer",
            Change::Fade,
        ),
    ];
    let mut wrong = Vec::new();
    for (fixture, mode, label, change) in cases {
        let lowered = lower(&mode, 0, SPACE).unwrap();
        for (channel, config) in mode.channels.iter().zip(lowered.channels) {
            let actual = (channel.role(), config.change, config.follows);
            let expected = (Function::Other(label.into()), change, Follows::NONE);
            if actual != expected {
                wrong.push((fixture, channel.name.clone(), actual));
            }
        }
    }
    assert!(wrong.is_empty(), "{wrong:?}");
}

#[test]
fn the_auxiliary_head_dimmer_carries_its_emitters() {
    let mode = mode(
        "Shehds-120W-4in1-RGBW-LED-Wash-Moving-Head.qxf",
        "23 Channel",
    );
    let lowered = lower(&mode, 0, SPACE).unwrap();
    assert_eq!(
        [16, 18, 19, 20].map(|i| lowered.channels[i].follows.bits()),
        [3, 0, 0, 0]
    );
}

#[test]
fn every_channel_of_the_botex_dimmer_pack_fades_with_master_and_blackout() {
    for mode in common::fixture("Botex-DSP-405.qxf").modes {
        let lowered = lower(&mode, 0, SPACE).unwrap();
        for (channel, config) in mode.channels.iter().zip(lowered.channels) {
            assert_eq!(channel.role(), Function::Dimmer);
            assert_eq!(
                (config.change, config.follows.bits()),
                (Change::Fade, 3),
                "{} / {}",
                mode.name,
                channel.name
            );
        }
    }
}

#[test]
fn fresh_strip_emitters_follow_master_and_blackout_and_form_a_colour_per_pixel() {
    let empty = rig::Patch::new(Universes::ONE, common::lights(), common::whole());
    let cases = [
        (Color::Rgb, 6, ["head 0: rgb 0 1 2", "head 1: rgb 3 4 5"]),
        (
            Color::Rgbw,
            8,
            ["head 0: rgbw 0 1 2 3", "head 1: rgbw 4 5 6 7"],
        ),
    ];
    for (color, bytes, compounds) in cases {
        let command = PatchCommand::PatchStrip {
            name: Text::new("Strip").unwrap(),
            pixels: Pixels::try_from(2).unwrap(),
            color,
            at: common::at(1),
        };
        let (patch, _) = empty.update(command, &[]).unwrap();
        let patch = patch.unwrap();
        let mode = patch.mode(1).unwrap();
        for channel in &mode.channels {
            assert_eq!(
                channel.declared.colour.as_ref().map(|c| format!("{c:?}")),
                Some(channel.name.clone()),
                "{color:?}"
            );
        }
        let lowered = lower(mode, 0, SPACE).unwrap();
        let masks: Vec<_> = lowered.channels.iter().map(|c| c.follows.bits()).collect();
        let colours: Vec<_> = lowered.compounds.iter().filter_map(say_compound).collect();
        assert_eq!(masks, vec![3; bytes], "{color:?}");
        assert_eq!(colours, compounds, "{color:?}");
    }
}

#[test]
fn only_the_colour_wheel_rests_at_its_bypass() {
    let xml = br##"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Fan and wheel</Model><Type>Other</Type>
        <Channel Name="Red" Preset="IntensityRed"/>
        <Channel Name="Fan Speed" Default="73"><Group Byte="0">Intensity</Group>
            <Capability Min="0" Max="9">Off</Capability>
            <Capability Min="10" Max="255">Run</Capability></Channel>
        <Channel Name="Wheel" Default="73"><Group Byte="0">Colour</Group>
            <Capability Min="0" Max="9">Open</Capability>
            <Capability Min="10" Max="255" Preset="ColorMacro" Res1="#0000ff">Blue</Capability></Channel>
        <Mode Name="All"><Channel Number="0">Red</Channel><Channel Number="1">Fan Speed</Channel>
            <Channel Number="2">Wheel</Channel></Mode></FixtureDefinition>"##;
    let mode = fixture_library::parse("fan-wheel.qxf", xml)
        .unwrap()
        .modes
        .remove(0);
    let lowered = lower(&mode, 0, SPACE).unwrap();
    assert_eq!([0, 1, 2].map(|i| lowered.channels[i].rest), [0, 73, 4]);
}

#[test]
fn tagged_emitters_pair_and_mix_beside_a_fog_channel() {
    let xml = br##"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Fog and colour</Model><Type>Smoke</Type>
        <Channel Name="Emitter"><Group Byte="0">Intensity</Group><Colour>Red</Colour></Channel>
        <Channel Name="Fog"><Group Byte="0">Intensity</Group></Channel>
        <Channel Name="Fine"><Group Byte="1">Intensity</Group><Colour>Red</Colour></Channel>
        <Channel Name="Wheel" Default="47"><Group Byte="0">Colour</Group>
            <Capability Min="0" Max="19" Preset="ColorMacro" Res1="#0000ff">Blue</Capability>
            <Capability Min="20" Max="29">Open</Capability>
        </Channel>
        <Mode Name="All"><Channel Number="0">Emitter</Channel><Channel Number="1">Fine</Channel>
            <Channel Number="2">Fog</Channel><Channel Number="3">Wheel</Channel></Mode></FixtureDefinition>"##;
    let emitter_first = fixture_library::parse("fog-colour.qxf", xml)
        .unwrap()
        .modes
        .remove(0);
    let mut fog_before_fine = emitter_first.clone();
    fog_before_fine.channels.swap(1, 2);
    let light = "rest 0, dark 0, fade, master and blackout";
    let independent = "rest 0, dark 0, jump, none";
    let bypass = "rest 24, dark 0, jump, none";
    for (mode, pair, expected) in [
        (
            emitter_first,
            Some(rig::channels::Pair { coarse: 0, fine: 1 }),
            [light, light, independent, bypass],
        ),
        (fog_before_fine, None, [light, independent, light, bypass]),
    ] {
        let lowered = lower(&mode, 0, SPACE).unwrap();
        let configs: Vec<_> = lowered.channels.iter().map(say).collect();
        assert_eq!(configs, expected);
        assert_eq!(lowered.pairs, pair.as_slice());
    }
}

/// A brightness never moves fog or haze (#295): those channels keep what the frame has.
/// A beam section of a headless mode is a head: one without an emitter runs fog (#522).
#[test]
fn a_brightness_never_reaches_a_fog_channel() {
    let beams = br#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Test</Model><Type>Smoke</Type>
        <Channel Name="Light: Dimmer" Preset="IntensityDimmer"/>
        <Channel Name="Light: Strobe" Preset="ShutterStrobeSlowFast"/>
        <Channel Name="Light: Red" Preset="IntensityRed"/>
        <Channel Name="Fog: Dimmer" Preset="IntensityDimmer"/>
        <Channel Name="Fog: Strobe" Preset="ShutterStrobeSlowFast"/>
        <Mode Name="Beams"><Channel Number="0">Light: Dimmer</Channel><Channel Number="1">Light: Strobe</Channel>
            <Channel Number="2">Light: Red</Channel><Channel Number="3">Fog: Dimmer</Channel>
            <Channel Number="4">Fog: Strobe</Channel></Mode>
        </FixtureDefinition>"#;
    let brightness = |intensity| Light {
        intensity: Some(intensity),
        ..Light::DARK
    };
    let full_red = Light {
        colour: Some(Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        }),
        ..brightness(u16::MAX)
    };
    let cases = [
        (
            intensity_mode("Hazer", "Haze", "", false),
            brightness(91 * 257),
            vec![0],
        ),
        (mode(SMOKE, "Amount"), brightness(91 * 257), vec![0]),
        (
            intensity_mode("Smoke", "Amount of Fog", "", true),
            brightness(u16::MAX),
            vec![0, 0],
        ),
        (
            fixture_library::parse("beams.qxf", beams)
                .unwrap()
                .modes
                .remove(0),
            full_red,
            vec![255, 0, 255, 0, 0],
        ),
    ];
    let actual = cases.each_ref().map(|(mode, light, _)| {
        let compiled = rig::compile(
            mode,
            common::at(1),
            common::light(0),
            Universes::ONE,
            common::lights(),
        )
        .unwrap();
        let mut frame = [Levels::ZERO];
        common::shown(&vec![*light; compiled.fields.len()], &compiled, &mut frame);
        frame[0].0[..mode.channels.len()].to_vec()
    });
    assert_eq!(actual, cases.map(|(_, _, expected)| expected));
}

/// A fog channel is not the light's dimmer (#295): a smoke machine's LED with no other
/// dimmer carries the brightness in its colour, as any light without a dimmer.
#[test]
fn a_fog_channel_is_not_the_lights_dimmer() {
    let xml = r#"<FixtureDefinition><Manufacturer>Test</Manufacturer><Model>Test</Model><Type>Smoke</Type>
        <Channel Name="Fog"><Group Byte="0">Intensity</Group>
            <Capability Min="0" Max="9">Off</Capability><Capability Min="10" Max="255">Output</Capability></Channel>
        <Channel Name="Red" Preset="IntensityRed"/>
        <Mode Name="Fog and red"><Channel Number="0">Fog</Channel><Channel Number="1">Red</Channel></Mode>
        </FixtureDefinition>"#;
    let mode = fixture_library::parse("fog.qxf", xml.as_bytes())
        .unwrap()
        .modes
        .remove(0);
    let compiled = rig::compile(
        &mode,
        common::at(1),
        common::light(0),
        Universes::ONE,
        common::lights(),
    )
    .unwrap();
    let light = Light {
        intensity: Some(0x8000),
        colour: Some(Rgb {
            red: u16::MAX,
            green: 0,
            blue: 0,
        }),
        ..Light::DARK
    };
    let mut frame = [Levels::ZERO];
    common::shown(&[light], &compiled, &mut frame);
    // fog at its rest, red at half: the brightness is in the colour
    assert_eq!(frame[0].0[..2], [0, 128]);
}

#[test]
fn follows_records_each_modifier_in_its_slot() {
    let lowered = lower(&hand(vec![channel("IntensityDimmer")], &[]), 0, SPACE).unwrap();
    let cases = [
        (Follows::NONE, 0),
        (Follows::MASTER, 1),
        (Follows::BLACKOUT, 2),
        (lowered.channels[0].follows, 3),
    ];
    for (follows, expected) in cases {
        assert_eq!(follows.bits(), expected);
    }
}

#[test]
fn ties_are_latest_wins_by_default() {
    let lowered = lower(&mode(MH6, "Standard"), 0, SPACE).unwrap();
    assert!(lowered.channels.iter().all(|c| c.ties == Ties::Latest));
    assert!(Follows::NONE.has(Follows::NONE));
    assert!(!Follows::NONE.has(Follows::MASTER));
}

#[test]
fn only_a_free_lookalike_makes_an_adjacent_pair_uncertain() {
    let group = |name, byte| declared(None, Some(name), byte);
    let zoom = || channel("BeamZoom");
    let zoom_fine = || fine("BeamZoom");
    let adjacent = |previous, coarse, low| hand(vec![previous, coarse, low], &[]);
    let mut red = group("Intensity", Byte::Coarse);
    red.declared.colour = Some(Function::Red);
    let selector_fine = || {
        ranged(
            fine("GoboWheel"),
            &[Some(Does::Gobo {
                picture: None,
                shakes: false,
            })],
        )
    };
    let mut claimed = group("Beam", Byte::Fine);
    claimed.declared.acts_on = Some(1);
    let mut selector = group("Gobo", Byte::Coarse);
    selector.ranges.push(range(
        0,
        255,
        "Gobo",
        Some(Does::Gobo {
            picture: None,
            shakes: false,
        }),
    ));
    type Case<'a> = (&'a str, Mode, &'a [(u32, u32)]);
    let cases: &[Case<'_>] = &[
        (
            "two lookalikes before a single fine",
            adjacent(ranged(zoom(), &[None]), zoom(), group("Beam", Byte::Fine)),
            &[(1, 2)],
        ),
        (
            "a coarse in another head cannot start a block",
            hand(
                vec![
                    zoom(),
                    zoom(),
                    group("Beam", Byte::Fine),
                    group("Beam", Byte::Fine),
                ],
                &[&[0]],
            ),
            &[(1, 2)],
        ),
        (
            "a claimed coarse cannot start a block",
            hand(
                vec![
                    claimed,
                    zoom(),
                    zoom(),
                    group("Beam", Byte::Fine),
                    group("Beam", Byte::Fine),
                ],
                &[],
            ),
            &[(1, 0), (2, 3)],
        ),
        (
            "a pure selector cannot start a block for an index fine",
            hand(
                vec![
                    selector,
                    group("Gobo", Byte::Coarse),
                    fine("GoboIndex"),
                    group("Gobo", Byte::Fine),
                ],
                &[],
            ),
            &[(1, 2)],
        ),
        (
            "opposite directions match the fine but distinguish the coarses",
            adjacent(
                channel("BeamZoomSmallBig"),
                channel("BeamZoomBigSmall"),
                zoom_fine(),
            ),
            &[(1, 2)],
        ),
        (
            "a different explicit group distinguishes the coarses",
            adjacent(
                declared(Some("BeamZoom"), Some("Effect"), Byte::Coarse),
                zoom(),
                group("Beam", Byte::Fine),
            ),
            &[(1, 2)],
        ),
        (
            "a different colour distinguishes the coarses",
            adjacent(
                red,
                group("Intensity", Byte::Coarse),
                group("Intensity", Byte::Fine),
            ),
            &[(1, 2)],
        ),
        (
            "a different range kind distinguishes the coarses",
            adjacent(
                ranged(zoom(), &[Some(Does::Closed)]),
                ranged(zoom(), &[Some(Does::Open)]),
                zoom_fine(),
            ),
            &[(1, 2)],
        ),
        (
            "only the second fine has an earlier Zoom",
            hand(vec![zoom_fine(), zoom(), zoom_fine(), zoom()], &[]),
            &[(1, 2)],
        ),
        (
            "a free adjacent index blocks a distant selector despite the wheel conflict",
            hand(
                vec![channel("GoboWheel"), channel("GoboIndex"), selector_fine()],
                &[],
            ),
            &[],
        ),
        (
            "an already paired adjacent index leaves the unique selector free to join",
            hand(
                vec![
                    fine("GoboIndex"),
                    channel("GoboIndex"),
                    selector_fine(),
                    channel("GoboWheel"),
                ],
                &[],
            ),
            &[(1, 0), (3, 2)],
        ),
    ];
    for &(name, ref mode, expected) in cases {
        let result = lower(mode, 0, SPACE).unwrap();
        let pairs: Vec<_> = result.pairs.iter().map(|p| (p.coarse, p.fine)).collect();
        assert_eq!(pairs, expected, "{name}");
    }
}

/// A named section's dimmer carries only its emitters. Its fine byte has the same owner.
#[test]
fn named_beams_constrain_pairs_and_dimmer_followers() {
    let xml = br#"<FixtureDefinition><Manufacturer>Example</Manufacturer><Model>M</Model><Type>Moving Head</Type>
        <Channel Name="Pan" Preset="PositionPan"/>
        <Channel Name="East: Level" Preset="IntensityDimmer"/>
        <Channel Name="East: Gate"><Group Byte="0">Shutter</Group></Channel>
        <Channel Name="West: Level" Preset="IntensityDimmer"/>
        <Channel Name="West: Gate"><Group Byte="0">Shutter</Group></Channel>
        <Channel Name="Red" Preset="IntensityRed"/>
        <Channel Name="West: Level fine" Preset="IntensityDimmerFine"/>
        <Mode Name="Mode">
          <Channel Number="0">Pan</Channel><Channel Number="1">East: Level</Channel>
          <Channel Number="2">East: Gate</Channel><Channel Number="3">West: Level</Channel>
          <Channel Number="4">West: Gate</Channel><Channel Number="5">Red</Channel>
          <Channel Number="6">West: Level fine</Channel>
        </Mode></FixtureDefinition>"#;
    let mode = fixture_library::parse("named.qxf", xml)
        .unwrap()
        .modes
        .remove(0);
    let lowered = lower(&mode, 0, SPACE).unwrap();
    assert_eq!(lowered.pairs, [rig::channels::Pair { coarse: 3, fine: 6 }]);
    let both = Follows::MASTER.with(Follows::BLACKOUT);
    assert_eq!(
        lowered.channels[6].follows, both,
        "the paired fine follows its West dimmer"
    );
    assert_eq!(
        lowered.channels[5].follows,
        Follows::NONE,
        "the West dimmer carries its emitter"
    );
}
