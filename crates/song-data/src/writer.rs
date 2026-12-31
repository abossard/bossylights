//! The file of the corrections of Bossylights: the only one that the desk writes for a song.

use crate::reader::{OWN_FILE, TRACK_FORM, corrections_folder, hex};
use crate::{Part, Reader, Track};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::Path;
use std::time::{Duration, SystemTime};

/// The song of the corrections, as their file names it.
#[derive(Clone, Copy, Debug)]
pub struct SongId<'a> {
    pub audio: [u8; 32],
    pub path: &'a Path,
    /// The length of the song.
    pub seconds: f64,
}

/// Writes `parts` as the corrections of Bossylights of the song `song` below the Musicky folder
/// `musicky`: into the folder that has them already, else into that of its analysis `id`, else into one
/// with the audio hash as its name. First as a new file and then in its place. The grid and each unknown field of the file stay. With
/// no part and no grid, the file goes. Each section gets in `analysis` what the parts `analysis` say
/// in its time, and a part with [`Part::changed`] keeps what the file says there (PHASE-PROJECT).
/// After an error the file stays as it was. One of a form that the desk does not know can have
/// corrections of a newer desk, so the desk does not write over it (D3). Blocks.
pub fn save(
    musicky: &Path,
    id: Option<&str>,
    song: &SongId,
    parts: &[Part],
    analysis: &[Part],
    now: SystemTime,
) -> io::Result<()> {
    let hash = hex(song.audio);
    let reader = Reader::new(musicky.to_owned());
    let own = reader.own(song.audio).map(|(id, _)| id);
    let id = own.or(id).unwrap_or(&hash);
    let folder = corrections_folder(musicky).join(id);
    let file = folder.join(OWN_FILE);
    let before = match fs::read(&file) {
        Ok(text) => Some(known(&text).ok_or_else(other_form)?),
        Err(error) if error.kind() == ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };
    let has_grid = (before.as_ref())
        .and_then(|fields| fields.get("grid"))
        .is_some_and(|grid| !grid.is_null());
    if parts.is_empty() && !has_grid {
        return match before {
            Some(_) => fs::remove_file(&file),
            None => Ok(()),
        };
    }
    let before = before.unwrap_or_default();
    let sections = sections(&before, parts, analysis);
    let text = Value::Object(with_sections(before, id, song, sections, now));
    fs::create_dir_all(&folder)?;
    // Musicky reads each file that ends in .json, so the new file has another end.
    let new = file.with_extension("new");
    let mut written = File::create(&new)?;
    written.write_all(format!("{text:#}\n").as_bytes())?;
    written.sync_all()?;
    fs::rename(&new, &file)
}

fn other_form() -> io::Error {
    io::Error::new(
        ErrorKind::InvalidData,
        "the file of Bossylights has a form that the desk does not know",
    )
}

/// The fields of a file in the form that the desk knows.
fn known(text: &[u8]) -> Option<Map<String, Value>> {
    let Value::Object(fields) = serde_json::from_slice(text).ok()? else {
        return None;
    };
    (fields.get("schema").and_then(Value::as_str) == Some(TRACK_FORM)).then_some(fields)
}

/// How long `a` and `b` both last, in s: 0 or less when they do not.
fn overlap(a: &Part, b: &Part) -> f64 {
    a.end.min(b.end) - a.start.max(b.start)
}

/// `parts` as sections of the file, each with the field `analysis`: the parts of `analysis` in its
/// time. A part with the mark takes them from the section of the file `before` with its label that
/// has the most of its time, so that the mark stays.
fn sections(before: &Map<String, Value>, parts: &[Part], analysis: &[Part]) -> Vec<Value> {
    let was = Track::deserialize(Value::Object(before.clone())).unwrap_or_default();
    (parts.iter())
        .map(|part| {
            let kept = (was.sections.iter().zip(&was.then))
                .filter(|(was, _)| part.changed && was.label == part.label)
                .filter(|(was, _)| overlap(part, was) > 0.0)
                .max_by(|(a, _), (b, _)| overlap(part, a).total_cmp(&overlap(part, b)))
                .and_then(|(_, then)| then.as_deref());
            let said: Vec<Part> = (kept.unwrap_or(analysis).iter())
                .filter(|said| overlap(part, said) > 0.0)
                .map(|said| Part {
                    start: said.start.max(part.start),
                    end: said.end.min(part.end),
                    ..*said
                })
                .collect();
            let mut section = json!(part);
            section["analysis"] = json!(said);
            section
        })
        .collect()
}

/// The fields `file` with `sections` in place of its corrections.
fn with_sections(
    mut file: Map<String, Value>,
    id: &str,
    song: &SongId,
    sections: Vec<Value>,
    now: SystemTime,
) -> Map<String, Value> {
    let audio = hex(song.audio);
    let of = [
        ("id", json!(id)),
        ("audio", json!(audio)),
        ("path", json!(song.path.to_string_lossy())),
        ("seconds", json!(song.seconds)),
    ];
    let mut named = match file.remove("song") {
        Some(Value::Object(named)) => named,
        _ => Map::new(),
    };
    named.extend(of.map(|(name, value)| (name.to_owned(), value)));
    let fields = [
        ("schema", json!(TRACK_FORM)),
        ("program", json!("bossylights")),
        ("saved", json!(utc(now))),
        ("song", Value::Object(named)),
        ("sections", Value::Array(sections)),
    ];
    file.extend(fields.map(|(name, value)| (name.to_owned(), value)));
    file
}

/// `now` in UTC as ISO 8601 has it, to the ms. The year of the calculation starts on the first of
/// March, so the day of a leap year is its last one.
fn utc(now: SystemTime) -> String {
    const DAY: u64 = 86_400;
    let since: Duration = now
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    // From the first of March of the year 0.
    let days = since.as_secs() / DAY + 719_468;
    let (era, day) = (days / 146_097, days % 146_097);
    let year = (day - day / 1_460 + day / 36_524 - day / 146_096) / 365;
    let day = day - (365 * year + year / 4 - year / 100);
    let month = (5 * day + 2) / 153;
    let date = day - (153 * month + 2) / 5 + 1;
    let (month, next) = if month < 10 {
        (month + 3, 0)
    } else {
        (month - 9, 1)
    };
    let year = era * 400 + year + next;
    let time = since.as_secs() % DAY;
    let (hour, minute, second) = (time / 3_600, time / 60 % 60, time % 60);
    let ms = since.subsec_millis();
    format!("{year:04}-{month:02}-{date:02}T{hour:02}:{minute:02}:{second:02}.{ms:03}Z")
}
