//! Experiment for #589: a client that reads nothing, then Stop from another client.

mod common;

use common::{answer, connect as open, send};
use engine::{Engine, Universes};
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::Message;

async fn run(then_read: bool) {
    let (engine, sender) = Engine::start(Universes::new(2).unwrap()).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let mut served = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
    let mut b = open(address).await;
    send(&mut b, &json!("Query")).await;
    let reply = answer(&mut b).await.to_string();
    eprintln!("EXP one Query reply: {} bytes", reply.len());

    let a = open(address).await;
    let (mut a_write, mut a_read) = a.split();
    let sent = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&sent);
    let started = Instant::now();
    let writer = tokio::spawn(async move {
        loop {
            a_write.send(Message::text(r#""Query""#)).await.unwrap();
            counter.fetch_add(1, Ordering::Relaxed);
        }
    });
    // Wait until the count of sent commands stays fixed for 5 s.
    let (mut last, mut since) = (0, Instant::now());
    loop {
        tokio::time::sleep(Duration::from_millis(100)).await;
        let now = sent.load(Ordering::Relaxed);
        if now != last {
            (last, since) = (now, Instant::now());
        } else if since.elapsed() > Duration::from_secs(5) {
            break;
        }
    }
    let filled = since.duration_since(started);
    eprintln!(
        "EXP A sent {last} Query commands, then the engine took no more bytes for 5 s; fill time {filled:?}; reply bytes about {}",
        last * reply.len()
    );

    send(&mut b, &json!("Stop")).await;
    let stop_at = Instant::now();
    eprintln!("EXP B reply to Stop: {}", answer(&mut b).await);
    let ended = tokio::time::timeout(Duration::from_secs(45), &mut served).await;
    match &ended {
        Ok(result) => eprintln!(
            "EXP serve ended {:?} after Stop, ok={}",
            stop_at.elapsed(),
            matches!(result, Ok(Ok(_)))
        ),
        Err(_) => eprintln!("EXP serve did NOT end within 45 s after Stop"),
    }
    let b_closed = tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            match b.next().await {
                Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                Some(Ok(_)) => {}
            }
        }
    })
    .await
    .is_ok();
    eprintln!("EXP B connection closed: {b_closed}");
    if ended.is_ok() {
        return;
    }
    writer.abort();
    let _ = writer.await;
    let unblock = Instant::now();
    if then_read {
        let mut messages = 0usize;
        let mut bytes = 0usize;
        let got_close = tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                match a_read.next().await {
                    Some(Ok(Message::Close(_))) => return true,
                    Some(Ok(message)) => {
                        messages += 1;
                        bytes += message.len();
                    }
                    Some(Err(_)) | None => return false,
                }
            }
        })
        .await;
        eprintln!("EXP A read {messages} messages, {bytes} bytes, then close={got_close:?} after {:?}", unblock.elapsed());
    } else {
        drop(a_read);
        eprintln!("EXP A dropped");
    }
    let ended = tokio::time::timeout(Duration::from_secs(60), &mut served).await;
    match ended {
        Ok(result) => eprintln!(
            "EXP serve ended {:?} after A read or closed, ok={}",
            unblock.elapsed(),
            matches!(result, Ok(Ok(_)))
        ),
        Err(_) => eprintln!("EXP serve did NOT end within 60 s after A read or closed"),
    }
}

#[tokio::test]
async fn a_client_that_reads_nothing_then_reads() {
    run(true).await;
}

#[tokio::test]
async fn a_client_that_reads_nothing_then_closes() {
    run(false).await;
}
