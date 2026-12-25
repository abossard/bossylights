//! The lock file of the engine is in a fixed folder of the user, and not in the folder that
//! all users share.

use super::{engine_command, exited, listening, spawn, stderr, usb};
use crate::common::{answer, command, connect, send, taken};
use nix::errno::Errno;
use nix::unistd::read;
use outputs::dmx_usb_pro::never_wait;
use serde_json::json;
use serialport::SerialPort;
use std::fs::{self, File};
use std::io::ErrorKind;
use std::net::TcpListener;
use std::os::fd::AsRawFd;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::Command;

/// The files below `folder`, with their paths from it.
fn files(folder: &Path) -> Vec<PathBuf> {
    fn walk(folder: &Path, found: &mut Vec<PathBuf>) {
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, found);
            } else {
                found.push(path);
            }
        }
    }
    let mut found = Vec::new();
    walk(folder, &mut found);
    found
        .iter()
        .map(|path| path.strip_prefix(folder).unwrap().to_path_buf())
        .collect()
}

/// An engine of the user with the home folder `home`, in a terminal with its own `TMPDIR`.
fn of_user(home: &Path, temp: &Path, listen: &str) -> Command {
    let mut command = engine_command(listen, None);
    command.env("HOME", home).env("TMPDIR", temp);
    command
}

/// The lock file of the engine on `port`, from the home folder of its user.
fn lock_of(port: u16) -> PathBuf {
    PathBuf::from(if cfg!(target_os = "macos") {
        format!("Library/Caches/Bossylights/engine-{port}.lock")
    } else {
        format!(".cache/bossylights/engine-{port}.lock")
    })
}

/// Removes the link of the test at each end of the test.
struct Link(PathBuf);

impl Drop for Link {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

// proves: STAY-LIVE-REPAIR
#[test]
fn the_engine_writes_through_no_link_of_another_user_and_holds_its_port() {
    let folder = tempfile::tempdir().unwrap();
    let [home, first_temp, second_temp] = ["home", "first", "second"].map(|name| {
        let path = folder.path().join(name);
        fs::create_dir(&path).unwrap();
        path
    });

    // The system gave the port, so no app looks for the lock file of this engine.
    let mut free = spawn(of_user(&home, &first_temp, "127.0.0.1:0"));
    listening(&mut free);
    assert_eq!(files(&home), Vec::<PathBuf>::new());
    drop(free);

    // Another user put a link at the path that all users share. An older engine left a file at
    // the path of some ports: take a port with none.
    let theirs = folder.path().join("a file of the user");
    fs::write(&theirs, "text of the user").unwrap();
    let (port, _link) = loop {
        let free = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = free.local_addr().unwrap().port();
        let link = PathBuf::from(format!("/tmp/bossylights-engine-{port}.lock"));
        match symlink(&theirs, &link) {
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            made => break (port, made.map(|()| Link(link)).unwrap()),
        }
    };

    let listen = format!("127.0.0.1:{port}");
    let mut engine = spawn(of_user(&home, &first_temp, &listen));
    assert_eq!(listening(&mut engine), listen);
    assert_eq!(fs::read_to_string(&theirs).unwrap(), "text of the user");
    assert_eq!(files(&home), [lock_of(port)]);

    // A second engine finds the same lock file, also with another TMPDIR.
    let mut second = spawn(of_user(&home, &second_temp, &listen));
    assert_eq!(exited(&mut second).code(), Some(1));
    let said = stderr(&mut second);
    assert!(
        said.contains(&format!("another engine already runs on port {port}")),
        "{said}"
    );
}

/// A new engine on the port waits for the lock, so it sends nothing before the last frame of
/// the old engine (@DARK-QUIT). The DMX USB Pro takes no byte after the stop: its end is slow.
// proves: DARK-QUIT
#[tokio::test]
async fn a_new_engine_gets_the_port_after_the_devices_of_the_old_one_ended() {
    let folder = tempfile::tempdir().unwrap();
    let adapters = folder.path().join("adapters");
    fs::create_dir(&adapters).unwrap();
    let (widget, port) = usb::pseudo_terminal().unwrap();
    symlink(port.name().unwrap(), adapters.join("EN000001")).unwrap();
    let mut widget = usb::end(widget).unwrap();

    let free = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = free.local_addr().unwrap();
    drop(free);
    let mut engine = of_user(folder.path(), folder.path(), &address.to_string());
    engine.env("BOSSYLIGHTS_TEST_ADAPTERS", &adapters);
    let mut engine = spawn(engine);
    listening(&mut engine);
    let mut desk = connect(address).await;
    for edit in [
        json!({"SetChannel": {"channel": {"universe": 1, "address": 1}, "value": 200}}),
        json!({"SetOutput": {
            "output": 1, "kind": {"DmxUsbPro": {"adapter": 1}},
            "universes": {"first": 1, "count": 1}, "rate": "44",
        }}),
    ] {
        assert!(taken(&command(&mut desk, edit).await));
    }
    usb::answer_ask(&mut widget);
    while usb::read_message(&mut widget)[5] != 200 {}
    drop(port); // Only the engine has the port open now.

    send(&mut desk, &json!("Stop")).await;
    assert_eq!(answer(&mut desk).await, "Stopping");
    // A log out sends this to each process that is left. The engine still ends its devices.
    let mut term = Command::new("kill");
    term.args(["-TERM", &engine.0.id().to_string()]);
    assert!(term.status().unwrap().success());
    let lock = File::open(folder.path().join(lock_of(address.port()))).unwrap();
    lock.lock().unwrap();
    never_wait(&widget).unwrap();
    let mut bytes = [0; 4096];
    let end = loop {
        match read(widget.as_raw_fd(), &mut bytes) {
            Ok(1..) => {}
            end => break end,
        }
    };
    assert_ne!(
        end,
        Err(Errno::EAGAIN),
        "the old engine still has the port of its DMX USB Pro"
    );
    assert_eq!(std::io::read_to_string(&lock).unwrap(), wire::STOPPED);
    assert_eq!(
        exited(&mut engine).code(),
        Some(0),
        "{}",
        stderr(&mut engine)
    );
}
