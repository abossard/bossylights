// Code and values in this file come from engine/src/audioview.cpp and engine/src/audioview.h of the QLC+ fork.
// Copyright (c) 2026 Andre Bossard.
// Licensed under the Apache License, Version 2.0, the licence of the fork (its file COPYING).
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.

//! The `audio` argument of `rgbMap`, version 6: the object that `audioViewToVariant` of the
//! fork makes (`engine/src/audioview.cpp:118-173`). The sound comes from `audio::Values`.
//! The beat comes from the desk, not from the sound. This module reads no field of
//! `audio::Tempo`.

use core::time::Duration;

use audio::{BANDS, Bank, Values, Volume};
use rquickjs::{Array, Ctx, Function, Object, Persistent, Result};

use crate::{AudioInput, Frame};

/// The frame that the script saw at its last render. This is `AudioEventCursor` of the fork.
#[derive(Default)]
pub(crate) struct Cursor {
    seen: Option<Seen>,
    /// The values of the last frame with sound: the last snapshot of the fork. A lost input
    /// clears it, as `AudioChannel::invalidate` (`engine/audio/src/audiochannel.cpp:196-211`).
    last: Option<Values>,
    /// The losses of the audio input. The fork adds 1 to `sourceEpoch` when the capture
    /// stops (`engine/audio/src/audiocapture.cpp:162-166`).
    epoch: u64,
    /// The renders of the script: `frameSequence`.
    renders: u64,
}

struct Seen {
    time: Duration,
    /// The grid and the count for motion, as finite numbers.
    beat: f64,
    elapsed: f64,
    /// The last whole beat and the last whole bar that the host fired.
    fired_beat: f64,
    fired_bar: f64,
    /// The last frame had sound.
    heard: bool,
    /// The audio input ran in the last frame: it had sound or it was stale.
    running: bool,
}

/// What passed between the last render of the script and this frame. At the first render
/// nothing passed.
#[derive(Default)]
pub(crate) struct Since {
    seconds: f64,
    /// The beats for motion: `audio.dt`, the difference of `Frame::elapsed`.
    beats: f64,
    /// The beats and the bars that the host fires in this frame.
    whole_beats: f64,
    bars: f64,
    onsets: u64,
    kicks: u64,
    epoch: u64,
    renders: u64,
    /// The values of the last frame with sound, this frame included. `None` before the first
    /// frame with sound.
    last: Option<Values>,
}

impl Cursor {
    /// Takes the frame as seen, and gives what passed before it.
    ///
    /// The host fires a beat only when the whole part of `beat` passes the last beat that it
    /// fired. So a small step back of the grid fires nothing a second time. A step back of
    /// more than 1 beat starts the count again, and fires nothing. The same rule holds for a
    /// bar of 4 beats. A beat or a bar that passes while the input is stale fires nothing,
    /// also not later: the view of the fork is not available, so it gives no event
    /// (`engine/src/audioview.cpp:103-105`).
    pub(crate) fn advance(&mut self, frame: &Frame<'_>) -> Since {
        // A value of `elapsed` below 0 counts as 0, as for the step.
        let (beat, elapsed) = (finite(frame.beat), finite(frame.elapsed).max(0.0));
        let (whole, bar) = (beat.floor(), (beat / 4.0).floor());
        let heard = match frame.audio {
            AudioInput::Heard(values) => Some(values.events),
            AudioInput::Stale | AudioInput::Lost => None,
        };
        let lost = matches!(frame.audio, AudioInput::Lost);
        let mut since = Since::default();
        let (mut fired_beat, mut fired_bar) = (whole, bar);
        if let Some(seen) = &self.seen {
            since.seconds = frame.time.saturating_sub(seen.time).as_nanos() as f64 / 1e9;
            since.beats = (elapsed - seen.elapsed).max(0.0);
            if beat >= seen.beat - 1.0 {
                since.whole_beats = (whole - seen.fired_beat).max(0.0);
                fired_beat = whole.max(seen.fired_beat);
            }
            if beat >= seen.beat - 4.0 {
                since.bars = (bar - seen.fired_bar).max(0.0);
                fired_bar = bar.max(seen.fired_bar);
            }
            if seen.running && lost {
                self.epoch += 1;
            }
            // A frame after silence starts the counts again: no event belongs to it.
            if let (Some(now), Some(last), true) = (heard, &self.last, seen.heard) {
                since.onsets = now.onset.saturating_sub(last.events.onset);
                since.kicks = now.kick.saturating_sub(last.events.kick);
            }
        }
        match frame.audio {
            AudioInput::Heard(values) => self.last = Some(*values),
            AudioInput::Stale => (since.whole_beats, since.bars) = (0.0, 0.0),
            AudioInput::Lost => self.last = None,
        }
        self.renders += 1;
        since.epoch = self.epoch;
        since.renders = self.renders;
        since.last = self.last;
        self.seen = Some(Seen {
            time: frame.time,
            beat,
            elapsed,
            fired_beat,
            fired_bar,
            heard: heard.is_some(),
            running: !lost,
        });
        since
    }
}

/// The `centersHz` arrays of the last band layout of the sound. The host keeps them while
/// the layout is equal, and freezes them.
#[derive(Default)]
pub(crate) struct Bands {
    /// The count, the lowest and the highest frequency and the centres of each bank, as
    /// bits.
    layout: Vec<u32>,
    centres: Vec<Persistent<Array<'static>>>,
    /// The changes of the layout after the first frame with sound.
    changes: u64,
}

impl Bands {
    /// The `centersHz` array of each bank of the sound.
    fn centres<'js>(
        &mut self,
        ctx: &Ctx<'js>,
        keep: &Function<'js>,
        heard: &Values,
    ) -> Result<Vec<Array<'js>>> {
        let layout: Vec<u32> = heard
            .banks
            .iter()
            .flat_map(|bank| {
                let parts = [BANDS as f32, bank.min_hz, bank.max_hz];
                parts.into_iter().chain(bank.centres_hz.iter().copied())
            })
            .map(f32::to_bits)
            .collect();
        if layout == self.layout {
            return self
                .centres
                .iter()
                .map(|kept| kept.clone().restore(ctx))
                .collect();
        }
        if !self.layout.is_empty() {
            self.changes += 1;
        }
        let made = heard
            .banks
            .iter()
            .map(|bank| keep.call((array(ctx, &bank.centres_hz)?,)))
            .collect::<Result<Vec<Array>>>()?;
        self.centres = made
            .iter()
            .map(|one| Persistent::save(ctx, one.clone()))
            .collect();
        self.layout = layout;
        Ok(made)
    }
}

/// A value that is not finite counts as 0.
pub(crate) fn finite(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

/// The tempo of the desk, when it has one.
fn tempo(frame: &Frame<'_>) -> Option<f32> {
    frame.bpm.filter(|bpm| bpm.is_finite() && *bpm > 0.0)
}

/// The object for one frame. The host makes it again for each render, as the fork does. It
/// keeps only the `centersHz` arrays.
///
/// With no new values the host gives what the fork gives for a snapshot that is not
/// available (`engine/src/audioview.cpp:20-51`). For a stale input the view keeps the source
/// of the last frame with sound and its status is "stale": each bank keeps the layout of that
/// frame with each level 0, the counters of events stay, and each other value of the sound is
/// its default. Before the first frame with sound and after a lost input the view has no
/// source, each bank has 0 bands and each counter is 0, as the snapshot that the fork never
/// published (`engine/audio/src/audiosnapshot.h:68`) and the snapshot of
/// `AudioChannel::invalidate` (`engine/audio/src/audiochannel.cpp:196-211`).
pub(crate) fn object<'js>(
    ctx: &Ctx<'js>,
    keep: &Function<'js>,
    frame: &Frame<'_>,
    since: &Since,
    bands: &mut Bands,
) -> Result<Object<'js>> {
    let silence = Values {
        volume: Volume {
            rms_db: -96.0,
            peak_db: -96.0,
            ..Volume::default()
        },
        ..Values::default()
    };
    let heard = match frame.audio {
        AudioInput::Heard(values) => Some(values),
        AudioInput::Stale | AudioInput::Lost => None,
    };
    let available = heard.is_some();
    let heard = heard.unwrap_or(&silence);
    let last = since.last.as_ref().unwrap_or(&silence);
    let count = if since.last.is_some() { BANDS } else { 0 };
    let centres = match &since.last {
        Some(last) => bands.centres(ctx, keep, last)?,
        None => (0..3)
            .map(|_| array(ctx, &[]))
            .collect::<Result<Vec<_>>>()?,
    };

    let tempo = tempo(frame);
    let beat = finite(frame.beat);
    let phase = beat - beat.floor();
    let bar = beat / 4.0;
    let bar_phase = bar - bar.floor();
    let pitch_hz = f64::from(heard.pitch.hz);
    let pitch = pitch_hz.is_finite() && pitch_hz > 0.0;

    let new = || Object::new(ctx.clone());
    let audio = new()?;
    audio.set("version", 6)?;
    audio.set("beat", heard.powers.beat)?;
    audio.set("bass", heard.powers.bass)?;
    audio.set("low", heard.powers.low)?;
    audio.set("mid", heard.powers.mid)?;
    audio.set("high", heard.powers.high)?;
    audio.set("onset", since.onsets > 0)?;
    audio.set("onsetIntensity", heard.onset_level)?;
    audio.set("beatFired", since.whole_beats > 0.0)?;
    audio.set("kickFired", since.kicks > 0)?;
    audio.set("downbeat", since.bars > 0.0)?;
    audio.set("bpm", tempo.map_or(120.0, f64::from))?;
    audio.set("phase", phase)?;
    audio.set("barPhase", bar_phase)?;
    audio.set("dt", since.beats)?;
    let pulse = (phase * core::f64::consts::PI).cos().max(0.0);
    audio.set("cosPulse", if tempo.is_some() { pulse } else { 0.0 })?;
    let source = since.last.is_some();
    audio.set("sourceId", if source { "audio" } else { "" })?;
    audio.set("profileId", 0)?;
    // 4 scripts and the library read these 2 to know when to start again
    // (`hsvutil.js:550-559`). The fork starts the revision at 1 (`audiochannel.h:53`).
    audio.set("sourceEpoch", since.epoch as f64)?;
    audio.set("frameSequence", since.renders as f64)?;
    audio.set("configRevision", (1 + bands.changes) as f64)?;
    // No script reads these 2.
    audio.set("sampleTime", 0)?;
    audio.set("publishTimeNs", 0)?;
    audio.set("available", available)?;
    let status = match (available, source) {
        (true, _) => "available",
        (false, true) => "stale",
        (false, false) => "unavailable",
    };
    audio.set("status", status)?;
    audio.set("staleAgeMs", 0)?;
    audio.set("gateOpen", heard.gate_open)?;

    let banks = new()?;
    for ((name, values), centres) in ["low", "mid", "full"]
        .into_iter()
        .zip(&last.banks)
        .zip(centres)
    {
        banks.set(name, bank(ctx, values, count, available, centres)?)?;
    }
    audio.set("banks", banks)?;

    let volume = new()?;
    volume.set("rawRms", heard.volume.raw_rms)?;
    volume.set("rmsDb", heard.volume.rms_db)?;
    volume.set("peakDb", heard.volume.peak_db)?;
    volume.set("normalized", heard.volume.normalised)?;
    audio.set("volume", volume)?;

    let grid = new()?;
    grid.set("valid", tempo.is_some())?;
    grid.set("bpm", tempo.map_or(0.0, f64::from))?;
    grid.set("confidence", if tempo.is_some() { 1 } else { 0 })?;
    grid.set("beatPhase", phase)?;
    grid.set("barPhase", bar_phase)?;
    grid.set("beatInBar", beat.floor().rem_euclid(4.0))?;
    grid.set("beatsPerBar", 4)?;
    audio.set("tempo", grid)?;

    let raw = new()?;
    raw.set("beat", heard.powers_raw.beat)?;
    raw.set("bass", heard.powers_raw.bass)?;
    raw.set("low", heard.powers_raw.low)?;
    raw.set("mid", heard.powers_raw.mid)?;
    raw.set("high", heard.powers_raw.high)?;
    let powers = new()?;
    powers.set("raw", raw)?;
    audio.set("powers", powers)?;

    let tone = new()?;
    tone.set("valid", pitch)?;
    tone.set("hz", if pitch { pitch_hz } else { 0.0 })?;
    let midi = 69.0 + 12.0 * (pitch_hz / 440.0).log2();
    tone.set("midi", if pitch { midi } else { 0.0 })?;
    let confidence = heard.pitch.confidence;
    tone.set(
        "confidence",
        if pitch && confidence.is_finite() {
            confidence
        } else {
            0.0
        },
    )?;
    audio.set("pitch", tone)?;

    let counters = new()?;
    counters.set("onset", last.events.onset as f64)?;
    counters.set("beat", beat.floor())?;
    counters.set("kick", last.events.kick as f64)?;
    counters.set("bar", bar.floor())?;
    let delta = new()?;
    delta.set("onset", since.onsets as f64)?;
    delta.set("beat", since.whole_beats)?;
    delta.set("kick", since.kicks as f64)?;
    delta.set("bar", since.bars)?;
    let events = new()?;
    events.set("counters", counters)?;
    events.set("delta", delta)?;
    audio.set("events", events)?;

    let timing = new()?;
    timing.set("deltaSeconds", since.seconds)?;
    timing.set(
        "elapsedBeats",
        if tempo.is_some() { since.beats } else { 0.0 },
    )?;
    audio.set("timing", timing)?;
    Ok(audio)
}

/// A plain array: a script reads the values with `Array.isArray`.
fn array<'js>(ctx: &Ctx<'js>, values: &[f32]) -> Result<Array<'js>> {
    let array = Array::new(ctx.clone())?;
    for (at, value) in values.iter().enumerate() {
        array.set(at, *value)?;
    }
    Ok(array)
}

/// One mel bank with its first `count` bands. With no new values each level is 0.
fn bank<'js>(
    ctx: &Ctx<'js>,
    bank: &Bank,
    count: usize,
    available: bool,
    centres: Array<'js>,
) -> Result<Object<'js>> {
    let quiet = [0.0; BANDS];
    let levels = |levels: &[f32; BANDS]| {
        let levels = if available { levels } else { &quiet };
        levels.get(..count).unwrap_or_default().to_vec()
    };
    let object = Object::new(ctx.clone())?;
    object.set("count", count)?;
    object.set("centersHz", centres)?;
    object.set("minHz", bank.min_hz)?;
    object.set("maxHz", bank.max_hz)?;
    object.set("processed", levels(&bank.processed))?;
    object.set("novelty", levels(&bank.novelty))?;
    Ok(object)
}
