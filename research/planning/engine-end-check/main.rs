use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream};

async fn case(name: &str, payload: &[u8]) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let app = axum::Router::new().route("/", axum::routing::get(|| async { "ok" }));
    let server = tokio::spawn(async move {
        axum::serve(listener, app)
            .with_graceful_shutdown(async move { let _ = rx.await; })
            .await
    });
    let mut client = TcpStream::connect(addr).await.unwrap();
    if !payload.is_empty() {
        client.write_all(payload).await.unwrap();
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    let at = Instant::now();
    tx.send(()).unwrap();
    match tokio::time::timeout(Duration::from_secs(5), server).await {
        Ok(_) => println!("{name}: serve returned {:?} after the signal", at.elapsed()),
        Err(_) => println!("{name}: serve did NOT return within 5 s"),
    }
    drop(client);
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    case("no bytes", b"").await;
    case("one byte G", b"G").await;
    case("half a request", b"GET / HTTP/1.1\r\nHost: x\r\n").await;
    case("PRI prefix 3 bytes", b"PRI").await;
    case("whole request, keep-alive", b"GET / HTTP/1.1\r\nHost: x\r\n\r\n").await;
}
