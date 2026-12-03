use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::routing::get;
use axum::Router;
use futures_util::{FutureExt, SinkExt, StreamExt};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tokio_tungstenite::tungstenite::protocol::frame::coding::{Data, OpCode};
use tokio_tungstenite::tungstenite::protocol::frame::Frame;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message as C;

const LIMIT: usize = 1 << 20;

#[derive(Default)]
struct Stats { poll_ok: AtomicUsize, poll_pending: AtomicUsize, poll_err: AtomicUsize }

async fn close_once(mut socket: WebSocket, code: u16, st: &Stats) {
    let r = socket.send(Message::Close(Some(CloseFrame { code, reason: "too big".into() }))).now_or_never();
    match r {
        Some(Ok(())) => st.poll_ok.fetch_add(1, Ordering::SeqCst),
        None => st.poll_pending.fetch_add(1, Ordering::SeqCst),
        Some(Err(_)) => st.poll_err.fetch_add(1, Ordering::SeqCst),
    };
    drop(socket);
}

async fn serve_one(mut socket: WebSocket, st: Arc<Stats>) {
    while let Some(m) = socket.recv().await {
        match m {
            Ok(_) => continue,
            Err(e) => {
                let inner = e.into_inner();
                if let Some(tungstenite::Error::Capacity(_)) = inner.downcast_ref::<tungstenite::Error>() {
                    close_once(socket, 1009, &st).await;
                } else {
                    eprintln!("other error: {inner}");
                }
                return;
            }
        }
    }
}

async fn client(addr: std::net::SocketAddr, path: &str, case: char) -> String {
    let mut cfg = WebSocketConfig::default();
    cfg.max_message_size = None;
    cfg.max_frame_size = None;
    let tcp = tokio::net::TcpStream::connect(addr).await.unwrap();
    let (ws, _) = tokio_tungstenite::client_async_with_config(format!("ws://{addr}{path}"), tcp, Some(cfg)).await.unwrap();
    let (mut sink, mut stream) = ws.split();
    let seq = case.is_ascii_uppercase();
    let case = case.to_ascii_lowercase();
    let sender = tokio::spawn(async move {
        let r = match case {
            'a' => {
                let a = sink.send(C::Frame(Frame::message(vec![b' '; LIMIT], OpCode::Data(Data::Text), false))).await;
                if a.is_err() { a } else { sink.send(C::Frame(Frame::message(vec![b' '; 1], OpCode::Data(Data::Continue), true))).await }
            }
            'b' => sink.send(C::text(" ".repeat(LIMIT + 1))).await,
            'c' => sink.send(C::text(" ".repeat(16 * LIMIT))).await,
            'd' => sink.send(C::text("\"Subscribe\"")).await,
            _ => unreachable!(),
        };
        (r.is_ok(), sink)
    });
    let mut sender = Some(sender);
    let mut early = None;
    if seq {
        early = Some(sender.take().unwrap().await.unwrap());
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let first = tokio::time::timeout(std::time::Duration::from_secs(10), stream.next()).await;
    let (sent_ok, _sink) = match early { Some(e) => e, None => sender.take().unwrap().await.unwrap() };
    let got = match first {
        Err(_) => "timeout".to_string(),
        Ok(Some(Ok(C::Close(Some(f))))) => format!("close {}", u16::from(f.code)),
        Ok(Some(Ok(m))) => format!("msg {:?}", m.len()),
        Ok(Some(Err(e))) => format!("error {e}"),
        Ok(None) => "end".to_string(),
    };
    format!("{got} | send_ok={sent_ok}")
}

#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() {
    let st = Arc::new(Stats::default());
    let s1 = st.clone();
    let s2 = st.clone();
    let app = Router::new()
        .route("/api", get(move |ws: WebSocketUpgrade| { let s = s1.clone(); async move {
            ws.max_message_size(LIMIT).max_frame_size(LIMIT).on_upgrade(move |sock| serve_one(sock, s)) } }))
        .route("/full", get(move |ws: WebSocketUpgrade| { let s = s2.clone(); async move {
            ws.on_upgrade(move |sock| async move { close_once(sock, 1013, &s).await }) } }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let n: usize = std::env::args().nth(1).map(|s| s.parse().unwrap()).unwrap_or(50);
    for (case, path) in [('a', "/api"), ('b', "/api"), ('c', "/api"), ('d', "/full"), ('A', "/api"), ('B', "/api"), ('C', "/api"), ('D', "/full")] {
        let mut counts = std::collections::BTreeMap::new();
        for _ in 0..n {
            *counts.entry(client(addr, path, case).await).or_insert(0) += 1;
        }
        println!("case {case}: {counts:?}");
    }
    println!("one poll of send(Close): ok={} pending={} err={}", st.poll_ok.load(Ordering::SeqCst), st.poll_pending.load(Ordering::SeqCst), st.poll_err.load(Ordering::SeqCst));
}
