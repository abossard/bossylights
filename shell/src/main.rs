//! The desktop shell. Adopts the running engine or starts one, and shows the web UI.
//! The UI reaches the engine only through its API, exactly as in a browser.
//!
//! The engine is its own process and outlives the window: a closed window, a quit app or a
//! killed or crashed shell leaves it running, and the next shell adopts it. The shell never
//! stops it: it does not even speak the API.
//!
//! ```text
//! GET /version?challenge=... --> nothing answers --> start one, wait for proof
//!                            --> same version + valid proof --> adopt it (Ours)
//!                            --> anything else             --> start nothing (NotOurs)
//! ```

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]

use engine_access::{Capability, Challenge, PROOF_HEADER};
use std::fs::File;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::process::{Child, Command};
use std::thread;
use std::time::{Duration, Instant};

/// Where the engine listens. `BOSSYLIGHTS_ENGINE=127.0.0.1:7798` picks another port (tests).
const ADDRESS: &str = "127.0.0.1:7744";
/// How long an engine this shell started may take to answer, or to end. Longer than the
/// engine waits for the port of an engine that is stopping (3 s).
const START: Duration = Duration::from_secs(5);

/// What answered on the engine's address.
#[derive(Debug, PartialEq, Eq)]
enum Found {
    Nothing,
    /// An engine that speaks this shell's API version.
    Same,
    /// Something else: another API version, an engine too old to say, or no engine.
    Other(String),
}

/// The engine this shell found or started. Whichever it is, the window closing leaves it running.
enum Engine {
    /// One of this version: started by this shell, or adopted.
    Ours,
    /// Another version: the window says so.
    NotOurs,
    /// None could be started, or ours ended before it answered.
    Gone,
}

fn main() {
    let address = std::env::var("BOSSYLIGHTS_ENGINE").unwrap_or_else(|_| ADDRESS.to_owned());
    let Ok(address) = address.parse::<SocketAddr>() else {
        eprintln!("bossylights: not an address: {address}");
        std::process::exit(2);
    };
    // One window per engine.
    let Some(_window) = one_window(address) else {
        eprintln!("bossylights: a window for the engine on {address} is already open");
        return;
    };
    let capability = Capability::for_port(address.port()).unwrap_or_else(|error| {
        eprintln!("bossylights: cannot load the access capability: {error}");
        std::process::exit(1);
    });
    let engine = meet(address, &capability);
    let window = window_engine(address, &engine);
    let page = window_page();
    let protocol = matches!(&engine, Engine::Ours).then(|| capability.protocol());
    let script = window_script(address, protocol.as_deref()) + &test_script();
    let showing = showing(start());
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(showing.activates);
    #[cfg_attr(
        not(target_os = "macos"),
        expect(unused_mut, reason = "only macOS sets a policy")
    )]
    let mut app = builder
        .setup(move |app| {
            eprintln!("bossylights: {window}");
            #[cfg(debug_assertions)]
            if let tauri::WebviewUrl::External(test_page) = &page {
                // The test page may close the window, as a person does: the tests see what follows.
                tauri::Manager::add_capability(
                    app,
                    tauri::ipc::CapabilityBuilder::new("test-page-closes-the-window")
                        .remote(format!("{}/*", test_page.origin().ascii_serialization()))
                        .window("main")
                        .permission("core:window:allow-close"),
                )?;
            }
            let window = tauri::WebviewWindowBuilder::new(app, "main", page)
                .title("Bossylights")
                .inner_size(640.0, 420.0)
                .visible(showing.visible)
                .focused(showing.activates)
                .initialization_script(script);
            let window = match showing.hidden_page {
                HiddenPage::Sleeps => window,
                HiddenPage::Runs => window.background_throttling(
                    tauri::utils::config::BackgroundThrottlingPolicy::Disabled,
                ),
            };
            window.build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the window could not be created");
    // Before the launch, so a Dock icon never shows for a moment.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(if showing.in_dock {
        tauri::ActivationPolicy::Regular
    } else {
        tauri::ActivationPolicy::Accessory
    });
    app.run(|_, _| {});
}

/// Who started the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Start {
    Person,
    /// The tests: the window stays out of the way of the person at this computer (#316).
    #[cfg_attr(
        all(not(debug_assertions), not(test)),
        expect(dead_code, reason = "only a debug build starts as the tests")
    )]
    Test,
}

/// How the app and its window show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Showing {
    /// The window is on screen.
    visible: bool,
    /// The app comes to the front at launch and its window takes the keyboard.
    activates: bool,
    /// The app has a Dock icon (macOS).
    in_dock: bool,
    /// What the page does while its window is hidden.
    hidden_page: HiddenPage,
}

/// What the page does while its window is hidden.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HiddenPage {
    /// It sleeps (WebKit's default, `Suspend`).
    Sleeps,
    /// It runs. A hidden window whose page sleeps before it has loaded never loads it:
    /// under load, a test window then never closes (#324).
    Runs,
}

/// How the window of a start shows. A calculation.
fn showing(start: Start) -> Showing {
    let person = start == Start::Person;
    Showing {
        visible: person,
        activates: person,
        in_dock: person,
        hidden_page: if person {
            HiddenPage::Sleeps
        } else {
            HiddenPage::Runs
        },
    }
}

/// Who started the window: the tests set `BOSSYLIGHTS_HIDDEN_WINDOW` (a debug build only). A
/// release build never reads it: its window is always a person's.
fn start() -> Start {
    #[cfg(debug_assertions)]
    if std::env::var_os("BOSSYLIGHTS_HIDDEN_WINDOW").is_some() {
        return Start::Test;
    }
    Start::Person
}

/// The lock that keeps one window per engine. It goes with the process, however it ends.
fn one_window(address: SocketAddr) -> Option<File> {
    let file = File::create(std::env::temp_dir().join(lock_name(address))).ok()?;
    file.try_lock().ok()?;
    Some(file)
}

/// The lock file of the engine at `address`. Every address of this machine reaches the
/// same engine on a port (one on 0.0.0.0 answers on 127.0.0.1 and on the LAN address), so
/// they share a name. An address of another machine has its own. A calculation but for
/// asking the system whether the address is ours.
fn lock_name(address: SocketAddr) -> String {
    if std::net::TcpListener::bind((address.ip(), 0)).is_ok() {
        format!("bossylights-local-{}.lock", address.port())
    } else {
        format!("bossylights-{}-{}.lock", address.ip(), address.port())
    }
}

/// Which engine the window talks to, if any. A calculation.
fn window_engine(address: SocketAddr, engine: &Engine) -> String {
    match engine {
        Engine::Ours => format!("the window talks to the engine on {address}"),
        Engine::NotOurs => format!("the window does not talk to the engine on {address}"),
        Engine::Gone => format!("the window has no engine on {address}"),
    }
}

/// The page the window shows: the UI. A debug build (the tests) shows
/// the page in `BOSSYLIGHTS_UI` instead (the end-to-end tests set it); a release build never
/// reads it.
fn window_page() -> tauri::WebviewUrl {
    #[cfg(debug_assertions)]
    if let Some(page) = std::env::var("BOSSYLIGHTS_UI")
        .ok()
        .and_then(|page| page.parse().ok())
    {
        return tauri::WebviewUrl::External(page);
    }
    tauri::WebviewUrl::default()
}

/// What a debug build (the tests) also runs in the window: `BOSSYLIGHTS_WINDOW_SCRIPT`, which
/// reads the page. A release build runs nothing extra.
fn test_script() -> String {
    #[cfg(debug_assertions)]
    return std::env::var("BOSSYLIGHTS_WINDOW_SCRIPT").unwrap_or_default();
    #[cfg(not(debug_assertions))]
    String::new()
}

/// What the window runs before its page: which engine it talks to.
fn window_script(address: SocketAddr, capability: Option<&str>) -> String {
    let mut script = format!("window.__BOSSYLIGHTS_ENGINE__ = \"ws://{address}/api\";");
    if let Some(capability) = capability {
        script.push_str(&format!(
            "window.__BOSSYLIGHTS_CAPABILITY__ = \"{capability}\";"
        ));
    }
    script
}

/// Adopts the engine on `address`, or starts one, or says why it starts nothing.
fn meet(address: SocketAddr, capability: &Capability) -> Engine {
    let first = match probe(address, capability) {
        Ok(found) => found,
        Err(error) => {
            eprintln!("bossylights: cannot challenge the engine on {address}: {error}");
            return Engine::Gone;
        }
    };
    match first {
        Found::Same => {
            eprintln!(
                "bossylights: adopted the engine on {address} (api {})",
                wire::API_VERSION
            );
            Engine::Ours
        }
        Found::Other(answer) => {
            eprintln!(
                "bossylights: the engine on {address} speaks api {answer}, this app {}: starting nothing",
                wire::API_VERSION
            );
            Engine::NotOurs
        }
        Found::Nothing => {
            start_engine(address).map_or(Engine::Gone, |child| answered(address, child, capability))
        }
    }
}

/// Waits until the engine this shell started answers on `address`, or ends. One that ends
/// is gone; one that is still silent after [`START`] is kept, it may answer later.
fn answered(address: SocketAddr, mut child: Child, capability: &Capability) -> Engine {
    let until = Instant::now() + START;
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            eprintln!("bossylights: the engine on {address} ended at start ({status})");
            return Engine::Gone;
        }
        if matches!(probe(address, capability), Ok(Found::Same)) {
            eprintln!("bossylights: started the engine on {address}");
            return Engine::Ours;
        }
        if Instant::now() >= until {
            eprintln!("bossylights: the engine on {address} did not authenticate at start");
            return Engine::Gone;
        }
        thread::sleep(Duration::from_millis(20));
    }
}

/// Cargo builds the engine binary into the same folder as this one.
/// If it does not start, the UI shows "disconnected".
fn start_engine(address: SocketAddr) -> Option<Child> {
    let name = format!("bossylights-engine{}", std::env::consts::EXE_SUFFIX);
    let path = std::env::current_exe().ok()?.with_file_name(name);
    detach(Command::new(&path).args(["--listen", &address.to_string()]))
        .spawn()
        .inspect_err(|error| eprintln!("bossylights: cannot start {}: {error}", path.display()))
        .ok()
}

/// The engine gets a process group of its own: a signal to the shell (Ctrl-C, a closing
/// terminal) does not reach it.
fn detach(command: &mut Command) -> &mut Command {
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(command, 0);
    command
}

/// One challenge and the whole HTTP answer it belongs to.
struct Asked {
    challenge: Challenge,
    response: String,
}

/// Challenges `address`, reads the whole answer, or says nothing listens.
fn ask_version(address: SocketAddr) -> std::io::Result<Option<Asked>> {
    let challenge = Challenge::fresh()?;
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(1)) else {
        return Ok(None);
    };
    let mut answer = String::new();
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = write!(
        stream,
        "GET /version?challenge={challenge} HTTP/1.0\r\nHost: {address}\r\n\r\n"
    )
    .and_then(|()| stream.read_to_string(&mut answer));
    Ok(Some(Asked {
        challenge,
        response: answer,
    }))
}

fn probe(address: SocketAddr, capability: &Capability) -> std::io::Result<Found> {
    Ok(found(ask_version(address)?.as_ref(), capability))
}

/// What an answer to `GET /version` says. A calculation.
fn found(answer: Option<&Asked>, capability: &Capability) -> Found {
    let Some(answer) = answer else {
        return Found::Nothing;
    };
    let (head, body) = answer
        .response
        .split_once("\r\n\r\n")
        .unwrap_or((&answer.response, ""));
    let status = head.lines().next().unwrap_or("");
    let ok = status.split_whitespace().nth(1) == Some("200");
    let proof = head.lines().skip(1).find_map(|line| {
        let (name, value) = line.split_once(':')?;
        name.eq_ignore_ascii_case(PROOF_HEADER)
            .then(|| value.trim())
    });
    let version = body.trim();
    let authenticated =
        proof.is_some_and(|proof| capability.authenticates(&answer.challenge, proof));
    match (ok, version) {
        (true, version) if version == wire::API_VERSION.to_string() && authenticated => Found::Same,
        (true, version) if version == wire::API_VERSION.to_string() => {
            Found::Other(format!("{version} (not authenticated)"))
        }
        (true, version) => Found::Other(version.to_owned()),
        (false, _) if status.is_empty() => Found::Other("unknown".to_owned()),
        (false, _) => Found::Other(format!("unknown ({status})")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Clone, Copy)]
    enum Proof {
        Valid,
        Wrong,
        Missing,
    }

    fn ok(capability: &Capability, body: &str, proof: Proof) -> Asked {
        let challenge = Challenge::fresh().unwrap();
        let header = match proof {
            Proof::Valid => format!(
                "{PROOF_HEADER}: {}\r\n",
                capability.proof(&challenge).unwrap()
            ),
            Proof::Wrong => {
                let valid = capability.proof(&challenge).unwrap();
                let replacement = if valid.starts_with('0') { '1' } else { '0' };
                format!("{PROOF_HEADER}: {replacement}{}\r\n", &valid[1..])
            }
            Proof::Missing => String::new(),
        };
        Asked {
            challenge,
            response: format!("HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\n{header}\r\n{body}"),
        }
    }

    #[test]
    fn what_answered_on_the_engine_address() {
        let capability = Capability::for_port(0).unwrap();
        let mine = wire::API_VERSION.to_string();
        let other = (wire::API_VERSION + 1).to_string();
        // (answer to GET /version, found)
        let cases = vec![
            (None, Found::Nothing),
            (Some(ok(&capability, &mine, Proof::Valid)), Found::Same),
            (
                Some(ok(&capability, &format!("{mine}\n"), Proof::Valid)),
                Found::Same,
            ),
            (
                Some(ok(&capability, &mine, Proof::Missing)),
                Found::Other(format!("{mine} (not authenticated)")),
            ),
            (
                Some(ok(&capability, &mine, Proof::Wrong)),
                Found::Other(format!("{mine} (not authenticated)")),
            ),
            (
                Some(ok(&capability, &other, Proof::Valid)),
                Found::Other(other.clone()),
            ),
            (
                Some(ok(&capability, "", Proof::Valid)),
                Found::Other(String::new()),
            ),
            (
                Some(Asked {
                    challenge: Challenge::fresh().unwrap(),
                    response: "HTTP/1.1 404 Not Found\r\n\r\n".to_owned(),
                }),
                Found::Other("unknown (HTTP/1.1 404 Not Found)".to_owned()),
            ),
            (
                Some(Asked {
                    challenge: Challenge::fresh().unwrap(),
                    response: String::new(),
                }),
                Found::Other("unknown".to_owned()),
            ),
            (
                Some(Asked {
                    challenge: Challenge::fresh().unwrap(),
                    response: format!("HTTP/1.1 500 Oops\r\n\r\n{mine}"),
                }),
                Found::Other("unknown (HTTP/1.1 500 Oops)".to_owned()),
            ),
        ];
        for (answer, expected) in cases {
            assert_eq!(
                found(answer.as_ref(), &capability),
                expected,
                "{}",
                answer
                    .as_ref()
                    .map_or("nothing", |answer| answer.response.as_str())
            );
        }
    }

    /// A listener that accepts and never answers: an address nobody else uses right now.
    fn mute() -> (std::net::TcpListener, SocketAddr) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        (listener, address)
    }

    #[cfg(unix)]
    #[test]
    fn the_engine_starts_in_a_process_group_of_its_own() {
        let mut command = Command::new("sh");
        command.args(["-c", "ps -o pgid= -p $$"]);
        let output = detach(&mut command).output().unwrap();
        let group: u32 = String::from_utf8(output.stdout)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        // `ps` ran in the shell's process; the group is not ours.
        let ours = Command::new("sh")
            .args(["-c", "ps -o pgid= -p $$"])
            .output()
            .unwrap();
        let ours: u32 = String::from_utf8(ours.stdout)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        assert_ne!(group, ours);
    }

    #[test]
    fn one_window_per_engine_address() {
        // Addresses nobody else uses right now: the lock is per address, and tests may run side by side.
        let (_first_taken, first) = mute();
        let (_other_taken, other) = mute();
        let held = one_window(first);
        assert!(held.is_some(), "the first window");
        assert!(
            one_window(first).is_none(),
            "a second window for the same engine"
        );
        assert!(one_window(other).is_some(), "a window for another engine");
        drop(held);
        // The lock is free once every copy of the file is closed. A child that another test
        // is starting right now holds one until it runs its program.
        let started = Instant::now();
        while one_window(first).is_none() {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "the lock stays held after the window is gone"
            );
            thread::yield_now();
        }
    }

    #[test]
    fn every_address_of_this_machine_is_one_engine_for_the_lock() {
        // (address, address, same engine). 192.0.2.1 is reserved, no machine here has it.
        let cases = [
            ("127.0.0.1:7744", "0.0.0.0:7744", true),
            ("127.0.0.1:7744", "127.0.0.1:7745", false),
            ("127.0.0.1:7744", "192.0.2.1:7744", false),
            ("192.0.2.1:7744", "192.0.2.2:7744", false),
        ];
        for (a, b, same) in cases {
            let (a, b) = (a.parse().unwrap(), b.parse().unwrap());
            assert_eq!(lock_name(a) == lock_name(b), same, "{a} and {b}");
        }
    }

    #[test]
    fn a_window_the_tests_start_stays_out_of_the_way() {
        // (who started the window, how it shows). #316, #324
        let cases = [
            (
                Start::Person,
                Showing {
                    visible: true,
                    activates: true,
                    in_dock: true,
                    hidden_page: HiddenPage::Sleeps,
                },
            ),
            (
                Start::Test,
                Showing {
                    visible: false,
                    activates: false,
                    in_dock: false,
                    hidden_page: HiddenPage::Runs,
                },
            ),
        ];
        for (start, expected) in cases {
            assert_eq!(showing(start), expected, "{start:?}");
        }
    }

    #[test]
    fn the_window_is_told_which_engine_to_talk_to() {
        // (address, its engine and the access protocol injected before the page)
        let cases = [
            (
                "127.0.0.1:7744",
                "window.__BOSSYLIGHTS_ENGINE__ = \"ws://127.0.0.1:7744/api\";",
            ),
            (
                "127.0.0.1:7798",
                "window.__BOSSYLIGHTS_ENGINE__ = \"ws://127.0.0.1:7798/api\";",
            ),
        ];
        for (address, script) in cases {
            let injected = window_script(address.parse().unwrap(), Some("protocol"));
            assert!(injected.starts_with(script));
            assert!(injected.contains("window.__BOSSYLIGHTS_CAPABILITY__ = \"protocol\";"));
        }
        let unauthenticated = window_script("127.0.0.1:7744".parse().unwrap(), None::<&str>);
        assert!(!unauthenticated.contains("__BOSSYLIGHTS_CAPABILITY__"));
    }
}
