use engine_core::{Color, OutputKind};
use std::net::{SocketAddr, UdpSocket};

/// Listen at the other end of a real DDP output. A read has no limit.
pub fn receiver(color: Color) -> (UdpSocket, OutputKind) {
    let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
    let SocketAddr::V4(address) = socket.local_addr().unwrap() else {
        unreachable!("bound to IPv4 loopback");
    };
    (socket, OutputKind::Ddp { address, color })
}
