use rt_thread::cpu_by_thread;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// The CPU the calling thread used so far, by its own clock: the outside source the
/// system's list is checked against.
#[expect(
    unsafe_code,
    reason = "clock_gettime has no safe wrapper; the block says why it is sound"
)]
fn own_cpu() -> Duration {
    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: writes one timespec into `time`, which lives across the call.
    let result = unsafe { libc::clock_gettime(libc::CLOCK_THREAD_CPUTIME_ID, &raw mut time) };
    assert_eq!(result, 0, "the thread's own CPU clock");
    let seconds = u64::try_from(time.tv_sec).unwrap_or(0);
    let nanos = u32::try_from(time.tv_nsec).unwrap_or(0);
    Duration::new(seconds, nanos)
}

#[test]
fn more_threads_than_the_first_room_are_all_listed() {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    const NAME: &str = "cpu-many";
    const MANY: usize = 300; // more than the room for 256 the list starts with
    let stop = Arc::new(AtomicBool::new(false));
    let (running, ran) = mpsc::channel();
    let threads: Vec<_> = (0..MANY)
        .filter_map(|_| {
            let stop = Arc::clone(&stop);
            let running = running.clone();
            thread::Builder::new()
                .name(NAME.into())
                .spawn(move || {
                    let _ = running.send(());
                    drop(running);
                    while !stop.load(Ordering::Acquire) {
                        thread::park();
                    }
                })
                .ok()
        })
        .collect();
    assert_eq!(threads.len(), MANY, "the system gave every thread");
    // A thread names itself when it first runs, before its closure (std
    // `thread/lifecycle.rs`; macOS names only the calling thread): list them once
    // every one has sent. Each sender is dropped once used, ours too: a thread that
    // ends unsent ends the receive short, and the test fails.
    drop(running);
    assert_eq!(ran.iter().take(MANY).count(), MANY, "every thread ran");
    let listed =
        cpu_by_thread().map(|threads| threads.iter().filter(|(name, _)| name == NAME).count());
    stop.store(true, Ordering::Release);
    for thread in threads {
        thread.thread().unpark();
        assert!(thread.join().is_ok());
    }
    // Read where the system is measured, every one of them.
    assert_eq!(listed, cfg!(target_os = "macos").then_some(MANY));
}

#[test]
fn a_thread_is_read_by_its_name_with_its_user_and_system_time_in_nanoseconds() {
    const NAME: &str = "cpu-by-thread";
    /// Reads of the system's list the thread makes first: CPU in user and system time.
    const READS: u32 = 1000;
    let (ran, read) = mpsc::channel();
    let busy = thread::Builder::new().name(NAME.into()).spawn(move || {
        let mut sum = 0_u64;
        for _ in 0..READS {
            let _ = cpu_by_thread();
            sum = sum.wrapping_add(std::hint::black_box(1));
        }
        // The system's reading lies between two readings of the thread's own clock.
        let before = own_cpu();
        let listed = cpu_by_thread().map(|threads| {
            threads
                .into_iter()
                .find(|(name, _)| name == NAME)
                .map(|(_, cpu)| cpu)
        });
        let after = own_cpu();
        let _ = ran.send((before, listed, after, sum));
    });
    assert!(busy.is_ok(), "the system gave no thread");
    let got = read.recv();
    assert!(got.is_ok(), "the thread never read its CPU");
    if let Ok(busy) = busy {
        assert!(busy.join().is_ok());
    }
    let Ok((before, listed, after, _)) = got else {
        return;
    };
    // Read where the system is measured. It counts in microseconds: one below is fine.
    assert_eq!(listed.is_some(), cfg!(target_os = "macos"));
    if let Some(listed) = listed {
        assert!(listed.is_some(), "the thread is listed by its name");
        let cpu = listed.unwrap_or_default();
        assert!(
            before.saturating_sub(Duration::from_micros(1)) <= cpu && cpu <= after,
            "{before:?} <= {cpu:?} <= {after:?}"
        );
    }
}
