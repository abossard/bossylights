//! The desktop shell. Adopts the running engine or starts one, and shows the web UI.
//! The UI reaches the engine only through its API, exactly as in a browser.
//!
//! The engine is its own process and outlives the window: a closed window, a quit app or a
//! killed or crashed shell leaves it running, and the next shell adopts it. The shell never
//! stops it: it does not even speak the API.
//!
//! ```text
//! GET /version --> nothing answers --> start one   (Ours, or Gone if it ends first)
//!              --> same version    --> adopt it    (Ours)
//!              --> anything else   --> say so (NotOurs); on this machine ask again every
//!                                      second, and start one or adopt one once it is gone
//! ```

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]

use std::ffi::OsString;
use std::fs::File;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::thread;
use std::time::{Duration, Instant};

use tauri::utils::config::BackgroundThrottlingPolicy;

/// Where the engine listens. `BOSSYLIGHTS_ENGINE=127.0.0.1:7798` picks another port (tests).
const ADDRESS: &str = "127.0.0.1:7744";
/// How long an engine this shell started may take to answer, or to end. Longer than the
/// engine waits for the port of an engine that is stopping (3 s).
const START: Duration = Duration::from_secs(5);
/// How many universes the engine the desktop app starts has. The headless engine has 4.
const UNIVERSES: u16 = 16;
/// How often the shell asks the address again while something else holds it.
const POLL: Duration = Duration::from_secs(1);

/// What answered on the engine's address.
#[derive(Debug, PartialEq, Eq)]
enum Found {
    Nothing,
    /// An engine that speaks this shell's API version.
    Same,
    /// Something else: another API version, an engine too old to say, or no engine.
    Other(String),
}

/// What the shell does about what answered on the engine's address. Table E of docs/history/process/plans/398.md.
#[derive(Debug, PartialEq, Eq)]
enum Next {
    Start,
    Adopt,
    /// Ask again: what holds the address may go.
    Wait,
    /// Something holds an address of another machine: the shell can start nothing there.
    Nothing,
}

/// What the shell does about `found` on an address of this machine (`local`) or another. A
/// calculation.
fn next(found: &Found, local: bool) -> Next {
    match found {
        Found::Nothing => Next::Start,
        Found::Same => Next::Adopt,
        Found::Other(_) if local => Next::Wait,
        Found::Other(_) => Next::Nothing,
    }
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
    let page = window_page();
    let script = window_script(address) + &test_script();
    let start = start();
    let showing = showing(start);
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(showing.activates);
    #[cfg_attr(
        not(target_os = "macos"),
        expect(unused_mut, reason = "only macOS sets a policy")
    )]
    let mut app = builder
        .setup(move |app| {
            // Before the window is built: it shows the engine found or started here.
            let args = engine_args(address, shelf(app).as_deref(), data(app).as_deref());
            let engine = meet(address, args);
            eprintln!("bossylights: {}", window_engine(address, &engine));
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
            let window = match throttling(showing.hidden_page) {
                None => window,
                Some(policy) => window.background_throttling(policy),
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
    app.run(move |app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event
            && on_reopen(start) == Reopen::Raise
        {
            raise(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}

/// Shows the window, out of the Dock if minimised, and gives it the keyboard.
#[cfg(target_os = "macos")]
fn raise(app: &tauri::AppHandle) {
    let Some(window) = tauri::Manager::get_webview_window(app, "main") else {
        return;
    };
    let shown = window
        .show()
        .and_then(|()| window.unminimize())
        .and_then(|()| window.set_focus());
    if let Err(error) = shown {
        eprintln!("bossylights: the window could not be raised: {error}");
    }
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
    /// under load, a test window then never closes (#324). WebKit still lowers its process
    /// to background priority, so on a busy Mac it may get no time at all (#413).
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

/// What a Dock click or `open -a` does while the app runs (macOS).
#[cfg(any(target_os = "macos", test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Reopen {
    /// The window shows, out of the Dock if minimised, and takes the keyboard.
    Raise,
    /// Nothing: a test window never steals focus (#316).
    Ignore,
}

/// What reopening the app does to the window of a start. A calculation.
#[cfg(any(target_os = "macos", test))]
fn on_reopen(start: Start) -> Reopen {
    match start {
        Start::Person => Reopen::Raise,
        Start::Test => Reopen::Ignore,
    }
}

/// The policy WebKit is given for a hidden page, `None` for its default. A calculation.
fn throttling(page: HiddenPage) -> Option<BackgroundThrottlingPolicy> {
    match page {
        HiddenPage::Sleeps => None,
        HiddenPage::Runs => Some(BackgroundThrottlingPolicy::Disabled),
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
    if this_machine(address) {
        format!("bossylights-local-{}.lock", address.port())
    } else {
        format!("bossylights-{}-{}.lock", address.ip(), address.port())
    }
}

/// Whether `address` is one of this machine. Asks the system.
fn this_machine(address: SocketAddr) -> bool {
    std::net::TcpListener::bind((address.ip(), 0)).is_ok()
}

/// Which engine the window talks to, if any. A calculation.
fn window_engine(address: SocketAddr, engine: &Engine) -> String {
    match engine {
        Engine::Ours | Engine::NotOurs => {
            format!("the window talks to the engine on {address}")
        }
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
fn window_script(address: SocketAddr) -> String {
    let mut script = format!("window.__BOSSYLIGHTS_ENGINE__ = \"ws://{address}/api\";");
    // A path picked on this computer names a file on the engine only for a local engine.
    if address.ip().is_loopback() {
        script.push_str(
            r#"
window.__BOSSYLIGHTS_PICK_SHOW__ = () => window.__TAURI__.dialog.save({
  title: "Save a new show file",
  defaultPath: "Show.bossylights",
  filters: [{ name: "Bossylights show", extensions: ["bossylights"] }]
});"#,
        );
    }
    script
}

/// The fixture folder that ships with the app, `None` when the install has none.
fn shelf(app: &tauri::App) -> Option<PathBuf> {
    let shelf = tauri::Manager::path(app)
        .resource_dir()
        .ok()?
        .join("fixtures");
    shelf.is_dir().then_some(shelf)
}

/// Where the app keeps its show, `None` when there is no such folder. A debug build (the
/// tests) takes `BOSSYLIGHTS_DATA_DIR` first; a release build never reads it.
fn data(app: &tauri::App) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("BOSSYLIGHTS_DATA_DIR") {
        return data_folder(Some(PathBuf::from(dir)));
    }
    data_folder(tauri::Manager::path(app).app_data_dir().ok())
}

/// `dir`, made with its missing parents, or `None` when it cannot be: then the show is not
/// kept, and stderr says why.
fn data_folder(dir: Option<PathBuf>) -> Option<PathBuf> {
    let Some(dir) = dir else {
        eprintln!("bossylights: no data folder: the show is not kept");
        return None;
    };
    std::fs::create_dir_all(&dir)
        .inspect_err(|error| {
            eprintln!(
                "bossylights: cannot make the data folder {}: {error}; the show is not kept",
                dir.display()
            );
        })
        .ok()
        .map(|()| dir)
}

/// Adopts the engine on `address`, or starts one with `args`, or says why it starts nothing.
fn meet(address: SocketAddr, args: Vec<OsString>) -> Engine {
    let found = found(ask_version(address).as_deref());
    let next = next(&found, this_machine(address));
    if let Found::Other(answer) = &found {
        let then = if next == Next::Wait {
            "starting one once it is gone"
        } else {
            "starting nothing"
        };
        eprintln!(
            "bossylights: the engine on {address} speaks api {answer}, this app {}: {then}",
            wire::API_VERSION
        );
    }
    match next {
        Next::Start => start_ours(address, &args),
        Next::Adopt => adopted(address),
        Next::Wait => {
            thread::spawn(move || watch(address, &args));
            Engine::NotOurs
        }
        Next::Nothing => Engine::NotOurs,
    }
}

/// Asks `address` every [`POLL`] until what holds it is gone, then starts an engine there or
/// adopts the one someone else started. The window, asking too, connects by itself.
fn watch(address: SocketAddr, args: &[OsString]) {
    loop {
        thread::sleep(POLL);
        match next(&found(ask_version(address).as_deref()), true) {
            Next::Start => {
                start_ours(address, args);
                return;
            }
            Next::Adopt => {
                adopted(address);
                return;
            }
            Next::Wait | Next::Nothing => {}
        }
    }
}

/// Starts an engine with `args` and waits until it answers on `address` or ends.
fn start_ours(address: SocketAddr, args: &[OsString]) -> Engine {
    start_engine(args).map_or(Engine::Gone, |child| answered(address, child))
}

/// Says the shell adopted the engine on `address`.
fn adopted(address: SocketAddr) -> Engine {
    eprintln!(
        "bossylights: adopted the engine on {address} (api {})",
        wire::API_VERSION
    );
    Engine::Ours
}

/// Waits until the engine this shell started answers on `address`, or ends. One that ends
/// is gone; one that is still silent after [`START`] is kept, it may answer later.
fn answered(address: SocketAddr, mut child: Child) -> Engine {
    let until = Instant::now() + START;
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            eprintln!("bossylights: the engine on {address} ended at start ({status})");
            return Engine::Gone;
        }
        if found(ask_version(address).as_deref()) == Found::Same || Instant::now() >= until {
            eprintln!("bossylights: started the engine on {address}");
            return Engine::Ours;
        }
        thread::sleep(Duration::from_millis(20));
    }
}

/// Cargo builds the engine binary into the same folder as this one.
/// If it does not start, the UI shows "disconnected".
fn start_engine(args: &[OsString]) -> Option<Child> {
    let name = format!("bossylights-engine{}", std::env::consts::EXE_SUFFIX);
    let path = std::env::current_exe().ok()?.with_file_name(name);
    detach(Command::new(&path).args(args))
        .spawn()
        .inspect_err(|error| eprintln!("bossylights: cannot start {}: {error}", path.display()))
        .ok()
}

/// What the shell starts the engine with. Without a shelf the engine reads no fixtures; without
/// a data folder it keeps no show. A calculation.
fn engine_args(address: SocketAddr, shelf: Option<&Path>, data: Option<&Path>) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![
        "--listen".into(),
        address.to_string().into(),
        "--universes".into(),
        UNIVERSES.to_string().into(),
    ];
    if let Some(shelf) = shelf {
        args.extend(["--fixtures".into(), shelf.into()]);
    }
    if let Some(data) = data {
        args.extend(["--show-locator".into(), data.join("show-location").into()]);
    }
    args
}

/// The engine gets a process group of its own: a signal to the shell (Ctrl-C, a closing
/// terminal) does not reach it.
fn detach(command: &mut Command) -> &mut Command {
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(command, 0);
    command
}

/// The whole HTTP answer to `GET /version`, or `None` when nothing listens.
fn ask_version(address: SocketAddr) -> Option<String> {
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(1)).ok()?;
    let mut answer = String::new();
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = write!(stream, "GET /version HTTP/1.0\r\nHost: {address}\r\n\r\n")
        .and_then(|()| stream.read_to_string(&mut answer));
    Some(answer)
}

/// What an answer to `GET /version` says. A calculation.
fn found(answer: Option<&str>) -> Found {
    let Some(answer) = answer else {
        return Found::Nothing;
    };
    let (head, body) = answer.split_once("\r\n\r\n").unwrap_or((answer, ""));
    let status = head.lines().next().unwrap_or("");
    let ok = status.split_whitespace().nth(1) == Some("200");
    match (ok, body.trim()) {
        (true, version) if version == wire::API_VERSION.to_string() => Found::Same,
        (true, version) => Found::Other(version.to_owned()),
        (false, _) if status.is_empty() => Found::Other("unknown".to_owned()),
        (false, _) => Found::Other(format!("unknown ({status})")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(body: &str) -> String {
        format!("HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\n\r\n{body}")
    }

    #[test]
    fn what_the_shell_starts_the_engine_with() {
        // (shelf, data folder, engine args). Table A of docs/history/process/plans/398-slice-4.md.
        let shelf = "/Applications/Bossylights.app/Contents/Resources/fixtures";
        let data = "/Users/someone/Library/Application Support/app.bossylights.desk";
        let locator =
            "/Users/someone/Library/Application Support/app.bossylights.desk/show-location";
        let start = ["--listen", "127.0.0.1:7744", "--universes", "16"];
        let cases = [
            (
                Some(shelf),
                Some(data),
                vec!["--fixtures", shelf, "--show-locator", locator],
            ),
            (None, Some(data), vec!["--show-locator", locator]),
            (Some(shelf), None, vec!["--fixtures", shelf]),
            (None, None, vec![]),
        ];
        for (shelf, data, then) in cases {
            let args = engine_args(
                "127.0.0.1:7744".parse().unwrap(),
                shelf.map(Path::new),
                data.map(Path::new),
            );
            let expected: Vec<&str> = start.iter().copied().chain(then).collect();
            assert_eq!(args, expected, "{shelf:?} {data:?}");
        }
    }

    #[test]
    fn the_data_folder_is_made_or_the_show_is_not_kept() {
        // (path below the test folder, made). Table F of docs/history/process/plans/398-slice-4.md: F1 to F3.
        let root = std::env::temp_dir().join(format!("bossylights-data-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("there")).unwrap();
        std::fs::write(root.join("a file"), "").unwrap();
        let cases = [
            ("there", true),
            ("new/two deep", true),
            ("a file/below", false),
        ];
        for (below, made) in cases {
            let dir = root.join(below);
            let expected = made.then(|| dir.clone());
            assert_eq!(data_folder(Some(dir.clone())), expected, "{below}");
            assert_eq!(dir.is_dir(), made, "{below}");
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn what_the_shell_does_about_what_answered() {
        // (found, on this machine, next). Table E of docs/history/process/plans/398.md.
        let other = || Found::Other("11".to_owned());
        let stranger = || Found::Other("unknown (HTTP/1.1 404 Not Found)".to_owned());
        let cases = [
            (Found::Nothing, true, Next::Start),  // E3
            (Found::Nothing, false, Next::Start), // as today: an engine that cannot listen ends
            (Found::Same, true, Next::Adopt),     // E5
            (Found::Same, false, Next::Adopt),
            (other(), true, Next::Wait),        // E1
            (stranger(), true, Next::Wait),     // E2
            (other(), false, Next::Nothing),    // E6
            (stranger(), false, Next::Nothing), // E6
        ];
        for (found, local, expected) in cases {
            assert_eq!(next(&found, local), expected, "{found:?} local {local}");
        }
    }

    #[test]
    fn what_answered_on_the_engine_address() {
        let mine = wire::API_VERSION.to_string();
        let other = (wire::API_VERSION + 1).to_string();
        // (answer to GET /version, found)
        let cases = [
            (None, Found::Nothing),
            (Some(ok(&mine)), Found::Same),
            (Some(ok(&format!("{mine}\n"))), Found::Same),
            (Some(ok(&other)), Found::Other(other.clone())),
            (Some(ok("")), Found::Other(String::new())),
            (
                Some("HTTP/1.1 404 Not Found\r\n\r\n".to_owned()),
                Found::Other("unknown (HTTP/1.1 404 Not Found)".to_owned()),
            ),
            (Some(String::new()), Found::Other("unknown".to_owned())),
            (
                Some(format!("HTTP/1.1 500 Oops\r\n\r\n{mine}")),
                Found::Other("unknown (HTTP/1.1 500 Oops)".to_owned()),
            ),
        ];
        for (answer, expected) in cases {
            assert_eq!(found(answer.as_deref()), expected, "{answer:?}");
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
    fn reopening_the_app_raises_only_a_window_a_person_started() {
        // (who started the window, what a Dock click does). Rows D2, D3 of docs/history/process/plans/398.md
        let cases = [
            (Start::Person, Reopen::Raise),
            (Start::Test, Reopen::Ignore),
        ];
        for (start, expected) in cases {
            assert_eq!(on_reopen(start), expected, "{start:?}");
        }
    }

    #[test]
    fn only_a_local_engine_uses_the_system_save_dialog() {
        for (host, local) in [
            ("127.0.0.1:7744", true),
            ("[::1]:7744", true),
            ("192.0.2.1:7744", false),
        ] {
            let script = window_script(host.parse().unwrap());
            assert_eq!(
                script.contains("__BOSSYLIGHTS_PICK_SHOW__"),
                local,
                "{host}"
            );
        }
    }

    #[test]
    fn a_hidden_page_that_runs_tells_webkit_not_to_throttle_it() {
        // (what the hidden page does, the policy WebKit is given). #324, #413
        let cases = [
            (HiddenPage::Sleeps, None),
            (HiddenPage::Runs, Some(BackgroundThrottlingPolicy::Disabled)),
        ];
        for (page, policy) in cases {
            assert_eq!(throttling(page), policy, "{page:?}");
        }
    }

    #[test]
    fn the_window_is_told_which_engine_to_talk_to() {
        // (address, the script the window runs before the page)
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
            assert!(window_script(address.parse().unwrap()).starts_with(script));
        }
    }
}
