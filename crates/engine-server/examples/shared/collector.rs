//! A collector of OpenTelemetry for the tools: it answers each request with 200 and counts the
//! spans, until it closes.

use std::io::{self, BufRead as _, BufReader, Read as _, Write as _};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;

/// Each span of a request in JSON has this key one time.
const SPAN: &[u8] = b"\"spanId\"";

pub struct Collector {
    address: SocketAddr,
    answered: Arc<AtomicU64>,
    closed: Arc<AtomicBool>,
}

impl Collector {
    pub fn start() -> io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let collector = Self {
            address: listener.local_addr()?,
            answered: Arc::default(),
            closed: Arc::default(),
        };
        let answered = Arc::clone(&collector.answered);
        let closed = Arc::clone(&collector.closed);
        thread::spawn(move || {
            let mut body = Vec::new();
            for request in listener.incoming() {
                if closed.load(Ordering::SeqCst) {
                    return;
                }
                let spans = request.and_then(|request| answer(request, &mut body));
                answered.fetch_add(spans.unwrap_or(0), Ordering::SeqCst);
            }
        });
        Ok(collector)
    }

    pub fn address(&self) -> SocketAddr {
        self.address
    }

    /// The spans that it answered.
    pub fn answered(&self) -> u64 {
        self.answered.load(Ordering::SeqCst)
    }

    /// No request gets an answer from now on.
    pub fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
        // The thread waits for a request: this one ends it, and the port closes.
        drop(TcpStream::connect(self.address));
    }
}

/// Answers `request`, and gives the count of its spans.
fn answer(request: TcpStream, body: &mut Vec<u8>) -> io::Result<u64> {
    let mut request = BufReader::new(request);
    let mut length = 0;
    let mut line = String::new();
    while request.read_line(&mut line)? > 0 && line != "\r\n" {
        if let Some(text) = line.strip_prefix("Content-Length: ") {
            length = text.trim().parse().map_err(io::Error::other)?;
        }
        line.clear();
    }
    body.resize(length, 0);
    request.read_exact(body)?;
    let spans = body
        .windows(SPAN.len())
        .filter(|part| *part == SPAN)
        .count();
    let ok = b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
    request.get_mut().write_all(ok)?;
    u64::try_from(spans).map_err(io::Error::other)
}
