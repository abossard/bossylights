//! A headless fixture can name distinct beams in its channel names. Every section
//! starts at a qualified dimmer and contains its own qualified shutter. A conflicting
//! name or link leaves the mode with its original ownership.

use crate::model::Dimming;
use crate::{Byte, Channel, Function};
use alloc::collections::BTreeSet;
use alloc::vec::Vec;

struct Section<'a> {
    name: &'a str,
    shutter: bool,
    channels: Vec<u16>,
}

/// Beam memberships in DMX order, when the QXF provides enough evidence for all of them.
pub(crate) fn sections(channels: &[Channel]) -> Option<Vec<Vec<u16>>> {
    let mut sections: Vec<Section<'_>> = Vec::new();
    let mut names = BTreeSet::new();
    let mut owners = Vec::new();
    let emits = has_emitter(channels.iter());
    for (index, channel) in channels.iter().enumerate() {
        let role = declared_role(channel, emits);
        if !optical(&role) {
            owners.push(None);
            continue;
        }
        let name = match channel.name.split_once(':') {
            Some((name, description))
                if !name.trim().is_empty() && !description.trim().is_empty() =>
            {
                Some(name.trim())
            }
            Some(_) => return None,
            None => None,
        };
        // A fine's place in a section alone cannot identify its beam. An unqualified
        // fine must name a coarse in the section. The rig decides actual byte pairs.
        if channel.byte == Byte::Fine && name.is_none() {
            let target = usize::from(channel.declared.acts_on?);
            if channels.get(target)?.byte != Byte::Coarse {
                return None;
            }
        }
        if channel.byte == Byte::Coarse && role == Function::Dimmer {
            let name = name?;
            if name.eq_ignore_ascii_case("master")
                || channel.declared.preset_stem() == Some("IntensityMasterDimmer")
                || !names.insert(name.to_ascii_lowercase())
            {
                return None;
            }
            sections.push(Section {
                name,
                shutter: false,
                channels: Vec::new(),
            });
        }
        // Unqualified optics belong to the current section; an optic before the
        // first dimmer or bearing a different section's name contradicts this layout.
        let (owner, section) = sections.iter_mut().enumerate().next_back()?;
        if let Some(name) = name {
            if !section.name.eq_ignore_ascii_case(name) {
                return None;
            }
            section.shutter |= channel.byte == Byte::Coarse
                && matches!(role, Function::Shutter | Function::Strobe);
        }
        section.channels.push(u16::try_from(index).ok()?);
        owners.push(Some(owner));
    }
    if sections.len() < 2 || sections.iter().any(|section| !section.shutter) {
        return None;
    }
    for (channel, owner) in channels.iter().zip(&owners) {
        if let Some(i) = channel.declared.acts_on
            && owners.get(usize::from(i)) != Some(owner)
        {
            return None;
        }
    }
    Some(sections.into_iter().map(|s| s.channels).collect())
}

/// Whether any of these channels declares an emitter.
pub(crate) fn has_emitter<'a>(mut channels: impl Iterator<Item = &'a Channel>) -> bool {
    channels.any(|channel| channel.declared.emitter_colour().is_some())
}

/// On a Smoke or Hazer fixture, only a plain channel beside an emitter can dim light.
pub(crate) fn needs_fog_dimming(channel: &Channel, shares_emitter: bool) -> bool {
    !shares_emitter || !channel.is_plain()
}

/// The role under the fog rule for the whole mode, which the reader gives before it reads
/// the sections: a plain channel of a mode with an emitter dims light. The fog rule for
/// each section comes after them (#522), so a saved mode that holds it gives the same
/// sections.
fn declared_role(channel: &Channel, mode_emits: bool) -> Function {
    let mut declared = channel.clone();
    if declared.runs_fog() && !needs_fog_dimming(channel, mode_emits) {
        declared.declared.dimming = Dimming::Preset;
    }
    declared.role()
}

fn optical(role: &Function) -> bool {
    match role {
        Function::Dimmer
        | Function::Red
        | Function::Green
        | Function::Blue
        | Function::White
        | Function::Amber
        | Function::Uv
        | Function::Indigo
        | Function::Lime
        | Function::Cyan
        | Function::Magenta
        | Function::Yellow
        | Function::Hue
        | Function::Saturation
        | Function::Lightness
        | Function::Value
        | Function::Shutter
        | Function::Strobe
        | Function::ColorWheel
        | Function::Gobo
        | Function::Prism
        | Function::Focus
        | Function::Zoom
        | Function::Iris
        | Function::Frost => true,
        Function::ColorTemperature
        | Function::Pan
        | Function::Tilt
        | Function::Speed
        | Function::Effect
        | Function::Control
        | Function::NoFunction
        | Function::Other(_) => false,
    }
}
