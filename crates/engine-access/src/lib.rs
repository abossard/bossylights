//! The secret every client uses to open the engine API. A capability is 256 random
//! bits, kept in one protected file for each port and reused across process restarts.

#![forbid(unsafe_code)]

use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// An explicit test or script override. Its value is 64 lowercase hexadecimal
/// digits, never a WebSocket protocol.
pub const OVERRIDE_ENV: &str = "BOSSYLIGHTS_CAPABILITY";
/// The authenticated proof of a fresh `/version` challenge.
pub const PROOF_HEADER: &str = "x-bossylights-engine-proof";

/// The WebSocket subprotocol prefix. A capability is one protocol, not a request field.
pub const PROTOCOL_PREFIX: &str = "bossylights.";

const CAPABILITY_BYTES: usize = 32;
const CAPABILITY_HEX: usize = CAPABILITY_BYTES * 2;
pub const CHALLENGE_HEX: usize = CAPABILITY_HEX;
type HmacSha256 = Hmac<Sha256>;

/// A 256-bit per-user capability. Its value is deliberately not formatted.
#[derive(Clone, PartialEq, Eq)]
pub struct Capability([u8; CAPABILITY_BYTES]);

/// A fresh 256-bit value an engine must authenticate before a client exposes its
/// bearer capability.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Challenge([u8; CAPABILITY_BYTES]);

impl fmt::Debug for Challenge {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&hex(&self.0))
    }
}

impl fmt::Debug for Capability {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Capability(..)")
    }
}

impl fmt::Display for Challenge {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&hex(&self.0))
    }
}

impl Challenge {
    /// Makes a cryptographically random challenge.
    pub fn fresh() -> io::Result<Self> {
        let mut bytes = [0; CAPABILITY_BYTES];
        getrandom::fill(&mut bytes).map_err(io::Error::other)?;
        Ok(Self(bytes))
    }

    /// Parses the exact lowercase hexadecimal form used by `GET /version`.
    pub fn parse(value: &str) -> io::Result<Self> {
        parse_hex(value, "a challenge must be 64 lowercase hexadecimal digits").map(Self)
    }
}

impl Capability {
    /// Reuses the capability for `port`, or makes it with cryptographic OS randomness.
    /// `BOSSYLIGHTS_CAPABILITY` replaces the file only for explicit scripts and tests.
    pub fn for_port(port: u16) -> io::Result<Self> {
        if let Some(value) = std::env::var_os(OVERRIDE_ENV) {
            let value = value
                .to_str()
                .ok_or_else(|| invalid("the capability override is not UTF-8"))?;
            return Self::parse(value);
        }
        Self::load(&access_dir()?, port)
    }

    /// The exact WebSocket subprotocol a client must offer.
    pub fn protocol(&self) -> String {
        let mut protocol = String::with_capacity(PROTOCOL_PREFIX.len() + CAPABILITY_HEX);
        protocol.push_str(PROTOCOL_PREFIX);
        const DIGITS: &[u8; 16] = b"0123456789abcdef";
        for byte in self.0 {
            protocol.push(char::from(DIGITS[usize::from(byte >> 4)]));
            protocol.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
        }
        protocol
    }

    /// Whether `requested` is this capability's exact protocol. The comparison does
    /// not stop at the first different byte.
    pub fn accepts_protocol(&self, requested: &str) -> bool {
        let expected = self.protocol();
        let (expected, requested) = (expected.as_bytes(), requested.as_bytes());
        if expected.len() != requested.len() {
            return false;
        }
        expected
            .iter()
            .zip(requested)
            .fold(0_u8, |difference, (a, b)| difference | (a ^ b))
            == 0
    }

    /// HMAC-SHA256 of the raw challenge bytes, keyed by the raw 32-byte capability.
    pub fn proof(&self, challenge: &Challenge) -> io::Result<String> {
        let mut mac = HmacSha256::new_from_slice(&self.0).map_err(io::Error::other)?;
        mac.update(&challenge.0);
        let proof = mac.finalize().into_bytes();
        Ok(hex(&proof))
    }

    /// Whether `proof` authenticates `challenge` for this capability. Parsing and
    /// verification are both fail-closed.
    pub fn authenticates(&self, challenge: &Challenge, proof: &str) -> bool {
        let Some(proof) = parse_hex_exact(proof) else {
            return false;
        };
        let Ok(mut mac) = HmacSha256::new_from_slice(&self.0) else {
            return false;
        };
        mac.update(&challenge.0);
        mac.verify_slice(&proof).is_ok()
    }

    fn parse(value: &str) -> io::Result<Self> {
        parse_hex(
            value,
            "a capability must be 64 lowercase hexadecimal digits",
        )
        .map(Self)
    }

    fn load(folder: &Path, port: u16) -> io::Result<Self> {
        make_private(folder)?;
        let _locked = lock(folder)?;
        let path = folder.join(format!("{port}.capability"));
        let (mut file, created) = match new_file(&path) {
            Ok(file) => (file, true),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                (File::options().read(true).write(true).open(&path)?, false)
            }
            Err(error) => return Err(error),
        };
        protect_file(&path, &file)?;
        if created {
            let capability = random()?;
            let token = capability.token();
            file.write_all(token.as_bytes())?;
            file.sync_all()?;
            return Ok(capability);
        }
        let mut token = String::new();
        file.read_to_string(&mut token)?;
        Self::parse(&token)
    }

    fn token(&self) -> String {
        self.protocol().split_off(PROTOCOL_PREFIX.len())
    }
}

fn parse_hex(value: &str, message: &'static str) -> io::Result<[u8; CAPABILITY_BYTES]> {
    parse_hex_exact(value).ok_or_else(|| invalid(message))
}

fn parse_hex_exact(value: &str) -> Option<[u8; CAPABILITY_BYTES]> {
    if value.len() != CAPABILITY_HEX {
        return None;
    }
    let mut bytes = [0; CAPABILITY_BYTES];
    for (at, pair) in value.as_bytes().chunks_exact(2).enumerate() {
        bytes[at] = nibble(pair[0])? << 4 | nibble(pair[1])?;
    }
    Some(bytes)
}

fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        encoded.push(char::from(DIGITS[usize::from(byte >> 4)]));
        encoded.push(char::from(DIGITS[usize::from(byte & 0x0f)]));
    }
    encoded
}

fn lock(folder: &Path) -> io::Result<File> {
    let path = folder.join(".lock");
    let file = match new_file(&path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            File::options().read(true).write(true).open(&path)?
        }
        Err(error) => return Err(error),
    };
    protect_file(&path, &file)?;
    file.lock()?;
    Ok(file)
}

fn random() -> io::Result<Capability> {
    let mut bytes = [0; CAPABILITY_BYTES];
    getrandom::fill(&mut bytes).map_err(io::Error::other)?;
    Ok(Capability(bytes))
}

fn new_file(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

fn access_dir() -> io::Result<PathBuf> {
    let base = dirs::runtime_dir()
        .or_else(dirs::data_local_dir)
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::NotFound,
                "no per-user runtime or data directory",
            )
        })?;
    Ok(base.join("bossylights").join("access"))
}

fn make_private(folder: &Path) -> io::Result<()> {
    fs::create_dir_all(folder)?;
    let metadata = fs::symlink_metadata(folder)?;
    if !metadata.file_type().is_dir() {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the capability directory is not a directory",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(folder, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

fn protect_file(path: &Path, file: &File) -> io::Result<()> {
    let metadata = file.metadata()?;
    if fs::symlink_metadata(path)?.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the capability path is not a regular file",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o077 != 0 {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "the capability file is readable or writable by another user",
            ));
        }
    }
    Ok(())
}

fn nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        _ => None,
    }
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU16, Ordering};

    static NEXT: AtomicU16 = AtomicU16::new(1);

    fn folder(test: &str) -> PathBuf {
        let port = NEXT.fetch_add(1, Ordering::Relaxed);
        let target = std::env::var_os("CARGO_TARGET_TMPDIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/bossylights-tests")
            });
        target.join(format!("capability-{}-{port}-{test}", std::process::id()))
    }

    #[test]
    fn one_port_reuses_its_256_bit_capability() {
        let folder = folder("reuse");
        let first = Capability::load(&folder, 7744).unwrap();
        let second = Capability::load(&folder, 7744).unwrap();
        let another = Capability::load(&folder, 7745).unwrap();
        assert_eq!(first, second);
        assert_ne!(first, another);
        assert_eq!(
            first.protocol().len(),
            PROTOCOL_PREFIX.len() + CAPABILITY_HEX
        );
        assert!(first.accepts_protocol(&first.protocol()));
    }

    #[test]
    fn a_token_must_be_exactly_256_bits_of_lowercase_hex() {
        let valid = random().unwrap().token();
        let cases = [
            (String::new(), false),
            ("1234".to_owned(), false),
            (format!("G{}", &valid[1..]), false),
            (valid.clone(), true),
            (format!("{}z", &valid[..CAPABILITY_HEX - 1]), false),
        ];
        for (token, valid) in cases {
            assert_eq!(Capability::parse(&token).is_ok(), valid, "{valid}");
        }
    }

    #[test]
    fn challenge_proofs_are_hmac_sha256_of_the_raw_256_bit_values() {
        let capability = random().unwrap();
        let challenge =
            Challenge::parse("11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff")
                .unwrap();
        let proof = capability.proof(&challenge).unwrap();
        assert_eq!(proof.len(), CHALLENGE_HEX);
        assert!(
            proof
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        );
        assert!(capability.authenticates(&challenge, &proof));

        let mut wrong = proof.clone().into_bytes();
        let Some(last) = wrong.last_mut() else {
            unreachable!();
        };
        *last = if *last == b'0' { b'1' } else { b'0' };
        let wrong = String::from_utf8(wrong).unwrap();
        assert!(!capability.authenticates(&challenge, &wrong));
        let other = random().unwrap();
        assert!(!other.authenticates(&challenge, &proof));
    }

    #[test]
    fn a_challenge_is_exactly_256_random_bits_in_lowercase_hex() {
        for _ in 0..4 {
            let challenge = Challenge::fresh().unwrap();
            let hex = challenge.to_string();
            assert_eq!(hex.len(), CHALLENGE_HEX);
            assert!(
                hex.bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
            );
            assert_eq!(Challenge::parse(&hex).unwrap(), challenge);
        }
        for invalid in [
            "",
            "1234",
            &"A".repeat(CHALLENGE_HEX),
            &"g".repeat(CHALLENGE_HEX),
        ] {
            assert!(Challenge::parse(invalid).is_err(), "{invalid}");
        }
    }

    #[test]
    fn a_broken_stored_capability_is_refused_and_not_replaced() {
        let folder = folder("broken");
        Capability::load(&folder, 7744).unwrap();
        let path = folder.join("7744.capability");
        fs::write(&path, "broken").unwrap();
        assert_eq!(
            Capability::load(&folder, 7744).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
        assert_eq!(fs::read_to_string(path).unwrap(), "broken");
    }

    #[cfg(unix)]
    #[test]
    fn a_created_capability_and_directory_are_private() {
        use std::os::unix::fs::PermissionsExt;

        let folder = folder("private");
        Capability::load(&folder, 7744).unwrap();
        let file = folder.join("7744.capability");
        assert_eq!(
            fs::metadata(&folder).unwrap().permissions().mode() & 0o777,
            0o700
        );
        assert_eq!(
            fs::metadata(file).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_capability_visible_to_other_users_is_refused() {
        use std::os::unix::fs::PermissionsExt;

        let folder = folder("visible");
        Capability::load(&folder, 7744).unwrap();
        let file = folder.join("7744.capability");
        fs::set_permissions(&file, fs::Permissions::from_mode(0o604)).unwrap();
        assert_eq!(
            Capability::load(&folder, 7744).unwrap_err().kind(),
            io::ErrorKind::PermissionDenied
        );
    }
}
