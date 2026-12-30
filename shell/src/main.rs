//! The desktop shell. Adopts the running engine or starts one, and shows the web UI.
//! The UI reaches the engine only through its API, exactly as in a browser.
//! The Visualizer can have a second window, which closes with the desk.
//!
//! The engine is its own process and outlives the window: a closed window or a
//! killed or crashed shell leaves it running, and the next shell adopts it. Quit is the request
//! `Stop`, from the page or from the menu of the app (Cmd+Q). The engine alone decides what a
//! normal end does, and the app ends after its engine. When macOS ends the app (Quit in the Dock,
//! a log out, a restart, a shutdown), the app sends `StopAndKeep`: the same end, and Play again
//! stays. The app cannot tell these apart without `unsafe` code.
//!
//! ```text
//! GET /version --> nothing answers --> start one   (Ours, or Gone if it ends first)
//!              --> same version    --> adopt it    (Ours)
//!              --> anything else   --> say so (NotOurs)
//! ```
//!
//! On this machine the shell asks again when the engine ends, and every second while it has
//! none. So it starts the engine again after a crash, and it starts or adopts one once another
//! program is gone. It starts none after a normal `Stop`, and none after [`STARTS`] starts in a
//! row that failed: then the page says what the operator can do.

#![cfg_attr(not(test_hooks), windows_subsystem = "windows")]
// Only a window of the tests needs `unsafe`, and a release build has none: see `hold_priority`.
#![cfg_attr(not(test_hooks), forbid(unsafe_code))]

use std::ffi::OsString;
use std::fs::File;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::utils::config::BackgroundThrottlingPolicy;
#[cfg(target_os = "macos")]
use tungstenite::Message;

/// Where the engine listens. `BOSSYLIGHTS_ENGINE=127.0.0.1:7798` picks another port (tests).
const ADDRESS: &str = "127.0.0.1:7744";
/// How long an engine this shell started may take to answer, or to end. Longer than the
/// engine waits for the port of an engine that is stopping (3 s).
const START: Duration = Duration::from_secs(5);
/// How long the shell waits for an answer of the engine.
const ANSWER: Duration = Duration::from_secs(2);
/// How often the shell asks the address again while it has no engine there.
const POLL: Duration = Duration::from_secs(1);
/// How many starts in a row may fail before the shell starts no more.
const STARTS: u32 = 3;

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
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Next {
    Start,
    Adopt,
    /// Something else holds the address. It may go.
    Wait,
    /// The engine got a normal `Stop`: the shell starts none.
    Stopped,
    /// The last [`STARTS`] starts failed: the shell starts no more.
    GiveUp,
}

/// The engine this shell found or started. Whichever it is, the window closing leaves it running.
enum Engine {
    /// One of this version: the process that this shell started, or none for an adopted one.
    Ours(Option<Child>),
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
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_table]);
    #[cfg(feature = "test-app")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(showing.activates);
    #[cfg_attr(
        not(target_os = "macos"),
        expect(unused_mut, reason = "only macOS sets a policy")
    )]
    let mut app = builder
        .setup(move |app| {
            // Before the window is built: it shows the engine found or started here.
            let args = engine_args(
                address,
                shipped(app, "fixtures").as_deref(),
                shipped(app, "fx-scripts").as_deref(),
                shipped(app, "doctor").as_deref(),
                data(app).as_deref(),
                song_data(app).as_deref(),
                own_devices(start),
            );
            #[cfg(target_os = "macos")]
            quit_menu(app, address)?;
            let mut keeper = Keeper::new(address, args);
            keeper.meet();
            eprintln!("bossylights: {}", window_engine(address, &keeper.engine));
            #[cfg(test_hooks)]
            if let tauri::WebviewUrl::External(test_page) = &page {
                // The test page may close its window, as a person does: the tests see what follows.
                tauri::Manager::add_capability(
                    app,
                    tauri::ipc::CapabilityBuilder::new("test-page-closes-the-window")
                        .remote(format!("{}/*", test_page.origin().ascii_serialization()))
                        .windows(["main", VISUALIZER])
                        .permission("core:window:allow-close"),
                )?;
            }
            let handle = app.handle().clone();
            let own_script = script.clone();
            let window = window(app.handle(), "main", page, showing, script, |window| {
                window
                    .title("Bossylights")
                    // The size of the display. The operator gets the other size with the zoom button.
                    .maximized(true)
                    .on_new_window(move |url, _| {
                        let (app, script) = (handle.clone(), own_script.clone());
                        // Not in the handler: WebKit waits for its answer.
                        thread::spawn(move || {
                            if let Err(error) = visualizer(&app, url, showing, script) {
                                eprintln!("bossylights: the Visualizer has no window: {error}");
                            }
                        });
                        tauri::webview::NewWindowResponse::Deny
                    })
            })?;
            close_visualizer_with(&window);
            // A path of this computer names a file on the engine only for a local engine.
            if address.ip().is_loopback() {
                pass_drops(&window);
            }
            if keeper.local {
                let app = app.handle().clone();
                thread::spawn(move || keeper.keep(&app));
            }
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
    #[cfg(target_os = "macos")]
    let mut asked = false;
    app.run(move |app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event
            && on_reopen(start) == Reopen::Raise
        {
            raise(app);
        } else if let tauri::RunEvent::ExitRequested { .. } = event {
            // A closed window, Quit Bossylights, or the end of the engine. macOS never asks.
            asked = true;
        } else if let tauri::RunEvent::Exit = event
            && !asked
        {
            stop_engine(address, "StopAndKeep");
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}

/// Puts Quit Bossylights (Cmd+Q) in the place of the Quit of macOS, which leaves the engine on.
#[cfg(target_os = "macos")]
fn quit_menu(app: &tauri::App, address: SocketAddr) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};

    let menu = Menu::default(app.handle())?;
    let quit = MenuItem::with_id(app, "quit", "Quit Bossylights", true, Some("CmdOrCtrl+Q"))?;
    // The first menu is the one of the app, and its last item is the Quit of macOS.
    if let Some(app_menu) = menu.items()?.first().and_then(|first| first.as_submenu()) {
        app_menu.remove_at(app_menu.items()?.len() - 1)?;
        app_menu.append(&quit)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(move |app, event| {
        if event.id() == quit.id() {
            let (app, quit) = (app.clone(), quit.clone());
            // Not on the main thread: it shows the question, and it stays free for the page.
            thread::spawn(move || {
                // A second Cmd+Q asks no second question.
                let _ = quit.set_enabled(false);
                quit_app(&app, address);
                let _ = quit.set_enabled(true);
            });
        }
    });
    Ok(())
}

/// Asks the operator one time, and stops the engine: [`Keeper::keep`] then ends the app. The
/// question is one of macOS, because the page can be dead. With no engine to stop, or with one
/// that takes no `Stop`, the app ends alone.
#[cfg(target_os = "macos")]
fn quit_app(app: &tauri::AppHandle, address: SocketAddr) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

    if may_stop(address) {
        let sure = app
            .dialog()
            .message(format!("All outputs go dark.{}", lost_at_quit(address)))
            .title("Quit Bossylights?")
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Quit".to_owned(),
                "Cancel".to_owned(),
            ))
            .blocking_show();
        if !sure || stop_engine(address, "Stop") {
            return;
        }
        app.dialog()
            .message("The engine did not stop. The outputs can still be on.")
            .title("Quit Bossylights")
            .blocking_show();
    }
    app.exit(0);
}

/// Whether a quit of this app stops the engine on `address`: only one of this machine and of
/// this version.
#[cfg(target_os = "macos")]
fn may_stop(address: SocketAddr) -> bool {
    this_machine(address) && found(ask_version(address).as_deref()) == Found::Same
}

/// What the question says about the loss at a quit of the engine on `address`, as the page says it.
/// With no answer the changes count as unsaved.
#[cfg(target_os = "macos")]
fn lost_at_quit(address: SocketAddr) -> &'static str {
    let answer = ask(address, "\"Query\"").unwrap_or_default();
    let picture = &answer["Picture"];
    if picture["lost_at_quit"] == false {
        ""
    } else {
        " Unsaved changes are lost."
    }
}

/// Sends the engine on `address` the request `stop`, `Stop` or `StopAndKeep`: whether it took it.
#[cfg(target_os = "macos")]
fn stop_engine(address: SocketAddr, stop: &str) -> bool {
    // The question can wait for a long time, and another engine can listen after it.
    if !may_stop(address) {
        return false;
    }
    match ask(address, &format!("\"{stop}\"")) {
        Ok(answer) if answer == "Stopping" => true,
        answer => {
            eprintln!("bossylights: the engine on {address} took no {stop}: {answer:?}");
            false
        }
    }
}

/// The answer to one `request` on the API of the engine. An engine with no free place closes
/// the connection, and that is no answer.
#[cfg(target_os = "macos")]
fn ask(address: SocketAddr, request: &str) -> Result<Value, Box<dyn std::error::Error>> {
    let stream = TcpStream::connect(address)?;
    stream.set_read_timeout(Some(ANSWER))?;
    let (mut api, _) = tungstenite::client(format!("ws://{address}/api"), stream)?;
    api.send(request.into())?;
    let message = api.read()?;
    let Message::Text(answer) = &message else {
        return Err(format!("it sent {message:?}").into());
    };
    Ok(serde_json::from_str(answer)?)
}

/// The name of the window with the Visualizer in the app.
const VISUALIZER: &str = "visualizer";

/// Builds the window `label` for `page`, as `showing` says. `with` adds what only this window has.
fn window(
    app: &tauri::AppHandle,
    label: &str,
    page: tauri::WebviewUrl,
    showing: Showing,
    script: String,
    with: impl FnOnce(WindowBuilder<'_>) -> WindowBuilder<'_>,
) -> tauri::Result<tauri::WebviewWindow> {
    let window = tauri::WebviewWindowBuilder::new(app, label, page)
        // The page gives the title the name of the show file.
        .on_document_title_changed(|window, title| match window.set_title(&title) {
            Ok(()) => eprintln!("bossylights: the window has the title {title}"),
            Err(error) => eprintln!("bossylights: the window has an old title: {error}"),
        })
        .inner_size(1280.0, 800.0)
        .visible(showing.visible)
        .focused(showing.activates)
        .initialization_script(script);
    let window = match throttling(showing.hidden_page) {
        None => window,
        Some(policy) => window.background_throttling(policy),
    };
    let window = with(window).build()?;
    #[cfg(all(test_hooks, target_os = "macos"))]
    if showing.hidden_page == HiddenPage::Runs {
        hold_priority(&window)?;
    }
    Ok(window)
}

type WindowBuilder<'a> = tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>;

/// Shows the Visualizer of the desk in a window of its own, at `url`. The app builds it, and not
/// `WebKit` for the page of the desk, so it has its own page process: a crash of one page does not
/// take the other. A window that is there loads its page again, because its page can be dead.
fn visualizer(
    app: &tauri::AppHandle,
    url: tauri::Url,
    showing: Showing,
    script: String,
) -> tauri::Result<()> {
    let Some(desk) = tauri::Manager::get_webview_window(app, "main") else {
        return Ok(());
    };
    if !is_visualizer(&desk.url()?, &url) {
        eprintln!("bossylights: the page may not open a window for {url}");
        return Ok(());
    }
    if let Some(window) = tauri::Manager::get_webview_window(app, VISUALIZER) {
        window.navigate(url)?;
        if showing.activates {
            window.unminimize()?;
            window.set_focus()?;
        }
        return Ok(());
    }
    let page = tauri::WebviewUrl::External(url);
    let window = window(app, VISUALIZER, page, showing, script, |window| {
        window.title("Visualizer")
    })?;
    // The desk closed in the meantime.
    if tauri::Manager::get_webview_window(app, "main").is_none() {
        window.destroy()?;
    }
    Ok(())
}

/// Whether `url` is the Visualizer of the desk at `desk`. The desk opens no other window. A
/// calculation. The page of the app has no origin that can be compared, so its parts are.
fn is_visualizer(desk: &tauri::Url, url: &tauri::Url) -> bool {
    let place = |url: &tauri::Url| {
        (
            url.scheme().to_owned(),
            url.host_str().map(str::to_owned),
            url.port_or_known_default(),
        )
    };
    place(desk) == place(url)
        && url
            .query_pairs()
            .any(|(key, value)| key == "view" && value == "Visualizer")
}

/// The Visualizer closes with the desk: without it the app would run on with no desk.
fn close_visualizer_with(desk: &tauri::WebviewWindow) {
    let app = tauri::Manager::app_handle(desk).clone();
    desk.on_window_event(move |event| {
        if let tauri::WindowEvent::Destroyed = event
            && let Some(window) = tauri::Manager::get_webview_window(&app, VISUALIZER)
            && let Err(error) = window.destroy()
        {
            eprintln!("bossylights: the window of the Visualizer stays open: {error}");
        }
    });
}

/// Gives the page the paths of each drop of files on the window. A browser gives a page no file
/// path for a drop.
fn pass_drops(window: &tauri::WebviewWindow) {
    let page = window.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event
            && let Err(error) = page.eval(drop_script(paths))
        {
            eprintln!("bossylights: the drop could not reach the page: {error}");
        }
    });
}

/// What the page runs for a drop of the files at `paths`: the event `bossylights-drop` on its
/// window, with the paths in `detail.paths`. A page that takes the event stops it. A calculation.
fn drop_script(paths: &[PathBuf]) -> String {
    let paths: Vec<_> = paths.iter().map(|path| path.to_string_lossy()).collect();
    format!(
        "window.dispatchEvent(new CustomEvent(\"bossylights-drop\", {{ detail: {{ paths: {} }}, cancelable: true }}));",
        Value::from(paths)
    )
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
        all(not(test_hooks), not(test)),
        expect(dead_code, reason = "only a build with the hooks starts as the tests")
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
    /// under load, a test window then never closes (#324). [`hold_priority`] keeps its process
    /// at normal priority.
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

/// Keeps the page of a hidden test window at normal priority. Without this WebKit lowers its
/// process to background priority, and a busy Mac then gives it no time at all (#413).
///
/// WebKit has two reasons to lower it. The first is that no work of the app needs the page: a
/// script call is such work, so one call each [`POLL`] is enough. The second is a preference,
/// which has no public name. With the calls only, the priority goes from 47 to 4 about 30 s after
/// the load. The command line of the app cannot set the preference, so this needs `unsafe` (A 219).
#[cfg(all(test_hooks, target_os = "macos"))]
#[expect(
    unsafe_code,
    reason = "Tauri gives the web view as a pointer; each block says why it is sound"
)]
fn hold_priority(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use objc2_foundation::{NSNumber, NSObject, NSObjectNSKeyValueCoding, ns_string};

    window.with_webview(|webview| {
        // SAFETY: Tauri runs this on the main thread with the `WKWebView` of the window, which
        // lives across the call. Every Objective-C object of the system is an `NSObject`.
        let view = unsafe { &*webview.inner().cast::<NSObject>() };
        // SAFETY: the preference is a `BOOL`, and `NSNumber` is the type for it.
        unsafe {
            view.setValue_forKeyPath(
                Some(&NSNumber::new_bool(false)),
                ns_string!(
                    "configuration.preferences.pageVisibilityBasedProcessSuppressionEnabled"
                ),
            );
        }
    })?;
    let window = window.clone();
    thread::spawn(move || {
        while window.eval("0").is_ok() {
            thread::sleep(POLL);
        }
    });
    Ok(())
}

/// Who started the window: the tests set `BOSSYLIGHTS_HIDDEN_WINDOW` (a build with the hooks only). A
/// release build never reads it: its window is always a person's.
fn start() -> Start {
    #[cfg(test_hooks)]
    if std::env::var_os("BOSSYLIGHTS_HIDDEN_WINDOW").is_some() {
        return Start::Test;
    }
    Start::Person
}

/// Whether the engine takes the devices of the person at this computer: the MIDI controllers, and
/// the OS2L port and name that a DJ program looks for. A test gives a data folder or hides the
/// window, and leaves them free. A release build reads neither.
fn own_devices(start: Start) -> bool {
    #[cfg(test_hooks)]
    if std::env::var_os("BOSSYLIGHTS_DATA_DIR").is_some() {
        return false;
    }
    start == Start::Person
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
        Engine::Ours(_) | Engine::NotOurs => {
            format!("the window talks to the engine on {address}")
        }
        Engine::Gone => format!("the window has no engine on {address}"),
    }
}

/// The page the window shows: the desk. A build with the hooks (the tests) shows
/// the page in `BOSSYLIGHTS_UI` instead (the end-to-end tests set it); a release build never
/// reads it.
fn window_page() -> tauri::WebviewUrl {
    #[cfg(test_hooks)]
    if let Some(page) = std::env::var("BOSSYLIGHTS_UI")
        .ok()
        .and_then(|page| page.parse().ok())
    {
        return tauri::WebviewUrl::External(page);
    }
    tauri::WebviewUrl::App("desk.html".into())
}

/// What a build with the hooks (the tests) also runs in the window: `BOSSYLIGHTS_WINDOW_SCRIPT`, which
/// reads the page. A release build runs nothing extra.
fn test_script() -> String {
    #[cfg(test_hooks)]
    return std::env::var("BOSSYLIGHTS_WINDOW_SCRIPT").unwrap_or_default();
    #[cfg(not(test_hooks))]
    String::new()
}

/// Asks the operator where the table `name` goes, and writes `text` there. False after Cancel. It is
/// async, so it does not run on the main thread, which the file selector needs.
#[tauri::command]
async fn save_table(app: tauri::AppHandle, name: String, text: String) -> Result<bool, String> {
    let selector = tauri_plugin_dialog::DialogExt::dialog(&app)
        .file()
        .set_file_name(name)
        .add_filter("CSV file", &["csv"]);
    let Some(file) = selector.blocking_save_file() else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|error| error.to_string())?;
    std::fs::write(path, text).map_err(|error| error.to_string())?;
    Ok(true)
}

/// What the window runs before its page: which engine it talks to, and how it saves a table.
fn window_script(address: SocketAddr) -> String {
    let mut script = format!("window.__BOSSYLIGHTS_ENGINE__ = \"ws://{address}/api\";");
    script.push_str(
        r#"
window.__BOSSYLIGHTS_SAVE_TABLE__ = (name, text) => window.__TAURI__.core.invoke("save_table", { name, text });"#,
    );
    // A path picked on this computer names a file on the engine only for a local engine.
    if address.ip().is_loopback() {
        script.push_str(
            r#"
window.__BOSSYLIGHTS_PICK_SHOW__ = (open, title) => open ? window.__TAURI__.dialog.open({
  title,
  filters: [{ name: "Bossylights show", extensions: ["bossylights"] }]
}) : window.__TAURI__.dialog.save({
  title,
  defaultPath: "Show.bossylights",
  filters: [{ name: "Bossylights show", extensions: ["bossylights"] }]
});
window.__BOSSYLIGHTS_PICK_SONGS__ = async (folder, title) => {
  const paths = await window.__TAURI__.dialog.open({
    title,
    directory: folder,
    multiple: true,
    ...(folder ? {} : { filters: [{ name: "MP3 files", extensions: ["mp3"] }] })
  });
  return paths === null ? null : [paths].flat();
};"#,
        );
    }
    script
}

/// The folder `name` that ships with the app, `None` when the install has none.
fn shipped(app: &tauri::App, name: &str) -> Option<PathBuf> {
    let folder = tauri::Manager::path(app).resource_dir().ok()?.join(name);
    folder.is_dir().then_some(folder)
}

/// Where the app keeps its show, `None` when there is no such folder. A build with the hooks (the
/// tests) takes `BOSSYLIGHTS_DATA_DIR` first; a release build never reads it.
fn data(app: &tauri::App) -> Option<PathBuf> {
    #[cfg(test_hooks)]
    if let Some(dir) = std::env::var_os("BOSSYLIGHTS_DATA_DIR") {
        return data_folder(Some(PathBuf::from(dir)));
    }
    data_folder(tauri::Manager::path(app).app_data_dir().ok())
}

/// The folder for application data that holds the song data of Musicky, `None` when the
/// system gives none. A build with the hooks (the tests) takes `BOSSYLIGHTS_DATA_DIR` first, so that no
/// test reads the library of the person at this computer.
fn song_data(app: &tauri::App) -> Option<PathBuf> {
    #[cfg(test_hooks)]
    if let Some(dir) = std::env::var_os("BOSSYLIGHTS_DATA_DIR") {
        return Some(PathBuf::from(dir));
    }
    tauri::Manager::path(app).data_dir().ok()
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

/// Keeps an engine on the address of the window: it finds the engine there or starts one, and
/// starts one again when the engine ends without a normal `Stop`.
struct Keeper {
    address: SocketAddr,
    args: Vec<OsString>,
    /// The address is one of this machine. The shell starts an engine again only here.
    local: bool,
    engine: Engine,
    /// The last engine ended after a normal `Stop`: one that this shell started then ends with
    /// success, and an adopted one leaves the mark [`wire::STOPPED`].
    stopped: bool,
    /// How many starts in a row failed: the engine ended before it answered, or within
    /// [`START`] after that.
    failed: u32,
    /// What the shell did last. It says one time why it starts nothing.
    last: Option<Next>,
}

impl Keeper {
    fn new(address: SocketAddr, args: Vec<OsString>) -> Self {
        Self {
            address,
            args,
            local: this_machine(address),
            engine: Engine::Gone,
            stopped: false,
            failed: 0,
            last: None,
        }
    }

    /// What the shell does about `found`. A calculation.
    fn next(&self, found: &Found) -> Next {
        match found {
            Found::Same => Next::Adopt,
            Found::Other(_) => Next::Wait,
            Found::Nothing if self.stopped => Next::Stopped,
            Found::Nothing if self.failed >= STARTS => Next::GiveUp,
            Found::Nothing => Next::Start,
        }
    }

    /// Adopts the engine on the address, or starts one, or says why it starts nothing.
    fn meet(&mut self) {
        let address = self.address;
        let found = found(ask_version(address).as_deref());
        let next = self.next(&found);
        let news = self.last.replace(next) != Some(next);
        let say = |what: &str| {
            if news {
                eprintln!("bossylights: the engine on {address} {what}");
            }
        };
        if let Found::Other(answer) = &found {
            let then = if self.local {
                "starting one once it is gone"
            } else {
                "starting nothing"
            };
            let ours = wire::API_VERSION;
            say(&format!("speaks api {answer}, this app {ours}: {then}"));
        }
        self.engine = match next {
            Next::Start => {
                if let Engine::Ours(_) = self.engine {
                    eprintln!("bossylights: the engine on {address} ended; starting it again");
                }
                self.start()
            }
            Next::Adopt => {
                if news {
                    eprintln!(
                        "bossylights: adopted the engine on {address} (api {})",
                        wire::API_VERSION
                    );
                }
                Engine::Ours(None)
            }
            Next::Wait => Engine::NotOurs,
            Next::Stopped => {
                say("stopped; the app does not start it again");
                Engine::Gone
            }
            Next::GiveUp => {
                say("does not start; the app starts no more");
                Engine::Gone
            }
        };
        self.failed = match (next, &self.engine) {
            (Next::Start, Engine::Gone) => self.failed + 1,
            (Next::Adopt, _) => 0,
            _ => self.failed,
        };
    }

    /// Starts an engine and waits until it answers or ends. One that is still silent after
    /// [`START`] is kept, it may answer later.
    fn start(&mut self) -> Engine {
        let Some(mut child) = start_engine(&self.args) else {
            return Engine::Gone;
        };
        let until = Instant::now() + START;
        if let Some(status) = ended_silent(self.address, &mut child, Some(until)) {
            self.stopped = status.success();
            return Engine::Gone;
        }
        eprintln!("bossylights: started the engine on {}", self.address);
        Engine::Ours(Some(child))
    }

    /// Meets the engine again each time it ends, and every [`POLL`] while there is none. The
    /// window, asking too, connects by itself. After a normal `Stop` the app ends.
    fn keep(mut self, app: &tauri::AppHandle) {
        loop {
            match &mut self.engine {
                Engine::Ours(Some(child)) => {
                    ended_silent(self.address, child, None);
                    let answered = Instant::now();
                    self.stopped = child.wait().is_ok_and(|status| status.success());
                    let failed = answered.elapsed() < START;
                    self.failed = if failed { self.failed + 1 } else { 0 };
                }
                Engine::Ours(None) => {
                    wait_adopted(self.address.port());
                    self.stopped = std::fs::read_to_string(engine_lock(self.address.port()))
                        .is_ok_and(|text| text == wire::STOPPED);
                }
                Engine::NotOurs | Engine::Gone => thread::sleep(POLL),
            }
            self.meet();
            if self.last == Some(Next::Stopped) {
                app.exit(0);
                return;
            }
            // At each pass: a page that loads later gets it too.
            if self.last == Some(Next::GiveUp) {
                for window in tauri::Manager::webview_windows(app).values() {
                    if let Err(error) = window.eval(ENGINE_GONE) {
                        eprintln!(
                            "bossylights: the page does not know that the engine does not start: {error}"
                        );
                    }
                }
            }
        }
    }
}

/// What the page runs while the shell starts no more engines: the event
/// `bossylights-engine-gone` on its window.
const ENGINE_GONE: &str = "window.dispatchEvent(new Event(\"bossylights-engine-gone\"));";

/// The lock file of the engine on `port`.
fn engine_lock(port: u16) -> PathBuf {
    std::env::home_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(wire::engine_lock(port))
}

/// Waits until the adopted engine on `port` ends: the system then frees its lock. The address
/// does not show the end: after a `Stop` the engine answers no more before its process ends.
/// For an engine with no lock this waits [`POLL`], and the shell asks the address again.
fn wait_adopted(port: u16) {
    let held = File::open(engine_lock(port))
        .is_ok_and(|file| file.try_lock().is_err() && file.lock().is_ok());
    if !held {
        thread::sleep(POLL);
    }
}

/// Waits until the engine this shell started answers on `address`, or ends: how it ended before
/// the shell got an answer. An engine that is still silent at `until` did not end.
fn ended_silent(
    address: SocketAddr,
    child: &mut Child,
    until: Option<Instant>,
) -> Option<ExitStatus> {
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            eprintln!("bossylights: the engine on {address} ended at start ({status})");
            return Some(status);
        }
        if found(ask_version(address).as_deref()) == Found::Same
            || until.is_some_and(|until| Instant::now() >= until)
        {
            return None;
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
fn engine_args(
    address: SocketAddr,
    shelf: Option<&Path>,
    fx_scripts: Option<&Path>,
    doctor_checks: Option<&Path>,
    data: Option<&Path>,
    song_data: Option<&Path>,
    own_devices: bool,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec!["--listen".into(), address.to_string().into()];
    if let Some(shelf) = shelf {
        args.extend(["--fixtures".into(), shelf.into()]);
    }
    if let Some(fx_scripts) = fx_scripts {
        args.extend(["--fx-scripts".into(), fx_scripts.into()]);
    }
    if let Some(checks) = doctor_checks {
        args.extend(["--doctor-checks".into(), checks.into()]);
    }
    if let Some(data) = data {
        args.extend(["--show-locator".into(), data.join("show-location").into()]);
        args.extend(["--midi-profiles".into(), data.join("midi-profiles").into()]);
        args.extend([
            "--engine-rules".into(),
            data.join("engine-rules.txt").into(),
        ]);
        args.extend(["--controls".into(), data.join("controls.txt").into()]);
        args.extend([
            "--musicky-setting".into(),
            data.join("musicky-folder.txt").into(),
        ]);
        args.extend(["--session-logs".into(), data.join("session-logs").into()]);
        args.extend(["--doctor".into(), data.join("doctor").into()]);
        // The commit that `scripts/app.mjs` builds.
        if let Some(build) = option_env!("BOSSYLIGHTS_BUILD") {
            args.extend(["--build".into(), build.into()]);
        }
        args.extend(["--copies".into(), data.join("copies").into()]);
        args.extend(["--own-fx-scripts".into(), data.join("fx-scripts").into()]);
    }
    if own_devices {
        args.push("--midi".into());
    } else {
        args.extend(["--os2l".into(), "127.0.0.1:0".into()]);
        args.extend([
            "--os2l-name".into(),
            format!("Bossylights-test-{}", address.port()).into(),
        ]);
    }
    if let Some(song_data) = song_data {
        args.extend(["--song-data".into(), song_data.into()]);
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

/// The whole HTTP answer to `GET /version`, or `None` when nothing listens. On this machine the
/// system says at some time that nothing listens, and only that counts: with a network filter a
/// connection to a running engine can take many seconds on a busy computer.
fn ask_version(address: SocketAddr) -> Option<String> {
    let stream = if this_machine(address) {
        TcpStream::connect(address)
    } else {
        TcpStream::connect_timeout(&address, Duration::from_secs(1))
    };
    let mut stream = stream.ok()?;
    let mut answer = String::new();
    let _ = stream.set_read_timeout(Some(ANSWER));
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
