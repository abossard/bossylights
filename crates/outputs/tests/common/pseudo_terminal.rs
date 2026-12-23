use nix::errno::Errno;
use serialport::TTYPort;

/// A new pseudo terminal: the test's end, then the port. When many threads or programs ask macOS
/// for one at the same time, its kernel can give up with -6 (`EREDRIVEOPEN`, "open again"), which
/// no `Errno` names. That error says nothing about the port under test, so this asks again. Any
/// other error is returned.
pub fn pseudo_terminal() -> serialport::Result<(TTYPort, TTYPort)> {
    loop {
        match TTYPort::pair() {
            Err(error) if error.description == Errno::UnknownErrno.desc() => {}
            made => return made,
        }
    }
}
