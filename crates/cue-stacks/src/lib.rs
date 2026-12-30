//! The saved cue stack graph, its immutable playback plans, the button of each cue stack in
//! Execute, the controls in the other cells of Execute, the settings of each cue stack and
//! the layouts that the operator stored. Edits compile off the tick thread. A new
//! revision shares every plan outside the edited cue stack's parent chain.

#![cfg_attr(not(any(test, feature = "ts")), no_std)] // the TypeScript types may use std
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

extern crate alloc;

mod colour;
mod compile;
mod fx;
mod holds;
mod layers;
pub mod light;
mod line;
mod over;
mod pages;
mod phase_map;
pub mod preview;
mod replay;
mod screens;
mod song_show;
mod take;
mod take_edit;
mod trail;

use alloc::boxed::Box;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec;
use alloc::vec::Vec;
use core::time::Duration;
use engine_core::room::{Apart, PlaceAct, RoomEdit, StripAct};
use engine_core::{
    BeatOffset, Bpm, BpmRange, Button, CellControl, ChaseOrder, ControlSet, Cue, CuePhase,
    ExecuteControl, ExecutePage, Fixtures, GridCell, HeldPress, HoldName, Level, LightRun, Mapping,
    MappingAction, MappingChange, Member, MixRules, NameChange, PageSize, PhaseLabel, Playback,
    Press, Property, Real, Refusal, ReportPeriod, Rgb, SavedCue, StackColour, StackTiming,
    StoredLayout, TempoSource, Text, When,
};
use rig::Patch;
use rig::room::Venue;
use show::{Edit, Fields, Id, New, Ref, Stack};

use compile::StackSource;
pub use compile::{Gives, PLAN_BYTES, Placed, Plan, WORK_LIMIT, play_work};
pub use fx::{FxDrawing, FxStart, LeafFx};
pub use layers::{Layers, Pictures, Preview};
pub use line::{Line, Values};
use pages::Pages;
pub use phase_map::{CorrectedPhase, Correction, PhaseMap, SongMaps};
pub use screens::{Screen, ScreenBefore, Screens, ScreensChanged};
pub use song_show::{DraftPhase, Own, PhaseStacks, SongShow, SongStacks, Sounding, phase_numbers};
pub use take::{Action, Deed, Did, Pass, Start, Take, TakeTime, Thing};
pub use trail::{Pressed, Rows};

/// One cue of the show of a song (SONG-PLAY-RUN, A 168, SONG-SHOW-CUES). The cue holds its own
/// values or refers to a cue stack.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SongCue {
    /// Its song time in ms from the start of the song. A cue of a phase plays at its place in the
    /// phase, and at this time when it is pinned or the phase is not there.
    pub time: u32,
    /// How long it plays, in ms: `None` for a cue of an old file.
    pub length: Option<u32>,
    /// The phase that it belongs to.
    pub phase: Option<CuePhase>,
    /// The Fade in of its cue stack in this song: `None` when the cue stack fades in as with its
    /// button. A cue with its own values has its Fade in itself.
    pub fade_in: Option<Real>,
    /// It keeps its time when its phase moves.
    pub pinned: bool,
    pub cue: Cue,
}

/// Definitions and plans belong to one revision. The sender can start any cue stack by
/// sharing its precompiled plan, even while another revision is being prepared.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Show {
    /// The cue stacks and their cues.
    things: Arc<show::Show>,
    /// The plan of each cue stack.
    plans: BTreeMap<u16, Arc<Plan>>,
    rules: MixRules,
    /// The button of each cue stack in Execute, by cue stack.
    buttons: BTreeMap<u16, Button>,
    /// The controls in the cells of Execute that are not a cue stack, in the order of
    /// putting (A 138). Each group master has one at most.
    controls: Vec<ExecuteControl>,
    /// The pages of Execute, each with its size and its name.
    pages: Pages,
    /// The Fade out of each new cue stack, in seconds (M21). Its first value is 0 s.
    default_fade_out: Real,
    /// The internal tempo that the operator set: the show file keeps it.
    tempo: Bpm,
    /// The source of the tempo that the operator selected: the show file keeps it.
    tempo_source: TempoSource,
    /// The Beat offset of the source Audio that the operator set: the show file keeps it.
    beat_offset: BeatOffset,
    /// The switch Start on audio beats that the operator set: the show file keeps it.
    start_on_audio: bool,
    /// The BPM range of the source Audio that the operator selected: the show file keeps it.
    bpm_range: BpmRange,
    /// The name of the audio input that the operator selected, `None` for no input: the show
    /// file keeps it.
    audio_input: Option<Text>,
    /// The time between two reports of a deck of VirtualDJ: the show file keeps it.
    vdj_report_period: ReportPeriod,
    /// The layouts that the operator stored, in the order of storing (A 72).
    layouts: Vec<StoredLayout>,
    screens: Arc<Screens>,
    /// The room of the Visualizer with the place of each fixture (VISUALIZER-ROOM). The free space
    /// for rows is [`Self::room`].
    venue: Arc<Venue>,
    /// What the operator gave the controls of the MIDI controllers with Learn (Q37).
    mappings: Vec<Mapping>,
    /// The cue stacks and the hit of each phase label in the show file (SONG-SHOW).
    phases: BTreeMap<PhaseLabel, PhaseStacks>,
    /// What the show has for each song, by the audio hash of the song (SONG-PLAY-RUN, A 168,
    /// SONG-SHOW). A change of the tags of a song keeps it.
    song_shows: BTreeMap<[u8; 32], Arc<SongShow>>,
    /// The takes of the songs, by their numbers (RECORD-LIVE).
    takes: BTreeMap<u16, Arc<Take>>,
    /// The plan of each hold of the programmer in the takes that the songs play.
    take_plans: BTreeMap<HoldKey, Arc<Plan>>,
    /// The plan of the cues of each song that has cues, by the audio hash of the song.
    /// The plans of the cues of each song: with `None` the chain of the cues of an old file, and
    /// with `Some(n)` the cue `n` of [`SongShow::own_values`].
    song_plans: BTreeMap<([u8; 32], Option<usize>), Arc<Plan>>,
    /// The plan of each cue stack that is a hit: one pass from Cue 1 to its last cue.
    hit_plans: BTreeMap<u16, Arc<Plan>>,
}

/// What a take holds in the programmer at one time: one property of some lights. The intensities come
/// first, because a colour reads the intensity of its light.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct HoldKey {
    take: u16,
    name: HoldName,
    until: Duration,
    /// The names of the holds that had its lights before a split, with these values.
    split_from: Vec<HoldName>,
    /// The thing whose values it has from each song time in ms on, by its place in the take.
    of: Vec<(u32, u16)>,
    /// Its layer in the take at its start.
    layer: take::PassLayer,
    /// The holds of the parts of its colour whose values it has, each from this time on.
    parts: Vec<(Duration, HoldName)>,
    /// The plan of the colour without the values of its parts ([`holds::Hold::plan_alone`]).
    alone: bool,
}

/// The plan `plan` for `key`. A plan that stays the same keeps its place, so a play of it keeps
/// its plan.
fn keep_plan<K: Ord>(plans: &mut BTreeMap<K, Arc<Plan>>, key: K, plan: Plan) {
    if plans.get(&key).is_none_or(|prior| **prior != plan) {
        plans.insert(key, Arc::new(plan));
    }
}

/// The bytes of the plans in `before` that `after` does not share.
fn replaced<K: Ord>(before: &BTreeMap<K, Arc<Plan>>, after: &BTreeMap<K, Arc<Plan>>) -> usize {
    (before.iter())
        .filter(|(key, old)| after.get(key).is_none_or(|new| !Arc::ptr_eq(old, new)))
        .map(|(_, old)| old.bytes())
        .sum()
}

impl Show {
    pub fn new() -> Self {
        Self::default()
    }

    pub const fn rules(&self) -> MixRules {
        self.rules
    }

    pub fn with_rules(&self, rules: MixRules) -> Self {
        Self {
            rules,
            ..self.clone()
        }
    }

    pub fn all(&self) -> Vec<SavedCue> {
        self.rows().collect()
    }

    /// The FX with a script that a press can start, at most `most`: those of the first cue of each
    /// cue stack, then those of the other cues. A cue of a song is not in them, because only its song
    /// starts it.
    pub fn fx_starts(&self, most: usize) -> Box<[FxStart]> {
        [true, false]
            .into_iter()
            .flat_map(|first| {
                self.plans
                    .values()
                    .flat_map(move |plan| plan.fx_starts(first))
            })
            .filter_map(|fx| {
                Some(FxStart {
                    item: fx.item,
                    drawing: Arc::clone(fx.drawing()?),
                })
            })
            .take(most)
            .collect()
    }

    /// The old form of each cue, for the picture: those of 1 cue stack side by side, Cue 1 first.
    pub fn rows(&self) -> impl Iterator<Item = SavedCue> {
        self.things.stacks().flat_map(|(stack, of)| {
            self.things.cues(stack).map(move |(_, cue)| SavedCue {
                stack,
                name: of.name,
                cue: cue.saved(),
            })
        })
    }

    /// The number of each cue stack.
    pub fn numbers(&self) -> impl Iterator<Item = u16> {
        self.things.stacks().map(|(stack, _)| stack)
    }

    /// `NoSuchStack` when the show does not have the cue stack `stack`.
    fn cue_stack(&self, stack: u16) -> Result<&Stack, Refusal> {
        self.things.stack(stack).ok_or(Refusal::NoSuchStack)
    }

    /// The buttons of Execute, by cue stack.
    pub fn buttons(&self) -> impl Iterator<Item = Button> + '_ {
        self.buttons.values().copied()
    }

    /// The button of the cue stack `stack` in Execute.
    pub fn button(&self, stack: u16) -> Option<Button> {
        self.buttons.get(&stack).copied()
    }

    /// The controls in the cells of Execute that are not a cue stack, in the order of
    /// putting (A 138).
    pub fn controls(&self) -> impl Iterator<Item = ExecuteControl> + '_ {
        self.controls.iter().copied()
    }

    /// Each page of Execute with its size and its name, Page 1 first: at least one.
    pub fn execute_pages(&self) -> impl Iterator<Item = ExecutePage> + '_ {
        self.pages.numbered().map(|(_, page)| *page)
    }

    /// Each page of Execute with its id, Page 1 first. A page keeps its id while the show is open,
    /// and a later page has a higher id. The show file has no ids: a show that opens has 1, 2, 3.
    pub fn pages_with_ids(&self) -> impl Iterator<Item = (u32, ExecutePage)> + '_ {
        self.pages.with_ids()
    }

    /// Whether a button or a control fills the cell `cell` of the page `page`.
    fn taken(&self, page: u16, cell: GridCell) -> bool {
        self.buttons.values().any(|button| button.fills(page, cell))
            || self
                .controls
                .iter()
                .any(|control| control.page == page && control.cell == cell)
    }

    /// The first cell that no button and no control fills: its page and the cell. Page by
    /// page, and row by row on a page (A 22).
    pub fn free_cell(&self) -> Option<(u16, GridCell)> {
        (self.pages.numbered())
            .flat_map(|(page, ExecutePage { size, .. })| {
                let PageSize(columns, rows) = *size;
                (1..=rows).flat_map(move |row| {
                    (1..=columns).map(move |column| (page, GridCell(column, row)))
                })
            })
            .find(|&(page, cell)| !self.taken(page, cell))
    }

    /// Put the button of the cue stack `button.stack` on its page and cell, with its size.
    /// The cells that it fills are free.
    pub fn place(&self, button: Button) -> Result<Self, Refusal> {
        self.cue_stack(button.stack)?;
        if !button.on_page(self.pages.size(button.page)?) {
            return Err(Refusal::OutsideGrid);
        }
        if self
            .buttons
            .values()
            .any(|other| other.stack != button.stack && other.overlaps(button))
            || self
                .controls
                .iter()
                .any(|control| button.fills(control.page, control.cell))
        {
            return Err(Refusal::CellTaken);
        }
        let mut next = self.clone();
        next.buttons.insert(button.stack, button);
        Ok(next)
    }

    /// Put `control` on `cell` of `page`, a free cell (A 138). A group master has one cell at
    /// most, so has the Tap of the tempo (A 140), and so have the XY pad and the colour
    /// palettes of a group (A 143, A 145) and the speed of a cue stack (CELL-SPEED): a control
    /// that has a cell leaves it. `NoSuchGroup` when the group of a group master has no group
    /// master in `patch`, or the group of an XY pad or of colour palettes is not in `patch`.
    /// `NoSuchStack` for the speed of a cue stack that is not saved. The refusal of
    /// [`CellControl::limit`] when the other controls of the kind fill its cells.
    pub fn put_control(
        &self,
        page: u16,
        cell: GridCell,
        control: CellControl,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        match control {
            CellControl::GroupMaster { group } => {
                patch.group_master_slot(group.as_str())?;
            }
            CellControl::XyPad { group } | CellControl::ColourPalettes { group } => {
                if !patch
                    .groups()
                    .iter()
                    .any(|each| each.name == group.as_str())
                {
                    return Err(Refusal::NoSuchGroup);
                }
            }
            CellControl::Speed { stack } => {
                self.cue_stack(stack)?;
            }
            CellControl::TapTempo => {}
        }
        if !self.pages.size(page)?.holds(cell) {
            return Err(Refusal::OutsideGrid);
        }
        let mut next = self.clone();
        next.controls.retain(|other| other.control != control);
        if let Some((most, refusal)) = control.limit() {
            let kind = core::mem::discriminant(&control);
            let held = next
                .controls
                .iter()
                .filter(|other| core::mem::discriminant(&other.control) == kind)
                .count();
            if held >= most {
                return Err(refusal);
            }
        }
        if next.taken(page, cell) {
            return Err(Refusal::CellTaken);
        }
        next.controls.push(ExecuteControl {
            page,
            cell,
            control,
        });
        Ok(next)
    }

    /// The show with no control on `cell` of `page` (CELL-REMOVE).
    pub fn without_control(&self, page: u16, cell: GridCell) -> Self {
        let mut next = self.clone();
        next.controls
            .retain(|at| (at.page, at.cell) != (page, cell));
        next
    }

    /// Put the button of the cue stack `stack` on `cell` of `page`. It keeps its size and its
    /// settings: 1 by 1, Hybrid, At once, Button and Now when the cue stack has no button.
    pub fn move_button(&self, stack: u16, page: u16, cell: GridCell) -> Result<Self, Refusal> {
        let button = self.buttons.get(&stack).map_or(
            Button {
                stack,
                page,
                cell,
                columns: 1,
                rows: 1,
                press: Press::Hybrid,
                held: HeldPress::AtOnce,
                playback: Playback::Button,
                start: When::Now,
            },
            |button| Button {
                page,
                cell,
                ..*button
            },
        );
        self.place(button)
    }

    /// Give the button of the cue stack `stack` a size of `columns` by `rows` cells: `None`
    /// keeps the number it has. It keeps its page and its cell.
    pub fn size_button(
        &self,
        stack: u16,
        columns: Option<u16>,
        rows: Option<u16>,
    ) -> Result<Self, Refusal> {
        let button = self.buttons.get(&stack).ok_or(Refusal::NoSuchStack)?;
        self.place(Button {
            columns: columns.unwrap_or(button.columns),
            rows: rows.unwrap_or(button.rows),
            ..*button
        })
    }

    /// Give the page `page` of Execute the size `size` (A 149). The refusal of
    /// [`PageSize::check`] comes first. Then `ControlInLastColumn` or `ControlInLastRow` when
    /// a button or a control on the page fills a cell that the new size takes away: it counts
    /// each cell that a button fills, not only its first cell. `OutsideGrid` when Execute has
    /// no such page.
    pub fn size_page(&self, page: u16, size: PageSize) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.pages.set_size(page, size)?;
        let buttons = self
            .buttons
            .values()
            .filter(|button| button.page == page)
            .map(|button| {
                (
                    button
                        .cell
                        .0
                        .saturating_add(button.columns)
                        .saturating_sub(1),
                    button.cell.1.saturating_add(button.rows).saturating_sub(1),
                )
            });
        let controls = self
            .controls
            .iter()
            .filter(|control| control.page == page)
            .map(|control| (control.cell.0, control.cell.1));
        let (column, row) = buttons
            .chain(controls)
            .fold((0, 0), |(column, row), (last, below)| {
                (column.max(last), row.max(below))
            });
        if column > size.0 {
            return Err(Refusal::ControlInLastColumn);
        }
        if row > size.1 {
            return Err(Refusal::ControlInLastRow);
        }
        Ok(next)
    }

    /// Add an empty page after the last page of Execute.
    pub fn add_page(&self) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.pages.add()?;
        Ok(next)
    }

    /// Give the page `page` of Execute the name `name` (PAGE-NAMES). An empty name
    /// and its own number, for example "Page 2", take the name away: the page then shows
    /// its number. `InvalidPageName` when another page has the name, or when it is "Page" and
    /// another number, which a page can show later. `OutsideGrid` when Execute has no such page.
    pub fn name_page(&self, page: u16, name: Text) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.pages.set_name(page, name)?;
        Ok(next)
    }

    /// Remove the page `page` of Execute with the cue stacks and the controls on it
    /// (CELL-REMOVE). The pages after it move up by one with
    /// their size, their name, what is on them and their mappings. `OutsideGrid` when Execute has
    /// no such page, `LastPage` when it is the only one, and `StackInUse` for one of
    /// them that a cue stack of another page plays.
    pub fn remove_page(&self, page: u16, patch: &Patch) -> Result<Self, Refusal> {
        let pages = self.pages.without(page)?;
        let gone: Vec<Edit> = (self.buttons())
            .filter(|button| button.page == page)
            .map(|button| Edit::Remove(Ref::stack(button.stack).into()))
            .collect();
        let (mut next, _) = self.changed(&gone, patch)?;
        next.pages = pages;
        next.controls.retain(|control| control.page != page);
        (next.mappings).retain_mut(|mapping| mapping.action.page().is_none_or(|on| *on != page));
        let mapped = next.mappings.iter_mut();
        let mapped = mapped.filter_map(|mapping| mapping.action.page());
        let places = (next.buttons.values_mut().map(|button| &mut button.page))
            .chain(next.controls.iter_mut().map(|control| &mut control.page))
            .chain(mapped);
        for place in places.filter(|place| **place > page) {
            *place -= 1;
        }
        Ok(next)
    }

    /// Set what a press on the button of the cue stack `stack` does.
    pub fn set_press(&self, stack: u16, press: Press) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.buttons
            .get_mut(&stack)
            .ok_or(Refusal::NoSuchStack)?
            .press = press;
        Ok(next)
    }

    /// Set how a held press on the button of the cue stack `stack` plays it (M23, A 42).
    pub fn set_held(&self, stack: u16, held: HeldPress) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.buttons
            .get_mut(&stack)
            .ok_or(Refusal::NoSuchStack)?
            .held = held;
        Ok(next)
    }

    /// Set when a press on the button of the cue stack `stack` starts it (M10, A 134).
    pub fn set_start(&self, stack: u16, start: When) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.buttons
            .get_mut(&stack)
            .ok_or(Refusal::NoSuchStack)?
            .start = start;
        Ok(next)
    }

    /// Set the control of the cue stack `stack` in Execute: a button or a fader (Q33, A 44).
    pub fn set_playback(&self, stack: u16, playback: Playback) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.buttons
            .get_mut(&stack)
            .ok_or(Refusal::NoSuchStack)?
            .playback = playback;
        Ok(next)
    }

    /// The settings of the cue stack `stack`: those of a new one when it is not in the show.
    pub fn stack(&self, stack: u16) -> Stack {
        (self.things.stack(stack).copied()).unwrap_or_default()
    }

    pub const fn things(&self) -> &Arc<show::Show> {
        &self.things
    }

    /// This show after all of `edits`, and the things that they made. When one is refused, all are. A new
    /// cue stack gets the Default Fade out (M21).
    pub fn changed(&self, edits: &[Edit], patch: &Patch) -> Result<(Self, Vec<Ref>), Refusal> {
        let (things, made) = self.things.after(edits, self.default_fade_out)?;
        Ok((self.with_things(Arc::new(things), patch)?, made))
    }

    /// This show with `things`. A cue stack compiles again when its plan needs a cue or a setting that is
    /// other, and so does each one that refers to it.
    pub fn with_things(&self, things: Arc<show::Show>, patch: &Patch) -> Result<Self, Refusal> {
        let mut next = Self {
            things,
            ..self.clone()
        };
        let gone: Vec<u16> = (self.numbers())
            .filter(|&stack| next.things.stack(stack).is_none())
            .collect();
        if !gone.is_empty() {
            next.let_go(&gone, &self.things);
        }
        // the plan of a hit has the Fade out in each order
        let fades = |stack| self.stack(stack).fade_out != next.stack(stack).fade_out;
        let roots: BTreeSet<u16> = (next.numbers())
            .filter(|&stack| {
                self.needs_other(&next, stack)
                    || self.hit_plans.contains_key(&stack) && fades(stack)
            })
            .collect();
        if !roots.is_empty() {
            let roots = next.with_parents(roots);
            next.recompile(patch, &roots, false)?;
        }
        Ok(next)
    }

    /// Whether the plan of `stack` needs a cue or a setting that is other in `next`. It needs the Fade out
    /// only in the order One time, for the stop after one round (A 52).
    fn needs_other(&self, next: &Self, stack: u16) -> bool {
        let (now, new) = (self.stack(stack), next.stack(stack));
        self.cues_of(stack).ok() != next.cues_of(stack).ok()
            || new.order == ChaseOrder::OneTime && now.fade_out != new.fade_out
    }

    /// Takes the plans and the button of each cue stack of `gone`, the cell of its speed and its mappings
    /// away. It leaves each phase and each song (SONG-SHOW). A take keeps its actions, which do nothing
    /// (RECORD-LIVE), with the name from `was`.
    fn let_go(&mut self, gone: &[u16], was: &show::Show) {
        for &stack in gone {
            self.plans.remove(&stack);
            self.hit_plans.remove(&stack);
            self.buttons.remove(&stack);
            self.unmap(&[
                MappingAction::Stack { stack },
                MappingAction::Level(Level::Stack { stack }),
            ]);
        }
        self.controls.retain(
            |at| !matches!(at.control, CellControl::Speed { stack } if gone.contains(&stack)),
        );
        self.phases.retain(|_, stacks| {
            stacks.remove(gone);
            *stacks != PhaseStacks::default()
        });
        self.song_shows.retain(|_, show| {
            Arc::make_mut(show).remove(gone);
            **show != SongShow::default()
        });
        for take in self.takes.values_mut() {
            if take.stacks().any(|stack| gone.contains(&stack)) {
                Arc::make_mut(take).remove(gone, |stack| Some(was.stack(stack)?.name));
            }
        }
    }

    /// The colour of the cue stack `stack` for its controls (STACK-COLOUR, A 242): the one that
    /// the operator chose, else the first colour of Cue 1 that gives light, else the colour of
    /// the cue stack that Cue 1 refers to. `None` when there is none.
    fn colour(&self, stack: u16, patch: &Patch) -> Option<Rgb> {
        self.stack(stack).colour.or_else(|| {
            let (_, cue) = self.things.cues(stack).next()?;
            // the references make no loop (A 61)
            colour::lit_colour(&cue.light, patch).or_else(|| self.colour(cue.refers?, patch))
        })
    }

    /// The colour of each saved cue stack that has one, by cue stack.
    pub fn colours(&self, patch: &Patch) -> impl Iterator<Item = StackColour> {
        self.numbers().filter_map(|stack| {
            self.colour(stack, patch).map(|colour| StackColour {
                stack,
                colour,
                set: self.stack(stack).colour.is_some(),
            })
        })
    }

    /// The Default Fade out: the Fade out of each new cue stack (M21).
    pub const fn default_fade_out(&self) -> Real {
        self.default_fade_out
    }

    /// The show with the Default Fade out set to `seconds` (M21). The cue stacks that exist
    /// keep their Fade out.
    pub fn with_default_fade_out(&self, seconds: Real) -> Self {
        Self {
            default_fade_out: seconds,
            ..self.clone()
        }
    }

    /// The internal tempo that the operator set, 124 beats a minute at first.
    pub const fn tempo(&self) -> Bpm {
        self.tempo
    }

    /// The show with the internal tempo set to `bpm`.
    pub fn with_tempo(&self, bpm: Bpm) -> Self {
        Self {
            tempo: bpm,
            ..self.clone()
        }
    }

    /// The source of the tempo that the operator selected, Number at first.
    pub const fn tempo_source(&self) -> TempoSource {
        self.tempo_source
    }

    /// The show with the source of the tempo set to `source`.
    pub fn with_tempo_source(&self, source: TempoSource) -> Self {
        Self {
            tempo_source: source,
            ..self.clone()
        }
    }

    /// The Beat offset of the source Audio that the operator set, 0 ms at first.
    pub const fn beat_offset(&self) -> BeatOffset {
        self.beat_offset
    }

    /// The show with the Beat offset set to `offset`.
    pub fn with_beat_offset(&self, offset: BeatOffset) -> Self {
        Self {
            beat_offset: offset,
            ..self.clone()
        }
    }

    /// The switch Start on audio beats that the operator set, off at first.
    pub const fn start_on_audio(&self) -> bool {
        self.start_on_audio
    }

    /// The show with the switch Start on audio beats set to `on`.
    pub fn with_start_on_audio(&self, on: bool) -> Self {
        Self {
            start_on_audio: on,
            ..self.clone()
        }
    }

    /// The BPM range of the source Audio that the operator selected, 72 to 144 at first.
    pub const fn bpm_range(&self) -> BpmRange {
        self.bpm_range
    }

    /// The show with the BPM range `range`.
    pub fn with_bpm_range(&self, range: BpmRange) -> Self {
        Self {
            bpm_range: range,
            ..self.clone()
        }
    }

    /// The name of the audio input that the operator selected, `None` for no input.
    pub const fn audio_input(&self) -> Option<Text> {
        self.audio_input
    }

    /// The show with the audio input `input`.
    pub fn with_audio_input(&self, input: Option<Text>) -> Self {
        Self {
            audio_input: input,
            ..self.clone()
        }
    }

    /// The time between two reports of a deck of VirtualDJ, 10 ms at first.
    pub const fn vdj_report_period(&self) -> ReportPeriod {
        self.vdj_report_period
    }

    /// The show with the time `period` between two reports of a deck of VirtualDJ.
    pub fn with_vdj_report_period(&self, period: ReportPeriod) -> Self {
        Self {
            vdj_report_period: period,
            ..self.clone()
        }
    }

    pub fn screens(&self) -> &Arc<Screens> {
        &self.screens
    }

    #[must_use]
    pub fn with_screens(&self, screens: Screens) -> Self {
        Self {
            screens: Arc::new(screens),
            ..self.clone()
        }
    }

    /// The room of the Visualizer, with the fixtures that have a place of their own.
    pub fn venue(&self) -> &Venue {
        &self.venue
    }

    /// The show with the room `venue` of a show file.
    pub fn with_venue(&self, venue: Venue) -> Self {
        Self {
            venue: Arc::new(venue),
            ..self.clone()
        }
    }

    /// The show after `act` on the place of each fixture of `members` ([`Venue::placed`]).
    pub fn with_placed(
        &self,
        members: &[Member],
        act: PlaceAct,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        Ok(self.with_venue(self.venue.placed(members, act, patch)?))
    }

    /// The show with the fixtures of `group` in the cells of its grid ([`Venue::placed_as_group`]).
    pub fn with_placed_as_group(
        &self,
        group: &str,
        apart: Apart,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        Ok(self.with_venue(self.venue.placed_as_group(group, apart, patch)?))
    }

    /// The show after `act` on the form of each strip and panel of `members` ([`Venue::shaped`]).
    pub fn with_strip_shaped(
        &self,
        members: &[Member],
        act: StripAct,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        Ok(self.with_venue(self.venue.shaped(members, act, patch)?))
    }

    /// The show after `edit` of the room of the Visualizer ([`Venue::edited`]).
    pub fn with_room_edited(&self, edit: RoomEdit, patch: &Patch) -> Result<Self, Refusal> {
        Ok(self.with_venue(self.venue.edited(edit, patch)?))
    }

    /// The layouts that the operator stored, in the order of storing (A 72). A layout of the
    /// desk that the operator stored in place is one of them, at the place of its storing (A 86).
    pub fn layouts(&self) -> impl Iterator<Item = StoredLayout> + '_ {
        self.layouts.iter().copied()
    }

    /// The show with `layout` stored (A 72, A 86): a layout of that name that is stored already
    /// gets the new regions in its place, and another name comes after the last layout. A layout
    /// of the desk is stored in the same way, and it is not one of the [`StoredLayout::MOST`]
    /// layouts of the operator.
    pub fn with_layout(&self, layout: StoredLayout) -> Result<Self, Refusal> {
        let mut next = self.clone();
        if let Some(stored) = next
            .layouts
            .iter_mut()
            .find(|stored| stored.name == layout.name)
        {
            *stored = layout;
        } else {
            let own = next
                .layouts
                .iter()
                .filter(|stored| !Self::is_built_in(&stored.name))
                .count();
            if !Self::is_built_in(&layout.name) && own == StoredLayout::MOST {
                return Err(Refusal::TooManyLayouts {
                    most: u16::try_from(StoredLayout::MOST).unwrap_or(u16::MAX),
                });
            }
            next.layouts.push(layout);
        }
        Ok(next)
    }

    /// The show with the regions of `layout` in a new layout after the last one, and the new
    /// layout. Its name is the first number after the layouts of the desk that no layout has
    /// (A 87).
    pub fn with_added_layout(&self, layout: StoredLayout) -> Result<(Self, StoredLayout), Refusal> {
        let is_taken = |name: &Text| self.layouts.iter().any(|stored| stored.name == *name);
        let name = (StoredLayout::BUILT_IN.len() + 1..)
            .map(|number| Text::cut(&alloc::format!("{number}")))
            .find(|name| !is_taken(name))
            .unwrap_or_default();
        let added = StoredLayout { name, ..layout };
        Ok((self.with_layout(added)?, added))
    }

    /// The show with the stored layout `from` named `to` (A 88). The layout keeps its place and
    /// its regions. A layout of the desk keeps its name, and `to` is a name that no layout has.
    pub fn with_layout_renamed(&self, from: &Text, to: Text) -> Result<Self, Refusal> {
        let mut next = self.clone();
        let taken = Self::is_built_in(&to) || self.layouts.iter().any(|stored| stored.name == to);
        let stored = next
            .layouts
            .iter_mut()
            .find(|stored| stored.name == *from && !Self::is_built_in(from))
            .ok_or(Refusal::NoSuchLayout)?;
        if taken {
            return Err(Refusal::InvalidLayoutName);
        }
        stored.name = to;
        next.follow_layout(from, Some(to));
        Ok(next)
    }

    /// The mappings of the stored layout `from` follow it to its new name `to`, or go with it.
    pub fn follow_layout(&mut self, from: &Text, to: Option<Text>) {
        let of = MappingAction::Layout { name: *from };
        self.mappings.retain_mut(|mapping| {
            if mapping.action != of {
                return true;
            }
            if let Some(name) = to {
                mapping.action = MappingAction::Layout { name };
            }
            to.is_some()
        });
    }

    /// The show without the stored layout `name` (A 88). For a layout of the desk this takes out
    /// the regions that the operator stored, so the layout has its default regions again.
    pub fn without_layout(&self, name: &Text) -> Self {
        let mut next = self.clone();
        next.layouts.retain(|stored| stored.name != *name);
        if !Self::is_built_in(name) {
            next.follow_layout(name, None);
        }
        next
    }

    /// The mappings of the MIDI controllers (Q37), the last new control at the end.
    pub fn mappings(&self) -> impl Iterator<Item = Mapping> + '_ {
        self.mappings.iter().copied()
    }

    /// The show with `mapping` in place of the one of its control, with Shift or without.
    /// Refused when what its action names is not in the show.
    pub fn with_mapping(&self, mapping: Mapping, patch: &Patch) -> Result<Self, Refusal> {
        match mapping.action {
            MappingAction::Layout { name } => {
                let stored = self.layouts.iter().any(|layout| layout.name == name);
                if !stored && !Self::is_built_in(&name) {
                    return Err(Refusal::NoSuchLayout);
                }
            }
            MappingAction::Page { page } => {
                self.pages.size(page)?;
            }
            MappingAction::Cell { page, cell } => {
                let PageSize(columns, rows) = self.pages.size(page)?;
                if !(1..=columns).contains(&cell.0) || !(1..=rows).contains(&cell.1) {
                    return Err(Refusal::OutsideGrid);
                }
            }
            MappingAction::Stack { stack } | MappingAction::Level(Level::Stack { stack }) => {
                self.cue_stack(stack)?;
            }
            MappingAction::Level(Level::GroupMaster { group }) => {
                patch.group_master_slot(group.as_str())?;
            }
            MappingAction::Blackout
            | MappingAction::TapTempo
            | MappingAction::Level(Level::GrandMaster) => {}
        }
        let mut next = self.clone();
        let Mapping {
            profile,
            control,
            shift,
            ..
        } = mapping;
        let mut stored = next.mappings.iter_mut();
        if let Some(stored) = stored.find(|each| each.is_of(&profile, &control, shift)) {
            *stored = mapping;
        } else if next.mappings.len() == Mapping::MOST {
            return Err(Refusal::TooManyMappings {
                most: u16::try_from(Mapping::MOST).unwrap_or(u16::MAX),
            });
        } else {
            next.mappings.push(mapping);
        }
        Ok(next)
    }

    /// The show without the mapping of `control` of `profile`, with Shift or without.
    pub fn without_mapping(&self, profile: &Text, control: &Text, shift: bool) -> Self {
        let mut next = self.clone();
        next.mappings
            .retain(|each| !each.is_of(profile, control, shift));
        next
    }

    /// Takes each mapping to one of `actions` out: what they name goes.
    fn unmap(&mut self, actions: &[MappingAction]) {
        self.mappings
            .retain(|mapping| !actions.contains(&mapping.action));
    }

    /// The show with `change` in the mapping of `control` of the MIDI profile `profile`, with Shift
    /// or without. `Stale` when the show has no such mapping.
    pub fn change_mapping(
        &self,
        profile: &Text,
        control: &Text,
        shift: bool,
        change: MappingChange,
    ) -> Result<Self, Refusal> {
        let mut next = self.clone();
        let mapping = (next.mappings.iter_mut()).find(|each| each.is_of(profile, control, shift));
        let mapping = mapping.ok_or(Refusal::Stale)?;
        *mapping = mapping.with(change);
        Ok(next)
    }

    /// Whether `name` is a layout of the desk, which is always there.
    pub fn is_built_in(name: &Text) -> bool {
        StoredLayout::BUILT_IN.contains(&name.as_str())
    }

    /// The show with a new cue stack of `cue`, and its number. Its button is
    /// on the cell of `place`, else on the first free one. An empty `name` gives it a name of its own.
    pub fn with_stack(
        &self,
        cue: Cue,
        name: &Text,
        place: Option<(u16, GridCell)>,
        patch: &Patch,
    ) -> Result<(Self, u16), Refusal> {
        let (page, cell) = place
            .or_else(|| self.free_cell())
            .ok_or(Refusal::CellTaken)?;
        let stack = Edit::Put {
            new: 1,
            is: New::Stack(Fields::one("name", name)?),
        };
        let of = Id::New { new: 1 };
        let cue = Edit::Put {
            new: 2,
            is: New::Cue(Fields::one("stack", of)?.and("light", cue)?),
        };
        let (show, made) = self.changed(&[stack, cue], patch)?;
        let stack = made.first().and_then(|of| u16::try_from(of.id).ok());
        let stack = stack.ok_or(Refusal::NoSuchStack)?;
        let show = show.place(Button {
            stack,
            page,
            cell,
            columns: 1,
            rows: 1,
            press: Press::Hybrid,
            held: HeldPress::AtOnce,
            playback: Playback::Button,
            start: When::Now,
        })?;
        Ok((show, stack))
    }

    /// The cues of the cue stack `stack`, Cue 1 first, its order (A 52), its Speed (A 132), its
    /// timing (A 54) and its Time unit (CHASE-BEATS): for its plan, and for each cue that refers
    /// to it (A 60).
    fn cues_of(&self, stack: u16) -> Result<StackSource<'_>, Refusal> {
        Ok(StackSource {
            cues: self.things.cues(stack).collect(),
            ..StackSource::of(self.cue_stack(stack)?)
        })
    }

    /// Already compiled against this revision's patch.
    pub fn plan(&self, stack: u16) -> Result<Arc<Plan>, Refusal> {
        self.plans.get(&stack).cloned().ok_or(Refusal::NoSuchStack)
    }

    /// The controls of which a cue, a cue of a song or a take of the show has a value.
    pub fn controls_held(&self) -> ControlSet {
        let of_cue = |cue: &Cue| {
            let heads = cue.as_slice().iter().map(|entry| entry.values);
            let groups = cue.groups().iter().map(|entry| entry.values);
            let held = heads.chain(groups).map(|values| values.controls.held());
            held.fold(ControlSet::NONE, ControlSet::or)
        };
        let of_take = |take: &Take| -> ControlSet {
            let things = take.things.iter().filter_map(Thing::sets);
            let controls = things.filter_map(|(property, _)| match property {
                Property::Control(control) => Some(control),
                Property::Intensity | Property::Colour | Property::Position | Property::Gobo(_) => {
                    None
                }
            });
            controls.collect()
        };
        let cues = self.numbers().flat_map(|stack| self.things.cues(stack));
        let cues = (cues.map(|(_, cue)| &*cue.light)).chain(
            self.song_shows
                .values()
                .flat_map(|show| show.cues.iter().map(|cue| &cue.cue)),
        );
        (cues.map(of_cue))
            .chain(self.takes().map(|(_, take)| of_take(take)))
            .fold(ControlSet::NONE, ControlSet::or)
    }

    /// What the show has for each song, by the audio hash of the song (SONG-PLAY-RUN, SONG-SHOW).
    pub fn song_shows(&self) -> impl Iterator<Item = (&[u8; 32], &SongShow)> {
        (self.song_shows.iter()).map(|(song, show)| (song, show.as_ref()))
    }

    /// The cue stacks and the hit of each phase label that has one in the show file.
    pub fn phases(&self) -> impl Iterator<Item = (PhaseLabel, &PhaseStacks)> {
        self.phases.iter().map(|(label, stacks)| (*label, stacks))
    }

    /// This show with the cue stacks and the hit of each phase label of `phases` in the show
    /// file (SONG-SHOW). Each cue stack must be a cue stack, and a list has it once.
    pub fn with_phases(
        &self,
        phases: impl IntoIterator<Item = (PhaseLabel, PhaseStacks)>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut next = self.clone();
        for (label, stacks) in phases {
            let stacks = PhaseStacks {
                cue_stacks: self.cue_stacks(stacks.cue_stacks)?,
                hit: self.cue_stacks(stacks.hit)?,
            };
            next.phases.insert(label, stacks);
        }
        next.phases
            .retain(|_, stacks| *stacks != PhaseStacks::default());
        next.recompile_hits(patch)?;
        Ok(next)
    }

    /// This show with each show of `shows`, by the audio hash of the song, compiled against
    /// `patch` (SONG-PLAY-RUN, A 168, SONG-SHOW). The cues of a show keep their order, which
    /// gives each one its number, and two cues with one song time play in this order. A cue can
    /// refer to each saved cue stack: one that is not saved is refused with `NoSuchStack`. The lists are
    /// as in [`Self::with_phases`]. A take that the cue stacks do not have is refused with `NotACommand`.
    pub fn with_song_shows(
        &self,
        shows: impl IntoIterator<Item = ([u8; 32], SongShow)>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut next = self.clone();
        for (song, mut show) in shows {
            let mut refers = show.cues.iter().filter_map(|each| each.cue.refers_to());
            if refers.any(|stack| self.cue_stack(stack).is_err()) {
                return Err(Refusal::NoSuchStack);
            }
            if !(show.takes.iter()).all(|take| self.takes.contains_key(take))
                || show.plays.is_some_and(|take| !show.takes.contains(&take))
            {
                return Err(Refusal::NotACommand);
            }
            for stacks in show.all_stacks_mut() {
                stacks.cue_stacks = self.cue_stacks(core::mem::take(&mut stacks.cue_stacks))?;
                stacks.hit = (stacks.hit.take())
                    .map(|hit| self.cue_stacks(hit))
                    .transpose()?;
            }
            next.song_shows.insert(song, Arc::new(show));
        }
        next.recompile_songs(patch)?;
        next.recompile_takes(patch)?;
        next.recompile_hits(patch)?;
        Ok(next)
    }

    /// `list` with each cue stack once, at its first place: refused when one is no cue stack.
    fn cue_stacks(&self, mut list: Vec<u16>) -> Result<Vec<u16>, Refusal> {
        let mut seen = BTreeSet::new();
        list.retain(|stack| seen.insert(*stack));
        list.iter()
            .try_for_each(|stack| self.cue_stack(*stack).map(drop))?;
        Ok(list)
    }

    /// Bytes of compiled plans kept solely by older revisions after this edit.
    pub fn replaced_bytes(&self, next: &Self) -> usize {
        replaced(&self.plans, &next.plans)
            + replaced(&self.song_plans, &next.song_plans)
            + replaced(&self.hit_plans, &next.hit_plans)
            + replaced(&self.take_plans, &next.take_plans)
    }

    /// What Undo gives back of this show: all but the stored layouts of the desk, the screens and the
    /// ids of the next things and of the next page, which it leaves as they are. It has no plans, so a kept change pins none (UNDO).
    #[must_use]
    pub fn authored(&self) -> Self {
        self.clone().with_unowned_of(&Self::default())
    }

    /// This show with each part of `live` that Undo does not give back. A new field that is not
    /// here is a part that Undo gives back.
    fn with_unowned_of(self, live: &Self) -> Self {
        Self {
            things: Arc::new(self.things.numbered_on(&live.things)),
            plans: live.plans.clone(),
            song_plans: live.song_plans.clone(),
            hit_plans: live.hit_plans.clone(),
            take_plans: live.take_plans.clone(),
            layouts: live.layouts.clone(),
            screens: Arc::clone(&live.screens),
            pages: self.pages.numbered_on(&live.pages),
            ..self
        }
    }

    /// The show `was` ([`Self::authored`]) in place of these, with the stored layouts of these,
    /// compiled against `patch` as [`Self::rebind`] does. A plan that stays the same keeps its
    /// place, so a play of it goes on.
    pub fn back_to(&self, was: &Self, patch: &Patch) -> Result<Self, Refusal> {
        let mut next = was.clone().with_unowned_of(self);
        next.plans.retain(|stack, _| was.cue_stack(*stack).is_ok());
        next.rebind(patch)
    }

    /// The cue stacks `stacks`, and each one that refers to one of them, also through others.
    fn with_parents(&self, mut stacks: BTreeSet<u16>) -> BTreeSet<u16> {
        loop {
            let before = stacks.len();
            for id in self.numbers() {
                let mut refers = self.things.cues(id).filter_map(|(_, cue)| cue.refers);
                if refers.any(|to| stacks.contains(&to)) {
                    stacks.insert(id);
                }
            }
            if stacks.len() == before {
                return stacks;
            }
        }
    }

    /// Restore the complete graph of `things`, then the pages of Execute with the size and the name of
    /// each, its buttons and its controls.
    #[expect(
        clippy::too_many_arguments,
        reason = "one argument for each key of the show file"
    )]
    pub fn restore(
        things: Arc<show::Show>,
        rules: MixRules,
        buttons: impl IntoIterator<Item = Button>,
        controls: impl IntoIterator<Item = ExecuteControl>,
        pages: impl IntoIterator<Item = ExecutePage>,
        default_fade_out: Real,
        tempo: Bpm,
        tempo_source: TempoSource,
        beat_offset: BeatOffset,
        start_on_audio: bool,
        layouts: impl IntoIterator<Item = StoredLayout>,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut all = Self {
            things,
            rules,
            tempo,
            tempo_source,
            beat_offset,
            start_on_audio,
            pages: Pages::restored(pages)?,
            ..Self::default()
        };
        all.things.check(&all.things)?;
        all.recompile(patch, &all.numbers().collect(), false)?;
        let all = (buttons.into_iter()).try_fold(all, |all, button| all.place(button))?;
        let all = (controls.into_iter()).try_fold(all, |all, at| {
            all.put_control(at.page, at.cell, at.control, patch)
        })?;
        let all = all.with_default_fade_out(default_fade_out);
        (layouts.into_iter()).try_fold(all, |all, row| all.with_layout(row))
    }

    /// Compile the whole graph against a prospective patch. A failed rebind names
    /// the definition that would no longer play.
    pub fn rebind(&self, patch: &Patch) -> Result<Self, Refusal> {
        let mut next = self.clone();
        next.recompile(patch, &self.numbers().collect(), true)?;
        Ok(next)
    }

    /// The whole graph without the lights `gone` of a removed fixture, compiled against
    /// `patch`, the patch without it: each cue loses its entries on them and keeps its other
    /// fixtures, as the delete of a fixture in MagicQ (FR2.1). `TooManyEntries` when a cue
    /// then needs more entries than a cue has; a failed rebind names the definition that
    /// would no longer play. The channel values and the place of a fixture that `patch` does not
    /// have go too.
    pub fn without_lights(&self, gone: &[LightRun], patch: &Patch) -> Result<Self, Refusal> {
        let next =
            self.pruned(patch, |cue| {
                let cue = gone.iter().try_fold(*cue, |cue, gone| cue.without(*gone))?;
                Some(cue.without_channels(|fixture| {
                    (patch.member(Member::Fixture { fixture })).is_err()
                }))
            })?;
        Ok(next.with_venue(self.venue.kept_on(patch)))
    }

    /// The whole graph after a change of the type or the mode of `fixtures`,
    /// compiled against `patch`, the patch after `before`: each cue keeps the values of these
    /// fixtures, by attribute ([`Patch::cue_from`]), and loses their channel values: a channel
    /// number means another channel then. `TooManyEntries` and a failed rebind as
    /// [`Self::without_lights`].
    pub fn retyped(
        &self,
        fixtures: &Fixtures,
        before: &Patch,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let changed: BTreeSet<u16> = fixtures.numbers()?.collect();
        self.pruned(patch, |cue| {
            let cue = patch.cue_from(before, fixtures, cue)?;
            Some(cue.without_channels(|fixture| changed.contains(&fixture)))
        })
    }

    /// The whole graph after `change`, compiled against `patch`, the patch that the change made
    /// of `before`: each cue keeps its values ([`Patch::cue_after`]), and each cell
    /// of Execute and each mapping follows the name of its group. A cell and a mapping go with
    /// their group or their group master (A 38, A 143, A 145). `TooManyEntries` and a failed
    /// rebind as [`Self::without_lights`].
    pub fn after(
        &self,
        change: NameChange,
        before: &Patch,
        patch: &Patch,
    ) -> Result<Self, Refusal> {
        let mut named = self.clone();
        named.controls = (self.controls.iter())
            .filter_map(|at| {
                let control = at.control.after(change)?;
                Some(ExecuteControl { control, ..*at })
            })
            .collect();
        named.mappings = (self.mappings.iter())
            .filter_map(|mapping| {
                let action = mapping.action.after(change)?;
                Some(Mapping { action, ..*mapping })
            })
            .collect();
        for take in named.takes.values_mut() {
            Arc::make_mut(take).rename(change);
        }
        named.pruned(patch, |cue| patch.cue_after(before, cue))
    }

    /// The whole graph with each cue as `prune` gives it, compiled against `patch`.
    /// `TooManyEntries` when `prune` gives no cue.
    fn pruned(&self, patch: &Patch, prune: impl Fn(&Cue) -> Option<Cue>) -> Result<Self, Refusal> {
        let mut next = self.clone();
        let too_many = Refusal::TooManyEntries {
            most: u16::try_from(Cue::MOST).unwrap_or(u16::MAX),
        };
        next.things = Arc::new(self.things.with_lights(&prune).ok_or(too_many)?);
        for show in next.song_shows.values_mut() {
            let kept = (show.cues.iter())
                .map(|each| prune(&each.cue).map(|cue| SongCue { cue, ..*each }))
                .collect::<Option<_>>()
                .ok_or(too_many)?;
            Arc::make_mut(show).cues = kept;
        }
        let roots = next.numbers().collect();
        next.recompile(patch, &roots, true)?;
        Ok(next)
    }

    pub fn check(&self, patch: &Patch) -> Result<(), Refusal> {
        self.rebind(patch).map(drop)
    }

    fn recompile(
        &mut self,
        patch: &Patch,
        roots: &BTreeSet<u16>,
        rebinding: bool,
    ) -> Result<(), Refusal> {
        // Count unaffected roots and the cues of the songs first. A valid edit may shrink
        // one parent and grow another. Never charge the replaced roots to the prospective
        // revision.
        let mut bytes = self
            .plans
            .iter()
            .filter(|(stack, _)| !roots.contains(stack))
            .map(|(_, plan)| plan.bytes())
            .chain(self.song_plans.values().map(|plan| plan.bytes()))
            .chain(self.take_plans.values().map(|plan| plan.bytes()))
            .sum::<usize>();
        for &stack in roots {
            let room = Plan::content_room(PLAN_BYTES - bytes).map_err(|reason| {
                if rebinding && reason != Refusal::WorkLimit {
                    Refusal::StackInUse { stack }
                } else {
                    reason
                }
            })?;
            let plan = Plan::cues(
                stack,
                self.stack(stack).fade_out.duration(),
                &|stack| self.cues_of(stack),
                patch,
                room,
            )
            .map_err(|reason| {
                if rebinding && reason != Refusal::WorkLimit {
                    Refusal::StackInUse { stack }
                } else {
                    reason
                }
            })?;
            bytes += plan.bytes();
            keep_plan(&mut self.plans, stack, plan);
        }
        if rebinding {
            self.recompile_songs(patch)?;
            self.recompile_takes(patch)?;
        }
        self.recompile_hits(patch)
    }

    /// Compile the cues of each song with own values against `patch`, in the room that the plans
    /// of the cue stacks leave. A cue that refers plays the plan of its cue stack.
    pub(crate) fn recompile_songs(&mut self, patch: &Patch) -> Result<(), Refusal> {
        let mut bytes = self.plans.values().map(|plan| plan.bytes()).sum::<usize>();
        let mut before = core::mem::take(&mut self.song_plans);
        for (song, show) in &self.song_shows {
            let chain: Vec<(Duration, Cue)> = (show.chain().into_iter())
                .map(|each| (Duration::from_millis(u64::from(each.time)), each.cue))
                .collect();
            let chain = (!chain.is_empty()).then_some((None, chain));
            let own = (show.own_values().enumerate())
                .map(|(n, (each, _))| (Some(n), vec![(Duration::ZERO, each.cue)]));
            for (of, cues) in chain.into_iter().chain(own) {
                let room = Plan::content_room(PLAN_BYTES.saturating_sub(bytes))?;
                let plan = Plan::song(cues.into_iter(), patch, room)?;
                bytes += plan.bytes();
                let key = (*song, of);
                // an equal plan stays the one that it was
                if let Some(prior) = before.remove(&key) {
                    self.song_plans.insert(key, prior);
                }
                keep_plan(&mut self.song_plans, key, plan);
            }
        }
        Ok(())
    }

    /// Compile what each take that a song plays holds in the programmer against `patch`, in the room
    /// that the other plans leave (RECORD-LIVE).
    fn recompile_takes(&mut self, patch: &Patch) -> Result<(), Refusal> {
        let plans = [&self.plans, &self.hit_plans];
        let plans = plans.into_iter().flat_map(BTreeMap::values);
        let mut bytes = (plans.chain(self.song_plans.values()))
            .map(|plan| plan.bytes())
            .sum::<usize>();
        let mut before = core::mem::take(&mut self.take_plans);
        let played: BTreeSet<u16> = (self.song_shows.values())
            .filter_map(|show| show.plays)
            .collect();
        for number in played {
            let Some(take) = self.takes.get(&number) else {
                continue;
            };
            for hold in take.holds(patch) {
                let room = Plan::content_room(PLAN_BYTES.saturating_sub(bytes))?;
                let Some(plan) = hold.plan(patch, room)? else {
                    continue;
                };
                bytes += plan.bytes();
                let room = Plan::content_room(PLAN_BYTES.saturating_sub(bytes))?;
                let alone = hold.plan_alone(patch, room)?;
                bytes += alone.as_ref().map_or(0, Plan::bytes);
                let key = HoldKey {
                    take: number,
                    name: hold.name,
                    until: hold.until,
                    of: hold.things(),
                    layer: hold.layer,
                    split_from: hold.split_from,
                    parts: hold.parts,
                    alone: false,
                };
                let alone = alone.map(|plan| {
                    let key = HoldKey {
                        alone: true,
                        ..key.clone()
                    };
                    (key, plan)
                });
                for (key, plan) in [(key, plan)].into_iter().chain(alone) {
                    // an equal plan stays the one that it was
                    if let Some(prior) = before.remove(&key) {
                        self.take_plans.insert(key.clone(), prior);
                    }
                    keep_plan(&mut self.take_plans, key, plan);
                }
            }
        }
        Ok(())
    }

    /// The plan of each cue stack that is no hit any more goes. Answers the hits.
    pub(crate) fn drop_hit_plans(&mut self) -> BTreeSet<u16> {
        let hits = self.hits();
        self.hit_plans.retain(|stack, _| hits.contains(stack));
        hits
    }

    /// Compile one pass of each hit against `patch`, in the room that the other plans leave: Cue
    /// 1 to the last cue in order, also of a cue stack with cue timing or another order.
    fn recompile_hits(&mut self, patch: &Patch) -> Result<(), Refusal> {
        let hits = self.drop_hit_plans();
        let mut bytes = (self.plans.values())
            .chain(self.song_plans.values())
            .chain(self.take_plans.values())
            .map(|plan| plan.bytes())
            .sum::<usize>();
        for stack in hits {
            let room = Plan::content_room(PLAN_BYTES.saturating_sub(bytes))?;
            // no cue stack refers to itself, so only the hit itself gets another order
            let one_pass = |each| {
                let source = self.cues_of(each)?;
                Ok(if each == stack {
                    StackSource {
                        order: ChaseOrder::OneTime,
                        timing: StackTiming::Chase,
                        ..source
                    }
                } else {
                    source
                })
            };
            let fade_out = self.stack(stack).fade_out.duration();
            let plan = Plan::cues(stack, fade_out, &one_pass, patch, room)?;
            bytes += plan.bytes();
            keep_plan(&mut self.hit_plans, stack, plan);
        }
        Ok(())
    }
}
