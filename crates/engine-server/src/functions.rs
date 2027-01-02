//! What each [`ButtonFunction`] does, for a button of a page, a control of a MIDI controller and a window:
//! 1 list for all of them.

use crate::controller::Place;
use crate::{Api, Picture, press, record_live, transport};
use engine::{Arrived, Hand, Sender};
use engine_core::{ButtonFunction, Command, Press, Real, Refusal, Text};
use midi::Shows;
use std::sync::Arc;
use wire::{FunctionColour, FunctionNow, FunctionState, Reply, Select};

/// What a function does at this moment.
#[expect(
    clippy::large_enum_variant,
    reason = "there is 1 for each press, and it is used at once"
)]
pub(crate) enum Act {
    Command(Command),
    /// The page with this id shows.
    Page(u32),
    Play(bool),
    Perform(bool),
    RecordLive(bool),
    /// Record waits for a cell of a page, or not.
    Record(bool),
    Select(Text),
}

/// What `function` does in `picture` for a hand that sees `place`. It is a calculation.
pub(crate) fn act_of(
    function: ButtonFunction,
    picture: &Picture,
    place: &Place,
) -> Result<Act, Refusal> {
    let state = picture.snapshot.performance();
    let stack = || place.goes_on(picture).ok_or(Refusal::NothingToGo);
    let page_at = |at: Option<usize>| {
        let shown = at.and_then(|at| picture.pages.get(at));
        shown
            .map(|page| Act::Page(page.id))
            .ok_or(Refusal::OutsideGrid)
    };
    let here = usize::from(place.page_of(picture)).checked_sub(1);
    let command = match function {
        ButtonFunction::Go => Command::Go { stack: stack()? },
        ButtonFunction::Back => Command::BackStack { stack: stack()? },
        ButtonFunction::Stop => Command::StopStack { stack: stack()? },
        ButtonFunction::StopAll => Command::StopAll,
        ButtonFunction::ReleaseAll => Command::ReleaseAll,
        // the values stay, because he only does not want to record them
        ButtonFunction::Release if place.records(picture) => return Ok(Act::Record(false)),
        ButtonFunction::Record if !picture.holds_value() => return Err(Refusal::EmptyProgrammer),
        ButtonFunction::Record => return Ok(Act::Record(!place.records(picture))),
        ButtonFunction::Release => Command::Release {
            target: None,
            fade: Real::default(),
        },
        ButtonFunction::NextPage => return page_at(here.map(|at| at + 1)),
        ButtonFunction::PreviousPage => return page_at(here.and_then(|at| at.checked_sub(1))),
        ButtonFunction::Play => return Ok(Act::Play(!state.playhead().runs())),
        ButtonFunction::Perform => return Ok(Act::Perform(!state.performs())),
        ButtonFunction::AutoDj => Command::SetAutoDj {
            on: !picture.auto_dj.shown.on,
        },
        ButtonFunction::Blackout => Command::Blackout {
            on: true,
            press: Press::Toggle,
        },
        ButtonFunction::RecordLive => return Ok(Act::RecordLive(!picture.finds.record_live.on)),
        ButtonFunction::Group { group } => return Ok(Act::Select(group)),
    };
    Ok(Act::Command(command))
}

/// The cue stack that Go works on after `command`: the one that it starts, stops or steps. A Flash gives none,
/// because it ends with its release.
pub(crate) fn aim_of(command: &Command, show: &::show::Show) -> Option<u16> {
    let (stack, press) = if let Command::StartStack { stack, .. }
    | Command::Go { stack }
    | Command::GoToCue { stack, .. }
    | Command::SetFader { stack, .. } = *command
    {
        (stack, None)
    } else if let Command::PressMapping { stack, press } = *command {
        (stack, Some(press))
    } else if let Command::PressButton { stack } = *command {
        (stack, show.first_cell(stack).map(|(_, cell)| cell.press))
    } else if let Command::PressCell { cell, press } = *command {
        let cell = show.cell(cell)?;
        (cell.stack?, press.or(Some(cell.press)))
    } else {
        return None;
    };
    (press != Some(Press::Flash)).then_some(stack)
}

/// The functions that stay on until a later press, each with its colour in the window and on the LEDs.
const SWITCHES: [(ButtonFunction, FunctionColour); 6] = [
    (ButtonFunction::Play, FunctionColour::White),
    (ButtonFunction::RecordLive, FunctionColour::Red),
    (ButtonFunction::Record, FunctionColour::Pink),
    (ButtonFunction::Perform, FunctionColour::Yellow),
    (ButtonFunction::AutoDj, FunctionColour::Yellow),
    (ButtonFunction::Blackout, FunctionColour::White),
];

/// The colour of an LED with `function`: white for one that is not in [`SWITCHES`].
pub(crate) fn led_colour(function: ButtonFunction) -> [u8; 3] {
    let own = SWITCHES.iter().find(|(each, _)| *each == function);
    match own.map_or(FunctionColour::White, |(_, colour)| *colour) {
        FunctionColour::White => [255, 255, 255],
        FunctionColour::Yellow => [255, 255, 0],
        FunctionColour::Red => [255, 0, 0],
        FunctionColour::Pink => [255, 0, 84],
    }
}

/// Whether `function` is on. `None` for one that is not in [`SWITCHES`].
fn state_of(function: ButtonFunction, picture: &Picture, place: &Place) -> Option<FunctionState> {
    let state = picture.snapshot.performance();
    let on = FunctionState::On;
    let (is_on, how) = match function {
        ButtonFunction::Play => (state.playhead().runs(), on),
        ButtonFunction::Perform => (state.performs(), on),
        ButtonFunction::AutoDj => (picture.auto_dj.shown.on, on),
        ButtonFunction::Blackout => (state.blackout, on),
        ButtonFunction::RecordLive => {
            let how = record_live::not_stored(picture).map_or(on, |_| FunctionState::Waits);
            (picture.finds.record_live.on, how)
        }
        ButtonFunction::Record => (place.records(picture), FunctionState::Waits),
        ButtonFunction::Go
        | ButtonFunction::Back
        | ButtonFunction::Stop
        | ButtonFunction::StopAll
        | ButtonFunction::ReleaseAll
        | ButtonFunction::Release
        | ButtonFunction::NextPage
        | ButtonFunction::PreviousPage
        | ButtonFunction::Group { .. } => return None,
    };
    Some(if is_on { how } else { FunctionState::Off })
}

/// The state and the colour of each function that can be on, for the buttons of a window.
pub(crate) fn states(picture: &Picture, place: &Place) -> [FunctionNow; SWITCHES.len()] {
    SWITCHES.map(|(function, colour)| FunctionNow {
        function,
        colour,
        state: state_of(function, picture, place).unwrap_or(FunctionState::Off),
    })
}

/// What the LED of a control with `function` shows. An LED also shows that a function has something to
/// release or to record.
pub(crate) fn shows(function: ButtonFunction, picture: &Picture, place: &Place) -> Shows {
    match state_of(function, picture, place) {
        Some(FunctionState::On) => return Shows::Running,
        Some(FunctionState::Waits) => return Shows::Waiting,
        Some(FunctionState::Off) | None => {}
    }
    let holds = picture.holds_value();
    let mut active = picture.snapshot.performance().active_plays();
    let has_work = if function == ButtonFunction::ReleaseAll {
        holds || active.any(|play| play.stack().is_some())
    } else {
        holds && [ButtonFunction::Release, ButtonFunction::Record].contains(&function)
    };
    if has_work {
        Shows::Running
    } else {
        Shows::Ready
    }
}

/// Does `act`, and gives the number of its command in the engine ([`press`]).
pub(crate) async fn run(
    api: &Arc<Api>,
    act: Act,
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Result<Option<u64>, Refusal> {
    let reply = match act {
        Act::Command(command) => {
            let pressed = press(api, (command, None), hand, show_id, arrived).await;
            return pressed.map_or(Ok(None), |pressed| pressed.map(|(_, sent)| sent));
        }
        Act::Page(id) => {
            api.place.send_modify(|place| place.show_page(id));
            return Ok(None);
        }
        Act::Record(waits) => {
            api.place.send_modify(|place| place.record(waits));
            return Ok(None);
        }
        Act::Select(group) => {
            api.select(Select::Group { group });
            return Ok(None);
        }
        Act::RecordLive(on) => {
            let Some(turned) = api.record_live.turn(on, show_id).await else {
                return Ok(None);
            };
            turned?;
            // through a DJ set, the desk records into the master song
            let picture = Arc::clone(&api.pictures.borrow());
            let state = picture.snapshot.performance();
            let open = state.playhead();
            if !on || !open.linked() || open.runs() || state.performs() {
                return Ok(None);
            }
            Box::pin(run(api, Act::Perform(true), hand, show_id, arrived)).await?;
            return Ok(None);
        }
        Act::Play(true) => transport(Arc::clone(api), show_id, arrived, Sender::play_song).await,
        Act::Play(false) => transport(Arc::clone(api), show_id, arrived, Sender::pause_song).await,
        Act::Perform(on) => {
            let perform = move |sender: &mut Sender| sender.perform_song(on);
            transport(Arc::clone(api), show_id, arrived, perform).await
        }
    };
    if let Reply::Refused { reason } = reply {
        return Err(reason);
    }
    Ok(None)
}

/// The press of a window on a button with `function`.
pub(crate) async fn pressed(
    api: &Arc<Api>,
    function: ButtonFunction,
    hand: Hand,
    show_id: u32,
    arrived: Arrived,
) -> Result<Reply<'static>, Refusal> {
    let picture = Arc::clone(&api.pictures.borrow());
    let act = act_of(function, &picture, &api.place.borrow())?;
    run(api, act, hand, show_id, arrived).await?;
    Ok(Reply::Accepted)
}
