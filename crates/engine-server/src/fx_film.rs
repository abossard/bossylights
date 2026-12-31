//! The film of an FX script: what it draws to an example of music, for the library of FX. It is no light of
//! the show, and the output does not know it.

use crate::Api;
use crate::fx_draw::cell;
use crate::fx_scripts::{self, FxFolders};
use audio::{BANDS, Bank, Events, Powers, Values, Volume};
use axum::extract::{Path as Part, State};
use axum::http::StatusCode;
use axum::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, CONTENT_TYPE};
use axum::response::{IntoResponse, Response};
use engine_core::{FxFault, FxScript, Text};
use fx_script::{AudioInput, Frame};
use matrix_preview::{Cell, Channels, MatrixPreview};
use std::sync::Arc;
use std::time::Duration;

const COLUMNS: u8 = 24;
const ROWS: u8 = 6;
/// The pictures of 1 second.
const RATE: u8 = 15;
/// The pictures of 8 beats at [`BPM`].
const PICTURES: u16 = 60;
const BPM: f32 = 120.0;

/// [`music`] at the engine time `time`: a preview hears it while no audio input is open.
pub(crate) fn example(time: Duration, beat: f64) -> Values {
    music((time.as_secs_f64() * f64::from(RATE)) as u64, beat)
}

/// `GET /fx/<file>/film`: 3 bytes with the columns, the rows and the pictures of 1 second, and then red, green and
/// blue of each cell of each picture. Status 404 for a script that does not load or that has a fault.
pub(crate) async fn film(State(api): State<Arc<Api>>, Part(file): Part<String>) -> Response {
    let any = (ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    let drawn = tokio::task::spawn_blocking(move || draw(&api.fx_scripts, &file)).await;
    match drawn {
        Ok(Ok(film)) => ([any, (CONTENT_TYPE, "application/octet-stream")], film).into_response(),
        Ok(Err(_)) | Err(_) => (StatusCode::NOT_FOUND, [any]).into_response(),
    }
}

/// The script first draws the same time with no film, so the film starts with a picture that has built up.
fn draw(folders: &FxFolders, file: &str) -> Result<Vec<u8>, FxFault> {
    let (library, source) = fx_scripts::texts(folders, file)?;
    let mut script = fx_scripts::load(&library, &source, 0)?;
    let first = FxScript::first(Text::cut(file));
    let colours: Vec<Cell> = first.colours().iter().map(cell).collect();
    let mut canvas = MatrixPreview::new(COLUMNS.into(), ROWS.into(), Channels::Rgb);
    let mut film = vec![COLUMNS, ROWS, RATE];
    for picture in 0..2 * PICTURES {
        let seconds = f64::from(picture) / f64::from(RATE);
        let beat = seconds * f64::from(BPM) / 60.0;
        let frame = Frame {
            time: Duration::from_secs_f64(seconds),
            beat,
            elapsed: beat,
            bpm: Some(BPM),
            colours: &colours,
            audio: AudioInput::Heard(&music(picture.into(), beat)),
        };
        script
            .render(&frame, &mut canvas)
            .map_err(fx_scripts::fault)?;
        if picture >= PICTURES {
            film.extend(
                canvas
                    .cells()
                    .iter()
                    .flat_map(|cell| [cell.r, cell.g, cell.b]),
            );
        }
    }
    Ok(film)
}

/// The example of music: a kick on each beat, and higher tones that come and go. `picture` counts
/// at [`RATE`] pictures in a second.
fn music(picture: u64, beat: f64) -> Values {
    let seconds = picture as f32 / f32::from(RATE);
    let wave = |rate: f32, shift: f32| 0.5 + 0.5 * (seconds * rate + shift).sin();
    let pulse = (1.0 - beat.fract() as f32).powi(2);
    let (kick, bass) = (pulse, 0.2 + 0.7 * pulse);
    let powers = Powers {
        beat: kick,
        bass,
        low: 0.5 * (kick + bass),
        mid: 0.15 + 0.7 * wave(3.1, 0.0),
        high: 0.1 + 0.6 * wave(7.3, 1.0),
    };
    let bank = |max_hz: f32| {
        let mut bank = Bank {
            min_hz: 20.0,
            max_hz,
            ..Bank::default()
        };
        let bands = (bank.centres_hz.iter_mut())
            .zip(&mut bank.processed)
            .zip(&mut bank.novelty);
        for (band, ((centre, level), novelty)) in (0_u8..).zip(bands) {
            let place = f32::from(band) / (BANDS - 1) as f32;
            let now = wave(1.7 + 0.37 * f32::from(band), 0.9 * f32::from(band));
            let drive = if place < 0.33 { pulse } else { wave(0.9, 0.0) };
            *centre = 20.0 * (max_hz / 20.0).powf(place);
            *level = 1.2 * now * now * (0.3 + 0.7 * drive);
            *novelty = (now - 0.6).max(0.0);
        }
        bank
    };
    let raw_rms = 0.05 + 0.3 * pulse + 0.1 * wave(2.0, 0.5);
    let rms_db = 20.0 * raw_rms.log10();
    let beats = beat as u64;
    Values {
        block: picture * 60 / u64::from(RATE) + 1,
        gate_open: true,
        volume: Volume {
            raw_rms,
            rms_db,
            peak_db: rms_db + 3.0,
            normalised: (1.0 + rms_db / 100.0).clamp(0.0, 1.0),
        },
        powers,
        powers_raw: powers,
        banks: [bank(350.0), bank(2000.0), bank(15_000.0)],
        onset_level: pulse,
        events: Events {
            onset: beats * 2,
            beat: beats,
            kick: beats,
        },
        ..Values::default()
    }
}
