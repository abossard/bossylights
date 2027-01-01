//! The devices on the network that can show pixels. [`Search::look`] finds them in 4 ways, because no
//! single one finds all of them:
//!
//! | Who | How it is found | Its name and its maker |
//! |---|---|---|
//! | WLED | it announces `_wled._tcp`, and it does not answer the status query of DDP | from its page `/json/info` |
//! | another DDP device | it answers the status query ([`crate::ddp`]) | from its answer |
//! | an Art-Net node | it answers `ArtPoll` ([`crate::art_net`]) | from its answer, with its first universe |
//! | an address that the operator typed | it opens or refuses a TCP connection | from its page `/json/info`, if it has one |
//!
//! The system still lists a WLED for some minutes after its cable is out, so an announced one counts
//! only while it takes a connection.
//!
//! The page of a WLED also gives its pixel panel ([`Facts::panel`]). The desk only reads from a device. WLED
//! puts its 2D map and its colour order on the DDP data itself, so the first pixel is top left, and each
//! row starts on the same side.

use crate::{art_net, ddp};
use engine_core::{ArtNetUniverse, Panel, PixelOrder, Pixels, Split, Wiring};
use nix::ifaddrs::getifaddrs;
use nix::net::if_::InterfaceFlags;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream, ToSocketAddrs, UdpSocket};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

/// How long a search waits for each device.
const ANSWER_WITHIN: Duration = Duration::from_secs(1);
/// More bytes than a UDP reply of a device has.
const MOST_REPLY: usize = 1500;
/// The port of the page of a WLED.
const PAGE: u16 = 80;
/// More bytes than the page `/json/info` of a WLED has.
const MOST_READ: u64 = 64 * 1024;
/// A device goes from the list after this many searches with no answer: a wireless network loses packets.
const MISSES: u8 = 2;

/// A device that answers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Found {
    pub address: SocketAddrV4,
    pub facts: Facts,
}

/// What a device says about itself.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Facts {
    /// Empty when it does not say its name.
    pub name: String,
    /// Empty when it does not say its maker.
    pub maker: String,
    pub leds: Option<u32>,
    /// The pixel panel with its columns, its rows and its colours. A strip has 1 row. None when it does
    /// not say them.
    pub panel: Option<Panel>,
    /// The Art-Net universe of the first port of an Art-Net node. None: a DDP device.
    pub first: Option<ArtNetUniverse>,
}

/// Whether both addresses are of 1 device: it can take DDP and Art-Net, each at a port of its own. The
/// devices of a test share the address of the computer, so there the port counts too.
pub fn same_device(left: SocketAddrV4, right: SocketAddrV4) -> bool {
    left.ip() == right.ip() && (left.port() == right.port() || !left.ip().is_loopback())
}

pub struct Search {
    /// The address that its sockets listen on.
    listen: Ipv4Addr,
    /// The devices that answered, each with its searches since then.
    known: BTreeMap<SocketAddrV4, (Facts, u8)>,
    announced: Option<Announced>,
}

impl Search {
    /// A search whose sockets listen on `listen`: on each address of this computer, or in a test only on
    /// `127.0.0.1`, and then it finds only devices on this computer. A debug build with
    /// [`TEST_BROADCAST`] always takes `127.0.0.1`.
    pub fn new(listen: Ipv4Addr) -> Self {
        #[cfg(debug_assertions)]
        let listen = if std::env::var_os(TEST_BROADCAST).is_some() {
            Ipv4Addr::LOCALHOST
        } else {
            listen
        };
        Self {
            listen,
            known: BTreeMap::new(),
            announced: None,
        }
    }

    /// 1 search: the devices that answer now, in the order of their addresses. `used`: the addresses
    /// of the outputs. Needs about 1 second, and 1 more when a device does not answer. `read_again`: it
    /// also reads the pages that it read before, because a device can have another size now.
    pub fn look(&mut self, used: &[SocketAddrV4], read_again: bool) -> Vec<Found> {
        if self.announced.as_ref().is_none_or(Announced::ended) {
            self.announced = Announced::start().ok();
        }
        let listen = self.listen;
        let (mut answers, nodes) = thread::scope(|scope| {
            let nodes = scope.spawn(move || art_net::answered(listen));
            (ddp::answered(listen), nodes.join().unwrap_or_default())
        });
        answers.extend(nodes);
        let mut ask: BTreeMap<SocketAddrV4, (u16, String)> = BTreeMap::new();
        if !listen.is_loopback() {
            ask.extend(used.iter().map(|at| (*at, (PAGE, String::new()))));
        }
        ask.extend(self.announced.iter().flat_map(Announced::devices));
        ask.retain(|at, _| {
            !answers.contains_key(at) && (!listen.is_loopback() || at.ip().is_loopback())
        });
        let known = &self.known;
        thread::scope(|scope| {
            let asked: Vec<_> = (ask.into_iter())
                .map(|(at, (page, name))| {
                    let facts = known.get(&at).map(|(facts, _)| facts);
                    (
                        at,
                        scope.spawn(move || reached(at, page, name, facts, read_again)),
                    )
                })
                .collect();
            for (at, asked) in asked {
                if let Ok(Some(facts)) = asked.join() {
                    answers.insert(at, facts);
                }
            }
        });
        for (_, misses) in self.known.values_mut() {
            *misses += 1;
        }
        for (at, facts) in answers {
            self.known.insert(at, (facts, 0));
        }
        self.known.retain(|_, (_, misses)| *misses < MISSES);
        // A WLED takes DDP and Art-Net, and shows 1 time, with DDP.
        let is_second = |node: SocketAddrV4, facts: &Facts| {
            let ddp = |(at, (facts, _)): (&SocketAddrV4, &(Facts, u8))| {
                facts.first.is_none() && same_device(*at, node)
            };
            facts.first.is_some() && !used.contains(&node) && self.known.iter().any(ddp)
        };
        (self.known.iter())
            .filter(|(address, (facts, _))| !is_second(**address, facts))
            .map(|(address, (facts, _))| Found {
                address: *address,
                facts: facts.clone(),
            })
            .collect()
    }
}

/// Sends `query` from `socket`, which listens on `listen`, to `port` of each address of [`broadcasts`],
/// then gives each reply with its source to `take` until [`ANSWER_WITHIN`] ends or the socket fails.
pub(crate) fn ask(
    socket: &UdpSocket,
    listen: Ipv4Addr,
    port: u16,
    query: &[u8],
    mut take: impl FnMut(&[u8], SocketAddrV4),
) -> io::Result<()> {
    socket.set_broadcast(true)?;
    for to in broadcasts(listen, port) {
        // A network that refuses the query hides no device of another network.
        let _ = socket.send_to(query, to);
    }
    let until = Instant::now() + ANSWER_WITHIN;
    let mut reply = [0; MOST_REPLY];
    while let Some(left) =
        (until.checked_duration_since(Instant::now())).filter(|left| !left.is_zero())
    {
        socket.set_read_timeout(Some(left))?;
        let Ok((size, from)) = socket.recv_from(&mut reply) else {
            break;
        };
        if let (Some(packet), SocketAddr::V4(from)) = (reply.get(..size), from) {
            take(packet, from);
        }
    }
    Ok(())
}

/// The broadcast address of each network interface that is up, on `port`. None for a socket that listens
/// only on this computer. A debug build with [`TEST_BROADCAST`] has only that address.
fn broadcasts(listen: Ipv4Addr, port: u16) -> Vec<SocketAddrV4> {
    #[cfg(debug_assertions)]
    if let Some(test) = std::env::var_os(TEST_BROADCAST) {
        return test
            .to_str()
            .and_then(|to| to.parse().ok())
            .into_iter()
            .collect();
    }
    if listen.is_loopback() {
        return Vec::new();
    }
    let Ok(interfaces) = getifaddrs() else {
        return Vec::new();
    };
    interfaces
        .filter(|interface| {
            interface
                .flags
                .contains(InterfaceFlags::IFF_UP | InterfaceFlags::IFF_BROADCAST)
        })
        .filter_map(|interface| {
            let broadcast = SocketAddrV4::from(*interface.broadcast?.as_sockaddr_in()?);
            Some(SocketAddrV4::new(*broadcast.ip(), port))
        })
        .collect()
}

/// The address that stands for the broadcast address of the network in a test, for a
/// debug build only.
#[cfg(debug_assertions)]
const TEST_BROADCAST: &str = "BOSSYLIGHTS_TEST_BROADCAST";

/// The DDP port of an announced WLED. A debug build takes the one of `BOSSYLIGHTS_TEST_DDP_PORT`, so that
/// a test takes no frames from another device on this computer.
fn ddp_port() -> u16 {
    #[cfg(debug_assertions)]
    if let Some(port) = std::env::var("BOSSYLIGHTS_TEST_DDP_PORT")
        .ok()
        .and_then(|port| port.parse().ok())
    {
        return port;
    }
    ddp::PORT
}

/// Connects to the device at `at`. `None` when nothing is there. It reads the page only the first time
/// and with `read_again`, so a WLED that shows frames has almost no work with it.
fn reached(
    at: SocketAddrV4,
    page: u16,
    name: String,
    known: Option<&Facts>,
    read_again: bool,
) -> Option<Facts> {
    let to = SocketAddr::from((*at.ip(), page));
    let mut stream = match TcpStream::connect_timeout(&to, ANSWER_WITHIN) {
        Ok(stream) => stream,
        // A device that announced no page is there and has none. A WLED always has its page.
        Err(error) if error.kind() == ErrorKind::ConnectionRefused && name.is_empty() => {
            return Some(Facts::default());
        }
        Err(_) => return None,
    };
    let known = known.filter(|facts| facts.leds.is_some()).cloned();
    if known.is_some() && !read_again {
        return known;
    }
    let page = match info(&mut stream) {
        Ok(page) => page,
        Err(_) if known.is_some() => return known,
        Err(_) => Value::Null,
    };
    let leds = page.pointer("/leds/count").and_then(Value::as_u64);
    Some(Facts {
        name: (page.get("name").and_then(Value::as_str)).map_or(name, str::to_owned),
        maker: ddp::text(&page, "brand"),
        leds: leds.and_then(|leds| u32::try_from(leds).ok()),
        panel: panel(&page),
        first: None,
    })
}

/// The pixel panel of the page `/json/info`: `matrix` is there only for a 2D matrix. Bit 1 of `lc` says
/// that the white channel takes a value, and an older WLED has only `rgbw`.
fn panel(page: &Value) -> Option<Panel> {
    let leds = page.get("leds")?;
    let pixels = |of: &Value| Pixels::try_from(u16::try_from(of.as_u64()?).ok()?).ok();
    let (columns, rows) = match leds.get("matrix") {
        Some(matrix) => (pixels(matrix.get("w")?)?, pixels(matrix.get("h")?)?),
        None => (pixels(leds.get("count")?)?, Pixels::try_from(1).ok()?),
    };
    let has_white = match leds.get("lc").and_then(Value::as_u64) {
        Some(capabilities) => capabilities & 0b10 != 0,
        None => leds.get("rgbw")?.as_bool()?,
    };
    Some(Panel {
        columns,
        rows,
        color: if has_white {
            PixelOrder::Rgbw
        } else {
            PixelOrder::Rgb
        },
        wiring: Wiring {
            split: Split::FullPixels,
            ..Wiring::default()
        },
    })
}

/// The page `/json/info` of a WLED.
fn info(stream: &mut TcpStream) -> io::Result<Value> {
    stream.set_read_timeout(Some(ANSWER_WITHIN))?;
    stream.set_write_timeout(Some(ANSWER_WITHIN))?;
    stream.write_all(b"GET /json/info HTTP/1.0\r\nHost: wled\r\n\r\n")?;
    let mut answer = Vec::new();
    stream.take(MOST_READ).read_to_end(&mut answer)?;
    let text = String::from_utf8_lossy(&answer);
    let (_, body) = text.split_once("\r\n\r\n").ok_or(ErrorKind::InvalidData)?;
    Ok(serde_json::from_str(body)?)
}

/// The shell that runs `dns-sd`, and that ends it when its own input closes: so it also ends with an
/// engine that crashes.
const WATCH: &str = r#"dns-sd -Z _wled._tcp local & lists=$!; read -r line; kill "$lists""#;

/// The WLED devices that the system hears. `dns-sd` runs as long as the search, and prints each new one.
struct Announced {
    shell: Child,
    #[expect(
        clippy::disallowed_types,
        reason = "the thread that searches locks, and the output thread never does"
    )]
    services: Arc<Mutex<BTreeSet<Service>>>,
    reader: JoinHandle<()>,
}

/// The name of a WLED, the port of its page and the name of its computer in the network.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Service {
    name: String,
    page: u16,
    host: String,
}

impl Announced {
    #[expect(
        clippy::disallowed_types,
        reason = "the thread that searches starts the shell and shares its names, and the output thread never does"
    )]
    fn start() -> io::Result<Self> {
        let mut shell = Command::new("sh")
            .args(["-c", WATCH])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let output = shell.stdout.take().ok_or(ErrorKind::BrokenPipe)?;
        let services = Arc::default();
        let found: Arc<Mutex<BTreeSet<Service>>> = Arc::clone(&services);
        let reader = thread::Builder::new()
            .name("wled names".into())
            .spawn(move || {
                let lines = BufReader::new(output).lines().map_while(Result::ok);
                for service in lines.filter_map(|line| service(&line)) {
                    lock(&found).insert(service);
                }
            })?;
        Ok(Self {
            shell,
            services,
            reader,
        })
    }

    /// `dns-sd` ended by itself.
    fn ended(&self) -> bool {
        self.reader.is_finished()
    }

    /// Each device: its address for DDP, the port of its page and its name. The system looks up the
    /// address each time, because the network can give a device another one.
    fn devices(&self) -> Vec<(SocketAddrV4, (u16, String))> {
        let services = lock(&self.services).clone();
        let device = |Service { name, page, host }| {
            let mut addresses = (host.as_str(), ddp_port()).to_socket_addrs().ok()?;
            let address = addresses.find_map(|address| match address {
                SocketAddr::V4(address) => Some(address),
                SocketAddr::V6(_) => None,
            })?;
            Some((address, (page, name)))
        };
        services.into_iter().filter_map(device).collect()
    }
}

impl Drop for Announced {
    fn drop(&mut self) {
        drop(self.shell.stdin.take()); // the shell ends `dns-sd`
        let _ = self.shell.wait();
    }
}

#[expect(
    clippy::disallowed_types,
    reason = "the thread that searches locks, and the output thread never does"
)]
fn lock(services: &Mutex<BTreeSet<Service>>) -> MutexGuard<'_, BTreeSet<Service>> {
    services.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The service of a line `WLED\032Bar._wled._tcp   SRV   0 0 80 wled-bar.local. ; ...`.
fn service(line: &str) -> Option<Service> {
    let mut words = line.split_whitespace();
    let name = words.next()?.strip_suffix("._wled._tcp")?;
    let mut words = words.skip_while(|word| *word != "SRV").skip(3);
    Some(Service {
        name: unescaped(name),
        page: words.next()?.parse().ok()?,
        host: words.next()?.trim_end_matches('.').to_owned(),
    })
}

/// The name in a line of `dns-sd`: `\032` is the byte 32, and `\.` is a point.
fn unescaped(name: &str) -> String {
    let mut bytes = Vec::new();
    let mut rest = name;
    while let Some((before, after)) = rest.split_once('\\') {
        bytes.extend(before.bytes());
        let code = after.get(..3).and_then(|code| code.parse().ok());
        let taken = if code.is_some() {
            3
        } else {
            after.chars().next().map_or(0, char::len_utf8)
        };
        let (own, next) = after.split_at(taken);
        match code {
            Some(byte) => bytes.push(byte),
            None => bytes.extend(own.bytes()),
        }
        rest = next;
    }
    bytes.extend(rest.bytes());
    String::from_utf8_lossy(&bytes).into_owned()
}

#[cfg(test)]
#[expect(clippy::unwrap_used, reason = "the test ends at the first fault")]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// The pages by hand, from <https://kno.wled.ge/interfaces/json-api/> and from `serializeInfo` in
    /// <https://github.com/wled/WLED/blob/main/wled00/json.cpp>.
    #[test]
    fn a_wled_says_its_name_its_maker_its_leds_and_its_panel() {
        let facts = |name: &str, maker: &str, leds, panel: Option<(u16, u16, PixelOrder)>| Facts {
            name: name.to_owned(),
            maker: maker.to_owned(),
            leds,
            panel: panel.map(|(columns, rows, color)| Panel {
                columns: columns.try_into().unwrap(),
                rows: rows.try_into().unwrap(),
                color,
                wiring: Wiring {
                    split: Split::FullPixels,
                    ..Wiring::default()
                },
            }),
            first: None,
        };
        let wled = |leds, panel| facts("Wall", "WLED", Some(leds), Some(panel));
        for (leds, expected) in [
            (
                r#"{"count":320,"rgbw":true}"#,
                wled(320, (320, 1, PixelOrder::Rgbw)),
            ),
            (
                r#"{"count":512,"matrix":{"w":32,"h":16},"rgbw":false}"#,
                wled(512, (32, 16, PixelOrder::Rgb)),
            ),
            // the white channel takes no value: WLED calculates it from RGB
            (
                r#"{"count":300,"matrix":{"w":16,"h":16},"lc":1,"rgbw":true}"#,
                wled(300, (16, 16, PixelOrder::Rgb)),
            ),
            (r#"{"count":8,"lc":7}"#, wled(8, (8, 1, PixelOrder::Rgbw))),
            (r#"{"count":144}"#, facts("Wall", "WLED", Some(144), None)),
            ("", facts("Announced", "", None, None)),
        ] {
            let page = if leds.is_empty() {
                "{}".to_owned()
            } else {
                format!(r#"{{"ver":"0.15.0","leds":{leds},"name":"Wall","brand":"WLED"}}"#)
            };
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            thread::scope(|scope| {
                scope.spawn(|| {
                    let (mut stream, _) = listener.accept().unwrap();
                    let _ = stream.read(&mut [0; 256]).unwrap();
                    write!(stream, "HTTP/1.0 200 OK\r\n\r\n{page}").unwrap();
                });
                let at = "127.0.0.1:4048".parse().unwrap();
                let said = reached(at, port, "Announced".to_owned(), None, false);
                assert_eq!(said, Some(expected));
            });
        }
    }
}
