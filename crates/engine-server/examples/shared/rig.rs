//! The benchmark rig: each workload's strips, groups and looks, as `send_to_frame` and
//! `delay_agreement` set them up.

use engine::{
    Begun, ChannelNumbers, Color, Command, Member, MemberList, Members, Palette, Pattern,
    PriorityLevel, Refusal, Rgb, Sender, Swatches, Target, Text, Use, WaveTarget, When,
};
use engine_core::{Pixels, Real};
use std::thread;
use std::time::Duration;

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

    /// Whether its looks play. The idle rig plays nothing and gets no group edits.
    pub(crate) fn plays(self) -> bool {
        !matches!(self, Self::Idle)
    }

    /// The normal show runs on 10,000 pixels. In the biggest show all 10,922 whole
    /// RGB pixels fit, and the three target sizes jointly fill the visit budget.
    pub(crate) fn strips(self) -> (u16, u16, u16) {
        match self {
            Self::Show | Self::Idle => (1024, 256, 10_000 - 1024 - 256),
            Self::Biggest | Self::Burst => (77, 3366, 10_922 - 77 - 3366),
        }
    }

    pub(crate) fn waves(self) -> usize {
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
const WAVE: &str = "Wave strips";

fn text(value: &str) -> Text {
    Text::new(value).expect("short benchmark names")
}

fn group(name: &str, members: &[Member]) -> Command {
    Command::SetGroup {
        name: text(name),
        members: MemberList::Fits(Members::new(members).expect("small benchmark group")),
    }
}

pub(crate) fn wave_group(reverse: bool) -> Command {
    let order = if reverse { [2, 1] } else { [1, 2] };
    group(WAVE, &order.map(|fixture| Member::Fixture { fixture }))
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

/// How often [`begin`] tries a command, and how long it waits for the tick between tries.
const TRIES: usize = 100;
const TICK: Duration = Duration::from_millis(10);

/// Begins `command`. While it is refused with `WorkLimit`, waits for the tick and begins it
/// again: a grab that Record let go and a play that ended keep their work until the tick
/// applies them. Record can take seconds in a debug build, so the tries are counted.
fn begin(sender: &mut Sender, command: Command) -> Result<Begun, String> {
    let mut tries = 1;
    loop {
        match sender.begin(command, &[]) {
            Err(Refusal::WorkLimit) if tries < TRIES => {
                tries += 1;
                thread::sleep(TICK);
            }
            begun => return begun.map_err(|r| format!("{command:?}: {r:?}")),
        }
    }
}

/// Holds `rgb`, and `intensity` when given, on `target` in the programmer and records them
/// as a cue: the next free look. Ends the play that Record starts.
fn cue(
    sender: &mut Sender,
    target: Target,
    rgb: Rgb,
    intensity: Option<u16>,
) -> Result<(), String> {
    if let Some(intensity) = intensity {
        send(sender, Command::SetIntensity { target, intensity })?;
    }
    send(sender, colour(target, rgb))?;
    let Begun::Started { play } = begin(sender, Command::Record)? else {
        return Err("Record started no play".into());
    };
    send(sender, Command::ReleaseHold { play })
}

/// Attach the streaming outputs before calling this, so all spanning strips can be admitted.
pub(crate) fn prepare(sender: &mut Sender, workload: Workload) -> Result<(), String> {
    prepare_strips(sender, workload, workload.strips())
}

pub(crate) fn prepare_strips(
    sender: &mut Sender,
    workload: Workload,
    (wave, chase, background): (u16, u16, u16),
) -> Result<(), String> {
    let mut channels: u16 = 0;
    for count in [wave / 2, wave - wave / 2, chase, background] {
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
    send(sender, wave_group(false))?;
    let probe = "two lights";
    if matches!(workload, Workload::Biggest | Workload::Burst) {
        send(
            sender,
            group(
                probe,
                &[Member::Light { light: 1 }, Member::Light { light: 2 }],
            ),
        )?;
    }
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
    send(sender, Command::RecordCue { look: 2 })?;
    let second = Real::of(u16::MAX, 1).ok_or("one second")?;
    for cue in [1, 2] {
        send(
            sender,
            Command::SetFadeIn {
                look: 2,
                cue,
                seconds: second,
            },
        )?;
        send(
            sender,
            Command::SetHold {
                look: 2,
                cue,
                seconds: Real::default(),
            },
        )?;
    }
    let palette = Palette::Inline(Swatches::new(&[RED, BLUE]).ok_or("palette length")?);
    let waves = workload.waves() as u16;
    for n in 0..waves {
        send(
            sender,
            Command::PutPattern {
                look: 3 + n,
                name: text("Wave"),
                pattern: Pattern::Wave {
                    target: WaveTarget::Group { group: text(WAVE) },
                    period: engine_core::Period::new(if n == 0 { 4 } else { n as u8 + 1 })
                        .ok_or("a period of 1 to 32 beats")?,
                    palette,
                },
            },
        )?;
    }
    // Measure what the compiler actually reserved, including an event sample.
    // Start the background before the other Low roots, so their colour wins.
    let mut visits = 0;
    let roots = [(1, PriorityLevel::Low, 0), (2, PriorityLevel::Normal, 0)]
        .into_iter()
        .chain((3..3 + waves).map(|look| (look, PriorityLevel::Low, 100)))
        .filter(|_| workload.plays());
    for (look, priority, spread) in roots {
        send(sender, Command::SetPriorityLevel { look, priority })?;
        visits += 2 * sender
            .looks()
            .plan(look)
            .map_err(|r| format!("{r:?}"))?
            .work();
        begin(
            sender,
            Command::StartLook {
                look,
                when: When::Now,
                usage: Use {
                    spread: engine_core::Percent::new(spread).ok_or("a spread of 0 to 100")?,
                    ..Use::default()
                },
                at_once: false,
                level: u8::MAX,
            },
        )?;
    }
    if matches!(workload, Workload::Biggest | Workload::Burst) {
        // With all variable visits booked, the desk guarantees a one-light grab.
        // Prove this is the admitted edge before measuring it.
        let refused = sender.send(colour(Target::Group { group: text(probe) }, RED));
        check_worst(visits, refused)?;
    }
    eprintln!(
        "{} RGB pixels, {} roots ({waves} Waves on {wave} pixels, chase on {chase}, background), {visits} reserved visits",
        channels / 3,
        if workload.plays() { waves + 2 } else { 0 }
    );
    Ok(())
}

pub(crate) fn check_worst(visits: usize, probe: Result<(), engine::Unsent>) -> Result<(), String> {
    if visits != 65_536 || probe != Err(engine::Unsent::Refused(Refusal::WorkLimit)) {
        return Err(format!(
            "expected a full work budget, booked {visits} and two-light grab gave {probe:?}"
        ));
    }
    Ok(())
}
