//! The DMX USB Pro adapters by number. The show has the USB serial number of an adapter, so an
//! output always uses the same one. The old window and an old show file have its number: its place
//! among all adapters that are found or in the show.

use ::show::Show;
use engine_core::{Adapter, OutputKind, Serial};

/// The serial number of each adapter that is found or in the show, in their order. An empty text for
/// one that has none.
#[derive(Clone, Default, PartialEq)]
pub(crate) struct Adapters(Vec<Serial>);

impl Adapters {
    pub(crate) fn of(found: &[Serial], outputs: impl Iterator<Item = OutputKind>) -> Self {
        let mut all = found.to_vec();
        for kind in outputs {
            if let OutputKind::DmxUsbPro {
                adapter: Adapter::Serial(serial),
            } = kind
                && !all.contains(&serial)
            {
                all.push(serial);
            }
        }
        all.sort_by(|a, b| a.as_str().cmp(b.as_str()));
        Self(all)
    }

    /// The number of the last one of `found`, 0 when there is none.
    pub(crate) fn last(&self, found: &[Serial]) -> u8 {
        let last = self.0.iter().rposition(|serial| found.contains(serial));
        last.map_or(0, |at| u8::try_from(at + 1).unwrap_or(u8::MAX))
    }

    /// `kind` as the show has it: an adapter by its serial number. An adapter that is not in the list,
    /// or has no serial number, keeps its number.
    pub(crate) fn by_serial(&self, kind: OutputKind) -> OutputKind {
        match kind {
            OutputKind::DmxUsbPro {
                adapter: Adapter::Place(place),
            } => (self.0.get(usize::from(place.get() - 1)))
                .filter(|serial| **serial != Serial::default())
                .map_or(kind, |serial| OutputKind::DmxUsbPro {
                    adapter: Adapter::Serial(*serial),
                }),
            OutputKind::DmxUsbPro { .. } | OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } => {
                kind
            }
        }
    }

    /// `kind` as the old window names it: an adapter by its number.
    pub(crate) fn by_number(&self, kind: OutputKind) -> OutputKind {
        let number = |serial| {
            let at = self.0.iter().position(|each| *each == serial)?;
            Adapter::try_from(u8::try_from(at + 1).ok()?).ok()
        };
        match kind {
            OutputKind::DmxUsbPro {
                adapter: Adapter::Serial(serial),
            } => number(serial).map_or(kind, |adapter| OutputKind::DmxUsbPro { adapter }),
            OutputKind::DmxUsbPro { .. } | OutputKind::Ddp { .. } | OutputKind::ArtNet { .. } => {
                kind
            }
        }
    }
}

/// `kinds` with the serial number of each adapter in the place of its number. `show` has the outputs
/// of the show. It asks the system for its ports: call it on the blocking pool.
pub(crate) fn named(mut kinds: Vec<OutputKind>, show: Vec<OutputKind>) -> Vec<OutputKind> {
    if kinds.iter().any(numbered) {
        let outputs = kinds.iter().copied().chain(show);
        let all = Adapters::of(&outputs::dmx_usb_pro::found(), outputs);
        for kind in &mut kinds {
            *kind = all.by_serial(*kind);
        }
    }
    kinds
}

/// The device of each output of `show`.
pub(crate) fn outputs_of(show: &Show) -> impl Iterator<Item = OutputKind> {
    show.outputs().filter_map(|(_, output)| output.device)
}

/// Whether `kind` has an adapter by its number.
pub(crate) const fn numbered(kind: &OutputKind) -> bool {
    matches!(
        kind,
        OutputKind::DmxUsbPro {
            adapter: Adapter::Place(_)
        }
    )
}
