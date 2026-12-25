use nix::errno::Errno;
use nix::fcntl::{FcntlArg, FdFlag, fcntl};
use serialport::TTYPort;
use std::io;
use std::os::fd::AsRawFd;
use std::process::{Child, Command};
use std::sync::{Mutex, PoisonError};

/// Held while a pseudo terminal is made, and while [`start`] starts a program.
static ENDS: Mutex<()> = Mutex::new(());

/// A new pseudo terminal: the test's end, then the port. When many threads or programs ask macOS
/// for one at the same time, its kernel can give up with -6 (`EREDRIVEOPEN`, "open again"), which
/// no `Errno` names. That error says nothing about the port under test, so this asks again. Any
/// other error is returned.
///
/// `TTYPort::pair` lets each program that a test starts have both ends too. A port that the test
/// closed then stays open until that program ends, so both ends close when a program starts. A
/// program that starts before that has them: a test file that starts programs uses [`start`].
pub fn pseudo_terminal() -> serialport::Result<(TTYPort, TTYPort)> {
    let _ends = ENDS.lock().unwrap_or_else(PoisonError::into_inner);
    loop {
        match TTYPort::pair() {
            Err(error) if error.description == Errno::UnknownErrno.desc() => {}
            made => {
                let (end, port) = made?;
                for side in [&end, &port] {
                    fcntl(side.as_raw_fd(), FcntlArg::F_SETFD(FdFlag::FD_CLOEXEC))?;
                }
                return Ok((end, port));
            }
        }
    }
}

/// Starts a program that gets no end of a pseudo terminal of another test.
pub fn start(program: &mut Command) -> io::Result<Child> {
    let _ends = ENDS.lock().unwrap_or_else(PoisonError::into_inner);
    program.spawn()
}
