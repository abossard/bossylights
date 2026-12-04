//! Bounds for original input detail. Admission measures names and values without copying.
//! One cutoff has one copy budget, shared by successful calls and refusals.
use crate::{
    kernel::Value,
    machine::{MOST_COMMANDS, MOST_INPUT_ADDRESS_BYTES},
};

pub const NODES: usize = 8192;
const DEPTH: usize = 64;
pub const PACKET_UNITS: usize = 1 + MOST_COMMANDS + NODES + MOST_INPUT_ADDRESS_BYTES;
pub const COPY_UNITS: usize = 2 * PACKET_UNITS;

#[derive(Clone, Default)]
pub(crate) struct Detail {
    sizes: Option<Vec<usize>>,
    pub packet: Vec<(String, Value)>,
    pub reported_loss: bool,
}
impl Detail {
    pub fn prepare<'a>(
        items: impl ExactSizeIterator<Item = (&'a str, &'a Value)> + Clone,
        left: usize,
    ) -> (Self, usize) {
        let mut bytes = MOST_INPUT_ADDRESS_BYTES;
        let mut nodes = NODES;
        fn value(v: &Value, d: usize, nodes: &mut usize, bytes: &mut usize) -> Option<()> {
            if d == 0 {
                return None;
            }
            *nodes = nodes.checked_sub(1)?;
            match v {
                Value::Arr(a) => {
                    if a.len() > *nodes {
                        return None;
                    }
                    for v in a {
                        value(v, d - 1, nodes, bytes)?;
                    }
                }
                Value::Rec(r) => {
                    if r.len() > *nodes {
                        return None;
                    }
                    for (key, v) in r {
                        *bytes = bytes.checked_sub(key.len())?;
                        value(v, d - 1, nodes, bytes)?;
                    }
                }
                Value::Variant(k, v) => {
                    *bytes = bytes.checked_sub(k.len())?;
                    value(v, d - 1, nodes, bytes)?;
                }
                _ => (),
            }
            Some(())
        }
        if left == 0 || items.len() > MOST_COMMANDS {
            return (Self::default(), 0);
        }
        let sizes: Option<Vec<_>> = items
            .clone()
            .map(|(address, v)| {
                let start = bytes + nodes;
                bytes = bytes.checked_sub(address.len())?;
                value(v, DEPTH, &mut nodes, &mut bytes)?;
                Some(1 + start - bytes - nodes)
            })
            .collect();
        let Some(sizes) = sizes else {
            return (Self::default(), 0);
        };
        let used = 1 + sizes.iter().sum::<usize>();
        if used > left {
            return (Self::default(), 0);
        }
        let packet = items.map(|(p, v)| (p.to_owned(), v.clone())).collect();
        (
            Self {
                sizes: Some(sizes),
                packet,
                reported_loss: false,
            },
            used,
        )
    }
    pub fn units(&self, index: Option<usize>, bundle: bool) -> Option<usize> {
        let sizes = self.sizes.as_ref()?;
        if bundle {
            Some(1 + sizes.iter().sum::<usize>())
        } else {
            sizes.get(index.unwrap_or(0)).copied()
        }
    }
}
