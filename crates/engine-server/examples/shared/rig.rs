//! The benchmark rig: each workload's strips, groups and cue stacks, as `send_to_frame` sets them
//! up.

use engine::{Begun, Sender};
use engine_core::{
    ChannelNumbers, Color, Command, Member, MemberList, Members, PriorityLevel, Rgb, Target, Text,
    TimeUnit, When,
};
use engine_core::{Pixels, Real};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Workload {
    Show,
    Biggest,
    Burst,
    /// The show's rig patched and its outputs sending, nothing playing.
    Idle,
}

impl Workload {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Show => "show",
            Self::Biggest => "biggest",
            Self::Burst => "burst",
            Self::Idle => "idle",
        }
    }

    /// Whether its cue stacks play. The idle rig plays nothing and gets no group edits.
    pub(crate) fn plays(self) -> bool {
        !matches!(self, Self::Idle)
    }

    /// The normal show runs on 10,000 pixels. In the biggest show all 10,922 whole
    /// RGB pixels fit, and the three target sizes jointly fill the room of the plays: the
    /// work limit less the reserve of the programmer.
    pub(crate) fn strips(self) -> (u16, u16, u16) {
        match self {
            Self::Show | Self::Idle => (1024, 256, 10_000 - 1024 - 256),
            Self::Biggest | Self::Burst => (200, 7654, 10_922 - 200 - 7654),
        }
    }

    /// The chases in beats beside the background and the chase in seconds.
    pub(crate) fn beats(self) -> usize {
        match self {
            Self::Show => 1,
            Self::Biggest | Self::Burst => engine_core::PLAYS - 2,
            Self::Idle => 0,
        }
    }
}

const BACKGROUND: Rgb = Rgb {
    red: 12000,
    green: 16000,
    blue: 32000,
};
pub(crate) const RED: Rgb = Rgb {
    red: u16::MAX,
    ..Rgb::BLACK
};
const BLUE: Rgb = Rgb {
    blue: u16::MAX,
    ..Rgb::BLACK
};
const ALL: &str = "All strips";
const BEATS: &str = "Beat strips";
/// The palette of the first cue of each chase in beats.
const PULSE: &str = "Pulse";

fn text(value: &str) -> Text {
    Text::new(value).expect("short benchmark names")
}

fn group(name: &str, members: &[Member]) -> Command {
    Command::SetGroup {
        name: text(name),
        members: MemberList::Fits(Members::new(members).expect("small benchmark group")),
    }
}

/// Gives the palette of the chases in beats another colour. The first cue of each of them refers
/// to it, so the one edit replaces the plan of each.
pub(crate) fn pulse(blue: bool) -> Command {
    let Rgb { red, green, blue } = if blue { BLUE } else { RED };
    Command::SetColourPalette {
        name: text(PULSE),
        red,
        green,
        blue,
    }
}

pub(crate) fn colour(target: Target, rgb: Rgb) -> Command {
    Command::SetColour {
        target,
        red: rgb.red,
        green: rgb.green,
        blue: rgb.blue,
    }
}

pub(crate) fn send(sender: &mut Sender, command: Command) -> Result<(), String> {
    sender
        .send(command)
        .map_err(|r| format!("{command:?}: {r:?}"))
}

/// Begins `command` once the tick applied everything sent before it: a held value of the
/// programmer, a grab that Record let go and a play that ended keep their work until then.
fn begin(sender: &mut Sender, command: Command) -> Result<Begun, String> {
    sender
        .wait_applied()
        .map_err(|r| format!("{command:?}: {r}"))?;
    sender
        .begin(command, &[])
        .map_err(|r| format!("{command:?}: {r:?}"))
}

/// Holds `rgb`, and `intensity` when given, on `target` in the programmer and records them
/// as a cue: the next free cue stack. Ends the play that Record starts.
fn cue(
    sender: &mut Sender,
    target: Target,
    rgb: Rgb,
    intensity: Option<u16>,
) -> Result<(), String> {
    if let Some(intensity) = intensity {
        send(sender, Command::SetIntensity { target, intensity })?;
    }
    record(sender, colour(target, rgb))
}

/// Records what the programmer holds after `value` as a cue: the next free cue stack. Ends the play
/// that Record starts.
fn record(sender: &mut Sender, value: Command) -> Result<(), String> {
    send(sender, value)?;
    let Begun::Started { play } = begin(sender, Command::Record)? else {
        return Err("Record started no play".into());
    };
    send(sender, Command::ReleaseHold { play })
}

/// Gives the 2 cues of `stack` a Fade in of `count` seconds or beats, and no Hold.
fn fade_over(sender: &mut Sender, stack: u16, count: u16) -> Result<(), String> {
    let fade = Real::of(u16::MAX, count).ok_or("a Fade in")?;
    for cue in [1, 2] {
        let seconds = fade;
        send(
            sender,
            Command::SetFadeIn {
                stack,
                cue,
                seconds,
            },
        )?;
        let seconds = Real::default();
        send(
            sender,
            Command::SetHold {
                stack,
                cue,
                seconds,
            },
        )?;
    }
    Ok(())
}

/// Attach the streaming outputs before calling this, so all spanning strips can be admitted.
pub(crate) fn prepare(sender: &mut Sender, workload: Workload) -> Result<(), String> {
    prepare_strips(sender, workload, workload.strips())
}

pub(crate) fn prepare_strips(
    sender: &mut Sender,
    workload: Workload,
    (beats, chase, background): (u16, u16, u16),
) -> Result<(), String> {
    let mut channels: u16 = 0;
    for count in [beats / 2, beats - beats / 2, chase, background] {
        send(
            sender,
            Command::PatchStrip {
                name: text("RGB strip"),
                pixels: Pixels::try_from(count)?,
                color: Color::Rgb,
                at: ChannelNumbers {
                    universe: channels / 512 + 1,
                    address: channels % 512 + 1,
                },
            },
        )?;
        channels += count * 3;
    }
    let all = Target::Group { group: text(ALL) };
    send(
        sender,
        group(
            ALL,
            &[1, 2, 3, 4].map(|fixture| Member::Fixture { fixture }),
        ),
    )?;
    let strips = [1, 2].map(|fixture| Member::Fixture { fixture });
    send(sender, group(BEATS, &strips))?;
    send(sender, pulse(false))?;
    // 1 the background, 2 green and then amber: each cue fades in for a second
    let target = Target::Fixture { fixture: 3 };
    cue(sender, all, BACKGROUND, Some(u16::MAX))?;
    cue(
        sender,
        target,
        Rgb {
            green: u16::MAX,
            ..Rgb::BLACK
        },
        None,
    )?;
    send(
        sender,
        colour(
            target,
            Rgb {
                red: u16::MAX,
                green: 32768,
                blue: 0,
            },
        ),
    )?;
    send(sender, Command::RecordCue { stack: 2 })?;
    fade_over(sender, 2, 1)?;
    let strips = Target::Group { group: text(BEATS) };
    let roots = 3..3 + workload.beats() as u16;
    for stack in roots.clone() {
        let pulse = Command::ApplyPalette {
            target: strips,
            palette: text(PULSE),
            fade: Real::default(),
        };
        record(sender, pulse)?;
        send(sender, colour(strips, BACKGROUND))?;
        begin(sender, Command::RecordCue { stack })?;
        let unit = TimeUnit::Beats;
        send(sender, Command::SetTimeUnit { stack, unit })?;
        fade_over(sender, stack, stack - 1)?;
    }
    // Measure what the compiler actually reserved, including an event sample.
    // Start the background before the other Low roots, so their colour wins.
    let mut visits = 0;
    let roots = [(1, PriorityLevel::Low), (2, PriorityLevel::Normal)]
        .into_iter()
        .chain(roots.map(|stack| (stack, PriorityLevel::Low)))
        .filter(|_| workload.plays());
    for (stack, priority) in roots {
        send(sender, Command::SetPriorityLevel { stack, priority })?;
        visits += 2 * sender
            .show()
            .plan(stack)
            .map_err(|r| format!("{r:?}"))?
            .work();
        begin(
            sender,
            Command::StartStack {
                stack,
                when: When::Now,
                at_once: false,
                level: u8::MAX,
            },
        )?;
    }
    if matches!(workload, Workload::Biggest | Workload::Burst) {
        // Prove that the roots are at the admitted edge before measuring it: they fill the
        // room of the plays, and the reserve of the programmer stays free.
        check_worst(visits, usize::from(beats + chase + background))?;
    }
    eprintln!(
        "{} RGB pixels, {} roots ({} chases in beats on {beats} pixels, chase on {chase}, background), {visits} reserved visits",
        channels / 3,
        if workload.plays() {
            workload.beats() + 2
        } else {
            0
        },
        workload.beats()
    );
    Ok(())
}

/// The roots book `visits`: all the room of the plays on a rig of `lights`.
pub(crate) fn check_worst(visits: usize, lights: usize) -> Result<(), String> {
    let room = engine::play_room(lights);
    if visits != room {
        return Err(format!(
            "expected the room of the plays, {room} visits, booked {visits}"
        ));
    }
    Ok(())
}
