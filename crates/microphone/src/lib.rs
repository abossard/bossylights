//! Whether macOS lets this program use the audio inputs. macOS gives samples of 0 to a program that
//! it refuses, and tells no failure.

/// True when the operator, or a rule of the computer, does not allow the audio inputs. False while
/// macOS has not asked the operator yet.
#[cfg(target_os = "macos")]
#[expect(unsafe_code, reason = "macOS has no safe call for it")]
pub fn refused() -> bool {
    use objc2_avf_audio::{AVAudioApplication, AVAudioApplicationRecordPermission};
    // SAFETY: both calls only read, take no argument and are allowed on each thread.
    let permission = unsafe { AVAudioApplication::sharedInstance().recordPermission() };
    permission == AVAudioApplicationRecordPermission::Denied
}

/// Only macOS asks the operator.
#[cfg(not(target_os = "macos"))]
pub fn refused() -> bool {
    false
}
