//! When the bytes of a client arrive at the engine (LOAD-WHOLE-PRESS). The thread of the API
//! can be busy, so a thread of its own with real-time priority reads each connection and gives
//! each piece its time on the engine clock:
//!
//! ```text
//! socket --> thread "arrivals": a piece and its time --> bounded queue --> thread of the API
//! ```
//!
//! Replies go to the socket from the thread of the API.

use axum::body::Bytes;
use axum::extract::connect_info::Connected;
use axum::serve::{IncomingStream, Listener};
use engine::OutputWaits;
use std::convert::Infallible;
use std::io;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::task::{Context, Poll, ready};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, ReadBuf};
use tokio::net::tcp::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::{TcpListener, TcpStream};
use tokio::runtime::{Builder, Handle};
use tokio::sync::{mpsc, oneshot};

/// The most bytes of one piece: each message of a desk but a few fits.
const PIECE: usize = 4096;

/// How many pieces of one connection wait for the thread of the API. Past it the client waits
/// in the system.
const PIECES: usize = 64;

struct Piece {
    bytes: Bytes,
    arrived: Duration,
}

/// The connections of a listener, each read on the thread "arrivals".
pub(crate) struct Arrivals {
    listener: TcpListener,
    waits: Arc<OutputWaits>,
    reads: Handle,
    /// The thread ends once this and each connection dropped it.
    open: Arc<oneshot::Sender<Infallible>>,
}

impl Arrivals {
    /// Starts the thread. Without real-time priority it runs as any other thread.
    pub(crate) async fn start(listener: TcpListener, waits: Arc<OutputWaits>) -> io::Result<Self> {
        let (ready, reads) = oneshot::channel();
        let (open, closed) = oneshot::channel();
        rt_thread::spawn("arrivals", move |_| {
            let runtime = match Builder::new_current_thread().enable_io().build() {
                Ok(runtime) => runtime,
                Err(error) => return drop(ready.send(Err(error))),
            };
            let _ = ready.send(Ok(runtime.handle().clone()));
            let _ = runtime.block_on(closed);
        })?;
        Ok(Self {
            listener,
            waits,
            reads: reads.await.map_err(io::Error::other)??,
            open: Arc::new(open),
        })
    }

    /// Hands `socket` over to the thread "arrivals".
    fn read(&self, socket: TcpStream, client: SocketAddr) -> io::Result<Arriving> {
        let socket = socket.into_std()?;
        let _reads = self.reads.enter();
        let (read, write) = TcpStream::from_std(socket)?.into_split();
        let (queue, pieces) = mpsc::channel(PIECES);
        self.reads
            .spawn(pieces_of(read, queue, Arc::clone(&self.waits), client));
        Ok(Arriving {
            pieces,
            rest: Bytes::new(),
            last: Arc::default(),
            write,
            _open: Arc::clone(&self.open),
        })
    }
}

impl Listener for Arrivals {
    type Io = Arriving;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Arriving, SocketAddr) {
        loop {
            let (socket, client) = Listener::accept(&mut self.listener).await;
            // A socket that the system does not hand over is closed: the client asks again.
            if let Ok(arriving) = self.read(socket, client) {
                return (arriving, client);
            }
        }
    }

    fn local_addr(&self) -> io::Result<SocketAddr> {
        self.listener.local_addr()
    }
}

/// Reads `socket` until its client closes it or the connection drops the queue.
async fn pieces_of(
    mut socket: OwnedReadHalf,
    queue: mpsc::Sender<io::Result<Piece>>,
    waits: Arc<OutputWaits>,
    client: SocketAddr,
) {
    while let Ok(place) = queue.reserve().await {
        let mut bytes = Vec::with_capacity(PIECE);
        let read = tokio::select! {
            () = queue.closed() => return,
            read = socket.read_buf(&mut bytes) => read,
        };
        let arrived = waits.now();
        match read {
            Ok(0) => return,
            Ok(_) => place.send(Ok(Piece {
                bytes: bytes.into(),
                arrived,
            })),
            Err(error) => {
                place.send(Err(error));
                return;
            }
        }
        #[cfg(feature = "test-support")]
        signalled(client);
        #[cfg(not(feature = "test-support"))]
        let _ = client;
    }
}

/// One connection, on the thread of the API.
pub(crate) struct Arriving {
    pieces: mpsc::Receiver<io::Result<Piece>>,
    /// What is not read yet of the last piece.
    rest: Bytes,
    /// When the last piece arrived, in ns.
    last: Arc<AtomicU64>,
    write: OwnedWriteHalf,
    _open: Arc<oneshot::Sender<Infallible>>,
}

impl AsyncRead for Arriving {
    fn poll_read(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        into: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        if self.rest.is_empty() {
            let Some(piece) = ready!(self.pieces.poll_recv(context)).transpose()? else {
                return Poll::Ready(Ok(())); // the client closed the connection
            };
            let arrived = u64::try_from(piece.arrived.as_nanos()).unwrap_or(u64::MAX);
            self.last.store(arrived, Ordering::Relaxed);
            self.rest = piece.bytes;
        }
        let fits = self.rest.len().min(into.remaining());
        into.put_slice(&self.rest.split_to(fits));
        Poll::Ready(Ok(()))
    }
}

impl AsyncWrite for Arriving {
    fn poll_write(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.write).poll_write(context, bytes)
    }

    fn poll_flush(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.write).poll_flush(context)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.write).poll_shutdown(context)
    }

    fn poll_write_vectored(
        mut self: Pin<&mut Self>,
        context: &mut Context<'_>,
        parts: &[io::IoSlice<'_>],
    ) -> Poll<io::Result<usize>> {
        Pin::new(&mut self.write).poll_write_vectored(context, parts)
    }

    fn is_write_vectored(&self) -> bool {
        self.write.is_write_vectored()
    }
}

/// When the bytes that a connection read last arrived: none on a listener that is not
/// [`Arrivals`].
#[derive(Clone)]
pub(crate) struct Arrival(Option<Arc<AtomicU64>>);

impl Connected<IncomingStream<'_, Arrivals>> for Arrival {
    fn connect_info(stream: IncomingStream<'_, Arrivals>) -> Self {
        Self(Some(Arc::clone(&stream.io().last)))
    }
}

/// Under `test-support`: a listener of a test, whose connections the thread of the API reads.
#[cfg(feature = "test-support")]
pub(crate) struct Direct<L>(pub(crate) L);

#[cfg(feature = "test-support")]
impl<L: Listener> Listener for Direct<L> {
    type Io = L::Io;
    type Addr = L::Addr;

    fn accept(&mut self) -> impl Future<Output = (L::Io, L::Addr)> + Send {
        self.0.accept()
    }

    fn local_addr(&self) -> io::Result<L::Addr> {
        self.0.local_addr()
    }
}

#[cfg(feature = "test-support")]
impl<L: Listener> Connected<IncomingStream<'_, Direct<L>>> for Arrival {
    fn connect_info(_: IncomingStream<'_, Direct<L>>) -> Self {
        Self(None)
    }
}

impl Arrival {
    /// When a message that the connection just read arrived. With no time from the thread
    /// "arrivals" it arrives now.
    pub(crate) fn last(&self, waits: &OutputWaits) -> Duration {
        self.0.as_ref().map_or_else(
            || waits.now(),
            |last| Duration::from_nanos(last.load(Ordering::Relaxed)),
        )
    }
}

/// Under `test-support`, the clients whose next bytes a test waits for, in this process.
#[cfg(feature = "test-support")]
type Signal = (SocketAddr, std::sync::mpsc::Sender<()>);
#[cfg(feature = "test-support")]
static SIGNALS: std::sync::Mutex<Vec<Signal>> = std::sync::Mutex::new(Vec::new());

/// Under `test-support`: `arrived` gets one message once the next bytes of `client` have
/// their time. It comes from the thread "arrivals", so a test can wait for it on the thread
/// of the API.
#[cfg(feature = "test-support")]
pub fn signal_arrival(client: SocketAddr, arrived: std::sync::mpsc::Sender<()>) {
    if let Ok(mut signals) = SIGNALS.lock() {
        signals.push((client, arrived));
    }
}

#[cfg(feature = "test-support")]
fn signalled(client: SocketAddr) {
    if let Ok(mut signals) = SIGNALS.lock()
        && let Some(at) = signals.iter().position(|(waited, _)| *waited == client)
    {
        let _ = signals.swap_remove(at).1.send(());
    }
}
