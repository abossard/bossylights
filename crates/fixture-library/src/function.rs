//! A channel role from its QXF declarations and what its mode says it dims.

use crate::model::{Channel, Declared, Dimming, Direction, Function};
use alloc::string::String;

impl Channel {
    /// The declared colour, else preset, else group. A Smoke or Hazer dimmer preset
    /// controls light only on a plain byte sharing a head or beam section with an emitter,
    /// or on a plain byte in a mode with neither and an emitter. On a dimmer pack the
    /// Intensity group dims.
    #[must_use]
    pub fn role(&self) -> Function {
        let declared = &self.declared;
        if declared.dimming == Dimming::Band {
            return Function::Dimmer;
        }
        if let Some(colour) = &declared.colour {
            return colour.clone();
        }
        if let Some(preset) = &declared.preset {
            return match from_preset(preset_stem(preset)) {
                Some(Function::Dimmer) if declared.dimming == Dimming::Fog => {
                    Function::Other(preset.clone())
                }
                Some(function) => function,
                None => Function::Other(preset.clone()),
            };
        }
        let Some(group) = declared.group.as_deref() else {
            // A channel without a group keeps its name.
            return Function::Other(self.name.clone());
        };
        match group {
            "Intensity" => crate::group::intensity(self),
            "Beam" => crate::group::beam(self),
            "Pan" => Function::Pan,
            "Tilt" => Function::Tilt,
            "Colour" => Function::ColorWheel,
            "Gobo" => Function::Gobo,
            "Shutter" => crate::group::shutter(self),
            "Speed" => Function::Speed,
            "Effect" => Function::Effect,
            "Prism" => Function::Prism,
            "Maintenance" => Function::Control,
            "Nothing" => Function::NoFunction,
            group => Function::Other(group.into()),
        }
    }

    /// On a Smoke or Hazer fixture, a channel with steps or without an emitter beside it
    /// (in its head or beam section, in its mode when it has neither): it runs fog or haze,
    /// never light.
    #[must_use]
    pub fn runs_fog(&self) -> bool {
        self.declared.dimming == Dimming::Fog
    }

    /// Whether the channel can turn a laser on, which can hurt eyes: any channel of a Laser
    /// fixture, a name with a laser, or a range with a laser. Only the operator sets it, in
    /// Channels. A gobo with the name Laser is a pattern.
    #[must_use]
    pub fn drives_a_laser(&self) -> bool {
        // no copy of a name: a patch asks this of each of its channels
        let names = |text: &str| {
            text.split(|c: char| !c.is_alphanumeric())
                .any(|w| w.eq_ignore_ascii_case("laser") || w.eq_ignore_ascii_case("lasers"))
        };
        self.declared.dimming == Dimming::Laser
            || names(&self.name)
            || (!self.is_of_a_gobo() && self.ranges.iter().any(|r| names(&r.label)))
    }

    /// Whether the channel takes light away, so 0 is white: cyan, magenta or yellow, but not
    /// the LED of such a colour beside red, green and blue.
    #[must_use]
    pub fn filters(&self) -> bool {
        self.declared.dimming != Dimming::Led
            && matches!(
                self.role(),
                Function::Cyan | Function::Magenta | Function::Yellow
            )
    }

    /// In the Gobo group: its ranges name patterns.
    pub(crate) fn is_of_a_gobo(&self) -> bool {
        self.declared.pairing_group() == Some("Gobo")
    }

    /// Never moves unless a cue stack or a hand sets it (`docs/design/theory.md`): fog or haze, an intensity
    /// the file does not show to dim light (a smoke machine's fog volume beside its LEDs:
    /// declared in the Intensity group, see `group::intensity`), strobe and shutter, effects (macros, auto programs, sound, and frost where QLC+ files it as an
    /// effect), maintenance (reset, lamp). From the role and the fog rule, never a name.
    #[must_use]
    pub fn guarded(&self) -> bool {
        self.runs_fog()
            || match self.role() {
                Function::Strobe | Function::Shutter | Function::Effect | Function::Control => true,
                // an Intensity group the reader could not show to dim light: asked of the
                // declaration, never of a name (`Other` also holds presets and names)
                Function::Other(_) => {
                    self.declared.preset.is_none()
                        && self.declared.group.as_deref() == Some("Intensity")
                }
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
                | Function::ColorTemperature
                | Function::Pan
                | Function::Tilt
                | Function::Zoom
                | Function::Focus
                | Function::Iris
                | Function::Frost
                | Function::Gobo
                | Function::ColorWheel
                | Function::Prism
                | Function::Speed
                | Function::NoFunction => false,
            }
    }

    /// A dimmer preset that runs fog, not light: on Smoke and Hazer, see `role`.
    #[must_use]
    pub fn is_fog_dimmer(&self) -> bool {
        self.declared.pairing_family().as_deref() == Some("IntensityDimmer")
            && matches!(self.role(), Function::Other(_))
    }
}

impl Declared {
    /// The channel preset without its optional `Fine` suffix.
    #[must_use]
    pub fn preset_stem(&self) -> Option<&str> {
        self.preset.as_deref().map(preset_stem)
    }

    /// The control a fine byte's preset names, to find its coarse: the preset without its
    /// `Fine`, the way it runs (`SlowFast`, ...) and `Master`, with QLC+'s X and Y axis
    /// aliases taken as pan and tilt. Not the `Function`: an X axis does not point a beam
    /// (`role` says Other), yet its fine joins it as a pan fine joins pan.
    #[must_use]
    pub fn pairing_family(&self) -> Option<String> {
        let stem = self.preset_stem()?;
        let stem = [
            "SlowFast", "FastSlow", "SmallBig", "BigSmall", "NearFar", "FarNear", "MinToMax",
            "MaxToMin",
        ]
        .into_iter()
        .find_map(|way| stem.strip_suffix(way))
        .unwrap_or(stem);
        Some(
            stem.replace("Master", "")
                .replace("PositionXAxis", "PositionPan")
                .replace("PositionYAxis", "PositionTilt"),
        )
    }

    /// The QLC+ group of the channel: its `<Group>`, else the group its preset belongs to.
    #[must_use]
    pub fn pairing_group(&self) -> Option<&str> {
        self.group
            .as_deref()
            .or_else(|| self.preset_stem().and_then(preset_group))
    }

    /// A preset for the index (position) of a wheel, not its slots.
    #[must_use]
    pub fn is_index_preset(&self) -> bool {
        self.preset_stem().is_some_and(|s| s.ends_with("Index"))
    }

    /// The emitted or subtractive colour, from `<Colour>` first, then the Intensity preset.
    #[must_use]
    pub fn emitter_colour(&self) -> Option<Function> {
        self.colour
            .clone()
            .or_else(|| preset_colour(self.preset_stem()?))
    }
}

fn preset_stem(preset: &str) -> &str {
    preset.strip_suffix("Fine").unwrap_or(preset)
}

/// The QLC+ group of a preset, for a channel without an explicit group.
fn preset_group(stem: &str) -> Option<&'static str> {
    match stem {
        "PositionXAxis" => Some("Pan"),
        "PositionYAxis" => Some("Tilt"),
        "NoFunction" => Some("Nothing"),
        _ => [
            ("Intensity", "Intensity"),
            ("PositionPan", "Pan"),
            ("PositionTilt", "Tilt"),
            ("Speed", "Speed"),
            ("Color", "Colour"),
            ("Gobo", "Gobo"),
            ("Shutter", "Shutter"),
            ("Beam", "Beam"),
            ("Prism", "Prism"),
        ]
        .into_iter()
        .find_map(|(prefix, group)| stem.starts_with(prefix).then_some(group)),
    }
}

fn preset_colour(stem: &str) -> Option<Function> {
    stem.strip_prefix("Intensity").and_then(colour_of)
}

/// The colour named by a QLC+ `<Colour>` child or an `Intensity` colour preset.
pub(crate) fn colour_of(name: &str) -> Option<Function> {
    let colour = match name {
        "Red" => Function::Red,
        "Green" => Function::Green,
        "Blue" => Function::Blue,
        "Cyan" => Function::Cyan,
        "Magenta" => Function::Magenta,
        "Yellow" => Function::Yellow,
        "Amber" => Function::Amber,
        "White" => Function::White,
        "UV" => Function::Uv,
        "Indigo" => Function::Indigo,
        "Lime" => Function::Lime,
        _ => return None,
    };
    Some(colour)
}

/// A QLC+ channel preset (`engine/src/qlcchannel.h`), every one of them, without its
/// `Fine` ending. `None` when the list does not know it.
fn from_preset(stem: &str) -> Option<Function> {
    let function = match stem {
        "IntensityMasterDimmer" | "IntensityDimmer" => Function::Dimmer,
        "IntensityHue" => Function::Hue,
        "IntensitySaturation" => Function::Saturation,
        "IntensityLightness" => Function::Lightness,
        "IntensityValue" => Function::Value,
        "PositionPan" => Function::Pan,
        "PositionTilt" => Function::Tilt,
        // Other on purpose: the X or Y of a laser or an effect, not where a beam points.
        // QLC+ itself gives them no pan or tilt meaning.
        "PositionXAxis" | "PositionYAxis" => return None,
        "SpeedPanSlowFast"
        | "SpeedPanFastSlow"
        | "SpeedTiltSlowFast"
        | "SpeedTiltFastSlow"
        | "SpeedPanTiltSlowFast"
        | "SpeedPanTiltFastSlow" => Function::Speed,
        "ColorMacro" | "ColorWheel" => Function::ColorWheel,
        // Other on purpose: one channel that picks a whole colour, two channels in the
        // library. Nothing says how its values map to red, green and blue.
        "ColorRGBMixer" => return None,
        "ColorCTOMixer" | "ColorCTCMixer" | "ColorCTBMixer" => Function::ColorTemperature,
        "GoboWheel" | "GoboIndex" => Function::Gobo,
        "ShutterStrobeSlowFast" | "ShutterStrobeFastSlow" => Function::Strobe,
        "ShutterIrisMinToMax" | "ShutterIrisMaxToMin" | "ShutterIris" => Function::Iris,
        "BeamFocusNearFar" | "BeamFocusFarNear" | "BeamFocus" => Function::Focus,
        "BeamZoomSmallBig" | "BeamZoomBigSmall" | "BeamZoom" => Function::Zoom,
        "PrismRotationSlowFast" | "PrismRotationFastSlow" => Function::Prism,
        "NoFunction" => Function::NoFunction,
        _ => return preset_colour(stem),
    };
    Some(function)
}

/// Which way a channel preset's values run. Only the presets that say it, and never a
/// fine byte: it runs as its coarse byte.
pub fn direction_of(preset: &str) -> Option<Direction> {
    match preset {
        "SpeedPanSlowFast"
        | "SpeedTiltSlowFast"
        | "SpeedPanTiltSlowFast"
        | "ShutterStrobeSlowFast"
        | "ShutterIrisMinToMax"
        | "BeamFocusNearFar"
        | "BeamZoomSmallBig"
        | "PrismRotationSlowFast" => Some(Direction::Up),
        "SpeedPanFastSlow"
        | "SpeedTiltFastSlow"
        | "SpeedPanTiltFastSlow"
        | "ShutterStrobeFastSlow"
        | "ShutterIrisMaxToMin"
        | "BeamFocusFarNear"
        | "BeamZoomBigSmall"
        | "PrismRotationFastSlow" => Some(Direction::Down),
        _ => None,
    }
}
