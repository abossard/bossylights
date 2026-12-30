//! The files that the engine waits for: macOS asks the operator whether the app may use a folder, or a
//! disk is slow or gone. Only the work on the file waits, and the window says for which file.
//!
//! ```text
//! work on a file --> blocking pool --> longer than TELL_AFTER: its path is in each picture until it ends
//! ```

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;
use tokio::task::{JoinError, spawn_blocking};

/// A disk that works needs less time than this.
const TELL_AFTER: Duration = Duration::from_millis(500);

/// The paths of the files that the engine waits for now, the oldest wait first.
#[derive(Clone)]
pub(crate) struct FileWaits(watch::Sender<Vec<Arc<str>>>);

impl FileWaits {
    pub(crate) fn new() -> Self {
        Self(watch::channel(Vec::new()).0)
    }

    /// The paths now. The receiver sees each change.
    pub(crate) fn watch(&self) -> watch::Receiver<Vec<Arc<str>>> {
        self.0.subscribe()
    }

    /// Does `work`, which uses the file or the folder `path`, on the blocking pool.
    pub(crate) async fn run<T: Send + 'static>(
        &self,
        path: &Path,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, JoinError> {
        let mut work = spawn_blocking(work);
        if let Ok(done) = tokio::time::timeout(TELL_AFTER, &mut work).await {
            return done;
        }
        let path: Arc<str> = path.to_string_lossy().into();
        self.0.send_modify(|paths| paths.push(Arc::clone(&path)));
        let _told = Told { waits: self, path };
        work.await
    }
}

/// While it is there, the pictures have the path.
struct Told<'a> {
    waits: &'a FileWaits,
    path: Arc<str>,
}

impl Drop for Told<'_> {
    fn drop(&mut self) {
        (self.waits.0).send_modify(|paths| paths.retain(|path| !Arc::ptr_eq(path, &self.path)));
    }
}
