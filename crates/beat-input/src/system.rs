//! The audio devices of the system (AUDIO-INPUT-DEVICE).

use crate::{Devices, Failed, Samples, Stream};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, InputCallbackInfo, StreamInstant};
use engine_core::Text;
use microphone::Permission;

/// The input devices of the system. A loopback driver such as BlackHole is one of them.
pub struct System;

/// The open stream of a device of the system.
pub struct SystemStream(cpal::Stream);

fn nanos(instant: StreamInstant) -> i64 {
    i64::try_from(instant.as_nanos()).unwrap_or(i64::MAX)
}

impl Stream for SystemStream {
    fn now(&self) -> i64 {
        nanos(self.0.now())
    }
}

/// The devices that have an input, with their names. A name that is too long for the desk ends
/// at the last character that has room.
fn inputs() -> impl Iterator<Item = (Text, cpal::Device)> {
    let devices = cpal::default_host().input_devices().ok();
    devices.into_iter().flatten().filter_map(|device| {
        let description = device.description().ok()?;
        let name = description.name();
        let name = Text::new(&name[..name.floor_char_boundary(Text::MOST)])?;
        Some((name, device))
    })
}

impl Devices for System {
    type Stream = SystemStream;

    /// Devices with equal names show once, and the first of them opens.
    fn names(&self) -> Vec<Text> {
        let mut names = Vec::new();
        for (name, _) in inputs() {
            if !names.contains(&name) {
                names.push(name);
            }
        }
        names
    }

    fn permission(&self) -> Permission {
        microphone::permission()
    }

    fn ask(&self) {
        microphone::ask();
    }

    /// Opens the device with its own rate and channels. The desk hears the mean of the channels
    /// 1 and 2: a loopback driver can have more channels, and they are silent.
    ///
    /// When macOS has no answer of the operator yet, `build_input_stream` waits for it. Until then
    /// each call to Core Audio in this process fails after 30 s, also in [`Devices::names`].
    fn open(
        &self,
        chosen: &Text,
        start: impl FnOnce(u32) -> (Samples, Failed),
    ) -> Option<SystemStream> {
        let closed = |error: &cpal::Error| {
            eprintln!("bossylights-engine: the audio input {chosen:?} does not open: {error}");
        };
        let (_, device) = inputs().find(|(name, _)| name == chosen)?;
        let config = device
            .default_input_config()
            .inspect_err(closed)
            .ok()?
            .config();
        let channels = usize::from(config.channels).max(1);
        let heard = channels.min(2);
        let (mut samples, failed) = start(config.sample_rate);
        let name = *chosen;
        let stream = device
            .build_input_stream(
                config,
                move |data: &[f32], info: &InputCallbackInfo| {
                    let frames = data.chunks_exact(channels);
                    samples.push(
                        nanos(info.timestamp().capture),
                        frames.map(|frame| frame.iter().take(heard).sum::<f32>() / heard as f32),
                    );
                },
                move |error| {
                    // The stream goes on after these errors.
                    if !matches!(
                        error.kind(),
                        ErrorKind::DeviceChanged | ErrorKind::RealtimeDenied | ErrorKind::Xrun
                    ) {
                        eprintln!("bossylights-engine: the audio input {name:?} ends: {error}");
                        failed.tell();
                    }
                },
                None,
            )
            .inspect_err(closed)
            .ok()?;
        stream.play().inspect_err(closed).ok()?;
        Some(SystemStream(stream))
    }
}
