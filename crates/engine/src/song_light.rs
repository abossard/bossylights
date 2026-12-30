//! The colours that a song gives at some of its times, for the waveform of the window. The calculation is
//! beside the engine: nothing else plays, the masters are full, and no script of an FX draws.

use crate::preview::Stage;
use crate::tick::channels;
use cue_stacks::light::{Frame, FxFrame, Live, Plans, ScriptOf, Scripts, Version, light};
use cue_stacks::{FxDrawing, Plan};
use engine_core::{
    ChannelSet, EngineCommand, Levels, PlayId, Priority, PriorityLevel, State, Transport,
    Universes, When, update,
};
use rig::stage::Light;
use std::io;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

/// The light of a song at 1 of its times, each colour as red, green and blue.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SongColours {
    /// The colour that most fixtures have, while at least half of the fixtures give light.
    pub most: Option<[u8; 3]>,
    /// The next colour, or the first one while fewer fixtures give light.
    pub few: Option<[u8; 3]>,
}

/// The play of the show of the song.
const PLAY: PlayId = PlayId {
    slot: 0,
    generation: 1,
};

/// No script draws.
struct NoScripts;

impl Scripts for NoScripts {
    fn ask(&mut self, _: (usize, u64), _: ScriptOf, _: &Arc<FxDrawing>, _: FxFrame) {}
    fn shown(&self, _: usize) -> &[[u8; 3]] {
        &[]
    }
}

/// The colours that the song with the audio hash `song` and the show `plan` gives on `stage` at each of
/// `times`. Blocks until they are calculated.
pub fn song_colours(
    stage: &Stage,
    (song, plan): ([u8; 32], Arc<Plan>),
    universes: Universes,
    times: &[Duration],
) -> io::Result<Vec<SongColours>> {
    let frame = Frame::new(channels()?);
    thread::scope(|scope| {
        let made = thread::Builder::new()
            .name("song light".into())
            // a debug build passes some copies of the state through the stack
            .stack_size(4 * size_of::<State>() + 2 * 1024 * 1024)
            .spawn_scoped(scope, || {
                calculate(stage, (song, plan), universes, (times, frame))
            })?;
        (made.join()).map_err(|_| io::Error::other("the light of the song was not made"))
    })
}

fn calculate(
    stage: &Stage,
    (song, plan): ([u8; 32], Arc<Plan>),
    universes: Universes,
    (times, mut frame): (&[Duration], Frame),
) -> Vec<SongColours> {
    let count = usize::from(universes.count());
    let mut plans = Plans::new(universes);
    let old = std::mem::replace(&mut plans.table, stage.patch.prepare());
    frame.follow(&old, &plans.table);
    if let Some(version) = plans.plays.first_mut() {
        *version = Some(Version {
            play: PLAY,
            sent: 0,
            plan,
        });
    }
    let mut live = Live::new(Priority::RealTime);
    live.state = stage.state.beside();
    let (mut levels, mut holds) = (vec![Levels::ZERO; count], vec![ChannelSet::NONE; count]);
    let start = EngineCommand::Start {
        play: PLAY,
        stack: 0,
        priority: PriorityLevel::Normal,
        when: When::Now,
        at_once: false,
        level: u8::MAX,
    };
    let begins = [
        EngineCommand::Transport(Transport::Open(Some(song))),
        start,
        EngineCommand::FollowPlayhead { play: PLAY, song },
        EngineCommand::Transport(Transport::Show),
    ];
    let mut apply = |live: &mut Live, command| {
        let Live { state, grabs, .. } = live;
        *state = update(*state, &mut levels, &mut holds, grabs, command);
    };
    for command in begins {
        apply(&mut live, command);
    }
    (times.iter())
        .map(|&at| {
            apply(&mut live, EngineCommand::Transport(Transport::Jump(at)));
            let raw: (&[Levels], &[ChannelSet]) = (&[], &[]);
            light(
                &plans,
                &mut live,
                raw,
                (&mut NoScripts, &mut ()),
                &mut frame,
            );
            colours(&stage.patch.lights(frame.channels.values()))
        })
        .collect()
}

/// The colours of `lights`: each fixture has the colour of its brightest head, and 2 fixtures have 1 colour
/// when nobody sees a difference.
fn colours(lights: &[Light]) -> SongColours {
    let with_light = lights.iter().filter(|light| !light.rgb.is_empty()).count();
    let mut groups: Vec<([u8; 3], [u8; 3], usize)> = Vec::new();
    for light in lights.iter().filter(|light| light.percent > Some(0)) {
        let heads = light.rgb.as_chunks::<3>().0;
        let Some(&colour) = heads.iter().max_by_key(|head| head.iter().max()) else {
            continue;
        };
        let full = colour.into_iter().max().unwrap_or(0).max(1);
        let tone = colour.map(|part| {
            let of_full = u16::from(part) * 7 / u16::from(full);
            u8::try_from(of_full).unwrap_or(7)
        });
        match groups.iter_mut().find(|(other, ..)| *other == tone) {
            Some((.., count)) => *count += 1,
            None => groups.push((tone, colour, 1)),
        }
    }
    let lit: usize = groups.iter().map(|(.., count)| count).sum();
    groups.sort_by_key(|(.., count)| std::cmp::Reverse(*count));
    let mut colours = groups.into_iter().map(|(_, colour, _)| colour);
    let most = (lit * 2 >= with_light).then(|| colours.next()).flatten();
    SongColours {
        most,
        few: colours.next(),
    }
}
