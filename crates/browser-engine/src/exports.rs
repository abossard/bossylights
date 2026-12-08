//! The WebAssembly exports: the thin action around [`Browser`]. The page writes a
//! request into the inbox, calls `request` or `tick` with the time, and reads the
//! replies from the outbox: JSON texts, one on each line.
//!
//! An export needs `no_mangle`, an unsafe attribute: the name must not collide with
//! another symbol. These five names are the only exported symbols of the module.

use crate::Browser;
use core::cell::RefCell;
use core::time::Duration;
use engine_core::Universes;

thread_local! {
    static ENGINE: RefCell<Option<Browser>> = const { RefCell::new(None) };
    static INBOX: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTBOX: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// A new engine of `universes` (1 to 64), in place of the one there. False when the
/// count is out of range.
#[expect(
    unsafe_code,
    reason = "an export needs `no_mangle`; no other symbol is `start`"
)]
#[unsafe(no_mangle)]
pub extern "C" fn start(universes: u16) -> bool {
    let Some(universes) = Universes::new(universes) else {
        return false;
    };
    ENGINE.with(|engine| *engine.borrow_mut() = Some(Browser::new(universes)));
    true
}

/// Room for a request of `length` bytes: the page writes it there before `request`.
#[expect(
    unsafe_code,
    reason = "an export needs `no_mangle`; no other symbol is `inbox`"
)]
#[unsafe(no_mangle)]
pub extern "C" fn inbox(length: u32) -> *mut u8 {
    INBOX.with(|inbox| {
        let mut inbox = inbox.borrow_mut();
        inbox.clear();
        inbox.resize(length as usize, 0);
        inbox.as_mut_ptr()
    })
}

/// Answers the request in the inbox at `at_us` µs since the engine started. Returns the
/// length of the replies in the outbox.
#[expect(
    unsafe_code,
    reason = "an export needs `no_mangle`; no other symbol is `request`"
)]
#[unsafe(no_mangle)]
pub extern "C" fn request(at_us: u64) -> u32 {
    let text = INBOX.with(|inbox| String::from_utf8_lossy(&inbox.borrow()).into_owned());
    let replies = ENGINE.with(|engine| {
        engine
            .borrow_mut()
            .as_mut()
            .map(|engine| engine.request(&text, Duration::from_micros(at_us)))
            .unwrap_or_default()
    });
    post(replies)
}

/// The frame at `at_us` µs since the engine started. Returns the length of the reply in
/// the outbox: a `Changed` while the page subscribed, else nothing.
#[expect(
    unsafe_code,
    reason = "an export needs `no_mangle`; no other symbol is `tick`"
)]
#[unsafe(no_mangle)]
pub extern "C" fn tick(at_us: u64) -> u32 {
    let reply = ENGINE.with(|engine| {
        engine
            .borrow_mut()
            .as_mut()
            .and_then(|engine| engine.tick(Duration::from_micros(at_us)))
            .unwrap_or_default()
    });
    post(reply)
}

/// Where the replies start. Valid until the next call.
#[expect(
    unsafe_code,
    reason = "an export needs `no_mangle`; no other symbol is `outbox`"
)]
#[unsafe(no_mangle)]
pub extern "C" fn outbox() -> *const u8 {
    OUTBOX.with(|outbox| outbox.borrow().as_ptr())
}

fn post(text: String) -> u32 {
    let length = u32::try_from(text.len()).unwrap_or(0);
    OUTBOX.with(|outbox| *outbox.borrow_mut() = text.into_bytes());
    length
}
