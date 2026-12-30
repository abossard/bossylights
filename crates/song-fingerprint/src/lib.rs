//! What the desk reads from an MP3 file in one pass over its bytes: the audio hash, the title and the length.
//!
//! The audio hash is the SHA-256 of its MPEG audio frames.
//! The hash starts after the ID3v2 tag at the start of the file and stops before the ID3v1 tag
//! and the APEv2 tag at the end. It does not include a first frame with the word Xing, Info or VBRI:
//! that frame holds data about the file, not sound. Thus a change of the tags does not change the hash.
//! The calculation is `audio_hash` of `harness/out/phase-lab/work/scripts/tagexp.py`.
//! The title is the title in the ID3v2 tag. The length is the sum of the times of the same audio frames.
//! The crate reads no file and no clock.
#![no_std]
#![forbid(unsafe_code)]
#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

mod title;

pub use title::Title;

use sha2::{Digest, Sha256};

/// The bitrates of MPEG 1 Layer III in kbit/s, by the bitrate index of the frame header.
const MPEG1_BITRATES: [usize; 15] = [
    0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
/// The bitrates of MPEG 2 and MPEG 2.5 Layer III in kbit/s, by the bitrate index of the frame header.
const MPEG2_BITRATES: [usize; 15] = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
/// The first frame has data about the file when one of these words is in its first 200 bytes.
const WORDS: [&[u8; 4]; 3] = [b"Xing", b"Info", b"VBRI"];

/// What the bytes of an MP3 file hold: its audio hash, its title, its artist and its length.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Fingerprint<'a> {
    /// The SHA-256 of the MPEG audio frames.
    pub hash: [u8; 32],
    /// The title in the ID3v2 tag, if the file has one.
    pub title: Option<Title<'a>>,
    /// The artist in the ID3v2 tag, if the file has one.
    pub artist: Option<Title<'a>>,
    /// The time of the MPEG audio frames in ms.
    pub length: u32,
}

/// The audio hash, the title, the artist and the length of the bytes of an MP3 file.
pub fn fingerprint(file: &[u8]) -> Fingerprint<'_> {
    let frames = audio_frames(file);
    Fingerprint {
        hash: Sha256::digest(frames).into(),
        title: title::title(file),
        artist: title::artist(file),
        length: length(frames),
    }
}

/// The SHA-256 of the MPEG audio frames in the bytes of an MP3 file.
pub fn audio_hash(file: &[u8]) -> [u8; 32] {
    Sha256::digest(audio_frames(file)).into()
}

/// The bytes between the tags, without a first frame with the word Xing, Info or VBRI.
fn audio_frames(file: &[u8]) -> &[u8] {
    let audio = between_tags(file);
    match Frame::at(audio) {
        Some(Frame { bytes: length, .. }) => {
            let head = audio.get(..length.min(200)).unwrap_or(audio);
            if head
                .windows(4)
                .any(|bytes| WORDS.iter().any(|word| bytes == *word))
            {
                audio.get(length..).unwrap_or_default()
            } else {
                audio
            }
        }
        None => audio,
    }
}

/// The bytes after the ID3v2 tag and before the ID3v1 and APEv2 tags.
/// Some tag editors write zero bytes after the ID3v2 tag: these bytes are not audio.
fn between_tags(file: &[u8]) -> &[u8] {
    let audio = file
        .get(id3v2_length(file)..audio_end(file))
        .unwrap_or_default();
    let zeros = audio.iter().take_while(|byte| **byte == 0).count();
    audio.get(zeros..).unwrap_or_default()
}

/// The length of the ID3v2 tag at the start of the file, with its header and its footer.
/// 0 when the file does not start with an ID3v2 header.
fn id3v2_length(file: &[u8]) -> usize {
    match file {
        [b'I', b'D', b'3', _, _, flags, s0, s1, s2, s3, ..] => {
            let size = [s0, s1, s2, s3]
                .iter()
                .fold(0, |size, byte| (size << 7) | usize::from(**byte));
            let footer = match flags & 0x10 {
                0 => 0,
                _ => 10,
            };
            10 + size + footer
        }
        _ => 0,
    }
}

/// The end of the audio: the start of the ID3v1 tag at the end of the file, and of the APEv2 tag before it.
fn audio_end(file: &[u8]) -> usize {
    let end = match file.split_last_chunk::<128>() {
        Some((before, [b'T', b'A', b'G', ..])) => before.len(),
        _ => file.len(),
    };
    end.saturating_sub(apev2_length(file.get(..end).unwrap_or_default()))
}

/// The length of the APEv2 tag at the end of the bytes, with its header and its footer.
/// 0 when the bytes do not end with an APEv2 footer.
fn apev2_length(bytes: &[u8]) -> usize {
    // The footer has 32 bytes: the word APETAGEX, the version, the size, the item count, the flags and 8 zero bytes.
    let fields = bytes
        .last_chunk::<32>()
        .and_then(|footer| footer.strip_prefix(b"APETAGEX"));
    match fields.map(|fields| fields.as_chunks::<4>().0) {
        Some([_, size, _, flags, ..]) => {
            // The size includes the footer and not the header. Bit 31 of the flags: the tag has a header.
            let header = match u32::from_le_bytes(*flags) & 0x8000_0000 {
                0 => 0,
                _ => 32,
            };
            usize::try_from(u32::from_le_bytes(*size))
                .unwrap_or(usize::MAX)
                .saturating_add(header)
        }
        _ => 0,
    }
}

/// The time of the MPEG Layer III frames in ms: the frames from the start of the bytes, one after
/// the other, up to the first bytes that are not a whole frame.
fn length(mut frames: &[u8]) -> u32 {
    let mut nanoseconds: u64 = 0;
    while let Some(frame) = Frame::at(frames)
        && let Some(after) = frames.get(frame.bytes..)
    {
        nanoseconds = nanoseconds.saturating_add(frame.nanoseconds());
        frames = after;
    }
    u32::try_from(nanoseconds / 1_000_000).unwrap_or(u32::MAX)
}

/// The header of an MPEG Layer III frame.
struct Frame {
    /// The length of the frame in bytes, with its header.
    bytes: usize,
    /// The samples of the frame for each channel: 1152 in MPEG 1 and 576 in MPEG 2 and 2.5.
    samples: usize,
    sample_rate: usize,
}

impl Frame {
    /// The frame at the start of the bytes, from its 4 header bytes.
    /// None when the bytes do not start with a valid Layer III header.
    fn at(bytes: &[u8]) -> Option<Self> {
        let [0xFF, second, third, _] = *bytes.first_chunk::<4>()? else {
            return None;
        };
        if second & 0xE0 != 0xE0 || (second >> 1) & 3 != 1 {
            return None;
        }
        let (bitrates, sample_rates, factor) = match (second >> 3) & 3 {
            3 => (MPEG1_BITRATES, [44_100, 48_000, 32_000], 144),
            2 => (MPEG2_BITRATES, [22_050, 24_000, 16_000], 72),
            0 => (MPEG2_BITRATES, [11_025, 12_000, 8_000], 72),
            _ => return None,
        };
        let bitrate = bitrates
            .get(usize::from(third >> 4))
            .filter(|kbits| **kbits != 0)?
            * 1000;
        let sample_rate = *sample_rates.get(usize::from((third >> 2) & 3))?;
        Some(Self {
            bytes: factor * bitrate / sample_rate + usize::from((third >> 1) & 1),
            samples: factor * 8,
            sample_rate,
        })
    }

    /// The time that the frame takes at the output, in ns.
    fn nanoseconds(&self) -> u64 {
        let samples = u64::try_from(self.samples).unwrap_or(u64::MAX);
        let rate = u64::try_from(self.sample_rate).unwrap_or(u64::MAX);
        samples.saturating_mul(1_000_000_000) / rate
    }
}
