//! A failed tick closes clients even while an earlier edit holds up their replies.

mod common;

use common::{HANG_GUARD, Socket, answer, command, connect, send};
use engine::{Engine, Universes};
use futures_util::StreamExt;
use serde_json::json;
use tokio::net::{TcpListener, UdpSocket};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;

async fn closed(socket: &mut Socket) {
    let message = timeout(HANG_GUARD, socket.next())
        .await
        .expect("hang: the failed tick must close every socket while the prepare is still parked");
    assert!(
        matches!(message, None | Some(Err(_) | Ok(Message::Close(_)))),
        "a failed tick still delivered {message:?}"
    );
}

#[test]
fn a_failed_tick_discards_buffered_replies_even_if_stop_is_draining_them() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .max_blocking_threads(1)
        .enable_all()
        .build()
        .unwrap();
    for stop_first in [false, true] {
        runtime.block_on(async {
            let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
            let (engine, sender, wakes) =
                Engine::start_stepped(Universes::new(1).unwrap(), Box::new(outputs::open)).unwrap();
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let server = tokio::spawn(engine_server::serve(listener, engine, sender, None, None));
            let mut pending = connect(address).await;
            let mut other = connect(address).await;
            let route = json!({"SetOutput": {
                "output": 1, "kind": {"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgb"}},
                "universes": {"first": 1, "count": 1}
            }});
            assert_eq!(command(&mut pending, route).await, "Accepted");

            // Hold the only blocking thread, so the edit cannot complete before the fault.
            let (release, gate) = std::sync::mpsc::channel::<()>();
            let (started, parked) = tokio::sync::oneshot::channel();
            let blocker = tokio::task::spawn_blocking(move || {
                started.send(()).unwrap();
                let _ = gate.recv();
            });
            parked.await.unwrap();
            let edit = json!({"RemoveGroup": {"name": "missing"}});
            send(&mut pending, &json!({"Send": {"command": edit}})).await;
            send(&mut pending, &json!("Subscribe")).await;
            send(&mut pending, &json!("Query")).await;
            let press = json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 91}});
            send(&mut pending, &json!({"Send": {"command": press}})).await;

            // The byte proves the server took all four ordered requests. The press's
            // Accepted and both pictures are behind the parked edit on this connection.
            timeout(HANG_GUARD, async {
                let mut packet = [0; 2048];
                loop {
                    let size = udp.recv(&mut packet).await.unwrap();
                    if size > 10 && packet[4..8] == [0; 4] && packet[10] == 91 {
                        break;
                    }
                }
            })
            .await
            .expect("hang: the press behind the edit must reach the adapter");
            if stop_first {
                send(&mut other, &json!("Stop")).await;
                assert_eq!(answer(&mut other).await, "Stopping");
                closed(&mut other).await;
                // The listener has shut down. Only the pending socket still has replies to drain.
                timeout(HANG_GUARD, async {
                    loop {
                        match tokio::net::TcpStream::connect(address).await {
                            Ok(stream) => drop(stream),
                            Err(error) if error.kind() == std::io::ErrorKind::ConnectionRefused => break,
                            Err(error) if error.kind() == std::io::ErrorKind::ConnectionReset => {},
                            Err(error) => panic!("could not check the listener: {error}"),
                        }
                        tokio::task::yield_now().await;
                    }
                })
                .await
                .expect("hang: Stop must close the listener before the tick fails");
            }
            wakes.fail_tick();
            closed(&mut pending).await;
            if !stop_first {
                closed(&mut other).await;
            }
            let result = timeout(HANG_GUARD, server)
                .await
                .expect("hang: failure must end serve with the prepare still parked")
                .unwrap();
            let error = result.err().expect("a tick unwind must fail serve");
            assert!(error.get_ref().is_some_and(|e| e.is::<engine::TickFailed>()), "{error}");
            drop(release);
            blocker.await.unwrap();
        });
    }
}
