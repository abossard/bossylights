//! The WLED simulator (github.com/abossard/wled-sim), a program outside this repository. The
//! frames of the scripts go to it through the DDP output, as a wall with 1 group for each
//! script, and it tells the pixels that it shows.
#![allow(
    dead_code,
    reason = "the test and the example use a part of this module"
)]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream, UdpSocket};
use std::process::{Child, Command, Stdio};

use engine_core::{Color, Outcome, OutputKind};
use matrix_preview::{Cell, Channels, MatrixPreview};
use outputs::Device;
use serde_json::Value;

use crate::fork::{CELLS, GROUP, number, place, repository, word};

/// The groups in 1 row of the wall.
const ACROSS: usize = 10;
/// The most bytes of pixels in 1 DDP packet.
const PACKET: usize = 1440;
/// The most times that the simulator tells its counts before it shows a picture. It shows
/// 1 picture in 15 ms, and in this time it answers some 100 times.
const ANSWERS: usize = 100_000;

/// The output to a DDP device at `port` of this Mac.
fn output(port: u16, channels: Channels) -> OutputKind {
    OutputKind::Ddp {
        address: SocketAddrV4::new(Ipv4Addr::LOCALHOST, port),
        color: match channels {
            Channels::Rgb => Color::Rgb,
            Channels::Rgbw => Color::Rgbw,
        },
    }
}

/// The most animations on 1 wall: the full rows of groups that 1 DDP output can send.
pub fn most(channels: Channels) -> usize {
    let limits = outputs::limits(output(0, channels));
    let row = ACROSS * CELLS * usize::from(limits.whole.get());
    ACROSS * (usize::from(limits.universes) * engine_core::ADDRESSES / row)
}

/// The wall at `frame`: each animation is the list of the cells of all its frames.
pub fn wall(animations: &[Vec<Cell>], frame: usize, channels: Channels) -> MatrixPreview {
    let rows = animations.len().div_ceil(ACROSS) * usize::from(GROUP.1);
    let mut wall = MatrixPreview::new(ACROSS as u16 * GROUP.0, rows as u16, channels);
    for (at, cells) in animations.iter().enumerate() {
        place(
            &mut wall,
            (at % ACROSS) as u16 * GROUP.0,
            at / ACROSS * usize::from(GROUP.1),
            &cells[frame * CELLS..][..CELLS],
        );
    }
    wall
}

/// The number of the animation that has the cell `at` of a wall.
pub fn animation(at: usize) -> usize {
    let columns = ACROSS * usize::from(GROUP.0);
    let (column, row) = (at % columns, at / columns);
    row / usize::from(GROUP.1) * ACROSS + column / usize::from(GROUP.0)
}

/// The bytes of each cell of a wall: red, green and blue, or the 3 less the white part, then
/// the white part.
pub fn pixels(wall: &MatrixPreview) -> Vec<Vec<u8>> {
    let pixel = |cell: &Cell| {
        let Cell { r, g, b } = *cell;
        match wall.channels() {
            Channels::Rgb => vec![r, g, b],
            Channels::Rgbw => {
                let white = cell.white();
                vec![r - white, g - white, b - white, white]
            }
        }
    };
    wall.cells().iter().map(pixel).collect()
}

/// A simulator with the size and the channels of a wall. It ends when this value drops.
pub struct Simulator {
    program: Child,
    http: BufReader<TcpStream>,
    output: Box<dyn Device>,
}

/// What the simulator has counted since its start.
struct Counts {
    packets: u64,
    pictures: u64,
}

impl Simulator {
    /// A simulator with no window.
    pub fn hidden(wall: &MatrixPreview) -> Simulator {
        Simulator::start(wall, &["-headless"])
    }

    /// A simulator with its window.
    pub fn window(wall: &MatrixPreview) -> Simulator {
        Simulator::start(wall, &[])
    }

    fn start(wall: &MatrixPreview, options: &[&str]) -> Simulator {
        let source = std::env::var("WLED_SIMULATOR").expect(
            "WLED_SIMULATOR: the folder with the source of the WLED simulator, github.com/abossard/wled-sim",
        );
        let built = repository("harness/out/wled-sim");
        let go = Command::new("go")
            .args(["build", "-C", &source, "-o"])
            .arg(&built)
            .arg("./cmd")
            .status();
        assert!(
            go.is_ok_and(|status| status.success()),
            "go build in {source}"
        );

        // The simulator takes numbers of ports only: these 2 are free now.
        let free = (Ipv4Addr::LOCALHOST, 0);
        let http = TcpListener::bind(free).and_then(|socket| socket.local_addr());
        let ddp = UdpSocket::bind(free).and_then(|socket| socket.local_addr());
        let (http, ddp) = (http.expect("a port"), ddp.expect("a port").port());
        let mut program = Command::new(&built)
            .args(options)
            .args(["-http", &http.to_string(), "-ddp-port", &ddp.to_string()])
            .args(["-cols", &wall.columns().to_string()])
            .args(["-rows", &wall.rows().to_string(), "-wiring", "row"])
            .args([
                &format!("-rgbw={}", wall.channels() == Channels::Rgbw),
                "-strict-order=false",
                // A pause of the test ends no DDP session.
                "-realtime-timeout-ms=86400000",
                "-name=Bossylights FX scripts",
            ])
            .stdout(Stdio::null())
            .spawn()
            .expect("the simulator");
        let http = loop {
            if let Ok(http) = TcpStream::connect(http) {
                break BufReader::new(http);
            }
            let ended = program.try_wait().expect("the state of the simulator");
            assert!(ended.is_none(), "the simulator ended at its start");
        };
        let output = outputs::open(output(ddp, wall.channels())).expect("the DDP output");
        let mut simulator = Simulator {
            program,
            http,
            output,
        };
        // The simulator shows each packet alone until the first wall is complete, as WLED does.
        simulator.show(wall);
        simulator
    }

    /// False after a person closed the window.
    pub fn runs(&mut self) -> bool {
        matches!(self.program.try_wait(), Ok(None))
    }

    /// Sends a wall 1 time. The simulator shows it if 15 ms passed after the last one.
    pub fn send(&mut self, wall: &MatrixPreview) -> Outcome {
        self.output.take(&pixels(wall).concat())
    }

    /// Sends a wall until the simulator shows it, and gives the pixels that it shows.
    pub fn show(&mut self, wall: &MatrixPreview) -> Vec<Vec<u8>> {
        let start = self.counts();
        let mut sent = start.packets;
        for _ in 0..ANSWERS {
            let now = self.counts();
            // No packet is on its way, so all pixels are from this wall.
            if now.packets >= sent {
                if now.pictures > start.pictures {
                    return self.shown();
                }
                if self.send(wall) == Outcome::Accepted {
                    sent += pixels(wall).concat().len().div_ceil(PACKET) as u64;
                }
            }
        }
        panic!("the simulator does not show the picture");
    }

    fn counts(&mut self) -> Counts {
        let counts = self.get("/api/inspect/stats");
        Counts {
            packets: number(&counts["ddpPackets"]),
            pictures: number(&counts["showCount"]),
        }
    }

    fn shown(&mut self) -> Vec<Vec<u8>> {
        let shown = self.get("/api/inspect/framebuffer");
        let pixels = bytes(word(&shown["raw"]));
        let size = number(&shown["bpp"]) as usize;
        pixels.chunks(size).map(<[u8]>::to_vec).collect()
    }

    /// The JSON answer of the simulator at `path`.
    fn get(&mut self, path: &str) -> Value {
        write!(
            self.http.get_mut(),
            "GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n"
        )
        .expect("a request");
        let status = self.line();
        assert_eq!(
            status, "HTTP/1.1 200 OK",
            "{path}: use the newest source of the simulator"
        );
        let mut length = None;
        loop {
            let header = self.line();
            if header.is_empty() {
                break;
            }
            if let Some(value) = header.strip_prefix("Content-Length: ") {
                length = Some(value.parse().expect("a length"));
            }
        }
        let body = match length {
            Some(length) => self.read(length),
            // With no length, the body comes in chunks: each has its length, and the last has 0.
            None => {
                let mut body = Vec::new();
                loop {
                    let length = usize::from_str_radix(&self.line(), 16).expect("a length");
                    body.extend(self.read(length));
                    self.line();
                    if length == 0 {
                        break body;
                    }
                }
            }
        };
        serde_json::from_slice(&body).expect("JSON")
    }

    fn line(&mut self) -> String {
        let mut line = String::new();
        self.http.read_line(&mut line).expect("an answer");
        line.trim_end().to_owned()
    }

    fn read(&mut self, length: usize) -> Vec<u8> {
        let mut bytes = vec![0; length];
        self.http.read_exact(&mut bytes).expect("an answer");
        bytes
    }
}

/// The bytes of a Base64 text.
fn bytes(text: &str) -> Vec<u8> {
    const DIGITS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let digit = |letter: u8| DIGITS.iter().position(|one| *one == letter);
    let digits: Vec<usize> = text.bytes().map_while(digit).collect();
    let group = |digits: &[usize]| {
        let bits = (0..4).fold(0, |bits, at| bits << 6 | digits.get(at).unwrap_or(&0));
        (bits as u32).to_be_bytes()[1..digits.len()].to_vec()
    };
    digits.chunks(4).flat_map(group).collect()
}

impl Drop for Simulator {
    fn drop(&mut self) {
        let _ = self.program.kill();
        let _ = self.program.wait();
    }
}
