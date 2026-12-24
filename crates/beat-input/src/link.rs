//! The link to VirtualDJ in real time (VDJ-OS2L-LINK, FR5, DP5).
//!
//! The desk listens on a TCP address and announces the Bonjour service `_os2l._tcp`, so that
//! VirtualDJ finds it with `os2lDirectIp` on Auto, as the QLC+ fork does. The bytes of each
//! connection go to a [`Connection`], and each beat goes to the [`Sink`] with the engine time
//! at which the bytes arrived. The sink also gets what the decoder did with each read, after
//! the beats of that read (A 186).
//!
//! The desk asks VirtualDJ for the reports of the decks at the start of each connection, and
//! again when the operator changes the time between two reports (VDJ-DECKS).
//!
//! The system announces the service for as long as a `dns-sd` process runs. A small shell
//! watches the pipe of the link: when the pipe closes, the shell ends `dns-sd`. The pipe also
//! closes when the engine process ends with no chance to clean up, for example at a signal.
//! The threads of the link end with the process.

use crate::{Connection, VirtualDj};
use engine_core::{Decoded, SourceBeat};
use os2l::Subscribe;
use std::io::{self, ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::Duration;

/// The TCP port of OS2L: VirtualDJ connects to it.
pub const PORT: u16 = 9996;

/// The name of the Bonjour service of the desk. The QLC+ fork announces its own name.
pub const NAME: &str = "Bossylights";

/// How long a connection waits for bytes before it looks whether the operator changed the time
/// between two reports.
const LOOK: Duration = Duration::from_millis(100);

/// The shell that runs `dns-sd`: `$0` is the name of the service and `$1` its port. It reads
/// its input until the input closes, then ends `dns-sd`.
const WATCH: &str = r#"dns-sd -R "$0" _os2l._tcp . "$1" >/dev/null & registered=$!; read -r line; kill "$registered""#;

/// What the link needs of the engine: its time, and its way to the clock.
pub trait Sink: Send {
    /// The engine time now, in nanoseconds since the engine started.
    fn now(&self) -> i64;
    /// Gives the clock a beat. A beat that finds no room is lost.
    fn send(&mut self, beat: SourceBeat);
    /// Tells the clock what the decoder did with a read of bytes, for the load of the link
    /// (A 186). The link calls it after it sends the beats of that read. A sink that reports
    /// no load keeps this body: nothing.
    fn decoded_load(&mut self, _decoded: Decoded) {}
}

/// More than one input can give its beats to the same sink.
impl<S: Sink> Sink for Arc<Mutex<S>> {
    fn now(&self) -> i64 {
        self.lock().unwrap_or_else(PoisonError::into_inner).now()
    }

    fn send(&mut self, beat: SourceBeat) {
        let mut sink = self.lock().unwrap_or_else(PoisonError::into_inner);
        sink.send(beat);
    }

    fn decoded_load(&mut self, decoded: Decoded) {
        let mut sink = self.lock().unwrap_or_else(PoisonError::into_inner);
        sink.decoded_load(decoded);
    }
}

/// The link: a TCP port that listens and a Bonjour announcement. Dropping it ends the announcement.
pub struct Link {
    announcement: Child,
}

impl Link {
    /// Listens on `address`, and announces the service `name` with the port that it got: port
    /// 0 is a free port that the system gives. VirtualDJ can run on another computer of the
    /// network when `address` is on all interfaces. `virtualdj` shows the decks of the newest
    /// connection.
    pub fn open(
        address: SocketAddr,
        name: &str,
        sink: impl Sink + 'static,
        virtualdj: VirtualDj,
    ) -> io::Result<Self> {
        let listener = TcpListener::bind(address)?;
        let announcement = announce(name, listener.local_addr()?.port())?;
        let sink = Arc::new(Mutex::new(sink));
        thread::Builder::new()
            .name("os2l".into())
            .spawn(move || accept(&listener, &sink, &virtualdj))?;
        Ok(Self { announcement })
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        drop(self.announcement.stdin.take());
        let _ = self.announcement.wait();
    }
}

/// Starts `dns-sd` for the service `name` on `port`, under the shell that ends it.
fn announce(name: &str, port: u16) -> io::Result<Child> {
    Command::new("sh")
        .args(["-c", WATCH, name])
        .arg(port.to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()
}

/// Takes each connection and reads it on a thread of its own.
fn accept(listener: &TcpListener, sink: &Arc<Mutex<impl Sink + 'static>>, virtualdj: &VirtualDj) {
    for stream in listener.incoming().flatten() {
        let sink = Arc::clone(sink);
        let virtualdj = virtualdj.clone();
        // A connection that finds no thread closes: VirtualDJ connects again.
        let _ = thread::Builder::new()
            .name("os2l connection".into())
            .spawn(move || read(stream, &sink, &virtualdj));
    }
}

/// Subscribes on `stream` with the period of `virtualdj`, and reads it until it closes. Each
/// read is one piece of bytes that arrives now.
fn read(mut stream: TcpStream, sink: &Mutex<impl Sink>, virtualdj: &VirtualDj) {
    if stream.set_read_timeout(Some(LOOK)).is_err() {
        return;
    }
    let mut connection = Connection::of(virtualdj);
    let mut asked = None;
    let mut bytes = [0_u8; 16 * 1024];
    let mut beats = Vec::new();
    loop {
        let period = virtualdj.period();
        if asked != Some(period) {
            let message = format!("{}\n", Subscribe(period.ms()));
            if stream.write_all(message.as_bytes()).is_err() {
                return;
            }
            asked = Some(period);
        }
        let count = match stream.read(&mut bytes) {
            Ok(0) => return,
            Ok(count) => count,
            Err(error)
                if matches!(
                    error.kind(),
                    ErrorKind::Interrupted | ErrorKind::WouldBlock | ErrorKind::TimedOut
                ) =>
            {
                continue;
            }
            Err(_) => return,
        };
        let Some(arrived) = bytes.get(..count) else {
            return;
        };
        let mut sink = sink.lock().unwrap_or_else(PoisonError::into_inner);
        let decoded = connection.push(sink.now(), arrived, &mut beats);
        for beat in beats.drain(..) {
            sink.send(beat);
        }
        sink.decoded_load(decoded);
    }
}
