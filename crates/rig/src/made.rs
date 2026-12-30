//! A fixture type that the operator made, as the library has its types: so the desk treats it as each
//! other type.

use alloc::string::ToString;
use engine_core::{MadeChannel, Work};
use fixture_library::{Channel, Fixture, Kind};

/// The maker of each type that the operator made.
pub const MADE_HERE: &str = "User fixtures";
/// The name of the only mode of such a type.
pub const MADE_MODE: &str = "Channels";

/// How a definition file says the work of a channel.
enum Said {
    Preset(&'static str),
    Group(&'static str),
    Nothing,
}

/// The word for `work` when the channel has no name, and how a definition file says it.
const fn said(work: Work) -> (&'static str, Said) {
    match work {
        Work::NotUsed => ("Not used", Said::Preset("NoFunction")),
        Work::Dimmer => ("Dimmer", Said::Preset("IntensityDimmer")),
        Work::Strobe => ("Strobe", Said::Preset("ShutterStrobeSlowFast")),
        Work::Red => ("Red", Said::Preset("IntensityRed")),
        Work::Green => ("Green", Said::Preset("IntensityGreen")),
        Work::Blue => ("Blue", Said::Preset("IntensityBlue")),
        Work::White => ("White", Said::Preset("IntensityWhite")),
        Work::Amber => ("Amber", Said::Preset("IntensityAmber")),
        Work::Uv => ("UV", Said::Preset("IntensityUV")),
        Work::Lime => ("Lime", Said::Preset("IntensityLime")),
        Work::Cyan => ("Cyan", Said::Preset("IntensityCyan")),
        Work::Magenta => ("Magenta", Said::Preset("IntensityMagenta")),
        Work::Yellow => ("Yellow", Said::Preset("IntensityYellow")),
        Work::ColourWheel => ("Colour wheel", Said::Preset("ColorWheel")),
        Work::Pan => ("Pan", Said::Preset("PositionPan")),
        Work::PanFine => ("Pan fine", Said::Preset("PositionPanFine")),
        Work::Tilt => ("Tilt", Said::Preset("PositionTilt")),
        Work::TiltFine => ("Tilt fine", Said::Preset("PositionTiltFine")),
        Work::Speed => ("Speed", Said::Preset("SpeedPanTiltFastSlow")),
        Work::Gobo => ("Gobo", Said::Preset("GoboWheel")),
        Work::Prism => ("Prism", Said::Group("Prism")),
        Work::Focus => ("Focus", Said::Preset("BeamFocus")),
        Work::Zoom => ("Zoom", Said::Preset("BeamZoom")),
        Work::Iris => ("Iris", Said::Preset("ShutterIris")),
        Work::Frost => ("Frost", Said::Group("Beam")),
        Work::Program => ("Program", Said::Group("Effect")),
        Work::Haze => ("Haze", Said::Preset("IntensityDimmer")),
        Work::Control => ("Control", Said::Group("Maintenance")),
        Work::Unknown => ("Unknown", Said::Nothing),
    }
}

fn channel(of: &MadeChannel) -> Channel {
    let (word, said) = said(of.does);
    // The library finds a frost by the name of its channel, so this one keeps its word.
    let own = of.name.as_ref().filter(|_| of.does != Work::Frost);
    let name = own.map_or(word, |name| name.as_str()).to_string();
    let channel = match said {
        Said::Preset(preset) => Channel::declared(name, Some(preset), None),
        Said::Group(group) => Channel::declared(name, None, Some(group)),
        Said::Nothing => Channel::declared(name, None, None),
    };
    if of.does == Work::Haze {
        channel.of_fog()
    } else {
        channel
    }
}

/// The type `name` with `channels`.
#[must_use]
pub fn made(name: &str, channels: &[MadeChannel]) -> Fixture {
    let has = |works: &[Work]| channels.iter().any(|channel| works.contains(&channel.does));
    let kind = if has(&[Work::Pan, Work::Tilt]) {
        Kind::MovingHead
    } else if has(&[Work::Red, Work::Cyan, Work::ColourWheel]) {
        Kind::ColorChanger
    } else if has(&[Work::Haze]) {
        Kind::Hazer
    } else if has(&[Work::Dimmer]) {
        Kind::Dimmer
    } else {
        Kind::Other
    };
    let channels = channels.iter().map(channel).collect();
    Fixture::made((MADE_HERE, name, MADE_MODE), kind, channels)
}
