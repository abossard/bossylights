//! The DMX USB Pro adapters that this engine finds: output setup lists them.
//!
//! ```text
//! start() --> thread "adapters": how many the system lists, each LOOK_EVERY --> watch<u8> --> each picture
//! ```
//!
//! Neither the tick thread nor the API thread asks the system for its ports. The thread
//! stops when no picture reads the count any more.

use std::thread;
use std::time::Duration;
use tokio::sync::watch;

/// How often the engine looks for adapters: one that the operator plugs in shows in
/// output setup within this time.
const LOOK_EVERY: Duration = Duration::from_millis(500);

/// How many DMX USB Pro adapters the system lists, looked at again each [`LOOK_EVERY`].
/// None until the first look, and none when the thread cannot start.
pub fn start() -> watch::Receiver<u8> {
    let (tell, found) = watch::channel(0);
    let _ = thread::Builder::new()
        .name("adapters".into())
        .spawn(move || {
            while !tell.is_closed() {
                tell.send_if_modified(|was| {
                    let now = engine::adapters_found();
                    std::mem::replace(was, now) != now
                });
                thread::sleep(LOOK_EVERY);
            }
        });
    found
}
