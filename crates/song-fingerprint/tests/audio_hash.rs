//! The audio hash at the public interface: the 3 songs of `harness/out/phase-lab/TAGS.md` section 1,
//! and copies of each song with other tags. The songs come from the gitignored folder `.music/`.
//! The copies go into the folder of temporary files. The test does not write into `.music/`.
//! The expected hashes come from `audio_hash` in `harness/out/phase-lab/work/scripts/tagexp.py`
//! (the script `harness/out/SONG-FINGERPRINT/reference.py` runs it on the songs).

use song_fingerprint::audio_hash;
use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::path::Path;

/// A song of `.music/` and its audio hashes from the reference script.
struct Song {
    file: &'static str,
    /// The hash of the audio without the first frame: that frame has the word "Info".
    hash: &'static str,
    /// The hash when 4 zero bytes replace the word "Info": the first frame is then audio, and the hash includes it.
    without_word: &'static str,
}

const SONGS: [Song; 3] = [
    Song {
        file: "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3",
        hash: "7c6bb9dba129cd05698a70d600d8cb02fc2c45ae28458cbab12536f5267005fc",
        without_word: "a2c8b45feb1aed5e5e20e31025741b0fb3ca03a931aec9de5f0545a2abaaac3b",
    },
    Song {
        file: "CamelPhat, Elderbrook, ARTBAT - Cola (ARTBAT Extended Remix) 2025 [125 F Minor].mp3",
        hash: "ba1bd3535b0667b2416c211fdca5c51772f76f34be283b559a8c03618f7b57a5",
        without_word: "65d6e9abb2f80f0d2331829abada18b0f9d56f6395b2b6e7cab996e0316c1d37",
    },
    Song {
        file: "Ugo Banchi - Deep Control (Original Mix) 2025 [127 D Major].mp3",
        hash: "23f12d8cdcb96f669281fcfd95d9410836d2f907c741c6dbab1956b81fa30764",
        without_word: "ed51865492eabfa985eb04a2d76a86552539eb7daa393542ac23c551f1193fc3",
    },
];

/// A change that a copy of a song gets. The copy keeps the audio hash of its original.
type Change = (&'static str, fn(&[u8]) -> Vec<u8>);

const CHANGES: [Change; 7] = [
    (
        "an ID3v2 tag with another title, a GEOB frame and more padding",
        |song| id3v2(song, false),
    ),
    (
        "an ID3v2 tag with another title, a GEOB frame and a footer",
        |song| id3v2(song, true),
    ),
    ("an ID3v1 tag", |song| [song, &id3v1()].concat()),
    ("an APEv2 tag", |song| [song, &apev2()].concat()),
    ("an APEv2 tag and an ID3v1 tag", |song| {
        [song, &apev2(), &id3v1()].concat()
    }),
    ("the word Xing in the first frame", |song| {
        with_word(song, *b"Xing")
    }),
    ("the word VBRI in the first frame", |song| {
        with_word(song, *b"VBRI")
    }),
];

#[test]
fn each_copy_has_the_audio_hash_of_its_original() {
    let music = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.music");
    let folder = std::env::temp_dir().join(format!("song-fingerprint-{}", std::process::id()));
    std::fs::create_dir_all(&folder).expect("the folder of the copies");
    let mut hashes = BTreeSet::new();
    for song in &SONGS {
        let original = std::fs::read(music.join(song.file))
            .unwrap_or_else(|error| panic!("{}: {error}", song.file));
        let hash = hex(&audio_hash(&original));
        assert_eq!(hash, song.hash, "{}: the original", song.file);
        for (change, copy) in &CHANGES {
            assert_eq!(
                hash_of_copy(&folder, &copy(&original)),
                song.hash,
                "{}: a copy with {change}",
                song.file
            );
        }
        assert_eq!(
            hash_of_copy(&folder, &with_word(&original, [0; 4])),
            song.without_word,
            "{}: a copy with no word in the first frame",
            song.file
        );
        hashes.insert(hash);
    }
    assert_eq!(
        hashes.len(),
        SONGS.len(),
        "each song has its own audio hash"
    );
    std::fs::remove_dir(&folder).expect("the empty folder of the copies");
}

/// Writes the bytes as a file into the folder, and gives the audio hash of the file.
fn hash_of_copy(folder: &Path, bytes: &[u8]) -> String {
    let file = folder.join("copy.mp3");
    std::fs::write(&file, bytes).expect("the copy");
    let copy = std::fs::read(&file).expect("the copy");
    std::fs::remove_file(&file).expect("the copy");
    hex(&audio_hash(&copy))
}

fn hex(hash: &[u8]) -> String {
    hash.iter().fold(String::new(), |mut text, byte| {
        write!(text, "{byte:02x}").expect("a write into a string");
        text
    })
}

fn syncsafe(bytes: &[u8]) -> usize {
    bytes
        .iter()
        .fold(0, |size, byte| (size << 7) | usize::from(*byte))
}

fn to_syncsafe(size: usize) -> [u8; 4] {
    [21, 14, 7, 0].map(|shift| ((size >> shift) & 0x7f) as u8)
}

/// The end of the ID3v2.4 tag at the start of a song. The songs have a tag with no flags, so no footer.
fn tag_end(song: &[u8]) -> usize {
    assert_eq!(
        &song[..6],
        b"ID3\x04\x00\x00",
        "the song starts with an ID3v2.4 tag with no flags"
    );
    10 + syncsafe(&song[6..10])
}

/// An ID3v2.4 frame.
fn frame(id: &[u8; 4], body: &[u8]) -> Vec<u8> {
    [id.as_slice(), &to_syncsafe(body.len()), &[0, 0], body].concat()
}

/// The song with a changed ID3v2.4 tag: its frames with another title and a GEOB frame.
/// With no footer, the tag has 4096 bytes more padding. With a footer, it has no padding, as ID3v2.4 tells.
fn id3v2(song: &[u8], footer: bool) -> Vec<u8> {
    let end = tag_end(song);
    let mut body = Vec::new();
    let mut at = 10;
    let mut title = false;
    while at < end && song[at] != 0 {
        let size = 10 + syncsafe(&song[at + 4..at + 8]);
        match &song[at..at + 4] {
            b"TIT2" => title = true,
            _ => body.extend_from_slice(&song[at..at + size]),
        }
        at += size;
    }
    assert!(title, "the ID3v2 tag of the song has a title");
    body.extend(frame(b"TIT2", b"\x03Other title"));
    let geob: [&[u8]; 5] = [
        b"\x00",
        b"application/json\0",
        b"phases.json\0",
        b"bossylights.phases.v1\0",
        br#"{"phases":[]}"#,
    ];
    body.extend(frame(b"GEOB", &geob.concat()));
    let (padding, flags) = match footer {
        true => (0, 0x10),
        false => (end - at + 4096, 0),
    };
    let size = to_syncsafe(body.len() + padding);
    let mut copy = [
        b"ID3".as_slice(),
        &[4, 0, flags],
        &size,
        &body,
        &vec![0; padding],
    ]
    .concat();
    if footer {
        copy.extend([b"3DI".as_slice(), &[4, 0, flags], &size].concat());
    }
    copy.extend_from_slice(&song[end..]);
    copy
}

/// An ID3v1 tag with another title.
fn id3v1() -> Vec<u8> {
    let mut tag = vec![0; 128];
    tag[..3].copy_from_slice(b"TAG");
    tag[3..14].copy_from_slice(b"Other title");
    tag[127] = 255;
    tag
}

/// An APEv2 tag with another title, with a header and a footer.
fn apev2() -> Vec<u8> {
    let value = b"Other title";
    let item = [
        (value.len() as u32).to_le_bytes().as_slice(),
        &[0; 4],
        b"Title\0",
        value,
    ]
    .concat();
    let edge = |flags: u32| {
        [
            b"APETAGEX".as_slice(),
            &2000_u32.to_le_bytes(),
            &((item.len() + 32) as u32).to_le_bytes(),
            &1_u32.to_le_bytes(),
            &flags.to_le_bytes(),
            &[0; 8],
        ]
        .concat()
    };
    // Bit 31: the tag has a header. Bit 29: this is the header.
    [edge(0xA000_0000).as_slice(), &item, &edge(0x8000_0000)].concat()
}

/// The song with other 4 bytes in place of the word "Info" in its first frame.
fn with_word(song: &[u8], word: [u8; 4]) -> Vec<u8> {
    let start = tag_end(song);
    let at = start
        + song[start..start + 200]
            .windows(4)
            .position(|bytes| bytes == b"Info")
            .expect("the first frame of the song has the word Info");
    let mut copy = song.to_vec();
    copy[at..at + 4].copy_from_slice(&word);
    copy
}
