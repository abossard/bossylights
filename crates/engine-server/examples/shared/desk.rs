//! The engine with its server in real time, and a client of it, for the tools that measure a show.

use engine::Engine;
use engine_server::show::Source;
use engine_server::{Files, FxFolders, Sources, serve_with};
use futures_util::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};
use std::error::Error;
use std::fs::{self, File};
use std::io::{BufRead as _, BufReader};
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use tokio::net::{TcpListener, TcpStream};
use tokio::runtime::Builder;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

pub type Failure = Box<dyn Error>;
pub type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// The stack of the engine: as large as the main thread has, where the server runs.
const STACK: usize = 8 << 20;

/// Stops the threads of the run when it goes.
pub struct Stops<'a>(pub &'a AtomicBool);

impl Drop for Stops<'_> {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

/// The files of a run: the show, the scripts of the desk, and the folder of the session logs.
pub fn files(show: PathBuf, session_logs: PathBuf) -> Files {
    Files {
        fixtures: None,
        show: Some(Source::File(show)),
        song_data: None,
        musicky_setting: None,
        copies: None,
        fx_scripts: FxFolders {
            shipped: Some(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fx-scripts")),
            own: None,
        },
        engine_rules: None,
        session_logs: Some(session_logs),
        doctor: None,
    }
}

/// Serves the engine in a thread with a name, so that its processor time is time of the engine.
pub fn serve(
    engine: Engine,
    sender: engine::Sender,
    sources: Sources,
    files: Files,
) -> Result<SocketAddr, Failure> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
    listener.set_nonblocking(true)?;
    let address = listener.local_addr()?;
    let runtime = Builder::new_current_thread().enable_all().build()?;
    let server = thread::Builder::new()
        .name("server".into())
        .stack_size(STACK);
    server.spawn(move || {
        let served = runtime.block_on(async {
            let listener = TcpListener::from_std(listener)?;
            serve_with(
                listener,
                engine,
                sender,
                None,
                sources,
                files,
                None,
                false,
                Ipv4Addr::UNSPECIFIED,
            )
            .await
        });
        if let Err(error) = served {
            eprintln!("the server ended: {error}");
        }
    })?;
    Ok(address)
}

/// A client of the engine.
pub async fn connect(address: SocketAddr) -> Result<Socket, Failure> {
    let (socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/api")).await?;
    Ok(socket)
}

/// Sends a command, and waits until the engine took it.
pub async fn send(socket: &mut Socket, command: &Value) -> Result<(), Failure> {
    let reply = ask(socket, &json!({"Send": {"command": command}})).await?;
    let taken =
        reply == "Accepted" || reply["Grabbed"]["grab"].is_object() || reply["Started"].is_object();
    if taken {
        Ok(())
    } else {
        Err(format!("{command}: {reply}").into())
    }
}

/// Gives the session log a `setting`.
pub async fn set_log(socket: &mut Socket, setting: Value) -> Result<(), Failure> {
    let reply = ask(socket, &json!({"SessionLog": setting})).await?;
    if reply == "Accepted" {
        Ok(())
    } else {
        Err(format!("the session log: {reply}").into())
    }
}

/// The reply to `request`. The engine also tells each client what changed.
pub async fn ask(socket: &mut Socket, request: &Value) -> Result<Value, Failure> {
    socket.send(Message::text(request.to_string())).await?;
    loop {
        let message = socket.next().await.ok_or("the server closed")??;
        let reply: Value = serde_json::from_str(message.to_text()?)?;
        if reply.get("Changed").is_none() && reply.get("Health").is_none() {
            return Ok(reply);
        }
    }
}

/// The lines of the session log in `folder`.
pub fn log_lines(folder: &Path) -> Result<impl Iterator<Item = Result<Value, Failure>>, Failure> {
    let file = fs::read_dir(folder)?.next().ok_or("no session log")??;
    let lines = BufReader::new(File::open(file.path())?).lines();
    Ok(lines.map(|line| Ok(serde_json::from_str(&line?)?)))
}
