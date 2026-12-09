//! What the system counted of CPU for each thread of this process, read from outside
//! the threads it measures: for the scorecard (#318). Only with the feature
//! `test-support`.
//!
//! | System | Reads | Gives |
//! |---|---|---|
//! | macOS | `proc_pidinfo`: the list of threads, then each thread's info | each thread's name, user and system time |
//! | others | nothing | `None`: not measured, never a 0 |

use std::time::Duration;

/// Each thread of this process, its name (empty when it has none) and the CPU the
/// system counted for it so far: user and system time. A thread that ends while the
/// list is read is left out. `None` where the system is not measured.
pub fn cpu_by_thread() -> Option<Vec<(String, Duration)>> {
    system::cpu_by_thread()
}

#[cfg(target_os = "macos")]
#[expect(
    unsafe_code,
    reason = "proc_pidinfo has no safe wrapper; each block says why it is sound"
)]
mod system {
    use std::ffi::CStr;
    use std::time::Duration;

    /// `PROC_PIDLISTTHREADS` from `<sys/proc_info.h>`: a handle for each thread of a
    /// process, eight bytes each. libc does not declare it.
    const PROC_PIDLISTTHREADS: libc::c_int = 6;
    /// Room for this many threads at first. A full list is read again, twice as long.
    const FIRST: usize = 256;
    const HANDLE: usize = size_of::<u64>();

    pub(super) fn cpu_by_thread() -> Option<Vec<(String, Duration)>> {
        let pid = libc::c_int::try_from(std::process::id()).ok()?;
        let mut handles = vec![0_u64; FIRST];
        let count = loop {
            let room = libc::c_int::try_from(handles.len() * HANDLE).ok()?;
            // SAFETY: the system writes at most `room` bytes into `handles`, which holds
            // that many and lives across the call. Nothing keeps the pointer.
            let written = unsafe {
                libc::proc_pidinfo(
                    pid,
                    PROC_PIDLISTTHREADS,
                    0,
                    handles.as_mut_ptr().cast(),
                    room,
                )
            };
            let written = usize::try_from(written).ok().filter(|&w| w > 0)?;
            if written < handles.len() * HANDLE {
                break written / HANDLE;
            }
            handles.resize(handles.len() * 2, 0);
        };
        Some(
            handles
                .iter()
                .take(count)
                .filter_map(|&handle| thread(pid, handle))
                .collect(),
        )
    }

    /// One thread's name and CPU, or `None` once it has ended.
    fn thread(pid: libc::c_int, handle: u64) -> Option<(String, Duration)> {
        // SAFETY: the struct is integers and bytes only: all zeros is a valid value.
        let mut info: libc::proc_threadinfo = unsafe { std::mem::zeroed() };
        let size = libc::c_int::try_from(size_of::<libc::proc_threadinfo>()).ok()?;
        // SAFETY: the system writes at most `size` bytes into `info`, which is that big
        // and lives across the call. Nothing keeps the pointer.
        let written = unsafe {
            libc::proc_pidinfo(
                pid,
                libc::PROC_PIDTHREADINFO,
                handle,
                (&raw mut info).cast(),
                size,
            )
        };
        if written != size {
            return None;
        }
        let bytes = info.pth_name.map(libc::c_char::cast_unsigned);
        let name = CStr::from_bytes_until_nul(&bytes).map_or_else(
            |_| String::from_utf8_lossy(&bytes).into_owned(),
            |name| name.to_string_lossy().into_owned(),
        );
        // Both in nanoseconds: the kernel converts each thread's times from seconds and
        // microseconds (`fill_taskthreadinfo`).
        let cpu = Duration::from_nanos(info.pth_user_time.saturating_add(info.pth_system_time));
        Some((name, cpu))
    }
}

#[cfg(not(target_os = "macos"))]
mod system {
    use std::time::Duration;

    pub(super) fn cpu_by_thread() -> Option<Vec<(String, Duration)>> {
        None
    }
}
