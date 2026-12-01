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
    assign(channels, Channel::role)
}

/// A v7 show pins its layout. Before group-only brightness, colours and optics
/// were recognised, those channels stayed on the fixture's shared light.
pub(crate) fn matches_saved(channels: &[Channel], beams: &[Vec<u16>]) -> bool {
    if sections(channels).as_deref() == Some(beams) {
        return true;
    }
    let historic = |channel: &Channel| {
        let declared = &channel.declared;
        let group = declared.group.as_deref();
        if declared.preset.is_none()
            && declared.colour.is_none()
            && (group == Some("Beam")
                || (group == Some("Intensity") && declared.dimming != Dimming::DimmerPack))
        {
            return Function::Other(group.unwrap_or_default().into());
        }
        channel.role()
    };
    assign(channels, historic).as_deref() == Some(beams)
}

fn assign(channels: &[Channel], role_of: impl Fn(&Channel) -> Function) -> Option<Vec<Vec<u16>>> {
    let mut sections: Vec<Section<'_>> = Vec::new();
    let mut names = BTreeSet::new();
    let mut owners = Vec::new();
    for (index, channel) in channels.iter().enumerate() {
        let role = role_of(channel);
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
