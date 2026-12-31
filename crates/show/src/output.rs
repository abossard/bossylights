use crate::{Record, Show};
use alloc::sync::Arc;
use engine_core::{Color, OutputKind, OutputNumber, Rate, Text, UniverseSet};
use serde::{Deserialize, Serialize};

/// An output that the operator wants. The show has it also while its device is not there.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Output {
    /// The number that a command names, from 1. A new output with none gets the first free one.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub number: OutputNumber,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub name: Text,
    /// `None` for an output that has no address yet: it sends nothing.
    pub device: Option<OutputKind>,
    #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
    pub universes: UniverseSet,
    /// `None` for the rate of the device.
    pub rate: Option<Rate>,
    /// The pixel format for DDP, which the output keeps while it sends another type.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ddp_color: Option<Color>,
}

impl Default for Output {
    fn default() -> Self {
        Self {
            number: OutputNumber::FIRST,
            name: Text::default(),
            device: None,
            universes: UniverseSet::default(),
            rate: None,
            ddp_color: None,
        }
    }
}

impl Show {
    /// Each output with its id.
    pub fn outputs(&self) -> impl Iterator<Item = (u32, &Output)> {
        self.of_kind(crate::Kind::Output).filter_map(|(id, is)| {
            if let Record::Output(output) = is {
                Some((id, output))
            } else {
                None
            }
        })
    }

    /// Adds an output of an old show file, with the name of a new one.
    pub fn add_output(&mut self, mut output: Output) {
        output.name = self.output_name(&output);
        let id = self.outputs().map(|(id, _)| id).max().unwrap_or(0) + 1;
        self.add(id, Arc::new(Record::Output(output)));
    }

    /// The first number that no output has.
    pub(crate) fn free_output(&self) -> Option<OutputNumber> {
        (0..)
            .map_while(OutputNumber::from_slot)
            .find(|number| self.outputs().all(|(_, output)| output.number != *number))
    }

    /// The name of the new output `new`. With none it says what its device is, with the first number
    /// from 2 on that makes it other than the names of the show.
    pub(crate) fn output_name(&self, new: &Output) -> Text {
        let name = new.name.trimmed();
        if !name.as_str().is_empty() {
            return name;
        }
        let device = match new.device {
            Some(OutputKind::DmxUsbPro { .. }) => "DMX USB Pro",
            Some(OutputKind::ArtNet { .. }) => "Art-Net node",
            Some(OutputKind::Ddp { .. }) | None => "LED controller",
        };
        let numbered = (2..).map(|n| Text::cut(&alloc::format!("{device} {n}")));
        (core::iter::once(Text::cut(device)).chain(numbered))
            .find(|name| self.outputs().all(|(_, output)| output.name != *name))
            .unwrap_or_default()
    }

    /// This show with `change` made to the device of each output, for an adapter that gets its serial
    /// number. No step of Undo.
    #[must_use]
    pub fn with_devices(&self, change: impl Fn(OutputKind) -> OutputKind) -> Self {
        let mut show = self.clone();
        for is in show.things.values_mut() {
            if let Record::Output(output) = &**is {
                let device = output.device.map(&change);
                if device != output.device {
                    let output = Output {
                        device,
                        ..output.clone()
                    };
                    *is = Arc::new(Record::Output(output));
                }
            }
        }
        show
    }
}
