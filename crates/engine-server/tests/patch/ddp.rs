//! A fresh engine, a patched fixture and the DDP universe sent by its output.

use super::common::{Socket, command, connect, serve, taken};
use super::patch_once_read;
use engine::{Engine, Universes};
use serde_json::{Value, json};
use std::path::Path;
use std::time::Duration;
use tokio::net::UdpSocket;

const MARKER: usize = 500;

pub(super) struct Desk {
    pub(super) socket: Socket,
    udp: UdpSocket,
    marker: u8,
}

pub(super) fn raw(address: usize, value: u8) -> Value {
    json!({"SetChannel": {"channel": {"universe": 1, "address": address}, "value": value}})
}

impl Desk {
    pub(super) async fn patch(
        folder: &str,
        name: &str,
        maker: &str,
        model: &str,
        mode: &str,
    ) -> Self {
        let (engine, sender) = Engine::start(Universes::ONE).unwrap();
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join(folder);
        let mut socket = connect(serve(engine, sender, Some(folder)).await).await;
        let patch = json!({"Patch": {
            "name": name, "maker": maker, "model": model, "mode": mode,
            "at": {"universe": 1, "address": 1}
        }});
        assert_eq!(
            patch_once_read(&mut socket, &patch).await,
            json!({"Patched": {"fixture": 1}})
        );
        let udp = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let ddp =
            json!({"Ddp": {"address": udp.local_addr().unwrap().to_string(), "color": "Rgbw"}});
        let mut desk = Self {
            socket,
            udp,
            marker: 0,
        };
        desk.send(json!({"SetOutput": {
            "output": 1, "kind": ddp, "universes": {"first": 1, "count": 1}, "rate": null
        }}))
        .await;
        desk
    }

    pub(super) async fn send(&mut self, request: Value) {
        let reply = command(&mut self.socket, request.clone()).await;
        assert!(taken(&reply), "{request}: {reply}");
    }

    /// The complete fixture footprint from channel 1. A marker at 1:500 distinguishes
    /// fresh output even when the expected value is zero or repeats an earlier frame.
    pub(super) async fn expect(&mut self, bytes: &[u8]) {
        self.marker += 1;
        self.send(raw(MARKER, self.marker)).await;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut packet = [0; 1500];
            loop {
                let size = self.udp.recv(&mut packet).await.unwrap();
                assert_eq!(size, 522);
                assert_eq!(packet[0], 0x41);
                assert_eq!(packet[2..10], [0x1b, 1, 0, 0, 0, 0, 2, 0]);
                if packet[10 + MARKER - 1] == self.marker {
                    let payload = &packet[10..size];
                    assert_eq!(&payload[..bytes.len()], bytes, "marker {}", self.marker);
                    assert!(
                        payload[bytes.len()..MARKER - 1]
                            .iter()
                            .all(|&byte| byte == 0)
                    );
                    assert!(payload[MARKER..].iter().all(|&byte| byte == 0));
                    break;
                }
            }
        })
        .await
        .expect("a complete DDP frame with the new marker");
    }
}
