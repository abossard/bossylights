//! What played before the engine ended without a normal Stop: Play again starts it (A 213).
//!
//! ```text
//! start: .<show file>.playing --> the Offer --> each picture --> the desk shows Play again
//!        PlayAgain, or a start of a cue stack, ClosePlayAgain, New, Open --> no Offer
//!
//! each picture --> keep: the Offer while there is one, else what plays now
//!                        --> blocking pool: .<show file>.playing, when that or the show file is another
//! Stop --> the file goes
//! StopAndKeep, SIGTERM --> the file stays, as after a fault
//! ```
//!
//! The file is beside the show and not in it: a press changes no show. Neither the tick
//! thread nor the API thread touches the disk for it.

use crate::Picture;
use crate::show::{Active, new_file, saving, write_file};
use cue_stacks::Show;
use engine_core::{LEVELS, Playback, Press};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::ffi::OsString;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tempfile::TempPath;
use tokio::sync::watch;
use wire::SaveFailure;

/// The cue stacks that play, in the order of their starts, and the level of the Grand Master.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Played {
    stacks: Vec<Stack>,
    master: u8,
}

/// One cue stack: its number, the level of its fader, and with cue timing the active cue of
/// each row of Go and Back, counted from 1 as in the picture.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Stack {
    #[serde(rename = "look")]
    number: u16,
    level: u8,
    cues: Vec<u16>,
}

impl Played {
    /// What plays in `picture`, `None` when nothing does. A stack in its Fade out was stopped, a
    /// Flash button plays only while a hand holds it, and the show of a song is no cue stack.
    fn now(picture: &Picture) -> Option<Self> {
        let flashes: BTreeSet<_> = (picture.buttons.iter())
            .filter(|button| button.playback == Playback::Button && button.press == Press::Flash)
            .map(|button| button.stack)
            .collect();
        let mut plays: Vec<_> = (picture.snapshot.active_plays())
            .filter(|play| play.state.runs())
            .filter_map(|play| Some((play.stack()?, play)))
            .filter(|(number, _)| !flashes.contains(number))
            .collect();
        plays.sort_unstable_by_key(|(_, play)| play.order);
        let stacks: Vec<_> = plays
            .iter()
            .map(|&(number, play)| Stack {
                number,
                level: play.level,
                cues: (play.rows.iter().flatten())
                    .map(|row| row.cue.saturating_add(1))
                    .collect(),
            })
            .collect();
        (!stacks.is_empty()).then_some(Self {
            stacks,
            master: picture.snapshot.performance().master,
        })
    }

    /// What of it the show `show` can play, `None` when it is nothing.
    pub(crate) fn of_show(mut self, show: &Show) -> Option<Self> {
        self.stacks
            .retain(|stack| show.things().stack(stack.number).is_some());
        (!self.stacks.is_empty()).then_some(self)
    }

    /// The cue stacks, in the order of their starts.
    pub(crate) fn stacks(&self) -> Vec<u16> {
        self.stacks.iter().map(|stack| stack.number).collect()
    }

    /// Starts it at the front ([`engine::Sender::play_again`]).
    pub(crate) fn start(&self, sender: &mut engine::Sender) -> Result<(), engine_core::Refusal> {
        let stacks = self.stacks.iter().map(|stack| {
            let mut cues = [0; LEVELS];
            for (row, cue) in cues.iter_mut().zip(&stack.cues) {
                *row = cue.saturating_sub(1);
            }
            (stack.number, stack.level, cues)
        });
        sender.play_again(self.master, stacks)
    }
}

/// What Play again starts, while the desk shows it. It changes only in a turn at the front, so
/// the frame of a press has the press and the Offer after it.
pub(crate) struct Offer(watch::Sender<Option<Arc<Played>>>);

impl Offer {
    pub(crate) fn new(played: Option<Played>) -> Self {
        Self(watch::channel(played.map(Arc::new)).0)
    }

    /// The Offer now. The receiver sees each change.
    pub(crate) fn watch(&self) -> watch::Receiver<Option<Arc<Played>>> {
        self.0.subscribe()
    }

    pub(crate) fn now(&self) -> Option<Arc<Played>> {
        self.0.borrow().clone()
    }

    /// The desk shows Play again no more.
    pub(crate) fn close(&self) {
        self.0.send_if_modified(|offer| offer.take().is_some());
    }
}

/// The file of the show file `show`: `.Show.bossylights.playing`. The dot hides it in the Finder and in
/// the file selector.
fn file_of(show: &Path) -> PathBuf {
    let mut name = OsString::from(".");
    name.push(show.file_name().unwrap_or_default());
    name.push(".playing");
    show.with_file_name(name)
}

/// What the file of `show` holds: `None` when it is not there, or is not a file of [`write`].
pub(crate) fn read(show: &Path) -> Option<Played> {
    serde_json::from_slice(&std::fs::read(file_of(show)).ok()?).ok()
}

/// Gives what the file of `from` holds to that of `to`, the same show with a new name. `new` gets the file
/// that it makes. [`keep`] removes the old one.
pub(crate) fn share(from: &Path, to: &Path, new: &mut Vec<TempPath>) -> Result<(), SaveFailure> {
    let file = file_of(to);
    match std::fs::read(file_of(from)) {
        Err(error) if error.kind() == ErrorKind::NotFound => {
            remove(to);
            Ok(())
        }
        Err(_) => Err(SaveFailure::CannotWrite),
        Ok(text) => {
            write_file(&file, text, false)?;
            new.push(new_file(&file)?);
            Ok(())
        }
    }
}

/// Nothing plays in `show`: its file goes.
pub(crate) fn remove(show: &Path) {
    let file = file_of(show);
    if let Err(error) = std::fs::remove_file(&file)
        && error.kind() != ErrorKind::NotFound
    {
        eprintln!(
            "bossylights-engine: cannot remove {}: {error}",
            file.display()
        );
    }
}

/// Writes the file whole or not at all. It asks for no flush of the disk: a fader changes the
/// file many times in a second, and what the system has not yet written stays after a crash of
/// the engine. Only a power cut can take the last changes.
fn write(show: &Path, played: &Played) {
    let file = file_of(show);
    let new = saving(&file);
    let written = serde_json::to_vec(played)
        .map_err(io::Error::from)
        .and_then(|text| std::fs::write(&new, text))
        .and_then(|()| std::fs::rename(&new, &file));
    if let Err(error) = written {
        eprintln!(
            "bossylights-engine: cannot write {}: {error}",
            file.display()
        );
    }
}

/// Keeps the file of the active show file as [`Played::now`] says, and as the Offer while there
/// is one: so a second end before a press leaves the same Offer. `played` is what the file holds
/// at the start. The only writer of the file until `stopped`: then it gives the show file whose
/// file it wrote last.
pub(crate) async fn keep(
    mut active: watch::Receiver<Option<Active>>,
    mut pictures: watch::Receiver<Arc<Picture>>,
    mut stopped: watch::Receiver<bool>,
    played: Option<Played>,
) -> Option<Arc<Path>> {
    let mut last =
        (active.borrow().as_ref()).map(|(_, show)| (Arc::clone(show), played.map(Arc::new)));
    loop {
        let now = active.borrow_and_update().clone();
        let picture = Arc::clone(&pictures.borrow_and_update());
        // After New or Open the picture and the file are of one show only once both changed.
        if let Some((_, show)) = now.filter(|(id, _)| *id == picture.show_id) {
            let played = (picture.offer().cloned()).or_else(|| Played::now(&picture).map(Arc::new));
            let next = Some((show, played));
            if next != last {
                let before = std::mem::replace(&mut last, next.clone());
                let _ = tokio::task::spawn_blocking(move || {
                    let Some((show, played)) = next else { return };
                    // First, because 2 names that differ only in the case of a letter can be 1 file.
                    if let Some((before, _)) = before
                        && before != show
                    {
                        remove(&before);
                    }
                    match &played {
                        Some(played) => write(&show, played),
                        None => remove(&show),
                    }
                })
                .await;
            }
        }
        tokio::select! {
            biased;
            _ = stopped.wait_for(|stop| *stop) => break,
            changed = active.changed() => if changed.is_err() { break },
            changed = pictures.changed() => if changed.is_err() { break },
        }
    }
    last.map(|(show, _)| show)
}
