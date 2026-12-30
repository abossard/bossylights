//! The fixture library of this engine: the definitions in the `--fixtures` folder, read
//! once on threads of their own, and the answers to `Search`, `Types` and `Fixture`.
//!
//! ```text
//! start(folder) --> threads "fixtures": every .qxf under the folder --> watch<Shelf> --> each connection
//! ```
//!
//! Neither the tick thread nor the API thread reads a file or parses one. A file that
//! cannot be read counts as a failure on the shelf; the engine runs on.

use engine_core::{Refusal, Text};
use fixture_library::{
    Channel, Fixture, Function, Kind, LeftOut, MOST_BYTES, Problem, Warning, parse, search,
};
use rig::ControlLines;
use std::collections::{BTreeSet, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread;
use tokio::sync::watch;
use wire::{
    FixtureKind, FixtureType, LeftOutLayout, Library, MATCHES, Match, ModeChannels, ModeSize,
    NamedChannel, Reply,
};

/// Where reading the folder is, and what it read.
#[derive(Debug)]
pub enum Shelf {
    NoFolder,
    Reading,
    CannotOpen,
    Read {
        fixtures: Vec<Fixture>,
        /// The files under the folder that could not be read, and the modes of the other ones.
        failed: usize,
        /// The answer to `Types`.
        types: Option<String>,
    },
}

/// Starts reading `folder` on threads of their own. The shelf says `Reading` until it is
/// done; with no folder it says `NoFolder`.
pub fn start(folder: Option<PathBuf>) -> watch::Receiver<Arc<Shelf>> {
    let Some(folder) = folder else {
        return watch::channel(Arc::new(Shelf::NoFolder)).1;
    };
    let (shelve, shelf) = watch::channel(Arc::new(Shelf::Reading));
    let reader = Arc::new(shelve);
    let failed = Arc::clone(&reader);
    let started = thread::Builder::new()
        .name("fixtures".into())
        .spawn(move || {
            let shelf = match read(&folder, |_| true) {
                None => Shelf::CannotOpen,
                Some((fixtures, failed)) => Shelf::Read {
                    types: types(&fixtures),
                    fixtures,
                    failed,
                },
            };
            reader.send_replace(Arc::new(shelf))
        });
    if started.is_err() {
        failed.send_replace(Arc::new(Shelf::CannotOpen));
    }
    shelf
}

/// Reads every `.qxf` file under `folder` whose bytes are `wanted`, in the order of their names:
/// the fixtures and the failures of the shelf. `None` when the folder cannot be listed.
fn read(folder: &Path, wanted: impl Fn(&[u8]) -> bool + Sync) -> Option<(Vec<Fixture>, usize)> {
    let mut paths = Vec::new();
    let mut unlisted = 0;
    files(folder, &mut paths, &mut unlisted).ok()?;
    paths.sort();
    let files = read_files(&paths, folder, wanted);
    Some(shelve(files, unlisted))
}

/// The definitions under `folder` of the makers and models `types`, as the shelf has them: of two
/// files with the same maker and model the first by name. The show opens with them before the
/// shelf is read, so only a file that can be one of them is parsed. A file that cannot be read is
/// a failure on the shelf, and none here.
pub(crate) fn of_types(folder: &Path, types: &BTreeSet<(String, String)>) -> Vec<Fixture> {
    if types.is_empty() {
        return Vec::new();
    }
    let one_of_them = |bytes: &[u8]| {
        str::from_utf8(bytes).is_ok_and(|text| types.iter().any(|of| can_be(text, of)))
    };
    read(folder, one_of_them).map_or_else(Vec::new, |(mut fixtures, _)| {
        fixtures.retain(|f| types.contains(&(f.maker.clone(), f.model.clone())));
        fixtures
    })
}

/// Whether the definition `text` can be of `maker` and `model`: it has each run of their ASCII
/// letters and digits. All other characters can have another form in the file, such as `&amp;`,
/// and so can each character of a file with a number for one, such as `&#65;`.
fn can_be(text: &str, (maker, model): &(String, String)) -> bool {
    let has = |name: &str| {
        name.split(|c: char| !c.is_ascii_alphanumeric())
            .all(|run| text.contains(run))
    };
    text.contains("&#") || (has(maker) && has(model))
}

/// The threads for each core that read the files. Measured with 1,782 files and 10 cores
/// (LIBRARY-FAST): 2 is as fast as 1 or 4 with no other load, and at load 80 it is faster
/// than 1 and more steady than 4.
const THREADS: usize = 2;

/// A file under the folder: its fixture, or the failures that it counts.
type FileRead = Result<Fixture, usize>;

/// Reads the files at `paths` on some threads: what each gives, in the order of `paths`, when its
/// bytes are `wanted` or cannot be read. This thread reads too, so it reads all of them when the
/// system gives no other thread.
fn read_files(
    paths: &[PathBuf],
    folder: &Path,
    wanted: impl Fn(&[u8]) -> bool + Sync,
) -> Vec<FileRead> {
    let done: Vec<OnceLock<FileRead>> = paths.iter().map(|_| OnceLock::new()).collect();
    let next = AtomicUsize::new(0);
    let work = || {
        loop {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let (Some(path), Some(place)) = (paths.get(at), done.get(at)) else {
                return;
            };
            let fixture = match bytes(path) {
                Some(bytes) if !wanted(&bytes) => continue,
                Some(bytes) => fixture(&name(folder, path), &bytes),
                None => Err(1),
            };
            let _ = place.set(fixture);
        }
    };
    let threads = thread::available_parallelism().map_or(1, |cores| THREADS * cores.get());
    thread::scope(|scope| {
        for _ in 1..threads.min(paths.len()) {
            let reader = thread::Builder::new().name("fixtures".into());
            let _ = reader.spawn_scoped(scope, work);
        }
        work();
    });
    done.into_iter().filter_map(OnceLock::into_inner).collect()
}

/// Parses the `bytes` of the file named `file` on the shelf. A refused mode counts 1, whether or
/// not the file's other modes are read.
fn fixture(file: &str, bytes: &[u8]) -> FileRead {
    parse(file, bytes).map_err(|error| {
        if let Problem::NoModeKept(modes) = &error.problem {
            modes.len()
        } else {
            1
        }
    })
}

/// The name of the file at `path` on the shelf: under `folder`, with `/` between folders.
fn name(folder: &Path, path: &Path) -> String {
    let under = path.strip_prefix(folder).unwrap_or(path);
    under
        .components()
        .map(|part| part.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

/// The bytes of the file at `path`. Only a file is opened: a named pipe or a device could
/// keep the reader waiting for ever. A file larger than a definition may be is not read;
/// one that grows while it is read is read one byte past the most, which `parse` refuses.
fn bytes(path: &Path) -> Option<Vec<u8>> {
    let size = fs::metadata(path).ok()?;
    let most = u64::try_from(MOST_BYTES).unwrap_or(u64::MAX);
    if !size.is_file() || size.len() > most {
        return None;
    }
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(most.saturating_add(1))
        .read_to_end(&mut bytes)
        .ok()?;
    Some(bytes)
}

/// Every `.qxf` file under `dir` into `found`; a folder below it that cannot be listed
/// counts in `unlisted`. Fails only when `dir` itself cannot be listed.
fn files(dir: &Path, found: &mut Vec<PathBuf>, unlisted: &mut usize) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            if files(&path, found, unlisted).is_err() {
                *unlisted += 1;
            }
        } else if path.extension().is_some_and(|e| e == "qxf") {
            found.push(path);
        }
    }
    Ok(())
}

/// The fixtures and the number of failures of what `files` gave, in their order: of two files with
/// the same maker and model the first one is on the shelf.
fn shelve(files: Vec<FileRead>, unlisted: usize) -> (Vec<Fixture>, usize) {
    let mut fixtures = Vec::new();
    let mut failed = unlisted;
    // Each maker and model on the shelf.
    let mut shelved: HashSet<(String, String)> = HashSet::new();
    for read in files {
        match read {
            Ok(fixture) => {
                failed += fixture.refused.len();
                if askable(&fixture)
                    && shelved.insert((fixture.maker.clone(), fixture.model.clone()))
                {
                    fixtures.push(fixture);
                } else {
                    failed += 1;
                }
            }
            Err(count) => failed += count,
        }
    }
    (fixtures, failed)
}

/// Whether `Fixture` can ask for `fixture` by maker and model: neither is longer than a client
/// may send.
fn askable(fixture: &Fixture) -> bool {
    [&fixture.maker, &fixture.model]
        .into_iter()
        .all(|text| Text::new(text).is_some())
}

impl Shelf {
    /// What the state shows.
    pub fn library(&self) -> Library {
        let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
        match self {
            Self::NoFolder => Library::NoFolder,
            Self::Reading => Library::Reading,
            Self::CannotOpen => Library::CannotOpen,
            Self::Read {
                fixtures, failed, ..
            } => Library::Read {
                read: count(fixtures.len()),
                failed: count(*failed),
            },
        }
    }

    /// The fixtures read, by maker and model. Empty while there are none.
    pub(crate) fn fixtures(&self) -> &[Fixture] {
        match self {
            Self::Read { fixtures, .. } => fixtures,
            Self::NoFolder | Self::Reading | Self::CannotOpen => &[],
        }
    }

    /// `Found`: the best matches of `text`, each mode with its number of channels.
    pub fn found(&self, text: &str) -> Option<String> {
        let found: Vec<&Fixture> = search(self.fixtures(), text)
            .into_iter()
            .take(MATCHES)
            .collect();
        let sizes: Vec<Vec<ModeSize>> = found.iter().map(|fixture| sizes(fixture)).collect();
        let fixtures: Vec<Match> = found
            .iter()
            .zip(&sizes)
            .map(|(fixture, modes)| Match {
                maker: &fixture.maker,
                model: &fixture.model,
                kind: kind(&fixture.kind),
                modes,
            })
            .collect();
        json(&Reply::Found {
            fixtures: &fixtures,
        })
    }

    /// `Types`: each fixture read, by maker and model.
    pub fn types(&self) -> Option<String> {
        match self {
            Self::Read { types, .. } => types.clone(),
            Self::NoFolder | Self::Reading | Self::CannotOpen => json(&Reply::Types { types: &[] }),
        }
    }

    /// `Fixture`: its modes, each channel by name and function. `NoSuchFixture` when no
    /// fixture has exactly this maker and model.
    pub fn fixture(&self, maker: &str, model: &str, lines: &ControlLines) -> Option<String> {
        let Some(fixture) = (self.fixtures().iter())
            .find(|fixture| fixture.maker == maker && fixture.model == model)
        else {
            return json(&Reply::Refused {
                reason: Refusal::NoSuchFixture,
            });
        };
        let roles: Vec<Vec<Function>> = (fixture.modes.iter())
            .map(|mode| mode.channels.iter().map(Channel::role).collect())
            .collect();
        let channels: Vec<Vec<NamedChannel>> = (fixture.modes.iter())
            .zip(&roles)
            .map(|(mode, roles)| {
                (mode.channels.iter())
                    .zip(roles)
                    .map(|(channel, role)| NamedChannel {
                        name: &channel.name,
                        function: wire::function(role),
                    })
                    .collect()
            })
            .collect();
        let modes: Vec<ModeChannels> = (fixture.modes.iter())
            .zip(&channels)
            .map(|(mode, channels)| ModeChannels {
                name: &mode.name,
                channels,
                left_out: left_out(&fixture.warnings, &mode.name),
            })
            .collect();
        let takes = |mode| wire::taken(&rig::properties_in(mode, lines), lines);
        let takes: Vec<_> = fixture.modes.iter().map(takes).collect();
        json(&Reply::Fixture {
            maker: &fixture.maker,
            model: &fixture.model,
            kind: kind(&fixture.kind),
            modes: &modes,
            takes: &takes,
        })
    }
}

/// The answer to `Types` for `fixtures`.
fn types(fixtures: &[Fixture]) -> Option<String> {
    let mut fixtures: Vec<&Fixture> = fixtures.iter().collect();
    fixtures.sort_unstable_by_key(|fixture| (&fixture.maker, &fixture.model));
    let sizes: Vec<Vec<ModeSize>> = fixtures.iter().map(|fixture| sizes(fixture)).collect();
    let types: Vec<FixtureType> = (fixtures.iter())
        .zip(&sizes)
        .map(|(fixture, modes)| FixtureType {
            maker: &fixture.maker,
            model: &fixture.model,
            kind: fixture.kind.name(),
            modes,
            mode: (fixture.modes.iter())
                .position(rig::has_dimmer_and_colours)
                .unwrap_or(0),
        })
        .collect();
    json(&Reply::Types { types: &types })
}

/// Each mode of `fixture` with its number of channels.
fn sizes(fixture: &Fixture) -> Vec<ModeSize<'_>> {
    (fixture.modes.iter())
        .map(|mode| ModeSize {
            name: &mode.name,
            channels: u16::try_from(mode.channels.len()).unwrap_or(u16::MAX),
        })
        .collect()
}

/// A reply is plain numbers and text: this does not fail.
fn json(reply: &Reply) -> Option<String> {
    serde_json::to_string(reply).ok()
}

/// The grid the definition gives `mode`, when it was left out.
fn left_out(warnings: &[Warning], mode: &str) -> Option<LeftOutLayout> {
    warnings
        .iter()
        .find(|warning| warning.mode == mode)
        .map(|warning| match warning.left_out {
            LeftOut::Layout { layout, heads } => LeftOutLayout {
                width: layout.width,
                height: layout.height,
                heads,
            },
        })
}

fn kind(kind: &Kind) -> FixtureKind<'_> {
    match kind {
        Kind::ColorChanger => FixtureKind::ColorChanger,
        Kind::Dimmer => FixtureKind::Dimmer,
        Kind::Effect => FixtureKind::Effect,
        Kind::Fan => FixtureKind::Fan,
        Kind::Flower => FixtureKind::Flower,
        Kind::Hazer => FixtureKind::Hazer,
        Kind::Laser => FixtureKind::Laser,
        Kind::LedBarBeams => FixtureKind::LedBarBeams,
        Kind::LedBarPixels => FixtureKind::LedBarPixels,
        Kind::MovingHead => FixtureKind::MovingHead,
        Kind::Other => FixtureKind::Other,
        Kind::Scanner => FixtureKind::Scanner,
        Kind::Smoke => FixtureKind::Smoke,
        Kind::Strobe => FixtureKind::Strobe,
        Kind::Unlisted(name) => FixtureKind::Unlisted { name },
    }
}
