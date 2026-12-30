//! The title and the artist in the ID3v2 tag at the start of an MP3 file.

use core::fmt::{self, Write as _};

/// The text of a text frame, in the encoding of the frame. It has at least one character.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Text<'a> {
    Latin1(&'a [u8]),
    Utf8(&'a str),
    /// Pairs of bytes, each pair one UTF-16 code unit.
    Utf16 {
        bytes: &'a [u8],
        big_endian: bool,
    },
}

/// The title of a song, or its artist: the first text of its frame. It is a view of the bytes of the
/// file. Write it with `Display` or `to_string`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Title<'a>(Text<'a>);

impl fmt::Display for Title<'_> {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.0 {
            Text::Latin1(bytes) => bytes
                .iter()
                .try_for_each(|byte| to.write_char(char::from(*byte))),
            Text::Utf8(text) => to.write_str(text),
            Text::Utf16 { bytes, big_endian } => {
                let units = bytes
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|pair| match big_endian {
                        true => u16::from_be_bytes(*pair),
                        false => u16::from_le_bytes(*pair),
                    });
                char::decode_utf16(units)
                    .try_for_each(|each| to.write_char(each.unwrap_or(char::REPLACEMENT_CHARACTER)))
            }
        }
    }
}

/// The title in the ID3v2 tag at the start of the file, as [`text_frame`] reads it.
pub(crate) fn title(file: &[u8]) -> Option<Title<'_>> {
    text_frame(file, b"TT2", b"TIT2")
}

/// The artist in the ID3v2 tag at the start of the file, as [`text_frame`] reads it.
pub(crate) fn artist(file: &[u8]) -> Option<Title<'_>> {
    text_frame(file, b"TP1", b"TPE1")
}

/// The text of a frame in the ID3v2 tag at the start of the file: with the name `short` in ID3v2.2, and
/// `long` in 2.3 and 2.4. None when the file has no tag, the tag has no such frame, the text has no
/// character, or the frame has a flag that changes its bytes (compression, encryption, grouping,
/// unsynchronisation, data length).
fn text_frame<'a>(file: &'a [u8], short: &[u8; 3], long: &[u8; 4]) -> Option<Title<'a>> {
    let [b'I', b'D', b'3', version, _, flags, rest @ ..] = file else {
        return None;
    };
    let (version, flags) = (*version, *flags);
    let (size, rest) = rest.split_first_chunk::<4>()?;
    let tag = rest.get(..syncsafe(size))?;
    let (id, size_bytes, flag_bytes) = match version {
        2 => (short.as_slice(), 3, 0),
        3 | 4 => (long.as_slice(), 4, 2),
        _ => return None,
    };
    // The extended header: ID3v2.3 does not count its own 4 size bytes, ID3v2.4 does.
    let mut frames = match (version, flags & 0x40) {
        (_, 0) => tag,
        (3, _) => {
            let size = usize::try_from(u32::from_be_bytes(*tag.first_chunk::<4>()?)).ok()?;
            tag.get(size.checked_add(4)?..)?
        }
        (4, _) => tag.get(syncsafe(tag.first_chunk::<4>()?)..)?,
        _ => return None,
    };
    // A frame: its id, its size, its flag bytes (none in ID3v2.2), then its data.
    while let Some((name, after)) = frames.split_at_checked(id.len()) {
        let (size, after) = after.split_at_checked(size_bytes)?;
        let (flag, after) = after.split_at_checked(flag_bytes)?;
        if name.first().is_none_or(|first| *first == 0) {
            return None;
        }
        let size = match version {
            4 => syncsafe(size),
            _ => size
                .iter()
                .fold(0, |size, byte| (size << 8) | usize::from(*byte)),
        };
        let (data, next) = after.split_at_checked(size)?;
        if name == id {
            return match flag.get(1).is_none_or(|format| *format == 0) {
                true => text(data),
                false => None,
            };
        }
        frames = next;
    }
    None
}

/// The first text of a text frame: its encoding byte, then its text up to the first zero.
fn text(frame: &[u8]) -> Option<Title<'_>> {
    let (encoding, bytes) = frame.split_first()?;
    let text = match encoding {
        0 => Text::Latin1(until_zero(bytes, 1)),
        3 => Text::Utf8(core::str::from_utf8(until_zero(bytes, 1)).ok()?),
        1 => match bytes.split_first_chunk::<2>()? {
            ([0xFF, 0xFE], bytes) => Text::Utf16 {
                bytes: until_zero(bytes, 2),
                big_endian: false,
            },
            ([0xFE, 0xFF], bytes) => Text::Utf16 {
                bytes: until_zero(bytes, 2),
                big_endian: true,
            },
            _ => return None,
        },
        2 => Text::Utf16 {
            bytes: until_zero(bytes, 2),
            big_endian: true,
        },
        _ => return None,
    };
    let empty = match text {
        Text::Latin1(bytes) | Text::Utf16 { bytes, .. } => bytes.is_empty(),
        Text::Utf8(text) => text.is_empty(),
    };
    (!empty).then_some(Title(text))
}

/// The bytes before the first unit of `width` zero bytes. A last unit that is not whole is not in it.
fn until_zero(bytes: &[u8], width: usize) -> &[u8] {
    let units = bytes.chunks_exact(width);
    let count = units
        .clone()
        .position(|unit| unit.iter().all(|byte| *byte == 0))
        .unwrap_or(units.len());
    bytes.get(..count * width).unwrap_or_default()
}

/// A size in 4 bytes of 7 bits.
fn syncsafe(bytes: &[u8]) -> usize {
    bytes
        .iter()
        .fold(0, |size, byte| (size << 7) | usize::from(*byte))
}
