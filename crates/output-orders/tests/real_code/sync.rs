//! `std::sync` for the product code: each atomic, lock, channel and queue is a point where
//! another thread can come first.

use super::computer::{events, hears, point, saw, wait};
pub use real::sync::{Arc, OnceLock, PoisonError, Weak};

pub mod atomic {
    use super::{events, hears, point, saw};
    use real::panic::Location;
    pub use real::sync::atomic::{Ordering, fence};

    /// A relaxed access carries data, and these files hold readings for the operator. No
    /// thread waits for them or decides by them, so they are no points: the runs stay short.
    #[track_caller]
    fn point_of(order: Ordering) {
        const READINGS: [&str; 6] = [
            "before.rs",
            "output_wait.rs",
            "publication.rs",
            "sends.rs",
            "readings.rs",
            "snapshot.rs",
        ];
        let file = Location::caller().file();
        if order != Ordering::Relaxed && !READINGS.iter().any(|name| file.ends_with(name)) {
            point();
        }
    }

    macro_rules! atomics {
        ($($name:ident $value:ty),*) => {$(
            #[derive(Default)]
            /// The value, and how many events there were when it was written.
            pub struct $name(real::sync::atomic::$name, real::sync::atomic::AtomicUsize);
            #[allow(dead_code, reason = "each type has the methods that the product uses on one of them")]
            impl $name {
                /// An access that reads and writes: it hears the value before it, and its value has the events up to now.
                #[track_caller]
                fn changes(&self, order: Ordering) {
                    point_of(order);
                    hears(self.1.swap(events(), Ordering::Relaxed));
                }
                pub const fn new(value: $value) -> Self {
                    Self(real::sync::atomic::$name::new(value), real::sync::atomic::AtomicUsize::new(0))
                }
                #[track_caller]
                pub fn load(&self, order: Ordering) -> $value {
                    point_of(order);
                    let value = self.0.load(order);
                    hears(self.1.load(Ordering::Relaxed));
                    if order != Ordering::Relaxed {
                        saw(value as u64);
                    }
                    value
                }
                #[track_caller]
                pub fn store(&self, value: $value, order: Ordering) {
                    point_of(order);
                    self.1.store(events(), Ordering::Relaxed);
                    self.0.store(value, order);
                }
                #[track_caller]
                pub fn swap(&self, value: $value, order: Ordering) -> $value {
                    self.changes(order);
                    self.0.swap(value, order)
                }
                #[track_caller]
                pub fn compare_exchange(&self, old: $value, new: $value, ok: Ordering, no: Ordering) -> Result<$value, $value> {
                    self.changes(ok);
                    self.0.compare_exchange(old, new, ok, no)
                }
                #[track_caller]
                pub fn compare_exchange_weak(&self, old: $value, new: $value, ok: Ordering, no: Ordering) -> Result<$value, $value> {
                    self.compare_exchange(old, new, ok, no)
                }
                #[track_caller]
                pub fn try_update(&self, ok: Ordering, no: Ordering, change: impl FnMut($value) -> Option<$value>) -> Result<$value, $value> {
                    self.changes(ok);
                    self.0.try_update(ok, no, change)
                }
            }
        )*};
    }
    atomics!(AtomicBool bool, AtomicU8 u8, AtomicU16 u16, AtomicU32 u32, AtomicU64 u64, AtomicUsize usize, AtomicI32 i32);

    impl AtomicU64 {
        #[track_caller]
        pub fn fetch_add(&self, more: u64, order: Ordering) -> u64 {
            self.changes(order);
            self.0.fetch_add(more, order)
        }
        #[track_caller]
        pub fn fetch_max(&self, other: u64, order: Ordering) -> u64 {
            self.changes(order);
            self.0.fetch_max(other, order)
        }
    }
    impl AtomicU8 {
        #[track_caller]
        pub fn fetch_or(&self, bits: u8, order: Ordering) -> u8 {
            self.changes(order);
            self.0.fetch_or(bits, order)
        }
    }
}

/// A lock. A thread that waits for it lets the others run.
pub struct Mutex<T> {
    taken: Arc<real::sync::atomic::AtomicBool>,
    inner: real::sync::Mutex<T>,
}

pub struct MutexGuard<'a, T> {
    guard: real::sync::MutexGuard<'a, T>,
    taken: &'a real::sync::atomic::AtomicBool,
}

impl<T: Default> Default for Mutex<T> {
    fn default() -> Self {
        Self::new(T::default())
    }
}

impl<T> Mutex<T> {
    pub fn new(value: T) -> Self {
        Self {
            taken: Arc::default(),
            inner: value.into(),
        }
    }

    #[track_caller]
    pub fn lock(&self) -> Result<MutexGuard<'_, T>, PoisonError<MutexGuard<'_, T>>> {
        let taken = Arc::clone(&self.taken);
        wait(move || !taken.load(atomic::Ordering::Acquire), None);
        self.taken.store(true, atomic::Ordering::Release);
        let guard = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        Ok(MutexGuard {
            guard,
            taken: &self.taken,
        })
    }
}

impl<T> From<T> for Mutex<T> {
    fn from(value: T) -> Self {
        Self::new(value)
    }
}

impl<T> Drop for MutexGuard<'_, T> {
    fn drop(&mut self) {
        self.taken.store(false, atomic::Ordering::Release);
    }
}

impl<T> real::ops::Deref for MutexGuard<'_, T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.guard
    }
}

impl<T> real::ops::DerefMut for MutexGuard<'_, T> {
    fn deref_mut(&mut self) -> &mut T {
        &mut self.guard
    }
}

pub mod mpsc {
    use super::{Arc, point, wait};
    use real::collections::VecDeque;
    use real::sync::Mutex;
    use real::sync::atomic::{AtomicUsize, Ordering};
    pub use real::sync::mpsc::{
        RecvError, RecvTimeoutError, SendError, TryRecvError, TrySendError,
    };
    use real::time::Duration;

    struct Channel<T> {
        items: Mutex<VecDeque<T>>,
        most: usize,
        senders: AtomicUsize,
        receivers: AtomicUsize,
    }
    pub struct Sender<T>(Arc<Channel<T>>);
    pub type SyncSender<T> = Sender<T>;
    pub struct Receiver<T>(Arc<Channel<T>>);

    pub fn sync_channel<T>(most: usize) -> (SyncSender<T>, Receiver<T>) {
        let one = || AtomicUsize::new(1);
        let channel = Arc::new(Channel {
            items: Mutex::default(),
            most,
            senders: one(),
            receivers: one(),
        });
        (Sender(Arc::clone(&channel)), Receiver(channel))
    }

    pub fn channel<T>() -> (Sender<T>, Receiver<T>) {
        sync_channel(usize::MAX)
    }

    impl<T> Clone for Sender<T> {
        fn clone(&self) -> Self {
            self.0.senders.fetch_add(1, Ordering::AcqRel);
            Self(Arc::clone(&self.0))
        }
    }

    impl<T> Drop for Sender<T> {
        fn drop(&mut self) {
            self.0.senders.fetch_sub(1, Ordering::AcqRel);
        }
    }

    impl<T> Drop for Receiver<T> {
        fn drop(&mut self) {
            self.0.receivers.fetch_sub(1, Ordering::AcqRel);
        }
    }

    impl<T> Sender<T> {
        pub fn try_send(&self, item: T) -> Result<(), TrySendError<T>> {
            point();
            if self.0.receivers.load(Ordering::Acquire) == 0 {
                return Err(TrySendError::Disconnected(item));
            }
            let mut items = self.0.items.lock().unwrap();
            if items.len() >= self.0.most {
                return Err(TrySendError::Full(item));
            }
            items.push_back(item);
            Ok(())
        }

        pub fn send(&self, item: T) -> Result<(), SendError<T>> {
            self.try_send(item).map_err(|error| match error {
                TrySendError::Full(item) | TrySendError::Disconnected(item) => SendError(item),
            })
        }
    }

    impl<T> Channel<T> {
        fn over(&self) -> bool {
            self.senders.load(Ordering::Acquire) == 0
        }
    }

    impl<T> Receiver<T> {
        pub fn try_recv(&self) -> Result<T, TryRecvError> {
            point();
            let over = self.0.over();
            let item = self.0.items.lock().unwrap().pop_front();
            item.ok_or(if over {
                TryRecvError::Disconnected
            } else {
                TryRecvError::Empty
            })
        }
    }

    impl<T: Send + 'static> Receiver<T> {
        pub fn recv(&self) -> Result<T, RecvError> {
            let channel = Arc::clone(&self.0);
            wait(
                move || !channel.items.lock().unwrap().is_empty() || channel.over(),
                None,
            );
            self.0.items.lock().unwrap().pop_front().ok_or(RecvError)
        }

        pub fn recv_timeout(&self, limit: Duration) -> Result<T, RecvTimeoutError> {
            let channel = Arc::clone(&self.0);
            wait(
                move || !channel.items.lock().unwrap().is_empty() || channel.over(),
                Some(limit),
            );
            let over = self.0.over();
            let item = self.0.items.lock().unwrap().pop_front();
            item.ok_or(if over {
                RecvTimeoutError::Disconnected
            } else {
                RecvTimeoutError::Timeout
            })
        }
    }
}
