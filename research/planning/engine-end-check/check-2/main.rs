// Option 1 of #591 as a model: the race around axum's graceful end, with the library
// versions of the engine (axum 0.8.9, hyper 1.12.0, hyper-util 0.1.21, tokio 1.54.1).
// No engine. The state flag stands for "the engine does not run": 503 in /health and /api.
use axum::extract::ws::{WebSocketUpgrade, rejection::WebSocketUpgradeRejection};
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use std::io::Read;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

const LIMIT: Duration = Duration::from_secs(1);

#[derive(Clone, Copy, PartialEq, Debug)]
enum Life {
    Running,
    Stopping,
    TickFailed,
}

struct Api {
    life: watch::Sender<Life>,
    // The tick status of the engine: it can be set before anybody moves `life`.
    failed: AtomicBool,
    failed_seen: watch::Sender<bool>,
}

impl Api {
    fn running(&self) -> bool {
        !self.failed.load(Ordering::SeqCst) && *self.life.borrow() == Life::Running
    }
}

async fn health(State(api): State<Arc<Api>>) -> Response {
    if api.running() {
        (StatusCode::OK, "ok").into_response()
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "engine unavailable").into_response()
    }
}

async fn connect(
    socket: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    State(api): State<Arc<Api>>,
) -> Response {
    if !api.running() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    match socket {
        Ok(socket) => socket.on_upgrade(|_socket| async {}),
        Err(error) => error.into_response(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum End {
    AxumEnded,
    GaveUpFailed,
    GaveUpLimit,
}

// The wait of `serve` at lib.rs:169-173 with option 1.
async fn serve(listener: TcpListener, api: Arc<Api>) -> (End, Instant) {
    let routes = Router::new()
        .route("/health", get(health))
        .route("/version", get(|| async { "1" }))
        .route("/api", get(connect))
        .with_state(Arc::clone(&api));
    let mut stopped = api.life.subscribe();
    let served = axum::serve(listener, routes).with_graceful_shutdown(async move {
        let _ = stopped.wait_for(|life| *life != Life::Running).await;
    });
    let mut failed = api.failed_seen.subscribe();
    let mut left = api.life.subscribe();
    let end = tokio::select! {
        biased;
        _ = failed.wait_for(|failed| *failed) => End::GaveUpFailed,
        _ = served => End::AxumEnded,
        _ = async {
            let _ = left.wait_for(|life| *life != Life::Running).await;
            tokio::time::sleep(LIMIT).await;
        } => End::GaveUpLimit,
    };
    (end, Instant::now())
}

#[derive(Clone, Copy, PartialEq)]
enum Fail {
    // The tick failure moves `life` too: axum's signal sees it.
    WithLife,
    // Only the flag: `life` stays Running, axum's signal never fires.
    FlagOnly,
}

fn stop(api: &Api) {
    api.life.send_replace(Life::Stopping);
}

fn fail(api: &Api, how: Fail) {
    api.failed.store(true, Ordering::SeqCst);
    if how == Fail::WithLife {
        api.life.send_replace(Life::TickFailed);
    }
    api.failed_seen.send_replace(true);
}

struct Row {
    api: Arc<Api>,
    addr: std::net::SocketAddr,
    server: tokio::task::JoinHandle<(End, Instant)>,
    h: TcpStream,
    tasks_before: usize,
}

async fn row(first: &[u8]) -> Row {
    let tasks_before = tokio::runtime::Handle::current().metrics().num_alive_tasks();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let api = Arc::new(Api {
        life: watch::channel(Life::Running).0,
        failed: AtomicBool::new(false),
        failed_seen: watch::channel(false).0,
    });
    let server = tokio::spawn(serve(listener, Arc::clone(&api)));
    let mut h = TcpStream::connect(addr).await.unwrap();
    if !first.is_empty() {
        h.write_all(first).await.unwrap();
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    Row { api, addr, server, h, tasks_before }
}

// Reads until EOF or 700 ms with no byte. The status line, whether the server said
// `connection: close`, and whether the server closed.
async fn reply(h: &mut TcpStream) -> String {
    let mut all = Vec::new();
    let mut buf = [0u8; 4096];
    let mut eof = false;
    loop {
        match tokio::time::timeout(Duration::from_millis(700), h.read(&mut buf)).await {
            Ok(Ok(0)) => {
                eof = true;
                break;
            }
            Ok(Ok(n)) => all.extend_from_slice(&buf[..n]),
            Ok(Err(e)) => {
                return format!("read error {:?} after {} bytes", e.kind(), all.len());
            }
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&all).to_string();
    let status = text.lines().next().unwrap_or("(no answer)").to_string();
    let close = text.to_ascii_lowercase().contains("connection: close");
    format!("answer=[{status}] connection-close={close} closed-by-server={eof}")
}

async fn refused(addr: std::net::SocketAddr) -> String {
    match TcpStream::connect(addr).await {
        Ok(_) => "new connect ACCEPTED".into(),
        Err(e) => format!("new connect {:?}", e.kind()),
    }
}

fn ms(d: Duration) -> String {
    format!("{:.1} ms", d.as_secs_f64() * 1000.0)
}

fn tasks() -> usize {
    tokio::runtime::Handle::current().metrics().num_alive_tasks()
}

const G: &[u8] = b"G";
const REST_HEALTH: &[u8] = b"ET /health HTTP/1.1\r\nHost: x\r\n\r\n";

async fn after_give_up(r: &mut Row, end: End, at: Instant, trigger: Instant, rest: &[u8]) {
    println!(
        "  serve: {end:?} {} after the trigger; {}; tasks alive {} (before the row {}); Arc<Api> count {}",
        ms(at - trigger),
        refused(r.addr).await,
        tasks(),
        r.tasks_before,
        Arc::strong_count(&r.api)
    );
    tokio::time::sleep(Duration::from_millis(300)).await;
    println!(
        "  300 ms later: tasks alive {}, Arc<Api> count {}",
        tasks(),
        Arc::strong_count(&r.api)
    );
    if !rest.is_empty() {
        r.h.write_all(rest).await.unwrap();
        println!("  H sends the rest: {}", reply(&mut r.h).await);
        tokio::time::sleep(Duration::from_millis(50)).await;
        println!(
            "  then: tasks alive {}, Arc<Api> count {}",
            tasks(),
            Arc::strong_count(&r.api)
        );
    }
}

async fn rows(leftovers: &mut Vec<(String, std::net::TcpStream)>, apis: &mut Vec<Arc<Api>>) {
    println!("H1: H sent G and stays. Stop.");
    let mut r = row(G).await;
    let t = Instant::now();
    stop(&r.api);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, REST_HEALTH).await;

    println!("H2: H sent G. The tick fails (life moves to TickFailed).");
    let mut r = row(G).await;
    let t = Instant::now();
    fail(&r.api, Fail::WithLife);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, REST_HEALTH).await;

    println!("H2b: H sent G. The tick fails, only the flag (axum never sees a signal).");
    let mut r = row(G).await;
    let t = Instant::now();
    fail(&r.api, Fail::FlagOnly);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, REST_HEALTH).await;
    r.h.write_all(b"GET /version HTTP/1.1\r\nHost: x\r\n\r\n").await.unwrap();
    println!("  H asks again on the same connection: {}", reply(&mut r.h).await);

    println!("H2c: H sent a whole GET /version and idles. The tick fails, only the flag.");
    let mut r = row(b"GET /version HTTP/1.1\r\nHost: x\r\n\r\n").await;
    println!("  first: {}", reply(&mut r.h).await);
    let t = Instant::now();
    fail(&r.api, Fail::FlagOnly);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, b"").await;
    r.h.write_all(b"GET /api HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n").await.unwrap();
    println!("  H asks for an upgrade on the same connection: {}", reply(&mut r.h).await);

    println!("H3a: H sent no byte. Stop.");
    let mut r = row(b"").await;
    let t = Instant::now();
    stop(&r.api);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, b"").await;

    println!("H3b: H sent a whole GET /version, read the answer and idles. Stop.");
    let mut r = row(b"GET /version HTTP/1.1\r\nHost: x\r\n\r\n").await;
    println!("  first: {}", reply(&mut r.h).await);
    let t = Instant::now();
    stop(&r.api);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, b"").await;

    println!("H4: H sent G. Stop. H closes after 300 ms.");
    let r = row(G).await;
    let t = Instant::now();
    stop(&r.api);
    tokio::time::sleep(Duration::from_millis(300)).await;
    let closed = Instant::now();
    drop(r.h);
    let (end, at) = r.server.await.unwrap();
    println!(
        "  serve: {end:?} {} after the trigger, {} after H closed",
        ms(at - t),
        ms(at - closed)
    );

    println!("H5: H sent GET /version with no end of the header. Stop. H sends the end after 300 ms.");
    let mut r = row(b"GET /version HTTP/1.1\r\nHost: x\r\n").await;
    let t = Instant::now();
    stop(&r.api);
    tokio::time::sleep(Duration::from_millis(300)).await;
    let sent = Instant::now();
    r.h.write_all(b"\r\n").await.unwrap();
    let answer = reply(&mut r.h).await;
    let (end, at) = r.server.await.unwrap();
    println!("  H: {answer}");
    println!(
        "  serve: {end:?} {} after the trigger, {} after H sent the end",
        ms(at - t),
        ms(at - sent)
    );

    println!("H6: H sent half an upgrade request for /api. Stop. The limit passes. H sends the end.");
    let mut r = row(b"GET /api HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n").await;
    let t = Instant::now();
    stop(&r.api);
    let (end, at) = (&mut r.server).await.unwrap();
    after_give_up(&mut r, end, at, t, b"\r\n").await;

    println!("H7: H sent G. Stop. The tick fails after 300 ms.");
    let mut r = row(G).await;
    let t = Instant::now();
    stop(&r.api);
    tokio::time::sleep(Duration::from_millis(300)).await;
    let failed = Instant::now();
    fail(&r.api, Fail::WithLife);
    let (end, at) = (&mut r.server).await.unwrap();
    println!(
        "  serve: {end:?} {} after the Stop, {} after the failure",
        ms(at - t),
        ms(at - failed)
    );
    after_give_up(&mut r, end, at, failed, b"").await;
    apis.push(Arc::clone(&r.api));
    leftovers.push(("H7 (G, Stop, failed)".into(), r.h.into_std().unwrap()));

    println!("Left for the drop of the runtime:");
    let r = row(G).await;
    stop(&r.api);
    let (end, _) = r.server.await.unwrap();
    println!("  L1: G, Stop: {end:?}");
    apis.push(Arc::clone(&r.api));
    leftovers.push(("L1 (G, Stop, gave up)".into(), r.h.into_std().unwrap()));
    let r = row(G).await;
    fail(&r.api, Fail::FlagOnly);
    let (end, _) = r.server.await.unwrap();
    println!("  L2: G, failed flag only (signal task still waits): {end:?}");
    apis.push(Arc::clone(&r.api));
    leftovers.push(("L2 (G, flag only)".into(), r.h.into_std().unwrap()));
    let mut r = row(b"GET /version HTTP/1.1\r\nHost: x\r\n\r\n").await;
    let _ = reply(&mut r.h).await;
    fail(&r.api, Fail::FlagOnly);
    let (end, _) = r.server.await.unwrap();
    println!("  L3: idle keep-alive, failed flag only: {end:?}");
    apis.push(Arc::clone(&r.api));
    leftovers.push(("L3 (idle keep-alive, flag only)".into(), r.h.into_std().unwrap()));
    println!("  tasks alive before the drop: {}", tasks());
}

// Option 1 of #590 as a model: a thread of its own ends the devices and sends one
// signal; the async caller waits for it or for 2.5 s. The only blocking thread is held,
// as in tests/tick_failure.rs:25-29.
fn failed_engine_model() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .max_blocking_threads(1)
        .enable_all()
        .build()
        .unwrap();
    let (release_pool, pool_gate) = std::sync::mpsc::channel::<()>();
    let (release_hang, hang_gate) = std::sync::mpsc::channel::<()>();
    runtime.block_on(async move {
        let (started, parked) = tokio::sync::oneshot::channel();
        drop(tokio::task::spawn_blocking(move || {
            started.send(()).unwrap();
            let _ = pool_gate.recv();
        }));
        parked.await.unwrap();
        for (name, hang) in [("device end takes 300 ms", None), ("device end hangs", Some(hang_gate))] {
            let (done, ended) = tokio::sync::oneshot::channel::<()>();
            let at = Instant::now();
            std::thread::spawn(move || {
                match hang {
                    None => std::thread::sleep(Duration::from_millis(300)),
                    Some(gate) => {
                        let _ = gate.recv();
                    }
                }
                let _ = done.send(());
            });
            let result = tokio::time::timeout(Duration::from_millis(2500), ended).await;
            println!(
                "#590 model, {name}: {} after {}",
                if result.is_ok() { "the signal came" } else { "the limit ended the wait" },
                ms(at.elapsed())
            );
        }
    });
    drop(release_pool);
    let at = Instant::now();
    drop(runtime);
    println!("#590 model: runtime drop with the hung thread still in its hang: {}", ms(at.elapsed()));
    drop(release_hang);
}

fn main() {
    failed_engine_model();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let mut leftovers = Vec::new();
    let mut apis = Vec::new();
    runtime.block_on(rows(&mut leftovers, &mut apis));
    let at = Instant::now();
    let dropped = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| drop(runtime)));
    println!(
        "Runtime drop: {} in {}",
        if dropped.is_ok() { "no panic" } else { "PANIC" },
        ms(at.elapsed())
    );
    for api in &apis {
        print!("  Arc<Api> count after the drop: {}.", Arc::strong_count(api));
    }
    println!();
    for (name, mut stream) in leftovers {
        stream.set_nonblocking(false).unwrap();
        stream.set_read_timeout(Some(Duration::from_millis(500))).unwrap();
        let mut buf = [0u8; 64];
        let seen = match stream.read(&mut buf) {
            Ok(0) => "EOF: the server side closed".to_string(),
            Ok(n) => format!("{n} bytes"),
            Err(e) => format!("error {:?}", e.kind()),
        };
        println!("  {name}: {seen}");
    }
}
