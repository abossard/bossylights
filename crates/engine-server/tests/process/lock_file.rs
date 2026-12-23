//! The lock file of the engine is in a fixed folder of the user, and not in the folder that
//! all users share.

use super::{engine_command, exited, listening, spawn, stderr};
use std::fs;
use std::io::ErrorKind;
use std::net::TcpListener;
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
    let lock = if cfg!(target_os = "macos") {
        format!("Library/Caches/Bossylights/engine-{port}.lock")
    } else {
        format!(".cache/bossylights/engine-{port}.lock")
    };
    assert_eq!(files(&home), [PathBuf::from(lock)]);

    // A second engine finds the same lock file, also with another TMPDIR.
    let mut second = spawn(of_user(&home, &second_temp, &listen));
    assert_eq!(exited(&mut second).code(), Some(1));
    let said = stderr(&mut second);
    assert!(
        said.contains(&format!("another engine already runs on port {port}")),
        "{said}"
    );
}
