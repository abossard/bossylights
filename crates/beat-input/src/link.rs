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
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::{self, JoinHandle};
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

/// After a lost link VirtualDJ does not always connect again while the Bonjour record stays. So
/// when no connection came for `AGAIN`, the record goes away for `AWAY` and comes back, as in the
/// recordings of the real VirtualDJ.
const AGAIN: Duration = Duration::from_secs(5);
const AWAY: Duration = Duration::from_millis(500);

/// What the announcement hears of the link.
enum Change {
    Connected,
    Lost,
    End,
}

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
    /// Tells the reader of the records that the audio input brought sound up to the engine time
    /// `until`. A sink with no such reader keeps this body: nothing.
    fn sound(&mut self, _until: i64) {}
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

    fn sound(&mut self, until: i64) {
        let mut sink = self.lock().unwrap_or_else(PoisonError::into_inner);
        sink.sound(until);
    }
}

/// The link: a TCP port that listens and a Bonjour announcement. Dropping it ends the announcement.
pub struct Link {
    changes: Sender<Change>,
    announcer: Option<JoinHandle<()>>,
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
        let port = listener.local_addr()?.port();
        let announcement = announce(name, port)?;
        let (changes, heard) = mpsc::channel();
        let name = name.to_owned();
        let announcer = thread::Builder::new()
            .name("os2l announcement".into())
            .spawn(move || keep_announced(announcement, &name, port, &heard))?;
        let sink = Arc::new(Mutex::new(sink));
        let link = Self {
            changes: changes.clone(),
            announcer: Some(announcer),
        };
        virtualdj.listens(port);
        thread::Builder::new()
            .name("os2l".into())
            .spawn(move || accept(&listener, &sink, &virtualdj, &changes))?;
        Ok(link)
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        let _ = self.changes.send(Change::End);
        if let Some(announcer) = self.announcer.take() {
            let _ = announcer.join();
        }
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

/// Ends the announcement and collects its shell.
fn withdraw(mut announcement: Child) {
    drop(announcement.stdin.take());
    let _ = announcement.wait();
}

/// Holds the announcement until the link ends, and announces again while a lost link stays lost.
fn keep_announced(announcement: Child, name: &str, port: u16, changes: &Receiver<Change>) {
    let mut announcement = Some(announcement);
    let mut open = 0_usize;
    let mut lost = false;
    loop {
        let change = if lost && open == 0 {
            changes.recv_timeout(AGAIN)
        } else {
            changes.recv().map_err(RecvTimeoutError::from)
        };
        match change {
            Ok(Change::Connected) => open += 1,
            Ok(Change::Lost) => {
                open = open.saturating_sub(1);
                lost = true;
            }
            Err(RecvTimeoutError::Timeout) => {
                announcement.take().into_iter().for_each(withdraw);
                thread::sleep(AWAY);
                // With no `sh` the next round tries again.
                announcement = announce(name, port).ok();
            }
            Ok(Change::End) | Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    announcement.into_iter().for_each(withdraw);
}

/// Takes each connection and reads it on a thread of its own.
fn accept(
    listener: &TcpListener,
    sink: &Arc<Mutex<impl Sink + 'static>>,
    virtualdj: &VirtualDj,
    changes: &Sender<Change>,
) {
    for stream in listener.incoming().flatten() {
        let sink = Arc::clone(sink);
        let virtualdj = virtualdj.clone();
        let changes = changes.clone();
        // A connection that finds no thread closes: VirtualDJ connects again.
        let _ = thread::Builder::new()
            .name("os2l connection".into())
            .spawn(move || {
                let _ = changes.send(Change::Connected);
                read(stream, &sink, &virtualdj);
                let _ = changes.send(Change::Lost);
            });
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
