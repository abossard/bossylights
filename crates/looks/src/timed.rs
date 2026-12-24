//! Compile a Wave and the cue that it reads its colours from.

use crate::compile::{Leaf, Shows, Target as SampleTarget, Timed, WORK_LIMIT, sample_work};
use crate::pattern;
use alloc::boxed::Box;
use alloc::collections::{BTreeMap, BTreeSet};
use alloc::sync::Arc;
use alloc::vec::Vec;
use engine_core::{
    Binding, Definition, Light, LightNumber, Lights, MAX_DEPTH, Node, Refusal, SavedLook, Speed,
};
use rig::{Patch, WaveBinding};

/// The depth of a node and the visits that one sample of it costs.
#[derive(Clone, Copy)]
struct Size {
    depth: usize,
    visits: usize,
}

struct Built {
    node: Node,
    shows: Shows,
    ordered: Vec<u16>,
    /// A matrix repeats the horizontal spread on every row. Other nodes use the whole target.
    columns: Option<u16>,
    size: Size,
}

struct Builder<'a> {
    /// The rows of each look: a Wave uses Cue 1 of a cue stack.
    saved: &'a BTreeMap<u16, Arc<[SavedLook]>>,
    patch: &'a Patch,
    nodes: Vec<Built>,
    leaves: Vec<Leaf>,
    waves: Vec<WaveBinding>,
    /// Cues whose colours this plan reads as swatches, independently of their playable values.
    palettes: BTreeSet<u16>,
    indexed: BTreeMap<u16, usize>,
    path: Vec<u16>,
    bindings: usize,
}

impl Builder<'_> {
    fn visit(&mut self, look: u16) -> Result<usize, Refusal> {
        if self.path.contains(&look) {
            return Err(Refusal::LookCycle);
        }
        if let Some(&index) = self.indexed.get(&look) {
            if self.path.len() + self.built(index)?.size.depth > MAX_DEPTH {
                return Err(Refusal::WorkLimit);
            }
            return Ok(index);
        }
        if self.path.len() == MAX_DEPTH {
            return Err(Refusal::WorkLimit);
        }
        self.path.push(look);
        let saved = self
            .saved
            .get(&look)
            .and_then(|rows| rows.first())
            .ok_or(Refusal::NoSuchLook)?;
        let built = match &saved.definition {
            Definition::Cue(cue) => {
                let leaf = Leaf::new(cue, (None, 0), Speed::Normal, self.patch)?;
                let lights: Box<[(u16, Light)]> = self
                    .patch
                    .cue_lights(cue)?
                    .into_iter()
                    .map(|(run, values)| (run.first().index(), values))
                    .collect();
                let ordered: Vec<u16> = lights.iter().map(|(light, _)| *light).collect();
                self.leaves.push(leaf);
                Built {
                    node: Node::Cue,
                    shows: Shows::Cue(lights),
                    ordered,
                    columns: None,
                    size: Size {
                        depth: 1,
                        visits: 1,
                    },
                }
            }
            Definition::Pattern(pattern) => {
                let palette = pattern::reference(pattern)
                    .map(|look| {
                        self.saved
                            .get(&look)
                            .and_then(|rows| rows.first())
                            .map(|saved| &saved.definition)
                            .ok_or(Refusal::NoSuchLook)
                    })
                    .transpose()?;
                let (node, swatches, wave) = pattern::compile(pattern, palette, self.patch)?;
                let ordered = wave.ordered(self.patch)?;
                let targets = u16::try_from(ordered.len()).map_err(|_| Refusal::WorkLimit)?;
                let columns = Some(wave.stride(targets));
                self.waves.push(wave);
                let palette = pattern::reference(pattern);
                self.palettes.extend(palette);
                Built {
                    node,
                    shows: Shows::Wave(swatches),
                    ordered,
                    columns,
                    size: Size {
                        // A linked palette is an authored leaf, resolved before playback.
                        depth: 1 + usize::from(palette.is_some()),
                        // Each sample visits the Wave and its two neighbouring swatches.
                        visits: 3,
                    },
                }
            }
        };
        self.path.pop();
        if self.path.len() + built.size.depth > MAX_DEPTH {
            return Err(Refusal::WorkLimit);
        }
        self.bindings = limited(self.bindings.checked_add(built.ordered.len()))?;
        let index = self.nodes.len();
        self.nodes.push(built);
        self.indexed.insert(look, index);
        Ok(index)
    }

    fn built(&self, index: usize) -> Result<&Built, Refusal> {
        self.nodes.get(index).ok_or(Refusal::NoSuchLook)
    }
}

fn limited(value: Option<usize>) -> Result<usize, Refusal> {
    value
        .filter(|&value| value <= WORK_LIMIT)
        .ok_or(Refusal::WorkLimit)
}

/// Comparisons for a binary search over a nonempty slice.
fn comparisons(len: usize) -> usize {
    (usize::BITS - len.leading_zeros()) as usize
}

pub(crate) fn compile(
    saved: &BTreeMap<u16, Arc<[SavedLook]>>,
    root: u16,
    patch: &Patch,
    room: usize,
) -> Result<(Timed, usize), Refusal> {
    let mut builder = Builder {
        saved,
        patch,
        nodes: Vec::new(),
        leaves: Vec::new(),
        indexed: BTreeMap::new(),
        palettes: BTreeSet::new(),
        waves: Vec::new(),
        path: Vec::new(),
        bindings: 0,
    };
    let root = builder.visit(root)?;
    let built = builder.built(root)?;
    // Charge the binding search at every visited node, and the sample write and mix
    // for each target light. The front also books event samples for the FIFO prefix.
    let per_light = built.size.visits * (1 + comparisons(builder.nodes.len())) + 2;
    let work = sample_work(built.ordered.len(), per_light)?;

    // The graph, count of bindings and union of targets determine the complete
    // flattened plan size before allocating its per-light binding tables.
    let storage = builder.nodes.len() * size_of::<Node>()
        + (builder.indexed.len() + builder.palettes.len()) * size_of::<u16>()
        + builder.waves.iter().map(WaveBinding::bytes).sum::<usize>()
        + built.ordered.len() * size_of::<SampleTarget>()
        + builder.bindings * size_of::<Binding>()
        + builder.leaves.len() * size_of::<Leaf>()
        + builder
            .leaves
            .iter()
            .map(|leaf| leaf.words.bytes())
            .sum::<usize>();
    if storage > room {
        return Err(Refusal::WorkLimit);
    }
    let mut by_light: BTreeMap<u16, Vec<Binding>> = BTreeMap::new();
    let (mut nodes, mut shows) = (
        Vec::with_capacity(builder.nodes.len()),
        Vec::with_capacity(builder.nodes.len()),
    );
    // the words of every binding, equal words once
    let (mut words, mut kept) = (Vec::new(), BTreeMap::<Vec<Option<u16>>, u32>::new());
    let mut each = Vec::new();
    for (node, built) in builder.nodes.into_iter().enumerate() {
        nodes.push(built.node);
        let targets = u16::try_from(built.ordered.len()).map_err(|_| Refusal::WorkLimit)?;
        let count = built.columns.unwrap_or(targets);
        let node = u32::try_from(node).map_err(|_| Refusal::WorkLimit)?;
        for (index, light) in (0..targets).zip(built.ordered) {
            let fields = LightNumber::new(light, Lights::MOST)
                .and_then(|light| patch.fields(light))
                .ok_or(Refusal::NoSuchLight)?;
            each.clear();
            built.shows.words(light, fields, &mut each);
            let start = match kept.get(&each) {
                Some(&start) => start,
                None => {
                    let start = u32::try_from(words.len()).map_err(|_| Refusal::WorkLimit)?;
                    words.extend_from_slice(&each);
                    kept.insert(each.clone(), start);
                    start
                }
            };
            by_light.entry(light).or_default().push(Binding {
                node,
                index: index % count,
                count,
                words: start,
            });
        }
        shows.push(built.shows);
    }
    let targets = by_light
        .into_iter()
        .map(|(light, bindings)| SampleTarget {
            light,
            bindings: bindings.into_boxed_slice(),
        })
        .collect();
    Ok((
        Timed {
            root,
            saved: builder.indexed.into_keys().collect(),
            palettes: builder.palettes.into_iter().collect(),
            nodes: nodes.into_boxed_slice(),
            shows: shows.into_boxed_slice(),
            targets,
            words: words.into_boxed_slice(),
            leaves: builder.leaves.into_boxed_slice(),
            waves: builder.waves.into_boxed_slice(),
        },
        work,
    ))
}
