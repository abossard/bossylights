//! `cargo run --release --example listen -- <port>`: listens for VirtualDJ on a TCP port and prints one line for each beat and each tempo of a song.

mod serve;

use std::net::TcpListener;
use std::process::ExitCode;

fn main() -> ExitCode {
    let Some(port) = std::env::args()
        .nth(1)
        .and_then(|port| port.parse::<u16>().ok())
    else {
        eprintln!("usage: listen <port>");
        return ExitCode::from(2);
    };
    let listener = match TcpListener::bind(("0.0.0.0", port)) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("cannot listen on port {port}: {error}");
            return ExitCode::FAILURE;
        }
    };
    println!("listening for OS2L on port {port}");
    serve::serve(&listener, &mut |line| println!("{line}"));
    ExitCode::SUCCESS
}
